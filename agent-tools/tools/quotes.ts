/**
 * Sales quotes (#12, v0.3).
 *
 * A quote is an offer to a customer. It posts nothing and changes no
 * balance: Frappe Books' SalesQuote has no ledger posting. The agent drafts
 * it, revises it, and converts it to a DRAFT sales invoice that links back
 * to it (the invoice's `quote` field). The invoice then goes through an
 * approval and submit_document (or a batch) like any other invoice.
 *
 * Quotes stay drafts. No tool submits one: in Pacioli "submitted" means
 * posted, and a quote has nothing to post.
 *
 * The lines follow the sales invoice rules (agent-tools/tools/invoices.ts):
 * a customer (role Customer or Both), sales items, a rate and a tax template
 * stated on every line, and the stored document checked against what was
 * asked. Converting copies the quote's lines with their stated rates and
 * taxes, so the item master price is never applied silently.
 */
import { Fyo } from 'fyo';
import { dimensionKey } from 'models/inventory/lineAllocation';
import { assertStoredLinesUnique } from '../lineDimensions';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { fieldError } from '../errors';
import { assertNotDeclaredStated } from '../fuelVat';
import { withDbTransaction } from 'models/dbTransaction';
import { saleDay } from 'models/regionalModels/vn/deliveryDay';
import {
  SALES_INVOICE,
  companyCurrency,
  conflict,
  docCoupons,
  lineInUnit,
  linePricing,
  loadDoc,
  loadRaw,
  serializeInvoice,
} from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { readTaxRows } from '../taxRowRates';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { checkLinesOf, lineTaxesSpec } from '../lineTaxes';
import { countsAsExempt } from '../taxExemption';
import { InferShape, s, writeFields } from '../spec';
import { assertSaleInCut, deliveredOnInput, deliveredOnSaid } from '../vatCut';
import { vatCutOffer } from '../vatCutOffer';
import { matchesSearch, searchWords } from '../textSearch';
import { ReadTool, WriteTool } from '../types';
import {
  InvoiceContent,
  LineRate,
  applyContent,
  checkInvoice,
  withRuleEffects,
  coreChanged,
  lineSpec,
  validateContent,
} from './invoices';
import { SALES_ORDER, orderStateOf } from './orders';
import { dongOnForeignBooks } from '../vndRate';

export const SALES_QUOTE = 'SalesQuote';

function quoteStatus(doc: Doc | Record<string, unknown>): string {
  if (doc.cancelled) return 'Cancelled';
  if (doc.submitted) return 'Submitted';
  return 'Draft';
}

/** The sales invoices made from `quote`, oldest first. */
async function invoicesFrom(fyo: Fyo, quote: string) {
  const rows = (await fyo.db.getAllRaw(SALES_INVOICE, {
    fields: ['name', 'date', 'grandTotal', 'submitted', 'cancelled'],
    filters: { quote },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: r.name as string,
    date: dateToISO(r.date),
    grandTotal: moneyToString(fyo.pesa(r.grandTotal as string)),
    status: r.cancelled ? 'Cancelled' : r.submitted ? 'Submitted' : 'Draft',
  }));
}

/**
 * #75 (lead r128, S3-6): the sales orders made from `quote`, oldest first,
 * with each order's status (draft, confirmed, closed, cancelled). With
 * `withState` (get_quote; task 75 v2), each also with its state as
 * get_order gives it (open, partly done, to bill, ..., closed, cancelled).
 */
