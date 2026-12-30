/**
 * Issue 258: goods invoiced at 8 % in December that leave in January. For
 * goods, the day they are handed over counts, so 10 % may apply; no accountant
 * has confirmed that for us yet. A draft says it once its shipment is posted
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
  InvoicedBefore,
  saleLineLeft,
  salesShipped,
  stillBilled,
} from './invoicedBefore';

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
        if ((await stillBilled(sale, row)) <= inTime + 1e-6) continue;
        lines.push(i + 1);
        named.push(
          `line ${i + 1}, ${String(row.item ?? '')}${
            inTime > 0 ? ' (part of it had left in time)' : ''
          }`
        );
      }
      if (!lines.length) continue;
      const name = String(sale.name);
      invoices.push({ name, lines });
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
          message: `${String(shipment.name)} is posted. ${said.join(
            ' '
          )} For goods, the day they are handed over to the customer counts (Decree 254/2026/NĐ-CP, Article 9(1)); no accountant has confirmed that for us yet. So 10% may apply to them. Tell the Human, and ask how their accountant wants it corrected. Change nothing before they answer: an invoice that the customer has already must be corrected itself.`,
        },
      }
    : {};
}
