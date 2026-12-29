/**
 * #47 (lead r68): sales and purchase orders, the tools. The core is
 * core-dev-2's (models/baseModels/Order): an order never posts and is never
 * approved itself (lead r16 (a)); it moves through its status only by the
 * recorded actions (confirm, amend, close, cancel: AuditRecords with the
 * agent and its reason); what it makes (invoices, shipments, receipts) goes
 * through the approval like any draft, and a made document past its order
 * line is refused at the request and at posting (ORDER_QUANTITY_REFUSED,
 * in the core's words).
 *
 * - create_draft_sales_order / create_draft_purchase_order, update_draft_order:
 *   the lines are held to the invoice tools' rules for that side (party
 *   role, items, tax templates, units; a rate on every line; a party in
 *   another currency gives exchangeRate, as an invoice does).
 * - confirm_order, amend_order, close_order, cancel_order: the core's
 *   actions, with the agent and its reason.
 * - get_order (progress per line, net of returns), list_orders (open, to
 *   deliver, to bill).
 * - draft_invoice_from_order, draft_shipment_from_order /
 *   draft_receipt_from_order, convert_quote_to_order: the core's
 *   orderDocuments functions; what is left by default, or a quantity per
 *   order line. #61: from a foreign-currency order they take exchangeRate,
 *   the day's rate, which the core requires and checks (its refusals on
 *   exchangeRate, or on order for CURRENCY_MISMATCH).
 * - #53 (lead r109): a purchase order above the sign-off threshold (the
 *   approver's setting) is confirmed only with a Human's `confirm` approval
 *   (request_approval { schemaName: "PurchaseOrder", action: "confirm" });
 *   confirm_order uses it (its key recorded) and names it. get_order and
 *   list_orders give `signOff`; update_draft_order lists the confirm
 *   approvals its change made stale (approvalsInvalidated); amend_order's
 *   AMEND_NEEDS_SIGNOFF is BUSINESS_RULE_VIOLATION in the core's words.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { ChosenTax } from 'models/baseModels/Tax/counterpartTax';
import type { StatedLineTax } from 'models/baseModels/Tax/lineTaxes';
import { TaxSideError } from 'models/baseModels/Tax/wrongSide';
import { withDbTransaction } from 'models/dbTransaction';
import type { Order } from 'models/baseModels/Order/Order';
import {
  amendOrder,
  cancelOrder,
  closeOrder,
  confirmOrder,
  OrderRef,
} from 'models/baseModels/Order/orderActions';
import {
  convertQuoteToOrder,
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
  OrderError,
} from 'models/baseModels/Order/orderDocuments';
import {
  OrderLineProgress,
  orderProgress,
} from 'models/baseModels/Order/orderProgress';
import {
  confirmApprovalOf,
  signOffRequirement,
} from 'models/baseModels/Order/orderSignoff';
import { zeroLinesOf } from 'models/baseModels/Order/orderZeroLines';
import { PostingRefusedError, ruleAsksSignOff } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import {
  approvalContent,
  contentMatches,
  describeApproval,
  getApproval,
  listApprovalRecords,
  projectForPosting,
} from '../approvals';
import {
  AgentToolError,
  fieldError,
  toAgentToolError,
  validationError,
} from '../errors';
import { assertNotDeclaredStated, vatNotDeclaredField } from '../fuelVat';
import { lastRefusalOf } from '../postingGate';
import { PURCHASE_INVOICE, SALES_INVOICE, loadDoc, loadRaw } from '../helpers';
import { outflowWarnings } from '../outflowsPostable';
import { isStockSchema } from './stock';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { readTaxRows } from '../taxRowRates';
import { checkLinesOf, lineTaxesSpec, viaLineTaxes } from '../lineTaxes';
import { microGroupOnDeducts } from '../micro';
import { chosenIn, withNotes } from '../taxChosen';
import { InferShape, s, writeFields } from '../spec';
import {
  assertSaleInCut,
  deliveredOnInput,
  deliveredOnIssues,
  deliveredOnSaid,
  vatCutField,
} from '../vatCut';
import { contractorVatField } from '../contractorVatNote';
import { vatCutOffer } from '../vatCutOffer';
import { deliveredNotInvoiced } from '../closedOrder';
import { creditedField } from '../creditedBeforeSent';
import { goodsBackField } from '../goodsBackNote';
import { alsoInvoiced } from '../looseInvoices';
import { dayOf } from '../salesAcrossPeriods';
import type { Row } from '../salesAcrossPeriods';
import { orderVatField } from '../orderVatNote';
import { vatInCostField } from '../vatInCost';
import type { OverruledView } from '../viewTypes';
import { vatOnDirectSaleField } from '../vatOnDirectSale';
import { matchesSearch, searchWords } from '../textSearch';
import { ReadTool, ToolContext, WriteTool } from '../types';
import { InvoiceContent, lineSpec, validateContent } from './invoices';
import {
  assertStoredLinesUnique,
  checkRowDimensions,
  setLineDimensions,
} from '../lineDimensions';
import {
  documentRate,
  dongOnForeignBooks,
  RatesGiven,
  vndRateInput,
  vndRateView,
} from '../vndRate';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

export const SALES_ORDER = ModelNameEnum.SalesOrder;
export const PURCHASE_ORDER = ModelNameEnum.PurchaseOrder;
type OrderSchema = ModelNameEnum.SalesOrder | ModelNameEnum.PurchaseOrder;
const ORDER_SCHEMAS = [SALES_ORDER, PURCHASE_ORDER] as const;
const INVOICE_OF: Record<OrderSchema, string> = {
  [SALES_ORDER]: SALES_INVOICE,
  [PURCHASE_ORDER]: PURCHASE_INVOICE,
};
const EPS = 1e-9;

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

/** The order named, of either side; NOT_FOUND on `field` otherwise. */
async function orderRef(
  fyo: Fyo,
  name: string,
  field: string
): Promise<OrderRef> {
  for (const schemaName of ORDER_SCHEMAS)
    if (await fyo.db.exists(schemaName, name)) return { schemaName, name };
  throw new AgentToolError('NOT_FOUND', `Order "${name}" does not exist`, {
    field,
  });
}

async function loadOrder(fyo: Fyo, ref: OrderRef): Promise<Order> {
  return (await fyo.doc.getDoc(ref.schemaName, ref.name, {
    skipDocumentCache: true,
  })) as Order;
}