async function ordersFrom(fyo: Fyo, quote: string, withState = false) {
  const rows = (await fyo.db.getAllRaw(SALES_ORDER, {
    fields: ['name', 'date', 'grandTotal', 'status'],
    filters: { quote },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  const out = [];
  for (const r of rows) {
    const name = r.name as string;
    out.push({
      name,
      date: dateToISO(r.date),
      grandTotal: moneyToString(fyo.pesa(r.grandTotal as string)),
      status: (r.status as string) || 'draft',
      ...(withState
        ? { state: await orderStateOf(fyo, { schemaName: SALES_ORDER, name }) }
        : {}),
    });
  }
  return out;
}

/**
 * The order the quote became: the newest live (not cancelled) order, and
 * (#75 task 75 v2, lead: "Ordered" only for a confirmed order) a confirmed
 * or closed one before a draft: the newest of those, else the newest
 * draft; null when every order is cancelled or there is none.
 */
const orderedAsOf = (orders: { name: string; status: string }[]) => {
  const live = [...orders].reverse().filter((o) => o.status !== 'cancelled');
  return live.find((o) => o.status !== 'draft') ?? live[0] ?? null;
};

/**
 * #75 (task 75): how many other orders not cancelled were made from it,
 * besides `orderedAs` (0 when none), so the page can say "SO-… and N more"
 * from the same rule as the agent's answer.
 */
const orderedMore = (orders: { status: string }[]) =>
  Math.max(0, orders.filter((o) => o.status !== 'cancelled').length - 1);

/**
 * A quote's amounts at the currency's minor unit. The core rounds only
 * invoice lines and taxes (Invoice.minorUnitDecimals), so a quote can hold
 * 59.9994 for 18% of 333.33, or 399.99999999984 for 4 Box of 12 at 100.00.
 */
function quoteMoney(fyo: Fyo, value: unknown): string {
  return moneyToString(roundQuote(fyo, value as Money));
}

function roundQuote(fyo: Fyo, value: Money): Money {
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  return roundHalfAwayFromZero(value, decimals);
}

export async function serializeQuote(fyo: Fyo, doc: Doc) {
  return {
    schemaName: SALES_QUOTE,
    name: doc.name as string,
    status: quoteStatus(doc),
    party: doc.party as string,
    date: dateToISO(doc.date),
    currency: (doc.currency as string) ?? companyCurrency(fyo),
    items: ((doc.items as Doc[]) ?? []).map((row) => ({
      item: row.item as string,
      description: (row.description as string) ?? null,
      quantity: row.quantity as number,
      rate: moneyToString(row.rate),
      amount: quoteMoney(fyo, row.amount),
      tax: (row.tax as string) || null,
      ...lineInUnit(row),
      ...linePricing(doc, row),
    })),
    netTotal: quoteMoney(fyo, doc.netTotal),
    // Task pr1 (Refs #175): each rate from the lines, as an invoice's read,
    // rounded as the row is.
    taxes: await readTaxRows(doc, (m) => roundQuote(fyo, m)),
    grandTotal: quoteMoney(fyo, doc.grandTotal),
    terms: (doc.terms as string) || null,
    priceList: (doc.priceList as string) || null,
    postsToLedger: false,
    invoices: await invoicesFrom(fyo, doc.name as string),
    // #75 (lead r128, S3-6): the orders made from it, each with its state
    // (task 75 v2), and the one it became (null: none, or all cancelled).
    ...(await quoteOrders(fyo, doc.name as string, true)),
  };
}

async function quoteOrders(fyo: Fyo, quote: string, withState = false) {
  const orders = await ordersFrom(fyo, quote, withState);
  const as = orderedAsOf(orders);
  return {
    orders,
    orderedAs: as?.name ?? null,
    // #75 task 75 v2: its status (confirmed, closed, draft; null: none), so
    // the page says "Ordered" or "Order drafted".
    orderedAsStatus: as?.status ?? null,
    orderedMore: orderedMore(orders),
  };
}

const quoteFields = {
  party: s.string({
    max: 200,
    description: 'Customer name (role Customer or Both).',
  }),
  date: s.date(
    'Quote date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
  items: s.array(lineSpec('sales'), { min: 1, max: 200 }),
  terms: s.optional(
    s.string({
      max: 5000,
      description: 'Notes for the customer: validity, delivery, payment terms.',
    })
  ),
  priceList: s.optional(
    s.string({
      max: 140,
      description:
        'Sales price list (see list_price_lists) a line without a rate takes its rate from. The result says, per line, which rate was used.',
    })
  ),
};

const createInput = s.object({ ...writeFields, ...quoteFields });

function contentOf(input: Record<string, unknown>): InvoiceContent {
  return {
    party: input.party as string,
    date: input.date as string,
    items: input.items as InvoiceContent['items'],
    terms: input.terms as string | undefined,
    priceList: input.priceList as string | undefined,
  };
}

/** Validates and applies `content` to the quote `doc`, then saves it. */
async function saveQuote(
  fyo: Fyo,
  doc: Doc,
  content: InvoiceContent,
  onSaved: (name: string) => Promise<void>
): Promise<{ rates: LineRate[]; saved: Doc }> {
  // #5 with #12 (verifier-2 r9): a quote has no exchange rate, so a quote
  // for a party in another currency is not supported yet. Said plainly,
  // instead of the invoice rule's "give exchangeRate", which a quote does
  // not take.
  const partyCurrency = (await fyo.getValue(
    'Party',
    content.party,
    'currency'
  )) as string | undefined;
  const company = fyo.singles.SystemSettings?.currency as string;
  if (partyCurrency && company && partyCurrency !== company) {
    throw fieldError(
      'party',
      `Party "${
        content.party
      }" is in ${partyCurrency}; quotes in a currency other than ${company} are not supported yet. Draft a sales invoice for this party instead (create_draft_sales_invoice with ${
        dongOnForeignBooks(fyo, partyCurrency) ? 'vndRate' : 'exchangeRate'
      }).`
    );
  }
  // A quote is checked by the sales invoice rules (customer, sales items).
  const rates = await validateContent(fyo, SALES_INVOICE, content, 'party');
  await doc.set('referenceType', 'Party');
  await applyContent(fyo, doc, content);
  const before = await checkInvoice(fyo, doc, content);
  if (before.length) {
    throw coreChanged(before, 'quote before saving; nothing was saved');
  }

  // #15: the core applies pricing rules as it saves; the saved quote is
  // checked against them, and nothing is kept unless it passes.
  return withDbTransaction(fyo, async () => {
    await doc.sync();
    const name = doc.name as string;
    await onSaved(name);
    const saved = await loadDoc(fyo, SALES_QUOTE, name, 'name');
    const after = await checkInvoice(fyo, saved, content, true);
    if (after.length) {
      throw coreChanged(after, 'quote while saving; nothing was saved');
    }
    return { rates: withRuleEffects(rates, content), saved };
  });
}

export const createDraftQuote: WriteTool = {
  name: 'create_draft_quote',
  kind: 'write',
  description:
    'Create a sales quote for a customer (an offer; it never posts and changes no balance). Rate and tax are required on every line, as for a sales invoice; the result shows the computed net total, taxes and grand total. Quotes stay drafts: change one with update_draft_quote, and turn it into a draft sales invoice with convert_quote_to_invoice.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference) {
      const existing = await loadRaw(fyo, SALES_QUOTE, call.reference.name);
      if (existing) {
        const doc = await loadDoc(
          fyo,
          SALES_QUOTE,
          call.reference.name,
          'idempotencyKey'
        );
        return {
          result: await serializeQuote(fyo, doc),
          reference: call.reference,
        };
      }
    }

    const content = contentOf(input as Record<string, unknown>);
    const doc = fyo.doc.getNewDoc(SALES_QUOTE, {}, false);
    const { rates, saved } = await saveQuote(fyo, doc, content, (name) =>
      call.attach(SALES_QUOTE, name)
    );
    const name = saved.name as string;

    return {
      // Issue 258: 8 % on a quote dated after that rate ended.
      result: {
        ...(await serializeQuote(fyo, saved)),
        rates,
        ...(await vatCutOffer(saved)),
      },
      reference: { schemaName: SALES_QUOTE, name },
    };
  },
};

async function loadDraftQuote(fyo: Fyo, name: string, field: string) {
  const doc = await loadDoc(fyo, SALES_QUOTE, name, field);
  if (doc.cancelled) {
    throw conflict(`Quote ${name} is cancelled`, {
      field,
      status: 'Cancelled',
    });
  }
  if (doc.referenceType && doc.referenceType !== 'Party') {
    throw fieldError(
      field,
      `Quote ${name} is for a lead (${String(
        doc.party
      )}), not a customer. Convert the lead with convert_lead_to_customer and make a new quote for the customer.`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
  return doc;
}

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'Quote name, e.g. "SQUOT-1001".' }),
  ...quoteFields,
});

