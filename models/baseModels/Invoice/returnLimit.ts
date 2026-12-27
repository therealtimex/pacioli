/**
 * Issue 192: a return gives back no more than was paid for what it returns.
 *
 * A check of its own, apart from how a return's amounts are worked out: it
 * makes the same return again, the same goods at the invoice's own prices,
 * discounts and taxes, without a completion's remainder, and compares the
 * totals. So an ordinary return agrees with it by construction, whatever its
 * discounts, taxes and currency; and what a completion adds is the rounding
 * of the returns before it.
 *
 * The return that takes the last goods may also have what those shares leave
 * over (paidForGoods), but not what an earlier return didn't give back.
 *
 * Compared per return, not only with what is left of the sale: a return in
 * the middle can give back the full price and still be under that.
 *
 * Its limit: a return is compared as a whole. One line giving back too much
 * beside another giving back as much too little isn't seen.
 *
 * Issues 195, 196: an amount off the whole sale is shared as the sale shared
 * it. A return made before that shared it by prices, and what it gave by that
 * rule counts as given (sharedBefore): the return that takes the last goods
 * may make up for it, so a sale half returned then can still be finished.
 */
import { ValidationError } from 'fyo/utils/errors';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import type { Invoice } from './Invoice';
import { returnsMovedExactly } from './returnOfMoved';

export interface ReturnLimit {
  /** What this return gives back, and the most it may. Magnitudes. */
  gives: Money;
  most: Money;
  /**
   * Whether it is over the goods' share, or over what is left of the sale; or
   * (issue 213) saved with a positive quantity, whatever it gives back.
   */
  over: 'share' | 'rest' | 'sign';
  /** An earlier return that gave back too much: what it gave, what was paid. */
  earlier?: { name: string; gives: Money; paid: Money };
  /** The earlier returns, where this one already takes all that is left. */
  after?: { name: string; till: boolean }[];
}

/** Refused by the limit; `limit` has the figures the words give. */
export class ReturnOverSaleError extends ValidationError {
  constructor(message: string, readonly limit: ReturnLimit) {
    super(message);
  }
}

/** Issue 210: its discounts come to more than its goods. */
export class ReturnChargesError extends ValidationError {
  constructor(message: string, readonly amount: string) {
    super(message);
  }
}

const magnitude = (doc: Invoice) => (doc.grandTotal ?? doc.fyo.pesa(0)).abs();

/** Null when the return is within what was paid (or isn't one). */
export async function returnOverLimit(
  ret: Invoice
): Promise<ReturnLimit | null> {
  // In any currency: the rest compares only where amounts are rounded.
  if (ret.hasPositiveReturnLine() && !ret.redeemedReturnRefusal()) {
    const { paid } = await paidForGoods(ret, await invoiceOf(ret), 0);
    return { gives: magnitude(ret), most: paid, over: 'sign' };
  }
  const original = await saleOf(ret);
  if (!original) return null;
  if (await takesTooMany(ret, original)) return null;
  const earlier = await original.getSubmittedReturns(ret);
  const gives = magnitude(ret);
  const completes = !!(await ret.getReturnCompletion());
  const { paid, rounding } = await paidForGoods(
    ret,
    original,
    completes ? earlier.length : 0
  );
  if (gives.gt(paid.add(rounding)) && !(await returnsMovedExactly(ret)))
    return { gives, most: paid, over: 'share' };

  const none = ret.fyo.pesa(0);
  const rest = earlier.reduce(
    (left, doc) => left.sub(magnitude(doc)),
    magnitude(original)
  );
  const figures = figuresOf(ret) * (earlier.length + 1);
  if (gives.gt(rest.add(ret.minorUnit.mul(figures)))) {
    const limit: ReturnLimit = {
      gives,
      most: rest.isNegative() ? none : rest,
      over: 'rest',
      ...(takesAllLeft(original, [
        ...(await takesInOrder(original, earlier)),
        await ret.getReturnTakes(original),
      ])
        ? {
            after: earlier.map((doc) => ({
              name: doc.name!,
              till: !!doc.tillSession,
            })),
          }
        : {}),
    };
    for (const doc of earlier) {
      const over = await overpaidBy(doc);
      if (over) return { ...limit, earlier: { name: doc.name!, ...over } };
    }
    return limit;
  }
  return null;
}