/** A core order refusal as a tool error: its code kept in details.reason. */
function orderError(
  err: unknown,
  field: string,
  /**
   * #61: an exchangeRate was given for an order in the company's currency,
   * which the core refuses (VALIDATION_ERROR) before anything else it
   * checks; that refusal is on exchangeRate, not lines.
   */
  rateNotTaken = false
): AgentToolError {
  if (err instanceof OrderError) {
    const code =
      err.code === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : err.code === 'ORDER_NOT_OPEN'
        ? 'CONFLICT'
        : err.code === 'NOTHING_LEFT' ||
          err.code === 'CURRENCY_MISMATCH' ||
          // #53: the core's list of what changed and both totals, kept.
          err.code === 'AMEND_NEEDS_SIGNOFF'
        ? 'BUSINESS_RULE_VIOLATION'
        : 'VALIDATION_ERROR';
    const at =
      err.code === 'LOCATION_REQUIRED'
        ? 'location'
        : err.code === 'EXCHANGE_RATE_REQUIRED' ||
          // #53: a foreign purchase order with no rate while a sign-off
          // threshold is set.
          err.code === 'RATE_REQUIRED' ||
          (rateNotTaken && err.code === 'VALIDATION_ERROR')
        ? err.rateField ?? 'exchangeRate'
        : err.code === 'CURRENCY_MISMATCH'
        ? 'order'
        : ['NOT_THIS_ORDER', 'OVER_ORDER'].includes(err.code) ||
          err.code === 'VALIDATION_ERROR'
        ? 'lines'
        : field;
    return new AgentToolError(code, err.message, {
      field: at,
      reason: err.code,
    });
  }
  const e = toAgentToolError(err);
  // #53: the gate's refusal of a confirm (APPROVAL_REQUIRED, ...) is on the
  // tool's own input, not the posting tools' `name`.
  if (err instanceof PostingRefusedError)
    return new AgentToolError(e.code, e.message, {
      ...(e.details ?? {}),
      field,
    });
  return e.details?.field
    ? e
    : new AgentToolError(e.code, e.message, { ...(e.details ?? {}), field });
}

/**
 * #53 (lead r109): a purchase order's sign-off. `required`: whether
 * confirming it needs a Human's approval with the threshold as it is now
 * (null when it can't be told: a foreign order with no rate while a
 * threshold is set, which confirm_order refuses, RATE_REQUIRED);
 * `threshold` (null: none set, never); `companyTotal` (its total in the
 * company currency at its own rate); `approval`: for a draft, its newest
 * open confirm approval (pending or approved, with its effective status:
 * stale, lapsed...; one that still matches it first), for a confirmed
 * order the one its confirm used; null
 * if none. A sales order: null (never signed off).
 */
export async function signOffOf(fyo: Fyo, o: Order) {
  if (o.schemaName !== PURCHASE_ORDER) return null;
  let required: boolean | null = null;
  let threshold: string | null = null;
  let companyTotal: string | null = null;
  try {
    const r = await signOffRequirement(o);
    required = r.required;
    threshold = r.threshold;
    companyTotal = r.companyTotal;
  } catch (err) {
    if (!(err instanceof OrderError) || err.code !== 'RATE_REQUIRED') throw err;
    const t = (await fyo.db.getSingleValues({
      fieldname: 'purchaseOrderApprovalAbove',
      parent: ModelNameEnum.AccountingSettings,
    })) as { value?: unknown }[];
    threshold = t[0]?.value
      ? moneyToString(fyo.pesa(String(t[0].value)))
      : null;
  }
  if (threshold !== null) threshold = moneyToString(fyo.pesa(threshold));
  // Issue 359: an approval rule can ask for it below the threshold too.
  if (required === false && (await ruleAsksSignOff(o))) required = true;
  let approval: {
    id: string;
    status: string;
    overruled?: OverruledView;
  } | null = null;
  const used =
    (o.status ?? 'draft') === 'draft' ? null : await confirmApprovalOf(fyo, o);
  if (used) {
    const record = await getApproval(fyo, used);
    if (record) {
      const d = await describeApproval(fyo, record, { checkPosting: false });
      approval = { id: d.id, status: d.effectiveStatus };
    }
    return { required, threshold, companyTotal, approval };
  }
  // A draft (verifier-2 r88 note 1): the open request that still matches
  // it, newest first (the one confirm_order would use when approved); else
  // the newest open one, with why it can't be used (stale, lapsed, ...).
  const open = (
    await listApprovalRecords(fyo, {
      schemaName: PURCHASE_ORDER,
      name: o.name as string,
      action: 'confirm',
    })
  ).filter((a) => a.status === 'pending' || a.status === 'approved');
  for (const record of open) {
    const d = await describeApproval(fyo, record, { checkPosting: false });
    const seen = {
      id: d.id,
      status: d.effectiveStatus,
      // Issue 383: approved, and rejected later: it signs nothing off.
      ...(d.overruled ? { overruled: d.overruled } : {}),
    };
    approval ??= seen;
    if (d.effectiveStatus === 'approved' || d.effectiveStatus === 'pending') {
      approval = seen;
      break;
    }
  }
  return { required, threshold, companyTotal, approval };
}

const num = (v: unknown) => Number(v ?? 0) || 0;

/** The order as the tools give it. */
export async function serializeOrder(fyo: Fyo, doc: Doc) {
  const o = doc as Order;
  return {
    schemaName: o.schemaName,
    name: o.name as string,
    party: o.party as string,
    date: dateToISO(o.date),
    expectedDate: dateToISO(o.expectedDate) ?? null,
    status: o.status ?? 'draft',
    statusReason: o.statusReason ?? null,
    currency: o.currency ?? null,
    exchangeRate:
      o.exchangeRate && o.exchangeRate !== 1 ? o.exchangeRate : null,
    ...vndRateView(fyo, o.currency, o.exchangeRate),
    quote: (o.quote as string) || null,
    terms: o.terms ?? null,
    paymentTermDays: num(o.paymentTermDays) || null,
    lines: ((o.items ?? []) as Doc[]).map((l) => ({
      orderItem: l.name as string,
      item: l.item as string,
      description: (l.description as string) || null,
      quantity: num(l.quantity),
      unit: (l.unit as string) || null,
      ...(l.transferUnit && l.transferUnit !== l.unit
        ? {
            inUnit: {
              unit: l.transferUnit as string,
              quantity: num(l.transferQuantity),
              factor: num(l.unitConversionFactor),
            },
          }
        : {}),
      rate: moneyToString(l.rate),
      tax: (l.tax as string) || null,
      amount: moneyToString(l.amount),
      // #42 (lead r124, ui-dev r81): each line's cost centre and project,
      // null when unset, so a page shows the column whatever the line has.
      costCenter: (l.costCenter as string) || null,
      project: (l.project as string) || null,
    })),
    netTotal: moneyToString(o.netTotal),
    // Task pr1 (Refs #175): each rate from the lines, as an invoice's read.
    taxes: await readTaxRows(o),
    grandTotal: moneyToString(o.grandTotal),
  };
}

