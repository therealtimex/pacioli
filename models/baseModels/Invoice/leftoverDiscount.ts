/**
 * Issue 388: Frappe Books keeps an amount off each unit on the line after it
 * was taken off again, or replaced by a percentage. A version up to 0.4.57
 * gave such a line its tick back when the goods were sent with price rules on:
 * the line then says that it had a discount which was never charged.
 *
 * Nothing posted reads otherwise for it. A new return of a part is refused
 * where it would go by such a line, and get_line_discount_audit names it.
 */
import { isPesa } from 'fyo/utils';
import type { Money } from 'pesa';
import type { InvoiceItem } from '../InvoiceItem/InvoiceItem';
import type { Invoice } from './Invoice';
import { isVietnamCompany, taxRowKey } from './vietnamInvoice';

export interface LeftoverLine {
  /** Its place on the invoice, from 0. */
  at: number;
  item: string;
  /** A unit less the line's own discount, before tax: as charged, as it says. */
  charged: Money;
  says: Money;
  readsWrong: boolean;
}

export interface Leftovers {
  lines: LeftoverLine[];
  /** Its discounts don't come to its total, and nothing tells which is wrong. */
  unclear: boolean;
}

export const hasAmount = (line: InvoiceItem) =>
  !!line.itemDiscountAmount && !line.itemDiscountAmount.isZero();
export const takesAmount = (line: InvoiceItem) =>
  !!line.setItemDiscountAmount && hasAmount(line);

/** Null where no line of a posted invoice has one. */
export async function leftoverDiscounts(
  invoice: Invoice
): Promise<Leftovers | null> {
  if (!invoice.submitted || invoice.cancelled || invoice.isReturn) return null;
  if (!(invoice.items ?? []).some(hasAmount)) return null;
  // A copy of its own: the ticks are tried on it.
  const doc = (await invoice.fyo.doc.getDoc(invoice.schemaName, invoice.name, {
    skipDocumentCache: true,
  })) as Invoice;
  await doc.loadPostedDiscounting();
  if (!doc.enableDiscounting) return null;
  const ticked = doc.items!.filter(takesAmount);
  const never = ticked.length ? await neverCharged(doc, ticked) : [];
  const lines: LeftoverLine[] = [];
  for (const [at, line] of doc.items!.entries()) {
    const readsWrong = !!never?.includes(line);
    if (!hasAmount(line) || (line.setItemDiscountAmount && !readsWrong))
      continue;
    const charged = await unitPrice(line, false);
    lines.push({
      at,
      item: line.item!,
      charged,
      says: readsWrong ? await unitPrice(line, true) : charged,
      readsWrong,
    });
  }
  return lines.length || !never ? { lines, unclear: !never } : null;
}

/**
 * A percentage stored beside the tick for an amount, and no amount: it was
 * never taken off. Up to v0.4.65 a return with price rules on lost the tick.
 */
export const keepsPercent = (line: InvoiceItem) =>
  !!line.setItemDiscountAmount &&
  !hasAmount(line) &&
  !!line.itemDiscountPercent;

/** A unit of `line` less its own discount, before tax. */
export async function unitPrice(
  line: InvoiceItem,
  byAmount: boolean
): Promise<Money> {
  const rate = line.rate!;
  if (!byAmount) return rate.sub(rate.percent(line.itemDiscountPercent ?? 0));
  const off = line.itemDiscountAmount!;
  // Taken off after tax, it has tax in it.
  const tax = line.discountAfterTax ? await line.getTotalTaxRate() : 0;
  return rate.sub(tax ? off.div(1 + tax / 100) : off);
}

/**
 * The lines of `ticked` that never had their amount: the one choice of them
 * that comes to the total and to each tax which the invoice posted. Null where
 * none does, or more than one.
 */
async function neverCharged(
  doc: Invoice,
  ticked: InvoiceItem[]
): Promise<InvoiceItem[] | null> {
  const points = doc.redeemsPoints;
  // What its points were worth isn't known: nor is what its lines come to.
  if (points && !doc.keptLoyaltyValue()) return [];
  if ((await comesToPosted(doc)).total) return [];
  // A tax in its discount or points is worked out at its rate as it is now.
  const carves = doc.discountAfterTax || (points && !doc.pointsArePayment);
  const found: InvoiceItem[][] = [];
  let anyTaxes = false;
  try {
    // With more lines than eight it isn't looked for.
    for (let choice = 1; ticked.length <= 8 && choice < 2 ** ticked.length; ) {
      await setTicks(ticked, choice);
      const { total, taxes } = await comesToPosted(doc);
      anyTaxes ||= taxes;
      if (total && taxes)
        found.push(ticked.filter((_, i) => choice & (2 ** i)));
      choice++;
    }
  } finally {
    await setTicks(ticked, 0);
  }
  // Its tax was changed since: that says nothing about the lines.
  if (carves && !anyTaxes) return [];
  // A price rule can have changed a line in another way as well.
  const byRule = !!doc.pricingRuleDetail?.length;
  return found.length === 1 && !byRule ? found[0] : null;
}

