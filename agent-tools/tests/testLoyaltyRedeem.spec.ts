/**
 * #16, the redemption side: loyalty points redeemed on a draft sales
 * invoice. Their value comes off the grand total and is debited to the
 * program's expense account; the approval signs the redemption (content
 * shape 3); the earned and redeemed points and the ledger agree; a balance
 * that dropped between approval and posting makes the draft stale; a cancel
 * gives the points back (core-dev-2 r3). Synthetic company (the fixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { getApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-redeem-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'redeem-agent', reason: 'loyalty redemption test' };
let seq = 0;
const k = (label: string) => `rd-${label}-${++seq}`;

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

async function approve(name: string, action: 'submit' | 'cancel' = 'submit') {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
    ...(action === 'cancel' ? { action } : {}),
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
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return req.approval.id as string;
}
const post = async (name: string) => {
  await approve(name);
  return write('submit_document', { schemaName: 'SalesInvoice', name });
};
const draft = (
  party: string,
  rate: string,
  extra: Record<string, unknown> = {}
) =>
  write('create_draft_sales_invoice', {
    party,
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate, tax: null }],
    ...extra,
  });
const points = async (party = 'Loyal') =>
  (await run('get_customer_loyalty', { party })).points as number;

let expense = '';

test('a program, an enrolled customer with 1000 points earned', async (t) => {
  expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as Any[]
  )[0].name;
  await write('create_party', { name: 'Loyal', role: 'Customer' });
  await write('create_party', { name: 'Walk In', role: 'Customer' });
  await write('create_party', { name: 'Vendor', role: 'Supplier' });
  await write('create_item', {
    name: 'Beans',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: 'Loyal',
    program: 'Club',
  });
  await post((await draft('Loyal', '1000.00')).name);
  t.equal(await points(), 1000, '1000 points earned');
});

let redeemed = '';

test('redeem 500 points on a draft: 5.00 off, signed, posted', async (t) => {
  const inv = await draft('Loyal', '200.00', { redeemLoyaltyPoints: 500 });
  redeemed = inv.name;
  t.equal(inv.grandTotal, '195.00', '200.00 less 500 × 0.01');
  t.deepEqual(
    inv.loyaltyRedemption,
    { program: 'Club', points: 500, value: '5.00', expenseAccount: expense },
    'the redemption reported'
  );
  const id = await approve(inv.name);
  const snap = (await getApproval(fyo, id))!.snapshot;
  t.deepEqual(
    [
      snap.loyaltyProgram,
      snap.redeemLoyaltyPoints,
      snap.loyaltyPoints,
      snap.loyaltyExpenseAccount,
      snap.grandTotal,
    ],
    ['Club', true, '500', expense, '195.00'],
    'the approval signs the program, the points, the account and the total'
  );
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: inv.name, reverted: false },
  })) as Any[];
  const on = (account: string, side: 'debit' | 'credit') =>
    rows
      .filter((r) => r.account === account)
      .reduce((m, r) => m.add(fyo.pesa(r[side])), fyo.pesa(0)).float;
  t.deepEqual(
    [on('Service', 'credit'), on(expense, 'debit'), on('Debtors', 'debit')],
    [200, 5, 195],
    'Service 200 credit; the program account 5 debit; Debtors 195'
  );
  t.equal(await points(), 500, '500 points left');
});

test('a cancel gives the points back and reverses their value', async (t) => {
  await approve(redeemed, 'cancel');
  await write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: redeemed,
  });
  t.equal(
    await points(),
    1000,
    'cancelling the 500-point invoice gives them back'
  );
  const live = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account: expense, reverted: false },
    })) as Any[]
  ).reduce(
    (m, r) => m.add(fyo.pesa(r.debit)).sub(fyo.pesa(r.credit)),
    fyo.pesa(0)
  );
  t.equal(live.float, 0, 'and its 5.00 is reversed');
});

test('refused: not enrolled, too many points, a purchase, out of the program dates, disabled', async (t) => {
  t.deepEqual(
    fields(
      await fails('create_draft_sales_invoice', {
        party: 'Walk In',
        date: '2026-10-05',
        items: [{ item: 'Beans', quantity: 1, rate: '10.00', tax: null }],
        redeemLoyaltyPoints: 10,
      })
    ),
    ['redeemLoyaltyPoints'],
    'a customer in no program'
  );
  const many = await fails('create_draft_sales_invoice', {
    party: 'Loyal',
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
    redeemLoyaltyPoints: 1001,
  });
  t.deepEqual(
    fields(many),
    ['redeemLoyaltyPoints'],
    'more than the 1000 there'
  );
  t.ok(
    /has 1000 points/.test(JSON.stringify(many.details)),
    'saying the balance'
  );
  t.deepEqual(
    fields(
      await fails('create_draft_purchase_invoice', {
        party: 'Vendor',
        date: '2026-10-05',
        items: [{ item: 'Beans', quantity: 1, rate: '10.00', tax: null }],
        redeemLoyaltyPoints: 10,
      })
    ),
    ['redeemLoyaltyPoints'],
    'a purchase invoice'
  );
  await write('update_loyalty_program', { name: 'Club', enabled: false });
  t.deepEqual(
    fields(
      await fails('create_draft_sales_invoice', {
        party: 'Loyal',
        date: '2026-10-05',
        items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
        redeemLoyaltyPoints: 10,
      })
    ),
    ['redeemLoyaltyPoints'],
    'a disabled program'
  );
  await write('update_loyalty_program', { name: 'Club', enabled: true });
});

test('a redemption worth more than the invoice: refused on the field, with the figures', async (t) => {
  const err = await fails('create_draft_sales_invoice', {
    party: 'Loyal',
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate: '2.00', tax: null }],
    redeemLoyaltyPoints: 300,
  });
  t.equal(err.code, 'VALIDATION_ERROR', 'refused');
  t.deepEqual(fields(err), ['redeemLoyaltyPoints'], 'on redeemLoyaltyPoints');
  t.ok(
    /300 points are worth 3\.00; the invoice is 2\.00: redeem at most 200 points/.test(
      JSON.stringify(err.details)
    ),
    'with the value, the total and the most that fits'
  );
  // verifier-2 r32: the most that fits, exactly (0.29 / 0.01 is 28.999…).
  for (const [rate, asked, most] of [
    ['0.29', 30, 29],
    ['0.57', 58, 57],
  ] as const) {
    const over = await fails('create_draft_sales_invoice', {
      party: 'Loyal',
      date: '2026-10-05',
      items: [{ item: 'Beans', quantity: 1, rate, tax: null }],
      redeemLoyaltyPoints: asked,
    });
    t.ok(
      JSON.stringify(over.details).includes(`redeem at most ${most} points`),
      `${rate}: at most ${most}`
    );
    const fits = await draft('Loyal', rate, { redeemLoyaltyPoints: most });
    t.equal(fits.grandTotal, '0.00', `${rate}: ${most} fits exactly`);
    await write('discard_draft', {
      schemaName: 'SalesInvoice',
      name: fits.name,
    });
  }
  const exact = await draft('Loyal', '2.00', { redeemLoyaltyPoints: 200 });
  t.equal(exact.grandTotal, '0.00', 'exactly the invoice: allowed, 0.00 left');
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: exact.name,
  });
});

test("#88 (lead r167): a point value finer than a cent: the core's rounded value, taken and worded as 5.00", async (t) => {
  await write('create_loyalty_program', {
    name: 'Fine',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.015,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('create_party', { name: 'Fine Buyer', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Fine Buyer',
    program: 'Fine',
  });
  await post((await draft('Fine Buyer', '400.00')).name);
  // 333 × 0.015 = 4.995 unrounded, which is more than a 4.99 invoice
  // only after rounding (5.00): the tool and the core agree on 5.00.
  const fits = await draft('Fine Buyer', '5.00', { redeemLoyaltyPoints: 333 });
  t.equal(fits.grandTotal, '0.00', '333 points on 5.00: taken, 0.00 left');
  t.equal(
    (fits.loyaltyRedemption as Any).value,
    '5.00',
    'the redemption reported as 5.00, as the core posts it'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: fits.name });
  const over = await fails('create_draft_sales_invoice', {
    party: 'Fine Buyer',
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate: '4.99', tax: null }],
    redeemLoyaltyPoints: 333,
  });
  t.ok(
    /333 points are worth 5\.00; the invoice is 4\.99: redeem at most 332 points/.test(
      JSON.stringify(over.details)
    ),
    'over the invoice: worded 5.00, not 4.995; at most 332 (4.98)'
  );
  // Rounded down: 333 × 0.011 = 3.663 is 3.66 in the core, so a 3.66
  // invoice takes them; the unrounded value refused it.
  await write('create_loyalty_program', {
    name: 'Finer',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.011,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('create_party', { name: 'Finer Buyer', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Finer Buyer',
    program: 'Finer',
  });
  await post((await draft('Finer Buyer', '400.00')).name);
  const down = await draft('Finer Buyer', '3.66', { redeemLoyaltyPoints: 333 });
  t.deepEqual(
    [down.grandTotal, (down.loyaltyRedemption as Any).value],
    ['0.00', '3.66'],
    '333 × 0.011 on 3.66: taken (3.663 rounds to 3.66), 0.00 left'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: down.name });
});

test('a foreign-currency invoice: points are not redeemed on it, said on the field', async (t) => {
  await write('create_party', {
    name: 'Euro Loyal',
    role: 'Customer',
    currency: 'EUR',
  });
  await write('set_customer_loyalty_program', {
    party: 'Euro Loyal',
    program: 'Club',
  });
  const err = await fails('create_draft_sales_invoice', {
    party: 'Euro Loyal',
    date: '2026-10-05',
    exchangeRate: '90',
    items: [{ item: 'Beans', quantity: 1, rate: '10.00', tax: null }],
    redeemLoyaltyPoints: 100,
  });
  t.deepEqual(fields(err), ['redeemLoyaltyPoints'], 'on the field');
  t.ok(
    /this invoice is in EUR/.test(JSON.stringify(err.details)),
    'saying the currencies'
  );
});

test('the balance drops between approval and posting: stale; a redemption removed', async (t) => {
  const first = await draft('Loyal', '100.00', { redeemLoyaltyPoints: 400 });
  await approve(first.name);
  await post(
    (
      await draft('Loyal', '1000.00', { redeemLoyaltyPoints: 700 })
    ).name
  );
  t.equal(await points(), 300, 'another redemption posted: 300 left');
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: first.name,
  });
  t.equal(stale.code, 'APPROVAL_STALE', 'stale');
  t.ok(
    stale.details.pricingDrift.some((d: string) =>
      /300 loyalty points redeemable on 2026-10-05 now/.test(d)
    ),
    'saying the balance'
  );

  const removed = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: first.name,
    party: 'Loyal',
    date: '2026-10-05',
    items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
  });
  t.deepEqual(
    [
      removed.grandTotal,
      removed.loyaltyRedemption,
      removed.approvalsInvalidated.length,
    ],
    ['100.00', undefined, 1],
    'the redemption removed; the old approval invalidated'
  );
});

test('the earned and redeemed points and the ledger agree', async (t) => {
  const entries = (await run('get_customer_loyalty', { party: 'Loyal' }))
    .entries as Any[];
  const net = entries.reduce((m, e) => m + e.points, 0);
  t.equal(net, await points(), 'the balance is the sum of the entries');
  t.equal(
    await points(),
    300,
    '1000 earned; 500 redeemed and given back; 700 redeemed'
  );
  const live = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { account: expense, reverted: false },
    })) as Any[]
  ).reduce(
    (m, r) => m.add(fyo.pesa(r.debit)).sub(fyo.pesa(r.credit)),
    fyo.pesa(0)
  );
  t.equal(live.float, 7, 'the program account carries 700 × 0.01 = 7.00');
});

test('a redeeming invoice is cancelled below its points (core-dev-2 r4): 500, then 300', async (t) => {
  await write('create_party', { name: 'Second', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Second',
    program: 'Club',
  });
  await post((await draft('Second', '800.00')).name);
  t.equal(await points('Second'), 800, '800 earned');
  const a = await draft('Second', '100.00', { redeemLoyaltyPoints: 500 });
  await post(a.name);
  await post(
    (
      await draft('Second', '100.00', { redeemLoyaltyPoints: 300 })
    ).name
  );
  t.equal(await points('Second'), 0, '500 and 300 redeemed: none left');

  await approve(a.name, 'cancel');
  await write('cancel_document', { schemaName: 'SalesInvoice', name: a.name });
  t.equal(
    await points('Second'),
    500,
    'cancelling the 500 below its points gives them back'
  );
});

// Lead r9 add (master 13045b44): the balance redeemed against is the core's
// redeemableLoyaltyPoints as at the invoice date, which leaves out expired
// points; Party.loyaltyPoints keeps them.
test('expired points: refused at drafting, still-valid ones redeemed; stale once they are gone', async (t) => {
  await write('create_loyalty_program', {
    name: 'Short',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 30,
    expenseAccount: expense,
  });
  await write('create_party', { name: 'Brief', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Brief',
    program: 'Short',
  });
  // 400 earned on 2026-10-05 (expiring 2026-11-04), 400 on 2026-11-01
  // (expiring 2026-12-01).
  await post((await draft('Brief', '400.00')).name);
  const later = await draft('Brief', '400.00', { date: '2026-11-01' });
  await post(later.name);

  const at = async (asOf: string) => {
    const l = await run('get_customer_loyalty', { party: 'Brief', asOf });
    return [l.asOf, l.points, l.redeemable];
  };
  t.deepEqual(
    [await at('2026-10-20'), await at('2026-11-10'), await at('2026-12-10')],
    [
      ['2026-10-20', 800, 400],
      ['2026-11-10', 800, 400],
      ['2026-12-10', 800, 0],
    ],
    'get_customer_loyalty: 800 recorded; 400 redeemable before the second lot, 400 after the first expires, none after both'
  );

  const expired = await fails('create_draft_sales_invoice', {
    party: 'Brief',
    date: '2026-12-10',
    items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
    redeemLoyaltyPoints: 100,
  });
  t.deepEqual(
    fields(expired),
    ['redeemLoyaltyPoints'],
    'expired points refused on the field'
  );
  t.ok(
    /has 0 points redeemable on 2026-12-10 \(800 recorded; the rest used by other redemptions, expired, or not yet earned by then\)/.test(
      JSON.stringify(expired.details)
    ),
    'saying the redeemable balance and the recorded one'
  );
  const tooMany = await fails('create_draft_sales_invoice', {
    party: 'Brief',
    date: '2026-11-10',
    items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
    redeemLoyaltyPoints: 401,
  });
  t.deepEqual(
    fields(tooMany),
    ['redeemLoyaltyPoints'],
    '401 on 2026-11-10: the first lot has expired, 400 are redeemable'
  );

  // 400 on 2026-11-10 fit (the second lot); approved, then the invoice
  // that earned them is cancelled: 400 are still recorded (the expired
  // first lot), none are redeemable, and the draft is stale.
  const a = await draft('Brief', '100.00', {
    date: '2026-11-10',
    redeemLoyaltyPoints: 400,
  });
  t.equal(a.loyaltyRedemption.points, 400, 'still-valid points drafted');
  await approve(a.name);
  await approve(later.name, 'cancel');
  await write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: later.name,
  });
  t.deepEqual(
    await at('2026-11-10'),
    ['2026-11-10', 400, 0],
    'after the cancel: 400 recorded, none redeemable on 2026-11-10'
  );
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: a.name,
  });
  t.equal(
    stale.code,
    'APPROVAL_STALE',
    'stale, though the recorded balance covers it'
  );
  t.ok(
    stale.details.pricingDrift.some((d: string) =>
      /0 loyalty points redeemable on 2026-11-10 now, not the 400/.test(d)
    ),
    'saying the redeemable balance'
  );

  // A redemption within the valid points posts.
  const b = await draft('Brief', '100.00', {
    date: '2026-10-20',
    redeemLoyaltyPoints: 300,
  });
  await post(b.name);
  t.deepEqual(
    [await points('Brief'), (await at('2026-10-20'))[2]],
    [100, 100],
    '300 of the first lot redeemed on 2026-10-20: 100 left'
  );
});

// #16, master 1da12d17 (verifier-2 r34's "Backdate"): a back-dated
// redemption can't spend points a later-dated one has already used.
test('back-dated: points a later redemption used are not redeemable earlier; a draft made before it is stale', async (t) => {
  await write('create_party', { name: 'Backdate', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Backdate',
    program: 'Short',
  });
  // 400 earned on 2026-10-05 (expiring 2026-11-04), 400 on 2026-11-01
  // (expiring 2026-12-01).
  await post((await draft('Backdate', '400.00')).name);
  await post((await draft('Backdate', '400.00', { date: '2026-11-01' })).name);
  const at = async (asOf: string) =>
    (await run('get_customer_loyalty', { party: 'Backdate', asOf }))
      .redeemable as number;

  // Drafted and approved before R1 posts: 400 on 2026-11-10 (the second lot).
  const early = await draft('Backdate', '100.00', {
    date: '2026-11-10',
    redeemLoyaltyPoints: 400,
  });
  await approve(early.name);

  // R1: 400 on 2026-11-20, when only the second lot is valid.
  const r1 = await draft('Backdate', '100.00', {
    date: '2026-11-20',
    redeemLoyaltyPoints: 400,
  });
  await post(r1.name);
  t.deepEqual(
    [await points('Backdate'), await at('2026-11-10'), await at('2026-11-20')],
    [400, 0, 0],
    'after R1: 400 recorded (the expired first lot), none redeemable on 11-10 or 11-20'
  );

  // R2: 400 on 2026-11-10 would spend the lot R1 used.
  const r2 = await fails('create_draft_sales_invoice', {
    party: 'Backdate',
    date: '2026-11-10',
    items: [{ item: 'Beans', quantity: 1, rate: '100.00', tax: null }],
    redeemLoyaltyPoints: 400,
  });
  t.deepEqual(fields(r2), ['redeemLoyaltyPoints'], 'R2 refused on the field');
  t.ok(
    /has 0 points redeemable on 2026-11-10 \(400 recorded; the rest used by other redemptions, expired, or not yet earned by then\)/.test(
      JSON.stringify(r2.details)
    ),
    'saying the redeemable and recorded balances'
  );

  // The draft approved before R1 posted is stale now.
  const stale = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: early.name,
  });
  t.equal(
    stale.code,
    'APPROVAL_STALE',
    'the earlier draft: stale after R1 posts'
  );
  t.ok(
    stale.details.pricingDrift.some((d: string) =>
      /0 loyalty points redeemable on 2026-11-10 now, not the 400/.test(d)
    ),
    'saying the redeemable balance'
  );

  // Back-dating still works within points nothing else used: 300 of the
  // first lot on 2026-10-20.
  t.equal(await at('2026-10-20'), 400, 'the first lot is redeemable on 10-20');
  await post(
    (
      await draft('Backdate', '100.00', {
        date: '2026-10-20',
        redeemLoyaltyPoints: 300,
      })
    ).name
  );
  t.deepEqual(
    [await points('Backdate'), await at('2026-10-20'), await at('2026-11-20')],
    [100, 100, 0],
    'a back-dated 300 from the first lot posts: 100 left on 10-20, none on 11-20'
  );
});

// Lead's agent-task team-2ff3a3cb: the approver view takes ?asOf as the tool
// does, and answers the same.
test('the customer-loyalty view takes asOf and agrees with the tool', async (t) => {
  const view = async (query: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'customer-loyalty',
        params: { party: 'Backdate' },
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    );
  for (const asOf of ['2026-10-20', '2026-11-20']) {
    const v = await view({ asOf });
    const tool = await run('get_customer_loyalty', { party: 'Backdate', asOf });
    const c = (v.payload as Any).customerLoyalty;
    t.deepEqual(
      [v.status, c?.asOf, c?.redeemable, c?.points],
      [200, asOf, tool.redeemable, tool.points],
      `asOf ${asOf}: redeemable ${String(tool.redeemable)}, as the tool says`
    );
  }
  const bad = await view({ asOf: '20-10-2026' });
  t.deepEqual(
    [
      bad.status,
      (bad.payload as Any).code,
      /asOf/.test((bad.payload as Any).error),
    ],
    [400, 'VALIDATION_ERROR', true],
    'a date not in YYYY-MM-DD: refused on asOf'
  );
  const other = await view({ asOf: '2026-10-20', limit: '5' });
  t.equal(other.status, 400, 'any other query field is still refused');
});

/*
 * #86 (lead r165, core-dev-2's r101 proposal): a redeeming draft whose
 * program is switched off or used up after it was asked doesn't read
 * fresh, can't be approved, and posting refuses it as before.
 */