/**
 * Per line, what is left to deliver and to bill, and the order's state.
 * Lead r141 (verifier-2 r106 note 1): a closed or cancelled order's state
 * is its status, stock or not, so `state` alone never reads as work left;
 * the lines and toDeliver / toBill keep the detail.
 */
function progressOf(progress: OrderLineProgress[], status: string) {
  // Lead r39: a line with no delivery side (a service, deliveryTracked
  // false) reports delivered null and nothing to deliver; the order's
  // "delivered" counts only tracked lines, so a services-only order follows
  // billing alone.
  const lines = progress.map((p) => ({
    orderItem: p.orderItem,
    item: p.item,
    ordered: p.ordered,
    deliveryTracked: p.deliveryTracked,
    delivered: p.deliveryTracked ? p.delivered : null,
    deliveryReturned: p.deliveryReturned,
    deliveryDrafts: p.deliveryDrafts,
    billed: p.billed,
    billingReturned: p.billingReturned,
    billingDrafts: p.billingDrafts,
    toDeliver: p.deliveryTracked ? Math.max(0, p.ordered - p.delivered) : 0,
    toBill: Math.max(0, p.ordered - p.billed),
  }));
  const delivered = lines.every((l) => l.toDeliver < EPS);
  const billed = lines.every((l) => l.toBill < EPS);
  // #75 (lead r128, S3-5): an order with no stock-tracked line has nothing
  // to deliver. It was vacuously "delivered" from the start; its state
  // now follows billing alone.
  const deliverySide = lines.some((l) => l.deliveryTracked);
  const ended = status === 'closed' || status === 'cancelled';
  // Issue 190: a line saved at 0 left nothing to deliver or bill, so the
  // order read as completed and dropped out of the open ones. It is open
  // until it is cancelled.
  const zero = status === 'confirmed' && progress.some((p) => !(p.ordered > 0));
  return {
    lines,
    deliverySide,
    state: ended
      ? status
      : zero && delivered && billed
      ? 'open'
      : !deliverySide
      ? billed
        ? 'completed'
        : lines.some((l) => l.billed > EPS)
        ? 'partly billed'
        : 'to bill'
      : delivered && billed
      ? 'completed'
      : delivered
      ? 'delivered'
      : billed
      ? 'billed'
      : lines.some((l) => (l.delivered ?? 0) > EPS || l.billed > EPS)
      ? 'partly done'
      : 'open',
    toDeliver: !delivered,
    toBill: !billed,
  };
}

/**
 * #75 task 75 v2: an order's state alone, as get_order gives it (for the
 * quote page's list of the orders made from a quote).
 */
export async function orderStateOf(fyo: Fyo, ref: OrderRef): Promise<string> {
  const o = await loadOrder(fyo, ref);
  return progressOf(await orderProgress(fyo, o), o.status ?? 'draft').state;
}

/** The documents made from an order (invoices, transfers), any state. */
async function madeFrom(fyo: Fyo, o: Order) {
  const out: {
    schemaName: string;
    name: string;
    date: string | null;
    isReturn: boolean;
    status: string;
  }[] = [];
  for (const schemaName of [o.invoiceSchemaName, o.transferSchemaName]) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'submitted', 'cancelled', 'returnAgainst'],
      filters: { order: o.name as string },
      orderBy: 'date',
      order: 'asc',
    })) as Record<string, unknown>[];
    for (const r of rows)
      out.push({
        schemaName,
        name: r.name as string,
        date: dateToISO(r.date),
        isReturn: Boolean(r.returnAgainst),
        status: num(r.cancelled)
          ? 'cancelled'
          : num(r.submitted)
          ? 'posted'
          : 'draft',
      });
  }
  return out;
}

async function orderView(
  fyo: Fyo,
  ref: OrderRef,
  withDocs = true,
  /** The list doesn't show what still wants an invoice: not worked out. */
  withToInvoice = true
) {
  const o = await loadOrder(fyo, ref);
  // Issue 190: a draft as confirm_order and request_approval take it.
  if ((o.status ?? 'draft') === 'draft') await projectForPosting(o);
  const lines = await orderProgress(fyo, o);
  const progress = progressOf(lines, o.status ?? 'draft');
  const isOpen = ['draft', 'confirmed'].includes(String(o.status ?? 'draft'));
  return {
    ...(await serializeOrder(fyo, o)),
    // Issue 258: 8 % on an order dated after that rate ended.
    ...(withDocs && isOpen ? await vatCutOffer(o) : {}),
    signOff: await signOffOf(fyo, o),
    progress,
    // Before it is closed and after: what still wants an invoice.
    ...(withToInvoice
      ? await deliveredNotInvoiced(
          fyo,
          {
            schemaName: ref.schemaName,
            status: o.status ?? 'draft',
            party: o.party as string,
            since: dayOf(o as unknown as Row),
          },
          lines
        )
      : {}),
    zeroLines: await zeroLinesOf(fyo, o),
    ...(withDocs ? { documents: await madeFrom(fyo, o) } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* create / update a draft order                                        */
/* ------------------------------------------------------------------ */

const orderFields = (side: 'sales' | 'purchase' | 'any') => ({
  party: s.string({
    max: 200,
    description:
      side === 'sales'
        ? 'Customer name (role Customer or Both).'
        : side === 'purchase'
        ? 'Supplier name (role Supplier or Both).'
        : 'The customer (a sales order: role Customer or Both) or the supplier (a purchase order: role Supplier or Both).',
  }),
  date: s.date(
    'Order date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
  expectedDate: s.optional(
    s.date(
      side === 'sales'
        ? 'When the goods are to be delivered, YYYY-MM-DD.'
        : side === 'purchase'
        ? 'When the goods are expected, YYYY-MM-DD.'
        : 'When the goods are to be delivered (a sales order) or are expected (a purchase order), YYYY-MM-DD.'
    )
  ),
  items: s.array(lineSpec(side, true), { min: 1, max: 200 }),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for a party whose currency is not the company's, and then required, as for an invoice: the company-currency amount of one unit of the order's currency. For information on the order; each invoice made from it takes its own. For an order in VND on books kept in another currency, vndRate instead.",
    })
  ),
  ...vndRateInput('an order'),
  paymentTermDays: s.optional(
    s.int({
      min: 0,
      max: 3650,
      description:
        "#45: payment terms in days, copied to the invoices made from it (their due date: their date plus these days). 0 or omitted: the invoice's own default.",
    })
  ),
  terms: s.optional(s.string({ max: 5000 })),
});

function contentOf(input: Record<string, unknown>): InvoiceContent {
  return {
    party: input.party as string,
    date: input.date as string,
    items: input.items as InvoiceContent['items'],
    exchangeRate: input.exchangeRate as string | undefined,
    vndRate: input.vndRate as string | undefined,
  };
}

/** Lines and header on the order, held to the invoice rules of its side. */
async function applyOrder(
  fyo: Fyo,
  doc: Doc,
  schemaName: OrderSchema,
  input: Record<string, unknown>
) {
  const content = contentOf(input);
  if (doc.currency === 'VND') content.storedRate = Number(doc.exchangeRate);
  // The invoice tools' checks for that side: the party's role, the items,
  // the tax templates, the units, a rate on every line, and exchangeRate
  // for (and only for) a party in another currency.
  await validateContent(
    fyo,
    INVOICE_OF[schemaName] as typeof SALES_INVOICE,
    content,
    'party'
  );
  if (input.expectedDate && (input.expectedDate as string) < content.date)
    throw fieldError(
      'expectedDate',
      `${String(input.expectedDate)} is before the order date ${content.date}`
    );
  await doc.set('party', content.party);
  await doc.set('date', dateFromISO(content.date));
  await doc.set(
    'expectedDate',
    input.expectedDate ? dateFromISO(input.expectedDate as string) : null
  );
  const company = fyo.singles.SystemSettings?.currency as string;
  const partyCurrency =
    ((await fyo.getValue('Party', content.party, 'currency')) as string) ||
    company;
  await doc.set('currency', partyCurrency);
  await doc.set(
    'exchangeRate',
    content.exchangeRate ? Number(content.exchangeRate) : 1
  );
  await doc.set('paymentTermDays', num(input.paymentTermDays));
  await doc.set('terms', (input.terms as string) ?? '');
  for (let i = ((doc.items as Doc[]) ?? []).length - 1; i >= 0; i--)
    await doc.remove('items', i);
  for (const line of content.items) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('item', line.item);
    const conv = line.conversion;
    if (conv) {
      await row.set('transferUnit', conv.unit);
      await row.set('transferQuantity', line.quantity);
      await row.set('rate', fyo.pesa(line.rate as string).div(conv.factor));
    } else {
      await row.set('transferQuantity', line.quantity);
      await row.set('rate', fyo.pesa(line.rate as string));
    }
    await row.set('tax', line.tax ?? '');
    if (line.description !== undefined)
      await row.set('description', line.description);
    // #42 P4: as given; the documents made from it take them.
    await setLineDimensions(row, line);
  }
  await checkRowDimensions(fyo, (doc.items as Doc[]) ?? [], 'items');
  // The core checks an order's lines at every save (core-dev-2's r86,
  // 36981a22: Order.validate calls assertLineDimensions, as an invoice's
  // does), so a group or disabled centre, or a closed or disabled project,
  // is refused there, naming the line (errors.ts puts it on items[i]).
  // The tools' own read-only call before the save is dropped (lead r124):
  // these tools rebuild every line, so the core judges each one anyway.
}

