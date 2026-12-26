/**
 * Issue 395: a return that takes the last units of an invoice line, or all of
 * them at once, before the invoice's last return, takes exactly what that line
 * has left: its amount,
 * its share of a percentage off the whole invoice, and the tax of a row that
 * nothing else on the invoice is left of. Each return rounded these for
 * itself, and what that left was then on whatever line came back last.
 * (A line's own discount: Invoice.takeLineDiscountsLeft, issue 227.)
 *
 * Only rounding is made up for. Where what is left is further from the figure
 * worked out on its own than the returns before can have rounded, a return
 * before was wrong, and today's figure stays. It stays as well after a return
 * at other terms or by changed lines (issue 384), for a discount after tax and
 * for a sale paid with points. Nothing posted is worked out again.
 */
import type { Money } from 'pesa';
import type { TargetField } from 'schemas/types';
import type { Invoice, TaxDetail, TaxSummaryRow } from './Invoice';
import { wentByMovedLines } from './returnOfMoved';
import { isVietnamCompany, taxRowKey } from './vietnamInvoice';

const EPS = 1e-9;

type Take = { line: number; quantity: number };
export interface UnitsLeft {
  original: Invoice;
  /** The returns before it, with what each took. */
  earlier: { ret: Invoice; takes: Take[][] }[];
  /** Of each invoice line, before this return. */
  units: number[];
  amounts: Money[];
  /** What this return takes, by its lines. */
  takes: Take[][];
  /** The invoice lines whose last units it takes. */
  done: Set<number>;
  /** Those and the ones that were all back before. */
  gone: Set<number>;
  /** byMovedLines, asked once. */
  moved?: Promise<boolean>;
}
export type SharePart = Take & { share: bigint };

/** Null unless it takes a line's last units and the rest can be told. */
export async function lineEnds(ret: Invoice): Promise<UnitsLeft | null> {
  // One pass of the formulas reads the returns before it once.
  return ret._lineEnds ? ret._lineEnds.its : await readLineEnds(ret);
}

async function readLineEnds(ret: Invoice): Promise<UnitsLeft | null> {
  if (
    !ret.isReturn ||
    !ret.returnAgainst ||
    !ret.items?.length ||
    ret.minorUnitDecimals === undefined ||
    // The limit's copy takes it too, given the returns before it
    // (returnLimit.ts shareOf); not by the rule before issue 195.
    (ret._withoutCompletion && !ret._returnsBefore) ||
    ret._oldDiscountSplit
  )
    return null;
  const original = (await ret.fyo.doc.getDoc(
    ret.schemaName,
    ret.returnAgainst
  )) as Invoice;
  if (!original.submitted || original.cancelled) return null;
  const its = await ret.unitsLeftOf(original);
  if (!its.done.size) return null;
  for (const { ret: before, takes } of its.earlier)
    if ((await before.returnTermsDifferences(original, takes)).length)
      return null;
  return its;
}

/** Whether a return before went by lines that aren't what was charged. */
const byMovedLines = (its: UnitsLeft): Promise<boolean> =>
  (its.moved ??= wentByMovedLines(
    its.original,
    its.earlier.map(({ ret }) => ret)
  ).then((names) => names.size > 0));

/** How many rows of the returns before took from these invoice lines. */
const timesTaken = ({ earlier }: UnitsLeft, lines: Set<number>) =>
  earlier.flatMap(({ takes }) =>
    takes.filter((list) => list.some(({ line }) => lines.has(line)))
  ).length;

/** Whether two figures are no more apart than `times` roundings. */
const onlyRounding = (ret: Invoice, a: Money, b: Money, times: number) =>
  a.sub(b).abs().mul(2).lte(ret.minorUnit.mul(times));

/**
 * A till's return is paid out at what it was saved with: it takes a rest only
 * where it was saved so.
 */
async function savedAmounts(
  ret: Invoice,
  table: 'items' | 'taxes'
): Promise<Set<string> | null> {
  if (!ret.tillSession || !ret.inserted) return null;
  const rows = (await ret.fyo.db.getAllRaw(
    (ret.fieldMap[table] as TargetField).target,
    { fields: ['amount'], filters: { parent: ret.name! } }
  )) as { amount: string }[];
  return new Set(rows.map(({ amount }) => ret.fyo.pesa(amount).abs().store));
}

/** Puts on each line that ends an invoice line the amount that one has left. */
export async function takeLineAmountsLeft(ret: Invoice): Promise<void> {
  const its = await lineEnds(ret);
  if (!its) return;
  const { original, takes, done, units, amounts } = its;
  const none = ret.fyo.pesa(0);
  const rests: { at: number; amount: Money }[] = [];
  for (const [at, list] of takes.entries()) {
    const item = ret.items![at];
    if (!list.some(({ line }) => done.has(line))) continue;
    const sold = list.map(({ line }) => original.items![line]);
    // At the price it was sold at; and a restricted part has its own amount.
    if (!sold.every((row) => row.rate?.eq(item.rate ?? none))) continue;
    if (item.donorRestriction) continue;
    const left = list.reduce((sum, { line, quantity }, k) => {
      if (done.has(line) && quantity >= units[line] - EPS)
        return sum.add(amounts[line]);
      const row = sold[k];
      return sum.add(
        row.amount!.abs().mul(quantity).div(Math.abs(row.quantity!))
      );
    }, none);
    const amount = ret.roundToMinorUnit(left);
    const own = (item.amount ?? none).abs();
    const times =
      timesTaken(its, new Set(list.map(({ line }) => line))) + 2 * list.length;
    if (amount.eq(own) || !onlyRounding(ret, amount, own, times)) continue;
    rests.push({ at, amount });
  }
  if (!rests.length || (await byMovedLines(its))) return;
  const saved = await savedAmounts(ret, 'items');
  for (const { at, amount } of rests)
    if (!saved || saved.has(amount.store)) ret.items![at].amount = amount.neg();
}

