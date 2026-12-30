/**
 * Pacioli (#47, plan items 3 and 6): documents made from an order, and an
 * order made from a quote. Each drafts only; posting is the made document's
 * own approval, as for #19.
 *
 * What is left on a line counts drafts already made from it, so drafting
 * twice can't promise the same quantity twice; at posting (orderChecks.ts)
 * only posted documents and the batch count.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import { companyTodaySync } from 'models/companyTimeZone';
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import {
  chooseLineTaxes,
  ChooseOptions,
  ChosenTax,
  withRows,
} from 'models/baseModels/Tax/counterpartTax';
import type { InvoiceLineAsks } from 'models/baseModels/Tax/lineTaxes';
import { saleLineDay, stateDeliveredOn } from 'models/regionalModels/vn/vatCut';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { parseCalendarDate } from 'utils/dates';
import { addCalendarDays } from '../Invoice/dueDate';
import type { SalesQuote } from '../SalesQuote/SalesQuote';
import type { Order } from './Order';
import type { OrderItem } from './OrderItem';
import { closedLine, mostOnClosed, offeredOnClosed } from './closedBilling';
import { OrderLineProgress, orderProgress } from './orderProgress';
import type { OrderRef } from './orderActions';

export class OrderError extends ValidationError {
  code: string;
  /** The tools' field for the rate the words ask for (issue 276). */
  rateField?: string;
  constructor(code: string, message: string, rateField?: string) {
    super(message);
    this.name = 'OrderError';
    this.code = code;
    this.rateField = rateField;
  }
}

export type DraftedFromOrder = {
  schemaName: string;
  name: string;
  order: string;
  lines: { orderItem: string; item: string; quantity: number }[];
};

type LineAsk = { orderItem: string; quantity: number };

/**
 * #61 (core-dev-2): the day's rate for a document made from a foreign-
 * currency order (an order whose currency isn't the company's). It is the
 * caller's, required, and never the order's own rate (which is for
 * information only, as the #47 plan says). A rate on a company-currency
 * order is refused, so it can't be given by mistake.
 */
function dayRate(
  fyo: Fyo,
  order: Order,
  rate: number | undefined,
  what: string
) {
  const company = fyo.singles.SystemSettings?.currency as string | undefined;
  const foreign = !!order.currency && !!company && order.currency !== company;
  const given = rate === undefined || rate === null ? undefined : Number(rate);
  if (!foreign) {
    if (given !== undefined && given !== 1) {
      throw new OrderError(
        'VALIDATION_ERROR',
        `${order.name!} is in the company's currency (${String(
          company
        )}): its ${what} takes no exchange rate`
      );
    }
    return undefined;
  }
  if (given === undefined || !(given > 0) || !Number.isFinite(given)) {
    throw new OrderError(
      'EXCHANGE_RATE_REQUIRED',
      `${order.name!} is in ${String(
        order.currency
      )}: give the day's rate for its ${what} (exchangeRate, ${String(
        order.currency
      )} to ${String(company)}); the order's own rate is for information only`
    );
  }
  return given;
}

/** A confirmed order; for an invoice (`closedToo`) also a closed one. */
async function confirmedOrder(fyo: Fyo, ref: OrderRef, closedToo = false) {
  if (!(await fyo.db.exists(ref.schemaName, ref.name))) {
    throw new OrderError(
      'NOT_FOUND',
      `${ref.schemaName} ${ref.name} does not exist`
    );
  }
  const order = (await fyo.doc.getDoc(ref.schemaName, ref.name, {
    skipDocumentCache: true,
  })) as Order;
  if (
    order.status !== 'confirmed' &&
    !(closedToo && order.status === 'closed')
  ) {
    throw new OrderError(
      'ORDER_NOT_OPEN',
      `${ref.name} is ${
        order.status ?? 'draft'
      }; documents are made only from a confirmed order`
    );
  }
  return order;
}

/**
 * The quantities to make, per order line: the asked ones (each within what
 * is left), or everything left.
 */
