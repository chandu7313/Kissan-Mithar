import { ENV_TABLES, prisma } from '../config/db.js';
import { requestDataEnvironment } from '../middleware/dataView.js';

/** Statuses that mean a service request or consultation is finished. CANCELLED is neither finished nor active. */
const FINISHED = new Set(['COMPLETED', 'PLAN_READY', 'DIAGNOSED']);

/** Active and completed counts across service types: every status that is neither finished nor cancelled is active. */
export const activeAndCompleted = (breakdowns: Array<{ byStatus: Record<string, number> }>) => {
  let active = 0;
  let completed = 0;
  for (const { byStatus } of breakdowns) {
    for (const [status, n] of Object.entries(byStatus)) {
      if (FINISHED.has(status)) completed += n;
      else if (status !== 'CANCELLED') active += n;
    }
  }
  return { active, completed };
};

export class AnalyticsService {
  /**
   * Generates a real-time analytics summary from the database (Backward-compatible)
   */
  static async getDashboardSummary() {
    // Execute sequentially to guarantee we only use 1 connection and prevent pool exhaustion
    const requestStatusCounts = await prisma.orchardRequest.groupBy({
      by: ['status'],
      _count: { _all: true },
    });

    const totalRequests = await prisma.orchardRequest.count();
    const activeConsultations = await prisma.consultation.count({ where: { status: 'SCHEDULED' } });
    const totalFarmers = await prisma.farmer.count();
    const totalExperts = await prisma.expert.count();

    // Map the status counts to variables for easy access
    let submittedCount = 0;
    let underReviewCount = 0;
    let expertAssignedCount = 0;
    let planReadyCount = 0;
    let completedCount = 0;

    for (const row of requestStatusCounts) {
      if (row.status === 'SUBMITTED') submittedCount = row._count._all;
      if (row.status === 'UNDER_REVIEW') underReviewCount = row._count._all;
      if (row.status === 'EXPERT_ASSIGNED') expertAssignedCount = row._count._all;
      if (row.status === 'PLAN_READY') planReadyCount = row._count._all;
      if (row.status === 'COMPLETED') completedCount = row._count._all;
    }

    // Compute average expert rating
    const expertStats = await prisma.expert.aggregate({
      _avg: { rating: true },
    });
    const avgRating = expertStats._avg.rating ? Number(expertStats._avg.rating.toFixed(1)) : 4.8;

    // Calculate Average Turnaround Time from COMPLETED and PLAN_READY requests
    const completedRequests = await prisma.orchardRequest.findMany({
      where: { status: { in: ['COMPLETED', 'PLAN_READY'] } },
      select: { submittedAt: true, updatedAt: true },
    });

    let avgTurnaroundDays = 0;
    if (completedRequests.length > 0) {
      const totalMs = completedRequests.reduce((acc, req) => {
        return acc + (req.updatedAt.getTime() - req.submittedAt.getTime());
      }, 0);
      avgTurnaroundDays = Number((totalMs / completedRequests.length / (1000 * 60 * 60 * 24)).toFixed(1));
    }

    // Get true crop demand from orchard report recommendations
    // Reports carry no provenance of their own; follow the parent request's environment
    const reports = await prisma.orchardReport.findMany({
      where: { orchardRequest: { dataEnvironment: requestDataEnvironment() } },
      select: { recommendedVarieties: true },
    });

    const cropCounter: Record<string, number> = {};
    for (const rep of reports) {
      const varieties = rep.recommendedVarieties as any[];
      if (Array.isArray(varieties)) {
        for (const item of varieties) {
          if (item?.crop) {
            const cropName = item.crop.trim();
            cropCounter[cropName] = (cropCounter[cropName] || 0) + 1;
          }
        }
      }
    }

    const totalCropMentions = Object.values(cropCounter).reduce((a, b) => a + b, 0) || 1;
    const cropDemand = Object.entries(cropCounter)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([crop, count]) => ({
        crop,
        percentage: Math.round((count / totalCropMentions) * 100),
      }));

