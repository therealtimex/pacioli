/**
 * Issue 289: the VAT category of a sale on a company's own tax template, when
 * the template makes it clear. The VAT list and the return 01/GTGT then count
 * the sale as they count one on Pacioli's own template at that rate.
 *
 * Clear is one row, at exactly 10, 8 or 5 %, whose VAT goes to the output VAT
 * account the list reads, straight or once the sale is paid (issue 296): the
 * return can't wait for the payment (VAT Law Art. 8(1)). 8 % also needs a day on which the rate
 * was in force; a credit note goes by the day of the sale it returns, whose
 * rate it keeps. Anything else is null, and the return asks: 0 %, exempt and
 * not subject to VAT look alike in a template, and another rate has no line.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import { companyToday } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { parseVatTemplateName, VatCategory } from 'regional/vn';
import { VN_VAT_CUT_CATEGORY } from 'regional/vnVatCut';
import {
  isVatCutTemplate,
  shipmentDay,
  usualTemplate,
  VatCutReading,
  vatCutDay,
  vatCutSpans,
  vatInvoiceDate,
  vatRateDay,
} from './vatCut';

const CLEAR = new Map<number, VatCategory>([
  [10, '10'],
  [8, '8'],
  [5, '5'],
]);

export type OwnSalesCategory = (
  tax: string,
  day: string
) => Promise<VatCategory | null>;

/** The rule for one list, whose VAT is read from `vatAccounts`. */
export function ownSalesCategories(
  fyo: Fyo,
  vatAccounts: Set<string>
): OwnSalesCategory {
  const known = new Map<string, VatCategory | null>();
  let spans: Awaited<ReturnType<typeof vatCutSpans>> | undefined;

  const byRows = async (tax: string): Promise<VatCategory | null> => {
    if (parseVatTemplateName(tax)) return null;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['account', 'payment_account', 'rate'],
      filters: { parent: tax },
    })) as {
      account: string;
      payment_account?: string | null;
      rate: unknown;
    }[];
    const [row] = rows;
    if (rows.length !== 1) return null;
    const goesTo = row.payment_account || row.account;
    if (
      !vatAccounts.has(goesTo) ||
      (await accountSideOf(fyo, goesTo)) !== 'sales'
    )
      return null;
    return CLEAR.get(Number(row.rate)) ?? null;
  };

  return async (tax, day) => {
    if (!known.has(tax)) known.set(tax, await byRows(tax));
    const category = known.get(tax) ?? null;
    if (category !== VN_VAT_CUT_CATEGORY) return category;
    spans ??= await vatCutSpans(fyo);
    return vatCutDay(spans, day).inForce ? category : null;
  };
}

/**
 * Issue 258: those of `taxes` that are the company's own templates with 8 %
 * for the output VAT account, straight or once the sale is paid, whatever
 * other rows they have. An 8 % that isn't VAT, such as a service charge, isn't
 * one.
 */
export async function ownCutTemplates(
  fyo: Fyo,
  taxes: unknown[]
): Promise<Set<string>> {
  const names = [...new Set(taxes.filter(Boolean).map(String))].filter(
    (tax) => !parseVatTemplateName(tax)
  );
  const out = new Set<string>();
  if (!names.length || !isVietnamCompany(fyo)) return out;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'payment_account', 'rate'],
    filters: { parent: ['in', names] },
  })) as {
    parent: string;
    account: string;
    payment_account?: string | null;
    rate: unknown;
  }[];
  for (const r of rows)
    if (
      CLEAR.get(Number(r.rate)) === VN_VAT_CUT_CATEGORY &&
      (await accountSideOf(fyo, r.payment_account || r.account)) === 'sales'
    )
      out.add(String(r.parent));
  return out;
}

/**
 * Issue 258: a sale's lines on such a template, dated after the cut, and the
 * day that decides each. Only named: such a template isn't refused, as the
 * goods may have been delivered in time. A day stated on a line isn't kept on
 * these, so it decides nothing. Null when there is nothing to say.
 */
export async function ownCutReading(doc: Doc): Promise<VatCutReading | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return null;
  if (!isVietnamCompany(fyo) || (doc as Invoice).isReturn) return null;
  const rows = (doc.items ?? []) as Doc[];
  if (!rows.some((r) => r.tax && !parseVatTemplateName(String(r.tax))))
    return null;
  const invoiceDate = vatInvoiceDate(doc);
  const spans = await vatCutSpans(fyo);
  const { ended, from, through, basis } = vatCutDay(spans, invoiceDate);
  if (!ended) return null;
  const own = await ownCutTemplates(
    fyo,
    rows.map((r) => r.tax)
  );
  if (!own.size) return null;
  const at10 = usualTemplate(`VAT-${VN_VAT_CUT_CATEGORY}-OUT`);
  const usual =
    at10 && (await fyo.db.exists(ModelNameEnum.Tax, at10)) ? at10 : null;
  const lines: VatCutReading['lines'] = [];
  for (const [i, row] of rows.entries()) {
    if (!own.has(String(row.tax ?? ''))) continue;
    lines.push({
      line: i + 1,
      item: String(row.item ?? ''),
      tax: String(row.tax),
      usual,
      stated: null,
      ...vatRateDay(spans, {
        side: 'sales',
        invoiceDate,
        shipmentDate: await shipmentDay(fyo, doc, row),
      }),
    });
  }
  return { side: 'sales', invoiceDate, cut: { from, through, basis }, lines };
}

/**
 * Issue 258: a sales draft at 8 % dated while the cut ran, whose goods left on
 * a posted shipment after it had ended (the last one, when the line left in
 * parts). By its own date it keeps 8 %; the invoice is due on delivery, so
 * the person is told. Null when there is nothing to say, and before the cut's
 * last day is over.
 */
export async function cutShippedLater(doc: Doc): Promise<VatCutReading | null> {
  const { fyo } = doc;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || doc.submitted)
    return null;
  if (!isVietnamCompany(fyo) || (doc as Invoice).isReturn) return null;
  const rows = (doc.items ?? []) as Doc[];
  if (!doc.backReference && !rows.some((r) => r.orderItem)) return null;
  const invoiceDate = vatInvoiceDate(doc);
  const spans = await vatCutSpans(fyo);
  const cut = vatCutDay(spans, invoiceDate);
  if (!cut.inForce || (await companyToday(fyo)) <= cut.through) return null;
  const own = await ownCutTemplates(
    fyo,
    rows.map((r) => r.tax)
  );
  const lines: VatCutReading['lines'] = [];
  for (const [i, row] of rows.entries()) {
    const tax = String(row.tax ?? '');
    if (!isVatCutTemplate(tax) && !own.has(tax)) continue;
    const day = await shipmentDay(fyo, doc, row);
    const then = day ? vatCutDay(spans, day) : null;
    if (!day || !then?.ended) continue;
    lines.push({
      ...then,
      line: i + 1,
      item: String(row.item ?? ''),
      tax,
      usual: null,
      stated: null,
      day,
      of: 'shipment',
    });
  }
  const { from, through, basis } = cut;
  return lines.length
    ? { side: 'sales', invoiceDate, cut: { from, through, basis }, lines }
    : null;
}
