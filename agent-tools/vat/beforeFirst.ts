/**
 * Issue 419: the owner says that no VAT return was filed yet, and which one is
 * the first. Is there VAT in the books before it? A return is due for those
 * periods too, so the page says it before the yes, and the calendar names it.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { whoCannotDeductOn } from 'models/vatMethod';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { dateToISO } from '../money';

export interface VatBeforeFirst {
  /** The first day with such VAT. */
  from: string;
  sales: string;
  purchases: string;
}

/**
 * The VAT of posted invoices and bills on these accounts before the day, or
 * null. Not of days without deduction: they have no such return.
 */
export async function vatBeforeFirst(
  fyo: Fyo,
  accounts: string[],
  first: string
): Promise<VatBeforeFirst | null> {
  const { SalesInvoice, PurchaseInvoice, AccountingLedgerEntry } =
    ModelNameEnum;
  const rows = (await fyo.db.getAllRaw(AccountingLedgerEntry, {
    fields: ['date', 'debit', 'credit', 'referenceType', 'referenceName'],
    filters: {
      account: ['in', accounts],
      reverted: false,
      referenceType: ['in', [SalesInvoice, PurchaseInvoice]],
    },
  })) as Record<string, unknown>[];
  // Deducted or not goes by the bill's own date, as when it is posted.
  const own = new Map(
    (
      (await fyo.db.getAllRaw(PurchaseInvoice, {
        fields: ['name', 'invoiceDate'],
      })) as Record<string, unknown>[]
    ).map((b) => [b.name, dateToISO(b.invoiceDate)])
  );
  const cannot = new Map<string, boolean>();
  const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
  let [sales, purchases, from] = [ZERO, ZERO, ''];
  for (const r of rows) {
    const date = dateToISO(r.date) ?? '';
    if (!date || date >= first) continue;
    const sale = r.referenceType === SalesInvoice;
    const day = (!sale && own.get(r.referenceName)) || date;
    if (!cannot.has(day))
      cannot.set(day, !!(await whoCannotDeductOn(fyo, day)));
    if (cannot.get(day)) continue;
    const amount = u(r.credit) - u(r.debit);
    if (sale) sales += amount;
    else purchases -= amount;
    if (amount !== ZERO && (!from || date < from)) from = date;
  }
  // By the first of them, not by the sums: a sale in July and its credit note
  // in August come to 0, and July's tax was due all the same.
  return from
    ? { from, sales: formatUnits(sales), purchases: formatUnits(purchases) }
    : null;
}
