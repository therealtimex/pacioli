/**
 * #16 loyalty programs, the setting-up part (agent-tools/tools/loyalty.ts):
 * create and change a program, enrol a customer, and read its points as the
 * core earns them when an approved invoice posts. Redeeming waits for the
 * core change to the approval snapshot. Synthetic company (the fixture).
 *
 * The core decides earning against today's date (createLoyaltyPointEntry),
 * so the program here runs 2020–2099.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-loyalty-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'loyalty-agent', reason: 'loyalty test' };
let seq = 0;
const k = (label: string) => `loyalty-${label}-${++seq}`;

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

let expense = '';

async function post(name: string) {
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
        reason: 'ok',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return write('submit_document', { schemaName: 'SalesInvoice', name });
}

const draft = (party: string, rate: string) =>
  write('create_draft_sales_invoice', {
    party,
    date: '2026-10-05',
    items: [{ item: 'Coffee Beans', quantity: 1, rate, tax: null }],
  });

test('masters', async (t) => {
  const leaf = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as { name: string }[];
  expense = leaf[0].name;
  await write('create_party', { name: 'Loyal Customer', role: 'Customer' });
  await write('create_party', { name: 'Other Customer', role: 'Customer' });
  await write('create_party', { name: 'A Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'Coffee Beans',
    for: 'Sales',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.ok(expense, `an Expense account: ${expense}`);
});

test('create_loyalty_program', async (t) => {
  const p = await write('create_loyalty_program', {
    name: 'Beans Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [
      { name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' },
      { name: 'Gold', pointsPerUnit: 2, minimumSpent: '1000.00' },
    ],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  t.deepEqual(
    [
      p.name,
      p.enabled,
      p.tiers,
      p.pointValue,
      p.expiryDays,
      p.expenseAccount,
      p.maximumUse,
      p.used,
    ],
    [
      'Beans Club',
      true,
      [
        { name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' },
        { name: 'Gold', pointsPerUnit: 2, minimumSpent: '1000.00' },
      ],
      '0.01',
      365,
      expense,
      null,
      0,
    ],
    'as stored'
  );
  t.equal(
    (
      await fails('create_loyalty_program', {
        name: 'Beans Club',
        fromDate: '2020-01-01',
        toDate: '2099-12-31',
        tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
        pointValue: 0.01,
        expiryDays: 1,
        expenseAccount: expense,
      })
    ).code,
    'CONFLICT',
    'a name taken'
  );
  const bad = await fails('create_loyalty_program', {
    name: 'Bad',
    fromDate: '2027-01-01',
    toDate: '2026-01-01',
    tiers: [
      { name: 'Same', pointsPerUnit: 1, minimumSpent: '0.00' },
      { name: 'Same', pointsPerUnit: 2, minimumSpent: '10.00' },
    ],
    pointValue: 0.01,
    expiryDays: 1,
    expenseAccount: 'Sales',
  });
  t.deepEqual(
    fields(bad),
    ['fromDate', 'tiers[1].name', 'expenseAccount'],
    'dates reversed, a tier twice, an Income account'
  );
});

test('set_customer_loyalty_program', async (t) => {
  const out = await write('set_customer_loyalty_program', {
    party: 'Loyal Customer',
    program: 'Beans Club',
  });
  t.deepEqual(
    out,
    { party: 'Loyal Customer', program: 'Beans Club', before: null },
    'enrolled'
  );
  const supplier = await fails('set_customer_loyalty_program', {
    party: 'A Supplier',
    program: 'Beans Club',
  });
  t.deepEqual(fields(supplier), ['party'], 'a supplier earns nothing');
  const none = await fails('set_customer_loyalty_program', {
    party: 'Other Customer',
    program: 'Nope',
  });
  t.deepEqual(fields(none), ['program'], 'an unknown program');

  // verifier-2 r26 note 3: a disabled program is refused too.
  await write('create_loyalty_program', {
    name: 'Paused Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 30,
    expenseAccount: expense,
  });
  await write('update_loyalty_program', {
    name: 'Paused Club',
    enabled: false,
  });
  const paused = await fails('set_customer_loyalty_program', {
    party: 'Other Customer',
    program: 'Paused Club',
  });
  t.deepEqual(fields(paused), ['program'], 'a disabled program');
});

test('an enrolled customer earns when an approved invoice posts', async (t) => {
  const inv = await draft('Loyal Customer', '500.00');
  const raw = (await fyo.db.get('SalesInvoice', inv.name, [
    'loyaltyProgram',
  ])) as Any;
  t.equal(
    raw.loyaltyProgram,
    'Beans Club',
    'the core put the program on the draft'
  );
  t.equal(
    (await run('get_customer_loyalty', { party: 'Loyal Customer' })).entries
      .length,
    0,
    'a draft earns nothing'
  );
  await post(inv.name);
  let l = await run('get_customer_loyalty', { party: 'Loyal Customer' });
  t.deepEqual(
    [
      l.program,
      l.points,
      l.entries.map((e: Any) => [e.invoice, e.points, e.tier, e.invoiceTotal]),
    ],
    ['Beans Club', 500, [[inv.name, 500, 'Member', '500.00']]],
    '500 points at the Member tier'
  );

  const big = await draft('Loyal Customer', '1200.00');
  await post(big.name);
  l = await run('get_customer_loyalty', { party: 'Loyal Customer' });
  t.deepEqual(
    [l.points, l.entries[1].points, l.entries[1].tier],
    [2900, 2400, 'Gold'],
    '1200.00 at Gold: 2400 more'
  );

  const other = await draft('Other Customer', '300.00');
  await post(other.name);
  t.equal(
    (await run('get_customer_loyalty', { party: 'Other Customer' })).points,
    0,
    'a customer not enrolled earns nothing'
  );

  const expenseRows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name'],
    filters: { account: expense, referenceType: 'SalesInvoice' },
  })) as unknown[];
  t.equal(
    expenseRows.length,
    0,
    'earning posts nothing to the expense account'
  );
});

test('update_loyalty_program, lists and views', async (t) => {
  const out = await write('update_loyalty_program', {
    name: 'Beans Club',
    maximumUse: 100,
  });
  t.deepEqual(
    [out.before.maximumUse, out.maximumUse],
    [null, 100],
    'a use limit'
  );
  const early = await fails('update_loyalty_program', {
    name: 'Beans Club',
    toDate: '2019-01-01',
  });
  t.deepEqual(fields(early), ['toDate'], 'not before its start');
  const p = await run('get_loyalty_program', { name: 'Beans Club' });
  t.deepEqual(p.customers, ['Loyal Customer'], 'its customers');
  const list = await run('list_loyalty_programs', {});
  t.deepEqual(
    list.loyaltyPrograms.map((x: Any) => [x.name, x.customers]),
    [['Beans Club', 1]],
    'listed'
  );

  const view = (route: Any, params = {}) =>
    handleViewRequest(
      {
        method: 'GET',
        route,
        query: {},
        params,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  t.equal(
    (await view('loyalty-programs')).payload.loyaltyPrograms.count,
    1,
    '/api/view/loyalty-programs'
  );
  const c = await view('customer-loyalty', { party: 'Loyal Customer' });
  t.equal(
    c.payload.customerLoyalty.points,
    2900,
    '/api/view/customer-loyalty/:party'
  );

  const out2 = await write('set_customer_loyalty_program', {
    party: 'Loyal Customer',
    program: null,
  });
  t.deepEqual([out2.before, out2.program], ['Beans Club', null], 'taken out');
});

test('milestone v0.4.9 S3-1 (agent r195): points earned while a program ran still count once it has ended', async (t) => {
  // A program that ended on 2026-10-31; its points posted after that
  // (today, or any pinned clock), when upstream's Party.loyaltyPoints is 0.
  await write('create_loyalty_program', {
    name: 'Autumn Club',
    fromDate: '2026-01-01',
    toDate: '2026-10-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('create_party', { name: 'Autumn Customer', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Autumn Customer',
    program: 'Autumn Club',
  });
  const inv = await draft('Autumn Customer', '400.00');
  await post(inv.name);
  const stored = Number(
    (await fyo.db.get('Party', 'Autumn Customer', ['loyaltyPoints']))
      .loyaltyPoints ?? 0
  );
  const l = await run('get_customer_loyalty', {
    party: 'Autumn Customer',
    asOf: '2026-10-10',
  });
  t.deepEqual(
    [
      stored,
      l.entries.map((e: Any) => e.points),
      l.points,
      l.redeemable,
      l.programEnded,
    ],
    [0, [400], 400, 400, true],
    "upstream's stored balance is 0 after the end; points is the entries' 400, redeemable on 2026-10-10 the same, programEnded true"
  );
});

test("agent r196 item 2 (verifier agent-verify r142 S3 N6): an entry whose expiry is its own day counts in points (>=, upstream's rule)", async (t) => {
  // expiryDays 0: the points expire on the invoice's own day, so the
  // entry's expiry equals its posting date (and the day read below).
  await write('create_loyalty_program', {
    name: 'Same Day Club',
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 0,
    expenseAccount: expense,
  });
  await write('create_party', { name: 'Same Day Customer', role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: 'Same Day Customer',
    program: 'Same Day Club',
  });
  const inv = await draft('Same Day Customer', '300.00');
  await post(inv.name);
  const l = await run('get_customer_loyalty', {
    party: 'Same Day Customer',
    asOf: '2026-10-05',
  });
  t.deepEqual(
    [l.entries.map((e: Any) => [e.date, e.expiryDate, e.points]), l.points],
    [[['2026-10-05', '2026-10-05', 300]], 300],
    'expiry = posting = the day read: the 300 points count in points (>=, not >)'
  );
});

closeTestFyo(fyo, __filename);
