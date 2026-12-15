/**
 * issue 139 (task hh5): a Vietnamese individual landlord's page (Landlord
 * page): the read of `GET /api/view/landlord?year=` (agent-tools/
 * landlordTax.ts `landlordView`), and the page's own reckoning:
 *
 * - the returns the owner files under the filing in force (Product/UX hh5
 *   ask 1 S2-2): twice a year, the two halves; once a year, or a year at or
 *   under 1 billion, the year. Opens on the one due next.
 * - Pacioli's suggestion for the allowance (the server's default spread:
 *   the tenants' contract amounts first, then the own leases from the
 *   earliest start, the first half before the second), so the owner's
 *   form can fill it in and save nothing.
 */
import type { CompanyView } from './views';
import type { Words3 } from './household';

export const isLandlord = (cv: CompanyView | null | undefined) =>
  cv?.organizationType === 'landlord';

export type LandlordPeriod = 'H1' | 'H2' | 'year';
export type LandlordFiling = 'twice' | 'once';

export interface LandlordNote {
  key: string;
  words: Words3;
}

export interface LandlordAppendixRow {
  no: number;
  lease: string;
  tenant: string;
  property: string;
  '04': string;
  '05': string | null;
  '06': string;
  '07': string;
  '08': { from: string; to: string };
  '09': string;
  '10': string;
  '11': string;
  '12': string;
  '13': string;
  ownerShare: number;
  severalYears: { spread: boolean } | null;
}

export type LandlordLineCode =
  | '10'
  | '11'
  | '12'
  | '13'
  | '14'
  | '15'
  | '16'
  | '17'
  | '18'
  | '19';
export const LANDLORD_LINES: readonly LandlordLineCode[] = [
  '10',
  '11',
  '12',
  '13',
  '14',
  '15',
  '16',
  '17',
  '18',
  '19',
];

export interface LandlordTenantFiled {
  lease: string;
  tenant: string;
  property: string;
  address: string;
  province: string;
  periodRent: string;
  yearRent: string;
  contractAllowance: string;
  allowanceUsed: string;
  tenantVat: string;
  tenantPit: string;
}

export interface LandlordPayment {
  province: string;
  ward: string | null;
  vat: string;
  pit: string;
  total: string;
  due: string;
}

/** One period's 01/BĐS preview (get_landlord_tax). */
export interface LandlordTax {
  year: number;
  period: LandlordPeriod;
  span: { from: string; to: string };
  box: 'notice' | 'over';
  yearRevenue: string;
  threshold: { amount: string; basis: string };
  over: boolean;
  filing: { value: LandlordFiling; chosen: boolean };
  allowance: {
    chosen: boolean;
    mode: string;
    limit: string;
    tenantContracts: string;
    pool: string;
    carriedToNext: string;
  };
  lines: Record<LandlordLineCode, string>;
  appendix: {
    rows: LandlordAppendixRow[];
    totals: Record<
      '14' | '15' | '16' | '17' | '18' | '19' | '20' | '21' | '22',
      string
    >;
  };
  payments: LandlordPayment[];
  tenantFiled: LandlordTenantFiled[];
  due: { date: string; words: Words3 };
  notes: LandlordNote[];
  reading: Words3;
  checks: { key: string; ok: boolean }[];
}

export interface LandlordProperty {
  name: string;
  address: string;
  ward: string | null;
  province: string;
  countryCode: string | null;
  propertyType: string;
  ownerShare: number;
  disabled: boolean;
}

export interface LandlordLease {
  name: string;
  property: string;
  tenant: string;
  tenantKind: 'organization' | 'individual';
  fromDate: string;
  toDate: string;
  rent: string;
  rentEvery: number;
  spreadPrepaid: boolean;
  contractValue: string | null;
  contractValueUsed: string;
  tenantFiles: boolean;
  contractAllowance: string | null;
  deposit: string | null;
  severalYears: boolean;
}