function createOrderTool(schemaName: OrderSchema): WriteTool {
  const side = schemaName === SALES_ORDER ? 'sales' : 'purchase';
  const input = s.object({ ...writeFields, ...orderFields(side) });
  return {
    name:
      side === 'sales'
        ? 'create_draft_sales_order'
        : 'create_draft_purchase_order',
    kind: 'write',
    description: `#47: a draft ${side} order (${
      side === 'sales' ? "a customer's" : 'to a supplier'
    }). It never posts and is never approved itself. Lines as for a ${side} invoice (item, quantity, rate and tax required; unit optional). A party in another currency gives exchangeRate, as an invoice does. Confirm it with confirm_order; then draft_invoice_from_order and draft_${
      side === 'sales' ? 'shipment' : 'receipt'
    }_from_order make its documents, which go through the approval as usual.`,
    input,
    async run(ctx, args: Record<string, unknown>, call) {
      const { fyo } = ctx;
      if (
        call.reference &&
        (await loadRaw(fyo, schemaName, call.reference.name))
      )
        return {
          result: await orderView(fyo, {
            schemaName,
            name: call.reference.name,
          }),
          reference: call.reference,
        };
      const doc = fyo.doc.getNewDoc(schemaName, {}, false);
      await applyOrder(fyo, doc, schemaName, args);
      const name = await withDbTransaction(fyo, async () => {
        await doc.sync();
        await call.attach(schemaName, doc.name as string);
        return doc.name as string;
      });
      return {
        result: await orderView(fyo, { schemaName, name }),
        reference: { schemaName, name },
      };
    },
  };
}

export const createDraftSalesOrder = createOrderTool(SALES_ORDER);
export const createDraftPurchaseOrder = createOrderTool(PURCHASE_ORDER);

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'The draft order.' }),
  // verifier-2 r77 note 3: the order's own side is checked underneath.
  ...orderFields('any'),
});

