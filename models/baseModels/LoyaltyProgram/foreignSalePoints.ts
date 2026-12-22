/**
 * Issue 290: posted sales in another currency whose points differ from the
 * rule (models/helpers.ts pointsAmountOf). Before v0.4.44 they were counted on
 * the sale's own amount: 762,000 points for 762,000 VND, 30 USD on books kept
 * in USD. Reads only; nothing here changes a point.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  loyaltyProgramEarningStatus,
  pointsEarnedOn,
  pointsShareReturned,
  readLoyaltyEntries,
  shortBetween,
} from '../../helpers';
import type { LoyaltyRead } from '../../helpers';
import type { LoyaltyProgram } from './LoyaltyProgram';

export interface ForeignSalePoints {
  party: string;
  sale: string;
  date: Date | string;
  currency: string;
  exchangeRate: number;
  /** The sale's total in its own currency, and in the books'. */
  total: Money;
  booksTotal: Money;
  program: string;
  /** The tier its points were earned on; null when it earned none. */
  tier: string | null;
  /** The points left of the sale, after what its returns took back. */
  points: number;
  /** Goods of it came back. */
  returned: boolean;
  /** It earned none. By its own amount that is right, but why it earned none
   * isn't recorded: the program can have been off then. */
  earnedNone: boolean;
  /** Those the rule gives, less its returns' share, and their tier; null when
   * the program's tiers have changed since, so it can't be worked out. */
  rule: { points: number; tier: string | null } | null;
  /** Of the points too many, those posted sales have used, and which sales. */
  used: { points: number; on: string[] };
}

export interface ForeignSalePointsRead {
  sales: ForeignSalePoints[];
  /** Per customer: the points used if every sale's too many went at once.
   * Not the sales' `used` added up: two may count the same use. */
  usedBy: Map<string, number>;
}

type Row = Record<string, unknown>;
type EntryRow = {
  invoice: string;
  loyaltyPoints: number;
  loyaltyProgramTier?: string;
  purchaseAmount: Money;
  postingDate: Date;
  expiryDate: Date;
};

const CHUNK = 500;
async function inChunks<T>(
  names: string[],
  read: (part: string[]) => Promise<T[]>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < names.length; i += CHUNK)
    out.push(...(await read(names.slice(i, i + CHUNK))));
  return out;
}

export async function foreignSalePoints(
  fyo: Fyo,
  only?: string
): Promise<ForeignSalePointsRead> {
  const found = await differing(fyo, only);
  const usedBy = new Map<string, number>();
  const reads = new Map<string, LoyaltyRead>();
  const sales: ForeignSalePoints[] = [];
  for (const { row, lot } of found) {
    let used: ForeignSalePoints['used'] = { points: 0, on: [] };
    if (lot) {
      const read =
        reads.get(row.party) ?? (await readLoyaltyEntries(fyo, row.party));
      reads.set(row.party, read);
      used = await usedOf(fyo, row.party, [lot], read);
    }
    sales.push({ ...row, used });
  }
  for (const [party, read] of reads) {
    const lots = found.flatMap((f) =>
      f.row.party === party && f.lot ? [f.lot] : []
    );
    usedBy.set(party, (await usedOf(fyo, party, lots, read)).points);
  }
  return { sales, usedBy };
}

type Lot = Pick<
  EntryRow,
  'invoice' | 'loyaltyPoints' | 'postingDate' | 'expiryDate'
>;

/** What posted sales would be short of were the points in `lots` gone. */
async function usedOf(
  fyo: Fyo,
  party: string,
  lots: Lot[],
  read: LoyaltyRead
): Promise<ForeignSalePoints['used']> {
  const short = await shortBetween(fyo, party, {}, { plus: lots }, read);
  return {
    points: short.reduce((sum, s) => sum + s.points, 0),
    on: short.map((s) => s.sale),
  };
}