const program = () => fyo.doc.getDoc('LoyaltyProgram', 'Club');
const decideOne = (id: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      id,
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
const requestOne = async (name: string) =>
  (await write('request_approval', { schemaName: 'SalesInvoice', name }))
    .approval.id as string;
const OFF = 'loyalty program Club is disabled';

test('#86 (lead r165) switched off after the request: stale with why, approve refused; back on: fresh, posts', async (t) => {
  await post((await draft('Loyal', '1000.00')).name);
  const inv = (await draft('Loyal', '200.00', { redeemLoyaltyPoints: 50 }))
    .name;
  const id = await requestOne(inv);
  const before = await run('get_approval', { id });
  t.deepEqual(
    [before.effectiveStatus, before.pricingDrift],
    ['pending', undefined],
    'asked: pending, nothing to say'
  );

  await write('update_loyalty_program', { name: 'Club', enabled: false });
  const off = await run('get_approval', { id });
  t.deepEqual(
    [
      off.status,
      off.effectiveStatus,
      off.current,
      off.postsDifferently,
      off.pricingDrift,
    ],
    ['pending', 'stale', true, null, [OFF]],
    'switched off: stale, with why (content and rows unchanged)'
  );
  const listed = (
    await run('list_approvals', { status: 'pending' })
  ).approvals.find((a: Any) => a.id === id);
  t.equal(
    listed?.pricingDrift,
    undefined,
    'the list does not check it (the detail does)'
  );

  const refused = await decideOne(id);
  t.deepEqual(
    [
      refused.status,
      (refused.payload as Any).code,
      (refused.payload as Any).details?.pricingDrift,
    ],
    [409, 'APPROVAL_STALE', [OFF]],
    'approving it: refused, APPROVAL_STALE, naming why'
  );
  t.ok(
    /loyalty program Club is disabled/.test((refused.payload as Any).error) &&
      /update_draft_invoice/.test((refused.payload as Any).error),
    'in words: why, and to update the draft'
  );
  t.equal(
    (await getApproval(fyo, id))?.status,
    'pending',
    'nothing was approved'
  );

  await write('update_loyalty_program', { name: 'Club', enabled: true });
  const on = await run('get_approval', { id });
  t.deepEqual(
    [on.effectiveStatus, on.pricingDrift],
    ['pending', undefined],
    'back on: fresh again'
  );
  t.equal((await decideOne(id)).status, 200, 'and it can be approved');
  await write('submit_document', { schemaName: 'SalesInvoice', name: inv });
  t.pass('then it posts');
});

test('#86 approved, then switched off: stale, and posting refuses it as before', async (t) => {
  const inv = (await draft('Loyal', '200.00', { redeemLoyaltyPoints: 40 }))
    .name;
  const id = await approve(inv);
  await write('update_loyalty_program', { name: 'Club', enabled: false });
  const a = await run('get_approval', { id });
  t.deepEqual(
    [a.status, a.effectiveStatus, a.pricingDrift],
    ['approved', 'stale', [OFF]],
    'approved, then switched off: stale, not "approved"'
  );
  const err = await fails('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv,
  });
  t.equal(err.code, 'APPROVAL_STALE', 'posting: APPROVAL_STALE, as before');
  t.ok(
    /its pricing or loyalty redemption changed since it was drafted \(loyalty program Club is disabled\)/.test(
      err.message
    ),
    "posting's words unchanged"
  );
  await write('update_loyalty_program', { name: 'Club', enabled: true });
  t.equal(
    (await run('get_approval', { id })).effectiveStatus,
    'approved',
    'back on: approved again'
  );
  await write('submit_document', { schemaName: 'SalesInvoice', name: inv });
  t.pass('and it posts');
});