export const updateDraftOrder: WriteTool = {
  name: 'update_draft_order',
  kind: 'write',
  description:
    "#47: replace a DRAFT order's party, dates, lines and terms (as create took them). A confirmed order's lines change only with amend_order, which is recorded. #53: a purchase order's confirm approval for the previous content becomes stale (listed in approvalsInvalidated); request a new one before confirm_order.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const ref = await orderRef(fyo, input.name, 'name');
    const doc = await loadOrder(fyo, ref);
    if ((doc.status ?? 'draft') !== 'draft')
      throw new AgentToolError(
        'CONFLICT',
        `${input.name} is ${String(
          doc.status
        )}: only a draft order is replaced; change a confirmed one with amend_order`,
        { field: 'name', status: doc.status }
      );
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(
      fyo,
      doc.schemaName,
      doc.name as string
    );
    await applyOrder(
      fyo,
      doc,
      ref.schemaName,
      input as unknown as Record<string, unknown>
    );
    await withDbTransaction(fyo, async () => {
      await doc.sync();
      await call.attach(ref.schemaName, input.name);
    });
    // #53, as update_draft_invoice: the open confirm approvals the new
    // content no longer matches.
    const saved = await loadOrder(fyo, ref);
    const approvalsInvalidated =
      ref.schemaName === PURCHASE_ORDER
        ? (
            await listApprovalRecords(fyo, {
              schemaName: ref.schemaName,
              name: input.name,
              action: 'confirm',
            })
          )
            .filter(
              (a) =>
                (a.status === 'approved' || a.status === 'pending') &&
                !a.consumedAt &&
                !contentMatches(a, approvalContent(saved, 'confirm'))
            )
            .map((a) => a.id)
        : [];
    return {
      result: { ...(await orderView(fyo, ref)), approvalsInvalidated },
      reference: { schemaName: ref.schemaName, name: input.name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* confirm / amend / close / cancel                                     */
/* ------------------------------------------------------------------ */

const actionInput = s.object({
  ...writeFields,
  order: s.string({ max: 200, description: 'The order, e.g. "SO-1001".' }),
});

/**
 * Issue 360: the gate's own refusal of a confirm, with its reason, as a
 * posting has it (tools/invoices.ts); on this tool's own input.
 */
async function acted(
  fyo: Fyo,
  act: typeof confirmOrder,
  args: Parameters<typeof confirmOrder>[1]
) {
  try {
    return await act(fyo, args);
  } catch (err) {
    const own = lastRefusalOf(fyo, err);
    throw own !== err && own instanceof AgentToolError
      ? new AgentToolError(own.code, own.message, {
          ...own.details,
          field: 'order',
        })
      : err;
  }
}

function actionTool(
  name: string,
  description: string,
  act: typeof confirmOrder
): WriteTool {
  return {
    name,
    kind: 'write',
    description,
    input: actionInput,
    async run(ctx, input: InferShape<typeof actionInput.shape>, call) {
      const { fyo } = ctx;
      const ref = await orderRef(fyo, input.order, 'order');
      // verifier-2 r77 note 2: the action and the call's attach in one
      // transaction, as the documents from an order, so a failed attach
      // leaves the order as it was and a retry runs the action once.
      let done: { auditRecord: string; approval?: unknown };
      try {
        done = await withDbTransaction(fyo, async () => {
          const d = await acted(fyo, act, {
            ...ref,
            by: input.agentId,
            reason: input.reason,
            // #53: recorded on the approval a confirm uses (consumedByKey).
            key: call.key,
          });
          await call.attach(ref.schemaName, input.order);
          return d;
        });
      } catch (err) {
        throw orderError(err, 'order');
      }
      return {
        result: {
          order: await orderView(fyo, ref),
          auditRecord: done.auditRecord,
          // #53: the confirm approval it used (null: none was needed or
          // current).
          ...(name === 'confirm_order'
            ? {
                approval:
                  typeof done.approval === 'string' ? done.approval : null,
              }
            : {}),
        },
        reference: ref,
      };
    },
  };
}

export const confirmOrderTool = actionTool(
  'confirm_order',
  '#47: confirm a draft order (sent or accepted): its lines are then locked except by amend_order, and documents can be made from it. Recorded (AuditRecord OrderConfirmed) with the agent and its reason. An order posts nothing, and a sales order or a purchase order at or below the sign-off threshold needs no approval. #53: a purchase order whose total in the company currency (get_order signOff.companyTotal) is above the threshold (signOff.threshold, the approver\'s setting) needs a Human\'s approval first: request_approval { schemaName: "PurchaseOrder", name, action: "confirm" }, then confirm_order once it is approved; without one it is refused, APPROVAL_REQUIRED (or APPROVAL_STALE if the order changed after approval), and nothing is confirmed. A foreign purchase order needs its rate while a threshold is set (VALIDATION_ERROR on exchangeRate, RATE_REQUIRED; a rate of 1 counts as none). The result names the approval used (`approval`; null when none was needed or current). Once confirmed with an approval, amend_order may only reduce the order.',
  confirmOrder
);
export const closeOrderTool = actionTool(
  'close_order',
  '#47: close an order: nothing more is expected; what is left is dropped and nothing more can be shipped or received from it. What was delivered can still be invoiced: a supplier’s bill best with draft_invoice_from_receipt, which ties it to the goods received (then update_draft_invoice for its supplierReference). BEFORE you close it, read get_order: if it has `deliveredNotInvoiced`, tell the Human its `words`; `services` there have to be invoiced first, if they are due. The answer has it again. Recorded (OrderClosed) with the agent and its reason; the documents already made stay as they are.',
  closeOrder
);
export const cancelOrderTool = actionTool(
  'cancel_order',
  '#47: cancel an order, only while nothing made from it has posted. Recorded (OrderCancelled) with the agent and its reason. No more documents are made from it.',
  cancelOrder
);

const amendInput = s.object({
  ...writeFields,
  order: s.string({ max: 200, description: 'The confirmed order.' }),
  lines: s.array(
    s.object({
      orderItem: s.optional(
        s.string({
          max: 200,
          description:
            'An existing order line (get_order lines[].orderItem); omit to add a line.',
        })
      ),
      item: s.optional(s.string({ max: 200, description: 'For a new line.' })),
      quantity: s.optional(
        s.quantity('The new ordered quantity, in the stock unit.')
      ),
      rate: s.optional(
        s.money({ description: 'The new rate per stock unit.' })
      ),
      tax: s.optional(s.nullable(s.string({ max: 200 }))),
    }),
    { min: 1, max: 200 }
  ),
});

export const amendOrderTool: WriteTool = {
  name: 'amend_order',
  kind: 'write',
  description:
    "#47: change a confirmed order's lines (quantity, rate, tax) or add a line; recorded (OrderAmended, before and after) with the agent and its reason. The way out of an over-quantity refusal (ORDER_QUANTITY_REFUSED), besides close_order. A line can't go below what was already delivered or billed. #53: a purchase order confirmed with a sign-off may only be reduced (a quantity lowered; no new line, no rate raised, no tax changed, its rate unchanged, the total not above the approved one), and one confirmed without may not go above the threshold; anything else is BUSINESS_RULE_VIOLATION (details.reason AMEND_NEEDS_SIGNOFF), the core's message naming what changed and both totals, and nothing changes: order the extra on a second purchase order.",
  input: amendInput,
  async run(ctx, input: InferShape<typeof amendInput.shape>, call) {
    const { fyo } = ctx;
    const ref = await orderRef(fyo, input.order, 'order');
    let done: { auditRecord: string };
    try {
      // verifier-2 r77 note 2: the amendment and the attach together.
      done = await withDbTransaction(fyo, async () => {
        const d = await amendOrder(fyo, {
          ...ref,
          by: input.agentId,
          reason: input.reason,
          lines: input.lines.map((l) => ({
            ...(l.orderItem ? { orderItem: l.orderItem } : {}),
            ...(l.item ? { item: l.item } : {}),
            ...(l.quantity !== undefined ? { quantity: l.quantity } : {}),
            ...(l.rate !== undefined ? { rate: l.rate } : {}),
            ...(l.tax !== undefined ? { tax: l.tax } : {}),
          })),
        });
        await call.attach(ref.schemaName, input.order);
        return d;
      });
    } catch (err) {
      throw orderError(err, 'lines');
    }
    return {
      result: {
        order: await orderView(fyo, ref),
        auditRecord: done.auditRecord,
      },
      reference: ref,
    };
  },
};

/* ------------------------------------------------------------------ */
/* get / list                                                           */
/* ------------------------------------------------------------------ */

const getInput = s.object({
  order: s.string({ max: 200, description: 'The order, e.g. "SO-1001".' }),
});

export const getOrderTool: ReadTool = {
  name: 'get_order',
  kind: 'read',
  description:
    "#47: one order: `deliveredNotInvoiced` (confirmed or closed: `goods` delivered and `services` ordered that no posted invoice has, and `words` for the Human before or after it is closed), header, lines, totals (a `taxes` row's `rate` is null when its lines are at different rates; `rates` gives each with its base and tax), status, and progress per line (ordered, delivered and billed net of posted returns, returned, in drafts; toDeliver, toBill), its state (open, partly done, delivered, billed, completed; #75: for an order with no stock-tracked line, `deliverySide` false, to bill, partly billed, completed; a closed or cancelled order: closed or cancelled, whatever its lines, which keep the detail), and the documents made from it with their state. #53: `signOff` on a purchase order (null on a sales order): `required` (whether confirm_order needs a Human's approval now; null for a foreign order with no rate while a threshold is set), `threshold` (null: none set), `companyTotal` (its total in the company currency at its own rate), `approval` ({ id, status: its effective status }: for a draft, its newest open confirm approval that still matches it, else its newest open one (stale, lapsed...); for a confirmed order, the one its confirm used; null if none). A line with no delivery side (a service, a non-stock item: deliveryTracked false) has delivered null and toDeliver 0; the order's delivered state counts only the other lines, and an order with none of them (`deliverySide` false) follows billing alone: to bill, partly billed, completed (#75).",
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const ref = await orderRef(ctx.fyo, input.order, 'order');
    return { order: await orderView(ctx.fyo, ref) };
  },
};

const listInput = s.object({
  side: s.optional(
    s.enum(
      ['sales', 'purchase'] as const,
      'Only sales or only purchase orders.'
    )
  ),
  filter: s.optional(
    s.enum(
      ['open', 'toDeliver', 'toBill', 'all'] as const,
      'open (default): confirmed orders with something left to deliver or bill; toDeliver / toBill: confirmed ones with that left; all: every order, drafts, closed and cancelled included.'
    )
  ),
  party: s.optional(s.string({ max: 200 })),
  // Task ls1 (#148): part of the number or the party, folded (textSearch).
  search: s.optional(
    s.string({
      max: 200,
      description:
        'Only orders whose number or party (customer or supplier) contains this text. Capitals and accents (Vietnamese included) are ignored; with several words, each must match.',
    })
  ),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 200.' })),
});

export async function listOrders(
  ctx: ToolContext,
  input: InferShape<typeof listInput.shape>
) {
  const { fyo } = ctx;
  const filter = input.filter ?? 'open';
  const schemas: OrderSchema[] = input.side
    ? [input.side === 'sales' ? SALES_ORDER : PURCHASE_ORDER]
    : [...ORDER_SCHEMAS];
  // Task ls1 (#148): the search drops rows before each one's orderView.
  const words = searchWords(input.search);
  const out = [];
  for (const schemaName of schemas) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'status', 'party'],
      filters: input.party ? { party: input.party } : {},
      orderBy: 'date',
      order: 'asc',
    })) as { name: string; status: string; party: string | null }[];
    for (const r of rows) {
      if (filter !== 'all' && r.status !== 'confirmed') continue;
      if (!matchesSearch(words, [r.name, r.party])) continue;
      const v = await orderView(
        fyo,
        { schemaName, name: r.name },
        false,
        false
      );
      if (
        filter === 'open' &&
        !v.progress.toDeliver &&
        !v.progress.toBill &&
        !v.zeroLines
      )
        continue;
      if (filter === 'toDeliver' && !v.progress.toDeliver) continue;
      if (filter === 'toBill' && !v.progress.toBill) continue;
      out.push({
        schemaName,
        name: v.name,
        party: v.party,
        date: v.date,
        expectedDate: v.expectedDate,
        status: v.status,
        state: v.progress.state,
        // #75: false for an order with no stock-tracked line (nothing to
        // deliver; its state follows billing).
        deliverySide: v.progress.deliverySide,
        currency: v.currency,
        grandTotal: v.grandTotal,
        signOff: v.signOff,
        zeroLines: v.zeroLines,
        lines: v.progress.lines.map((l) => ({
          orderItem: l.orderItem,
          item: l.item,
          ordered: l.ordered,
          toDeliver: l.toDeliver,
          toBill: l.toBill,
        })),
      });
    }
  }
  return {
    filter,
    count: out.length,
    orders: out.slice(0, input.limit ?? 200),
  };
}

