/**
 * Issue 388: posted invoices with a line that still has an amount off each
 * unit from Frappe Books, taken off again there or replaced by a percentage
 * (models/baseModels/Invoice/leftoverDiscount.ts). Read only: they are named
 * beside the figures, which stay as they are.
 */
import type { Fyo } from 'fyo';
import { movedInvoice } from 'models/baseModels/Invoice/approvedLines';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  hasAmount,
  keepsPercent,
  leftoverDiscounts,
  unitPrice,
} from 'models/baseModels/Invoice/leftoverDiscount';
import type { LeftoverLine } from 'models/baseModels/Invoice/leftoverDiscount';
import { calendarDateString } from 'models/posting/postingContent';
import type { Money } from 'pesa';

type SchemaName = 'SalesInvoice' | 'PurchaseInvoice';

export interface LeftoverInvoice {
  schemaName: SchemaName;
  name: string;
  date: string;
  lines: LeftoverLine[];
  /** Its discounts don't come to its total, and no line can be told. */
  unclear: boolean;
  /**
   * Its sums at each VAT rate, or line of business, are wrong too: the total
   * is right, and is shared over them by what the lines say.
   */
  inTaxReports: boolean;
  /** Its sums at each VAT rate are. */
  inVatReports: boolean;
  invoice: Invoice;
}

export async function leftoverInvoices(
  fyo: Fyo,
  schemaNames: SchemaName[] = ['SalesInvoice', 'PurchaseInvoice']
): Promise<LeftoverInvoice[]> {
  const out: LeftoverInvoice[] = [];
  for (const schemaName of schemaNames) {
    const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'itemDiscountAmount'],
    })) as { parent: string; itemDiscountAmount: unknown }[];
    // Only documents with a line that has such an amount are read in full.
    const names = new Set(
      rows
        .filter((r) => Number(r.itemDiscountAmount ?? 0) !== 0)
        .map((r) => r.parent)
    );
    for (const name of [...names].sort()) {
      const invoice = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      const its = await leftoverDiscounts(invoice);
      if (!its) continue;
      if (await isChanged(invoice)) continue;
      const wrong = its.unclear || its.lines.some((line) => line.readsWrong);
      out.push({
        schemaName,
        name,
        date: calendarDateString(invoice.date as Date) ?? '',
        ...its,
        inTaxReports: wrong && (await sharesItsTotal(fyo, invoice)),
        inVatReports: wrong && hasSeveralRates(invoice),
        invoice,
      });
    }
  }
  return out;
}

export interface ShortReturns {
  /** What each gave back for a unit, counted as `charged` is. */
  returns: { name: string; quantity: number; gaveBack: Money }[];
  /** The difference in all. */
  short: Money;
}

export interface PercentLine extends ShortReturns {
  schemaName: SchemaName;
  name: string;
  /** Its place on the invoice, from 0. */
  at: number;
  charged: Money;
  invoice: Invoice;
}

/**
 * The returns of line `at` that took off what is stored on it, though it was
 * never charged: price rules were on, up to v0.4.65. One that the till has
 * paid out counts, posted or not: it posts as it was paid.
 */
export async function shortReturns(
  invoice: Invoice,
  at: number,
  charged: Money
): Promise<ShortReturns> {
  const { fyo, schemaName } = invoice;
  const line = invoice.items![at];
  const rows = (await fyo.db.getAllRaw(schemaName, {
    // A bill has no till.
    fields: [
      'name',
      'submitted',
      ...(schemaName === 'SalesInvoice' ? ['tillSession'] : []),
    ],
    filters: { returnAgainst: invoice.name!, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; submitted: unknown; tillSession?: string | null }[];
  const before: Invoice[] = [];
  const out: ShortReturns = { returns: [], short: fyo.pesa(0) };
  for (const row of rows) {
    if (!Number(row.submitted) && !row.tillSession) continue;
    // A copy of its own: whether it posted with discounts is set on it.
    const ret = (await fyo.doc.getDoc(schemaName, row.name, {
      skipDocumentCache: true,
    })) as Invoice;
    await ret.loadPostedDiscounting();
    const takes = await ret.getReturnTakes(invoice, before);
    before.push(ret);
    if (!ret.enableDiscounting) continue;
    for (const [i, its] of (ret.items ?? []).entries()) {
      const took = hasAmount(line)
        ? !!its.setItemDiscountAmount &&
          !!its.itemDiscountAmount?.eq(line.itemDiscountAmount!)
        : !its.setItemDiscountAmount &&
          its.itemDiscountPercent === line.itemDiscountPercent;
      const quantity = takes[i]
        .filter((take) => take.line === at)
        .reduce((sum, take) => sum + take.quantity, 0);
      if (!took || !quantity) continue;
      const gaveBack = await unitPrice(its, hasAmount(line));
      const less = charged.sub(gaveBack);
      if (!less.isPositive()) continue;
      out.returns.push({ name: row.name, quantity, gaveBack });
      out.short = out.short.add(less.mul(quantity));
    }
  }
  return out;
}

/** Lines with a percentage that was never charged, but a return took it off. */
export async function percentLines(fyo: Fyo): Promise<PercentLine[]> {
  const out: PercentLine[] = [];
  for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'] as const) {
    const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'itemDiscountAmount', 'itemDiscountPercent'],
      filters: { setItemDiscountAmount: true },
    })) as {
      parent: string;
      itemDiscountAmount: unknown;
      itemDiscountPercent: unknown;
    }[];
    const names = new Set(
      rows
        .filter(
          (r) =>
            Number(r.itemDiscountAmount ?? 0) === 0 &&
            Number(r.itemDiscountPercent ?? 0) !== 0
        )
        .map((r) => r.parent)
    );
    for (const name of [...names].sort()) {
      const invoice = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
      if (!invoice.submitted || invoice.cancelled || invoice.isReturn) continue;
      if (await isChanged(invoice)) continue;
      for (const [at, line] of invoice.items!.entries()) {
        if (!keepsPercent(line)) continue;
        const its = await shortReturns(invoice, at, line.rate!);
        if (its.returns.length)
          out.push({
            schemaName,
            name,
            at,
            charged: line.rate!,
            invoice,
            ...its,
          });
      }
    }
  }
  return out;
}

