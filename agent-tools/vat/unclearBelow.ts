/**
 * Issue 427: VAT on sales on accounts below 33311 of which nobody can tell
 * whether it was on the return that was filed before the update of this file.
 * It is named by its period, never as an amount to pay, until the owner has
 * recorded that return, or said it of each sale (filedBelow.ts).
 */
import type { Fyo } from 'fyo';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import { parseUnits, Units, ZERO } from '../decimal';
import { addDays } from '../money';
import { BELOW, belowSince, salesBelow33311, vatBelow } from './below33311';
import type { SaleBelow33311 } from './below33311';
import type { Filed22, FiledBelowOf } from './filedBelow';
import {
  billsBetween,
  gapAfter,
  isLeftOutUnknown,
  periodAt,
  salesSince,
  told,
  unsureMonth,
} from './filedLater';
import type { OpenFigure } from './filedLater';
import { filedNet, recordsOf } from './filedReturns';
import type { FiledReturn, FiledReturns } from './filedReturns';

export interface UnclearVat {
  period: string;
  /** Below zero: more on credit notes. */
  vat?: Units;
  /** Without `vat`: the papers that aren't settled, also cancelled ones. */
  documents?: string[];
  /** Bills that a further return can lack, where nobody can tell. */
  bills?: string[];
  /** For `late`: the difference that is left for the period as a whole. */
  late?: {
    /** More to pay, below zero less; null: nobody can say it yet. */
    left: Units | null;
    /** What later returns have for it, below zero in [38]. */
    later: Units;
    open: OpenFigure[];
    /** The last return has a credit, and no tax to pay. */
    isCredit: boolean;
    /** A paper entered after the last return has an amount beside it. */
    isCounted: boolean;
    hasBelow?: true;
    has22?: true;
  };
  /** For `gap`: the return to record first. */
  record?: string;
  /**
   * - `unrecorded`: no return is recorded for it;
   * - `unclear`: the record can't tell it;
   * - `said`: by the owner's answers it isn't on the return;
   * - `before`: of periods whose return can only have its [43] recorded;
   * - `gap`: corrected, and a later [22] is from before that, with a return
   *   between that isn't recorded;
   * - `cancelled`: one of them was cancelled after its return was recorded;
   * - `bills`: nothing but `bills` is named;
   * - `late`: issue 444, see `unsureOf` (filedLater.ts): `documents`.
   */
  why:
    | ('unrecorded' | 'unclear' | 'said' | 'before')
    | ('gap' | 'cancelled' | 'bills' | 'late');
}
/** A filed [22] that isn't [43] of the return before it, or can be. */
export type Unclear22 = Filed22 & {
  /** Wrong, and a sale of its period is cancelled: so it isn't divided. */
  isCancelled?: true;
  period: string;
  /** For a wrong one: on a supplementary return, and in a later [37] or [38]. */
  toPay?: Units;
  inLine?: Units;
};

interface Reads {
  filed: FiledReturns;
  /** The first days of the old periods with such VAT, the earliest first. */
  old: string[];
  outputs: string[];
  inputs: string[];
  held: HeldTaxRow[];
  periodStart: (day: string) => string;
  /** The form's first day. */
  formFrom: string;
  below33311: FiledBelowOf;
}

/**
 * Issue 444, with or without VAT below 33311: the periods before a day whose
 * first return was wrong, and whose last one may lack what was entered since.
 * None of them is in `unclearBelow` too: that has those it can't work out.
 */
export async function maybeLate(
  fyo: Fyo,
  {
    filed,
    below33311,
    ...books
  }: {
    filed: FiledReturns;
    inputs: string[];
    output: string[];
    periodStart: (day: string) => string;
    below33311?: FiledBelowOf;
  },
  before: string
): Promise<UnclearVat[]> {
  const out: UnclearVat[] = [];
  const records = recordsOf(filed);
  for (const one of records) {
    if (one.from >= before) continue;
    const its = await unsureMonth(fyo, filed, one, books, below33311);
    if (its?.rule !== 'names') continue;
    const { papers: documents, left, later, open, hasBelow, has22 } = its;
    const isCounted = its.after.favour + its.after.against > ZERO;
    out.push({
      ...{ period: one.period, why: 'late', documents },
      late: {
        ...{ left, later, open, isCounted },
        isCredit: filedNet(one.last) <= ZERO,
        ...(hasBelow ? { hasBelow } : {}),
        ...(has22 ? { has22 } : {}),
      },
    });
  }
  return out;
}

