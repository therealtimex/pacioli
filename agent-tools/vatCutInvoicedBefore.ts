/**
 * Issue 258: goods invoiced at 8 % in December that leave in January. What
 * normally counts is the day they pass to the buyer, so 10 % may apply; no
 * accountant has confirmed that for us yet. A company that pays VAT on its
 * revenue is told about its percentage instead. A draft says it once its
 * shipment is posted (vatCut.ts `vatCutNote`). When the sale was posted first,
 * the answer that posts the shipment says it, and Month end
 * (vatShippedLater.ts). Nothing is refused, and no figure changes.
 */
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ownCutTemplates } from 'models/regionalModels/vn/ownSalesTax';
import {
  isVatCutTemplate,
  vatCutDay,
  vatCutSpans,
  vatInvoiceDate,
} from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import {
  billsMoreThanLeft,
  CHECK_FIRST,
  InvoicedBefore,
  LeftAfter,
  saleLineLeft,
  salesShipped,
} from './invoicedBefore';
import { taxOnRevenueOn } from './taxOnRevenue';

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** What `cutInvoicedBefore` finds: a sale at 8 % and its lines. */
export interface CutBefore extends LeftAfter {
  basis: string;
  /** Whether the company paid VAT on its revenue then; null: not said. */
  onRevenue: boolean | null;
}

/** The sales at 8 % that a posted shipment delivers after the rate ended. */
export async function cutInvoicedBefore(shipment: Doc): Promise<CutBefore[]> {
  const { fyo } = shipment;
  const day = storedCalendarDate(shipment.date as string | Date);
  if (
    shipment.schemaName !== ModelNameEnum.Shipment ||
    !shipment.submitted ||
    shipment.returnAgainst ||
    !day ||
    !isVietnamCompany(fyo)
  )
    return [];
  const spans = await vatCutSpans(fyo);
  if (!vatCutDay(spans, day).ended) return [];
  const out: CutBefore[] = [];
  for (const { sale, isDelivered } of await salesShipped(shipment)) {
    const date = vatInvoiceDate(sale);
    const { inForce, through, basis } = vatCutDay(spans, date);
    if (!inForce) continue;
    const rows = (sale.items ?? []) as Doc[];
    const own = await ownCutTemplates(
      fyo,
      rows.map((row) => row.tax)
    );
    const lines: LeftAfter['lines'] = [];
    for (const [i, row] of rows.entries()) {
      const tax = String(row.tax ?? '');
      if (!isVatCutTemplate(tax) && !own.has(tax)) continue;
      if (!isDelivered(row)) continue;
      const { leftBy } = await saleLineLeft(fyo, sale, row);
      const inTime = leftBy(through);
      // The invoice's own units had left by then: these are others.
      if (leftBy('9999-12-31') <= inTime) continue;
      // Corrected by a credit note since: what it still bills left in time.
      if (!(await billsMoreThanLeft(sale, row, inTime, through))) continue;
      const item = String(row.item ?? '');
      lines.push({ line: i + 1, item, isPart: inTime > 0 });
    }
    if (!lines.length) continue;
    const { vat: onRevenue } = await taxOnRevenueOn(fyo, date);
    out.push({ sale, date, day, through, basis, onRevenue, lines });
  }
  return out;
}

export async function vatCutInvoicedBeforeField(
  shipment: Doc
): Promise<{ vatCutInvoicedBefore?: InvoicedBefore }> {
  // A note never undoes what has posted.
  const found = await cutInvoicedBefore(shipment).catch(() => []);
  const invoices = found.map(({ sale, lines }) => ({
    name: String(sale.name),
    lines: lines.map((l) => l.line),
  }));
  const what = new Set(
    found.map(({ onRevenue, through }) =>
      onRevenue === true
        ? `This company pays VAT on its revenue: tell the Human to ask their accountant whether the reduction in its percentage still applies to this delivery. Change nothing before they answer.`
        : `What normally counts for goods is the day the buyer takes ownership or gets the right to use them (Decree 254/2026/NĐ-CP, Article 9(1)); no accountant has confirmed that for us yet. So 10% may apply to the part transferred after ${dmy(
            through
          )}, unless the 8% relief is extended. Tell the Human: ${CHECK_FIRST}${
            onRevenue === null
              ? ' If the company pays VAT on its revenue, ask whether the reduction in its percentage still applies instead.'
              : ''
          }`
    )
  );
  const said = found.map(({ sale, date, day, through, basis, lines }) => {
    const named = lines.map(
      (l) =>
        `line ${l.line}, ${l.item}${
          l.isPart ? ` (part shipped by ${dmy(through)})` : ''
        }`
    );
    return `${String(sale.name)} was posted before: it is dated ${dmy(
      date
    )} and charges 8% VAT on ${named.join('; ')}. These goods left on ${dmy(
      day
    )}, after that rate ended on ${dmy(through)} (${basis}).`;
  });
  return invoices.length
    ? {
        vatCutInvoicedBefore: {
          invoices,
          message: `${String(shipment.name)} is posted. ${said.join(' ')} ${[
            ...what,
          ].join(' ')}`,
        },
      }
    : {};
}
