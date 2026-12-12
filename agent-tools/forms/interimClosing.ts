/**
 * Pacioli (#123, task p123; team/task/p123/plan.md): the Form 1065
 * preview's interim closing of the books (26 CFR §1.706-4(a)(3)(iii), the
 * default when no proration is selected): the year cut at each change of
 * the partners' shares, each part's results split by that part's shares.
 *
 * - **Parts:** from the partners' first day in the year, cut at each
 *   recorded change. A change recorded "from 2025-04-01" is the transfer
 *   at the end of 2025-03-31 (the calendar-day convention,
 *   §1.706-4(c)(1)(i)): the day before keeps the old shares. Next parts
 *   with the same shares are one part.
 * - **Split:** each part's figure by largest remainder over that part's
 *   profit shares, or its loss shares when the part's line 23 is a loss
 *   (as the year's split reads its line 23).
 * - **The year's rounding:** a part figured alone may differ from the
 *   year by a cent (the meals limit rounds once a year): the difference
 *   goes to the last part, and the part says so, so the partners' figures
 *   still add up to the year's.
 */
import { largestRemainder, q } from 'models/ownership/dayShares';
import {
  PartnerChange,
  PartnerLine,
  partnersOn,
} from 'models/partnership/partners';
import { addDays } from 'models/ownership/dayShares';

export interface Part {
  fromDate: string;
  toDate: string;
  partners: PartnerLine[];
}

const sameShares = (a: PartnerLine[], b: PartnerLine[]) =>
  a.length === b.length &&
  a.every((p) =>
    b.some(
      (x) =>
        x.party === p.party &&
        x.profitShare === p.profitShare &&
        x.lossShare === p.lossShare
    )
  );

/** The parts of `fromDate`..`toDate`, cut at each change of shares. */
export function partsOf(
  changes: PartnerChange[],
  fromDate: string,
  toDate: string
): Part[] {
  const starts = [
    fromDate,
    ...changes
      .map((c) => c.effectiveFrom)
      .filter((d) => d > fromDate && d <= toDate),
  ];
  const parts: Part[] = [];
  [...new Set(starts)].sort().forEach((start, i, all) => {
    const end = i + 1 < all.length ? addDays(all[i + 1], -1) : toDate;
    const partners = partnersOn(changes, start)?.partners ?? [];
    const last = parts[parts.length - 1];
    if (last && sameShares(last.partners, partners)) last.toDate = end;
    else parts.push({ fromDate: start, toDate: end, partners });
  });
  return parts;
}

/** A part with its figures: line 23 and each shared Schedule K line, in cents. */
export interface FiguredPart extends Part {
  line23: bigint;
  lines: Record<string, bigint>;
}

export interface SplitPart extends FiguredPart {
  basis: 'profit' | 'loss';
  /** The cents moved in from the year's rounding, by line (none: empty). */
  adjustments: Record<string, bigint>;
  /** Each partner's share in force (hundredths of a percent). */
  shares: { party: string; share: number }[];
  /** Each line's split, by partner. */
  amounts: Record<string, Map<string, bigint>>;
}

/**
 * Each part split by its shares; `year` holds the year's line 23 ('23')
 * and each shared line. Null when a part with a figure has no one to share
 * it (no partner with a share then).
 */
export function splitParts(
  parts: FiguredPart[],
  year: Record<string, bigint>
): { parts: SplitPart[]; by: Record<string, Map<string, bigint>> } | null {
  if (!parts.length) return null;
  const lineKeys = Object.keys(year);
  // The year's rounding into the last part.
  const last = parts.length - 1;
  const adjustments: Record<string, bigint> = {};
  const figured = parts.map((p) => ({
    ...p,
    lines: { ...p.lines, '23': p.line23 } as Record<string, bigint>,
  }));
  for (const l of lineKeys) {
    const sum = figured.reduce((t, p) => t + (p.lines[l] ?? 0n), 0n);
    const diff = year[l] - sum;
    if (diff !== 0n) {
      adjustments[l] = diff;
      figured[last].lines[l] = (figured[last].lines[l] ?? 0n) + diff;
    }
  }
  const by: Record<string, Map<string, bigint>> = {};
  const out: SplitPart[] = [];
  for (const [i, p] of figured.entries()) {
    const line23 = p.lines['23'];
    const basis = line23 < 0n ? 'loss' : 'profit';
    const key = basis === 'loss' ? 'lossShare' : 'profitShare';
    const holders = p.partners.filter((x) => x[key] > 0);
    const total = holders.reduce((t, x) => t + x[key], 0);
    const amounts: Record<string, Map<string, bigint>> = {};
    for (const l of lineKeys) {
      const v = p.lines[l] ?? 0n;
      if (!holders.length) {
        if (v !== 0n) return null;
        amounts[l] = new Map();
        continue;
      }
      amounts[l] = largestRemainder(
        v,
        holders.map((x) => ({
          party: x.party,
          f: q(BigInt(x[key]), BigInt(total)),
        }))
      );
      const sum = (by[l] ??= new Map());
      for (const [party, a] of amounts[l])
        sum.set(party, (sum.get(party) ?? 0n) + a);
    }
    const { lines, ...rest } = p;
    out.push({
      ...rest,
      line23,
      lines: Object.fromEntries(
        Object.entries(lines).filter(([l]) => l !== '23')
      ),
      basis,
      adjustments: i === last ? adjustments : {},
      shares: holders.map((x) => ({ party: x.party, share: x[key] })),
      amounts,
    });
  }
  for (const l of lineKeys) by[l] ??= new Map();
  return { parts: out, by };
}
