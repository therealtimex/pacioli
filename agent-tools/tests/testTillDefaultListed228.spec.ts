/**
 * Task lp1 (Refs #228): a session open on the company's one till (no POS
 * profile) stays reachable from Sell once a till is named.
 *
 * Synthetic Vietnamese company (TT133, VND), through the routes the Sell
 * page uses: the tills view, the till's writes and the session view.
 * - The default till's session is open, then "Back Till" is named
 *   (set_till_settings with a till's name; a "Main till" is still refused
 *   while that session is open). The tills view lists Back Till, then the
 *   default till, last, with its open session (Sell lands on a named till
 *   first: verdict v26 S3, the lead's rule; ui tillToShow).
 * - Sell goes on in that session (a cash sale) and closes it: listed while
 *   it waits for approval, with its waiting session (so Sell shows the wait,
 *   not an open form).
 * - Approved and posted: only Back Till is listed. An open naming no till
 *   goes to Back Till, as before.
 */
import test from 'tape';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';
import { getTestFyo } from 'tests/helpers';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-till-default-228-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const key = () => `till-228-key-${++seq}`;
const auth = { authorization: `Bearer ${TOKEN}` };
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(),
      agentId: 'ke-toan',
      reason: 'issue 228',
      ...input,
    })
  ).result as Any;
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const view = async (route: string, params: Record<string, string> = {}) =>
  (
    (await handleViewRequest(
      { method: 'GET', route, params, query: {}, headers: auth } as Any,
      { getFyo: () => fyo }
    )) as { status: number; payload: Any }
  ).payload;
/** Each till the Sell page lists: its name, open session, waiting session. */
const listed = async () =>
  ((await view('tills')).tills as Any[]).map((x) => [
    x.name,
    x.openSession,
    x.waitingSession?.status ?? null,
  ]);

let session = '';

test('issue 228: setup; a session open on the default till; then a till is named', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'Khách 228', role: 'Customer' });
  await write('create_location', { name: 'Quầy Sau' });
  await write('create_item', {
    name: 'Bánh 228',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '40000',
  });
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Lan',
    openingCount: [{ denomination: '100000', count: 2 }],
  });
  session = opened.payload.session?.name;
  t.deepEqual(
    [opened.status, await listed()],
    [200, [[null, session, null]]],
    'no named till: the default till, its session open'
  );
  const main = await write('set_till_settings', {
    customer: 'Khách 228',
    location: 'Quầy Sau',
  }).catch((e) => e);
  t.equal(
    main?.details?.reason,
    'TILL_SESSION_OPEN',
    'a "Main till" is still refused while it is open'
  );
  const back = await write('set_till_settings', {
    till: 'Back Till',
    customer: 'Khách 228',
    location: 'Quầy Sau',
  });
  t.equal(back.created, true, 'Back Till named');
  t.deepEqual(
    await listed(),
    [
      ['Back Till', null, null],
      [null, session, null],
    ],
    'the tills view lists Back Till, then the default till, last, with its open session'
  );
});

test('issue 228: Sell goes on in the default till session; closed, it is still listed, waiting', async (t) => {
  t.equal(
    (await view('till-session', { name: session })).session?.status,
    'open',
    'its session reads'
  );
  const sale = await till([session, 'sales'], {
    idempotencyKey: key(),
    customer: 'Khách 228',
    draftedBy: 'Lan',
    lines: [{ item: 'Bánh 228', quantity: 1 }],
    payments: [{ method: 'Cash', amount: '40000' }],
    expectedGrandTotal: '40000',
  });
  t.equal(sale.status, 200, 'a cash sale recorded in it');
  const closed = await till([session, 'close'], {
    idempotencyKey: key(),
    closedBy: 'Lan',
    closingCount: [
      { denomination: '100000', count: 2 },
      { denomination: '20000', count: 2 },
    ],
    cashOut: null,
    expectedDifference: '0',
  });
  t.equal(closed.status, 200, 'closed, counted even');
  const waiting = await listed();
  t.deepEqual(
    [waiting[0][0], waiting[1][0], waiting[1][1], Boolean(waiting[1][2])],
    ['Back Till', null, null, true],
    `waiting for approval, still listed, last (${JSON.stringify(waiting)})`
  );
  await decideBatch(
    fyo,
    closed.payload.batch.id,
    {
      decision: 'approve',
      approverId: 'chu-cua-hang',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const out = ((await postUiBatch(fyo, closed.payload.batch.id, 'Lan')) as Any)
    .result;
  t.ok(out.complete, 'approved and posted');
  t.deepEqual(
    await listed(),
    [['Back Till', null, null]],
    'posted: only Back Till is listed'
  );
  const next = await till([], {
    idempotencyKey: key(),
    openedBy: 'Lan',
    openingCount: [{ denomination: '100000', count: 2 }],
  });
  t.deepEqual(
    [next.status, await listed()],
    [200, [['Back Till', next.payload.session?.name, null]]],
    'an open naming no till goes to Back Till, the one listed'
  );
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
