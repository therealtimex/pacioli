/**
 * Credit notes (Spike 03 / WP2.1): create_draft_credit_note.
 *
 * A credit note is the core's return document: a SalesInvoice or
 * PurchaseInvoice with `returnAgainst` set and negative quantities. The core
 * (WP1.1 aa9e46a6, WP1.3 387a09de) posts it in the reversed direction as
 * magnitudes, its discount to the discount account, and applies it to the
 * invoice it returns (the invoice's outstanding drops).
 *
 * Like every draft, it posts nothing. It goes through request_approval and
 * submit_document, so the posting gate checks it like any other posting.
 *
 * The note is the core's own return document (`invoice.getReturnDoc()`),
 * cut down to the lines and quantities asked for. Each line keeps the invoice
 * line's rate, tax, account and item discount %; the tool never sets a rate.
 * Returns are counted per invoice line, the core's way
 * (Invoice.getReturnableQuantities: posted credit notes are taken off the
 * lines with the same item and rate first, then the same item). Open draft
 * credit notes are taken off the same way, so two drafts cannot both return
 * the same goods.
 *
 * The core (lead decisions 2 and 3, 62de75cb / 1c524d39):
 * - makes the note that returns everything still unreturned exact: it takes
 *   the invoice's remaining line amounts, tax and discount, so the invoice
 *   and its notes net to 0 (`creditNote.exact`);
 * - refuses an over-return when the note is submitted (per line and rate),
 *   with its own message; submit_document passes it on.
 *
 * Refused, with the reason:
 * - invoice discounts given as an amount (not a percentage), on the invoice
 *   or a line: a partial return has no defined share of a fixed amount;
 * - discount after tax (core-dev: lead to decide whether it is allowed);
 * - loyalty points, pricing rules. (Stock-tracked items were refused until
 *   #61 part 2: the note moves no stock; draft_stock_return_for_note drafts
 *   its goods' returns once it is posted.)
 *
 * A foreign-currency invoice (#5) is returned in its currency at its rate,
 * only while nothing has settled it (core: Invoice/foreignInvoice.ts).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { AgentToolError, FieldIssue, fieldError, validationError } from '../errors';
import {
  PURCHASE_INVOICE,
  SALES_INVOICE,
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
        quantity: s.quantity('Quantity returned, > 0, at most what is still returnable on that invoice line.'),
        line: s.optional(
          s.int({
            min: 1,
            max: 10000,
            description:
              'Invoice line number (1 = first line). Required only when the item is on more than one line of the invoice.',
          })
        ),
      }),
      {
        min: 1,
        max: 200,
        description:
          'Return by line: the items and quantities returned. Omit to return everything still returnable on every line. Each line takes its rate, tax, account and item discount % from the invoice line.',
      }
    )
  ),
});

type CreditNoteInput = InferShape<typeof creditNoteInput.shape>;

const nonZero = (v: unknown) => !!v && !(v as Money).isZero();

/** Why `invoice` cannot be returned by agent tools, or null. */
function refusalFor(invoice: Doc): string | null {
  const name = invoice.name!;
  if (invoice.returnAgainst) return `${name} is itself a credit note`;
  if (invoice.discountAfterTax) {
    return `${name} applies its discount after tax; credit notes for such invoices are refused until lead decides whether agent tools allow discount after tax (team/core-dev/notes.md, finding 3)`;
  }
  if (invoice.setDiscountAmount && nonZero(invoice.discountAmount)) {
    return `${name} has an invoice discount given as an amount; a credit note has no defined share of a fixed amount, so only percentage discounts can be returned`;
  }
  const fixed = ((invoice.items as Doc[]) ?? []).find((r) => r.setItemDiscountAmount && nonZero(r.itemDiscountAmount));
  if (fixed) {
    return `${name} has a line discount given as an amount (item "${String(fixed.item)}"); only percentage discounts can be returned`;
  }
  if (invoice.redeemLoyaltyPoints) return `${name} redeems loyalty points, which the core refuses to return`;
  if (((invoice.pricingRuleDetail as Doc[]) ?? []).length) return `${name} had a pricing rule applied`;
  return null;
}

interface ReturnedRow {
  item: string;
  rate: Money;
  quantity: number;
}

/**
 * Take `rows` (returned quantities) off `remaining`, the core's way: lines
 * with the same item and rate first, then any line with the same item.
 */