export const listOrdersTool: ReadTool = {
  name: 'list_orders',
  kind: 'read',
  description:
    "#47: orders by date: by default the open ones (confirmed, something left to deliver or bill); filter toDeliver / toBill for the backlog, all for every order; (#148) search: part of the number or the party, capitals and accents ignored. Each with party, dates, status, state, deliverySide (#75), total, signOff (#53, as get_order: null on a sales order) and per line what is left to deliver and to bill. `zeroLines` (issue 190; null for almost every order): a confirmed order with a line saved at a quantity of 0 by a version before v0.4.25, with the quantity given for each such line, `rightTotal` (the order's total with them) and `needsApproval` (whether a purchase order of that total needs an approval now). Such orders are in the open ones. Tell the owner; the way out is cancel_order and a new order, or, when something made from it has posted, close_order and a new order for the rest.",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    return listOrders(ctx, input);
  },
};

/* ------------------------------------------------------------------ */
/* documents from an order                                              */
/* ------------------------------------------------------------------ */

const linesSpec = s.optional(
  s.array(
    s.object({
      orderItem: s.string({
        max: 200,
        description: 'The order line (get_order lines[].orderItem).',
      }),
      quantity: s.quantity('How much of it, in the stock unit.'),
    }),
    {
      min: 1,
      max: 200,
      description:
        'Only these lines and quantities. Default: everything left on every line (not delivered or billed, and not in a draft).',
    }
  )
);

