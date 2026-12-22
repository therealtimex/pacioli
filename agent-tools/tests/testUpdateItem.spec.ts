/**
 * update_item (lead, after r49): an item's rate and description, nothing
 * else; master data, no approval; an AuditRecord (ItemChanged) with before
 * and after. And the item-rate hint's remedy working: a coupon refused on an
 * item with no rate is taken once update_item gives it one. Synthetic US
 * company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { storedError, withSaveRefused, withUpdateBlocked } from './dbFailures';
import { DATABASE_ERROR_MESSAGE } from 'utils/sqlError';

const APPROVER_TOKEN = 'test-approver-token-update-item-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'item-agent', reason: 'update item test' };
const call = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const keyed = (tool: string, key: string, input: Record<string, unknown>) =>
  call(tool, { idempotencyKey: key, ...who, ...input });
const write = (tool: string, input: Record<string, unknown>) =>
  keyed(tool, `update-item-${tool}-${++seq}`, input);
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const audits = async (name: string) =>
  (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'kind', 'before', 'after', 'source'],
    filters: { targetType: 'Item', targetName: name },
  })) as Any[];

test('setup: a US company, an item, pricing rules and coupons on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Item Tools Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Item Customer', role: 'Customer' });
  await write('create_item', {
    name: 'Lamp',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '10.00',
    description: 'A lamp',
  });
  t.pass('ready');
});

const accounts = {
  incomeAccount: 'Service',
  expenseAccount: 'Cost of Goods Sold',
};

test('update_item: rate and description, audited; refusals by field', async (t) => {
  const key = 'update-item-lamp-once';
  const out = await keyed('update_item', key, { name: 'Lamp', rate: '12.50' });
  t.deepEqual(
    [out.before, out.after, out.changed, out.item.rate, out.item.description],
    [
      {
        ...accounts,
        rate: '10.00',
        description: 'A lamp',
        barcode: null,
        itemCode: null,
        // issue 134 (task hh2): the business line, in the audit too.
        businessLine: null,
        // issue 258: the default tax, in the audit too.
        tax: null,
      },
      {
        ...accounts,
        rate: '12.50',
        description: 'A lamp',
        barcode: null,
        itemCode: null,
        // issue 134 (task hh2): the business line, in the audit too.
        businessLine: null,
        // issue 258: the default tax, in the audit too.
        tax: null,
      },
      true,
      '12.50',
      'A lamp',
    ],
    'the rate changed, the description kept'
  );
  const records = await audits('Lamp');
  t.deepEqual(
    records.map((r) => [
      r.name,
      r.kind,
      r.source,
      JSON.parse(r.before).rate,
      JSON.parse(r.after).rate,
    ]),
    [[out.auditRecord, 'ItemChanged', 'update_item', '10.00', '12.50']],
    'one AuditRecord, ItemChanged, before and after'
  );
  const again = await keyed('update_item', key, {
    name: 'Lamp',
    rate: '12.50',
  });
  t.deepEqual(
    [again.auditRecord, (await audits('Lamp')).length],
    [out.auditRecord, 1],
    'the same key again: the same record, none added'
  );
  const desc = await write('update_item', { name: 'Lamp', description: null });
  t.deepEqual(
    [desc.after, desc.item.description],
    [
      {
        ...accounts,
        rate: '12.50',
        description: null,
        barcode: null,
        itemCode: null,
        // issue 134 (task hh2): the business line, in the audit too.
        businessLine: null,
        // issue 258: the default tax, in the audit too.
        tax: null,
      },
      null,
    ],
    'description cleared'
  );
  const same = await write('update_item', { name: 'Lamp', rate: '12.50' });
  t.deepEqual(
    [same.changed, same.auditRecord, (await audits('Lamp')).length],
    [false, null, 2],
    'no change: no record'
  );
  const cleared = await write('update_item', { name: 'Lamp', rate: '0.00' });
  t.deepEqual(
    [cleared.after.rate, cleared.item.rate],
    ['0.00', '0.00'],
    '"0.00": no rate (as the core stores it)'
  );

  t.deepEqual(
    (await fails('update_item', { name: 'Lamp', rate: '-1.00' })).details.field,
    'rate',
    "a negative rate: refused on rate (the core's rule)"
  );
  t.deepEqual(
    (await fails('update_item', { name: 'Lamp' })).details.field,
    'rate',
    'nothing to change: refused'
  );
  t.equal(
    (await fails('update_item', { name: 'Nope', rate: '1.00' })).code,
    'NOT_FOUND',
    'an unknown item: NOT_FOUND'
  );
  t.equal(
    (await fails('update_item', { name: 'Lamp', unit: 'Box' })).code,
    'VALIDATION_ERROR',
    'any other field: refused'
  );
});

test('update_item accounts (lead core2 r9): a leaf only; a group refused, naming its accounts', async (t) => {
  // A group of income accounts, with one leaf under it.
  await write('create_account', {
    name: 'Lamp Income',
    parentAccount: 'Income',
    isGroup: true,
  });
  const leaf = (
    await write('create_account', {
      name: 'Lamp Sales',
      parentAccount: 'Lamp Income',
      isGroup: false,
    })
  ).account;
  const group = await fails('update_item', {
    name: 'Lamp',
    incomeAccount: 'Lamp Income',
  });
  t.deepEqual(
    [
      group.details.field,
      /is a group/.test(group.message),
      group.message.includes(leaf.name),
    ],
    ['incomeAccount', true, true],
    `a group: refused on incomeAccount, naming its account (${group.message})`
  );
  t.equal(
    (await fails('update_item', { name: 'Lamp', expenseAccount: 'Sales' }))
      .details.field,
    'expenseAccount',
    'an income account as the expense side: refused'
  );
  const moved = await write('update_item', {
    name: 'Lamp',
    incomeAccount: leaf.name,
  });
  t.deepEqual(
    [
      moved.before.incomeAccount,
      moved.after.incomeAccount,
      moved.item.incomeAccount,
    ],
    ['Service', leaf.name, leaf.name],
    'a leaf: changed, before and after audited'
  );
  const records = (await audits('Lamp')).filter(
    (r) => JSON.parse(r.after).incomeAccount === leaf.name
  );
  t.equal(records.length, 1, 'its AuditRecord');
  // A stock item's expense side: Stock Received But Not Billed only.
  await write('create_item', {
    name: 'Bulb',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  t.equal(
    (
      await fails('update_item', {
        name: 'Bulb',
        expenseAccount: 'Cost of Goods Sold',
      })
    ).details.field,
    'expenseAccount',
    "a stock item's expense side must be Stock Received But Not Billed"
  );
});

test("the item-rate hint's remedy: the coupon is taken once the item has a rate", async (t) => {
  const discountAccount = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as Any[]
  )[0].name;
  await write('update_accounting_settings', {
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount,
  });
  const rule = await write('create_pricing_rule', {
    title: 'Lamp coupon',
    items: [{ item: 'Lamp' }],
    discount: { kind: 'rate', value: '30.00' },
    couponOnly: true,
    priority: 1,
    minAmount: '1000.00',
  });
  await write('create_coupon_code', {
    code: 'LAMP30',
    name: 'LAMP30',
    pricingRule: rule.name,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    maximumUse: 10,
  });
  const draft = {
    party: 'Item Customer',
    date: '2026-06-01',
    items: [{ item: 'Lamp', quantity: 20, rate: '100.00', tax: null }],
    coupons: ['LAMP30'],
  };
  const refused = await fails('create_draft_sales_invoice', draft);
  const msg = String(
    refused.details.issues.find((i: Any) => i.field === 'coupons[0]')?.message
  );
  t.ok(
    msg.includes('Give the item its own rate (update_item rate)'),
    `refused, naming update_item (${msg})`
  );
  await write('update_item', { name: 'Lamp', rate: '100.00' });
  const taken = await write('create_draft_sales_invoice', draft);
  t.deepEqual(
    [taken.coupons, taken.items[0].pricingRule, taken.items[0].rate],
    [['LAMP30'], rule.name, '30.00'],
    'with its rate 100.00 the core judges 2000.00: taken at 30.00'
  );
});

test('lead r72: a save the database refuses is EXECUTION_ERROR; its text (the values in the statement) is not returned or stored', async (t) => {
  const SECRET = 'Lamp text that must stay out of the answer';
  const key = 'update-item-db-refused';
  let e: Any = null;
  await withUpdateBlocked(fyo, 'Item', 'Lamp', async () => {
    try {
      await keyed('update_item', key, { name: 'Lamp', description: SECRET });
    } catch (err) {
      e = err;
    }
  });
  t.deepEqual(
    [e?.code, e?.message],
    ['EXECUTION_ERROR', DATABASE_ERROR_MESSAGE],
    'the fixed message, not a field error'
  );
  t.notOk(
    JSON.stringify([e?.message, e?.details]).includes(SECRET) ||
      (await storedError(fyo, key)).includes(SECRET),
    'neither the answer nor the stored error carries the statement'
  );
  t.notEqual(
    await fyo.getValue('Item', 'Lamp', 'description'),
    SECRET,
    'nothing saved'
  );
});

test('verifier-2 r71 note 2: the core refusing the save is still a field error, in its words', async (t) => {
  let e: Any = null;
  await withSaveRefused(
    fyo,
    'Item',
    'a core refusal on save (test)',
    async () => {
      try {
        await write('update_item', { name: 'Lamp', description: 'Refused' });
      } catch (err) {
        e = err;
      }
    }
  );
  t.deepEqual(
    [e?.code, e?.details?.field, /a core refusal on save/.test(e?.message)],
    ['VALIDATION_ERROR', 'description', true],
    `on the field given (${e?.message})`
  );
  t.notEqual(
    await fyo.getValue('Item', 'Lamp', 'description'),
    'Refused',
    'nothing saved'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