export interface LandlordYearSetup {
  year: number;
  filing: LandlordFiling;
  allowanceMode: 'byStartDate' | 'own';
  allowances: { lease: string; amount: string }[];
  approverId: string | null;
  actionId: string | null;
}

/** The landlord page's one read. */
export interface LandlordView {
  year: number;
  today: string;
  properties: LandlordProperty[];
  leases: LandlordLease[];
  figures: Record<LandlordPeriod, LandlordTax> | null;
  refusal: { reason: string; words: Words3 } | null;
  setup: {
    year: number;
    inTable: boolean;
    setup: LandlordYearSetup | null;
  } | null;
}

/** The server's refusal for a company that isn't a landlord, as a type. */
export function notLandlordType(err: unknown): string | false {
  const e = err as { details?: unknown } | null;
  const d = (e?.details ?? null) as {
    reason?: unknown;
    organizationType?: unknown;
  } | null;
  if (d?.reason !== 'NOT_LANDLORD') return false;
  return typeof d.organizationType === 'string' ? d.organizationType : '';
}

/** The due date of a period's return (Decree 68/2026 Art. 8(3)(d)). */
export const landlordDue = (year: number, p: LandlordPeriod) =>
  p === 'H1' ? `${year}-07-31` : `${year + 1}-01-31`;

/**
 * Product/UX hh5 ask 1 S2-2: the returns the owner files, under the filing
 * in force (chosen or Pacioli's default): twice, the halves; once, or the
 * year at or under 1 billion, the year.
 */
export function periodsFiled(v: LandlordView): LandlordPeriod[] {
  const y = v.figures?.year;
  if (!y) return [];
  return y.over && y.filing.value === 'twice' ? ['H1', 'H2'] : ['year'];
}

/** The return due next on `today` among those filed (the page opens on it). */
export function periodDueNext(
  v: LandlordView,
  today: string
): LandlordPeriod | null {
  const list = periodsFiled(v);
  if (!list.length) return null;
  return (
    list.find((p) => landlordDue(v.year, p) >= today) ?? list[list.length - 1]
  );
}

/** Whole đồng from a money string ("90500000.00" → 90500000n). */
export const dongOf = (v: string | null | undefined): bigint =>
  v ? BigInt(String(v).split('.')[0] || '0') : 0n;

/**
 * Pacioli's suggestion: what each own lease deducts for the year under the
 * default spread (the pool after the tenants' contract amounts; the leases
 * from the earliest start, the first half before the second; never more
 * than a lease's rent). `rows` in start order, each with its halves' rent.
 */
export function suggestAllowance(
  pool: bigint,
  rows: { lease: string; H1: bigint; H2: bigint }[]
): Map<string, bigint> {
  const out = new Map(rows.map((r) => [r.lease, 0n]));
  let left = pool;
  for (const half of ['H1', 'H2'] as const)
    for (const r of rows) {
      if (left <= 0n) break;
      const take = r[half] < left ? r[half] : left;
      out.set(r.lease, (out.get(r.lease) ?? 0n) + take);
      left -= take;
    }
  return out;
}

/** The own leases' halves, from the view's H1 and H2 appendices. */
export function ownLeaseHalves(v: LandlordView) {
  const f = v.figures;
  if (!f) return [];
  const h1 = new Map(f.H1.appendix.rows.map((r) => [r.lease, dongOf(r['09'])]));
  const h2 = new Map(f.H2.appendix.rows.map((r) => [r.lease, dongOf(r['09'])]));
  return f.year.appendix.rows.map((r) => ({
    lease: r.lease,
    tenant: r.tenant,
    address: r['04'],
    year: dongOf(r['09']),
    H1: h1.get(r.lease) ?? 0n,
    H2: h2.get(r.lease) ?? 0n,
  }));
}

/** The year's rent as a share of the 1 billion, 0–999 (the meter). */
export function percentOfThreshold(t: LandlordTax): number {
  const limit = dongOf(t.threshold.amount);
  if (limit === 0n) return 0;
  return Number((dongOf(t.yearRevenue) * 1000n) / limit) / 10;
}