/** Not a sale paid with points: it earns none, by either rule. */
async function differing(
  fyo: Fyo,
  only?: string
): Promise<{ row: Omit<ForeignSalePoints, 'used'>; lot: Lot | null }[]> {
  const company = fyo.singles.SystemSettings!.currency as string;
  const sales = (
    (await fyo.db.getAll(ModelNameEnum.SalesInvoice, {
      fields: [
        'name',
        'party',
        'date',
        'currency',
        'exchangeRate',
        'grandTotal',
        'baseGrandTotal',
        'loyaltyProgram',
        'returnAgainst',
        'redeemLoyaltyPoints',
      ],
      filters: {
        submitted: true,
        cancelled: false,
        currency: ['!=', company],
        ...(only ? { party: only } : {}),
      },
      orderBy: ['date', 'name'],
      order: 'asc',
    })) as Row[]
  ).filter(
    (s) =>
      s.currency &&
      // A return takes the program its customer is in then, or none.
      (s.returnAgainst || s.loyaltyProgram) &&
      !s.redeemLoyaltyPoints
  );
  if (!sales.length) return [];

  const returns = new Map<string, Row[]>();
  for (const s of sales)
    if (s.returnAgainst) {
      const sale = s.returnAgainst as string;
      returns.set(sale, [...(returns.get(sale) ?? []), s]);
    }
  const entries = new Map<string, EntryRow[]>();
  const names = sales.map((s) => s.name as string);
  for (const e of await inChunks(
    names,
    async (part) =>
      (await fyo.db.getAll(ModelNameEnum.LoyaltyPointEntry, {
        fields: [
          'invoice',
          'loyaltyPoints',
          'loyaltyProgramTier',
          'purchaseAmount',
          'postingDate',
          'expiryDate',
        ],
        filters: { invoice: ['in', part] },
      })) as unknown as EntryRow[]
  ))
    entries.set(e.invoice, [...(entries.get(e.invoice) ?? []), e]);

  const programs = new Map<string, LoyaltyProgram | null>();
  const programOf = async (name: string) => {
    if (!programs.has(name))
      programs.set(
        name,
        (await fyo.db.exists(ModelNameEnum.LoyaltyProgram, name))
          ? ((await fyo.doc.getDoc(
              ModelNameEnum.LoyaltyProgram,
              name
            )) as LoyaltyProgram)
          : null
      );
    return programs.get(name)!;
  };

  const sum = (list: EntryRow[]) =>
    list.reduce((n, e) => n + Number(e.loyaltyPoints || 0), 0);
  const out: { row: Omit<ForeignSalePoints, 'used'>; lot: Lot | null }[] = [];
  for (const s of sales) {
    if (s.returnAgainst) continue;
    const name = s.name as string;
    const total = s.grandTotal as Money;
    const booksTotal = s.baseGrandTotal as Money;
    const own = entries.get(name) ?? [];
    // Counted by the rule already: its entry says the books' amount.
    if (own.length && own.every((e) => e.purchaseAmount.eq(booksTotal)))
      continue;

    const program = await programOf(s.loyaltyProgram as string);
    const byRule = program && pointsEarnedOn(program, booksTotal);
    const byOwn = program && pointsEarnedOn(program, total);
    const earned = sum(own);
    if (!own.length) {
      // It earned nothing. Its own amount was under every tier, and the
      // books' isn't: too few. Anything else had another reason.
      if (!program || byOwn || !byRule?.points) continue;
      // Off, used up or outside its dates now: then it may have been then.
      const now = loyaltyProgramEarningStatus(program, s.date as Date);
      if (!now.eligible) continue;
    }

    const back = returns.get(name) ?? [];
    const returned = back.reduce(
      (n, r) => n + Math.abs((r.grandTotal as Money).float),
      0
    );
    const left =
      earned +
      back.reduce((n, r) => n + sum(entries.get(r.name as string) ?? []), 0);
    // What it earned tells whether the tiers are still those of then.
    const known = !!program && same(earned, byOwn?.points ?? 0);
    const ruled = byRule?.points ?? 0;
    const right =
      ruled - pointsShareReturned(ruled, returned, Math.abs(total.float));
    if (known ? same(left, right) : !left) continue;

    const tooMany = known ? left - right : 0;
    out.push({
      row: {
        party: s.party as string,
        sale: name,
        date: s.date as Date,
        currency: s.currency as string,
        exchangeRate: Number(s.exchangeRate),
        total,
        booksTotal,
        program: s.loyaltyProgram as string,
        tier: own[0]?.loyaltyProgramTier ?? null,
        points: left,
        returned: back.length > 0,
        earnedNone: !own.length,
        rule: known
          ? { points: right, tier: byRule?.tier.tierName ?? null }
          : null,
      },
      lot:
        tooMany > 0
          ? {
              invoice: name,
              loyaltyPoints: -tooMany,
              postingDate: own[0].postingDate,
              expiryDate: own[0].expiryDate,
            }
          : null,
    });
  }
  return out;
}

/** Points are whole; a tier's 0.5 a unit may leave a part of one. */
const same = (a: number, b: number) => Math.abs(a - b) < 1;
