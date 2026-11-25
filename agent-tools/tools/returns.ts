/**
 * Credit notes (Spike 03 / WP2.1): create_draft_credit_note.
 *
 * A credit note is the core's return document: a SalesInvoice or
 * PurchaseInvoice with `returnAgainst` set and negative quantities. The core
 * (WP1.1, aa9e46a6) posts it in the reversed direction as magnitudes and
 * applies it to the invoice it returns (the invoice's outstanding drops).
 *
 * Like every draft, it posts nothing. It goes through request_approval and
 * submit_document, so the posting gate checks it like any other posting.
 *
 * Each line repeats the returned invoice's line (item, rate, tax, account)
 * with the quantity returned; nothing is taken from master data. The core
 * counts returns per item (getReturnBalanceItemsQty), so an item may be
 * returned up to its quantity on the invoice, minus what posted credit notes
 * and other open draft credit notes already return.
 *
 * Refused for now, with the reason:
 * - discounted invoices (invoice or line discount): the core's discounted
 *   return posting (WP1.1 discount fix, WP1.3) has not landed;
 * - an item on more than one line of the invoice (core finding 2:
 *   getReturnDoc doubles such quantities; returns are counted per item);
 * - stock-tracked items, loyalty points, pricing rules, foreign currency.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { AgentToolError, FieldIssue, fieldError, validationError } from '../errors';
import {
  PURCHASE_INVOICE,
  SALES_INVOICE,
  assertCompanyCurrency,
  conflict,
  loadDoc,
  loadRaw,
  roundLine,
  serializeInvoice,
} from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

type InvoiceSchema = typeof SALES_INVOICE | typeof PURCHASE_INVOICE;

const EPS = 1e-9;

const creditNoteInput = s.object({
  ...writeFields,
  invoiceType: s.enum(
    [SALES_INVOICE, PURCHASE_INVOICE] as const,
    'SalesInvoice: a credit note to a customer (reduces the receivable). PurchaseInvoice: a debit note from a supplier (reduces the payable).'
  ),
  invoice: s.string({ max: 200, description: 'The submitted invoice being returned, e.g. "SINV-1001".' }),
  date: s.date('Credit note date, YYYY-MM-DD, on or after the invoice date. Required.'),
  lines: s.optional(
    s.array(
      s.object({
        item: s.string({ max: 200, description: 'An item on the invoice.' }),
        quantity: s.quantity('Quantity returned, > 0, at most what is still returnable for this item.'),
      }),
      {
        min: 1,
        max: 200,
        description:
          'Return by line: the items and quantities returned. Omit to return everything still returnable (a full credit note). Each line takes its rate, tax and account from the invoice.',
      }
    )
  ),
});

type CreditNoteInput = InferShape<typeof creditNoteInput.shape>;

const discounted = (row: Doc) => {
  const amount = row.itemDiscountAmount as Money | undefined;
  return (amount && !amount.isZero()) || Number(row.itemDiscountPercent ?? 0) !== 0;
};

/**
 * Quantities of each item already returned against `invoice` by credit
 * notes that are not cancelled: posted ones, plus drafts if `includeDrafts`.
 */
export async function returnedQuantities(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  invoice: string,
  opts: { includeDrafts: boolean; exclude?: string }
): Promise<Map<string, number>> {
  const notes = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { returnAgainst: invoice },
  })) as { name: string; submitted: unknown; cancelled: unknown }[];

  const names = notes
    .filter((n) => !n.cancelled && (n.submitted || opts.includeDrafts) && n.name !== opts.exclude)
    .map((n) => n.name);

  const out = new Map<string, number>();
  if (!names.length) return out;

  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['item', 'quantity'],
    filters: { parent: ['in', names] },
  })) as { item: string; quantity: number }[];
  for (const r of rows) out.set(r.item, (out.get(r.item) ?? 0) - Number(r.quantity));
  return out;
}

/** Why `invoice` cannot be returned by agent tools, or null. */
function refusalFor(invoice: Doc): string | null {
  if (invoice.returnAgainst) return `${invoice.name!} is itself a credit note`;
  const discount = invoice.discountAmount as Money | undefined;
  if ((discount && !discount.isZero()) || Number(invoice.discountPercent ?? 0) !== 0) {
    return `${invoice.name!} has an invoice discount; credit notes for discounted invoices are refused until the core's discounted-return fix lands`;
  }
  if (((invoice.items as Doc[]) ?? []).some(discounted)) {
    return `${invoice.name!} has a line discount; credit notes for discounted invoices are refused until the core's discounted-return fix lands`;
  }
  if (invoice.redeemLoyaltyPoints) return `${invoice.name!} redeems loyalty points, which the core refuses to return`;
  if (((invoice.pricingRuleDetail as Doc[]) ?? []).length) return `${invoice.name!} had a pricing rule applied`;
  const items = ((invoice.items as Doc[]) ?? []).map((r) => r.item as string);
  const dup = items.find((item, i) => items.indexOf(item) !== i);
  if (dup) {
    return `item "${dup}" is on more than one line of ${invoice.name!}; the core counts returns per item and its getReturnDoc doubles such quantities (finding 2), so this is refused until that is fixed`;
  }
  return null;
}

