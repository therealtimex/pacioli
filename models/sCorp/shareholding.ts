/**
 * Pacioli (#101 part 1, tools r152; team/tools-dev/plan-101-scorp.md §2,
 * §5): an S corporation's shareholders, by day, and their share-days.
 *
 * - **Stored:** each Shareholding row sets one party's count of shares
 *   from a day (`effectiveFrom`). The count on a day is the party's last
 *   row in force (ties: the later recorded). Rows are never rewritten.
 *   The approver writes them (agent-tools/shareholding.ts).
 * - **The day rule** (Instructions for Form 1120-S (2025), "Shareholder's
 *   Pro Rata Share Items", General Rule): items are "allocated to a
 *   shareholder on a daily basis, according to the number of shares of
 *   stock held by the shareholder on each day", and "Shareholders who
 *   dispose of stock are treated as shareholders for the day of their
 *   disposition". A transfer on day D is therefore held by the buyer from
 *   D+1 (`transferEffectiveFrom`); an issue counts from its own day.
 * - **Share-days:** over a range, each shareholder's fraction is
 *   Σ over days (their shares ÷ all shares that day) ÷ the days: exact, as
 *   a rational (BigInt), so nothing is lost to rounding before the end.
 * - **The allocation** (`allocateByShareDays`): an amount in cents split
 *   by those fractions, rounded by largest remainder so the parts add up
 *   to the amount exactly (K-1 box 1 against page 1 line 22, part 2).
 *   Part 1 keeps it internal (the lead, plan decision 3): no amount is
 *   shown until line 22 comes from the books.
 */
import type { Fyo } from 'fyo';
import { storedCalendarDate } from 'utils/dates';

export const SHAREHOLDING = 'Shareholding';
export const SHAREHOLDING_KINDS = [
  'issued',
  'transferred',
  'correction',
] as const;
export type ShareholdingKind = typeof SHAREHOLDING_KINDS[number];

export interface ShareholdingRow {
  seq: number;
  party: string;
  shares: number;
  effectiveFrom: string;
  kind: ShareholdingKind;
  changeDate: string;
  approverId: string;
  reason: string;
  actionId: string | null;
}

// The stored calendar day, never a Date's local getters (west of UTC they
// give the day before; agent-tools/tools/us990.ts r129).
const isoOf = (v: unknown): string =>
  v instanceof Date
    ? storedCalendarDate(v) ?? ''
    : String(v ?? '').slice(0, 10);

/** Every row, oldest day first (then as recorded). */
export async function shareholdingHistory(
  fyo: Fyo
): Promise<ShareholdingRow[]> {
  const rows = (await fyo.db.getAllRaw(SHAREHOLDING, {
    fields: [
      'name',
      'party',
      'shares',
      'effectiveFrom',
      'kind',
      'changeDate',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      seq: Number(r.name),
      party: String(r.party),
      shares: Number(r.shares),
      effectiveFrom: isoOf(r.effectiveFrom),
      kind: r.kind as ShareholdingKind,
      changeDate: isoOf(r.changeDate),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      actionId: (r.actionId as string) || null,
    }))
    .sort(
      (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
    );
}

/** A row as readers see it (no internal sequence). */
export function shareholdingView(r: ShareholdingRow) {
  return {
    party: r.party,
    shares: r.shares,
    effectiveFrom: r.effectiveFrom,
    kind: r.kind,
    changeDate: r.changeDate,
    approverId: r.approverId,
    reason: r.reason,
    actionId: r.actionId,
  };
}

/** An ISO day plus n days (UTC arithmetic, no zone). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The days from `from` to `to`, both counted. */
export function daysBetween(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000
    ) + 1
  );
}

/** The day a transfer on `date` is held from by its buyer (the seller holds on `date`). */
export const transferEffectiveFrom = (date: string) => addDays(date, 1);