/**
 * The sale's returns as they posted, where a posted one asks: those that stood
 * before it, and itself. It can still be loading. So whatever is worked out
 * from these loads no return: that one would ask the same again, or one after
 * it would, and so on without an end.
 */
export type AsPosted = Invoice[] | undefined;

/** In the order that Invoice.getSubmittedReturns gives them. */
export const byName = (returns: Invoice[]): Invoice[] =>
  [...returns].sort((a, b) => (a.name! < b.name! ? -1 : 1));

const othersOf = async (ret: Invoice, original: Invoice, asPosted: AsPosted) =>
  asPosted
    ? byName(asPosted.filter((doc) => doc.name !== ret.name))
    : await original.getSubmittedReturns(ret);

/** What a return gave back and what was paid for its goods, if that is less. */
export async function overpaidBy(
  ret: Invoice,
  asPosted?: AsPosted
): Promise<{ gives: Money; paid: Money } | null> {
  const original = await saleOf(ret);
  if (!original) return null;
  const others = (await othersOf(ret, original, asPosted)).length;
  const { paid, rounding } = await paidForGoods(
    ret,
    original,
    others,
    asPosted
  );
  const gives = magnitude(ret);
  return gives.gt(paid.add(rounding)) &&
    !(await returnsMovedExactly(ret, asPosted))
    ? { gives, paid }
    : null;
}

/**
 * Issue 412: whether a posted return gave back its goods' share of what the
 * invoice charged, no more and no less, in total and of each tax. Asked only
 * of one that Pacioli didn't post: here someone can give back less on purpose.
 */
export async function givesItsShare(
  ret: Invoice,
  original: Invoice,
  before: Invoice[]
): Promise<boolean> {
  const takes = await ret.getReturnTakes(original, before);
  const none = ret.fyo.pesa(0);
  // As signed: a return's total and its taxes are below zero.
  const near = (a: Money, b: Money, figures: number) =>
    a.sub(b).abs().lte(ret.minorUnit.mul(figures));
  const byAccount = (doc: Pick<Invoice, 'taxes'>) =>
    (doc.taxes ?? []).reduce(
      (sums, { account, amount }) =>
        sums.set(account!, (sums.get(account!) ?? none).add(amount ?? none)),
      new Map<string, Money>()
    );
  const sum = (amounts: Map<string, Money>) =>
    [...amounts.values()].reduce((a, b) => a.add(b), none);
  const gave = byAccount(ret);
  // Frappe Books could leave the tax out: then none is due back either.
  const untaxed = [...byAccount(original).values()].every((a) => a.isZero());
  // Shared as returns share a discount now, or as they did before issue 195.
  for (const byPrice of [false, true]) {
    const share = await shareOf(ret, original, takes, before, {
      before: byPrice,
      withPercent: true,
    });
    let total = share.doc.grandTotal ?? none;
    let due = byAccount(share.doc);
    if (untaxed) {
      total = total.sub(sum(due));
      due = new Map();
    }
    if (
      near(ret.grandTotal ?? none, total, share.figures) &&
      [...new Set([...gave.keys(), ...due.keys()])].every((account) =>
        near(gave.get(account) ?? none, due.get(account) ?? none, 1)
      )
    )
      return true;
  }
  return false;
}

interface Sums {
  given: Money;
  total: Money;
}

/**
 * Null unless `ret` returns every unit that is left. Then what it and the
 * returns before it give back, what the invoice charged, and whether that is
 * exactly the same, in both currencies (issue 384).
 *
 * In the invoice's currency to its last unit. In the books' currency each
 * figure of a foreign note is rounded by itself, by at most one unit: as many
 * figures as issue 192 counts, each one unit of the books' own currency.
 * `books`: those sums, once the invoice's own agree.
 */
