/**
 * Issue 427: whether a recorded return had the VAT on sales on accounts below
 * 33311, such as 33311-01, which counts since the update of this file.
 *
 * The record beside Pacioli's own figures of that moment tells it only where
 * the [22] that was filed is known: then they can differ by its own period's
 * sales alone. [22] from the books of an older version was without this VAT of
 * earlier periods, so there nobody can tell, and it is only named.
 *
 * And only where they differ by exactly this VAT, or not at all. Anything
 * between can be a part of these sales, or a mistyped figure, or a bill left
 * out: then each sale is asked about. An amount is never guessed.
 *
 * The owner's word comes first, but only beside the record it was given for: a
 * return recorded after it is compared anew.
 */
import type { Fyo } from 'fyo';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import { ModelNameEnum } from 'models/types';
import { parseUnits, Units, ZERO } from '../decimal';
import { addDays } from '../money';
import { salesVatElsewhere } from '../vatReturnSides';
import { BELOW, SaleBelow33311, salesBelow33311, vatBelow } from './below33311';
import type { HeldPlace, PlaceAt, Way } from './filedAnswers';
import { filedBeside, lineOr0 } from './filedReturns';
import type { FiledReturn, FiledReturns, FiledRow } from './filedReturns';

/**
 * - `on`: the difference is just this VAT, so it is taken as on the return;
 * - `without`: there is no difference;
 * - `told`: the owner has said it of each sale;
 * - `ask`: a part of it can be on the return;
 * - `unclear`: the [22] that was filed isn't known, so no figure tells it;
 * - `cancelled`: one of them was cancelled after a return for the period was
 *   recorded. Then nothing is worked out for that period: it is only named.
 */
export type BelowRule =
  | 'on'
  | 'without'
  | 'told'
  | 'ask'
  | 'unclear'
  | 'cancelled';

/** What the owner is asked of a filed [22]: which of two figures it had. */
export const IN22_OF = 'in22/';
export interface Filed22 {
  of: string;
  /** What Pacioli showed when the return was recorded. */
  shown: Units;
  /** [43] of the return before it, as filed. */
  filed: Units;
  /** The owner can say it, beside this record. */
  beside?: number;
  /** It had what was shown, so it was wrong: by the owner, or the figures. */
  isWrong?: true;
  /** By the owner it had the [43]. */
  isRight?: true;
  /** Wrong at first, and a further return for the period has it right. */
  isCorrected?: true;
}

/** A sale, or a credit note, that the owner can say it of. */
export interface AskedSale extends SaleBelow33311 {
  of: string;
  period: string;
  way: Way;
  at?: PlaceAt;
  /** For `unrecorded`: the period of that return. */
  in?: string;
}
export interface NamedVat {
  account: string;
  vat: Units;
  /** Counted since the update, so today's books have it too. */
  counted?: true;
  /** The period of these sales, for VAT below 33311. */
  period?: string;
}
export interface FiledBelow {
  rule: BelowRule;
  /** The number of the record that an answer is given beside. */
  beside: number;
  /** Recorded since the update: Pacioli's own figures had this VAT. */
  isCounted: boolean;
  /** Of its own period, posted by then. */
  sales: AskedSale[];
  /** Two figures that the filed [22] can have had, unless it is settled. */
  in22?: Filed22;
  /** How much of the difference only is that [22] was another one. */
  by22: Units;
  /** All of this VAT, and the difference without it and with it. */
  vat: Units;
  without: Units;
  with: Units;
  /** How many of them have no answer yet. */
  open: number;
  /** Of its own period: on no return, and still in the books. */
  missing: SaleBelow33311[];
  /** How much of it is on the return; null: nobody can tell. */
  on: Units | null;
  /** For `unclear`: what the owner hasn't said to be on it, still in the books. */
  unsaid: SaleBelow33311[];
  /** How much of the change of [35] is only that it counts now. */
  counts: Units;
  /** Of the difference, what neither this VAT nor another named one is. */
  unexplained: Units;
  /** What the difference is, as far as it is known. */
  named: NamedVat[];
}
export interface FiledBelowOf {
  (
    filed: Pick<FiledReturn, 'from' | 'to' | 'period' | 'first' | 'was22'>,
    row: FiledRow
  ): Promise<FiledBelow | null>;
  /**
   * Its [22] came from the books of an older version, and was [43] of the
   * return right before it all the same: so it goes by that return.
   */
  isAs43: (filed: FiledReturn) => Promise<boolean>;
}

