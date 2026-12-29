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
 *   Refused when an invoice made from it exists (draft or posted), but for
 *   a receipt's units that a posted debit note took off: the supplier bills
 *   those again (issue 343, billedAgain.ts). Issue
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
import type { Money } from 'pesa';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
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
import {
  anotherBillProblemOf,
  billableAgain,
  draftNotesOf,
} from './billedAgain';
import type { BillableAgain } from './billedAgain';
import { priceInCurrency } from './priceInCurrency';
import { goodsBackOf, goodsKey, isUntold, q, sourceLines } from './goodsBack';
import type { GoodsBack } from './goodsBack';
import { isAtPrice } from './lineUnits';
import type { StockTransfer } from './StockTransfer';
import { uninvoicedOf } from './uninvoiced';
import type { Uninvoiced } from './uninvoiced';
import { decimalsOf } from './valuation';

export class StockLinkError extends ValidationError {
  code: string;
  /** Issue 364: what the refusal is about, for the one who asked. */
  details?: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'StockLinkError';
    this.code = code;
    this.details = details;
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

/** The party's currency, if it isn't the company's: only at a rate given. */
async function foreignCurrencyOf(
  fyo: Fyo,
  transfer: StockTransfer,
  exchangeRate: number | undefined
): Promise<string | null> {
  const company = fyo.singles.SystemSettings?.currency as string;
  const own = await fyo.getValue(
    ModelNameEnum.Party,
    transfer.party as string,
    'currency'
  );
  const currency = (own as string | null) || company;
  const field = { field: 'exchangeRate' };
  if (currency === company) {
    if (exchangeRate === undefined || exchangeRate === 1) return null;
    throw new StockLinkError(
      'RATE_NOT_TAKEN',
      `${String(
        transfer.party
      )} is in ${company}, the company currency; an invoice in it takes no exchange rate`,
      field
    );
  }
  if (!(Number(exchangeRate) > 0))
    throw new StockLinkError(
      'EXCHANGE_RATE_REQUIRED',
      `${String(
        transfer.party
      )} is in ${currency}, so the invoice is too, and the prices of ${String(
        transfer.name
      )} are in ${company}: give the invoice's exchangeRate, the ${company} amount of one ${currency} (Pacioli never picks a rate)`,
      field
    );
  return currency;
}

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

interface InvoiceRow {
  name: string;
  submitted?: unknown;
  returnAgainst?: string | null;
}

/** Issue 364: goods of a receipt or shipment that went back. */
export interface ReturnedGoods {
  item: string;
  batch: string | null;
  /** On posted returns, in the stock unit. */
  quantity: number;
  /** On returns that are drafts still. */
  onDrafts: number;
  returns: { name: string; date: string; posted: boolean }[];
  /**
   * The first bill is without them; false when at which of the prices they
   * went back can't be told: then its quantities are to be corrected.
   */
  leftOut: boolean;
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
    /** For a party in another currency, and then required: nobody else has it. */
    exchangeRate?: number;
    /** The Human said that the customer still pays for a very small rest. */
    isRestDue?: boolean;
  } & Pick<InvoiceLineAsks, 'lineTaxes' | 'deliveredOn'>
): Promise<
  DraftedLink & {
    taxChosen: ChosenTax[];
    notBilled?: string[];
    returned?: ReturnedGoods[];
    /** Credit notes taken to be for goods that came back: to be confirmed. */
    counted?: string[];
  }
