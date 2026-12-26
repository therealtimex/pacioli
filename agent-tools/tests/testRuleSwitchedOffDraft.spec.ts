/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 15: a sales draft whose price rule was switched off, or no longer
 * applies, goes on once it is updated, as its refusal says. Its rule stayed on
 * the draft before, so the update was refused too. Names and amounts are made
 * up.
 */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-rule-switched-off';
const DAY = '2026-03-02';
const S = 'SalesInvoice';
let seq = 0;

async function company() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Rule Off Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const tool = async (name: string, input: Record<string, unknown> = {}) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `rule-off-${++seq}-abcdefgh`,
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
  await tool('create_party', { name: 'Buyer', role: 'Customer' });
  const income = await leaf('Income');
  const expense = await leaf('Expense');
  await tool('update_accounting_settings', {
    enablePricingRule: true,
    enableDiscounting: true,
    discountAccount: expense,
  });
  const item = async (name: string) => {
    await tool('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
      tax: null,
    });
    return name;
  };
  const lines = (name: string, quantity: number) => ({
    party: 'Buyer',
    date: DAY,
    items: [{ item: name, quantity, rate: '100.00', tax: null }],
  });
  const draft = (name: string, quantity = 2) =>
    tool('create_draft_sales_invoice', lines(name, quantity));
  const update = (invoice: string, name: string, quantity = 2) =>
    tool('update_draft_invoice', {
      schemaName: S,
      name: invoice,
      ...lines(name, quantity),
    });
  const rule = async (
    name: string,
    discount: { kind: string; value: string },
    more: Any = {}
  ) =>
    (
      await tool('create_pricing_rule', {
        title: `Rule for ${name}`,
        items: [{ item: name }],
        discount,
        ...more,
      })
    ).name as string;
  const kept = async (invoice: string) =>
    (
      await fyo.db.getAllRaw('PricingRuleDetail', {
        fields: ['referenceName'],
        filters: { parent: invoice },
      })
    ).map((r) => r.referenceName);
  const ask = async (name: string) =>
    (await tool('request_approval', { schemaName: S, name, action: 'submit' }))
      .approval.id as string;
  const post = async (name: string) => {
    await decideApproval(
      fyo,
      await ask(name),
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    await tool('submit_document', { schemaName: S, name });
    const [row] = await fyo.db.getAllRaw(S, {
      fields: ['submitted', 'grandTotal'],
      filters: { name },
    });
    return [Boolean(row.submitted), Number(row.grandTotal)];
  };
  return { fyo, tool, item, draft, update, rule, kept, ask, post };
}
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => '',
    (e: Any) => String(e.message)
  );

test('a price rule is switched off while a draft waits', async (t) => {
  const c = await company();
  for (const [kind, value, total] of [
    ['percentage', '10', '180.00'],
    ['amount', '5', '190.00'],
    ['rate', '80', '160.00'],
  ]) {
    const name = await c.item(`By ${kind}`);
    const rule = await c.rule(name, { kind, value });
    const { name: invoice, grandTotal } = await c.draft(name);
    t.equal(grandTotal, total, kind);
    t.deepEqual(await c.kept(invoice), [rule]);
    await c.tool('update_pricing_rule', { name: rule, enabled: false });
    t.match(
      await refusal(c.ask(invoice)),
      /is disabled.*update_draft_invoice/,
      'the refusal names the way on'
    );
    const after = await c.update(invoice, name);
    t.equal(after.grandTotal, '200.00', 'and that way works');
    t.notOk(after.items[0].pricingRule);
    t.notOk(after.items[0].discount);
    t.deepEqual(await c.kept(invoice), [], 'no rule is left on the draft');
    const said = [{ item: name, pricingRule: rule }];
    t.deepEqual(after.pricingRulesRemoved, said, 'the answer names it');
    const again = await c.update(invoice, name);
    t.notOk('pricingRulesRemoved' in again, 'once');
    t.deepEqual(await c.post(invoice), [true, 200]);
  }
  await c.fyo.close();
});

test('a draft whose rule no longer applies, or another does', async (t) => {
  const c = await company();
  const many = await c.item('Many');
  const ten = await c.rule(
    many,
    { kind: 'percentage', value: '10' },
    { minQuantity: 10 }
  );
  const { name: fewer, grandTotal } = await c.draft(many, 10);
  t.equal(grandTotal, '900.00');
  t.equal((await c.update(fewer, many, 2)).grandTotal, '200.00', 'too few');
  t.deepEqual(await c.kept(fewer), []);
  const back = await c.update(fewer, many, 10);
  t.equal(back.grandTotal, '900.00', 'and back');
  t.notOk('pricingRulesRemoved' in back, 'nothing was taken off');
  t.deepEqual(await c.kept(fewer), [ten]);

  const second = await c.rule(
    many,
    { kind: 'percentage', value: '20' },
    { minQuantity: 10 }
  );
  await c.tool('update_pricing_rule', { name: ten, enabled: false });
  const other = await c.update(fewer, many, 10);
  t.equal(other.grandTotal, '800.00', 'the other');
  t.deepEqual(other.pricingRulesRemoved, [{ item: many, pricingRule: ten }]);
  const plain = await c.item('Plain');
  t.notOk('pricingRulesRemoved' in (await c.update(fewer, plain, 10)), 'gone');
  await c.update(fewer, many, 10);
  t.deepEqual(await c.kept(fewer), [second]);
  t.deepEqual(await c.post(fewer), [true, 800]);
  await c.fyo.close();
});

test('price rules are switched off for the whole company', async (t) => {
  const c = await company();
  const pricing = (on: boolean) =>
    c.tool('update_accounting_settings', { enablePricingRule: on });
  for (const [kind, value, total] of [
    ['percentage', '10', '180.00'],
    ['amount', '5', '190.00'],
    ['rate', '80', '160.00'],
  ]) {
    await pricing(true);
    const name = await c.item(`Off ${kind}`);
    const rule = await c.rule(name, { kind, value });
    const { name: changed } = await c.draft(name);
    const { name: left, grandTotal } = await c.draft(name);
    t.equal(grandTotal, total, kind);
    await pricing(false);
    const after = await c.update(changed, name, 3);
    t.equal(after.grandTotal, '300.00', 'an update goes through');
    t.notOk(after.items[0].pricingRule);
    t.notOk(after.items[0].discount);
    t.deepEqual(await c.kept(changed), [], 'no rule is left on it');
    t.deepEqual(after.pricingRulesRemoved, [{ item: name, pricingRule: rule }]);
    t.deepEqual(await c.kept(left), [rule], 'one that nobody updates keeps it');
    t.deepEqual(await c.post(left), [true, Number(total)], 'and its price');
    t.deepEqual(await c.post(changed), [true, 300]);
  }
  await pricing(true);
  const name = await c.item('On again');
  await c.rule(name, { kind: 'percentage', value: '10' });
  const { name: draft } = await c.draft(name);
  await pricing(false);
  await c.update(draft, name);
  await pricing(true);
  const back = await c.update(draft, name);
  t.equal(back.grandTotal, '180.00', 'switched on again: the rule is back');
  await c.fyo.close();
});
