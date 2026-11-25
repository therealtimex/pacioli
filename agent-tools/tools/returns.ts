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
 * Each line repeats one invoice line (item, rate, tax, account, item
 * discount %) with the quantity returned; nothing is taken from master data.
 * Returns are counted per invoice line, the core's way
 * (Invoice.getReturnableQuantities: posted credit notes are taken off the
 * lines with the same item and rate first, then the same item). Open draft
 * credit notes are taken off the same way, so two drafts cannot both return
 * the same goods.
 *
 * Rounding residue (verifier r1 F1): each credit note's tax is rounded on its
 * own lines. Returning an invoice in several notes can therefore leave a
 * cent or so of receivable and tax on goods that are all returned (2 × 10.05
 * at 18%: 1.81 of tax on the invoice, 0.90 + 0.90 on two notes). The core
 * posts no balancing amount. When a note returns everything that is left,
 * the result reports that residue (`creditNote.residue`) so the agent and
 * the approver can see it; whether a completing return should take the
 * invoice's remaining tax is a posting rule for core-dev / lead.
 *
 * Refused, with the reason:
 * - invoice discounts given as an amount (not a percentage), on the invoice
 *   or a line: a partial return has no defined share of a fixed amount;
 * - discount after tax (core-dev: lead to decide whether it is allowed);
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

/**
 * Throws unless posting credit note `note` keeps every invoice line's
 * returned quantity within the line: posted credit notes plus this one. The
 * core does not refuse an over-return, so submit_document checks it.
 */
export async function assertReturnable(fyo: Fyo, note: Doc) {
  const invoice = await loadDoc(fyo, note.schemaName, note.returnAgainst as string, 'name');
  const lines = (invoice.items as Doc[]) ?? [];
  const remaining = await remainingByLine(fyo, invoice, { includeDrafts: false, exclude: note.name });
  const mine = ((note.items as Doc[]) ?? []).map((r) => ({
    item: r.item as string,
    rate: r.rate as Money,
    quantity: Math.abs(Number(r.quantity)),
  }));
  takeOff(lines, remaining, mine);
  const over = mine.filter((r) => r.quantity > EPS).map((r) => `${r.item}: ${r.quantity} more than is left on ${invoice.name!}`);
  if (over.length) {
    throw new AgentToolError(
      'CONFLICT',
      `${note.name!} would return more than ${invoice.name!} sold or bought (${over.join('; ')}); other credit notes already posted against it. Nothing was posted.`,
      { field: 'name', returnAgainst: invoice.name, over }
    );
  }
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
    if (Number(row.itemDiscountPercent ?? 0) !== line.itemDiscountPercent) problems.push(`items[${i}].itemDiscountPercent is ${String(row.itemDiscountPercent)}`);
    if (row.setItemDiscountAmount) problems.push(`items[${i}] has a discount amount`);
  });
  if (doc.returnAgainst !== invoice.name) problems.push(`returnAgainst is ${String(doc.returnAgainst)}`);
  if (dateToISO(doc.date) !== date) problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (doc.party !== invoice.party) problems.push(`party is ${String(doc.party)}`);
  if (doc.account !== invoice.account) problems.push(`account is ${String(doc.account)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  if (Number(doc.discountPercent ?? 0) !== Number(invoice.discountPercent ?? 0)) problems.push(`discountPercent is ${String(doc.discountPercent)}`);
  if (doc.setDiscountAmount) problems.push('the credit note has a discount amount');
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
  assertCompanyCurrency(fyo, invoice.currency, 'invoice');

  const issues: FieldIssue[] = [];
  const invoiceDate = dateToISO(invoice.date);
  if (invoiceDate && input.date < invoiceDate) {
    issues.push({ field: 'date', message: `${input.date} is before the invoice date ${invoiceDate}` });
  }

  const rows = (invoice.items as Doc[]) ?? [];
  for (const row of rows) {
    const item = await loadRaw(fyo, 'Item', row.item as string);
    if (item?.trackItem) {
      throw fieldError('invoice', `item "${String(row.item)}" is stock-tracked; returns of inventory items are not supported by agent tools yet`, 'BUSINESS_RULE_VIOLATION');
    }
  }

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

async function build(fyo: Fyo, invoice: Doc, date: string, lines: PlannedLine[]) {
  const doc = fyo.doc.getNewDoc(invoice.schemaName, {}, false);
  await doc.set('party', invoice.party as string);
  await doc.set('date', dateFromISO(date));
  await doc.set('account', invoice.account as string);
  await doc.set('returnAgainst', invoice.name);
  await doc.set('makeAutoPayment', false);
  await doc.set('makeAutoStockTransfer', false);
  if (Number(invoice.discountPercent ?? 0) !== 0) {
    await doc.set('discountPercent', invoice.discountPercent as number);
  }

  for (const line of lines) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('item', line.item);
    await row.set('quantity', -line.quantity);
    await row.set('rate', line.rate);
    await row.set('tax', line.tax ?? '');
    await row.set('account', line.account);
    if (line.itemDiscountPercent !== 0) await row.set('itemDiscountPercent', line.itemDiscountPercent);
    if (line.description !== null) await row.set('description', line.description);
  }
  return doc;
}

/**
 * What stays on the invoice after it and all its credit notes that are not
 * cancelled (posted and draft) are added up: grand total, net total, and
 * tax per account. All zero unless per-note rounding left a residue.
 */
async function residueOf(fyo: Fyo, invoice: Doc) {
  const notes = await notesAgainst(fyo, invoice);
  const docs = [invoice];
  for (const name of notes) docs.push(await fyo.doc.getDoc(invoice.schemaName, name, { skipDocumentCache: true }));

  let grand = fyo.pesa(0);
  let net = fyo.pesa(0);
  const taxes = new Map<string, Money>();
  for (const d of docs) {
    grand = grand.add(d.grandTotal as Money);
    net = net.add(d.netTotal as Money);
    for (const t of (d.taxes as Doc[]) ?? []) {
      const account = t.account as string;
      taxes.set(account, (taxes.get(account) ?? fyo.pesa(0)).add(t.amount as Money));
    }
  }
  const taxRows = [...taxes.entries()].map(([account, amount]) => ({ account, amount: moneyToString(amount) }));
  const zero = grand.isZero() && net.isZero() && [...taxes.values()].every((v) => v.isZero());
  return {
    zero,
    grandTotal: moneyToString(grand),
    netTotal: moneyToString(net),
    taxes: taxRows,
    notes,
  };
}

function coreChanged(problems: string[], tail: string) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The core changed the requested credit note ${tail}: ${problems.join('; ')}.`,
    { problems }
  );
}