function pick(
  order: Order,
  progress: OrderLineProgress[],
  side: 'delivery' | 'billing',
  asked?: LineAsk[]
) {
  const closed = side === 'billing' && order.status === 'closed';
  const left = (p: OrderLineProgress) =>
    side === 'delivery'
      ? p.ordered - p.delivered - p.deliveryDrafts
      : closed
      ? offeredOnClosed(p)
      : p.ordered - p.billed - p.billingDrafts;
  /** What may be asked for by name. */
  const most = (p: OrderLineProgress) =>
    closed ? mostOnClosed(p) - p.billingDrafts : left(p);
  const byLine = new Map(progress.map((p) => [p.orderItem, p]));
  const verb = side === 'delivery' ? 'delivered' : 'billed';
  // Lead r39: a line with no delivery side (a service) is never shipped.
  const shippable = (p: OrderLineProgress) =>
    side !== 'delivery' || p.deliveryTracked;
  if (side === 'delivery' && !progress.some(shippable)) {
    throw new OrderError(
      'NOTHING_TO_DELIVER',
      `${order.name!} has no stock-tracked line: its lines are services, which are billed but not delivered`
    );
  }
  if (!asked) {
    const all = progress
      .filter((p) => shippable(p) && left(p) > 1e-9)
      .map((p) => ({ orderItem: p.orderItem, quantity: left(p) }));
    if (!all.length && closed) {
      const services = progress.filter((p) => !p.deliveryTracked);
      throw new OrderError(
        'NOTHING_LEFT',
        `${order.name!} is closed, and nothing that was delivered on it is left to invoice: it is invoiced, went back or is in a draft already${
          services.length
            ? `. Pacioli can't see whether ${services
                .map((p) => p.item)
                .join(', ')} was done: make an invoice of its own for that`
            : ''
        }`
      );
    }
    if (!all.length) {
      throw new OrderError(
        'NOTHING_LEFT',
        `${order.name!}: every line is ${verb} or in a draft already`
      );
    }
    return all;
  }
  for (const a of asked) {
    const p = byLine.get(a.orderItem);
    if (!p) {
      throw new OrderError(
        'NOT_THIS_ORDER',
        `${a.orderItem} is not a line of ${order.name!}`
      );
    }
    if (!shippable(p)) {
      throw new OrderError(
        'NOT_DELIVERED',
        `${order.name!} line ${a.orderItem} (${
          p.item
        }) is a service: it is billed, not delivered`
      );
    }
    if (!(a.quantity > 0)) {
      throw new OrderError(
        'VALIDATION_ERROR',
        `${a.orderItem}: the quantity must be above zero`
      );
    }
    if (closed && !p.deliveryTracked) {
      throw new OrderError(
        'ORDER_NOT_OPEN',
        `${order.name!} is closed, and Pacioli can't see whether ${
          p.item
        } was done: make an invoice of its own for it, not from the order`
      );
    }
    if (closed && a.quantity > most(p) + 1e-9) {
      const { delivered, invoiced } = closedLine(p);
      throw new OrderError(
        'OVER_ORDER',
        `${order.name!} is closed, so only what was delivered can be invoiced from it: line ${
          a.orderItem
        } (${p.item}) has ${delivered} delivered, ${invoiced} invoiced, ${
          p.billingDrafts
        } in drafts; ${a.quantity} asked, ${Math.max(0, most(p))} left`
      );
    }
    if (!closed && a.quantity > left(p) + 1e-9) {
      const drafts = side === 'delivery' ? p.deliveryDrafts : p.billingDrafts;
      const done = side === 'delivery' ? p.delivered : p.billed;
      throw new OrderError(
        'OVER_ORDER',
        `${order.name!} line ${a.orderItem} (${p.item}): ordered ${
          p.ordered
        }, ${verb} ${done}, in drafts ${drafts}; ${
          a.quantity
        } asked, ${Math.max(0, left(p))} left`
      );
    }
  }
  return asked;
}

/**
 * verifier-2 r50 note 1 (lead r32 item 2): a made line keeps the unit the
 * order line was entered in (2 Thùng, not 24 Unit), with the quantity in
 * that unit; the stock-unit quantity is the same. When what is left isn't a
 * whole number of that unit (5 of a box of 12), the stock unit is used.
 */
function asOrdered(line: OrderItem, quantity: number) {
  const factor = Number(line.unitConversionFactor ?? 1) || 1;
  const inUnit = quantity / factor;
  if (
    !line.transferUnit ||
    line.transferUnit === line.unit ||
    Math.abs(inUnit - Math.round(inUnit)) > 1e-9
  ) {
    // Issue 190: said outright, as an invoice line left without it keeps the
    // schema's "Unit", and its approval shows that instead of Kg.
    return {
      ...(line.unit
        ? {
            transferUnit: line.unit,
            transferQuantity: quantity,
            unitConversionFactor: 1,
          }
        : {}),
      quantity,
    };
  }
  return {
    transferUnit: line.transferUnit,
    transferQuantity: Math.round(inUnit),
    unitConversionFactor: factor,
    quantity,
  };
}