const DONG = parseUnits(1) ?? ZERO;
/** More accounts than this aren't tried in every way. */
export const TRIED = 10;
const size = (x: Units) => (x < ZERO ? -x : x);
/** On the return that this is about, and not on another one. */
const isOnIt = (x: AskedSale) =>
  x.at === 'own' ||
  x.at === 'supplementary' ||
  (x.at === 'unrecorded' && x.in === x.period);

/**
 * What stays unexplained of an earlier record once the owner has said it beside
 * a further one, as an answer holds beside one record only: what was on the
 * period's own return was on the first, and what is on a supplementary wasn't.
 */
export function unexplainedBefore(first: FiledBelow, last: FiledBelow): Units {
  const own = new Set(
    last.sales.filter((x) => x.at === 'own').map((x) => x.name)
  );
  const left =
    first.without - vatBelow(first.sales.filter((x) => own.has(x.name)));
  return size(left) > DONG * BigInt(first.sales.length + 1) ? left : ZERO;
}

/** All the sums that some of these make, none of them first. */
export function someOf<T extends { vat: Units }>(
  all: T[]
): { some: T[]; vat: Units }[] {
  const tried = all.slice(0, TRIED);
  return Array.from({ length: 2 ** tried.length }, (_, which) => {
    const some = tried.filter((_, i) => which & (1 << i));
    return { some, vat: some.reduce((n, x) => n + x.vat, ZERO) };
  });
}

/**
 * A further return for a period whose first one had a [22] that is known: how
 * much less than Pacioli showed beside this one, and whether it corrects it.
 */
function later22(
  { shown, filed, isRight }: Filed22,
  /** Pacioli's [22] beside this record: the wrong one, or the right one. */
  now: Units,
  by: {
    /** By how much more tax was filed than Pacioli's own without this VAT. */
    net: Units;
    /** What the sales below 33311 can be of it. */
    can: Units[];
    most: Units;
  }
): { less: Units | null; isCorrected?: true } {
  const [right, wrong] = [now - filed, now - shown];
  if (isRight) return { less: right };
  const off = (less: Units) =>
    by.can
      .map((x) => size(by.net - less - x))
      .reduce((n, x) => (x < n ? x : n));
  // The sales have just the amount by which [22] was wrong.
  if (off(right) <= by.most && off(wrong) <= by.most) return { less: null };
  return off(right) < off(wrong)
    ? { less: right, isCorrected: true }
    : { less: wrong };
}

