import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, Download, RefreshCw, CheckCircle2, XCircle, Send } from 'lucide-react';
import { FinanceApi, PaymentTransactionRow, ReconciliationRow, apiErrorMessage } from '../../api/access.api.js';
import { Can } from '../../components/rbac/Can.js';
import { useAccess } from '../../context/AccessContext.js';

const card: React.CSSProperties = {
  backgroundColor: 'var(--bg-card, #fff)',
  border: '1px solid var(--border-color, #e2e8f0)',
  borderRadius: 12,
  padding: '1rem',
};
const badge = (status: string): React.CSSProperties => {
  const map: Record<string, [string, string]> = {
    SUCCESS: ['#dcfce7', '#166534'],
    APPROVED: ['#dcfce7', '#166534'],
    PENDING: ['#fef3c7', '#92400e'],
    SUBMITTED: ['#fef3c7', '#92400e'],
    AUTHORIZED: ['#e0f2fe', '#075985'],
    FAILED: ['#fee2e2', '#991b1b'],
    REJECTED: ['#fee2e2', '#991b1b'],
    REFUNDED: ['#ede9fe', '#5b21b6'],
  };
  const [bg, fg] = map[status] ?? ['#f1f5f9', '#334155'];
  return { padding: '2px 8px', borderRadius: 999, fontSize: '0.6875rem', fontWeight: 700, backgroundColor: bg, color: fg };
};
const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Finance & Compliance workspace. Reads payment data through the gateway's
 * /admin/finance API (finance.view). Reconciliations follow an approval
 * workflow with separation of duties: the submitter can never approve.
 */
