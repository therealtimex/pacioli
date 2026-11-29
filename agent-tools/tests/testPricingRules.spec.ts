/**
 * #15 pricing rules and coupon codes, the managing part
 * (agent-tools/tools/pricingRules.ts). Drafts do not apply rules yet: the
 * snapshot naming the rule is the core's posting content (pending lead's
 * decision). The last test pins that a draft a rule would change is still
 * refused. Synthetic company (the test fixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-rules-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'rule-agent', reason: 'pricing rules test' };
let seq = 0;
const k = (label: string) => `rule-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k('bad'),
      ...who,
      ...input,
    });
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });

const fields = (err: Any) =>
  ((err.details?.issues ?? []) as { field: string }[]).map((i) => i.field);

let rule = '';
let couponRule = '';

test('masters', async (t) => {
  await write('create_party', { name: 'Rule Customer', role: 'Customer' });
  for (const [name, forSide] of [
    ['Consulting', 'Sales'],
    ['Workshop', 'Both'],
    ['Paper', 'Purchases'],
  ]) {
    await write('create_item', {
      name,
      for: forSide,
      itemType: 'Service',
      incomeAccount: 'Service',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  }
  t.pass('created');
});

test('create_pricing_rule: price discounts on sales items', async (t) => {
  const r = await write('create_pricing_rule', {
    title: '10% off consulting in Q4',
    items: [{ item: 'Consulting' }, { item: 'Workshop' }],
    discount: { kind: 'percentage', value: '10' },
    priority: 2,
    minQuantity: 5,
    validFrom: '2026-10-01',
    validTo: '2026-12-31',
  });
  rule = r.name;
  t.ok(/^PRLE-/.test(r.name), `named from the series: ${r.name}`);
  t.deepEqual(
    [
      r.title,
      r.enabled,
      r.items,
      r.discount,
      r.priority,
      r.couponOnly,
      r.minQuantity,
      r.validFrom,
      r.validTo,
    ],
    [
      '10% off consulting in Q4',
      true,
      [
        { item: 'Consulting', unit: 'Unit' },
        { item: 'Workshop', unit: 'Unit' },
      ],
      { kind: 'percentage', value: '10' },
      2,
      false,
      5,
      '2026-10-01',
      '2026-12-31',
    ],
    'as stored'
  );

  const c = await write('create_pricing_rule', {
    title: 'Workshop at 400 with a coupon',
    items: [{ item: 'Workshop' }],
    discount: { kind: 'rate', value: '400.00' },
    couponOnly: true,
  });
  couponRule = c.name;
  t.deepEqual(
    [c.discount, c.couponOnly],
    [{ kind: 'rate', value: '400.00' }, true],
    'a fixed rate, coupon-only'
  );

  const bad = await fails('create_pricing_rule', {
    title: 'Bad',
    items: [
      { item: 'Paper' },
      { item: 'Nothing' },
      { item: 'Consulting', unit: 'Crate' },
    ],
    discount: { kind: 'percentage', value: '150' },
    minQuantity: 10,
    maxQuantity: 5,
    minAmount: '100.00',
    maxAmount: '50.00',
    validFrom: '2026-12-31',
    validTo: '2026-01-01',
  });
  t.deepEqual(
    fields(bad),
    [
      'items[0].item',
      'items[1].item',
      'items[2].unit',
      'discount.value',
      'minQuantity',
      'minAmount',
      'validFrom',
    ],
    'a purchase item, an unknown item and unit, over 100%, min above max, dates reversed'
  );
  const zero = await fails('create_pricing_rule', {
    title: 'Zero',
    items: [{ item: 'Consulting' }],
    discount: { kind: 'amount', value: '0' },
  });
  t.deepEqual(fields(zero), ['discount.value'], 'a zero discount');
});

test('a rule is per stock unit: another unit is refused, never replaced', async (t) => {
  await write('create_unit', { name: 'Box', whole: true });
  await write('set_item_units', {
    item: 'Workshop',
    conversions: [{ unit: 'Box', factor: 12 }],
  });
  const box = await fails('create_pricing_rule', {
    title: '2.00 off per Box',
    items: [{ item: 'Workshop', unit: 'Box' }],
    discount: { kind: 'amount', value: '2.00' },
  });
  t.deepEqual(
    fields(box),
    ['items[0].unit'],
    'Box is refused on the line unit'
  );
  t.ok(
    /per Unit/.test(JSON.stringify(box.details)),
    'saying to give it per the stock unit'
  );
  const hour = await fails('create_pricing_rule', {
    title: 'per Hour',
    items: [{ item: 'Consulting', unit: 'Hour' }],
    discount: { kind: 'amount', value: '1.00' },
  });
  t.deepEqual(
    fields(hour),
    ['items[0].unit'],
    'a unit the item does not convert to, too'
  );
  const unit = await write('create_pricing_rule', {
    title: '2.00 off per Unit',
    items: [{ item: 'Workshop', unit: 'Unit' }],
    discount: { kind: 'amount', value: '2.00' },
    priority: 3,
  });
  t.deepEqual(
    unit.items,
    [{ item: 'Workshop', unit: 'Unit' }],
    'the stock unit itself is fine'
  );
  await write('update_pricing_rule', { name: unit.name, enabled: false });
});

test('update_pricing_rule: fields left out stay', async (t) => {
  const out = await write('update_pricing_rule', {
    name: rule,
    discount: { kind: 'amount', value: '25.00' },
    validTo: '2027-01-31',
  });
  t.deepEqual(
    out.before.discount,
    { kind: 'percentage', value: '10' },
    'before'
  );
  t.deepEqual(
    [
      out.discount,
      out.validTo,
      out.validFrom,
      out.minQuantity,
      out.items.length,
    ],
    [{ kind: 'amount', value: '25.00' }, '2027-01-31', '2026-10-01', 5, 2],
    'after: discount and end changed, the rest kept'
  );
  const reversed = await fails('update_pricing_rule', {
    name: rule,
    validTo: '2026-09-01',
  });
  t.deepEqual(
    fields(reversed),
    ['validFrom'],
    'checked against the stored start'
  );
  const off = await write('update_pricing_rule', {
    name: rule,
    enabled: false,
  });
  t.equal(off.enabled, false, 'disabled');
  await write('update_pricing_rule', { name: rule, enabled: true });
});

test('coupon codes', async (t) => {
  const c = await write('create_coupon_code', {
    code: 'WORKSHOP400',
    name: 'Workshop launch',
    pricingRule: couponRule,
    validFrom: '2026-10-01',
    validTo: '2026-11-30',
    maximumUse: 3,
  });
  t.deepEqual(
    [c.code, c.pricingRule, c.maximumUse, c.used, c.remaining, c.enabled],
    ['WORKSHOP400', couponRule, 3, 0, 3, true],
    'a coupon with a use limit'
  );
  t.equal(
    (
      await fails('create_coupon_code', {
        code: 'WORKSHOP400',
        name: 'again',
        pricingRule: couponRule,
        validFrom: '2026-10-01',
        validTo: '2026-11-30',
      })
    ).code,
    'CONFLICT',
    'a code taken'
  );
  const notCoupon = await fails('create_coupon_code', {
    code: 'NOPE',
    name: 'Not coupon-only',
    pricingRule: rule,
    validFrom: '2026-10-01',
    validTo: '2026-09-01',
  });
  t.deepEqual(
    fields(notCoupon),
    ['pricingRule', 'validFrom'],
    'a rule that is not coupon-only, dates reversed'
  );

  const lower = await fails('create_coupon_code', {
    code: 'workshop400',
    name: 'lower case',
    pricingRule: couponRule,
    validFrom: '2026-10-01',
    validTo: '2026-11-30',
  });
  t.deepEqual(
    [lower.code, lower.details.field, lower.details.existing],
    ['CONFLICT', 'code', 'WORKSHOP400'],
    'a code equal ignoring case is taken'
  );
  const unlink = await fails('update_pricing_rule', {
    name: couponRule,
    couponOnly: false,
  });
  t.deepEqual(
    fields(unlink),
    ['couponOnly'],
    'a rule a coupon names stays coupon-only'
  );

  const upd = await write('update_coupon_code', {
    code: 'WORKSHOP400',
    maximumUse: 0,
    validTo: '2026-12-31',
  });
  t.deepEqual(
    [upd.maximumUse, upd.remaining, upd.validTo],
    [null, null, '2026-12-31'],
    'no limit, a later end'
  );
  const early = await fails('update_coupon_code', {
    code: 'WORKSHOP400',
    validTo: '2026-09-30',
  });
  t.deepEqual(fields(early), ['validTo'], 'not before its start');
  await write('update_coupon_code', { code: 'WORKSHOP400', enabled: false });
  t.equal(
    (await run('list_coupon_codes', {})).count,
    0,
    'a disabled code is left out'
  );
  t.equal(
    (await run('list_coupon_codes', { includeDisabled: true })).count,
    1,
    'unless asked'
  );
  const r = await run('get_pricing_rule', { name: couponRule });
  t.deepEqual(r.coupons, ['WORKSHOP400'], 'the rule lists its coupons');
});

test('list_pricing_rules and the views', async (t) => {
  const all = await run('list_pricing_rules', {});
  t.equal(all.count, 2, 'both rules');
  const consulting = await run('list_pricing_rules', { item: 'Consulting' });
  t.deepEqual(
    consulting.pricingRules.map((r: Any) => r.name),
    [rule],
    'filter by item'
  );
  const view = (route: Any, query = {}) =>
    handleViewRequest(
      {
        method: 'GET',
        route,
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const rules = await view('pricing-rules', { item: 'Workshop' });
  t.equal(rules.status, 200, '/api/view/pricing-rules');
  t.equal(rules.payload.pricingRules.count, 2, 'both name Workshop');
  const coupons = await view('coupon-codes', { includeDisabled: 'true' });
  t.equal(
    coupons.payload.couponCodes.couponCodes[0].code,
    'WORKSHOP400',
    '/api/view/coupon-codes'
  );
});

test('a discount rule while discounts are off: the draft is refused, naming the line', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enablePricingRule', true);
  const err = await fails('create_draft_sales_invoice', {
    party: 'Rule Customer',
    date: '2026-10-15',
    items: [{ item: 'Consulting', quantity: 6, rate: '100.00', tax: null }],
  });
  t.equal(err.code, 'VALIDATION_ERROR', 'refused');
  t.deepEqual(fields(err), ['items[0]'], 'on the line');
  t.ok(
    /enableDiscounting/.test(JSON.stringify(err.details)),
    'saying discounts must be on (#15 draft side: testPricingDrafts)'
  );
  await settings.setAndSync('enablePricingRule', false);
  const plain = await write('create_draft_sales_invoice', {
    party: 'Rule Customer',
    date: '2026-10-15',
    items: [{ item: 'Consulting', quantity: 6, rate: '100.00', tax: null }],
  });
  t.equal(
    plain.netTotal,
    '600.00',
    'with the core setting off (the default), drafts are as stated'
  );
});

closeTestFyo(fyo, __filename);