export async function allTogether(
  ret: Invoice,
  original: Invoice,
  asPosted?: AsPosted
): Promise<(Sums & { exact: boolean; books?: Sums }) | null> {
  const others = await othersOf(ret, original, asPosted);
  const taken = [
    ...(await takesInOrder(original, others)),
    await ret.getReturnTakes(original, others),
  ];
  if (!takesAllLeft(original, taken)) return null;
  const none = ret.fyo.pesa(0);
  const sum = (amounts: Money[]) => amounts.reduce((a, b) => a.add(b), none);
  const total = magnitude(original);
  const given = sum([...others, ret].map(magnitude));
  if (!given.eq(total)) return { given, total, exact: false };

  const base = (doc: Invoice) => (doc.baseGrandTotal ?? none).abs();
  const inBooks = [base(ret)];
  // The till's that wait for its session haven't posted yet.
  for (const doc of others)
    inBooks.push(doc.submitted ? await postedOn(doc, original) : base(doc));
  const books = {
    given: sum(inBooks),
    total: await postedOn(original, original),
  };
  let units = 0;
  if (original.isMultiCurrency)
    units = (await paidForGoods(ret, original, others.length, asPosted))
      .figures;
  const unit = roundingUnit(original.companyCurrency);
  const apart = books.given.sub(books.total).abs();
  const most = ret.fyo.pesa(unit).mul(units);
  return { given, total, exact: !apart.gt(most), books };
}

/** The smallest unit of a currency; 0 where none is known. */
function roundingUnit(currency: string): string {
  const its = getCurrencyMinorUnit(currency);
  return its ? (10 ** -its.decimals).toFixed(its.decimals) : '0';
}

/** What `doc` posted on `original`'s party account, in the books' currency. */
async function postedOn(doc: Invoice, original: Invoice): Promise<Money> {
  const { fyo } = doc;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name!,
      account: original.account!,
      reverted: false,
    },
  })) as { debit: string; credit: string }[];
  return rows
    .reduce((sum, { debit, credit }) => sum.add(debit).sub(credit), fyo.pesa(0))
    .abs();
}

async function saleOf(ret: Invoice): Promise<Invoice | null> {
  if (!ret.isReturn || !ret.returnAgainst || !ret.items?.length) return null;
  if (ret.minorUnitDecimals === undefined) return null;
  // One that can't post for the points it gives back says that instead.
  if (ret.redeemedReturnRefusal()) return null;
  return await invoiceOf(ret);
}

const invoiceOf = async (ret: Invoice) =>
  (await ret.fyo.doc.getDoc(ret.schemaName, ret.returnAgainst)) as Invoice;

/**
 * More goods than are still unreturned: Invoice.validateReturnQuantities
 * refuses that when it is posted, and says which.
 */
async function takesTooMany(ret: Invoice, original: Invoice) {
  const takes = await ret.getReturnTakes(original);
  return ret.items!.some((item, j) => {
    const taken = takes[j].reduce((sum, { quantity }) => sum + quantity, 0);
    return Math.abs(item.quantity ?? 0) - taken > 1e-9;
  });
}

/** One figure rounds by at most a unit: each line, each tax, the discount. */
const figuresOf = (ret: Invoice) =>
  ret.items!.length + (ret.taxes?.length ?? 0) + 1;

type Takes = { line: number; quantity: number }[][];

/** What each of `returns` takes of the sale's lines, one after another. */
async function takesInOrder(original: Invoice, returns: Invoice[]) {
  const out: Takes[] = [];
  for (const [i, doc] of returns.entries()) {
    out.push(await doc.getReturnTakes(original, returns.slice(0, i)));
  }
  return out;
}

/** Whether `taken`, by return, is every unit of the sale. */
function takesAllLeft(original: Invoice, taken: Takes[]) {
  const left = original.items!.map((item) => Math.abs(item.quantity ?? 0));
  for (const { line, quantity } of taken.flat(2)) left[line] -= quantity;
  return left.every((quantity) => quantity <= 1e-9);
}

