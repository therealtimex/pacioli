/**
 * Pacioli (#19, lead core2-task r7 item 6 / r8): a receipt or a shipment
 * drafted from an invoice, and an invoice drafted from a receipt or a
 * shipment. Core functions for the agent tools; they draft, never post (the
 * draft goes through approval like any stock document).
 *
 * - **From an invoice** (posted): a Shipment from a sales invoice, a
 *   PurchaseReceipt from a purchase invoice, for what is not transferred yet
 *   (`stockNotTransferred` per line), linked to the invoice
 *   (`backReference`). Its date is the given calendar date, else the
 *   invoice's (Frappe Books used "now" as a UTC instant); each line's
 *   location the given one, else the invoice's automatic-transfer location,
 *   else Inventory Settings' default.
 * - **From a receipt or a shipment** (posted, not made from an invoice): the
 *   invoice for its lines (item, unit, quantity, rate, batch), linked to it,
 *   at its rates (a date change would re-price lines from the item master).
 *   Refused when an invoice made from it exists (draft or posted). Issue
 *   256: a line whose item's tax is the other side's takes the tax stated
 *   for it, else the one counterpart (Tax/counterpartTax.ts), else refuses.
 *
 * Quantities and values agree: a tracked item's purchase invoice line goes
 * to its expense account, which is "Stock Received But Not Billed" (Item's
 * formula; in Vietnam 3389), so the receipt's credit and the invoice's
 * debit clear it, and the invoice's remaining quantity falls to 0 once the
 * receipt or shipment posts.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  chooseLineTaxes,
  withRows,
  ChosenTax,
  CounterpartContext,
} from 'models/baseModels/Tax/counterpartTax';
import type { InvoiceLineAsks } from 'models/baseModels/Tax/lineTaxes';
import { stateDeliveredOn } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';
import type { StockTransfer } from './StockTransfer';

export class StockLinkError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'StockLinkError';
    this.code = code;
  }
}

export interface DraftedLink {
  schemaName: string;
  name: string;
  date: string;
  lines: { item: string; quantity: number; location?: string | null }[];
}

export const INVOICE_TO_TRANSFER: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: ModelNameEnum.Shipment,
  [ModelNameEnum.PurchaseInvoice]: ModelNameEnum.PurchaseReceipt,
};

export async function posted(fyo: Fyo, schemaName: string, name: string) {
  if (!(await fyo.db.exists(schemaName, name))) {
    throw new StockLinkError(
      'NOT_FOUND',
      `${schemaName} ${name} does not exist`
    );
  }
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  if (!doc.submitted || doc.cancelled) {
    throw new StockLinkError(
      'NOT_POSTED',
      `${schemaName} ${name} is ${
        doc.cancelled ? 'cancelled' : 'a draft'
      }; only a posted document is drafted from`
    );
  }
  return doc;
}

export const lineSummary = (doc: { items?: unknown }) =>
  ((doc.items as Record<string, unknown>[] | undefined) ?? []).map((r) => ({
    item: String(r.item),
    quantity: Number(r.quantity ?? 0),
    location: (r.location as string | null | undefined) ?? null,
  }));

/** A Shipment or PurchaseReceipt for what a posted invoice has not transferred. */
export async function draftStockTransferFromInvoice(
  fyo: Fyo,
  input: {
    invoiceType: 'SalesInvoice' | 'PurchaseInvoice';
    invoice: string;
    date?: string;
    location?: string;
  }
): Promise<DraftedLink> {
  const invoice = (await posted(
    fyo,
    input.invoiceType,
    input.invoice
  )) as Invoice;
  if (invoice.isReturn) {
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${input.invoice} is a return; draft its goods' return from the receipt or shipment (getReturnDoc)`
    );
  }
  const transfer = await invoice.getStockTransfer(false);
  if (!transfer || !(transfer.items ?? []).length) {
    throw new StockLinkError(
      'NOTHING_TO_TRANSFER',
      `${input.invoice} has nothing left to ${
        input.invoiceType === 'SalesInvoice' ? 'ship' : 'receive'
      }`
    );
  }
  if (
    input.location &&
    !(await fyo.db.exists(ModelNameEnum.Location, input.location))
  ) {
    throw new StockLinkError(
      'NOT_FOUND',
      `Location ${input.location} does not exist`
    );
  }
  const date =
    input.date ?? toCalendarDate(invoice.date as Date | string) ?? '';
  await transfer.set('date', parseCalendarDate(date));
  for (const row of transfer.items ?? []) {
    if (input.location) {
      await row.set('location', input.location);
    }
    if (!row.location) {
      throw new StockLinkError(
        'LOCATION_REQUIRED',
        `${String(
          row.item
        )}: no location; give one, or set Inventory Settings' default location`
      );
    }
  }
  await transfer.sync();
  return {
    schemaName: INVOICE_TO_TRANSFER[input.invoiceType],
    name: transfer.name!,
    date,
    lines: lineSummary(transfer),
  };
}