/** `share` over what a line takes, in whole units; the last has the rest. */
function partsOf(list: Take[], share: bigint): SharePart[] {
  const all = list.reduce((sum, { quantity }) => sum + quantity, 0);
  let left = share;
  return list.map((take, i) => {
    const its =
      i === list.length - 1
        ? left
        : (share * BigInt(Math.round((take.quantity / all) * 1e6))) / 1000000n;
    left -= its;
    return { ...take, share: its };
  });
}

/**
 * What each line of `ret` takes of a percentage off the whole invoice: that
 * percentage of itself, and at a line's last units what the line's share has
 * left. `rest`: whether any takes something else than its percentage.
 */
export async function percentageParts(
  ret: Invoice,
  original: Invoice
): Promise<{ parts: SharePart[][]; rest: boolean }> {
  const own = await ret.wholeDiscountByLine(
    ret.percentOfLines(original.discountPercent ?? 0)
  );
  const its = await lineEnds(ret);
  const takes = its?.takes ?? (await ret.unitsLeftOf(original)).takes;
  const parts = takes.map((list, j) => partsOf(list, own.shares[j] ?? 0n));
  if (!its) return { parts, rest: false };

  const { shares } = await original.wholeDiscountByLine();
  const left = [...shares];
  const times = shares.map(() => 0);
  for (const { ret: before, takes: theirs } of its.earlier) {
    const given =
      before.returnDiscountSplit === 'ByLine'
        ? await before.returnDiscountParts(original)
        : await before
            .wholeDiscountByLine()
            .then((all) => theirs.map((l, j) => partsOf(l, all.shares[j])));
    for (const { line, share } of given.flat()) {
      left[line] -= share;
      times[line]++;
    }
  }
  let rest = false;
  for (const part of parts.flat()) {
    const { line, quantity, share } = part;
    if (!its.done.has(line) || quantity < its.units[line] - EPS) continue;
    const apart = left[line] > share ? left[line] - share : share - left[line];
    // A share is spread in whole units: up to one off, each time.
    if (!apart || left[line] < 0n || apart > BigInt(times[line] + 1)) continue;
    part.share = left[line];
    rest = true;
  }
  return rest && !(await byMovedLines(its))
    ? { parts, rest }
    : {
        parts: takes.map((list, j) => partsOf(list, own.shares[j] ?? 0n)),
        rest: false,
      };
}

export interface TaxRest {
  row: TaxSummaryRow;
  /** What is left of it; `row` has what the return's own sum gives. */
  amount: Money;
}

/** The tax rows that this return takes all that is left of, but for rounding. */
export async function taxRests(
  ret: Invoice,
  rows: TaxSummaryRow[]
): Promise<TaxRest[]> {
  if (!rows.length || ret.discountAfterTax || ret.redeemsPoints) return [];
  const its = await lineEnds(ret);
  if (!its) return [];
  const { original, earlier, gone } = its;
  if (original.redeemsPoints || original.discountAfterTax) return [];
  const perRate = isVietnamCompany(ret.fyo);
  // Outside Vietnam a row can have several rates: then all of them count.
  const open = new Set<string>();
  for (const [line, { tax }] of original.items!.entries()) {
    if (!tax || gone.has(line)) continue;
    const { details } = await original.getTax(tax);
    for (const { account, rate } of (details ?? []) as TaxDetail[])
      open.add(taxRowKey(perRate, account, rate));
  }
  const none = ret.fyo.pesa(0);
  const out: TaxRest[] = [];
  for (const row of rows) {
    // One stated on an e-invoice is kept as it is stated.
    if (row.statedAmount) continue;
    const key = taxRowKey(perRate, row.account, row.rate);
    if (open.has(key)) continue;
    let left = none;
    let times = 2;
    for (const doc of [original, ...earlier.map((x) => x.ret)])
      for (const tax of doc.taxes ?? []) {
        if (taxRowKey(perRate, tax.account!, tax.rate ?? 0) !== key) continue;
        left = left.add(tax.amount ?? none);
        if (doc !== original) times++;
      }
    const amount = left.neg();
    if (amount.eq(row.amount)) continue;
    if (!amount.isZero() && amount.isPositive() !== row.amount.isPositive())
      continue;
    if (onlyRounding(ret, amount, row.amount, times)) out.push({ row, amount });
  }
  if (!out.length || (await byMovedLines(its))) return [];
  const saved = await savedAmounts(ret, 'taxes');
  return saved ? out.filter((x) => saved.has(x.amount.abs().store)) : out;
}
