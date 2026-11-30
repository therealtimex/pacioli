/**
 * #15 (lead's agent-task team-2ff3a3cb): the core could apply a coupon-only
 * pricing rule to a draft that carries none of its coupon codes (fixed by
 * core-dev-2, lead core2-task r8 add: the two defect cases below now pin
 * the fixed behaviour; the tools' guard stays as the backstop: verifier-2's
 * r25 found one more route, a coupon-only rule whose own rate took the line
 * under its minimum, which the guard refused and the core now closes). That
 * happens when another rule covers the item with a higher priority but fails
 * its conditions: Invoice.getPricingRule checks coupons only when the top
 * rule is coupon-based. The defect is inherited from Frappe Books and
 * reported to core-dev-2 (team/agent-dev/core-coupon-next-to-rule.spec.ts).
 * The draft tools refuse such a line at drafting, and the posting paths
 * treat it as drift before posting. Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-coupon-guard-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const who = { agentId: 'guard-agent', reason: 'coupon guard test' };
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `guard-${tool}-${++seq}`,
      ...who,
      ...input,
    })
  ).result as Any;
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const issues = (err: Any) =>
  (err.details?.issues ?? []) as { field: string; message: string }[];

const rules: Record<string, string> = {};

test('setup: W1 with rule A (from 10, priority 5) then coupon rule B; W3 with B3 alone', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'Guard Customer', role: 'Customer' });
  for (const name of [
    'W1',
    'W2',
    'W3',
    'W4',
    'W5',
    'W6',
    'W7',
    'W8',
    'W9',
    'W10',
  ]) {
    await write('create_item', {
      name,
      // W4 has a list price: a rule's limits are judged on the item's rate
      // before any rule, which an item without one cannot give once a rate
      // rule has replaced the line's.
      ...(['W4', 'W5', 'W7'].includes(name) ? { rate: '100.00' } : {}),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Service',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  }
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
  const rule = async (
    key: string,
    item: string,
    extra: Record<string, unknown>
  ) => {
    rules[key] = (
      await write('create_pricing_rule', {
        title: `${key} on ${item}`,
        items: [{ item }],
        ...extra,
      })
    ).name;
  };
  const coupon = (code: string, pricingRule: string) =>
    write('create_coupon_code', {
      code,
      name: code,
      pricingRule,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      maximumUse: 10,
    });
  await rule('A1', 'W1', {
    discount: { kind: 'percentage', value: '10' },
    priority: 5,
    minQuantity: 10,
  });
  await rule('B1', 'W1', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 1,
  });
  await coupon('GB1', rules.B1);
  await rule('B2', 'W2', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 1,
  });
  await rule('A2', 'W2', {
    discount: { kind: 'percentage', value: '10' },
    priority: 5,
    minQuantity: 10,
  });
  await coupon('GB2', rules.B2);
  await rule('B3', 'W3', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 1,
  });
  await coupon('GB3', rules.B3);
  // W4 (verifier-2 r25, X8): coupon-only B4 at rate 30 from an amount of
  // 1,000, next to A4 (10 %).
  await rule('B4', 'W4', {
    discount: { kind: 'rate', value: '30.00' },
    couponOnly: true,
    priority: 5,
    minAmount: '1000.00',
  });
  await rule('A4', 'W4', {
    discount: { kind: 'percentage', value: '10' },
    priority: 1,
  });
  await coupon('GB4', rules.B4);
  // W5 (verifier-2 r42/r44): the coupon rule (priority 5) needing 1000.00,
  // and a plain 10% rule (priority 1) on W5.
  await rule('B5', 'W5', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 5,
    minAmount: '1000.00',
  });
  await rule('A5', 'W5', {
    discount: { kind: 'percentage', value: '10' },
    priority: 1,
  });
  await coupon('GB5', rules.B5);
  // W6 (lead's item 4): an item with no rate of its own; a coupon rule at
  // rate 30 needing 1000.00.
  await rule('B6', 'W6', {
    discount: { kind: 'rate', value: '30.00' },
    couponOnly: true,
    priority: 1,
    minAmount: '1000.00',
  });
  await coupon('GB6', rules.B6);
  // W7 (verifier-2 r44, XEXP11): a plain rule listed first (out of its
  // dates), then the coupon rule; its code runs to 03-31.
  await rule('A7', 'W7', {
    discount: { kind: 'percentage', value: '10' },
    priority: 5,
    validFrom: '2025-01-01',
    validTo: '2025-12-31',
  });
  await rule('B7', 'W7', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 1,
  });
  await write('create_coupon_code', {
    code: 'GX7',
    name: 'GX7',
    pricingRule: rules.B7,
    validFrom: '2026-01-01',
    validTo: '2026-03-31',
    maximumUse: 10,
  });
  // W8 (verifier-2 r48, X5): no rate of its own; a coupon rule at rate 30
  // needing 500.00, met both as stated and at its rate; the code runs to
  // 03-31. W9: no rate, under no rule.
  await rule('B8', 'W8', {
    discount: { kind: 'rate', value: '30.00' },
    couponOnly: true,
    priority: 1,
    minAmount: '500.00',
  });
  await write('create_coupon_code', {
    code: 'GX8',
    name: 'GX8',
    pricingRule: rules.B8,
    validFrom: '2026-01-01',
    validTo: '2026-03-31',
    maximumUse: 10,
  });
  // W10 (verifier-2 r49, X8): no rate of its own; a coupon rule at rate 30
  // needing 1000.00; a price list with W10 at 40.
  await rule('B10', 'W10', {
    discount: { kind: 'rate', value: '30.00' },
    couponOnly: true,
    priority: 1,
    minAmount: '1000.00',
  });
  await coupon('GB10', rules.B10);
  await write('create_price_list', {
    name: 'Guard List40',
    for: 'Sales',
    prices: [{ item: 'W10', rate: '40.00' }],
  });
  t.pass('ready');
});

const line = (item: string, quantity = 1) => ({
  party: 'Guard Customer',
  date: '2026-06-01',
  items: [{ item, quantity, rate: '100.00', tax: null }],
});

test('W1, no coupon: since the core fix the core applies no rule (B1 is coupon-only); the draft saves', async (t) => {
  // #15 (lead core2-task r8 add): a coupon-only rule is a candidate only
  // with one of its codes on the invoice, so the defect this guard caught
  // no longer happens; the guard stays as the backstop.
  const inv = await write('create_draft_sales_invoice', line('W1'));
  t.deepEqual(
    [inv.items[0].pricingRule ?? null, inv.items[0].rate],
    [null, '100.00'],
    'no rule, rate 100'
  );
});

test('W1 WITH its code GB1: the fixed core takes the code; B1 applies', async (t) => {
  // Since core-dev-2's #15 fix a valid code is not refused for its rule's
  // place (B1 is listed after A1).
  const inv = await write('create_draft_sales_invoice', {
    ...line('W1'),
    coupons: ['GB1'],
  });
  t.deepEqual(
    [inv.coupons, inv.items[0].pricingRule, inv.items[0].rate],
    [['GB1'], rules.B1, '50.00'],
    'GB1 kept, B1 at 50.00'
  );
});

test('W5: the coupon rule listed first, its amount not met: the usual reasons', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    ...line('W5'),
    coupons: ['GB5'],
  });
  const byField = Object.fromEntries(
    issues(err).map((i) => [i.field, i.message])
  );
  t.equal(
    byField['coupons[0]'],
    "coupon GB5 does not apply to this draft (its rule's items, its dates or amounts, or its use limit)",
    `coupons[0]: the usual reasons (${String(byField['coupons[0]'])})`
  );
  t.notOk(
    JSON.stringify(issues(err)).includes('known core defect'),
    'no defect wording (gone with the core fix)'
  );
  const met = await write('create_draft_sales_invoice', {
    ...line('W5', 20),
    coupons: ['GB5'],
  });
  t.deepEqual(
    [met.coupons, met.items[0].pricingRule, met.items[0].rate],
    [['GB5'], rules.B5, '50.00'],
    'at 2000.00 the same code is taken and B5 applies: the amount was the reason'
  );
});

const couponMessage = (err: Any) =>
  String(issues(err).find((i) => i.field === 'coupons[0]')?.message);

test("W6: no rate of its own; met as stated, short at the rule's rate: the refusal says why", async (t) => {
  const msg = couponMessage(
    await fails('create_draft_sales_invoice', {
      ...line('W6', 20),
      coupons: ['GB6'],
    })
  );
  t.ok(
    msg.includes('item W6 has no rate of its own') &&
      msg.includes(
        '(600.00, under its minimum 1000.00), not on 2000.00 as stated'
      ) &&
      msg.includes('a new item can be created with one (create_item rate)'),
    `coupons[0]: both amounts, and a remedy the tools have (${msg})`
  );
  t.notOk(msg.includes('give the item a rate'), 'no remedy the tools lack');
});

test('verifier-2 r48: no hint where the amount was not the reason', async (t) => {
  // X4: 5 at 100 is 500.00, short of 1000.00 as stated too.
  const short = couponMessage(
    await fails('create_draft_sales_invoice', {
      ...line('W6', 5),
      coupons: ['GB6'],
    })
  );
  t.equal(
    short,
    "coupon GB6 does not apply to this draft (its rule's items, its dates or amounts, or its use limit)",
    `X4, short as stated: the usual reasons only (${short})`
  );
  // X5: 20 meets 500.00 as stated (2000.00) and at the rule's rate (600.00);
  // on 06-01 the code is out of its dates.
  const dates = couponMessage(
    await fails('create_draft_sales_invoice', {
      ...line('W8', 20),
      coupons: ['GX8'],
    })
  );
  t.ok(
    /dates/.test(dates) && !dates.includes('no rate of its own'),
    `X5, out of its dates: no hint (${dates})`
  );
  const taken = await write('create_draft_sales_invoice', {
    ...line('W8', 20),
    date: '2026-03-01',
    coupons: ['GX8'],
  });
  t.deepEqual(
    [taken.coupons, taken.items[0].pricingRule, taken.items[0].rate],
    [['GX8'], rules.B8, '30.00'],
    'X5 on 03-01: taken at 30.00'
  );
  // The hint names only an item the coupon's rule covers: W9 (no rate, 20
  // at 100) is beside W6, whose 5 are short as stated.
  const beside = couponMessage(
    await fails('create_draft_sales_invoice', {
      party: 'Guard Customer',
      date: '2026-06-01',
      items: [
        { item: 'W9', quantity: 20, rate: '100.00', tax: null },
        { item: 'W6', quantity: 5, rate: '100.00', tax: null },
      ],
      coupons: ['GB6'],
    })
  );
  t.notOk(
    beside.includes('no rate of its own'),
    `an item the rule doesn't cover is never named (${beside})`
  );
});

test("X8 (verifier-2 r49): the core's price list on: it judges on the list's rate, so no hint", async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enablePriceList', true);
  try {
    // Stated 20 × 100 = 2000.00; the core judges 20 × 40 = 800.00 < 1000.00.
    const msg = couponMessage(
      await fails('create_draft_sales_invoice', {
        ...line('W10', 20),
        priceList: 'Guard List40',
        coupons: ['GB10'],
      })
    );
    t.equal(
      msg,
      "coupon GB10 does not apply to this draft (its rule's items, its dates or amounts, or its use limit)",
      `refused with the usual reasons, no item-rate hint (${msg})`
    );
  } finally {
    await settings.setAndSync('enablePriceList', false);
  }
});

test('W7 (verifier-2 XEXP11): an expired code on a rule listed second: refused for its dates, taken in them', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    ...line('W7'),
    coupons: ['GX7'],
  });
  const text = JSON.stringify(issues(err));
  t.ok(
    /dates/.test(text) && !/known core defect|first rule listed/.test(text),
    `the reason is the date (${text})`
  );
  const inDates = await write('create_draft_sales_invoice', {
    ...line('W7'),
    date: '2026-03-01',
    coupons: ['GX7'],
  });
  t.deepEqual(
    [inDates.coupons, inDates.items[0].pricingRule],
    [['GX7'], rules.B7],
    'on 03-01 the same code is taken'
  );
});

test('controls: a coupon rule with its code, alone (W3) or created before the other rule (W2), applies', async (t) => {
  for (const [item, code, rule] of [
    ['W3', 'GB3', 'B3'],
    ['W2', 'GB2', 'B2'],
  ]) {
    const inv = await write('create_draft_sales_invoice', {
      ...line(item),
      coupons: [code],
    });
    t.deepEqual(
      [inv.items[0].pricingRule, inv.items[0].rate, inv.coupons],
      [rules[rule], '50.00', [code]],
      `${item} with ${code}: ${rule} applies`
    );
  }
  const plain = await write('create_draft_sales_invoice', line('W1', 10));
  t.deepEqual(
    [plain.items[0].pricingRule, plain.items[0].discount],
    [rules.A1, { percent: 10 }],
    'W1 at 10: A1 meets its minimum and applies, no coupon needed'
  );
});

test('W4 (verifier-2 r25, X8): 20 at 100 with GB4 takes B4 and keeps the code, though B4 makes the line 600', async (t) => {
  // The core and these checks judge B4's minimum on the item's amount
  // before any rule (pricingRuleBasis), 2,000; the line's 600 after B4's own
  // rate dropped the code and the guard refused the draft.
  const inv = await write('create_draft_sales_invoice', {
    ...line('W4', 20),
    coupons: ['GB4'],
  });
  t.deepEqual(
    [inv.items[0].pricingRule, inv.items[0].rate, inv.coupons],
    [rules.B4, '30.00', ['GB4']],
    'B4, rate 30, GB4 kept'
  );
});

test('a W1 draft made in the core (no tool): no rule applied, so nothing drifts; approved, it posts', async (t) => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Guard Customer',
    account: 'Debtors',
    date: '2026-06-02',
  });
  await doc.append('items', { item: 'W1', quantity: 1, rate: fyo.pesa(100) });
  await doc.sync();
  t.deepEqual(
    (doc.pricingRuleDetail as Any[]) ?? [],
    [],
    'the core applies no rule without the coupon (fixed)'
  );
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: doc.name,
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'approved');
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: doc.name,
  });
  t.equal(
    await fyo.getValue('SalesInvoice', doc.name!, 'submitted'),
    true,
    'posted'
  );
});

closeTestFyo(fyo, __filename);
