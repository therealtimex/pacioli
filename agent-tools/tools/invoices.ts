/**
 * Sales invoice write tools.
 *
 * create_draft_sales_invoice builds the invoice through the SalesInvoice
 * model (formulas, validations) but never submits it: a draft posts nothing.
 * submit_document is the only tool that posts a sales invoice to the ledger.
 *
 * The models fill several fields from master data (item price, item tax
 * template, auto-payment). Agents must state rate and tax explicitly; the
 * tool sets them, then checks the stored document carries exactly what was
 * asked and deletes the draft if the core changed anything.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { AgentToolError, FieldIssue, fieldError, validationError } from '../errors';
import {
  SALES_INVOICE,
  assertCompanyCurrency,
  conflict,
  loadDoc,
  loadRaw,
  serializeInvoice,
} from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const lineSpec = s.object({
  item: s.string({ max: 200, description: 'Item name (see create_item).' }),
  quantity: s.quantity('Quantity sold, > 0.'),
  rate: s.money({
    description:
      'Unit price before tax in company currency, e.g. "450.00". Required: the item master price is never applied silently.',
  }),
  tax: s.nullable(
    s.string({ max: 200 }),
    'Tax template name for this line (see get_company_context.taxTemplates), or null for no tax. Required. If the item carries a default tax template, the core always applies a template to that line, so null is refused for such items.'
  ),
  description: s.optional(s.string({ max: 2000 })),
});

const createInput = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: 'Customer name (role Customer or Both).' }),
  date: s.date('Invoice date, YYYY-MM-DD. Required; there is no "today" default.'),
  items: s.array(lineSpec, { min: 1, max: 200 }),
  receivableAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Receivable account to debit on submit. Defaults to the party's default receivable account (returned in the result).",
    })
  ),
  terms: s.optional(s.string({ max: 5000 })),
});

type CreateInput = InferShape<typeof createInput.shape>;
type Line = CreateInput['items'][number];

async function itemDefaultTax(fyo: Fyo, item: Record<string, unknown>) {
  if (item.tax) {
    return item.tax as string;
  }

  if (!item.itemGroup) {
    return null;
  }

  const group = await loadRaw(fyo, 'ItemGroup', item.itemGroup as string);
  return (group?.tax as string) || null;
}

async function validateCreate(fyo: Fyo, input: CreateInput) {
  const issues: FieldIssue[] = [];

  const party = await loadRaw(fyo, 'Party', input.party);
  if (!party) {
    issues.push({ field: 'party', message: `Party "${input.party}" does not exist; create it with create_party` });
  } else {
    if (!['Customer', 'Both'].includes(party.role as string)) {
      issues.push({ field: 'party', message: `Party "${input.party}" has role ${String(party.role)}; a sales invoice needs a Customer or Both` });
    }
    assertCompanyCurrency(fyo, party.currency, 'party');
  }

  if (input.receivableAccount) {
    const account = await loadRaw(fyo, 'Account', input.receivableAccount);
    if (!account) {
      issues.push({ field: 'receivableAccount', message: `Account "${input.receivableAccount}" does not exist` });
    } else if (account.isGroup || account.accountType !== 'Receivable') {
      issues.push({ field: 'receivableAccount', message: `Account "${input.receivableAccount}" must be a non-group account of type Receivable` });
    }
  }

  const seen = new Set<string>();
  for (const [i, line] of input.items.entries()) {
    const path = `items[${i}]`;
    const item = await loadRaw(fyo, 'Item', line.item);
    if (!item) {
      issues.push({ field: `${path}.item`, message: `Item "${line.item}" does not exist; create it with create_item` });
      continue;
    }

    if (!['Sales', 'Both'].includes(item.for as string)) {
      issues.push({ field: `${path}.item`, message: `Item "${line.item}" is for ${String(item.for)}; it cannot be sold` });
    }

    if (item.trackItem) {
      issues.push({ field: `${path}.item`, message: `Item "${line.item}" is stock-tracked; inventory items are not supported by agent tools yet` });
    }

    if (seen.has(line.item)) {
      issues.push({ field: `${path}.item`, message: `Item "${line.item}" appears more than once; combine the lines` });
    }
    seen.add(line.item);

    const defaultTax = await itemDefaultTax(fyo, item);
    if (line.tax === null && defaultTax) {
      issues.push({
        field: `${path}.tax`,
        message: `Item "${line.item}" carries default tax template "${defaultTax}", which the core applies to every line of this item; pass tax: "${defaultTax}" (or another template) explicitly`,
      });
    } else if (line.tax && !(await fyo.db.exists('Tax', line.tax))) {
      issues.push({ field: `${path}.tax`, message: `Tax template "${line.tax}" does not exist; see get_company_context.taxTemplates` });
    }
  }

  if (issues.length) {
    throw validationError(issues);
  }
}

function checkInvoiceMatches(fyo: Fyo, doc: Doc, input: CreateInput): string[] {
  const problems: string[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  if (rows.length !== input.items.length) {
    problems.push(`expected ${input.items.length} lines, document has ${rows.length}`);
  }

  input.items.forEach((line: Line, i: number) => {
    const row = rows[i];
    if (!row) return;
    const rate = fyo.pesa(line.rate);
    if (row.item !== line.item) problems.push(`items[${i}].item is ${String(row.item)}`);
    if (row.quantity !== line.quantity) problems.push(`items[${i}].quantity is ${String(row.quantity)}`);
    if (!(row.rate as Money)?.eq(rate)) problems.push(`items[${i}].rate is ${moneyToString(row.rate)}`);
    if (!(row.amount as Money)?.eq(rate.mul(line.quantity))) problems.push(`items[${i}].amount is ${moneyToString(row.amount)}`);
    if ((row.tax || null) !== line.tax) problems.push(`items[${i}].tax is ${String(row.tax || null)}`);
    const itemDiscount = row.itemDiscountAmount as Money | undefined;
    if ((itemDiscount && !itemDiscount.isZero()) || Number(row.itemDiscountPercent ?? 0) !== 0) {
      problems.push(`items[${i}] has an item discount`);
    }
  });

  if (dateToISO(doc.date) !== input.date) problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (doc.party !== input.party) problems.push(`party is ${String(doc.party)}`);
  if (input.receivableAccount && doc.account !== input.receivableAccount) problems.push(`account is ${String(doc.account)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  const discount = doc.discountAmount as Money | undefined;
  if ((discount && !discount.isZero()) || Number(doc.discountPercent ?? 0) !== 0) {
    problems.push('invoice has a discount');
  }
  if (((doc.pricingRuleDetail as Doc[]) ?? []).length) problems.push('a pricing rule was applied');
  if (doc.redeemLoyaltyPoints) problems.push('loyalty points are being redeemed');

  return problems;
}

export const createDraftSalesInvoice: WriteTool = {
  name: 'create_draft_sales_invoice',
  kind: 'write',
  description:
    'Create a DRAFT sales invoice (not submitted, posts nothing to the ledger). Rate and tax are required per line; the result shows the computed net total, taxes and grand total. Submit it with submit_document to post it.',
  input: createInput,
  async run(ctx, input: CreateInput, call) {
    const { fyo } = ctx;

    if (call.reference) {
      const existing = await loadRaw(fyo, SALES_INVOICE, call.reference.name);
      if (existing) {
        const doc = await loadDoc(fyo, SALES_INVOICE, call.reference.name, 'idempotencyKey');
        return { result: await serializeInvoice(fyo, doc), reference: call.reference };
      }
    }

    await validateCreate(fyo, input);

    const doc = fyo.doc.getNewDoc(SALES_INVOICE, {}, false);
    await doc.set('party', input.party);
    await doc.set('date', dateFromISO(input.date));
    if (input.receivableAccount) {
      await doc.set('account', input.receivableAccount);
    }
    await doc.set('makeAutoPayment', false);
    await doc.set('makeAutoStockTransfer', false);
    if (input.terms !== undefined) {
      await doc.set('terms', input.terms);
    }

    for (const line of input.items) {
      await doc.append('items', {});
      const row = (doc.items as Doc[]).at(-1)!;
      await row.set('item', line.item);
      await row.set('quantity', line.quantity);
      await row.set('rate', fyo.pesa(line.rate));
      await row.set('tax', line.tax ?? '');
      if (line.description !== undefined) {
        await row.set('description', line.description);
      }
    }

    const before = checkInvoiceMatches(fyo, doc, input);
    if (before.length) {
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The core changed the requested invoice before saving: ${before.join('; ')}. Nothing was saved.`,
        { problems: before }
      );
    }

    await doc.sync();
    const name = doc.name as string;
    await call.attach(SALES_INVOICE, name);

    const saved = await loadDoc(fyo, SALES_INVOICE, name, 'idempotencyKey');
    const after = checkInvoiceMatches(fyo, saved, input);
    if (after.length) {
      await saved.delete();
      await call.detach();
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The saved invoice did not match the request (${after.join('; ')}); the draft was deleted.`,
        { problems: after }
      );
    }

    return {
      result: await serializeInvoice(fyo, saved),
      reference: { schemaName: SALES_INVOICE, name },
    };
  },
};

const submittable = ['SalesInvoice'] as const;

const submitInput = s.object({
  ...writeFields,
  schemaName: s.enum(submittable, 'Record type of the draft to submit.'),
  name: s.string({ max: 200, description: 'Document name, e.g. "SINV-1001".' }),
});

export const submitDocument: WriteTool = {
  name: 'submit_document',
  kind: 'write',
  description:
    'Submit a draft document by type and name. This is the only tool that posts a sales invoice to the ledger. The result includes the ledger entries posted.',
  input: submitInput,
  async run(ctx, input: InferShape<typeof submitInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, input.schemaName, input.name, 'name');
    const resumed =
      call.reference?.schemaName === input.schemaName &&
      call.reference?.name === input.name;

    if (doc.cancelled) {
      throw conflict(`${input.schemaName} ${input.name} is cancelled and cannot be submitted`, {
        field: 'name',
        status: 'Cancelled',
      });
    }

    if (doc.submitted) {
      if (resumed) {
        return { result: await serializeInvoice(fyo, doc), reference: call.reference };
      }

      throw conflict(
        `${input.schemaName} ${input.name} is already submitted; nothing was changed`,
        { field: 'name', status: 'Submitted' }
      );
    }

    if (doc.makeAutoPayment) {
      throw fieldError(
        'name',
        `${input.name} has makeAutoPayment enabled, which would create a payment on submit; record payments with record_payment instead`,
        'BUSINESS_RULE_VIOLATION'
      );
    }

    if (doc.makeAutoStockTransfer) {
      throw fieldError(
        'name',
        `${input.name} has makeAutoStockTransfer enabled, which would move stock on submit; not supported by agent tools yet`,
        'BUSINESS_RULE_VIOLATION'
      );
    }

    await call.attach(input.schemaName, input.name);
    await doc.submit();

    const submitted = await loadDoc(fyo, input.schemaName, input.name, 'name');
    return {
      result: await serializeInvoice(fyo, submitted),
      reference: { schemaName: input.schemaName, name: input.name },
    };
  },
};
