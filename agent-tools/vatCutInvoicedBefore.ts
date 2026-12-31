/**
 * Issue 258: goods invoiced at 8 % in December that leave in January. What
 * normally counts is the day they pass to the buyer, so 10 % may apply; no
 * accountant has confirmed that for us yet. A company that pays VAT on its
 * revenue is told about its percentage instead. A draft says it once its shipment is posted
 * (vatCut.ts `vatCutNote`). When the sale was posted first, the answer that
 * posts the shipment says it. Nothing is refused, and no figure changes.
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
  saleLineLeft,
  salesShipped,
} from './invoicedBefore';
import { taxOnRevenueOn } from './taxOnRevenue';

/** 2026-12-31 → 31/12/2026, as Vietnamese papers write it. */
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export async function vatCutInvoicedBeforeField(
  shipment: Doc
): Promise<{ vatCutInvoicedBefore?: InvoicedBefore }> {
  const { fyo } = shipment;
  const day = storedCalendarDate(shipment.date as string | Date);
  if (
    shipment.schemaName !== ModelNameEnum.Shipment ||
    !shipment.submitted ||
    shipment.returnAgainst ||
    !day ||
    !isVietnamCompany(fyo)
  )
    return {};
  const invoices: InvoicedBefore['invoices'] = [];
  const said: string[] = [];
  const what = new Set<string>();
  try {
    const spans = await vatCutSpans(fyo);
    if (!vatCutDay(spans, day).ended) return {};
    for (const { sale, isDelivered } of await salesShipped(shipment)) {
      const date = vatInvoiceDate(sale);
      const { inForce, through, basis } = vatCutDay(spans, date);
      if (!inForce) continue;
      const rows = (sale.items ?? []) as Doc[];
      const own = await ownCutTemplates(
        fyo,
        rows.map((row) => row.tax)
      );
      const lines: number[] = [];
      const named: string[] = [];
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
        lines.push(i + 1);
        named.push(
          `line ${i + 1}, ${String(row.item ?? '')}${
            inTime > 0 ? ` (part shipped by ${dmy(through)})` : ''
          }`
        );
      }
      if (!lines.length) continue;
      const name = String(sale.name);
      invoices.push({ name, lines });
      const { vat } = await taxOnRevenueOn(fyo, date);
      what.add(
        vat === true
          ? `This company pays VAT on its revenue: tell the Human to ask their accountant whether the reduction in its percentage still applies to this delivery. Change nothing before they answer.`
          : `What normally counts for goods is the day the buyer takes ownership or gets the right to use them (Decree 254/2026/NĐ-CP, Article 9(1)); no accountant has confirmed that for us yet. So 10% may apply to the part transferred after ${dmy(
              through
            )}, unless the 8% relief is extended. Tell the Human: ${CHECK_FIRST}${
              vat === null
                ? ' If the company pays VAT on its revenue, ask whether the reduction in its percentage still applies instead.'
                : ''
            }`
      );
      said.push(
        `${name} was posted before: it is dated ${dmy(
          date
        )} and charges 8% VAT on ${named.join('; ')}. These goods left on ${dmy(
          day
        )}, after that rate ended on ${dmy(through)} (${basis}).`
      );
    }
  } catch {
    // A note never undoes what has posted.
    return {};
  }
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