export const updateDraftQuote: WriteTool = {
  name: 'update_draft_quote',
  kind: 'write',
  description:
    'Replace the content of a sales quote (customer, date, all lines, terms). Posts nothing. Invoices already made from the quote are not changed; they are listed in the result.',
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDraftQuote(fyo, input.name, 'name');
    if (doc.submitted) {
      throw conflict(
        `Quote ${input.name} is submitted; only draft quotes can be changed`,
        { field: 'name', status: 'Submitted' }
      );
    }

    const content = contentOf(input as Record<string, unknown>);
    const { rates, saved } = await saveQuote(fyo, doc, content, () =>
      call.attach(SALES_QUOTE, input.name)
    );

    return {
      // Issue 258: 8 % on a quote dated after that rate ended.
      result: {
        ...(await serializeQuote(fyo, saved)),
        rates,
        ...(await vatCutOffer(saved)),
      },
      reference: { schemaName: SALES_QUOTE, name: input.name },
    };
  },
};

const convertInput = s.object({
  ...writeFields,
  quote: s.string({ max: 200, description: 'Quote name, e.g. "SQUOT-1001".' }),
  date: s.date(
    'Invoice date, YYYY-MM-DD. Required; there is no "today" default.'
  ),
  receivableAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Receivable account debited on submit. Defaults to the party's default receivable account.",
    })
  ),
  terms: s.optional(s.string({ max: 5000 })),
  allowAnother: s.optional(
    s.boolean(
      'Make another invoice although a draft or posted invoice from this quote exists (e.g. a second delivery). Default false: refused with CONFLICT naming the invoices.'
    )
  ),
  coupons: s.optional(
    s.array(s.string({ max: 60 }), {
      max: 10,
      description:
        'Coupon codes for the invoice (#15): pricing rules and coupons apply to the invoice, not the quote.',
    })
  ),
  lineTaxes: lineTaxesSpec("the quote's lines, in order"),
  ...deliveredOnInput,
});