/** The made document's answer: the core's lines, and the order after. */
async function madeResult(
  fyo: Fyo,
  ref: OrderRef,
  made: {
    schemaName: string;
    name: string;
    lines: unknown[];
    taxChosen?: ChosenTax[];
  },
  deliveredOn?: string
) {
  const also = isStockSchema(made.schemaName)
    ? null
    : await alsoInvoiced(
        await loadDoc(fyo, made.schemaName, made.name, 'order')
      );
  return {
    draft: { schemaName: made.schemaName, name: made.name },
    lines: made.lines,
    // An invoice without an order may have these goods already.
    ...(also ? { maybeInvoiced: also } : {}),
    // Issue 261: a tax other than the order's own, for the approver too.
    ...(made.taxChosen?.length
      ? { taxChosen: withNotes(made.schemaName, made.taxChosen) }
      : {}),
    order: await orderView(fyo, ref, false),
    // #63 (lead r94): a shipment or receipt valuation would refuse at
    // posting says so (request_approval refuses it).
    ...(isStockSchema(made.schemaName)
      ? {
          ...(await outflowWarnings(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          // Issue 472: units that a credit or debit note took off.
          ...(await creditedField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          // Issue 474: a bill of the same order has these goods.
          ...(await orderVatField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
        }
      : {
          // Issue 486: goods that went back before a bill of their order.
          ...(await goodsBackField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          ...(await deliveredOnSaid(
            await loadDoc(fyo, made.schemaName, made.name, 'order'),
            deliveredOn
          )),
          // Issue 258: 8 % on an invoice dated after that rate ended.
          ...(await vatCutField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          // Issue 462: maybe fuel, on a sale from 1 January 2027.
          ...(await vatNotDeclaredField(
            await loadDoc(fyo, made.schemaName, made.name, 'order'),
            deliveredOn
          )),
          // Issue 287: VAT a company can't deduct is in the bill's cost.
          ...(await vatInCostField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          // Issue 298: VAT on a foreign contractor's bill.
          ...(await contractorVatField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
          // Issue 321: VAT on a sale of a company that pays it on revenue.
          ...(await vatOnDirectSaleField(
            await loadDoc(fyo, made.schemaName, made.name, 'order')
          )),
        }),
  };
}

function fromOrderTool(
  name: string,
  description: string,
  sides: OrderSchema[],
  make: (
    fyo: Fyo,
    input: Record<string, unknown>,
    ref: OrderRef
  ) => Promise<{
    schemaName: string;
    name: string;
    lines: unknown[];
    taxChosen?: ChosenTax[];
  }>,
  extra: Record<string, ReturnType<typeof s.optional>> = {}
): WriteTool {
  const input = s.object({
    ...writeFields,
    order: s.string({ max: 200, description: 'The confirmed order.' }),
    date: s.date(
      'The document date, YYYY-MM-DD. Required; there is no "today" default.'
    ),
    lines: linesSpec,
    ...extra,
  });
  return {
    name,
    kind: 'write',
    description,
    input,
    async run(ctx, args: Record<string, unknown>, call) {
      const { fyo } = ctx;
      const ref = await orderRef(fyo, args.order as string, 'order');
      if (!sides.includes(ref.schemaName))
        throw fieldError(
          'order',
          `${String(args.order)} is a ${
            ref.schemaName
          }; ${name} takes a ${sides.join(' or ')}`
        );
      if (
        call.reference &&
        (await loadRaw(fyo, call.reference.schemaName, call.reference.name))
      ) {
        const chosen = chosenIn(call.checkpointed);
        return {
          result: {
            draft: call.reference,
            ...(chosen.length
              ? { taxChosen: withNotes(call.reference.schemaName, chosen) }
              : {}),
            ...(isStockSchema(call.reference.schemaName)
              ? {}
              : await deliveredOnSaid(
                  await loadDoc(
                    fyo,
                    call.reference.schemaName,
                    call.reference.name,
                    'order'
                  ),
                  args.deliveredOn as string | undefined
                )),
            order: await orderView(fyo, ref, false),
          },
          reference: call.reference,
        };
      }
      // #61: a foreign-currency order's documents take the day's rate
      // (exchangeRate), which the core requires and checks; the tools only
      // put its refusals on their fields.
      const o = await loadOrder(fyo, ref);
      const company = fyo.singles.SystemSettings?.currency as string;
      const foreign = !!o.currency && !!company && o.currency !== company;
      const rateNotTaken =
        !foreign &&
        args.exchangeRate !== undefined &&
        Number(args.exchangeRate) !== 1;
      // Issue 276: an order in đồng on other books takes the bank's rate.
      if (args.vndRate !== undefined || dongOnForeignBooks(fyo, o.currency)) {
        const rate = documentRate(
          fyo,
          o.currency || company,
          args as RatesGiven,
          `${ref.name} is in ${o.currency || company}`
        );
        if (rate.issue) throw validationError([rate.issue]);
        args = { ...args, exchangeRate: rate.exchangeRate };
      }
      let made: Awaited<ReturnType<typeof make>>;
      try {
        made = await withDbTransaction(fyo, async () => {
          const m = await make(fyo, args, ref);
          // #42 (lead r123): a draft the tools make can always be saved
          // again unchanged: an invoice line whose order line names no
          // centre takes the default, which may be another line's centre;
          // refused as update_draft_invoice refuses it, naming the line and
          // the default (nothing is kept).
          if (
            m.schemaName === 'SalesInvoice' ||
            m.schemaName === 'PurchaseInvoice'
          ) {
            const stored = await fyo.doc.getDoc(m.schemaName, m.name, {
              skipDocumentCache: true,
            });
            const ofOrder = new Map(
              ((o.items ?? []) as Doc[]).map((l) => [l.name as string, l])
            );
            assertStoredLinesUnique(
              stored,
              ((stored.items as Doc[]) ?? []).map((r) => {
                const line = ofOrder.get(r.orderItem as string);
                return {
                  costCenter: (line?.costCenter as string) || null,
                  project: (line?.project as string) || null,
                };
              })
            );
          }
          await call.attach(m.schemaName, m.name);
          if (m.taxChosen?.length)
            await call.checkpoint({ taxChosen: m.taxChosen });
          return m;
        });
      } catch (err) {
        throw orderError(err, 'order', rateNotTaken);
      }
      return {
        result: await madeResult(
          fyo,
          ref,
          made,
          args.deliveredOn as string | undefined
        ),
        reference: { schemaName: made.schemaName, name: made.name },
      };
    },
  };
}

const asks = (a: Record<string, unknown>) =>
  a.lines as { orderItem: string; quantity: number }[] | undefined;

/** #61: the day's rate for a document from a foreign-currency order. */
const rateSpec = {
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for an order whose currency isn't the company's, and then required (EXCHANGE_RATE_REQUIRED otherwise): the day's rate, the company-currency amount of one unit of the order's currency, as the caller has it. Never the order's own rate, which is for information only. An invoice is made at it; a shipment's or receipt's lines are the order's rates at it, in the company's currency. A rate other than 1 is refused on an order in the company's currency. For an order in VND on books kept in another currency, vndRate instead.",
    })
  ),
  ...vndRateInput('an order', " The day's rate, not the order's own."),
};
const rateOf = (a: Record<string, unknown>) =>
  a.exchangeRate === undefined ? undefined : Number(a.exchangeRate);

export const draftInvoiceFromOrderTool = fromOrderTool(
  'draft_invoice_from_order',
  "#47: draft the sales or purchase invoice for a confirmed order: what is left to bill on every line, or the lines and quantities given. The order's rates and taxes, its terms and its payment terms (the due date). Issue 261: a tax of the order's that is for the other side, or an 8% that had ended for the goods received, is replaced as in draft_invoice_from_receipt, and taxChosen says so: tell the Human. Linked to the order (order, each line's orderItem); it goes through the approval as usual, and past the order's quantity it is refused at the request and at posting (ORDER_QUANTITY_REFUSED). A closed order is still invoiced for what was delivered and isn't invoiced; its services aren't. `maybeInvoiced` ({ count, invoices, ifSame }): posted invoices without an order that may have these goods already: give the Human the `words` of each and do as `ifSame` says before request_approval. `goodsBack` (issue 486): goods of the order went back to the supplier, and the draft still has as many units as the order. Before request_approval, give the Human its `words` and ask which units the supplier's invoice has. Then change this draft with update_draft_invoice to match the invoice (don't draft a second one), or discard_draft when the invoice has none of its units. If new goods come on the same invoice without a credit, request no approval before the accountant has answered. If you lowered or discarded the draft and no new ones come, have the order amended or closed too: it still offers those units. Leave the order as it is while the draft has them. Refused: a draft or cancelled order, a line of another order, more than is left. #61: an order whose currency isn't the company's takes exchangeRate, the day's rate (refused without it: VALIDATION_ERROR on exchangeRate, reason EXCHANGE_RATE_REQUIRED; never the order's own rate); a rate on an order in the company's currency is refused; an order whose currency isn't its party's can't be invoiced from (BUSINESS_RULE_VIOLATION, reason CURRENCY_MISMATCH: amend the order, or invoice it by hand). Issue 321, Vietnam: `vatOnDirectSale` (this company pays VAT as a percentage of revenue, and the draft adds VAT): tell the Human its message, act on its `steps` before request_approval, and change an item only when the owner agrees.",
  [SALES_ORDER, PURCHASE_ORDER],
  async (fyo, a, ref) => {
    const lineTaxes = a.lineTaxes as StatedLineTax[] | undefined;
    const deliveredOn = a.deliveredOn as string | undefined;
    const issues = await deliveredOnIssues(fyo, {
      schemaName:
        ref.schemaName === SALES_ORDER
          ? ModelNameEnum.SalesInvoice
          : ModelNameEnum.PurchaseInvoice,
      date: a.date as string,
      deliveredOn,
    });
    if (issues.length) throw validationError(issues);
    const customer =
      ((await fyo.getValue(ref.schemaName, ref.name, 'party')) as string) ??
      undefined;
    const made = await viaLineTaxes(
      () =>
        draftInvoiceFromOrder(fyo, {
          ...ref,
          date: a.date as string,
          lines: asks(a),
          exchangeRate: rateOf(a),
          lineTaxes,
          checkLines: checkLinesOf(
            fyo,
            lineTaxes,
            ref.schemaName === SALES_ORDER ? (a.date as string) : undefined,
            customer
          ),
          deliveredOn,
          microDeductsVat: (date) => microGroupOnDeducts(fyo, date),
        }),
      lineTaxes ?? []
    );
    await assertSaleInCut(
      await loadDoc(fyo, made.schemaName, made.name, 'order'),
      { field: () => 'lineTaxes', deliveredOn }
    );
    await assertNotDeclaredStated(
      await loadDoc(fyo, made.schemaName, made.name, 'order'),
      lineTaxes,
      deliveredOn
    );
    return made;
  },
  {
    ...rateSpec,
    lineTaxes: lineTaxesSpec(
      "the lines given, or the order's lines with something left to bill, in order"
    ),
    ...deliveredOnInput,
  }
);

const locationSpec = {
  location: s.optional(
    s.string({
      max: 200,
      description:
        "Where the stock moves; default Inventory Settings' default location.",
    })
  ),
};

export const draftShipmentFromOrderTool = fromOrderTool(
  'draft_shipment_from_order',
  "#47: draft the shipment for a confirmed sales order: what is left to deliver on every line, or the lines and quantities given, at a location. Linked to the order; approved and posted as usual. Refused as draft_invoice_from_order is. #61: from an order in another currency it takes exchangeRate, the rate of the day (required; never the order's own), and its lines are the order's rates at it, in the company currency.",
  [SALES_ORDER],
  (fyo, a, ref) =>
    draftStockTransferFromOrder(fyo, {
      ...ref,
      date: a.date as string,
      location: a.location as string | undefined,
      lines: asks(a),
      exchangeRate: rateOf(a),
    }),
  { ...locationSpec, ...rateSpec }
);

export const draftReceiptFromOrderTool = fromOrderTool(
  'draft_receipt_from_order',
  "#47: draft the purchase receipt for a confirmed purchase order: what is left to receive on every line, or the lines and quantities given, at a location. Linked to the order; approved and posted as usual. `orderVat` (issue 474) when a bill of the same order has these goods and its VAT is part of their cost: read its `next` before request_approval; for `way: rebill` most of it comes after posting. Refused as draft_invoice_from_order is. #61: from an order in another currency it takes exchangeRate, the rate of the day (required; never the order's own), and its lines are the order's rates at it, in the company currency.",
  [PURCHASE_ORDER],
  (fyo, a, ref) =>
    draftStockTransferFromOrder(fyo, {
      ...ref,
      date: a.date as string,
      location: a.location as string | undefined,
      lines: asks(a),
      exchangeRate: rateOf(a),
    }),
  { ...locationSpec, ...rateSpec }
);

const quoteInput = s.object({
  ...writeFields,
  quote: s.string({
    max: 200,
    description: 'The sales quote, e.g. "SQUOT-1001".',
  }),
  date: s.date(
    'The order date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
});

export const convertQuoteToOrderTool: WriteTool = {
  name: 'convert_quote_to_order',
  kind: 'write',
  description:
    '#47: a draft sales order from a quote: its customer, lines, rates, taxes and terms, linked to the quote. Confirm it with confirm_order. Refused: a cancelled quote, one with no lines. The quote can still become an invoice directly (convert_quote_to_invoice).',
  input: quoteInput,
  async run(ctx, input: InferShape<typeof quoteInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference &&
      (await loadRaw(fyo, SALES_ORDER, call.reference.name))
    )
      return {
        result: {
          order: await orderView(fyo, {
            schemaName: SALES_ORDER,
            name: call.reference.name,
          }),
        },
        reference: call.reference,
      };
    let made: { name: string };
    try {
      made = await withDbTransaction(fyo, async () => {
        const m = await convertQuoteToOrder(fyo, {
          quote: input.quote,
          date: input.date,
        });
        await call.attach(SALES_ORDER, m.name);
        return m;
      });
    } catch (err) {
      // Issue 261: a quote saved before its taxes were checked.
      if (err instanceof TaxSideError)
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `quote: ${err.message} Correct the quote with update_draft_quote, then convert it again.`,
          { field: 'quote', coreCode: err.code, takes: err.wrong.takes }
        );
      throw orderError(err, 'quote');
    }
    return {
      result: {
        order: await orderView(fyo, {
          schemaName: SALES_ORDER,
          name: made.name,
        }),
      },
      reference: { schemaName: SALES_ORDER, name: made.name },
    };
  },
};

/** For the views. */
export { orderRef, orderView };