> {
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
    fields: ['name', 'submitted', 'returnAgainst'],
    filters: { backReference: input.transfer, cancelled: false },
  })) as unknown as InvoiceRow[];
  const again = await againOf(fyo, input.transfer, invoiceType, existing, {
    date: toCalendarDate(transfer.date as Date | string) ?? '',
    order: transfer.order,
    isRestDue: input.isRestDue,
  });
  const counted = again && 'counted' in again ? again.counted : [];
  if (again && input.transferType === 'Shipment' && !input.date)
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `Some of ${input.transfer} is invoiced already. Give the date of the invoice for the rest: without it, it would have the shipment's`,
      { field: 'date' }
    );
  const currency = await foreignCurrencyOf(fyo, transfer, input.exchangeRate);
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
  // The goods are in the company's currency, and the party's is another: the
  // schema's default rate of 1 would make its đồng dollars.
  if (currency) await invoice.set('exchangeRate', input.exchangeRate);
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
  if (again) {
    again.refused.push(...(await onlyAgain(invoice, again, input.transfer)));
    if (!(invoice.items ?? []).some((r) => r.quantity))
      throw again.refuse(again.refused.join('. '));
  }
  // After it, as that goes by the receipt's prices.
  if (currency)
    for (const [i, row] of (invoice.items ?? []).entries())
      if (sourceRows[i]?.rate)
        await row.set(
          'rate',
          await priceInCurrency(
            fyo,
            sourceRows[i],
            currency,
            input.exchangeRate!
          )
        );
  const now = await goodsBackOf(fyo, input.transferType, {
    name: input.transfer,
    date: toCalendarDate(transfer.date as Date | string) ?? '',
    order: transfer.order,
  });
  const returned = returnedOf(fyo, now);
  const isFewer = !again && returned.some((r) => r.leftOut);
  if (isFewer) await onlyKept(invoice, transfer, returned);
  if (!invoice.account) {
    throw new StockLinkError(
      'VALIDATION_ERROR',
      `${String(
        transfer.party
      )} has no default account (Party.defaultAccount), which the invoice posts to; set it first`
    );
  }
  let taxChosen = await chooseLineTaxes(invoice, input.lineTaxes ?? [], {
    microDeductsVat: input.microDeductsVat,
    ...(input.transferType === 'Shipment'
      ? { shipmentDate: toCalendarDate(transfer.date as Date | string) ?? '' }
      : {}),
  });
  if (isFewer) {
    taxChosen = await withoutEmpty(invoice, taxChosen);
    await invoice.runFormulas();
  }
  // After the taxes, which are stated by the receipt's lines.
  if (again) {
    taxChosen = await withoutEmpty(invoice, taxChosen);
    // The amounts are still those of all the receipt's units (issue 348).
    await invoice.runFormulas();
    // Issue 346: whose units a further bill is for has to be known.
    for (;;) {
      const problem = await anotherBillProblemOf(fyo, invoice);
      if (!problem) break;
      const why = problem.why.replace(/^it can't post: /, '');
      const isIts = (l: InvoiceItem) =>
        `${String(l.item)}\u0000${l.batch || ''}` === problem.key;
      const its = (invoice.items ?? []).filter(isIts);
      // Issue 355: goods at several prices don't keep the others off the bill.
      const isAlone = its.length === invoice.items?.length;
      if (!again.at.has(problem.key) || !its.length || isAlone)
        throw again.refuse(why);
      for (const row of its) await row.set('quantity', 0);
      again.refused.push(why);
      taxChosen = await withoutEmpty(invoice, taxChosen);
      await invoice.runFormulas();
    }
  }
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
    ...(again?.refused.length ? { notBilled: again.refused } : {}),
    ...(counted.length ? { counted } : {}),
    ...(returned.length ? { returned } : {}),
  };
}

/**
 * Issues 343, 346: null when no invoice was made from the transfer yet; what a new
 * bill of a receipt can be for when one was; else refuses.
 */
async function againOf(
  fyo: Fyo,
  transfer: string,
  invoiceType: string,
  existing: InvoiceRow[],
  shipment: { date: string; order?: string; isRestDue?: boolean }
) {
  const bills = existing.filter((e) => !e.returnAgainst);
  if (!bills.length) return null;
  const already = `${transfer} is invoiced already by ${bills
    .map((e) => `${e.name}${e.submitted ? '' : ' (draft)'}`)
    .join(', ')}`;
  const refuse = (why?: string) =>
    new StockLinkError('ALREADY_LINKED', why ? `${already}. ${why}` : already);
  if (bills.some((e) => !e.submitted)) throw refuse();
  if (invoiceType !== ModelNameEnum.PurchaseInvoice)
    return {
      ...(await restOf(fyo, { name: transfer, ...shipment }, refuse)),
      refuse,
    };
  const drafts = await draftNotesOf(
    fyo,
    bills.map((b) => b.name)
  );
  const can = await billableAgain(fyo, transfer);
  const draft = `Post or discard the draft debit note ${drafts.join(
    ', '
  )} first: it changes what a new bill can be for`;
  if (!can.units.size || drafts.length)
    throw refuse(
      [
        ...(can.units.size ? [] : can.refused),
        ...(drafts.length ? [draft] : []),
      ].join('. ')
    );
  return { ...can, refuse };
}

