/**
 * Pacioli (issue 133): posted invoices whose lines have a VAT rate while the
 * books have no VAT for them. Frappe Books makes such invoices from June 2025
 * on, once their discount is after tax. The VAT lists and the return 01/GTGT
 * show them at their rate with VAT 0, as posted, and the ledger agrees, so
 * nothing else tells. They are named beside the figures, which stay as they
 * are: whether VAT was due is the accountant's to say.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { whoCannotDeductOn } from 'models/vatMethod';
import type { VatListRow } from 'reports/vn/vatInvoiceList';

/** The categories a line can have without any VAT. */
const NO_TAX = ['0', 'KCT', 'KKKNT', 'none'];

/**
 * Of a VAT list's rows, the invoices (and notes) without a tax row though
 * their lines come to some VAT. Not one of a day on which the company isn't on
 * the deduction method; nor one whose VAT is on another account, or too small
 * to be a dong.
 */
export async function noVatPosted(
  fyo: Fyo,
  kind: 'sales' | 'purchase',
  rows: Pick<VatListRow, 'invoice' | 'date' | 'rate' | 'vat'>[]
): Promise<string[]> {
  const schemaName =
    kind === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  const dates = new Map(
    rows
      .filter((r) => !NO_TAX.includes(r.rate) && !Number(r.vat))
      .map((r) => [r.invoice, r.date])
  );
  const deducts = new Map<string, boolean>();
  const out: string[] = [];
  for (const [name, date] of dates) {
    if (!deducts.has(date))
      deducts.set(date, !(await whoCannotDeductOn(fyo, date)));
    if (!deducts.get(date)) continue;
    const invoice = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
    if (invoice.taxes?.length) continue;
    const { way } = await invoice.loadTaxBase();
    const due = await invoice.taxRowsOn(
      invoice.basesOf(await invoice.computeTaxBase(way))
    );
    if ([...due.values()].some((amount) => !amount.isZero())) out.push(name);
  }
  return out;
}

/** finance-architect's words; the pages have their own (locales). */
export const NO_VAT_POSTED_NOTE = {
  sales:
    "The lines of these invoices have a VAT rate, but the books have no VAT for them, so they stand here with VAT 0. Invoices from Frappe Books with a discount after tax can be like this. No figure is changed here. Look at each invoice as it was issued, and ask the accountant whether VAT was due on it, before the return is filed, and also if it is filed already. Don't cancel or correct one before that.",
  purchase:
    "The lines of these bills have a VAT rate, but the books have no VAT for them, so they stand here with VAT 0 and none is deducted. Bills from Frappe Books with a discount after tax can be like this. No figure is changed here. Look at each supplier's invoice: if it has VAT, ask the accountant whether and how it can still be deducted. Don't cancel or correct one before that.",
};