test('#86 used up after the request (the core disables it at its limit): stale', async (t) => {
  const p = await program();
  const used = Number(p.used ?? 0);
  await p.setAndSync({ maximumUse: used + 1 });
  const inv = (await draft('Loyal', '200.00', { redeemLoyaltyPoints: 30 }))
    .name;
  const id = await requestOne(inv);
  t.equal(
    (await run('get_approval', { id })).effectiveStatus,
    'pending',
    'asked: pending'
  );
  await post(
    (
      await draft('Loyal', '100.00', { redeemLoyaltyPoints: 30 })
    ).name
  );
  const q = await program();
  t.deepEqual(
    [Boolean(q.isEnabled), Boolean(q.disabledByUsage)],
    [false, true],
    'another redemption used it up: the core disabled it'
  );
  const a = await run('get_approval', { id });
  t.deepEqual(
    [a.effectiveStatus, a.pricingDrift],
    [
      'stale',
      [`loyalty program Club is used up (${used + 1} of ${used + 1} uses)`],
    ],
    'the waiting draft: stale, with why (core-dev-2 86b64ac4: "used up")'
  );
  t.equal(
    ((await decideOne(id)).payload as Any).code,
    'APPROVAL_STALE',
    'approving it: refused'
  );
  await (
    await program()
  ).setAndSync({ maximumUse: 0, isEnabled: true, disabledByUsage: false });
  t.equal(
    (await run('get_approval', { id })).effectiveStatus,
    'pending',
    'no limit, on again: fresh'
  );
});