/** Issue 384's: its owner puts its lines back (list_changed_invoices). */
async function isChanged(invoice: Invoice): Promise<boolean> {
  const moved = await movedInvoice(invoice);
  return !!moved && typeof moved === 'object' && !!moved.money;
}

const hasSeveralRates = (invoice: Invoice) =>
  new Set(invoice.items!.map((line) => line.tax || '')).size > 1;

/** Whether its lines have more than one VAT rate or line of business. */
async function sharesItsTotal(fyo: Fyo, invoice: Invoice): Promise<boolean> {
  if (hasSeveralRates(invoice)) return true;
  if (invoice.schemaName !== 'SalesInvoice') return false;
  const items = [...new Set(invoice.items!.map((line) => line.item!))];
  const lines = (await fyo.db.getAllRaw('Item', {
    fields: ['businessLine'],
    filters: { name: ['in', items] },
  })) as { businessLine?: string | null }[];
  return new Set(lines.map((l) => (l.businessLine ?? '').trim())).size > 1;
}

/** For a household's tax and returns; the note has the invoices' names. */
export const LEFTOVER_HOUSEHOLD_WORDS = {
  en: "On each of these invoices, a line still shows a discount that was taken off again, or replaced by a percentage, in Frappe Books. Each invoice's total is right, but how it is split between your lines of business isn't, so the tax here can be wrong. Show this to your accountant before you file, and also if you have filed already.",
  vi: 'Một dòng của các hóa đơn này vẫn ghi khoản chiết khấu đã được bỏ hoặc thay bằng tỷ lệ phần trăm trong Frappe Books. Tổng tiền của từng hóa đơn vẫn đúng, nhưng phần chia cho từng ngành nghề thì không, nên số thuế ở đây có thể sai. Hãy cho kế toán xem trước khi nộp tờ khai, và cả khi đã nộp rồi.',
  pl: 'Pozycja tych faktur nadal pokazuje rabat, który w Frappe Books usunięto albo zastąpiono procentem. Suma każdej faktury jest prawidłowa, ale jej podział na rodzaje działalności już nie, więc podatek może tu być błędny. Pokaż to księgowemu przed złożeniem deklaracji, a także jeśli jest już złożona.',
};

/** The same for the year's revenue notice (01/TKN-CNKD): it has no tax. */
export const LEFTOVER_YEAR_WORDS = {
  en: "On each of these invoices, a line still shows a discount that was taken off again, or replaced by a percentage, in Frappe Books. Each invoice's total is right, and so is the total revenue here. But how it is split between your lines of business can be wrong. Show this to your accountant before you file, and also if you have filed already.",
  vi: 'Một dòng của các hóa đơn này vẫn ghi khoản chiết khấu đã được bỏ hoặc thay bằng tỷ lệ phần trăm trong Frappe Books. Tổng tiền của từng hóa đơn và tổng doanh thu ở đây vẫn đúng, nhưng doanh thu của từng ngành nghề có thể sai. Hãy cho kế toán xem trước khi nộp thông báo, và cả khi đã nộp rồi.',
  pl: 'Pozycja tych faktur nadal pokazuje rabat, który w Frappe Books usunięto albo zastąpiono procentem. Suma każdej faktury i łączny przychód są tu prawidłowe, ale podział przychodu na rodzaje działalności może być błędny. Pokaż to księgowemu przed złożeniem zawiadomienia, a także jeśli jest już złożone.',
};

export const LEFTOVER_NOTE =
  "On each of these invoices, a line still shows a discount that was taken off again, or replaced by a percentage, in Frappe Books. Each invoice's total is right, but its sums at each VAT rate are not. No figure is changed here. Show them to the accountant before the return is filed, and also if it is filed already; get_line_discount_audit says what was charged.";

/** The invoices of a period whose shares in a tax report are wrong. */
export async function leftoversInReport(
  fyo: Fyo,
  { fromDate, toDate }: { fromDate: string; toDate: string },
  schemaNames: SchemaName[],
  /** A household's tax goes by its lines of business too. */
  its: 'inVatReports' | 'inTaxReports' = 'inVatReports'
): Promise<string[]> {
  return (await leftoverInvoices(fyo, schemaNames))
    .filter((x) => x[its] && x.date >= fromDate && x.date <= toDate)
    .map(({ name }) => name);
}