/** What a further invoice of a shipment can be for; refuses when nothing. */
async function restOf(
  fyo: Fyo,
  head: { name: string; date: string; order?: string; isRestDue?: boolean },
  refuse: (why?: string) => StockLinkError
): Promise<BillableAgain & { counted: string[] }> {
  const { goods, now } = await uninvoicedOf(fyo, head);
  const drafts = [
    ...now.returns.filter((r) => !r.isPosted).map((r) => r.name),
    ...(await draftCreditNotesOf(
      fyo,
      now.bills.map((b) => b.name)
    )),
  ];
  if (drafts.length)
    throw refuse(
      `Post or discard ${drafts.join(
        ', '
      )} first: it changes what is left to invoice`
    );
  const out = {
    units: new Map() as BillableAgain['units'],
    at: new Map() as BillableAgain['at'],
    refused: [] as string[],
    counted: [] as string[],
  };
  const said: string[] = [];
  for (const x of goods) {
    const key = goodsKey(x);
    const count = `${x.item}: ${x.invoiced} of ${x.shipped} are invoiced${
      x.back ? `, ${x.back} came back` : ''
    }`;
    const stayed = q(x.credited - x.creditedBack);
    if (!x.left)
      said.push(
        stayed > 0
          ? `${count}. A credit note took ${stayed} off, and those goods didn't come back. Ask the Human: did the credit note only lower the price? Then there is nothing to invoice. Was the invoice wrong, and is the sale to be invoiced again? Then make an invoice of its own, not from the shipment`
          : `${count}, nothing is left`
      );
    else if (x.isSmall && !head.isRestDue)
      out.refused.push(
        `${count}; ${x.left} are left, at ${fyo.format(
          fyo.pesa(x.prices[0]),
          'Currency'
        )} each. That is less than 1% and usually only rounding. Ask the Human whether the customer still has to pay for them; if so, call again with restIsDue`
      );
    else if (x.prices.length > 1 && !x.at)
      out.refused.push(
        `${count}; ${x.left} are left. They are on ${head.name} at ${x.prices
          .map((p) => fyo.format(fyo.pesa(p), 'Currency'))
          .join(
            ' and '
          )}, and the books don't say at which of these prices the rest is. Ask the Human, and make an invoice of its own for them, not from the shipment`
      );
    else {
      out.units.set(key, x.left);
      if (x.at) out.at.set(key, x.at);
      if (x.assumedBack) out.counted.push(countedOf(now, x));
    }
  }
  if (!out.units.size) throw refuse([...out.refused, ...said].join('. '));
  return out;
}

/** The credit notes and returns that only their count brings together. */
function countedOf(now: GoodsBack, x: Uninvoiced): string {
  const key = goodsKey(x);
  const linked = new Set(now.returns.map((r) => r.note));
  const notes = [...now.noteLines]
    .filter(
      ([n, its]) => !linked.has(n) && its.some((l) => goodsKey(l) === key)
    )
    .map(([n]) => n);
  const returns = now.returns.filter(
    (r) => r.isPosted && !r.note && r.lines.some((l) => goodsKey(l) === key)
  );
  const back = returns.map((r) => r.name).join(', ');
  const goods = x.batch ? `${x.item} (${x.batch})` : x.item;
  const less = Math.max(0, q(x.left - x.assumedBack));
  const onlyPrice = less
    ? `only ${less} are left to invoice: lower the quantity on the draft (update_draft_invoice)`
    : 'nothing is left to invoice: discard_draft';
  return `${goods}: credit note ${notes.join(', ')} is counted as for the ${
    x.assumedBack
  } that came back on ${back}. So ${
    x.left
  } are on this draft. Ask the Human before request_approval: was that credit note for the goods that came back? If it only lowered the price of goods that the customer kept, ${onlyPrice}`;
}

async function draftCreditNotesOf(fyo: Fyo, invoices: string[]) {
  if (!invoices.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: {
      returnAgainst: ['in', invoices],
      submitted: false,
      cancelled: false,
    },
  })) as { name: string }[];
  return rows.map((r) => r.name);
}

/** What went back of a transfer's goods, by item and batch. */
export function returnedOf(fyo: Fyo, now: GoodsBack): ReturnedGoods[] {
  return [...now.goods].flatMap(([key, g]) => {
    const its = now.returns.filter((r) =>
      r.lines.some((l) => goodsKey(l) === key)
    );
    if (!its.length) return [];
    return [
      {
        item: g.item,
        batch: g.batch || null,
        quantity: g.back,
        onDrafts: g.backDrafts,
        returns: its
          .map((r) => ({ name: r.name, date: r.date, posted: r.isPosted }))
          .sort((a, b) => (a.date + a.name < b.date + b.name ? -1 : 1)),
        leftOut: g.back > 0 && !isUntold(fyo, now, key),
      },
    ];
  });
}