function lineOf(order: Order, orderItem: string) {
  return order.items!.find((l) => l.name === orderItem)!;
}

/** Drafts a sales or purchase invoice for an order (what is left, or `lines`). */
export async function draftInvoiceFromOrder(
  fyo: Fyo,
  input: OrderRef & {
    date?: string;
    lines?: LineAsk[];
    exchangeRate?: number;
  } & InvoiceLineAsks &
    Pick<ChooseOptions, 'microDeductsVat'>
): Promise<DraftedFromOrder & { taxChosen: ChosenTax[] }> {
  const order = await confirmedOrder(fyo, input, true);
  // verifier-2 r67: the invoice takes its party's currency (Invoice's
  // formula); an order whose currency isn't its party's would make an
  // invoice in another currency than its rates (the rate dropped, or a
  // foreign invoice at 1). Refused first, naming both.
  const company = fyo.singles.SystemSettings?.currency as string | undefined;
  const orderCurrency = order.currency || company;
  const partyCurrency =
    ((await fyo.getValue('Party', order.party!, 'currency')) as
      | string
      | undefined) || company;
  if (orderCurrency !== partyCurrency) {
    throw new OrderError(
      'CURRENCY_MISMATCH',
      `${order.name!} is in ${String(
        orderCurrency
      )}, and ${order.party!} is invoiced in ${String(
        partyCurrency
      )}: its invoice would be in ${String(
        partyCurrency
      )} at the order's ${String(
        orderCurrency
      )} rates. Nothing was drafted; amend the order, or invoice it by hand.`
    );
  }
  const exchangeRate = dayRate(fyo, order, input.exchangeRate, 'invoice');
  const picked = pick(
    order,
    await orderProgress(fyo, order),
    'billing',
    input.lines
  );
  const date = input.date ?? companyTodaySync(fyo);
  const invoice = fyo.doc.getNewDoc(order.invoiceSchemaName, {
    party: order.party,
    date: parseCalendarDate(date),
    order: order.name,
    ...(order.terms ? { terms: order.terms } : {}),
    ...(exchangeRate ? { exchangeRate } : {}),
  }) as Invoice;
  for (const p of picked) {
    const line = lineOf(order, p.orderItem);
    await invoice.append('items', {
      item: line.item,
      ...asOrdered(line, p.quantity),
      rate: line.rate,
      tax: line.tax ?? null,
      description: line.description ?? null,
      orderItem: line.name,
      // #42 P2: the order line's cost centre and project, when set.
      ...(line.costCenter ? { costCenter: line.costCenter } : {}),
      ...(line.project ? { project: line.project } : {}),
    });
  }
  // A date or item change re-prices invoice lines from the item master
  // (upstream's rate formula): keep the order's rates and taxes.
  for (const [i, row] of (invoice.items ?? []).entries()) {
    const line = lineOf(order, picked[i].orderItem);
    await row.set('rate', line.rate as Money);
    await row.set('tax', line.tax ?? null);
  }
  const { lineTaxes = [], deliveredOn, microDeductsVat } = input;
  if (lineTaxes.length)
    await input.checkLines?.(
      (invoice.items ?? []).map((r) => String(r.item ?? '')),
      (i) => saleLineDay(invoice, invoice.items![i], deliveredOn)
    );
  // Issue 261: the order's taxes, by the same rule as the invoice drafted
  // from its receipt or shipment, so both routes give the same.
  const taxChosen = await chooseLineTaxes(invoice, lineTaxes, {
    fromOrder: true,
    deliveredOn,
    microDeductsVat,
  });
  await stateDeliveredOn(invoice, deliveredOn);
  if (order.paymentTermDays) {
    await invoice.set('dueDate', addCalendarDays(date, order.paymentTermDays));
  }
  if (!invoice.account) {
    throw new OrderError(
      'VALIDATION_ERROR',
      `${order.party!} has no default account (Party.defaultAccount), which the invoice posts to; set it first`
    );
  }
  await invoice.sync();
  return {
    ...made(invoice, order),
    taxChosen: withRows(taxChosen, invoice),
  };
}

