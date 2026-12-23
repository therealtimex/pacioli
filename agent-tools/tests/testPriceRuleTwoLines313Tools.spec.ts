/**
 * Issue 313 through the agent's tools: a sale with one item on two lines, for
 * two cost centres. Each line has the item's price rule, up to posting, and a
 * draft that an older version left with the rule on one line only is not
 * approved or posted as it is. Names and amounts are made up.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { pricingDrift } from '../tools/pricingApply';

type Any = any;
const TOKEN = 'test-approver-token-two-lines-313';
const WHO = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const S = 'SalesInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const tool = async (name: string, input: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `twolines313-${++seq}-abcdefgh`,
      agentId: 'agent-1',
      reason: 'test',
      ...input,
    })
  ).result as Any;
const leaf = async (rootType: string) =>
  (
    await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType, isGroup: false } as Any,
      orderBy: 'name',
      order: 'asc',
    })
  )[0].name as string;

/** The lines of a sale: item and cost centre. */
const sale = async (lines: [string, string | null][]) =>
  (
    await tool('create_draft_sales_invoice', {
      party: 'Buyer',
      date: '2026-03-02',
      items: lines.map(([item, costCenter]) => ({
        item,
        quantity: 1,
        rate: '100.00',
        tax: null,
        ...(costCenter ? { costCenter } : {}),
      })),
    })
  ).name as string;
const stored = async (name: string) => {
  fyo.doc.removeFromCache(S, name);
  return (await fyo.doc.getDoc(S, name)) as Any;
};
const approve = async (name: string) => {
  const { approval } = await tool('request_approval', {
    schemaName: S,
    name,
    action: 'submit',
  });
  await decideApproval(fyo, approval.id, WHO, TOKEN);
};
const post = (name: string) => tool('submit_document', { schemaName: S, name });
const why = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return 'nothing refused it';
  } catch (error) {
    return (error as Error).message;
  }
};

test('313 tools: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Two Lines Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const [incomeAccount, expenseAccount] = [
    await leaf('Income'),
    await leaf('Expense'),
  ];
  await tool('create_party', { name: 'Buyer', role: 'Customer' });
  for (const name of ['Mug', 'Cup'])
    await tool('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount,
      expenseAccount,
      rate: '100.00',
      tax: null,
    });
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableDiscounting: true,
    enableCostCenters: true,
    discountAccount: expenseAccount,
  } as Any);
  for (const name of ['North', 'South'])
    await fyo.doc.getNewDoc('CostCenter', { name }).sync();
  for (const [item, kind, value] of [
    ['Mug', 'percentage', '10'],
    ['Cup', 'rate', '90'],
  ])
    await tool('create_pricing_rule', {
      title: `${item} for 90`,
      items: [{ item }],
      discount: { kind, value },
    });
  t.end();
});

const TWICE: Record<string, [string, string | null][]> = {
  'mug, mug': [
    ['Mug', null],
    ['Mug', 'North'],
  ],
  'mug, cup, mug': [
    ['Mug', null],
    ['Cup', null],
    ['Mug', 'North'],
  ],
  'cup, cup, mug, mug, mug': [
    ['Cup', null],
    ['Cup', 'North'],
    ['Mug', null],
    ['Mug', 'North'],
    ['Mug', 'South'],
  ],
};
for (const [what, lines] of Object.entries(TWICE))
  test(`313 tools: ${what} is drafted, approved and posted at 90 each`, async (t) => {
    const name = await sale(lines);
    const total = 90 * lines.length;
    const doc = await stored(name);
    t.equal(doc.grandTotal.float, total, 'the draft');
    t.deepEqual(await pricingDrift(fyo, doc), [], 'its pricing holds');
    await approve(name);
    await post(name);
    const after = await stored(name);
    t.deepEqual([after.submitted, after.grandTotal.float], [true, total]);
  });

// Nothing in it tells that a rule is missing, so it posts as it was approved.
test('313 tools: a draft an older version left without the rule', async (t) => {
  const before = async () => {
    const name = await sale(TWICE['mug, mug']);
    const doc = await stored(name);
    for (const row of doc.pricingRuleDetail)
      await fyo.db.delete('PricingRuleDetail', row.name);
    for (const row of doc.items)
      await fyo.db.update('SalesInvoiceItem', {
        name: row.name,
        itemDiscountPercent: 0,
        itemDiscountedTotal: fyo.pesa(0),
      } as Any);
    await fyo.db.update(S, {
      name,
      netTotal: fyo.pesa(200),
      grandTotal: fyo.pesa(200),
      baseGrandTotal: fyo.pesa(200),
      outstandingAmount: fyo.pesa(200),
    } as Any);
    return name;
  };
  const [kept, updated] = [await before(), await before()];
  t.deepEqual(await pricingDrift(fyo, await stored(kept)), [], 'it holds');
  await approve(kept);
  await post(kept);
  t.equal((await stored(kept)).grandTotal.float, 200, 'posted as approved');

  await tool('update_draft_invoice', {
    schemaName: S,
    name: updated,
    party: 'Buyer',
    date: '2026-03-02',
    items: TWICE['mug, mug'].map(([item, costCenter]) => ({
      item,
      quantity: 1,
      rate: '100.00',
      tax: null,
      ...(costCenter ? { costCenter } : {}),
    })),
  });
  t.equal((await stored(updated)).grandTotal.float, 180, 'updated: the rule');
});

test('313 tools: the rule is looked for on every line of its item', async (t) => {
  const name = await sale(TWICE['mug, mug']);
  await approve(name);
  const second = (await stored(name)).items[1].name as string;
  await fyo.db.update('SalesInvoiceItem', {
    name: second,
    itemDiscountPercent: 0,
  } as Any);
  const drift = await pricingDrift(fyo, await stored(name));
  t.equal(drift.length, 1, 'also on the second');
  t.match(drift[0], /on Mug is now percentage 10/);
  t.match(await why(() => approve(name)), /on Mug/, 'not approved');
  t.notEqual(await why(() => post(name)), 'nothing refused it', 'not posted');
  t.notOk((await stored(name)).submitted);
});

test('313 tools: cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