    return {
      totalRequests,
      pendingReviews: submittedCount + underReviewCount,
      reportsCompleted: planReadyCount + completedCount,
      activeConsultations,
      totalFarmers,
      totalExperts,
      avgTurnaroundDays,
      farmerSatisfaction: avgRating,
      statusBreakdown: {
        SUBMITTED: submittedCount,
        UNDER_REVIEW: underReviewCount,
        EXPERT_ASSIGNED: expertAssignedCount,
        PLAN_READY: planReadyCount,
        COMPLETED: completedCount,
      },
      cropDemand,
    };
  }

  /**
   * Enterprise Multi-Service Executive Summary for Production Admin Control Center
   */
  static async getExecutiveSummary(timeRange: '7d' | '30d' | '90d' | 'all' = '30d') {
    let dateFilter: Date | null = null;
    const now = Date.now();

    if (timeRange === '7d') dateFilter = new Date(now - 7 * 24 * 60 * 60 * 1000);
    else if (timeRange === '30d') dateFilter = new Date(now - 30 * 24 * 60 * 60 * 1000);
    else if (timeRange === '90d') dateFilter = new Date(now - 90 * 24 * 60 * 60 * 1000);

    const timeWhere = dateFilter ? { createdAt: { gte: dateFilter } } : {};
    const submittedWhere = dateFilter ? { submittedAt: { gte: dateFilter } } : {};

    // 1. Farmer Metrics
    const [totalFarmers, newFarmersInPeriod, totalDevices, activeDevices] = await Promise.all([
      prisma.farmer.count(),
      dateFilter ? prisma.farmer.count({ where: timeWhere }) : prisma.farmer.count(),
      prisma.device.count(),
      prisma.device.count({
        where: { lastActive: { gte: new Date(now - 30 * 24 * 60 * 60 * 1000) } },
      }),
    ]);

    // 2. Service Volumes & Status Breakdown
    const [
      orchardCounts,
      fertilizerCounts,
      diseaseCounts,
      labourCounts,
      consultationCounts,
    ] = await Promise.all([
      prisma.orchardRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.fertilizerRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.diseaseRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.labourRequest.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.consultation.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const formatBreakdown = (counts: any[]) => {
      const map: Record<string, number> = {};
      let total = 0;
      for (const c of counts) {
        map[c.status] = c._count._all;
        total += c._count._all;
      }
      return { total, byStatus: map };
    };

    const orchards = formatBreakdown(orchardCounts);
    const fertilizers = formatBreakdown(fertilizerCounts);
    const diseases = formatBreakdown(diseaseCounts);
    const labour = formatBreakdown(labourCounts);
    const consultations = formatBreakdown(consultationCounts);

    // 3. AgriBazaar Marketplace
    const [
      totalListings,
      activeListings,
      totalProcurementRequests,
      activeProcurementRequests,
      totalMatches,
    ] = await Promise.all([
      prisma.agriProductListing.count(),
      prisma.agriProductListing.count({ where: { status: 'ACTIVE' } }),
      prisma.agriProductRequest.count(),
      prisma.agriProductRequest.count({
        where: {
          status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'SOURCING_IN_PROGRESS', 'SUPPLIER_IDENTIFIED'] },
        },
      }),
      prisma.agriProductRequestMatch.count({ where: { request: { dataEnvironment: requestDataEnvironment() } } }), // via the parent request's environment
    ]);

    // 4. Staffing
    const [totalAdmins, totalExperts] = await Promise.all([
      prisma.admin.count(),
      prisma.expert.count(),
    ]);

    // 5. Recent Operational Stream (Latest 8 items across services)
    const [recentOrchards, recentFertilizers, recentDiseases, recentLabour, recentConsultations] = await Promise.all([
      prisma.orchardRequest.findMany({
        take: 3,
        orderBy: { submittedAt: 'desc' },
        include: { farmer: { select: { name: true, phoneNumber: true, village: true } } },
      }),
      prisma.fertilizerRequest.findMany({
        take: 3,
        orderBy: { submittedAt: 'desc' },
        include: { farmer: { select: { name: true, phoneNumber: true, village: true } } },
      }),
      prisma.diseaseRequest.findMany({
        take: 3,
        orderBy: { submittedAt: 'desc' },
        include: { farmer: { select: { name: true, phoneNumber: true, village: true } } },
      }),
      prisma.labourRequest.findMany({
        take: 3,
        orderBy: { submittedAt: 'desc' },
        include: { farmer: { select: { name: true, phoneNumber: true, village: true } } },
      }),
      prisma.consultation.findMany({
        take: 3,
        orderBy: { createdAt: 'desc' },
        include: { farmer: { select: { name: true, phoneNumber: true, village: true } } },
      }),
    ]);

    const recentEvents = [
      ...recentOrchards.map((o) => ({
        id: o.id,
        service: 'ORCHARD_PLAN',
        serviceName: 'Orchard Survey',
        farmerName: o.farmer.name,
        village: o.farmer.village || 'N/A',
        status: o.status,
        timestamp: o.submittedAt,
      })),
      ...recentFertilizers.map((f) => ({
        id: f.id,
        service: 'FERTILIZER_GUIDE',
        serviceName: `Fertilizer (${f.cropType || 'Crop'})`,
        farmerName: f.farmer.name,
        village: f.farmer.village || 'N/A',
        status: f.status,
        timestamp: f.submittedAt,
      })),
      ...recentDiseases.map((d) => ({
        id: d.id,
        service: 'DISEASE_HELP',
        serviceName: `Crop Disease (${d.cropType || 'Pathology'})`,
        farmerName: d.farmer.name,
        village: d.farmer.village || 'N/A',
        status: d.status,
        timestamp: d.submittedAt,
      })),
      ...recentLabour.map((l) => ({
        id: l.id,
        service: 'LABOUR_REQUEST',
        serviceName: `Labour (${l.taskType})`,
        farmerName: l.farmer.name,
        village: l.farmer.village || 'N/A',
        status: l.status,
        timestamp: l.submittedAt,
      })),
      ...recentConsultations.map((c) => ({
        id: c.id,
        service: 'CONSULTATION',
        serviceName: `Expert consultation (${c.category})`,
        farmerName: c.farmer.name,
        village: c.farmer.village || 'N/A',
        status: c.status,
        timestamp: c.createdAt,
      })),
    ]
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, 10);

    const { active: totalActiveServiceRequests, completed: totalCompletedServiceRequests } = activeAndCompleted([
      orchards,
      fertilizers,
      diseases,
      labour,
      consultations,
    ]);

    return {
      timeRange,
      periodLabel: timeRange === '7d' ? 'Last 7 Days' : timeRange === '30d' ? 'Last 30 Days' : timeRange === '90d' ? 'Last 90 Days' : 'All Time',
      farmers: {
        total: totalFarmers,
        newInPeriod: newFarmersInPeriod,
        totalDevices,
        activeDevices30d: activeDevices,
      },
      services: {
        totalActive: totalActiveServiceRequests,
        totalCompleted: totalCompletedServiceRequests,
        orchards,
        fertilizers,
        diseases,
        labour,
        consultations,
      },
      bazaar: {
        totalListings,
        activeListings,
        totalProcurementRequests,
        activeProcurementRequests,
        totalMatches,
      },
      staff: {
        totalAdmins,
        totalExperts,
      },
      recentEvents,
    };
  }

  /**
   * Monthly time series + period-over-period deltas for the executive dashboard.
   * All figures are computed from live tables (no synthetic data).
   */
  static async getTrends(months = 6) {
    // Raw SQL bypasses the client's environment default, so filter by the current view here.
    // requestDataEnvironment() only ever returns PRODUCTION, DEMO or TEST, so it is safe to inline.
    const environment = requestDataEnvironment();
    const viewOnly = (table: string) => (ENV_TABLES.has(table) ? ` AND "dataEnvironment" = '${environment}'` : '');
    // Timestamp columns are stored as UTC without a time zone, while a JS Date parameter
    // arrives as timestamptz and would be shifted into the session time zone; pin it to UTC.
    const utc = (n: number) => `($${n}::timestamptz AT TIME ZONE 'UTC')`;
    const span = Math.min(Math.max(Math.floor(months), 3), 24);
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCMonth(start.getUTCMonth() - (span - 1));

    const monthly = async (table: string, column: string) => {
      const rows = await prisma.$queryRawUnsafe<Array<{ m: Date; c: bigint }>>(
        `SELECT date_trunc('month', "${column}") AS m, COUNT(*)::bigint AS c FROM "${table}" WHERE "${column}" >= ${utc(1)}${viewOnly(table)} GROUP BY 1`,
        start
      );
      return new Map(rows.map((r) => [new Date(r.m).toISOString().slice(0, 7), Number(r.c)]));
    };

    // Sequential to keep a single pooled connection (matches the rest of this service)
    const farmers = await monthly('farmers', 'createdAt');
    const orchards = await monthly('orchard_requests', 'submittedAt');
    const fertilizers = await monthly('fertilizer_requests', 'submittedAt');
    const diseases = await monthly('disease_requests', 'submittedAt');
    const labour = await monthly('labour_requests', 'submittedAt');
    const consultations = await monthly('consultations', 'createdAt');
    const listings = await monthly('agri_product_listings', 'createdAt');
    const procurement = await monthly('agri_product_requests', 'createdAt');

    const series = [];
    for (let i = 0; i < span; i++) {
      const d = new Date(start);
      d.setUTCMonth(start.getUTCMonth() + i);
      const key = d.toISOString().slice(0, 7);
      const services =
        (orchards.get(key) ?? 0) + (fertilizers.get(key) ?? 0) + (diseases.get(key) ?? 0) + (labour.get(key) ?? 0);
      series.push({
        month: key,
        label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
        farmers: farmers.get(key) ?? 0,
        serviceRequests: services,
        consultations: consultations.get(key) ?? 0,
        bazaar: (listings.get(key) ?? 0) + (procurement.get(key) ?? 0),
      });
    }

    // 30-day vs previous 30-day deltas
    const now = Date.now();
    const d30 = new Date(now - 30 * 86_400_000);
    const d60 = new Date(now - 60 * 86_400_000);
    const windowCount = async (table: string, column: string) => {
      const rows = await prisma.$queryRawUnsafe<Array<{ cur: bigint; prev: bigint }>>(
        `SELECT COUNT(*) FILTER (WHERE "${column}" >= ${utc(1)})::bigint AS cur,
                COUNT(*) FILTER (WHERE "${column}" >= ${utc(2)} AND "${column}" < ${utc(1)})::bigint AS prev
         FROM "${table}" WHERE "${column}" >= ${utc(2)}${viewOnly(table)}`,
        d30,
        d60
      );
      return { current: Number(rows[0]?.cur ?? 0), previous: Number(rows[0]?.prev ?? 0) };
    };
    const sum = (...xs: Array<{ current: number; previous: number }>) => ({
      current: xs.reduce((a, x) => a + x.current, 0),
      previous: xs.reduce((a, x) => a + x.previous, 0),
    });
    const withPct = (x: { current: number; previous: number }) => ({
      ...x,
      changePct: x.previous === 0 ? (x.current > 0 ? null : 0) : Math.round(((x.current - x.previous) / x.previous) * 100),
    });

    const deltas = {
      farmers: withPct(await windowCount('farmers', 'createdAt')),
      serviceRequests: withPct(
        sum(
          await windowCount('orchard_requests', 'submittedAt'),
          await windowCount('fertilizer_requests', 'submittedAt'),
          await windowCount('disease_requests', 'submittedAt'),
          await windowCount('labour_requests', 'submittedAt')
        )
      ),
      consultations: withPct(await windowCount('consultations', 'createdAt')),
      bazaar: withPct(sum(await windowCount('agri_product_listings', 'createdAt'), await windowCount('agri_product_requests', 'createdAt'))),
    };

    return { months: span, series, deltas, generatedAt: new Date().toISOString() };
  }
}