/** Issue 364: the first bill's lines, each for the units that were kept. */
async function onlyKept(
  invoice: Invoice,
  transfer: StockTransfer,
  returned: ReturnedGoods[]
) {
  const isOut = new Set(
    returned.filter((r) => r.leftOut).map((r) => goodsKey(r))
  );
  const [source] = await sourceLines(
    invoice.fyo,
    transfer.schemaName,
    [{ name: transfer.name!, date: '', created: '', order: '' }],
    { isByPrice: true, isPosted: true }
  );
  const kept = new Map(source.lines.map((l) => [l.row, l.left]));
  // By position: `StockTransfer.getInvoice` skips the same rows, those without
  // an item or a quantity, and makes one line of each other, in this order.
  const rows = (transfer.items ?? []).filter((r) => r.item && r.quantity);
  for (const [i, row] of (invoice.items ?? []).entries()) {
    const left = kept.get(rows[i]?.name ?? '');
    if (left === undefined || !isOut.has(goodsKey(row))) continue;
    if (q(left - Number(row.quantity ?? 0)) === 0) continue;
    const { rate } = row;
    row.quantity = left;
    row.transferQuantity = left;
    if (rate) await row.set('rate', rate);
  }
  if ((invoice.items ?? []).some((r) => r.quantity)) return;
  const names = [
    ...new Set(
      returned.flatMap((r) =>
        r.returns.filter((x) => x.posted).map((x) => x.name)
      )
    ),
  ];
  throw new StockLinkError(
    'NOTHING_TO_INVOICE',
    `everything on ${transfer.name!} went back (${names.join(
      ', '
    )}), so there is nothing to invoice`
  );
}

/**
 * The invoice's lines, at most the units given for each item and batch. Gives
 * the units that are open and on none of the lines (issue 437), in words.
 */
async function onlyAgain(
  invoice: Invoice,
  can: Pick<BillableAgain, 'units' | 'at'>,
  receipt: string
): Promise<string[]> {
  const { fyo } = invoice;
  const least = 10 ** -decimalsOf(fyo);
  const left = new Map(can.units);
  // Issue 355: goods that the receipt has at several prices, each at its own.
  const at = new Map(
    [...can.at].map(([key, its]) => [key, its.map((x) => ({ ...x }))])
  );
  // As the receipt's own lines have them: what a person can find again.
  const entered = new Map<string, Money[]>();
  for (const row of invoice.items ?? []) {
    const key = `${String(row.item)}\u0000${row.batch || ''}`;
    const price = row.rate?.float ?? 0;
    if (row.rate) entered.set(key, [...(entered.get(key) ?? []), row.rate]);
    // The receipt's prices are a line's rounded amount for each of its units.
    const off = (x: { price: number }) => Math.abs(x.price - price);
    const its = at
      .get(key)
      ?.filter((x) => x.units > 0 && isAtPrice(x.price, price, x.told, least))
      .sort((a, b) => off(a) - off(b))[0];
    const most = at.has(key) ? its?.units ?? 0 : left.get(key) ?? 0;
    const take = Math.min(Number(row.quantity ?? 0), most);
    if (its) its.units -= take;
    left.set(key, (left.get(key) ?? 0) - take);
    if (take === Number(row.quantity ?? 0)) continue;
    const { rate } = row;
    row.quantity = take;
    row.transferQuantity = take;
    if (rate) await row.set('rate', rate);
  }
  const told = (key: string, price: number) =>
    [...(entered.get(key) ?? [])].sort(
      (a, b) => Math.abs(a.float - price) - Math.abs(b.float - price)
    )[0] ?? fyo.pesa(price);
  return [...at].flatMap(([key, its]) =>
    its
      .filter((x) => q(x.units) > 0)
      .map(
        (x) =>
          `${key.split('\u0000')[0]}: ${q(x.units)} at ${fyo.format(
            told(key, x.price),
            'Currency'
          )} on ${receipt} are still to be billed, and this draft leaves them out. If the supplier's bill has them, add them to the draft, at the price on that bill`
      )
  );
}

/** Without the lines that have nothing to bill; what was chosen, by line. */
async function withoutEmpty(
  invoice: Invoice,
  chosen: ChosenTax[]
): Promise<ChosenTax[]> {
  const was = [...(invoice.items ?? [])];
  for (let i = was.length - 1; i >= 0; i--)
    if (!was[i].quantity) await invoice.remove('items', i);
  return chosen
    .filter((c) => was[c.line - 1]?.quantity)
    .map((c) => ({
      ...c,
      line: (invoice.items ?? []).indexOf(was[c.line - 1]) + 1,
    }));
}
