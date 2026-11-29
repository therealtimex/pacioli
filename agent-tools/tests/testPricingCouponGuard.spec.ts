/**
 * #15 (lead's agent-task team-2ff3a3cb): the core can apply a coupon-only
 * pricing rule to a draft that carries none of its coupon codes. That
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
  for (const name of ['W1', 'W2', 'W3', 'W4']) {
    await write('create_item', {
      name,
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
  // verifier-2 r42: W4's coupon rule is created first, so the core lists it
  // first; it needs an amount of 1000.00. A plain 10% rule shares W4.
  await rule('B4', 'W4', {
    discount: { kind: 'rate', value: '50.00' },
    couponOnly: true,
    priority: 1,
    minAmount: '1000.00',
  });
  await rule('A4', 'W4', {
    discount: { kind: 'percentage', value: '10' },
    priority: 5,
  });
  await coupon('GB4', rules.B4);
  t.pass('ready');
});

const line = (item: string, quantity = 1) => ({
  party: 'Guard Customer',
  date: '2026-06-01',
  items: [{ item, quantity, rate: '100.00', tax: null }],
});

test('W1, no coupon: the core applies coupon-only B1; the tools refuse it on the line', async (t) => {
  const err = await fails('create_draft_sales_invoice', line('W1'));
  t.equal(err.code, 'VALIDATION_ERROR', 'refused');
  t.ok(
    issues(err).some(
      (i) =>
        i.field === 'items[0]' &&
        i.message.includes(
          `pricing rule ${rules.B1} on W1 applies only with a coupon code`
        )
    ),
    `on items[0], naming the rule (${JSON.stringify(issues(err))})`
  );
  t.equal(
    (await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })).length,
    0,
    'nothing saved'
  );
});

test('W1 WITH its code GB1: the core drops the code; the tools say so, not "none of its codes"', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    ...line('W1'),
    coupons: ['GB1'],
  });
  const byField = Object.fromEntries(
    issues(err).map((i) => [i.field, i.message])
  );
  t.ok(
    String(byField['coupons[0]']).startsWith(
      `the core did not take coupon GB1: its rule ${rules.B1} shares W1 with another pricing rule`
    ),
    `coupons[0]: the dropped code, the defect and the workaround (${String(
      byField['coupons[0]']
    )})`
  );
  t.ok(
    String(byField['items[0]']).startsWith(
      'the core did not take coupon GB1 for W1'
    ),
    `items[0]: the rule applied without the code it was given (${String(
      byField['items[0]']
    )})`
  );
  t.notOk(
    JSON.stringify(issues(err)).includes('none of its codes'),
    'never "none of its codes is on this draft" when the code was sent'
  );
  const messages = issues(err).map((i) => i.message);
  t.equal(
    new Set(messages).size,
    messages.length,
    'each sentence once (verifier-2 r42 note 1)'
  );
  t.ok(
    issues(err).every((i) =>
      i.message.includes('give the coupon rule an item of its own')
    ),
    'each gives the workaround'
  );
});

test('W4: the coupon rule listed first, its amount not met: the usual reasons, not the defect', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    ...line('W4'),
    coupons: ['GB4'],
  });
  const byField = Object.fromEntries(
    issues(err).map((i) => [i.field, i.message])
  );
  t.equal(
    byField['coupons[0]'],
    "coupon GB4 does not apply to this draft (its rule's items, its dates or amounts, or its use limit)",
    `coupons[0]: the usual reasons (${String(byField['coupons[0]'])})`
  );
  t.notOk(
    JSON.stringify(issues(err)).includes('known core defect'),
    'no defect wording: its rule is listed first'
  );
  const met = await write('create_draft_sales_invoice', {
    ...line('W4', 20),
    coupons: ['GB4'],
  });
  t.deepEqual(
    [met.coupons, met.items[0].pricingRule],
    [['GB4'], rules.A4],
    'with 2000.00 the same code is taken (the amount was the reason); A4, priority 5, wins the line'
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

test('a W1 draft made in the core (no tool), approved, then submitted: refused as drift', async (t) => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Guard Customer',
    account: 'Debtors',
    date: '2026-06-02',
  });
  await doc.append('items', { item: 'W1', quantity: 1, rate: fyo.pesa(100) });
  await doc.sync();
  t.equal(
    ((doc.pricingRuleDetail as Any[]) ?? [])[0]?.referenceName,
    rules.B1,
    'the core applied B1 with no coupon (the defect)'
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
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: doc.name,
  });
  t.equal(stale.code, 'APPROVAL_STALE', 'submit_document: refused');
  t.ok(
    (stale.details?.pricingDrift ?? []).some((d: string) =>
      d.includes(
        `pricing rule ${rules.B1} on W1 applies only with a coupon code`
      )
    ),
    'saying why'
  );
  t.equal(
    await fyo.getValue('SalesInvoice', doc.name!, 'submitted'),
    false,
    'not posted'
  );
});

closeTestFyo(fyo, __filename);
