/**
 * Issue 329: what Vietnam's year starts (4212 to 4211, models/closing/
 * yearEnd.ts) have moved, and what is still to move. Read only.
 *
 * **The rule:** the posted entries of a fiscal year's first day on 4211 and
 * 4212 alone, together, move last year's result: 4212's balance of the day
 * before. So a year corrected after it was closed gets a second entry for
 * the difference (Accounting Law 88/2015 Art. 27: an adjusting voucher), and
 * nothing that was approved is cancelled.
 *
 * - **Which entries count:** any posted entry with 4211 and 4212 and no
 *   other account, made by hand too, never an Opening Entry. One dated later
 *   in the new year counts only when it and the first day's together move
 *   exactly the right amount; else it is named (`others`) and an accountant
 *   is asked, unless the first day alone is right.
 * - **Oldest first:** each year is worked out as if what the years before it
 *   still lack were posted (`carried`). A year start moves 4212's whole
 *   balance, so it also evens out what an earlier one moved too much: 4211
 *   is right from that day, and nothing more is drafted for either.
 * - **Whose difference it is:** the sums of today can't tell a correction of
 *   the later year from one of the older year. The ledger's order can: each
 *   posting is looked at in turn, and the last one after which 4211 was
 *   right settles every difference before it. `rest` is what came since.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

const OPENING_ENTRY = 'Opening Entry';

/** A posted entry's move from 4212 to 4211 (negative: back). */
export interface YearStartMove {
  name: string;
  date: string;
  amount: Money;
  /** 4211 and 4212 are its only accounts. */
  alone: boolean;
  /** As its rows' `seq`; none before it is posted. */
  seq?: number;
}

export interface YearStartDay {
  fiscalYearEnd: string;
  date: string;
  /** Last year's result, to be moved on `date`. */
  need: Money;
  moved: Money;
  /** The entries counted in `moved`. */
  entries: YearStartMove[];
  /** Entries that move between 4212 and 4211 too, and aren't counted. */
  others: YearStartMove[];
  /** need − moved. */
  diff: Money;
  /** The sum of `diff` to this day: how far 4211 is off once it has passed. */
  carried: Money;
  /** `diff` without what a later year start has evened out: still to move. */
  rest: Money;
}

export interface OpenYearStart {
  fiscalYearEnd: string;
  date: string;
  /** Still to move from 4212 to 4211; negative: moved too much. */
  amount: Money;
  /** Of the difference, what another year start has evened out. */
  evened: Money;
  /**
   * `missing`: nothing moved. `wrong`: moved, not the right amount.
   * `unsure`: `others` may be this year start; an accountant knows.
   */
  kind: 'missing' | 'wrong' | 'unsure';
  /** What `entries` moved. */
  moved: Money;
  /** What they should have moved. */
  need: Money;
  entries: YearStartMove[];
  others: YearStartMove[];
}

export interface YearStartAccountNames {
  /** 4212. */
  from: string;
  /** 4211. */
  to: string;
}

interface Row {
  account: string;
  date: string;
  name: string;
  /** The document posted, whatever its kind. */
  doc: string;
  /** debit − credit. */
  net: Money;
  /** Its document's last ledger row here: the order of posting. */
  seq: number;
}

/** The live ledger of 4211 and 4212, read once for every question below. */
export interface YearStartLedger {
  zero: Money;
  rows4212: Row[];
  rows4211: Row[];
  moves: YearStartMove[];
}