async function describeNote(fyo: Fyo, saved: Doc, completes: boolean) {
  const invoice = await loadDoc(fyo, saved.schemaName, saved.returnAgainst as string, 'name');
  const residue = completes ? await residueOf(fyo, invoice) : null;
  return {
    ...(await serializeInvoice(fyo, saved)),
    creditNote: {
      completesReturn: completes,
      residue,
      ...(residue && !residue.zero
        ? {
            warning: `Returning everything left on ${invoice.name!} leaves ${residue.grandTotal} on it (net ${residue.netTotal}; tax ${residue.taxes.map((t) => `${t.account} ${t.amount}`).join(', ')}) once ${[saved.name, ...residue.notes.filter((n) => n !== saved.name)].join(', ')} post: each credit note's tax is rounded on its own lines, and the core posts no balancing amount.`,
          }
        : {}),
    },
  };
}

export const createDraftCreditNote: WriteTool = {
  name: 'create_draft_credit_note',
  kind: 'write',
  description:
    'Create a DRAFT credit note (posts nothing) against a submitted invoice: invoiceType SalesInvoice for a customer credit note, PurchaseInvoice for a supplier debit note. Omit `lines` to return everything still returnable on every line, or list items and quantities to return part. Each line repeats the invoice line (rate, tax, account, item discount %), and an invoice discount % is repeated too. When posted, it reverses those amounts and reduces the invoice outstanding. When a note returns everything that is left, `creditNote.residue` reports any rounding residue that its tax and earlier notes leave on the invoice. To post it: request_approval, wait for the approver, then submit_document. Discounts given as amounts and discount after tax are refused.',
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

    return { result: await describeNote(fyo, saved, completes), reference: { schemaName, name } };
  },
};