/** Each party's shares on a day (parties holding none left out), by name. */
export function holdingsOn(
  rows: ShareholdingRow[],
  day: string
): Map<string, number> {
  const last = new Map<string, ShareholdingRow>();
  for (const r of rows) {
    if (r.effectiveFrom > day) continue;
    const had = last.get(r.party);
    if (
      !had ||
      r.effectiveFrom > had.effectiveFrom ||
      (r.effectiveFrom === had.effectiveFrom && r.seq > had.seq)
    )
      last.set(r.party, r);
  }
  return new Map(
    [...last.values()]
      .filter((r) => r.shares > 0)
      .sort((a, b) => a.party.localeCompare(b.party))
      .map((r) => [r.party, r.shares])
  );
}

/* An exact fraction, BigInt over BigInt. */
interface Q {
  n: bigint;
  d: bigint;
}
const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
};
const q = (n: bigint, d: bigint): Q => {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
const add = (a: Q, b: Q): Q => q(a.n * b.d + b.n * a.d, a.d * b.d);

export interface ShareDaysOf {
  party: string;
  /** Σ shares × days held, over the range. */
  shareDays: number;
  /** The exact fraction of the range's items, as numerator/denominator. */
  fraction: { numerator: string; denominator: string };
  /**
   * That fraction in percent, 4 decimals (largest remainder): the parts add
   * up to 100.0000 when every day has shareholders; otherwise to the
   * share of the days that had (`daysWithoutShares` says how many didn't).
   */
  percent: string;
}

export interface ShareDaysOver {
  fromDate: string;
  toDate: string;
  days: number;
  /** Stretches of days with the same holdings, in order. */
  stretches: {
    fromDate: string;
    toDate: string;
    days: number;
    totalShares: number;
  }[];
  /** Days in the range when no one held a share (none in a real S corporation). */
  daysWithoutShares: number;
  shareholders: ShareDaysOf[];
}

/**
 * Largest remainder: `total` units split by exact fractions (summing to 1),
 * each the floor of its share plus one for the largest remainders (ties:
 * the earlier party by name). `total` may be negative (a loss).
 */
function largestRemainder(
  total: bigint,
  parts: { party: string; f: Q }[]
): Map<string, bigint> {
  const sign = total < 0n ? -1n : 1n;
  const abs = total * sign;
  const floors = parts.map((p) => {
    const exact = { n: abs * p.f.n, d: p.f.d };
    const floor = exact.n / exact.d;
    return {
      party: p.party,
      floor,
      rem: q(exact.n - floor * exact.d, exact.d),
    };
  });
  let left = abs - floors.reduce((s, x) => s + x.floor, 0n);
  const order = [...floors].sort((a, b) => {
    const c = b.rem.n * a.rem.d - a.rem.n * b.rem.d;
    return c > 0n ? 1 : c < 0n ? -1 : a.party.localeCompare(b.party);
  });
  const out = new Map(floors.map((x) => [x.party, x.floor]));
  for (const x of order) {
    if (left <= 0n) break;
    out.set(x.party, out.get(x.party)! + 1n);
    left -= 1n;
  }
  return new Map([...out].map(([k, v]) => [k, v * sign]));
}

/** Each shareholder's exact fraction over a range (internal). */
function fractions(
  rows: ShareholdingRow[],
  fromDate: string,
  toDate: string
): {
  days: number;
  stretches: ShareDaysOver['stretches'];
  daysWithoutShares: number;
  shareDays: Map<string, number>;
  f: Map<string, Q>;
} {
  const days = daysBetween(fromDate, toDate);
  // The days holdings change on, inside the range.
  const cuts = [
    ...new Set(
      rows
        .map((r) => r.effectiveFrom)
        .filter((d) => d > fromDate && d <= toDate)
    ),
  ].sort();
  const starts = [fromDate, ...cuts];
  const stretches: ShareDaysOver['stretches'] = [];
  const shareDays = new Map<string, number>();
  const f = new Map<string, Q>();
  let daysWithoutShares = 0;
  starts.forEach((start, i) => {
    const end = i + 1 < starts.length ? addDays(starts[i + 1], -1) : toDate;
    const n = daysBetween(start, end);
    const held = holdingsOn(rows, start);
    const total = [...held.values()].reduce((s, v) => s + v, 0);
    stretches.push({
      fromDate: start,
      toDate: end,
      days: n,
      totalShares: total,
    });
    if (!total) {
      daysWithoutShares += n;
      return;
    }
    for (const [party, shares] of held) {
      shareDays.set(party, (shareDays.get(party) ?? 0) + shares * n);
      const part = q(BigInt(shares * n), BigInt(total * days));
      f.set(party, f.has(party) ? add(f.get(party)!, part) : part);
    }
  });
  return { days, stretches, daysWithoutShares, shareDays, f };
}

/** The shareholders' share-days and percentages over a range. */
export function shareDaysOver(
  rows: ShareholdingRow[],
  fromDate: string,
  toDate: string
): ShareDaysOver {
  const x = fractions(rows, fromDate, toDate);
  const parties = [...x.f.keys()].sort((a, b) => a.localeCompare(b));
  // Percent to 4 decimals: 1,000,000 units = 100.0000 %, by largest
  // remainder over the parts of the days someone held shares.
  const held = parties.map((party) => ({ party, f: x.f.get(party)! }));
  const covered = held.reduce<Q>((s, p) => add(s, p.f), { n: 0n, d: 1n });
  const units = covered.n
    ? largestRemainder(
        (1_000_000n * covered.n) / covered.d,
        held.map((p) => ({
          party: p.party,
          f: q(p.f.n * covered.d, p.f.d * covered.n),
        }))
      )
    : new Map<string, bigint>();
  const pct = (u: bigint) => {
    const s = u.toString().padStart(5, '0');
    return `${s.slice(0, -4)}.${s.slice(-4)}`;
  };
  return {
    fromDate,
    toDate,
    days: x.days,
    stretches: x.stretches,
    daysWithoutShares: x.daysWithoutShares,
    shareholders: parties.map((party) => ({
      party,
      shareDays: x.shareDays.get(party) ?? 0,
      fraction: {
        numerator: x.f.get(party)!.n.toString(),
        denominator: x.f.get(party)!.d.toString(),
      },
      percent: pct(units.get(party) ?? 0n),
    })),
  };
}

export class ShareAllocationError extends Error {
  code: 'DAYS_WITHOUT_SHARES' | 'NO_SHAREHOLDERS';
  constructor(code: ShareAllocationError['code'], message: string) {
    super(message);
    this.name = 'ShareAllocationError';
    this.code = code;
  }
}

/**
 * An amount in cents (K-1 box 1: page 1 line 22) split per share, per day
 * over the range; the parts add up to the amount exactly. Refused when a
 * day of the range has no shareholder: its share would go to no one.
 */
export function allocateByShareDays(
  rows: ShareholdingRow[],
  fromDate: string,
  toDate: string,
  amountCents: number
): Map<string, number> {
  const x = fractions(rows, fromDate, toDate);
  if (!x.f.size)
    throw new ShareAllocationError(
      'NO_SHAREHOLDERS',
      `No shareholder held shares from ${fromDate} to ${toDate}, so nothing can be allocated.`
    );
  if (x.daysWithoutShares)
    throw new ShareAllocationError(
      'DAYS_WITHOUT_SHARES',
      `On ${x.daysWithoutShares} day(s) from ${fromDate} to ${toDate} no shareholder held shares, so those days' part would go to no one. Record the shareholders from the year's first day.`
    );
  const parts = [...x.f]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([party, f]) => ({ party, f }));
  return new Map(
    [...largestRemainder(BigInt(Math.round(amountCents)), parts)].map(
      ([k, v]) => [k, Number(v)]
    )
  );
}