function takeOff(lines: Doc[], remaining: number[], rows: ReturnedRow[]) {
  const pass = (sameRate: boolean) => {
    for (const ret of rows) {
      lines.forEach((line, i) => {
        if (ret.quantity <= EPS || remaining[i] <= EPS || line.item !== ret.item) return;
        if (sameRate && !(line.rate as Money).eq(ret.rate)) return;
        const taken = Math.min(remaining[i], ret.quantity);
        remaining[i] -= taken;
        ret.quantity -= taken;
      });
    }
  };
  pass(true);
  pass(false);
}

/** Credit notes against `invoice` that are not cancelled. */
async function notesAgainst(fyo: Fyo, invoice: Doc, opts: { submitted?: boolean; exclude?: string } = {}) {
  const rows = (await fyo.db.getAllRaw(invoice.schemaName, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { returnAgainst: invoice.name! },
  })) as { name: string; submitted: unknown; cancelled: unknown }[];
  return rows
    .filter((r) => !r.cancelled && r.name !== opts.exclude)
    .filter((r) => opts.submitted === undefined || Boolean(r.submitted) === opts.submitted)
    .map((r) => r.name);
}

async function rowsOf(fyo: Fyo, schemaName: string, names: string[]): Promise<ReturnedRow[]> {
  if (!names.length) return [];
  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['item', 'rate', 'quantity'],
    filters: { parent: ['in', names] },
  })) as { item: string; rate: string; quantity: number }[];
  return rows.map((r) => ({ item: r.item, rate: fyo.pesa(r.rate ?? 0), quantity: Math.abs(Number(r.quantity)) }));
}

/**
 * What is still returnable on each invoice line: the core's count of posted
 * credit notes (getReturnableQuantities), less open drafts if `includeDrafts`.
 */
async function remainingByLine(fyo: Fyo, invoice: Doc, opts: { includeDrafts: boolean; exclude?: string }) {
  const lines = (invoice.items as Doc[]) ?? [];
  const core = invoice as Doc & { getReturnableQuantities?: (items: unknown[]) => Promise<number[]> };
  let remaining: number[];
  if (typeof core.getReturnableQuantities === 'function' && !opts.exclude) {
    remaining = await core.getReturnableQuantities(lines.map((l) => ({ item: l.item, rate: l.rate, quantity: l.quantity })));
  } else {
    remaining = lines.map((l) => Math.abs(Number(l.quantity)));
    takeOff(lines, remaining, await rowsOf(fyo, invoice.schemaName, await notesAgainst(fyo, invoice, { submitted: true, exclude: opts.exclude })));
  }
  if (opts.includeDrafts) {
    takeOff(lines, remaining, await rowsOf(fyo, invoice.schemaName, await notesAgainst(fyo, invoice, { submitted: false, exclude: opts.exclude })));
  }
  return remaining;
}

interface PlannedLine {
  index: number;
  item: string;
  quantity: number;
  rate: Money;
  tax: string | null;
  account: string;
  description: string | null;
  itemDiscountPercent: number;
}

/**
 * Differences between the built note and the plan. `exact`: the core made it
 * the completing note (getReturnCompletion), whose amounts and discount are
 * the invoice's remaining ones, so those are not recomputed here.
 */