export async function yearStartLedger(
  fyo: Fyo,
  accounts: YearStartAccountNames
): Promise<YearStartLedger> {
  const zero = fyo.pesa(0);
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'name',
        'account',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: {
        account: ['in', [accounts.from, accounts.to]],
        reverted: false,
      } as never,
    })) as Record<string, unknown>[]
  ).map((r) => ({
    account: String(r.account),
    date: String(r.date).slice(0, 10),
    name:
      r.referenceType === ModelNameEnum.JournalEntry
        ? String(r.referenceName)
        : '',
    doc: `${String(r.referenceType)}/${String(r.referenceName)}`,
    net: fyo
      .pesa(String(r.debit ?? 0) || '0')
      .sub(fyo.pesa(String(r.credit ?? 0) || '0')),
    seq: Number(r.name),
  }));
  // One number a document, so the order of its own rows can't matter.
  const last = new Map<string, number>();
  for (const r of rows) last.set(r.doc, Math.max(last.get(r.doc) ?? 0, r.seq));
  for (const r of rows) r.seq = last.get(r.doc)!;

  const byEntry = new Map<
    string,
    { date: string; from: Money; to: Money; seq: number }
  >();
  for (const r of rows) {
    if (!r.name) continue;
    const e = byEntry.get(r.name) ?? {
      date: r.date,
      from: zero,
      to: zero,
      seq: r.seq,
    };
    if (r.account === accounts.from) e.from = e.from.add(r.net);
    else e.to = e.to.add(r.net);
    byEntry.set(r.name, e);
  }
  // Out of one and into the other: a distribution takes from both, a
  // correction of an earlier year (Dr 4211 / Cr 3334) has no 4212.
  const between = [...byEntry].filter(
    ([, e]) =>
      !e.from.isZero() &&
      !e.to.isZero() &&
      e.from.isNegative() !== e.to.isNegative()
  );
  if (!between.length)
    return {
      zero,
      rows4212: rows.filter((r) => r.account === accounts.from),
      rows4211: rows.filter((r) => r.account === accounts.to),
      moves: [],
    };
  const names = between.map(([name]) => name);
  const mixed = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account', 'referenceName'],
        filters: {
          referenceType: ModelNameEnum.JournalEntry,
          referenceName: ['in', names],
          reverted: false,
        } as never,
      })) as { account: string; referenceName: string }[]
    )
      .filter((r) => r.account !== accounts.from && r.account !== accounts.to)
      .map((r) => r.referenceName)
  );
  const openings = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { name: ['in', names], entryType: OPENING_ENTRY } as never,
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  return {
    zero,
    rows4212: rows.filter((r) => r.account === accounts.from),
    rows4211: rows.filter((r) => r.account === accounts.to),
    moves: between
      .filter(([name]) => !openings.has(name))
      .map(([name, e]) => ({
        name,
        date: e.date,
        amount: e.from,
        alone: !mixed.has(name),
        seq: e.seq,
      }))
      .sort(
        (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
      ),
  };
}

export interface YearStartQuestion {
  /** The closed fiscal years: last day, the next day, and that year's end. */
  years: { fiscalYearEnd: string; date: string; until: string }[];
  /** A close not posted yet: its result reaches 4212 on `fiscalYearEnd`. */
  extra?: { fiscalYearEnd: string; amount: Money };
  /** An entry not posted yet, taken as posted. */
  add?: YearStartMove;
  /** Entries that aren't a year start, at the accountant's word. */
  notYearStart?: string[];
  /** Only what is dated to this day. */
  asOf?: string;
}

const sum = (zero: Money, moves: YearStartMove[]) =>
  moves.reduce((s, m) => s.add(m.amount), zero);

type Day = Omit<YearStartDay, 'rest'>;

/** The days as the books stood after the ledger row `upTo`. */
function daysAt(
  ledger: YearStartLedger,
  q: YearStartQuestion,
  known: Set<string>,
  upTo?: number
): Day[] {
  const { zero } = ledger;
  const out: Day[] = [];
  const left = new Set(q.notYearStart ?? []);
  const by = (seq?: number) => upTo === undefined || (seq ?? Infinity) <= upTo;
  const moves = [...ledger.moves, ...(q.add ? [q.add] : [])].filter(
    (m) => by(m.seq) && !left.has(m.name) && (!q.asOf || m.date <= q.asOf)
  );
  const now = upTo === undefined;
  let carried = zero;
  for (const y of q.years) {
    let need = zero.sub(carried);
    for (const r of ledger.rows4212)
      if (r.date < y.date && by(r.seq)) need = need.sub(r.net);
    // An entry taken as posted is in 4212's balance of the years after it.
    if (now && q.add && q.add.date < y.date) need = need.sub(q.add.amount);
    if (now && q.extra && q.extra.fiscalYearEnd < y.date)
      need = need.add(q.extra.amount);

    const first = moves.filter((m) => m.alone && m.date === y.date);
    const mixed = moves.filter((m) => !m.alone && m.date === y.date);
    const later = moves.filter(
      (m) => m.alone && m.date > y.date && m.date <= y.until
    );
    const all = [...first, ...later];
    // The first day alone, when it is right; else all, when they are; else
    // with those that made the right amount before.
    const counted =
      first.length && sum(zero, first).eq(need)
        ? first
        : sum(zero, all).eq(need)
        ? all
        : [...first, ...later.filter((m) => known.has(m.name))];
    const moved = sum(zero, counted);
    const diff = need.sub(moved);
    carried = carried.add(diff);
    out.push({
      fiscalYearEnd: y.fiscalYearEnd,
      date: y.date,
      need,
      moved,
      entries: counted,
      others: [...later.filter((m) => !counted.includes(m)), ...mixed],
      diff,
      carried,
    });
  }
  return out;
}

