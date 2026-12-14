/**
 * #15, the draft side: with the core's pricing switches on, sales drafts get
 * the pricing rules and coupons the core applies; the tools check and report
 * them per line, the approval snapshot signs them (shape 3), the posted
 * totals match, and a rule or coupon changed after approval makes the draft
 * stale. Synthetic company (the test fixture, India).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { getApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { describeBatch, getBatch } from '../batches';

const APPROVER_TOKEN = 'test-approver-token-pricing-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'pricing-agent', reason: 'pricing drafts test' };
let seq = 0;
const k = (label: string) => `pd-${label}-${++seq}`;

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

async function approve(name: string) {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'prices checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return req.approval.id as string;
}

const draft = (items: Any[], extra: Record<string, unknown> = {}) =>
  write('create_draft_sales_invoice', {
    party: 'Pricing Customer',
    date: '2026-10-05',
    items,
    ...extra,
  });
const line = (item: string, quantity = 3, rate = '100.00') => ({
  item,
  quantity,
  rate,
  tax: null,
});

const rules: Record<string, string> = {};
let discountAccount = '';

test('masters, rules, a coupon; the pricing switches through the tools', async (t) => {
  await write('create_party', { name: 'Pricing Customer', role: 'Customer' });
  for (const name of ['Rated', 'Pct', 'Amt', 'Coup', 'Plain']) {
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Service',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
  }
  rules.rate = (
    await write('create_pricing_rule', {
      title: 'Rated at 80',
      items: [{ item: 'Rated' }],
      discount: { kind: 'rate', value: '80.00' },
    })
  ).name;
  rules.pct = (
    await write('create_pricing_rule', {
      title: '10% off Pct',
      items: [{ item: 'Pct' }],
      discount: { kind: 'percentage', value: '10' },
    })
  ).name;
  rules.amt = (
    await write('create_pricing_rule', {
      title: '5.00 off an Amt line',
      items: [{ item: 'Amt' }],
      discount: { kind: 'amount', value: '5.00' },
    })
  ).name;
  rules.coup = (
    await write('create_pricing_rule', {
      title: 'Coup at 50 with a coupon',
      items: [{ item: 'Coup' }],
      discount: { kind: 'rate', value: '50.00' },
      couponOnly: true,
    })
  ).name;
  await write('create_coupon_code', {
    code: 'COUP50',
    name: 'Coup at 50',
    pricingRule: rules.coup,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    maximumUse: 2,
  });

  const off = await fails('create_draft_sales_invoice', {
    party: 'Pricing Customer',
    date: '2026-10-05',
    items: [line('Coup')],
    coupons: ['COUP50'],
  });
  t.deepEqual(fields(off), ['coupons'], 'a coupon while the switches are off');

  discountAccount = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as Any[]
  )[0].name;
  const out = await write('update_accounting_settings', {
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount,
  });
  t.deepEqual(
    [
      out.after.enablePricingRule,
      out.after.enableCouponCode,
      out.after.enableDiscounting,
      out.after.discountAccount,
    ],
    [true, true, true, discountAccount],
    'switched on, with a discount account'
  );
  const income = await fails('update_accounting_settings', {
    discountAccount: 'Debtors',
  });
  t.deepEqual(
    fields(income),
    ['discountAccount'],
    'a receivable is not a discount account'
  );
});

let invoice = '';

test('the core applies the rules; the tools report each line', async (t) => {
  const inv = await draft([
    line('Rated'),
    line('Pct'),
    line('Amt'),
    line('Plain'),
  ]);
  invoice = inv.name;
  t.deepEqual(
    inv.items.map((l: Any) => [
      l.item,
      l.rate,
      l.amount,
      l.pricingRule ?? null,
      l.discount ?? null,
    ]),
    [
      ['Rated', '80.00', '240.00', rules.rate, null],
      ['Pct', '100.00', '300.00', rules.pct, { percent: 10 }],
      ['Amt', '100.00', '300.00', rules.amt, { amount: '5.00', perUnit: true }], // 5.00 per unit: 15.00 off (task rd2: said)
      ['Plain', '100.00', '300.00', null, null],
    ],
    'rate set, 10% off, 5.00 off per unit, a line without a rule'
  );
  t.deepEqual(
    inv.rates.map((r: Any) => [
      r.item,
      r.rate,
      r.source,
      r.statedRate ?? null,
      r.pricingRule,
    ]),
    [
      ['Rated', '80.00', 'pricingRule', '100.00', rules.rate],
      ['Pct', '100.00', 'stated', null, rules.pct],
      ['Amt', '100.00', 'stated', null, rules.amt],
      ['Plain', '100.00', 'stated', null, null],
    ],
    'rates: which rule, and the stated rate a rate rule replaced'
  );
  t.equal(inv.grandTotal, '1095.00', '240 + 270 + 285 + 300');
});

test('coupons: applied, refused when unknown or not applying, nothing saved', async (t) => {
  const withCoupon = await draft([line('Coup')], { coupons: ['COUP50'] });
  t.deepEqual(
    [
      withCoupon.items[0].rate,
      withCoupon.items[0].pricingRule,
      withCoupon.coupons,
    ],
    ['50.00', rules.coup, ['COUP50']],
    'the coupon-only rule applies with its code'
  );
  const without = await draft([line('Coup')]);
  t.deepEqual(
    [without.items[0].rate, without.items[0].pricingRule ?? null],
    ['100.00', null],
    'and not without it'
  );
  const unknown = await fails('create_draft_sales_invoice', {
    party: 'Pricing Customer',
    date: '2026-10-05',
    items: [line('Coup')],
    coupons: ['NOPE'],
  });
  t.deepEqual(fields(unknown), ['coupons[0]'], 'an unknown code');
  const before = (
    (await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })) as Any[]
  ).length;
  const late = await fails('create_draft_sales_invoice', {
    party: 'Pricing Customer',
    date: '2027-02-01',
    items: [line('Coup')],
    coupons: ['COUP50'],
  });
  t.deepEqual(
    fields(late),
    ['coupons[0]'],
    'a code out of its dates is not applied: refused'
  );
  t.equal(
    ((await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })) as Any[])
      .length,
    before,
    'nothing saved'
  );
});

test('the snapshot signs the rule per line and the coupons; the posted totals match', async (t) => {
  const id = await approve(invoice);
  const approval = await getApproval(fyo, id);
  const lines = (approval!.snapshot.items as Any[]).map((l) => [
    l.item,
    l.pricingRule,
  ]);
  t.deepEqual(
    lines,
    [
      ['Rated', rules.rate],
      ['Pct', rules.pct],
      ['Amt', rules.amt],
      ['Plain', null],
    ],
    'pricingRule per line in the signed snapshot'
  );
  t.deepEqual(approval!.snapshot.coupons, [], 'coupons signed (none here)');
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  t.equal(posted.grandTotal, '1095.00', 'posted at the approved total');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: invoice, reverted: false },
  })) as Any[];
  const sum = (f: (r: Any) => boolean, side: 'debit' | 'credit') =>
    rows.filter(f).reduce((m, r) => m.add(fyo.pesa(r[side])), fyo.pesa(0))
      .float;
  t.equal(
    sum((r) => r.account === 'Debtors', 'debit'),
    1095,
    'Debtors debited 1095.00'
  );
  t.equal(
    sum((r) => r.account === discountAccount, 'debit'),
    45,
    'the discounts, 30 + 15, to the discount account'
  );
  t.equal(
    sum(() => true, 'debit'),
    sum(() => true, 'credit'),
    'balanced'
  );
});

test('a rule changed after approval: stale, then re-applied and approved again', async (t) => {
  const inv = await draft([line('Pct')]);
  await approve(inv.name);
  await write('update_pricing_rule', {
    name: rules.pct,
    discount: { kind: 'percentage', value: '20' },
  });
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(stale.code, 'APPROVAL_STALE', 'stale');
  t.ok(
    stale.details.pricingDrift.some((d: string) => d.includes(rules.pct)),
    'naming the rule'
  );
  const raw = (await fyo.db.get('SalesInvoice', inv.name, [
    'submitted',
  ])) as Any;
  t.notOk(raw.submitted, 'nothing posted');

  const re = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: inv.name,
    party: 'Pricing Customer',
    date: '2026-10-05',
    items: [line('Pct')],
  });
  t.deepEqual(
    [re.items[0].discount, re.approvalsInvalidated.length],
    [{ percent: 20 }, 1],
    're-applied at 20%; the old approval is invalidated'
  );
  await approve(inv.name);
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(posted.grandTotal, '240.00', 'posted at 20% off');
});

test('a coupon disabled after approval: stale; a used-up coupon too', async (t) => {
  const inv = await draft([line('Coup')], { coupons: ['COUP50'] });
  await approve(inv.name);
  await write('update_coupon_code', { code: 'COUP50', enabled: false });
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(stale.code, 'APPROVAL_STALE', 'stale');
  t.ok(
    stale.details.pricingDrift.some((d: string) =>
      /COUP50 is disabled/.test(d)
    ),
    'naming the coupon'
  );
  await write('update_coupon_code', { code: 'COUP50', enabled: true });
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  t.equal(
    posted.grandTotal,
    '150.00',
    'enabled again, the approval holds and it posts'
  );
  t.equal(
    (await run('list_coupon_codes', {})).couponCodes[0].used,
    1,
    'the core counted the use'
  );
});

test('the approval UI posts under the same pricing check: a one-use coupon twice', async (t) => {
  await write('create_coupon_code', {
    code: 'UIONCE',
    name: 'One use',
    pricingRule: rules.coup,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    maximumUse: 1,
  });
  const ui = (route: Any, body: unknown) =>
    handleApprovalsRequest(
      {
        method: 'POST',
        ...route,
        query: {},
        body,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const ids: string[] = [];
  for (const n of [1, 2]) {
    const inv = await draft([line('Coup')], { coupons: ['UIONCE'] });
    const req = await ui(
      { action: 'request' },
      {
        draftedBy: 'Lan Nguyen',
        reason: `UI draft ${n}`,
        schemaName: 'SalesInvoice',
        name: inv.name,
      }
    );
    t.equal(req.status, 201, `UI request ${n}`);
    const id = req.payload.approval.id as string;
    const d = await ui(
      { id, action: 'decide' },
      {
        decision: 'approve',
        approverId: 'Minh Tran',
        approverKind: 'human',
        reason: 'coupon checked',
      }
    );
    t.equal(d.status, 200, `approved by another person ${n}`);
    ids.push(id);
  }
  const first = await ui(
    { id: ids[0], action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(first.status, 200, 'the first posts from the UI');
  const second = await ui(
    { id: ids[1], action: 'post' },
    { postedBy: 'Lan Nguyen' }
  );
  t.equal(
    second.payload.code,
    'APPROVAL_STALE',
    'the second: stale, from the UI too'
  );
  t.ok(
    (second.payload.details.pricingDrift as string[]).some((d) =>
      /UIONCE is used up/.test(d)
    ),
    'naming the used-up coupon'
  );
  const coupon = (
    await run('list_coupon_codes', { includeDisabled: true })
  ).couponCodes.find((c: Any) => c.code === 'UIONCE');
  t.deepEqual(
    [coupon.used, coupon.maximumUse],
    [1, 1],
    'used once, as its limit says'
  );
});

test('a quote is not priced by rules; its invoice is, and says how it differs', async (t) => {
  const q = await write('create_draft_quote', {
    party: 'Pricing Customer',
    date: '2026-10-06',
    items: [line('Rated'), line('Coup')],
  });
  t.deepEqual(
    q.items.map((l: Any) => [l.rate, l.pricingRule ?? null]),
    [
      ['100.00', null],
      ['100.00', null],
    ],
    'the core has no pricing rules on quotes'
  );
  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: '2026-10-20',
    coupons: ['COUP50'],
  });
  t.deepEqual(
    [out.invoice.items.map((l: Any) => l.rate), out.invoice.coupons],
    [['80.00', '50.00'], ['COUP50']],
    'the invoice gets the rule prices and the coupon given at conversion'
  );
  t.deepEqual(
    out.totalsDiffer.map((d: Any) => [d.field, d.quote, d.invoice]),
    [
      ['netTotal', '600.00', '390.00'],
      ['grandTotal', '600.00', '390.00'],
    ],
    'totalsDiffer says so'
  );
});

test('#86 (verifier r119 note 1): a batch item priced by a rule reads pricing changed when the rule changes (full and quick checks); a coupon item too, a plain one not', async (t) => {
  const c = (await draft([line('Coup')], { coupons: ['COUP50'] })).name;
  const r = (await draft([line('Pct')])).name;
  const p = (await draft([line('Plain')])).name;
  const batchId = (
    await write('request_batch_approval', {
      documents: [c, r, p].map((name) => ({
        schemaName: 'SalesInvoice',
        name,
      })),
    })
  ).batch.id as string;
  const fresh = await run('get_batch_approval', {
    id: batchId,
    checkCurrent: true,
  });
  t.deepEqual(
    [fresh.effectiveStatus, fresh.notCurrent],
    ['pending', []],
    'fresh: pending, nothing changed'
  );
  await write('update_pricing_rule', {
    name: rules.pct,
    discount: { kind: 'percentage', value: '30' },
  });
  const full = await run('get_batch_approval', {
    id: batchId,
    checkCurrent: true,
  });
  t.deepEqual(
    [
      full.effectiveStatus,
      full.staleBecause,
      (full.notCurrent ?? []).map((n: Any) => [n.name, n.status]),
    ],
    ['stale', 'pricing changed', [[r, 'pricing changed']]],
    'the rule changed: only the rule item (full check)'
  );
  t.ok(
    (full.notCurrent?.[0]?.pricingDrift ?? []).some((d: string) =>
      d.includes(rules.pct)
    ),
    'its drift names the rule'
  );
  const quick = await describeBatch(fyo, (await getBatch(fyo, batchId))!, {
    checkCurrent: 'quick',
  });
  t.deepEqual(
    (quick.notCurrent ?? []).map((n: Any) => n.name),
    [r],
    'the quick check too'
  );
  await write('update_coupon_code', { code: 'COUP50', enabled: false });
  try {
    const both = await run('get_batch_approval', {
      id: batchId,
      checkCurrent: true,
    });
    t.deepEqual(
      (both.notCurrent ?? []).map((n: Any) => n.name).sort(),
      [c, r].sort(),
      'the coupon switched off as well: the coupon and the rule items; the plain one never'
    );
  } finally {
    await write('update_coupon_code', { code: 'COUP50', enabled: true });
  }
});

test('#86 S3-3 and S3-5 (Product/UX r168): a drifted single lists as stale, like its page; the drift comes as facts too', async (t) => {
  const inv = (await draft([line('Coup')], { coupons: ['COUP50'] })).name;
  const id = (
    await write('request_approval', { schemaName: 'SalesInvoice', name: inv })
  ).approval.id as string;
  const listed = async () =>
    (
      (
        await handleApprovalsRequest(
          {
            method: 'GET',
            query: { kind: 'all', limit: '200' },
            body: undefined,
            headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
          },
          { getFyo: () => fyo }
        )
      ).payload as Any
    ).requests.find((r: Any) => r.id === id);
  // lead r171 (Product/UX on 0be1c0da): the plain list, which the
  // Approvals page and Home read (api.listApprovals: ?limit=500).
  const plain = async (query: Record<string, string> = { limit: '500' }) =>
    (
      (
        await handleApprovalsRequest(
          {
            method: 'GET',
            query,
            body: undefined,
            headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
          },
          { getFyo: () => fyo }
        )
      ).payload as Any
    ).approvals.find((r: Any) => r.id === id);
  t.equal(
    (await listed()).effectiveStatus,
    'pending',
    'asked: pending in the list'
  );
  t.equal(
    (await plain()).effectiveStatus,
    'pending',
    "asked: pending in the page's list"
  );
  await write('update_coupon_code', { code: 'COUP50', enabled: false });
  try {
    const row = await listed();
    t.deepEqual(
      [row.effectiveStatus, row.pricingDriftFacts],
      ['stale', [{ kind: 'coupon', code: 'COUP50', state: 'off' }]],
      'switched off: stale in the list, with the drift as facts'
    );
    const onPage = await plain();
    t.deepEqual(
      [onPage.effectiveStatus, onPage.pricingDriftFacts],
      ['stale', [{ kind: 'coupon', code: 'COUP50', state: 'off' }]],
      "switched off: stale in the page's list too (?limit=500), with the facts"
    );
    t.equal(
      (await plain({ limit: '500', status: 'pending' }))?.effectiveStatus,
      'stale',
      "Home's pending list: stored pending, read as stale"
    );
    const page = await run('get_approval', { id });
    t.deepEqual(
      [page.effectiveStatus, page.pricingDrift, page.pricingDriftFacts],
      [
        'stale',
        ['coupon COUP50 is disabled'],
        [{ kind: 'coupon', code: 'COUP50', state: 'off' }],
      ],
      'its page: the same, in English for agents and as facts'
    );
  } finally {
    await write('update_coupon_code', { code: 'COUP50', enabled: true });
  }
  t.equal(
    (await listed()).effectiveStatus,
    'pending',
    'switched back on: pending again'
  );
  t.equal(
    (await plain()).effectiveStatus,
    'pending',
    "switched back on: pending again in the page's list"
  );
});

closeTestFyo(fyo, __filename);