function checkMatches(doc: Doc, invoice: Doc, date: string, lines: PlannedLine[], exact: boolean): string[] {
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
    if (!exact && !(row.amount as Money)?.eq(expected)) problems.push(`items[${i}].amount is ${moneyToString(row.amount)}, expected ${moneyToString(expected)}`);
    if ((row.tax || null) !== line.tax) problems.push(`items[${i}].tax is ${String(row.tax || null)}`);
    if (row.account !== line.account) problems.push(`items[${i}].account is ${String(row.account)}`);
    if (Number(row.itemDiscountPercent ?? 0) !== line.itemDiscountPercent) problems.push(`items[${i}].itemDiscountPercent is ${String(row.itemDiscountPercent)}`);
    if (!exact && row.setItemDiscountAmount) problems.push(`items[${i}] has a discount amount`);
  });
  if (doc.returnAgainst !== invoice.name) problems.push(`returnAgainst is ${String(doc.returnAgainst)}`);
  if (dateToISO(doc.date) !== date) problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (doc.party !== invoice.party) problems.push(`party is ${String(doc.party)}`);
  if (doc.account !== invoice.account) problems.push(`account is ${String(doc.account)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  if (!exact && Number(doc.discountPercent ?? 0) !== Number(invoice.discountPercent ?? 0)) problems.push(`discountPercent is ${String(doc.discountPercent)}`);
  if (!exact && doc.setDiscountAmount) problems.push('the credit note has a discount amount');
  if (doc.discountAfterTax) problems.push('the credit note applies its discount after tax');
  if (((doc.pricingRuleDetail as Doc[]) ?? []).length) problems.push('a pricing rule was applied');
  if (!(doc.grandTotal as Money)?.isNegative()) problems.push(`grandTotal is ${moneyToString(doc.grandTotal)}, expected a negative total`);
  return problems;
}

async function plan(fyo: Fyo, input: CreditNoteInput) {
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
  // Issue #5: a foreign invoice's credit note is in its currency at its rate
  // (the core copies both); the core refuses one after a settlement
  // (FOREIGN_RETURN_AFTER_SETTLEMENT).

  const issues: FieldIssue[] = [];
  const invoiceDate = dateToISO(invoice.date);
  if (invoiceDate && input.date < invoiceDate) {
    issues.push({ field: 'date', message: `${input.date} is before the invoice date ${invoiceDate}` });
  }

  // #61 part 2 (lead r99/r101): a stock item's note is allowed. The note
  // moves no stock, as its invoice didn't; its goods go back on the returns
  // draft_stock_return_for_note drafts once the note is posted.
  const rows = (invoice.items as Doc[]) ?? [];

  const remaining = await remainingByLine(fyo, invoice, { includeDrafts: true });
  let wanted: { index: number; quantity: number }[];
  if (!input.lines) {
    wanted = remaining.map((q, index) => ({ index, quantity: q })).filter((w) => w.quantity > EPS);
    if (!wanted.length) {
      throw conflict(
        `invoice: everything on ${input.invoice} is already returned by credit notes (posted or drafted); nothing is left to return`,
        { field: 'invoice' }
      );
    }
  } else {
    wanted = [];
    const used = new Set<number>();
    input.lines.forEach((line, i) => {
      const path = `lines[${i}]`;
      const matches = rows.map((r, idx) => (r.item === line.item ? idx : -1)).filter((idx) => idx >= 0);
      let index: number;
      if (line.line !== undefined) {
        index = line.line - 1;
        if (rows[index]?.item !== line.item) {
          issues.push({ field: `${path}.line`, message: `line ${line.line} of ${input.invoice} is not item "${line.item}"` });
          return;
        }
      } else if (!matches.length) {
        issues.push({ field: `${path}.item`, message: `item "${line.item}" is not on ${input.invoice}` });
        return;
      } else if (matches.length > 1) {
        issues.push({ field: `${path}.line`, message: `item "${line.item}" is on lines ${matches.map((m) => m + 1).join(', ')} of ${input.invoice}; say which with "line"` });
        return;
      } else {
        index = matches[0];
      }
      if (used.has(index)) {
        issues.push({ field: path, message: `invoice line ${index + 1} is returned twice; combine the lines` });
        return;
      }
      used.add(index);
      if (line.quantity > remaining[index] + EPS) {
        issues.push({
          field: `${path}.quantity`,
          message: `${line.quantity} exceeds the ${Math.max(remaining[index], 0)} of "${line.item}" still returnable on line ${index + 1} of ${input.invoice} (posted and draft credit notes already return the rest)`,
        });
        return;
      }
      wanted.push({ index, quantity: line.quantity });
    });
  }
  if (issues.length) throw validationError(issues);

  wanted.sort((a, b) => a.index - b.index);
  const lines: PlannedLine[] = wanted.map((w) => {
    const row = rows[w.index];
    return {
      index: w.index,
      item: row.item as string,
      quantity: w.quantity,
      rate: row.rate as Money,
      tax: (row.tax as string) || null,
      account: row.account as string,
      description: (row.description as string) ?? null,
      itemDiscountPercent: Number(row.itemDiscountPercent ?? 0),
    };
  });

  // Does this note return everything that is left on every line?
  const left = [...remaining];
  for (const l of lines) left[l.index] -= l.quantity;
  const completes = left.every((q) => q <= EPS);
  return { invoice, lines, completes };
}

type ReturnCapable = Doc & {
  getReturnDoc(): Promise<Doc | undefined>;
  getReturnCompletion?(): Promise<unknown>;
};

/**
 * The core's return document (`getReturnDoc`: one row per invoice line that
 * posted credit notes have not fully returned, in invoice order, at the
 * invoice line's rate, tax, account and discount), cut down to the planned
 * lines and quantities. A row's rate is never set: the core prices it from
 * the invoice line (9aaf5cb7), and its over-return check matches by rate.
 */
async function build(fyo: Fyo, invoice: Doc, date: string, lines: PlannedLine[]) {
  const doc = await (invoice as ReturnCapable).getReturnDoc();
  if (!doc) throw coreChanged(['the core built no return document'], 'before saving; nothing was saved');

  const coreRemaining = await remainingByLine(fyo, invoice, { includeDrafts: false });
  const indexes = coreRemaining.map((q, i) => (q > EPS ? i : -1)).filter((i) => i >= 0);
  const rows = [...((doc.items as Doc[]) ?? [])];
  const invoiceRows = (invoice.items as Doc[]) ?? [];
  if (rows.length !== indexes.length || rows.some((r, k) => r.item !== invoiceRows[indexes[k]]?.item)) {
    throw coreChanged(
      [`the core's return document has ${rows.length} lines for ${indexes.length} returnable invoice lines`],
      'before saving; nothing was saved'
    );
  }

  const want = new Map(lines.map((l) => [l.index, l.quantity]));
  for (let k = rows.length - 1; k >= 0; k--) {
    const quantity = want.get(indexes[k]);
    if (quantity === undefined) {
      await doc.remove('items', k);
    } else if (Math.abs(Number(rows[k].quantity) + quantity) > EPS) {
      await rows[k].set('quantity', -quantity);
    }
  }

  await doc.set('date', dateFromISO(date));
  await doc.set('makeAutoPayment', false);
  await doc.set('makeAutoStockTransfer', false);
  await doc.runFormulas();
  return doc;
}

