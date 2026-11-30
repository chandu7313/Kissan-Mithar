import { NextFunction, Response, Router } from 'express';
import { DATA_ENVIRONMENT_HEADER, parseDataEnvironment } from '../rbac/catalog.js';
import { authenticate, authorizeResource, requirePermission, requireStaff } from '../middleware/authorize.js';
import { AppError } from '../middleware/errorHandler.js';
import { AuthenticatedRequest } from '../types/index.js';
import { getRbacRepository } from '../rbac/repository.js';
import { recordAudit } from '../rbac/audit.js';
import { applyFieldPolicies } from '../rbac/fieldPolicy.js';

/**
 * /api/admin/finance — Finance & Compliance workspace over the existing
 * commerce payment data (payment_transactions / orders, owned by the
 * marketplace service and READ here only).
 *
 * Payment reconciliation approval workflow (separation of duties):
 *
 *   finance.create  → SUBMITTED  (a reconciliation proposal for a transaction)
 *   finance.approve → APPROVED / REJECTED, by a DIFFERENT user than the submitter
 *
 * The submitter can never approve their own reconciliation (enforced here,
 * in the repository's conditional update, and by a DB CHECK constraint).
 */
const router = Router();
/** Environment the portal is viewing; finance never mixes demo and production. */
const envOf = (req: any) => parseDataEnvironment(req.headers[DATA_ENVIRONMENT_HEADER]);
router.use(authenticate, requireStaff);

const h = (fn: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) =>
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => fn(req, res).catch(next);

const PROPOSED = ['SUCCESS', 'FAILED', 'REFUNDED'];

router.get(
  '/summary',
  requirePermission('finance.view'),
  h(async (req, res) => {
    const repo = await getRbacRepository();
    res.json({ success: true, data: await repo.financeSummary(envOf(req)) });
  })
);

router.get(
  '/transactions',
  requirePermission('finance.view'),
  h(async (req, res) => {
    const repo = await getRbacRepository();
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const rows = await repo.listPaymentTransactions(limit, envOf(req));
    // rawResponse (payment-gateway payload) is removed unless pii.financial.view
    res.json({ success: true, data: applyFieldPolicies(rows, req.principal!.permissions) });
  })
);

router.get(
  '/transactions/export',
  requirePermission('finance.export'),
  h(async (req, res) => {
    const repo = await getRbacRepository();
    const rows = await repo.listPaymentTransactions(1000, envOf(req));
    const header = 'id,orderNumber,amount,gateway,status,transactionRef,createdAt';
    const csv = [header]
      .concat(
        rows.map((r) =>
          [r.id, r.orderNumber ?? '', r.amount, r.gateway, r.status, r.transactionRef ?? '', new Date(r.createdAt).toISOString()]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(',')
        )
      )
      .join('\n');
    await recordAudit(req, { action: 'FINANCE_EXPORTED', module: 'finance', resourceType: 'payment_transactions', metadata: { rows: rows.length } });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="payment-transactions.csv"');
    res.send(csv);
  })
);

router.get(
  '/reconciliations',
  requirePermission('finance.view'),
  h(async (req, res) => {
    const repo = await getRbacRepository();
    const rows = await repo.listReconciliations(100);
    res.json({
      success: true,
      data: rows.map((r) => ({ ...r, canReview: req.principal!.permissions.has('finance.approve') && r.submittedById !== req.principal!.userId })),
    });
  })
);

router.post(
  '/transactions/:id/reconciliations',
  requirePermission('finance.create'),
  h(async (req, res) => {
    const repo = await getRbacRepository();
    const tx = await repo.getPaymentTransaction(req.params.id);
    if (!tx || (tx.dataEnvironment ?? 'PRODUCTION') !== envOf(req)) throw new AppError('Payment transaction not found', 404);
    // Synthetic demo payments are never reconciled into finance records
    if ((tx.dataEnvironment ?? 'PRODUCTION') !== 'PRODUCTION') throw new AppError('Demo transactions cannot be reconciled.', 422);
    const proposedStatus = String(req.body?.proposedStatus || '').toUpperCase();
    if (!PROPOSED.includes(proposedStatus)) throw new AppError(`proposedStatus must be one of ${PROPOSED.join(', ')}`, 400);
    if (await repo.hasOpenReconciliation(tx.id)) throw new AppError('This transaction already has an open reconciliation.', 409);

    const rec = await repo.createReconciliation({
      paymentTransactionId: tx.id,
      proposedStatus,
      amount: tx.amount,
      note: typeof req.body?.note === 'string' ? req.body.note.slice(0, 1000) : null,
      submittedById: req.principal!.userId,
      submittedByRole: req.principal!.roleKey ?? 'UNKNOWN',
    });
    await recordAudit(req, {
      action: 'RECONCILIATION_SUBMITTED',
      module: 'finance',
      resourceType: 'finance_reconciliation',
      resourceId: rec.id,
      previousValue: { transactionStatus: tx.status },
      newValue: { proposedStatus, amount: tx.amount, paymentTransactionId: tx.id },
    });
    res.status(201).json({ success: true, data: rec });
  })
);

/** Separation of duties: the reviewer must not be the submitter. */
const notOwnSubmission = authorizeResource(async (req, principal) => {
  const repo = await getRbacRepository();
  const rec = await repo.getReconciliation(req.params.id);
  if (!rec) throw new AppError('Reconciliation not found', 404);
  if (rec.submittedById === principal.userId) {
    await recordAudit(req, {
      action: 'SOD_VIOLATION_BLOCKED',
      module: 'finance',
      outcome: 'DENIED',
      resourceType: 'finance_reconciliation',
      resourceId: rec.id,
    });
    return 'Separation of duties: you cannot review a reconciliation you submitted';
  }
  if (!['SUBMITTED', 'UNDER_REVIEW'].includes(rec.status)) throw new AppError(`Reconciliation is already ${rec.status}`, 409);
  return true;
});

const decide = (status: 'APPROVED' | 'REJECTED') =>
  h(async (req, res) => {
    const repo = await getRbacRepository();
    let rec;
    try {
      rec = await repo.reviewReconciliation(req.params.id, {
        status,
        reviewedById: req.principal!.userId,
        reviewedByRole: req.principal!.roleKey ?? 'UNKNOWN',
        reviewNote: typeof req.body?.note === 'string' ? req.body.note.slice(0, 1000) : null,
      });
    } catch (err: any) {
      if (err?.message === 'RECONCILIATION_NOT_OPEN') throw new AppError('Reconciliation is no longer open for review', 409);
      throw err;
    }
    await recordAudit(req, {
      action: status === 'APPROVED' ? 'RECONCILIATION_APPROVED' : 'RECONCILIATION_REJECTED',
      module: 'finance',
      resourceType: 'finance_reconciliation',
      resourceId: rec.id,
      previousValue: { status: 'SUBMITTED' },
      newValue: { status, proposedStatus: rec.proposedStatus, amount: rec.amount },
    });
    res.json({ success: true, data: rec });
  });

router.post('/reconciliations/:id/approve', requirePermission('finance.approve'), notOwnSubmission, decide('APPROVED'));
router.post('/reconciliations/:id/reject', requirePermission('finance.approve'), notOwnSubmission, decide('REJECTED'));

export default router;