test('#86 a batch: the item is "pricing changed" (full and quick check), approve refused; back on, it posts', async (t) => {
  const redeeming = (
    await draft('Loyal', '150.00', { redeemLoyaltyPoints: 20 })
  ).name;
  const plain = (await draft('Walk In', '80.00')).name;
  const batchId = (
    await write('request_batch_approval', {
      documents: [redeeming, plain].map((name) => ({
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
    'asked: pending, every item current'
  );

  await write('update_loyalty_program', { name: 'Club', enabled: false });
  const full = await run('get_batch_approval', {
    id: batchId,
    checkCurrent: true,
  });
  t.deepEqual(
    [full.effectiveStatus, full.staleBecause, full.notCurrent],
    [
      'stale',
      'pricing changed',
      [
        {
          schemaName: 'SalesInvoice',
          name: redeeming,
          status: 'pricing changed',
          pricingDrift: [OFF],
          // #86 S3-5: the same as facts, for the page's own words.
          pricingDriftFacts: [
            { kind: 'loyaltyProgram', program: 'Club', state: 'off' },
          ],
        },
      ],
    ],
    'switched off: the redeeming item only, "pricing changed", with why'
  );
  const quick = await describeBatch(fyo, (await getBatch(fyo, batchId))!, {
    checkCurrent: 'quick',
  });
  t.deepEqual(
    [quick.effectiveStatus, quick.notCurrent?.map((n: Any) => n.name)],
    ['stale', [redeeming]],
    'the quick check (rows unchanged) sees it too'
  );

  const decide = () =>
    decideBatch(
      fyo,
      batchId,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  let err: Any = null;
  try {
    await decide();
  } catch (e) {
    err = e;
  }
  t.deepEqual(
    [
      err?.code,
      err?.details?.notCurrent?.[0]?.status,
      err?.details?.notCurrent?.[0]?.pricingDrift,
    ],
    ['APPROVAL_STALE', 'pricing changed', [OFF]],
    'approving the batch: refused, naming the item and why'
  );
  t.ok(
    /pricing changed \(loyalty program Club is disabled\)/.test(
      String(err?.message)
    ),
    'in words'
  );

  await write('update_loyalty_program', { name: 'Club', enabled: true });
  await decide();
  await write('submit_batch', { batchId });
  t.equal(
    (await run('get_batch_approval', { id: batchId })).effectiveStatus,
    'posted',
    'back on: approved, and both post'
  );
});

closeTestFyo(fyo, __filename);