/** Drafts a Shipment or PurchaseReceipt for an order (what is left, or `lines`). */
export async function draftStockTransferFromOrder(
  fyo: Fyo,
  input: OrderRef & {
    date?: string;
    location?: string;
    lines?: LineAsk[];
    exchangeRate?: number;
  }
): Promise<DraftedFromOrder> {
  const order = await confirmedOrder(fyo, input);
  const exchangeRate = dayRate(
    fyo,
    order,
    input.exchangeRate,
    order.transferSchemaName === ModelNameEnum.Shipment ? 'shipment' : 'receipt'
  );
  const picked = pick(
    order,
    await orderProgress(fyo, order),
    'delivery',
    input.lines
  );
  const location =
    input.location ?? fyo.singles.InventorySettings?.defaultLocation;
  if (!location) {
    throw new OrderError(
      'LOCATION_REQUIRED',
      'a location is required (no default location in Inventory Settings)'
    );
  }
  const date = input.date ?? companyTodaySync(fyo);
  const transfer = fyo.doc.getNewDoc(order.transferSchemaName, {
    party: order.party,
    date: parseCalendarDate(date),
    order: order.name,
  }) as StockTransfer;
  // A stock document is in the company's currency: a foreign order's
  // rates at the day's rate (#61), never the order's own.
  const rateOf = (rate: Money) =>
    exchangeRate ? inBooks(rate, exchangeRate) : rate;
  for (const p of picked) {
    const line = lineOf(order, p.orderItem);
    await transfer.append('items', {
      item: line.item,
      ...asOrdered(line, p.quantity),
      location,
      rate: rateOf(line.rate ?? fyo.pesa(0)),
      description: line.description ?? null,
      orderItem: line.name,
      // #42 P2: the order line's cost centre and project, when set.
      ...(line.costCenter ? { costCenter: line.costCenter } : {}),
      ...(line.project ? { project: line.project } : {}),
    });
  }
  await transfer.sync();
  return made(transfer, order);
}

/** Drafts a sales order from a quote's lines and rates (plan item 6). */
export async function convertQuoteToOrder(
  fyo: Fyo,
  input: { quote: string; date?: string }
): Promise<{ schemaName: string; name: string; quote: string }> {
  if (!(await fyo.db.exists(ModelNameEnum.SalesQuote, input.quote))) {
    throw new OrderError(
      'NOT_FOUND',
      `SalesQuote ${input.quote} does not exist`
    );
  }
  const quote = (await fyo.doc.getDoc(ModelNameEnum.SalesQuote, input.quote, {
    skipDocumentCache: true,
  })) as SalesQuote;
  if (quote.cancelled) {
    throw new OrderError('VALIDATION_ERROR', `${input.quote} is cancelled`);
  }
  const order = fyo.doc.getNewDoc(ModelNameEnum.SalesOrder, {
    party: quote.party,
    date: parseCalendarDate(input.date ?? companyTodaySync(fyo)),
    quote: quote.name,
    ...(quote.terms ? { terms: String(quote.terms) } : {}),
  }) as Order;
  for (const row of quote.items ?? []) {
    if (!row.item || !row.quantity) {
      continue;
    }
    await order.append('items', {
      item: row.item,
      transferQuantity: row.quantity,
      rate: row.rate,
      tax: row.tax ?? null,
      description: row.description ?? null,
      // #42 (lead core-task r70 §2g): a quote line's cost centre and
      // project, as SalesQuote.getInvoice keeps them.
      costCenter: row.costCenter ?? null,
      project: row.project ?? null,
    });
  }
  if (!order.items?.length) {
    throw new OrderError('VALIDATION_ERROR', `${input.quote} has no lines`);
  }
  await order.sync();
  return {
    schemaName: ModelNameEnum.SalesOrder,
    name: order.name!,
    quote: quote.name!,
  };
}

function made(doc: Invoice | StockTransfer, order: Order): DraftedFromOrder {
  return {
    schemaName: doc.schemaName,
    name: doc.name!,
    order: order.name!,
    lines: (
      (doc.items ?? []) as {
        orderItem?: string;
        item?: string;
        quantity?: number;
      }[]
    ).map((r) => ({
      orderItem: r.orderItem ?? '',
      item: r.item ?? '',
      quantity: Number(r.quantity ?? 0),
    })),
  };
}