/** Reads each record once. */
export function filedBelowOf(
  fyo: Fyo,
  by: {
    filed: FiledReturns;
    /** 33311 first, then those below it; and those of the bills. */
    outputs: string[];
    inputs: string[];
    held: HeldTaxRow[];
    /** Whether a period was over before the update. */
    isOld: (filed: Pick<FiledReturn, 'from' | 'period'>) => Promise<boolean>;
  }
): FiledBelowOf {
  const { filed, outputs, inputs, held } = by;
  const known = new Map<number, Promise<FiledBelow | null>>();
  const records = [...filed.all, ...(filed.own ? [filed.own] : [])];
  const near = (a: Units, b: Units) => size(a - b) <= DONG;

  /**
   * How much less was in the filed [22] than Pacioli showed then; null: it
   * isn't known. It goes by the first record of the period; for those after it
   * see `later22`.
   */
  async function filed22(
    one: Pick<FiledReturn, 'from' | 'period' | 'first'>
  ): Promise<{ less: Units | null; in22?: Filed22; isAs43?: true }> {
    const { snapshot, ledgerUpTo, number } = one.first;
    const it = { less: ZERO };
    const typed = snapshot?.given.carriedForwardIn;
    if (!snapshot || (!typed && (BELOW in snapshot.lines || !snapshot.booksAt)))
      return it;
    // By what was posted then: what was entered since is late, not missing.
    const before = await salesBelow33311(
      fyo,
      { from: '', to: addDays(one.from, -1) },
      ledgerUpTo,
      outputs,
      held
    );
    if (!before.still.length && !before.gone.length) return it;
    const eve = records.find((r) => r.to === addDays(one.from, -1));
    if (!eve) return typed ? it : { less: null };
    const shown = parseUnits(typed ?? snapshot.lines['22'] ?? 0) ?? ZERO;
    const v43 = lineOr0(eve.first, '43');
    if (near(shown, v43)) return { ...it, isAs43: true };
    const of = `${IN22_OF}${one.period}`;
    // Typed as filed, so it was that.
    if (typed)
      return { less: ZERO, in22: { of, shown, filed: v43, isWrong: true } };
    const at = (filed.places ?? []).find(
      (p) => p.of === of && p.beside === number
    )?.at;
    const in22 = { of, shown, filed: v43, beside: number };
    if (at === 'own')
      return { less: shown - v43, in22: { ...in22, isRight: true } };
    return at === 'none'
      ? { less: ZERO, in22: { ...in22, isWrong: true as const } }
      : { less: null, in22 };
  }

  const read = async (
    one: Parameters<FiledBelowOf>[0],
    row: FiledRow
  ): Promise<FiledBelow | null> => {
    const { snapshot } = row;
    if (!snapshot || outputs.length < 2) return null;
    const rest = filedBeside(row)?.rest;
    if (rest === undefined) return null;
    const isCounted = BELOW in snapshot.lines;
    const upTo = row.ledgerUpTo;
    const said = (x: SaleBelow33311): AskedSale => {
      const of = `${ModelNameEnum.SalesInvoice}/${x.name}`;
      const way: Way = x.vat > ZERO ? 'against' : 'favour';
      const place = (filed.places ?? []).find(
        (p: HeldPlace) =>
          p.of === of && p.way === way && p.beside === row.number
      );
      return {
        ...{ ...x, of, period: one.period, way },
        ...(place ? { at: place.at } : {}),
        ...(place?.in ? { in: place.in } : {}),
      };
    };
    const its = await salesBelow33311(fyo, one, upTo, outputs, held);
    const all: AskedSale[] = [...its.still.map(said), ...its.gone.map(said)];
    /** Cancelled between the first return for the period and this one. */
    const between =
      row.number === one.first.number
        ? []
        : (
            await salesBelow33311(fyo, one, one.first.ledgerUpTo, outputs, held)
          ).gone.filter((x) => !its.gone.some((y) => y.name === x.name));
    const isCancelled = its.gone.length + between.length > 0;
    const first22 = await filed22(one);
    let { less, in22 } = first22;
    /** Shown in [22] by the record that was taken back for this one. */
    const was22 =
      isCounted && !snapshot.given.carriedForwardIn ? one.was22 : undefined;
    if (
      !all.length &&
      !between.length &&
      less === ZERO &&
      !in22 &&
      was22 === undefined
    )
      return null;
    const isNew = isCounted && !(await by.isOld(one));
    // Its figures had this VAT, so there is nothing to tell but its [22].
    if (isNew && !in22 && was22 === undefined) return null;

    const sales = isNew ? [] : all;
    const vat = vatBelow(sales);
    // Each can have been rounded by itself, and the return is in whole đồng.
    const most = DONG * BigInt(sales.length + 1);
    const asked = sales.filter((x) => size(x.vat) >= DONG);
    const open = asked.filter((x) => !x.at).length;
    if (in22 && less !== null && row.number !== one.first.number) {
      const isAll = asked.length > 0 && !open;
      const by = later22(in22, parseUnits(snapshot.lines['22'] ?? 0) ?? ZERO, {
        net: isCounted ? vat + rest : rest,
        can: isAll ? [vatBelow(asked.filter(isOnIt))] : [ZERO, vat],
        most,
      });
      less = by.less;
      if (by.isCorrected) in22 = { ...in22, isCorrected: true };
    }
    /** Less in [22] was filed as more tax, or less credit. */
    let by22 = less ?? ZERO;
    let without = (isCounted ? vat + rest : rest) - by22;

    const fits = (d: Units): BelowRule | null => {
      const [on, not] = [size(d - vat), size(d)];
      if (on > most && not > most) return null;
      return on <= not && sales.length ? 'on' : 'without';
    };
    if (was22 !== undefined && !in22) {
      const now22 = parseUnits(snapshot.lines['22'] ?? 0) ?? ZERO;
      // More credit than Pacioli shows now, by just what it showed too much.
      const beside = without + was22 - now22;
      /** As the owner said it of each sale, or all of them, or none. */
      const isIt = (d: Units) =>
        asked.length && !open
          ? size(d - vatBelow(asked.filter(isOnIt))) <= most
          : !!fits(d);
      if (!near(was22, now22) && !isIt(without) && isIt(beside)) {
        by22 = now22 - was22;
        without = beside;
        const of = `${IN22_OF}${one.period}`;
        in22 = { of, shown: was22, filed: now22, isWrong: true };
      }
    }
    if (isNew && !in22) return null;
    let rule: BelowRule = 'ask';
    let elsewhere: NamedVat[] = [];
    if (less === null) rule = 'unclear';
    else if (asked.length && !open) rule = 'told';
    else {
      const alone = fits(without);
      if (alone) rule = alone;
      else {
        // VAT on another account, which Pacioli named and doesn't count.
        const named = await salesVatElsewhere(
          fyo,
          one,
          new Set([...outputs, ...inputs]),
          upTo
        );
        const found = someOf(named)
          .filter((x) => x.some.length)
          .flatMap(({ some, vat }) => {
            const its = fits(without - vat);
            return its ? [{ its, some }] : [];
          });
        if (found.length && found.every((x) => x.its === found[0].its)) {
          rule = found[0].its;
          elsewhere = found[0].some;
        }
      }
    }

    if (rule === 'ask' && !sales.length) rule = 'without';

    if (isCancelled && !isNew)
      return {
        ...{ rule: 'cancelled', beside: row.number, isCounted, open: 0 },
        sales: [...all, ...between.map(said)],
        ...{ vat, without, with: vat - without, by22 },
        ...{ missing: [], on: null, unsaid: [], counts: ZERO },
        ...(in22 ? { in22 } : {}),
        ...{ unexplained: ZERO, named: [] },
      };

    const isOn = (x: AskedSale) =>
      rule === 'on' || (rule === 'told' && (isOnIt(x) || size(x.vat) < DONG));
    const isMissing = (x: AskedSale) =>
      rule === 'told' ? x.at === 'none' : rule === 'without' && !isOn(x);
    const account = outputs.slice(1).join(', ');
    const inIt = rule === 'on' || rule === 'told' ? sales.filter(isOn) : [];
    const left = without - vatBelow(inIt);
    const onIt = () => {
      if (rule !== 'ask') return rule === 'unclear' ? null : vatBelow(inIt);
      return size(without) <= size(vat) && without > ZERO === vat > ZERO
        ? without
        : null;
    };
    const isSaid = (x: AskedSale) => isOnIt(x) || x.at === 'unrecorded';
    return {
      ...{ rule, beside: row.number, isCounted, sales },
      ...{ vat, without, with: vat - without, open, by22 },
      missing: sales.filter(isMissing),
      on: onIt(),
      unsaid: rule === 'unclear' ? sales.filter((x) => !isSaid(x)) : [],
      ...(in22 ? { in22 } : {}),
      counts: isNew
        ? ZERO
        : vatBelow(its.still) -
          (parseUnits(snapshot.lines[BELOW] ?? 0) ?? ZERO),
      unexplained:
        rule === 'ask' ||
        (!sales.length && rule !== 'unclear') ||
        (rule === 'told' && size(left) > most)
          ? left
          : elsewhere.reduce((n, x) => n + x.vat, ZERO),
      named: [
        ...elsewhere,
        ...(isCounted || !vatBelow(inIt)
          ? []
          : [
              {
                ...{ account, vat: vatBelow(inIt), period: one.period },
                counted: true as const,
              },
            ]),
      ],
    };
  };

  function stateOf(
    one: Pick<FiledReturn, 'from' | 'to' | 'period' | 'first' | 'was22'>,
    row: FiledRow
  ): Promise<FiledBelow | null> {
    const was = known.get(row.number);
    if (was) return was;
    const now = read(one, row);
    known.set(row.number, now);
    return now;
  }
  return Object.assign(stateOf, {
    isAs43: async (one: FiledReturn) => !!(await filed22(one)).isAs43,
  });
}