export const FinancePage: React.FC = () => {
  const { access } = useAccess();
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof FinanceApi.summary>> | null>(null);
  const [transactions, setTransactions] = useState<PaymentTransactionRow[]>([]);
  const [recons, setRecons] = useState<ReconciliationRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, t, r] = await Promise.all([FinanceApi.summary(), FinanceApi.transactions(), FinanceApi.reconciliations()]);
      setSummary(s);
      setTransactions(t);
      setRecons(r);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load finance data'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (tx: PaymentTransactionRow) => {
    const proposed = window.prompt(`Proposed status for ${tx.orderNumber ?? tx.id} (SUCCESS, FAILED or REFUNDED):`, 'SUCCESS');
    if (!proposed) return;
    const note = window.prompt('Reconciliation note (evidence / reference):', '') ?? '';
    try {
      await FinanceApi.submitReconciliation(tx.id, proposed.trim().toUpperCase(), note);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Submission failed'));
    }
  };

  const decide = async (rec: ReconciliationRow, decision: 'approve' | 'reject') => {
    const note = window.prompt(`${decision === 'approve' ? 'Approval' : 'Rejection'} note:`, '') ?? '';
    try {
      await FinanceApi.decide(rec.id, decision, note);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Decision failed'));
    }
  };

  const exportCsv = async () => {
    try {
      const blob = await FinanceApi.exportCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'payment-transactions.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(apiErrorMessage(err, 'Export failed'));
    }
  };

  return (
    <div style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', margin: '0 0 0.25rem 0', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Landmark size={22} /> Finance & Compliance
          </h1>
          <p style={{ margin: 0, color: '#64748b', fontSize: '0.875rem' }}>
            Payments, transactions and reconciliation approvals. Bank & payment payloads are{' '}
            {access?.fieldProtection?.financial === 'visible' ? 'visible to your role' : 'hidden for your role'}.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" onClick={() => void load()} disabled={loading} style={{ padding: '0.45rem 0.85rem', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          <Can permission="finance.export">
            <button type="button" onClick={() => void exportCsv()} style={{ padding: '0.45rem 0.85rem', borderRadius: 8, border: 'none', background: '#15803d', color: '#fff', cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <Download size={14} /> Export CSV
            </button>
          </Can>
        </div>
      </div>

      {error && <div style={{ ...card, borderColor: '#fecaca', backgroundColor: '#fef2f2', color: '#991b1b' }}>{error}</div>}

      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
          <div style={card}>
            <div style={{ color: '#64748b', fontSize: '0.75rem' }}>Transactions</div>
            <div style={{ fontWeight: 800, fontSize: '1.4rem' }}>{summary.totalTransactions}</div>
          </div>
          {Object.entries(summary.byStatus).map(([status, v]) => (
            <div key={status} style={card}>
              <div style={{ color: '#64748b', fontSize: '0.75rem' }}>{status}</div>
              <div style={{ fontWeight: 800, fontSize: '1.1rem' }}>{inr(v.amount)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.75rem' }}>{v.count} txns</div>
            </div>
          ))}
          <div style={card}>
            <div style={{ color: '#64748b', fontSize: '0.75rem' }}>Open reconciliations</div>
            <div style={{ fontWeight: 800, fontSize: '1.4rem' }}>{summary.openReconciliations}</div>
          </div>
        </div>
      )}

      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '0.75rem 1rem', fontWeight: 700, borderBottom: '1px solid #e2e8f0' }}>Reconciliation approvals</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', minWidth: 720 }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '0.5rem 1rem' }}>Submitted</th>
                <th style={{ padding: '0.5rem 1rem' }}>Transaction</th>
                <th style={{ padding: '0.5rem 1rem' }}>Proposed</th>
                <th style={{ padding: '0.5rem 1rem' }}>Amount</th>
                <th style={{ padding: '0.5rem 1rem' }}>Status</th>
                <th style={{ padding: '0.5rem 1rem' }} />
              </tr>
            </thead>
            <tbody>
              {recons.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '0.5rem 1rem' }}>
                    {new Date(r.createdAt).toLocaleString()}
                    <div style={{ color: '#94a3b8', fontSize: '0.6875rem' }}>{r.submittedByRole}</div>
                  </td>
                  <td style={{ padding: '0.5rem 1rem' }}><code>{r.paymentTransactionId.slice(0, 8)}</code></td>
                  <td style={{ padding: '0.5rem 1rem' }}><span style={badge(r.proposedStatus)}>{r.proposedStatus}</span></td>
                  <td style={{ padding: '0.5rem 1rem' }}>{inr(r.amount)}</td>
                  <td style={{ padding: '0.5rem 1rem' }}><span style={badge(r.status)}>{r.status}</span></td>
                  <td style={{ padding: '0.5rem 1rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {['SUBMITTED', 'UNDER_REVIEW'].includes(r.status) && (
                      <Can permission="finance.approve">
                        {r.canReview ? (
                          <span style={{ display: 'inline-flex', gap: 6 }}>
                            <button type="button" onClick={() => void decide(r, 'approve')} style={{ border: 'none', background: '#15803d', color: '#fff', borderRadius: 6, padding: '0.3rem 0.6rem', cursor: 'pointer', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                              <CheckCircle2 size={13} /> Approve
                            </button>
                            <button type="button" onClick={() => void decide(r, 'reject')} style={{ border: 'none', background: '#b91c1c', color: '#fff', borderRadius: 6, padding: '0.3rem 0.6rem', cursor: 'pointer', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                              <XCircle size={13} /> Reject
                            </button>
                          </span>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>Awaiting a second approver</span>
                        )}
                      </Can>
                    )}
                  </td>
                </tr>
              ))}
              {recons.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ padding: '1.25rem', textAlign: 'center', color: '#64748b' }}>No reconciliations yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ ...card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '0.75rem 1rem', fontWeight: 700, borderBottom: '1px solid #e2e8f0' }}>Payment transactions</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8125rem', minWidth: 720 }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '0.5rem 1rem' }}>Date</th>
                <th style={{ padding: '0.5rem 1rem' }}>Order</th>
                <th style={{ padding: '0.5rem 1rem' }}>Gateway</th>
                <th style={{ padding: '0.5rem 1rem' }}>Amount</th>
                <th style={{ padding: '0.5rem 1rem' }}>Status</th>
                <th style={{ padding: '0.5rem 1rem' }} />
              </tr>
            </thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '0.5rem 1rem' }}>{new Date(t.createdAt).toLocaleDateString()}</td>
                  <td style={{ padding: '0.5rem 1rem' }}>{t.orderNumber ?? t.orderId.slice(0, 8)}</td>
                  <td style={{ padding: '0.5rem 1rem' }}>{t.gateway}</td>
                  <td style={{ padding: '0.5rem 1rem' }}>{inr(t.amount)}</td>
                  <td style={{ padding: '0.5rem 1rem' }}><span style={badge(t.status)}>{t.status}</span></td>
                  <td style={{ padding: '0.5rem 1rem', textAlign: 'right' }}>
                    <Can permission="finance.create">
                      <button type="button" onClick={() => void submit(t)} style={{ border: '1px solid #cbd5e1', background: 'transparent', borderRadius: 6, padding: '0.3rem 0.6rem', cursor: 'pointer', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                        <Send size={13} /> Reconcile
                      </button>
                    </Can>
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ padding: '1.25rem', textAlign: 'center', color: '#64748b' }}>No payment transactions recorded.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default FinancePage;