/** Each closed year's start, oldest first. */
export function yearStartDays(
  ledger: YearStartLedger,
  q: YearStartQuestion
): YearStartDay[] {
  let known = new Set<string>();
  let settled = new Map<string, Money>();
  /** 4211 is right after the last day with an entry: all to it is settled. */
  const settle = (days: Day[]) => {
    const last = lastMoved(days);
    if (last < 0 || !days[last].carried.isZero()) return;
    const to = days.slice(0, last + 1);
    settled = new Map(to.map((d) => [d.date, d.diff]));
    known = new Set(
      to.flatMap((d) =>
        d.entries.filter((e) => e.date > d.date).map((e) => e.name)
      )
    );
  };
  // The books after each document, in the order of posting. One without
  // 4212 (a distribution out of 4211) changes nothing here.
  const steps = new Set(ledger.rows4212.map((r) => r.seq));
  const posted = { years: q.years, notYearStart: q.notYearStart };
  for (const upTo of [...steps].sort((a, b) => a - b))
    settle(daysAt(ledger, posted, known, upTo));
  const days = daysAt(ledger, q, known);
  settle(days);
  return days.map((d) => ({
    ...d,
    rest: d.diff.sub(settled.get(d.date) ?? ledger.zero),
  }));
}

/** The last day that has an entry: up to it, only the sum matters. */
const lastMoved = (days: Day[]): number => {
  for (let i = days.length - 1; i >= 0; i--)
    if (days[i].entries.length) return i;
  return -1;
};

/**
 * How far 4211 is off after the last day that has an entry: positive, too
 * little was moved; negative, too much. A later year start moves 4212's
 * whole balance, so an earlier difference it took along isn't in it.
 */
export function yearStartsOff(ledger: YearStartLedger, days: YearStartDay[]) {
  const last = lastMoved(days);
  return last < 0 ? ledger.zero : days[last].carried;
}

/** What is still to move, oldest first. */
export const openYearStartsOf = (days: YearStartDay[]): OpenYearStart[] =>
  days.filter((d) => !d.rest.isZero()).map((d) => openYearStart(d, d.rest));

const openYearStart = (d: YearStartDay, amount: Money): OpenYearStart => ({
  fiscalYearEnd: d.fiscalYearEnd,
  date: d.date,
  amount,
  evened: d.diff.sub(d.rest),
  kind: d.others.length ? 'unsure' : d.entries.length ? 'wrong' : 'missing',
  moved: d.moved,
  need: d.need,
  entries: d.entries,
  others: d.others,
});

/**
 * Issue 349: the year starts up to `asOf` that aren't right by the entries
 * dated up to it (`days` asked with the same `asOf`). By `diff`: `rest`
 * leaves out what was evened after that day.
 */
export const yearStartsOffOn = (
  days: YearStartDay[],
  asOf: string
): OpenYearStart[] =>
  days
    .filter((d) => d.date <= asOf && !d.diff.isZero())
    .map((d) => openYearStart(d, d.diff));

/** Years whose difference a later year start has evened out: left alone. */
export const evenedYearStartsOf = (days: YearStartDay[]): YearStartDay[] =>
  days.filter((d) => d.rest.isZero() && !d.diff.isZero());