async function remainingByItem(fyo: Fyo, schemaName: InvoiceSchema, invoice: Doc, includeDrafts: boolean, exclude?: string) {
  const returned = await returnedQuantities(fyo, schemaName, invoice.name!, { includeDrafts, exclude });
  const remaining = new Map<string, number>();
  for (const row of (invoice.items as Doc[]) ?? []) {
    const item = row.item as string;
    remaining.set(item, Number(row.quantity) - (returned.get(item) ?? 0));
  }
  return remaining;
}

/**
 * Throws unless posting credit note `note` keeps every item's returned
 * quantity within the invoice: posted credit notes plus this one.
 */
export async function assertReturnable(fyo: Fyo, note: Doc) {
  const schemaName = note.schemaName as InvoiceSchema;
  const invoice = await loadDoc(fyo, schemaName, note.returnAgainst as string, 'name');
  const remaining = await remainingByItem(fyo, schemaName, invoice, false, note.name);
  const over: string[] = [];
  for (const row of (note.items as Doc[]) ?? []) {
    const item = row.item as string;
    const qty = -Number(row.quantity);
    const left = remaining.get(item) ?? 0;
    if (qty > left + EPS) over.push(`${item}: returns ${qty}, ${Math.max(left, 0)} still returnable`);
  }
  if (over.length) {
    throw new AgentToolError(
      'CONFLICT',
      `${note.name!} would return more than ${invoice.name!} sold or bought (${over.join('; ')}); other credit notes already posted against it. Nothing was posted.`,
      { field: 'name', returnAgainst: invoice.name, over }
    );
  }
}

interface PlannedLine {
  item: string;
  quantity: number;
  rate: Money;
  tax: string | null;
  account: string;
  description: string | null;
}