/** Takes the tick off the lines of `ticked` that `without` names, as bits. */
async function setTicks(ticked: InvoiceItem[], without: number) {
  for (const [i, line] of ticked.entries()) {
    line.setItemDiscountAmount = !(without & (2 ** i));
    // The discount on the whole is taken after the line's own.
    for (const field of ['itemDiscountedTotal', 'itemTaxedTotal'] as const) {
      const value = await line.formulas[field]?.formula?.();
      if (isPesa(value)) line[field] = value;
    }
  }
}

/** Whether its lines, as `doc` has them, come to its posted total and taxes. */
async function comesToPosted(
  doc: Invoice
): Promise<{ total: boolean; taxes: boolean }> {
  const none = doc.fyo.pesa(0);
  // Frappe Books doesn't round: by as much as each row can be rounded.
  const rows = doc.items!.length + (doc.taxes ?? []).length + 1;
  const rounding = doc.fyo
    .pesa(rows)
    .div(String(2 * 10 ** doc.taxBaseDecimals));
  const near = (a: Money, b: Money) => a.sub(b).abs().lte(rounding);
  const perRate = isVietnamCompany(doc.fyo);
  const byTax = (
    list: { account?: string; rate?: number | null; amount?: Money }[]
  ) =>
    list.reduce((sums, { account, rate, amount }) => {
      const key = taxRowKey(perRate, account ?? '', rate ?? 0);
      return sums.set(key, (sums.get(key) ?? none).add(amount ?? none));
    }, new Map<string, Money>());
  const posted = byTax((doc.taxes ?? []) as Parameters<typeof byTax>[0]);
  const net = (doc.netTotal ?? none).add(
    [...posted.values()].reduce((a, b) => a.add(b), none)
  );
  const found = { total: false, taxes: false };
  const was = [doc._taxBase, doc._postingWay] as const;
  try {
    for (const way of ['spread', 'old'] as const) {
      doc._postingWay = way;
      await doc.loadTaxBase();
      const now = byTax((await doc.computeTaxSummary()).rows);
      const taxes = [...new Set([...posted.keys(), ...now.keys()])].every(
        (key) => near(posted.get(key) ?? none, now.get(key) ?? none)
      );
      // With the taxes as they posted: a tax can have another rate now.
      const total = near(
        net
          .sub(doc.getCarvedTotalDiscount())
          .sub(await doc.getPostedLoyaltyValue()),
        doc.grandTotal!
      );
      if (total && taxes) return { total, taxes };
      found.total ||= total;
      found.taxes ||= taxes;
    }
  } finally {
    [doc._taxBase, doc._postingWay] = was;
  }
  return found;
}

/** Why a return of a part of `original` can't go by its lines, or null. */
export async function leftoverRefusal(
  ret: Invoice,
  original: Invoice
): Promise<string | null> {
  if (!(original.items ?? []).some(takesAmount)) return null;
  const its = await leftoverDiscounts(original);
  const wrong = its?.lines.filter((line) => line.readsWrong) ?? [];
  if (!its || (!wrong.length && !its.unclear)) return null;
  const takes = new Set(
    (await ret.getReturnTakes(original)).flat().map(({ line }) => line)
  );
  // A discount on the whole is shared by what every line came to.
  const whole =
    original.redeemsPoints || !original.getInvoiceDiscountAmount().isZero();
  const { t } = ret.fyo;
  const sale = original.name!;
  if (its.unclear) {
    const taken = original.items!.some(
      (line, at) => takesAmount(line) && (whole || takes.has(at))
    );
    return taken
      ? t`The discounts on the lines of ${sale} don't fit its total, so a return of a part could give back a wrong amount. Don't give anything back yet: ask your accountant what was charged and how to record it.`
      : null;
  }
  const line =
    wrong.find(({ at }) => takes.has(at)) ?? (whole ? wrong[0] : null);
  if (!line) return null;
  const charged = original.formatOwn(line.charged);
  const says = original.formatOwn(line.says);
  return t`${sale} charged ${charged} for each ${line.item}, but its line now says ${says}, so a return of a part would give back a wrong amount. Don't give anything back yet: ask your accountant how to record ${charged} for each unit.`;
}
