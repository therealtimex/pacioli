/**
 * Master-data and settings write tools needed by the scenario driver.
 * Same guarantees as every write tool: idempotency key, agentId, reason.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { FieldIssue, validationError } from '../errors';
import { assertCompanyCurrency, conflict, loadDoc, loadRaw } from '../helpers';
import { moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const partyInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'Unique party name.' }),
  role: s.enum(['Customer', 'Supplier', 'Both'] as const, 'Required; no default.'),
  email: s.optional(s.string({ max: 200 })),
  phone: s.optional(s.string({ max: 100 })),
  taxId: s.optional(s.string({ max: 100 })),
});

function serializeParty(doc: Doc) {
  return {
    schemaName: 'Party',
    name: doc.name as string,
    role: doc.role as string,
    defaultAccount: (doc.defaultAccount as string) || null,
    currency: (doc.currency as string) || null,
    email: (doc.email as string) || null,
    phone: (doc.phone as string) || null,
    taxId: (doc.taxId as string) || null,
  };
}

export const createParty: WriteTool = {
  name: 'create_party',
  kind: 'write',
  description:
    'Create a customer or supplier (Party). Refuses if a party with that name already exists (CONFLICT, with the existing record).',
  input: partyInput,
  async run(ctx, input: InferShape<typeof partyInput.shape>, call) {
    const { fyo } = ctx;
    const existing = await loadRaw(fyo, 'Party', input.name);
    if (existing) {
      const doc = await loadDoc(fyo, 'Party', input.name, 'name');
      if (call.reference?.schemaName === 'Party' && call.reference.name === input.name) {
        return { result: serializeParty(doc), reference: call.reference };
      }

      throw conflict(`Party "${input.name}" already exists`, {
        field: 'name',
        existing: serializeParty(doc),
      });
    }

    const doc = fyo.doc.getNewDoc('Party', {}, false);
    await doc.set('name', input.name);
    await doc.set('role', input.role);
    if (input.email) await doc.set('email', input.email);
    if (input.phone) await doc.set('phone', input.phone);
    if (input.taxId) await doc.set('taxId', input.taxId);
    assertCompanyCurrency(fyo, doc.currency, 'name');
    await doc.sync();
    await call.attach('Party', doc.name as string);

    const saved = await loadDoc(fyo, 'Party', doc.name as string, 'name');
    return { result: serializeParty(saved), reference: { schemaName: 'Party', name: saved.name as string } };
  },
};

const itemInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'Unique item name.' }),
  for: s.enum(['Sales', 'Purchases', 'Both'] as const, 'Whether the item is sold, bought or both.'),
  itemType: s.enum(['Product', 'Service'] as const),
  incomeAccount: s.string({ max: 200, description: 'Leaf Income account credited when sold.' }),
  expenseAccount: s.string({ max: 200, description: 'Leaf Expense account debited when bought.' }),
  tax: s.nullable(
    s.string({ max: 200 }),
    'Default tax template for this item, or null. Required. Invoices must still name the tax per line.'
  ),
  rate: s.optional(
    s.money({ description: 'List price (informational; invoices always require an explicit rate).' })
  ),
  unit: s.optional(s.string({ max: 100, description: 'Unit of measure, default "Unit".' })),
  description: s.optional(s.string({ max: 2000 })),
  hsnCode: s.optional(s.string({ max: 20, description: 'HSN/SAC code (India).' })),
});

async function checkAccount(
  fyo: Fyo,
  name: string,
  rootType: string,
  field: string,
  issues: FieldIssue[]
) {
  const account = await loadRaw(fyo, 'Account', name);
  if (!account) {
    issues.push({ field, message: `Account "${name}" does not exist; see get_company_context.accounts` });
  } else if (account.isGroup || account.rootType !== rootType) {
    issues.push({ field, message: `Account "${name}" must be a non-group ${rootType} account` });
  }
}

function serializeItem(doc: Doc) {
  return {
    schemaName: 'Item',
    name: doc.name as string,
    for: doc.for as string,
    itemType: doc.itemType as string,
    incomeAccount: doc.incomeAccount as string,
    expenseAccount: doc.expenseAccount as string,
    tax: (doc.tax as string) || null,
    rate: doc.rate ? moneyToString(doc.rate) : null,
    unit: (doc.unit as string) || null,
    description: (doc.description as string) || null,
    hsnCode: doc.hsnCode ? String(doc.hsnCode) : null,
  };
}

export const createItem: WriteTool = {
  name: 'create_item',
  kind: 'write',
  description:
    'Create a non-stock item or service with explicit income and expense accounts and default tax template. Refuses if the name exists (CONFLICT).',
  input: itemInput,
  async run(ctx, input: InferShape<typeof itemInput.shape>, call) {
    const { fyo } = ctx;
    const existing = await loadRaw(fyo, 'Item', input.name);
    if (existing) {
      const doc = await loadDoc(fyo, 'Item', input.name, 'name');
      if (call.reference?.schemaName === 'Item' && call.reference.name === input.name) {
        return { result: serializeItem(doc), reference: call.reference };
      }

      throw conflict(`Item "${input.name}" already exists`, {
        field: 'name',
        existing: serializeItem(doc),
      });
    }

    const issues: FieldIssue[] = [];
    await checkAccount(fyo, input.incomeAccount, 'Income', 'incomeAccount', issues);
    await checkAccount(fyo, input.expenseAccount, 'Expense', 'expenseAccount', issues);
    if (input.tax && !(await fyo.db.exists('Tax', input.tax))) {
      issues.push({ field: 'tax', message: `Tax template "${input.tax}" does not exist; see get_company_context.taxTemplates` });
    }
    if (input.unit && !(await fyo.db.exists('UOM', input.unit))) {
      issues.push({ field: 'unit', message: `Unit "${input.unit}" does not exist` });
    }
    if (issues.length) {
      throw validationError(issues);
    }

    const doc = fyo.doc.getNewDoc('Item', {}, false);
    await doc.set('name', input.name);
    await doc.set('for', input.for);
    await doc.set('itemType', input.itemType);
    await doc.set('incomeAccount', input.incomeAccount);
    await doc.set('expenseAccount', input.expenseAccount);
    await doc.set('tax', input.tax ?? '');
    await doc.set('trackItem', false);
    if (input.rate) await doc.set('rate', fyo.pesa(input.rate));
    if (input.unit) await doc.set('unit', input.unit);
    if (input.description) await doc.set('description', input.description);
    if (input.hsnCode) await doc.set('hsnCode', input.hsnCode);
    await doc.sync();
    await call.attach('Item', doc.name as string);

    const saved = await loadDoc(fyo, 'Item', doc.name as string, 'name');
    return { result: serializeItem(saved), reference: { schemaName: 'Item', name: saved.name as string } };
  },
};

const settingsInput = s.object({
  ...writeFields,
  enablePartialPayment: s.boolean(
    'Allow payments smaller than the invoice outstanding amount.'
  ),
});

export const updateAccountingSettings: WriteTool = {
  name: 'update_accounting_settings',
  kind: 'write',
  description:
    'Change company accounting settings. Currently supports only enablePartialPayment. Returns the before and after values.',
  input: settingsInput,
  async run(ctx, input: InferShape<typeof settingsInput.shape>, call) {
    const { fyo } = ctx;
    const settings = await fyo.doc.getDoc('AccountingSettings');
    const before = { enablePartialPayment: Boolean(settings.enablePartialPayment) };
    await call.attach('AccountingSettings', 'AccountingSettings');
    if (before.enablePartialPayment !== input.enablePartialPayment) {
      await settings.setAndSync('enablePartialPayment', input.enablePartialPayment);
    }

    return {
      result: {
        before,
        after: { enablePartialPayment: Boolean(fyo.singles.AccountingSettings?.enablePartialPayment) },
      },
      reference: { schemaName: 'AccountingSettings', name: 'AccountingSettings' },
    };
  },
};