function checkMatches(doc: Doc, invoice: Doc, date: string, lines: PlannedLine[]): string[] {
  const problems: string[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  if (rows.length !== lines.length) problems.push(`expected ${lines.length} lines, document has ${rows.length}`);
  lines.forEach((line, i) => {
    const row = rows[i];
    if (!row) return;
    if (row.item !== line.item) problems.push(`items[${i}].item is ${String(row.item)}`);
    if (Math.abs(Number(row.quantity) + line.quantity) > EPS) problems.push(`items[${i}].quantity is ${String(row.quantity)}`);
    if (!(row.rate as Money)?.eq(line.rate)) problems.push(`items[${i}].rate is ${moneyToString(row.rate)}`);
    const expected = roundLine(doc, line.rate.mul(-line.quantity));
    if (!(row.amount as Money)?.eq(expected)) problems.push(`items[${i}].amount is ${moneyToString(row.amount)}, expected ${moneyToString(expected)}`);
    if ((row.tax || null) !== line.tax) problems.push(`items[${i}].tax is ${String(row.tax || null)}`);
    if (row.account !== line.account) problems.push(`items[${i}].account is ${String(row.account)}`);
    if (discounted(row)) problems.push(`items[${i}] has an item discount`);
  });
  if (doc.returnAgainst !== invoice.name) problems.push(`returnAgainst is ${String(doc.returnAgainst)}`);
  if (dateToISO(doc.date) !== date) problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (doc.party !== invoice.party) problems.push(`party is ${String(doc.party)}`);
  if (doc.account !== invoice.account) problems.push(`account is ${String(doc.account)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  const discount = doc.discountAmount as Money | undefined;
  if ((discount && !discount.isZero()) || Number(doc.discountPercent ?? 0) !== 0) problems.push('the credit note has a discount');
  if (((doc.pricingRuleDetail as Doc[]) ?? []).length) problems.push('a pricing rule was applied');
  if (!(doc.grandTotal as Money)?.isNegative()) problems.push(`grandTotal is ${moneyToString(doc.grandTotal)}, expected a negative total`);
  return problems;
}

async function plan(fyo: Fyo, input: CreditNoteInput): Promise<{ invoice: Doc; lines: PlannedLine[] }> {
  const schemaName = input.invoiceType;
  const invoice = await loadDoc(fyo, schemaName, input.invoice, 'invoice');
  if (invoice.cancelled || !invoice.submitted) {
    throw conflict(
      `invoice: ${schemaName} ${input.invoice} is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only a submitted invoice can be returned`,
      { field: 'invoice', status: invoice.cancelled ? 'Cancelled' : 'Draft' }
    );
  }

  const refusal = refusalFor(invoice);
  if (refusal) throw fieldError('invoice', refusal, 'BUSINESS_RULE_VIOLATION');
  assertCompanyCurrency(fyo, invoice.currency, 'invoice');

  const issues: FieldIssue[] = [];
  const invoiceDate = dateToISO(invoice.date);
  if (invoiceDate && input.date < invoiceDate) {
    issues.push({ field: 'date', message: `${input.date} is before the invoice date ${invoiceDate}` });
  }

  const rows = new Map(((invoice.items as Doc[]) ?? []).map((r) => [r.item as string, r]));
  for (const row of rows.values()) {
    const item = await loadRaw(fyo, 'Item', row.item as string);
    if (item?.trackItem) {
      throw fieldError('invoice', `item "${String(row.item)}" is stock-tracked; returns of inventory items are not supported by agent tools yet`, 'BUSINESS_RULE_VIOLATION');
    }
  }

  const remaining = await remainingByItem(fyo, schemaName, invoice, true);
  const wanted: { item: string; quantity: number }[] = input.lines
    ? input.lines
    : [...remaining.entries()].filter(([, q]) => q > EPS).map(([item, quantity]) => ({ item, quantity }));

  if (!input.lines && !wanted.length) {
    throw conflict(
      `invoice: everything on ${input.invoice} is already returned by credit notes (posted or drafted); nothing is left to return`,
      { field: 'invoice' }
    );
  }

  const seen = new Set<string>();
  wanted.forEach((line, i) => {
    const path = input.lines ? `lines[${i}]` : 'invoice';
    if (!rows.has(line.item)) {
      issues.push({ field: `${path}.item`, message: `item "${line.item}" is not on ${input.invoice}` });
      return;
    }
    if (seen.has(line.item)) {
      issues.push({ field: `${path}.item`, message: `item "${line.item}" appears more than once; combine the lines` });
    }
    seen.add(line.item);
    const left = remaining.get(line.item) ?? 0;
    if (line.quantity > left + EPS) {
      issues.push({
        field: `${path}.quantity`,
        message: `${line.quantity} exceeds the ${Math.max(left, 0)} of "${line.item}" still returnable on ${input.invoice} (posted and draft credit notes already return the rest)`,
      });
    }
  });
  if (issues.length) throw validationError(issues);

  // Keep the invoice's line order.
  const order = [...rows.keys()];
  wanted.sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
  const lines = wanted.map((w) => {
    const row = rows.get(w.item)!;
    return {
      item: w.item,
      quantity: w.quantity,
      rate: row.rate as Money,
      tax: (row.tax as string) || null,
      account: row.account as string,
      description: (row.description as string) ?? null,
    };
  });
  return { invoice, lines };
}

async function build(fyo: Fyo, invoice: Doc, date: string, lines: PlannedLine[]) {
  const doc = fyo.doc.getNewDoc(invoice.schemaName, {}, false);
  await doc.set('party', invoice.party as string);
  await doc.set('date', dateFromISO(date));
  await doc.set('account', invoice.account as string);
  await doc.set('returnAgainst', invoice.name);
  await doc.set('makeAutoPayment', false);
  await doc.set('makeAutoStockTransfer', false);

  for (const line of lines) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('item', line.item);
    await row.set('quantity', -line.quantity);
    await row.set('rate', line.rate);
    await row.set('tax', line.tax ?? '');
    await row.set('account', line.account);
    if (line.description !== null) await row.set('description', line.description);
  }
  return doc;
}

function coreChanged(problems: string[], tail: string) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The core changed the requested credit note ${tail}: ${problems.join('; ')}.`,
    { problems }
  );
}

export const createDraftCreditNote: WriteTool = {
  name: 'create_draft_credit_note',
  kind: 'write',
  description:
    'Create a DRAFT credit note (posts nothing) against a submitted invoice: invoiceType SalesInvoice for a customer credit note, PurchaseInvoice for a supplier debit note. Omit `lines` to return everything still returnable, or list items and quantities to return part. Each line repeats the invoice line (rate, tax, account). When posted, it reverses those amounts and reduces the invoice outstanding. To post it: request_approval, wait for the approver, then submit_document. Discounted invoices are refused for now.',
  input: creditNoteInput,
  async run(ctx, input: CreditNoteInput, call) {
    const { fyo } = ctx;
    const schemaName = input.invoiceType;

    if (call.reference) {
      const existing = await loadRaw(fyo, schemaName, call.reference.name);
      if (existing) {
        const doc = await loadDoc(fyo, schemaName, call.reference.name, 'idempotencyKey');
        return { result: await serializeInvoice(fyo, doc), reference: call.reference };
      }
    }

    const { invoice, lines } = await plan(fyo, input);
    const doc = await build(fyo, invoice, input.date, lines);
    const before = checkMatches(doc, invoice, input.date, lines);
    if (before.length) throw coreChanged(before, 'before saving; nothing was saved');

    await doc.sync();
    const name = doc.name as string;
    await call.attach(schemaName, name);

    const saved = await loadDoc(fyo, schemaName, name, 'idempotencyKey');
    const after = checkMatches(saved, invoice, input.date, lines);
    if (after.length) {
      await saved.delete();
      await call.detach();
      throw coreChanged(after, 'while saving; the draft was deleted');
    }

    return { result: await serializeInvoice(fyo, saved), reference: { schemaName, name } };
  },
};