/** Whether the core made `doc` the completing (exact) return of its invoice. */
async function isExact(doc: Doc) {
  const completion = await (doc as ReturnCapable).getReturnCompletion?.();
  return completion !== null && completion !== undefined;
}

function coreChanged(problems: string[], tail: string) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The core changed the requested credit note ${tail}: ${problems.join('; ')}.`,
    { problems }
  );
}

async function describeNote(fyo: Fyo, saved: Doc, completes: boolean) {
  return {
    ...(await serializeInvoice(fyo, saved)),
    creditNote: {
      completesReturn: completes,
      exact: completes && (await isExact(saved)),
    },
  };
}

export const createDraftCreditNote: WriteTool = {
  name: 'create_draft_credit_note',
  kind: 'write',
  description:
    'Create a DRAFT credit note (posts nothing) against a submitted invoice: invoiceType SalesInvoice for a customer credit note, PurchaseInvoice for a supplier debit note. Omit `lines` to return everything still returnable on every line, or list items and quantities to return part. Each line repeats the invoice line (rate, tax, account, item discount %), and an invoice discount % is repeated too. When posted, it reverses those amounts and reduces the invoice outstanding. A note that returns everything that is left takes the invoice\'s remaining amounts exactly (`creditNote.exact`), so the invoice and its notes net to zero. To post it: request_approval, wait for the approver, then submit_document. Discounts given as amounts and discount after tax are refused.',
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

    const { invoice, lines, completes } = await plan(fyo, input);
    const doc = await build(fyo, invoice, input.date, lines);
    const exact = await isExact(doc);
    const before = checkMatches(doc, invoice, input.date, lines, exact);
    if (before.length) throw coreChanged(before, 'before saving; nothing was saved');

    await doc.sync();
    const name = doc.name as string;
    await call.attach(schemaName, name);

    const saved = await loadDoc(fyo, schemaName, name, 'idempotencyKey');
    const after = checkMatches(saved, invoice, input.date, lines, exact);
    if (after.length) {
      await saved.delete();
      await call.detach();
      throw coreChanged(after, 'while saving; the draft was deleted');
    }

    return { result: await describeNote(fyo, saved, completes), reference: { schemaName, name } };
  },
};