export const convertQuoteToInvoice: WriteTool = {
  name: 'convert_quote_to_invoice',
  kind: 'write',
  description:
    "Create a DRAFT sales invoice from a quote: the quote's customer and lines, with their stated rates, taxes and descriptions, and the invoice's `quote` field linking back. Posts nothing; to post it, request_approval (or a batch), then submit_document. Refused with CONFLICT if a draft or posted invoice from this quote exists, unless allowAnother. The result gives the invoice and the quote's totals; totalsDiffer lists any total the invoice computes differently (a tax template changed since the quote). Issue 321, Vietnam: `vatOnDirectSale` (this company pays VAT as a percentage of revenue, and the draft adds VAT): tell the Human its message, act on its `steps` before request_approval, and change an item only when the owner agrees.",
  input: convertInput,
  async run(ctx, input: InferShape<typeof convertInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference) {
      const existing = await loadRaw(fyo, SALES_INVOICE, call.reference.name);
      if (existing) {
        const doc = await loadDoc(
          fyo,
          SALES_INVOICE,
          call.reference.name,
          'idempotencyKey'
        );
        const quote = await loadDoc(fyo, SALES_QUOTE, input.quote, 'quote');
        return {
          result: {
            ...(await convertResult(fyo, doc, quote, input.deliveredOn)),
            ...(await deliveredOnSaid(doc, input.deliveredOn)),
          },
          reference: call.reference,
        };
      }
    }

    const quote = await loadDraftQuote(fyo, input.quote, 'quote');
    const live = (await invoicesFrom(fyo, input.quote)).filter(
      (i) => i.status !== 'Cancelled'
    );
    if (live.length && !input.allowAnother) {
      throw conflict(
        `Quote ${input.quote} already has ${
          live.length === 1 ? 'an invoice' : 'invoices'
        }: ${live
          .map((i) => `${i.name} (${i.status})`)
          .join(
            ', '
          )}. Use that invoice, or pass allowAnother: true to make another.`,
        { field: 'quote', invoices: live }
      );
    }

    const content: InvoiceContent = {
      party: quote.party as string,
      date: input.date,
      items: ((quote.items as Doc[]) ?? []).map((row) => {
        // #17: a line in another unit is copied as it was given.
        const { inUnit, stockUnit } = lineInUnit(row);
        return {
          item: row.item as string,
          quantity: inUnit ? inUnit.quantity : (row.quantity as number),
          rate: inUnit ? inUnit.rate : moneyToString(row.rate),
          tax: (row.tax as string) || null,
          // Issue 190: at the factor quoted, not the item's of today.
          ...(inUnit && stockUnit
            ? {
                unit: inUnit.unit,
                copiedUnit: {
                  unit: inUnit.unit,
                  stockUnit,
                  factor: inUnit.conversionFactor,
                },
              }
            : {}),
          ...(row.description
            ? { description: row.description as string }
            : {}),
          // #42 (lead r122 item 4): the line's cost centre and project, as
          // the quote has them (a quote made in the app may carry them).
          ...(dimensionKey(row.costCenter)
            ? { costCenter: row.costCenter as string }
            : {}),
          ...(dimensionKey(row.project)
            ? { project: row.project as string }
            : {}),
        };
      }),
      account: input.receivableAccount,
      terms: input.terms,
      // #15: a quote has no pricing rules or coupons (the core's quote has
      // neither); the invoice gets its rules, and the coupons given here.
      coupons: input.coupons,
      deliveredOn: input.deliveredOn,
    };
    // Issue 407: also a line that the quote has without tax.
    content.isExemptSale = await countsAsExempt(fyo, content.party);
    // Issue 258: a tax stated for a line, instead of the quote's.
    await checkLinesOf(
      fyo,
      input.lineTaxes,
      content.date,
      content.party
    )(
      content.items.map((line) => line.item),
      // A quote ships nothing: the stated day, else the invoice's.
      () =>
        Promise.resolve(
          saleDay({ invoiceDate: content.date, deliveredOn: input.deliveredOn })
        )
    );
    for (const { line, tax } of input.lineTaxes ?? [])
      content.items[line - 1].tax = tax;
    const { deliveredOn } = input;
    await validateContent(fyo, SALES_INVOICE, content, 'receivableAccount');

    const doc = fyo.doc.getNewDoc(SALES_INVOICE, {}, false);
    await applyContent(fyo, doc, content);
    await doc.set('quote', input.quote);
    const before = await checkInvoice(fyo, doc, content);
    if (before.length) {
      throw coreChanged(before, 'before saving; nothing was saved');
    }

    const saved = await withDbTransaction(fyo, async () => {
      await doc.sync();
      await call.attach(SALES_INVOICE, doc.name as string);
      const stored = await loadDoc(
        fyo,
        SALES_INVOICE,
        doc.name as string,
        'idempotencyKey'
      );
      const after = await checkInvoice(fyo, stored, content, true);
      if (after.length || stored.quote !== input.quote) {
        throw coreChanged(
          stored.quote !== input.quote
            ? [...after, `quote is ${String(stored.quote || null)}`]
            : after,
          'while saving; nothing was saved'
        );
      }
      // #42 (lead r122 item 5): a default centre can make two lines alike.
      assertStoredLinesUnique(stored, content.items);
      await assertSaleInCut(stored, { field: () => 'lineTaxes', deliveredOn });
      await assertNotDeclaredStated(stored, input.lineTaxes, deliveredOn);
      return stored;
    });
    const name = saved.name as string;

    return {
      result: {
        ...(await convertResult(fyo, saved, quote, deliveredOn)),
        ...(await deliveredOnSaid(saved, deliveredOn)),
      },
      reference: { schemaName: SALES_INVOICE, name },
    };
  },
};