/** Of the periods before a day. */
export async function unclearBelow(
  fyo: Fyo,
  by: Reads,
  before: string,
  /** The first day of the period whose return this is for, if it is for one. */
  own?: string
): Promise<{ vat: UnclearVat[]; in22: Unclear22[] }> {
  const { filed, outputs, inputs, held, periodStart, formFrom, below33311 } =
    by;
  const belowIn = (x: FiledReturn) => below33311(x, x.last);
  const since = outputs.length > 1 ? await belowSince(fyo) : null;
  if (!since) return { vat: [], in22: [] };
  const records = recordsOf(filed);
  const vat: UnclearVat[] = [];
  const old = by.old.filter((from) => from < before);
  const books = { inputs, output: outputs };
  /**
   * The outer net: every paper that nobody can tell the return of, one by one.
   * Sums can come to nothing with one of them missing, or cancelled since.
   */
  const open: (Omit<UnclearVat, 'vat'> & { papers: { name: string }[] })[] = [];
  const all = (from: string, to: string) =>
    salesBelow33311(fyo, { from, to }, since.upTo, outputs, held);

  const early = old.filter((from) => from < formFrom);
  if (early.length) {
    // The last one that had ended then may still be to be filed.
    const update = periodStart(since.day);
    const last = periodStart(addDays(update, -1));
    const isDone = records.some(
      (r) =>
        r.from >= last && !!r.first.snapshot && BELOW in r.first.snapshot.lines
    );
    // Not on the page of one that is recorded: that one is filed.
    const isToFile =
      own === undefined ||
      (own >= last && !records.some((r) => r.from === own));
    if (!isDone && isToFile) {
      const to = addDays(formFrom, -1);
      const { still, gone } = await all(early[0], to);
      const { key: period } = periodAt(periodStart(to), periodStart);
      const why = 'before' as const;
      vat.push({ period, vat: vatBelow(still), why });
      open.push({ period, why, papers: [...still, ...gone] });
    }
  }
  for (const from of old.filter((x) => x >= formFrom)) {
    const { key, end } = periodAt(from, periodStart);
    const record = records.find((r) => r.from <= from && r.to >= from);
    if (!record) {
      const { still, gone } = await all(from, end);
      const its = { period: key, why: 'unrecorded' as const };
      vat.push({ ...its, vat: vatBelow(still) });
      open.push({ ...its, papers: [...still, ...gone] });
      continue;
    }
    const its = await belowIn(record);
    const { period } = record;
    if (its?.rule === 'cancelled') {
      const sales = await salesSince(fyo, record, books);
      // The newest first: a long list is cut at its end.
      const papers = [...sales.map((name) => ({ name })), ...its.sales];
      open.push({ period, why: 'cancelled', papers });
      continue;
    }
    const gap = await gapAfter(record, records, below33311);
    if (gap)
      open.push({
        ...{ period, why: 'gap', papers: its?.sales ?? [] },
        record: periodAt(periodStart(addDays(gap.from, -1)), periodStart).key,
      });
    // Rule `ask`: the return, and the calendar, ask about each of them.
    if (its?.rule !== 'unclear') continue;
    const why = its.open ? 'unclear' : 'said';
    vat.push({ period, vat: vatBelow(its.unsaid), why });
    open.push({
      period,
      why,
      papers: its.sales.filter((x) => !x.at && size(x.vat) >= DONG),
    });
  }

  const in22: Unclear22[] = [];
  for (const record of records) {
    if (record.from >= before) continue;
    const below = await belowIn(record);
    const its = below?.in22;
    if (!its || its.isRight) continue;
    const { period } = record;
    // One of its sales is cancelled: that it was wrong is known, no more.
    if (its.isWrong && below.rule === 'cancelled') {
      if (!hasInLater(records, record, its))
        in22.push({ ...its, period, isCancelled: true });
      continue;
    }
    if (its.isCorrected) continue;
    if (!its.isWrong) in22.push({ ...its, period });
    else {
      const net = filedNet(record.last) + vatBelow(below.missing);
      const left = leftOf22(records, record, its, net);
      if (left) in22.push({ ...its, period, ...left });
    }
  }
  const named = vat.filter((x) => x.vat !== ZERO);
  for (const { papers, ...its } of open)
    if (
      (papers.length || its.why === 'gap') &&
      !named.some((x) => x.period === its.period)
    )
      named.push({
        ...its,
        documents: [...new Set(papers.map((x) => x.name))],
      });
  for (const record of records) {
    if (record.from >= before) continue;
    if (!(await isLeftOutUnknown(record, records, below33311))) continue;
    const bills = await billsBetween(fyo, record, books);
    if (!bills.length) continue;
    const { period } = record;
    const its = named.find((x) => x.period === period);
    if (its) its.bills = bills;
    else named.push({ period, why: 'bills', bills });
  }
  named.sort((a, b) => a.period.localeCompare(b.period));
  return { vat: named, in22 };
}

const DONG = parseUnits(1) ?? ZERO;
const size = (x: Units) => (x < ZERO ? -x : x);
const above = (x: Units) => (x > ZERO ? x : ZERO);

/** Whether a later return has just that amount in [37] or [38]. */
function hasInLater(
  records: FiledReturn[],
  one: FiledReturn,
  { shown, filed }: Pick<Filed22, 'shown' | 'filed'>,
  amount: Units = size(shown - filed)
): boolean {
  const way = shown > filed ? 'against' : 'favour';
  return records.some(
    (r) => r.from > one.from && size(told(r)[way].above - amount) <= DONG
  );
}

/**
 * What changes the tax belongs on a supplementary return for the period; only
 * what changes the credit goes into [37] or [38] of a later one. Null once a
 * later one has just the whole there.
 */
function leftOf22(
  records: FiledReturn[],
  one: FiledReturn,
  { shown, filed }: Filed22,
  /** To pay with what is named of its sales, or below zero the credit. */
  net: Units
): { toPay: Units; inLine: Units } | null {
  const gap = shown - filed;
  if (hasInLater(records, one, { shown, filed })) return null;
  const toPay = size(above(net + gap) - above(net));
  const inLine = size(gap) - toPay;
  const isIn =
    inLine > ZERO && hasInLater(records, one, { shown, filed }, inLine);
  return { toPay, inLine: isIn ? ZERO : inLine };
}