/** The invoice for a posted Shipment or PurchaseReceipt not made from one. */
export async function draftInvoiceFromStockTransfer(
  fyo: Fyo,
  input: {
    transferType: 'Shipment' | 'PurchaseReceipt';
    transfer: string;
    date?: string;
    microDeductsVat?: CounterpartContext['microDeductsVat'];
    /** Issue 340: the supplier's VAT invoice, as stored (Vietnam). */
    vatInvoice?: { series?: string; number?: string; date?: string };
  } & Pick<InvoiceLineAsks, 'lineTaxes' | 'deliveredOn'>
): Promise<DraftedLink & { taxChosen: ChosenTax[] }> {
  const transfer = (await posted(
    fyo,
    input.transferType,
    input.transfer
  )) as StockTransfer;
  if (transfer.backReference) {
    throw new StockLinkError(
      'ALREADY_LINKED',
      `${input.transfer} was made from ${transfer.backReference}; it is invoiced there`
    );
  }
  if (transfer.isReturn) {
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${input.transfer} is a return; draft the credit or debit note from the invoice`
    );
  }
  // Nothing on the transfer records its invoice (its backReference is for
  // one made from an invoice), so look for an invoice made from it.
  const invoiceType =
    input.transferType === 'Shipment'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  const existing = (await fyo.db.getAllRaw(invoiceType, {
    fields: ['name', 'submitted'],
    filters: { backReference: input.transfer, cancelled: false },
  })) as { name: string; submitted?: unknown }[];
  if (existing.length) {
    throw new StockLinkError(
      'ALREADY_LINKED',
      `${input.transfer} is invoiced already by ${existing
        .map((e) => `${e.name}${e.submitted ? '' : ' (draft)'}`)
        .join(', ')}`
    );
  }
  const invoice = await transfer.getInvoice();
  if (!invoice || !(invoice.items ?? []).length) {
    throw new StockLinkError(
      'NOTHING_TO_INVOICE',
      `${input.transfer} has no lines to invoice`
    );
  }
  const { series, number, date: printed } = input.vatInvoice ?? {};
  const received = toCalendarDate(transfer.date as Date | string) ?? '';
  // Issue 340: the VAT's return goes by the bill's date, and there is nothing
  // to deduct before the supplier's invoice: the later of the two.
  const date =
    input.date ?? (printed && printed > received ? printed : received);
  await invoice.set('date', parseCalendarDate(date));
  // Before the taxes, which go by the supplier's invoice's date.
  if (series && number) {
    await invoice.set('invoiceSeries', series);
    await invoice.set('invoiceNumber', number);
  }
  if (printed) await invoice.set('invoiceDate', parseCalendarDate(printed));
  // A date change re-prices invoice lines from the item master (upstream's
  // rate formula): keep the receipt's or shipment's rates.
  const sourceRows = (transfer.items ?? []).filter((r) => r.item && r.quantity);
  for (const [i, row] of (invoice.items ?? []).entries()) {
    const rate = sourceRows[i]?.rate;
    if (rate) {
      await row.set('rate', rate);
    }
  }
  if (!invoice.account) {
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${String(
        transfer.party
      )} has no default account (Party.defaultAccount), which the invoice posts to; set it first`
    );
  }
  const taxChosen = await chooseLineTaxes(invoice, input.lineTaxes ?? [], {
    microDeductsVat: input.microDeductsVat,
    ...(input.transferType === 'Shipment'
      ? { shipmentDate: toCalendarDate(transfer.date as Date | string) ?? '' }
      : {}),
  });
  // After the taxes: an 8 % Pacioli chose takes its delivery day too.
  await stateDeliveredOn(invoice, input.deliveredOn);
  await invoice.sync();
  return {
    taxChosen: withRows(taxChosen, invoice),
    schemaName:
      input.transferType === 'Shipment'
        ? ModelNameEnum.SalesInvoice
        : ModelNameEnum.PurchaseInvoice,
    name: invoice.name!,
    date,
    lines: lineSummary(invoice).map(({ item, quantity }) => ({
      item,
      quantity,
    })),
  };
}
