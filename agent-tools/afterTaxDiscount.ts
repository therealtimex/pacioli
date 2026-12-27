/**
 * Issue 133: what an invoice's discount after tax does to its tax, for the
 * Amounts box. "Lines + tax − total" is the discount as it posts; which one
 * that is, the figures can't tell:
 *
 * - `less`: the discount without the tax in it, as Pacioli posts it since
 *   issue 122 (the tax row is on the price after the discount);
 * - `full`: the whole discount, on an invoice from before that, and on its
 *   credit notes: its tax is on the price before the discount;
 * - `none`: there is no tax in it.
 *
 * Read from the document as it is now and shown beside what was signed, only
 * while it has the figures that were signed (approvalTaxRates.ts). Display
 * only: outside the snapshot, the content hash, the posting and the signature.
 */
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { moneyUnits, unitsMoney } from 'models/baseModels/Invoice/taxBase';
import {
  isVietnamCompany,
  taxRowKey,
} from 'models/baseModels/Invoice/vietnamInvoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import type { Money } from 'pesa';
import type { AfterTaxDiscount } from './viewTypes';

const lineHasDiscount = (line: InvoiceItem) =>
  line.setItemDiscountAmount
    ? !line.itemDiscountAmount?.isZero()
    : !!line.itemDiscountPercent;

/**
 * Whether `invoice` has no tax though its lines have a rate and a price: from
 * June 2025 Frappe Books worked out none once a discount was after tax. The
 * core can't tell it from one that was taxed, so a return of it would give
 * back a tax nobody was charged.
 */
export async function hasNoTaxItShould(invoice: Invoice): Promise<boolean> {
  if (!invoice.discountAfterTax || invoice.taxes?.length) return false;
  const spread = await invoice.computeTaxBase('spread');
  const due = await invoice.taxRowsOn(invoice.basesOf(spread));
  return [...due.values()].some((amount) => !amount.isZero());
}

/**
 * Whether what `invoice` and the returns before this one have can't be told
 * apart from its stored figures. Older versions of Frappe Books kept amounts
 * that aren't whole cents, took an amount off a line once instead of for each
 * unit, and turned the sign of a second tax row on a return. The core compares
 * exactly, so it would take such an invoice for one of its own, and give back
 * another tax than was charged.
 */
export async function hasUnclearFigures(invoice: Invoice): Promise<boolean> {
  if (!invoice.discountAfterTax || invoice.getTotalDiscount().isZero())
    return false;
  const decimals = invoice.taxBaseDecimals;
  const taxesOf = (doc: Invoice) =>
    (doc.taxes ?? []).map((row) => row.amount ?? invoice.fyo.pesa(0));
  const isWhole = (doc: Invoice) =>
    [doc.netTotal, doc.grandTotal, ...taxesOf(doc)].every(
      (m) => !m || m.eq(unitsMoney(doc.fyo, moneyUnits(m, decimals), decimals))
    );
  const returns = await invoice.getSubmittedReturns();
  if (![invoice, ...returns].every(isWhole)) return true;

  const { way } = await invoice.loadTaxBase();
  const typed = (invoice.taxes ?? []).some(
    (row) => row.statedAmount?.isZero() === false
  );
  if (!typed) {
    const perRate = isVietnamCompany(invoice.fyo);
    const left = await invoice.taxRowsOn(
      invoice.basesOf(await invoice.computeTaxBase(way))
    );
    for (const row of invoice.taxes ?? []) {
      const key = taxRowKey(perRate, row.account!, row.rate!);
      const due = left.get(key) ?? invoice.fyo.pesa(0);
      left.set(key, due.sub(row.amount!));
    }
    if ([...left.values()].some((m) => !m.isZero())) return true;
  }
  if (way !== 'old') return false;

  // Its tax is on the full price: the total is all of it less the discount.
  const add = (all: Money[]) =>
    all.reduce((sum, m) => sum.add(m), invoice.fyo.pesa(0));
  const fits = (doc: Invoice) =>
    !!doc.redeemLoyaltyPoints ||
    add([doc.netTotal!, ...taxesOf(doc)])
      .abs()
      .sub(doc.getTotalDiscount().abs())
      .eq(doc.grandTotal!.abs());
  const isBack = (doc: Invoice) =>
    taxesOf(doc).every((m, i) => {
      const its = taxesOf(invoice)[i];
      return m.isZero() || !its || m.isNegative() !== its.isNegative();
    });
  return !fits(invoice) || !returns.every((doc) => fits(doc) && isBack(doc));
}

/**
 * Whether a credit note's own terms aren't what it takes: the last one keeps
 * the invoice's whole amount in its field, and takes what is left of it. Told
 * by the core's share for its lines, but for what rounding can move.
 */
async function takesTheRest(note: Invoice): Promise<boolean> {
  if (!note.isReturn || !note.returnAgainst) return false;
  const original = (await note.fyo.doc.getDoc(
    note.schemaName,
    note.returnAgainst
  )) as Invoice;
  if (!original.sharesDiscountByLine) return false;
  const shares = await note.returnDiscountShares(original);
  const share = shares.reduce((sum, u) => sum + u, 0n);
  const says = moneyUnits(
    note.getInvoiceDiscountAmount().abs(),
    note.taxBaseDecimals
  );
  const apart = share > says ? share - says : says - share;
  return apart > BigInt(3 * (note.items?.length ?? 1));
}

/** `{ afterTaxDiscount }`; nothing without a discount after tax. */
export async function afterTaxDiscountField(
  doc: Doc
): Promise<{ afterTaxDiscount?: AfterTaxDiscount }> {
  const invoice = doc as Invoice;
  if (!doc.fieldMap?.discountAfterTax || !invoice.discountAfterTax) return {};
  const { way } = await invoice.loadTaxBase();
  if (invoice.getTotalDiscount().isZero()) return {};
  // Off the whole invoice it comes off every line; else off its own line.
  const whole = !!invoice.hasInvoiceLevelDiscount?.();
  const rates = await invoice.lineTaxRates();
  const taxed = (invoice.items ?? []).some(
    (line, i) => rates[i] !== 0 && (whole || lineHasDiscount(line))
  );
  const untaxed =
    !taxed || (!doc.isReturn && (await hasNoTaxItShould(invoice)));
  const tax = untaxed ? 'none' : way === 'old' ? 'full' : 'less';
  const rest = whole && (await takesTheRest(invoice));
  return { afterTaxDiscount: { tax, ...(rest ? { rest } : {}) } };
}