async function convertResult(
  fyo: Fyo,
  invoice: Doc,
  quote: Doc,
  deliveredOn?: string
) {
  const totalsDiffer: { field: string; quote: string; invoice: string }[] = [];
  for (const field of ['netTotal', 'grandTotal']) {
    // The quote's total as it is shown: at the minor unit.
    const q = quoteMoney(fyo, quote[field]);
    const i = moneyToString(invoice[field] as Money);
    if (q !== i) {
      totalsDiffer.push({ field, quote: q, invoice: i });
    }
  }
  return {
    invoice: await serializeInvoice(fyo, invoice, deliveredOn),
    quote: {
      name: quote.name as string,
      netTotal: quoteMoney(fyo, quote.netTotal),
      grandTotal: quoteMoney(fyo, quote.grandTotal),
    },
    totalsDiffer,
  };
}

const getInput = s.object({
  name: s.string({ max: 200, description: 'Quote name, e.g. "SQUOT-1001".' }),
});

export const getQuoteTool: ReadTool = {
  name: 'get_quote',
  kind: 'read',
  description:
    "One sales quote: customer, date, lines, totals (a `taxes` row's `rate` is null when its lines are at different rates; `rates` gives each with its base and tax), terms, the invoices made from it (name, date, grand total, status), and (#75) the sales orders made from it (name, date, grand total, status, and its state as get_order gives it) with `orderedAs`, the order it became (the newest confirmed or closed one, else the newest draft; null: none, or all cancelled), `orderedAsStatus`, its status (confirmed, closed or draft; null), and `orderedMore`, how many other orders not cancelled.",
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return serializeQuote(
      ctx.fyo,
      await loadDoc(ctx.fyo, SALES_QUOTE, input.name, 'name')
    );
  },
};

