import { FarmBookJson } from '../../api/farmRecords.api.js';

/** English names for the app's crop, category and type ids. Unknown ids (newer app versions) are spelled out. */
const CROPS: Record<string, string> = {
  paddy: 'Paddy',
  chilli: 'Chilli',
  cotton: 'Cotton',
  maize: 'Maize',
  groundnut: 'Groundnut',
  redgram: 'Red gram',
  tomato: 'Tomato',
  onion: 'Onion',
  wheat: 'Wheat',
  sugarcane: 'Sugarcane',
  soybean: 'Soybean',
  mustard: 'Mustard',
  gram: 'Bengal gram',
  vegetables: 'Vegetables',
  mango: 'Mango',
  banana: 'Banana',
  coconut: 'Coconut',
  citrus: 'Citrus',
  guava: 'Guava',
  pomegranate: 'Pomegranate',
  other: 'Other crop',
};

const LABELS: Record<string, string> = {
  // expense categories
  seeds: 'Seeds',
  fertilizer: 'Fertilizer',
  pesticide: 'Pesticide',
  labour: 'Labour',
  machinery: 'Machinery',
  irrigation: 'Irrigation',
  transport: 'Transport',
  landPrep: 'Land preparation',
  harvesting: 'Harvesting',
  landRent: 'Land rent',
  loanInterest: 'Loan interest',
  watchman: 'Watchman',
  // activities
  sowing: 'Sowing',
  transplanting: 'Transplanting',
  spraying: 'Spraying',
  weeding: 'Weeding',
  fertilizing: 'Fertilizing',
  pruning: 'Pruning',
  // problems
  pest: 'Pest',
  disease: 'Disease',
  heavyRain: 'Heavy rain',
  drought: 'Drought',
  hailstorm: 'Hailstorm',
  strongWind: 'Strong wind',
  // seasons, units, record kinds
  kharif: 'Kharif',
  rabi: 'Rabi',
  summer: 'Summer',
  orchard: 'Orchard',
  quintal: 'quintal',
  kg: 'kg',
  tonne: 'tonne',
  bag: 'bag',
  expense: 'Expense',
  activity: 'Work',
  harvest: 'Harvest',
  sale: 'Sale',
  problem: 'Problem',
  other: 'Other',
};

/** "droneSpraying" → "Drone spraying" */
const spell = (id: string) => {
  const s = id.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const cropLabel = (id: string | null | undefined) => (id ? CROPS[id] ?? spell(id) : '—');
export const label = (id: string | null | undefined) => (id ? LABELS[id] ?? spell(id) : '—');

type Rec = FarmBookJson['records'][number];

/** Money out of the farmer's pocket (expense, work, pest) — as the app counts it. */
export const spendOf = (r: Rec) => (r.kind === 'expense' || r.kind === 'activity' || r.kind === 'problem' ? r.amount ?? 0 : 0);

/** Sale value — as the app counts it. */
export const incomeOf = (r: Rec) => {
  if (r.kind !== 'sale') return 0;
  if (r.amount != null) return r.amount;
  if (r.quantity != null && r.pricePerUnit != null) return r.quantity * r.pricePerUnit;
  return 0;
};

/** What a buyer still owes (sale) or the farmer still owes a shop (expense). */
export const outstandingOf = (r: Rec) => {
  if (r.kind === 'sale') {
    const income = incomeOf(r);
    if (r.paymentStatus !== 'pending') return 0;
    return Math.max(0, income - Math.min(income, r.receivedAmount ?? 0));
  }
  if (r.kind === 'expense' && r.paymentStatus === 'pending') {
    const spend = spendOf(r);
    return Math.max(0, spend - Math.min(spend, r.paidAmount ?? 0));
  }
  return 0;
};

/** The calendar date the farmer gave (the app stores local dates without a time zone). */
export const recordDay = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** One line describing what the record is about. */
export function recordDetails(r: Rec): string {
  const qty = r.quantity != null ? `${r.quantity.toLocaleString('en-IN')} ${label(r.unit || 'quintal')}` : null;
  switch (r.kind) {
    case 'expense':
      return [label(r.expenseCategory), r.shopName ? `at ${r.shopName}` : null, r.lumpSum ? 'whole-lot' : null].filter(Boolean).join(' · ');
    case 'activity': {
      const crew = r.workers ? `${r.workers} workers${r.days ? ` × ${r.days} days` : ''}` : null;
      return [label(r.activityType), crew].filter(Boolean).join(' · ');
    }
    case 'harvest':
      return [qty, r.grade ? `Grade ${r.grade.toUpperCase()}` : null].filter(Boolean).join(' · ') || 'Harvest';
    case 'sale':
      return [qty, r.pricePerUnit != null ? `@ ₹${r.pricePerUnit.toLocaleString('en-IN')}` : null, r.buyerName ? `to ${r.buyerName}` : null]
        .filter(Boolean)
        .join(' · ') || 'Sale';
    case 'problem':
      return label(r.problemType);
    default:
      return label(r.kind);
  }
}