/**
 * What was paid for `ret`'s goods; and what rounding can add to it, with that
 * of the `before` returns it makes up for.
 *
 * The goods' share of the sale. The shares of all its returns don't always
 * come to the whole sale: each is rounded. The return that takes the last
 * goods has what they leave too. It is measured by the other returns' shares,
 * not by what they gave: an amount someone chose not to give back stays so.
 * Only a return that gave what the rule before issues 195 and 196 gives for
 * its goods counts by that rule: nobody chose that.
 */
async function paidForGoods(
  ret: Invoice,
  original: Invoice,
  before: number,
  asPosted?: AsPosted
) {
  const others = await othersOf(ret, original, asPosted);
  const takes = await ret.getReturnTakes(original, others);
  const share = await shareOf(ret, original, takes, others, { asPosted });
  let paid = share.total;
  const taken = await takesInOrder(original, others);
  if (others.length && takesAllLeft(original, [...taken, takes])) {
    let rest = magnitude(original);
    for (const [i, doc] of others.entries()) {
      rest = rest.sub(
        (await sharedBefore(doc, original, taken[i], asPosted)) ??
          (
            await shareOf(doc, original, taken[i], others.slice(0, i), {
              asPosted,
            })
          ).total
      );
    }
    if (rest.gt(paid)) paid = rest;
  }
  const figures = share.figures * (before + 1);
  return { paid, figures, rounding: ret.minorUnit.mul(figures) };
}

/**
 * What `ret` gives by the rule before issues 195 and 196, where that is what
 * it gave: an amount off the whole sale shared by prices before the lines'
 * own discounts. Null for any other.
 */
async function sharedBefore(
  ret: Invoice,
  original: Invoice,
  takes: Takes,
  asPosted: AsPosted
): Promise<Money | null> {
  if (
    !original.sharesDiscountByLine ||
    !ret.keepsStoredAmounts ||
    ret.returnDiscountSplit === 'ByLine'
  )
    return null;
  const { total, figures } = await shareOf(ret, original, takes, [], {
    before: true,
    asPosted,
  });
  const apart = total.sub(magnitude(ret)).abs();
  if (apart.gt(ret.minorUnit.mul(figures))) return null;
  // One that charged for a free item (issue 210) left that much more to give.
  const charged = ret.grandTotal?.isPositive() && !ret.netTotal?.isPositive();
  return charged ? total.neg() : total;
}

/**
 * `ret`'s goods at the invoice's terms, worked out on a copy in memory that
 * is never saved.
 */
async function shareOf(
  ret: Invoice,
  original: Invoice,
  takes: Takes,
  /** The returns before it: a line's last units take what they left (#227). */
  returnsBefore: Invoice[],
  {
    before = false,
    withPercent = false,
    asPosted,
  }: {
    /** By the rule before issues 195 and 196. */
    before?: boolean;
    /**
     * Issue 412: with a percentage off the whole invoice as well. The limit
     * doesn't see one: the copy's lines have no discounted total to take it of.
     */
    withPercent?: boolean;
    asPosted?: AsPosted;
  } = {}
) {
  const data = ret.getValidDict(true, true);
  for (const field of ['name', 'submitted', 'cancelled']) delete data[field];
  // The invoice's, as its discounts are: an amount off each unit is more
  // money before tax than after. (Whether discounts are on is the invoice's
  // for every return: Invoice._postedDiscounting.)
  data.discountAfterTax = !!original.discountAfterTax;
  const given: Takes = [];
  data.items = (data.items as DocValueMap[]).flatMap((row, j) => {
    const item = { ...row };
    for (const field of ['name', 'idx', 'parent', 'amount']) delete item[field];
    // A line over several lines of the invoice: a line for each.
    const rows = takes[j].map(({ line, quantity }): DocValueMap => {
      const source = original.items![line];
      return {
        ...item,
        quantity: (item.quantity as number) < 0 ? -quantity : quantity,
        transferQuantity: undefined,
        rate: source.rate ?? ret.fyo.pesa(0),
        tax: source.tax ?? null,
        setItemDiscountAmount: !!source.setItemDiscountAmount,
        itemDiscountAmount: source.itemDiscountAmount ?? ret.fyo.pesa(0),
        itemDiscountPercent: source.itemDiscountPercent ?? 0,
      };
    });
    given.push(...(rows.length ? takes[j].map((take) => [take]) : [[]]));
    return rows.length ? rows : [item];
  });
  const doc = ret.fyo.doc.getNewDoc(ret.schemaName, data, false) as Invoice;
  doc._withoutCompletion = true;
  doc._givenTakes = given;
  doc._oldDiscountSplit = before;
  doc._returnsBefore = returnsBefore;
  doc._asPosted = asPosted;
  await doc.runFormulas();
  if (withPercent && doc.discountPercent && !doc.setDiscountAmount) {
    for (const item of doc.items!)
      for (const field of ['itemDiscountedTotal', 'itemTaxedTotal'] as const)
        item[field] = (await item.formulas[field]?.formula?.()) as Money;
    await doc.runFormulas();
  }
  return {
    doc,
    total: magnitude(doc),
    figures: Math.max(figuresOf(ret), figuresOf(doc)),
  };
}

