import { prisma } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { canAccessDistrict, DistrictScope } from '../rbac/catalog.js';

/**
 * District operations analytics. Every number is a live database aggregate,
 * filtered by: data environment (never mixed) → caller's district scope →
 * optional district / mandal / village → optional date range. Nothing is
 * hard-coded; demo quantities in the seeder are not referenced here.
 */
export interface DistrictAnalyticsQuery {
  dataEnvironment: string;
  districtScope: DistrictScope;
  permissions: string[];
  districtId?: string;
  mandalId?: string;
  villageId?: string;
  from?: string;
  to?: string;
}

const IST_DAY = (d: Date) => new Date(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));

export async function districtOverview(q: DistrictAnalyticsQuery) {
  if (q.districtId && !canAccessDistrict(q.districtScope, q.districtId)) throw new AppError('You do not have access to this district.', 403);
  const has = (p: string) => q.permissions.includes(p);

  const districtIds: string[] | null = q.districtId ? [q.districtId] : q.districtScope === '*' ? null : q.districtScope;
  const dist = districtIds ? { districtId: { in: districtIds } } : {};
  const geo = { ...(q.mandalId ? { mandalId: q.mandalId } : {}), ...(q.villageId ? { villageId: q.villageId } : {}) };
  const base = { dataEnvironment: q.dataEnvironment, ...dist, ...geo };
  const created = (field = 'createdAt') =>
    q.from || q.to
      ? { [field]: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+05:30`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59+05:30`) } : {}) } }
      : {};
  const today = IST_DAY(new Date());
  const in30 = new Date(today.getTime() + 30 * 86_400_000);
  const ago30 = new Date(today.getTime() - 30 * 86_400_000);

  const districts = await prisma.geoDistrict.findMany({
    where: districtIds ? { id: { in: districtIds } } : {},
    select: { id: true, name: true, operationalStatus: true },
    orderBy: { name: 'asc' },
  });

  const [
    farmers, newFarmers30, farmers30Prev, farms, farmArea, cyclesActive, cyclesTotal, labourTeams, labourAvail, machinery, machineryAvail,
    soilTotal, soilPending, advisoryByStatus, advisoryByPriority, advisoryByCategory, labourByStatus, bookingsByStatus,
    visitsUpcoming, visitsCompleted30, visitsOverdue, visitsAwaitingExpert, ticketsByStatus, recoPending, cropDist,
  ] = await Promise.all([
    prisma.farmer.count({ where: { ...base, profileType: 'FARMER', ...created() } }),
    prisma.farmer.count({ where: { ...base, profileType: 'FARMER', createdAt: { gte: ago30 } } }),
    prisma.farmer.count({ where: { ...base, profileType: 'FARMER', createdAt: { gte: new Date(ago30.getTime() - 30 * 86_400_000), lt: ago30 } } }),
    prisma.farm.count({ where: base }),
    prisma.farm.aggregate({ where: base, _sum: { areaAcres: true } }),
    prisma.cropCycle.count({ where: { dataEnvironment: q.dataEnvironment, ...dist, status: 'ACTIVE', ...(q.mandalId || q.villageId ? { farm: geo } : {}) } }),
    prisma.cropCycle.count({ where: { dataEnvironment: q.dataEnvironment, ...dist, ...(q.mandalId || q.villageId ? { farm: geo } : {}) } }),
    prisma.labourGroup.count({ where: base }),
    prisma.labourGroup.count({ where: { ...base, availability: { in: ['AVAILABLE', 'PARTIALLY_AVAILABLE'] } } }),
    prisma.machineryAsset.count({ where: base }),
    prisma.machineryAsset.count({ where: { ...base, status: 'AVAILABLE', listingStatus: 'PUBLISHED' } }),
    prisma.soilTest.count({ where: { ...base, ...created('testedAt') } }),
    prisma.soilTest.count({ where: { ...base, reviewStatus: { in: ['PENDING_REVIEW', 'UNDER_REVIEW'] } } }),
    prisma.advisoryCase.groupBy({ by: ['status'], where: { ...base, ...created() }, _count: { _all: true } }),
    prisma.advisoryCase.groupBy({ by: ['priority'], where: { ...base, status: { notIn: ['RESOLVED', 'CLOSED'] } }, _count: { _all: true } }),
    prisma.advisoryCase.groupBy({ by: ['category'], where: { ...base, ...created() }, _count: { _all: true } }),
    prisma.labourRequest.groupBy({ by: ['status'], where: { ...base, ...created('submittedAt') }, _count: { _all: true } }),
    prisma.machineryBooking.groupBy({ by: ['status'], where: { ...base, ...created() }, _count: { _all: true } }),
    prisma.fieldVisit.count({ where: { ...base, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, scheduledDate: { gte: today, lte: in30 } } }),
    prisma.fieldVisit.count({ where: { ...base, status: 'COMPLETED', actualVisitDate: { gte: ago30 } } }),
    prisma.fieldVisit.count({ where: { ...base, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, scheduledDate: { lt: today } } }),
    prisma.fieldVisit.count({ where: { ...base, awaitingExpertFollowUp: true } }),
    prisma.supportTicket.groupBy({ by: ['status'], where: { ...base, ...created() }, _count: { _all: true } }),
    prisma.agriRecommendation.count({ where: { dataEnvironment: q.dataEnvironment, ...dist, approvalStatus: 'PENDING_APPROVAL' } }),
    prisma.cropCycle.groupBy({
      by: ['cropId'],
      where: { dataEnvironment: q.dataEnvironment, ...dist, status: { in: ['ACTIVE', 'PLANNED'] }, ...(q.mandalId || q.villageId ? { farm: geo } : {}) },
      _count: { _all: true },
      _sum: { areaAcres: true },
    }),
  ]);

  const g = (rows: Array<{ _count: { _all: number } } & Record<string, any>>, key: string) =>
    Object.fromEntries(rows.map((r) => [r[key] ?? 'UNASSIGNED', r._count._all]));
  const sum = (o: Record<string, number>, keys: string[]) => keys.reduce((s, k) => s + (o[k] ?? 0), 0);

  const advisory = g(advisoryByStatus, 'status');
  const labour = g(labourByStatus, 'status');
  const bookings = g(bookingsByStatus, 'status');
  const tickets = g(ticketsByStatus, 'status');
  const crops = await prisma.crop.findMany({ select: { id: true, name: true } });
  const cropName = new Map(crops.map((c) => [c.id, c.name]));

  // Procurement (marketplace tables — read-only)
  const [sellerByStage, buyerOpen] = await Promise.all([
    prisma.agriProductListing.groupBy({ by: ['procurementStage'], where: { ...base, procurementStage: { not: null } }, _count: { _all: true } }),
    prisma.agriProductRequest.count({ where: { dataEnvironment: q.dataEnvironment, ...dist, status: { notIn: ['DELIVERED', 'CANCELLED'] } } }),
  ]);
  const stages = g(sellerByStage as any, 'procurementStage');

  // Mandal-wise activity (only within the selected / scoped districts)
  const mandals = await prisma.geoMandal.findMany({
    where: { ...(districtIds ? { districtId: { in: districtIds } } : {}), ...(q.mandalId ? { id: q.mandalId } : {}) },
    select: { id: true, name: true, districtId: true },
    orderBy: { name: 'asc' },
  });
  const byMandal = async (model: any, extra: object = {}) =>
    Object.fromEntries(
      ((await model.groupBy({ by: ['mandalId'], where: { ...base, ...extra }, _count: { _all: true } })) as any[]).map((r) => [r.mandalId, r._count._all])
    );
  const [mFarmers, mFarms, mAdvisory, mLabour, mBookings, mVisits, mTickets] = await Promise.all([
    byMandal(prisma.farmer, { profileType: 'FARMER' }),
    byMandal(prisma.farm),
    byMandal(prisma.advisoryCase),
    byMandal(prisma.labourRequest),
    byMandal(prisma.machineryBooking),
    byMandal(prisma.fieldVisit),
    byMandal(prisma.supportTicket),
  ]);
  const mandalActivity = mandals.map((m) => ({
    mandalId: m.id, mandal: m.name, districtId: m.districtId,
    farmers: mFarmers[m.id] ?? 0, farms: mFarms[m.id] ?? 0, advisory: mAdvisory[m.id] ?? 0, labourRequests: mLabour[m.id] ?? 0,
    machineryBookings: mBookings[m.id] ?? 0, fieldVisits: mVisits[m.id] ?? 0, supportTickets: mTickets[m.id] ?? 0,
  }));

  // District comparison (company-wide / multi-district viewers)
  const districtComparison = await Promise.all(
    districts.map(async (d) => {
      const w = { dataEnvironment: q.dataEnvironment, districtId: d.id };
      const [f, fa, adv, lr, mb] = await Promise.all([
        prisma.farmer.count({ where: { ...w, profileType: 'FARMER' } }),
        prisma.farm.count({ where: w }),
        prisma.advisoryCase.count({ where: { ...w, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
        prisma.labourRequest.count({ where: { ...w, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
        prisma.machineryBooking.count({ where: { ...w, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
      ]);
      return { districtId: d.id, district: d.name, operationalStatus: d.operationalStatus, farmers: f, farms: fa, openAdvisory: adv, pendingServiceRequests: lr + mb };
    })
  );

  // Monthly trend (last 6 months, IST) — registrations and advisory demand
  const monthStart = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  const [regRows, advRows] = await Promise.all([
    prisma.farmer.findMany({ where: { ...base, profileType: 'FARMER', createdAt: { gte: monthStart } }, select: { createdAt: true } }),
    prisma.advisoryCase.findMany({ where: { ...base, createdAt: { gte: monthStart } }, select: { createdAt: true } }),
  ]);
  const months = Array.from({ length: 6 }, (_, i) => new Date(today.getFullYear(), today.getMonth() - 5 + i, 1));
  const ym = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
  const trend = months.map((m) => {
    const k = ym(m);
    return {
      month: k,
      registrations: regRows.filter((r) => ym(r.createdAt) === k).length,
      advisoryRequests: advRows.filter((r) => ym(r.createdAt) === k).length,
    };
  });

  // Staff / expert workload
  const [expertLoad, visitLoad, ticketLoad] = await Promise.all([
    prisma.advisoryCase.groupBy({ by: ['assignedExpertId'], where: { ...base, status: { notIn: ['RESOLVED', 'CLOSED'] }, assignedExpertId: { not: null } }, _count: { _all: true } }),
    prisma.fieldVisit.groupBy({ by: ['assignedExpertId'], where: { ...base, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, assignedExpertId: { not: null } }, _count: { _all: true } }),
    prisma.supportTicket.groupBy({ by: ['assignedStaffId'], where: { ...base, status: { notIn: ['RESOLVED', 'CLOSED'] }, assignedStaffId: { not: null } }, _count: { _all: true } }),
  ]);
  const expertIds = [...new Set([...expertLoad, ...visitLoad].map((r) => r.assignedExpertId!))];
  const experts = await prisma.expert.findMany({ where: { id: { in: expertIds } }, select: { id: true, name: true } });
  const staffIds = ticketLoad.map((r) => r.assignedStaffId!);
  const staff = staffIds.length ? await prisma.admin.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : [];
  const workload = [
    ...experts.map((e) => ({
      id: e.id, name: e.name, kind: 'EXPERT',
      openCases: expertLoad.find((r) => r.assignedExpertId === e.id)?._count._all ?? 0,
      upcomingVisits: visitLoad.find((r) => r.assignedExpertId === e.id)?._count._all ?? 0,
      openTickets: 0,
    })),
    ...staff.map((s) => ({ id: s.id, name: s.name, kind: 'STAFF', openCases: 0, upcomingVisits: 0, openTickets: ticketLoad.find((r) => r.assignedStaffId === s.id)?._count._all ?? 0 })),
  ].sort((a, b) => b.openCases + b.upcomingVisits + b.openTickets - (a.openCases + a.upcomingVisits + a.openTickets));

  const upcomingVisits = await prisma.fieldVisit.findMany({
    where: { ...base, status: { in: ['SCHEDULED', 'ASSIGNED', 'RESCHEDULED'] }, scheduledDate: { gte: today } },
    orderBy: { scheduledDate: 'asc' },
    take: 8,
    select: { id: true, code: true, purpose: true, scheduledDate: true, status: true, villageId: true, farmer: { select: { name: true, farmerCode: true } } },
  });
  const villageNames = new Map(
    (await prisma.geoVillage.findMany({ where: { id: { in: upcomingVisits.map((v) => v.villageId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name])
  );

  // Finance — only for callers allowed to see financial KPIs
  let finance: unknown = null;
  if (has('finance.view') || has('analytics.financial.view')) {
    const orders = await prisma.order.groupBy({
      by: ['paymentStatus'],
      where: { dataEnvironment: q.dataEnvironment, ...dist, ...created('placedAt') },
      _count: { _all: true },
      _sum: { finalAmount: true },
    });
    finance = {
      byPaymentStatus: orders.map((o) => ({ status: o.paymentStatus, orders: o._count._all, amount: Math.round(o._sum.finalAmount ?? 0) })),
      collected: Math.round(orders.filter((o) => o.paymentStatus === 'SUCCESS').reduce((s, o) => s + (o._sum.finalAmount ?? 0), 0)),
    };
  }

  const pendingService = sum(labour, ['SUBMITTED', 'UNDER_REVIEW']) + sum(bookings, ['REQUESTED', 'UNDER_REVIEW']) + sum(advisory, ['NEW', 'PENDING']);

  return {
    meta: {
      dataEnvironment: q.dataEnvironment,
      isSynthetic: q.dataEnvironment !== 'PRODUCTION',
      districts: districts.map((d) => ({ id: d.id, name: d.name, operationalStatus: d.operationalStatus })),
      filters: { districtId: q.districtId ?? null, mandalId: q.mandalId ?? null, villageId: q.villageId ?? null, from: q.from ?? null, to: q.to ?? null },
      generatedAt: new Date().toISOString(),
      timezone: 'Asia/Kolkata',
    },
    kpis: {
      farmers, newFarmers30, newFarmersPrev30: farmers30Prev,
      activeDistricts: districts.filter((d) => ['ACTIVE_PILOT', 'ACTIVE'].includes(d.operationalStatus)).length,
      farms, farmAreaAcres: Math.round((farmArea._sum.areaAcres ?? 0) * 10) / 10,
      cropCycles: cyclesTotal, activeCropCycles: cyclesActive,
      labourTeams, labourTeamsAvailable: labourAvail,
      machineryListings: machinery, machineryAvailable: machineryAvail,
      soilReports: soilTotal, soilAwaitingReview: soilPending,
      advisoryOpen: sum(advisory, ['NEW', 'PENDING', 'ASSIGNED', 'UNDER_REVIEW', 'WAITING_FOR_INFORMATION']),
      advisoryNew: sum(advisory, ['NEW', 'PENDING']),
      pendingServiceRequests: pendingService,
      labourPending: sum(labour, ['SUBMITTED', 'UNDER_REVIEW']),
      machineryPending: sum(bookings, ['REQUESTED', 'UNDER_REVIEW']),
      visitsUpcoming30: visitsUpcoming, visitsCompleted30, visitsOverdue, visitsAwaitingExpert,
      ticketsOpen: sum(tickets, ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_FARMER', 'ESCALATED']),
      ticketsEscalated: tickets.ESCALATED ?? 0,
      recommendationsPendingApproval: recoPending,
      procurementOpenSeller: Object.entries(stages).filter(([k]) => !['COMPLETED', 'CANCELLED'].includes(k)).reduce((s, [, v]) => s + Number(v), 0),
      procurementCompleted: stages.COMPLETED ?? 0,
      procurementOpenBuyer: buyerOpen,
    },
    breakdowns: {
      advisoryByStatus: advisory, advisoryByPriority: g(advisoryByPriority, 'priority'), advisoryByCategory: g(advisoryByCategory, 'category'),
      labourByStatus: labour, machineryByStatus: bookings, ticketsByStatus: tickets, procurementByStage: stages,
      cropDistribution: cropDist
        .map((c) => ({ crop: cropName.get(c.cropId) ?? c.cropId, cycles: c._count._all, areaAcres: Math.round((c._sum.areaAcres ?? 0) * 10) / 10 }))
        .sort((a, b) => b.areaAcres - a.areaAcres),
    },
    mandalActivity,
    districtComparison,
    trend,
    workload: workload.slice(0, 12),
    upcomingVisits: upcomingVisits.map((v) => ({ ...v, village: villageNames.get(v.villageId) ?? null })),
    finance,
  };
}