const listInput = s.object({
  party: s.optional(s.string({ max: 200, description: 'Only this customer.' })),
  // Task ls1 (#148): part of the number or the customer, folded (textSearch).
  search: s.optional(
    s.string({
      max: 200,
      description:
        'Only quotes whose number or customer contains this text. Capitals and accents (Vietnamese included) are ignored; with several words, each must match.',
    })
  ),
  invoiced: s.optional(
    s.boolean(
      'true: only quotes with a draft or posted invoice; false: only quotes without one.'
    )
  ),
  ordered: s.optional(
    s.boolean(
      'true: only quotes that became an order (one not cancelled); false: only the others.'
    )
  ),
  limit: s.optional(
    s.int({
      min: 1,
      max: 500,
      description: 'At most this many, newest first. Default 100.',
    })
  ),
});

export const listQuotesTool: ReadTool = {
  name: 'list_quotes',
  kind: 'read',
  description:
    "Sales quotes, newest first: name, status, customer, date, grand total, the invoices made from each, and (#75) the sales orders made from each (name, date, grand total, status; get_quote adds each one's state) with `orderedAs`, the order it became (the newest confirmed or closed one, else the newest draft; null: none, or all cancelled), `orderedAsStatus`, its status (confirmed, closed or draft; null), and `orderedMore`, how many other orders not cancelled. Filter by party, by invoiced or by ordered (true or false; a draft order counts as ordered), and (#148) by search: part of the number or the customer, capitals and accents ignored.",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const { fyo } = ctx;
    const rows = (await fyo.db.getAllRaw(SALES_QUOTE, {
      fields: ['name', 'party', 'date', 'grandTotal', 'submitted', 'cancelled'],
      filters: input.party ? { party: input.party } : {},
      orderBy: 'date',
      order: 'desc',
    })) as Record<string, unknown>[];
    // Same date: the later name first.
    rows.sort(
      (a, b) =>
        String(dateToISO(b.date)).localeCompare(String(dateToISO(a.date))) ||
        String(b.name).localeCompare(String(a.name), undefined, {
          numeric: true,
        })
    );

    // Task ls1 (#148): the search drops rows before each one's reads.
    const words = searchWords(input.search);
    const quotes = [];
    for (const r of rows) {
      if (!matchesSearch(words, [r.name as string, r.party as string]))
        continue;
      const invoices = await invoicesFrom(fyo, r.name as string);
      const invoiced = invoices.some((i) => i.status !== 'Cancelled');
      if (input.invoiced !== undefined && invoiced !== input.invoiced) continue;
      const ordered = await quoteOrders(fyo, r.name as string);
      if (
        input.ordered !== undefined &&
        (ordered.orderedAs !== null) !== input.ordered
      )
        continue;
      quotes.push({
        name: r.name as string,
        status: quoteStatus(r),
        party: r.party as string,
        date: dateToISO(r.date),
        grandTotal: quoteMoney(fyo, fyo.pesa(r.grandTotal as string)),
        invoices,
        ...ordered,
      });
    }
    const limit = input.limit ?? 100;
    return {
      count: quotes.length,
      truncated: quotes.length > limit,
      quotes: quotes.slice(0, limit),
    };
  },
};