/** Refuses a return over the limit, at its draft and when it is posted. */
export async function assertReturnWithinSale(ret: Invoice): Promise<void> {
  const limit = await returnOverLimit(ret);
  if (limit) {
    throw new ReturnOverSaleError(returnOverLimitWords(ret, limit), limit);
  }
}

/** Why this return can't be saved or posted, with the way out. */
export function returnOverLimitWords(ret: Invoice, limit: ReturnLimit): string {
  const { t } = ret.fyo;
  const money = (amount: Money) => ret.formatOwn(amount);
  const gives = money(limit.gives);
  const most = money(limit.most);
  const sale = ret.returnAgainst as string;
  if (limit.over === 'sign') {
    const begin = t`This return of ${sale} was saved with a positive quantity, so its discount and tax go the wrong way.`;
    return ret.tillSession
      ? t`${begin} It was recorded at the till: discard it on the page of till session ${
          ret.tillSession as string
        }, and the session can be closed. Then, if it hasn't been made again yet, make the return again once, paid back the same way. The customer already has what was paid back for this one: hand over only what the new return gives back beyond that.`
      : t`${begin} Delete this draft and make the return again.`;
  }
  if (ret.tillSession && ret.inserted) {
    // Recorded at the till before this was refused: the money is paid out.
    const begin =
      limit.over === 'share'
        ? t`This return gives back ${gives}, but ${most} was paid for these goods on ${sale}.`
        : t`This return gives back ${gives}, but only ${most} of ${sale} is left to give back.`;
    return t`${begin} It was recorded at the till: discard it on the page of till session ${
      ret.tillSession as string
    }. Then, if it hasn't been made again yet, make the return again once, paid back the same way. Hand over nothing: the customer already has the money.`;
  }
  if (limit.over === 'share') {
    return t`This return gives back ${gives}, but ${most} was paid for these goods on ${sale}. Delete this draft and make the return again.`;
  }
  if (limit.after?.length) {
    const names = limit.after.map(({ name }) => name).join(', ');
    const begin = t`This return gives back ${gives}, but only ${most} of ${sale} is left to give back, and it already returns all of the goods that are left.`;
    return limit.after.some(({ till }) => till)
      ? t`${begin} ${names} went back at the till and can't be cancelled, so this return can't be made. Ask your accountant how to record what you give back.`
      : t`${begin} Cancel ${names}, then return all of these goods in one return.`;
  }
  if (limit.earlier) {
    const { name, gives: gave, paid } = limit.earlier;
    return t`This return gives back ${gives}, but only ${most} of ${sale} is left to give back: ${name}, an earlier return, gave back ${money(
      gave
    )} for goods that cost ${money(
      paid
    )}. Return all that is left of ${sale} in one return: it gives back the ${most}.`;
  }
  return t`This return gives back ${gives}, but only ${most} of ${sale} is left to give back. Its discount isn't shared evenly over its goods: return all that is left in one return.`;
}
