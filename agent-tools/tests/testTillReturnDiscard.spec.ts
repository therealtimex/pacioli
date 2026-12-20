/**
 * #67 (lead core2-task r87; verifier-2's finding in agent-dev's #66 round):
 * discarding a till return discards its goods return.
 *
 * A till return drafts a credit note, a refund and a goods return. The goods
 * return now names the credit note (`backReference`), as the core's note
 * goods returns do, so `discardTillSale` takes it with the note and refund.
 * Before, it named the sale it returns (getReturnDoc copies it), was left a
 * draft, and the session's batch posted it: stock up, cost of sales down,
 * no credit note.
 *
 * - A: two returns of one sale in a session, one discarded: only the
 *   other's goods post; they take back the note's goods (its
 *   stockNotTransferred to 0), and the sale's left to ship stays 0.
 * - B: a return discarded, and a sale discarded (unchanged), in a session
 *   that posts: stock and cost of sales unchanged, no shipment posted. A
 *   goods return drafted before #67 (naming the sale) goes with the session's
 *   one draft return of that sale.
 * - C: two such returns of one sale: nothing tells whose it is; the discard
 *   leaves them, as before.
 *
 * A synthetic VND company; all names and figures are made up (rule 9).
 */
import { TILL_RETURN_REASON } from '../till/tillWrites';
import { paidFor } from '../till/heldPointsReturn';
import { printLanguage } from '../print/language';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-till-return-discard-01';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const PLACE = 'Quầy Trả';
const CUSTOMER = 'Khách Trả';
const TEA = 'Trà Trả';
const CAKE = 'Bánh Trả';
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: new Date().getFullYear() });
const n: Record<string, string> = {};

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `till-return-discard-${tool}-${++seq}`,
      agentId: 'till-agent',
      reason: 'till return discard test',
      ...input,
    })
  ).result as Any;
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const key = () => `till-return-discard-key-${++seq}-abcdefgh`;
const approvals = (
  id: string,
  action: 'decide' | 'post',
  body: Record<string, unknown>
) =>
  handleApprovalsRequest(
    { method: 'POST', id, action, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

async function postAgent(docs: Doc[]) {
  const req = await write('request_batch_approval', {
    documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

/** Tea at the till's place, from the stock ledger. */
async function teaInStock() {
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity'],
    filters: { item: TEA, location: PLACE },
  })) as Any[];
  return rows.reduce((s, r) => s + Number(r.quantity), 0);
}

/** Cost of sales (632), debit less credit, live rows. */
async function costOfSales() {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { account: accountName('632'), reverted: false },
  })) as Any[];
  return rows.reduce(
    (s, r) => s + Number(r.debit ?? 0) - Number(r.credit ?? 0),
    0
  );
}

const shipmentsOf = async (session: string) =>
  (await fyo.db.getAllRaw('Shipment', {
    fields: ['name', 'returnAgainst', 'backReference', 'submitted'],
    filters: { tillSession: session },
  })) as Any[];

async function open() {
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
  });
  if (opened.status !== 200) throw new Error(JSON.stringify(opened.payload));
  return opened.payload.session.name as string;
}

async function giveBack(session: string, quantity: number) {
  const ret = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: n.sale,
    lines: [{ item: TEA, quantity }],
    refundMethod: 'Cash',
  });
  if (ret.status !== 200) throw new Error(JSON.stringify(ret.payload));
  return {
    note: ret.payload.sale.invoice as string,
    goods: ret.payload.sale.shipment as string,
  };
}

const discard = (session: string, invoice: string) =>
  till([session, 'sales', invoice, 'discard'], {
    idempotencyKey: key(),
    discardedBy: 'Mai',
    reason: 'bấm nhầm',
  });

async function closeAndPost(session: string) {
  const closed = await till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: [{ denomination: '500000', count: 1 }],
    closedBy: 'Mai',
  });
  if (closed.status !== 200) throw new Error(JSON.stringify(closed.payload));
  const batch = closed.payload.batch.id as string;
  const decided = await approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
  if (decided.status !== 200) throw new Error(JSON.stringify(decided.payload));
  const posted = await approvals(batch, 'post', { postedBy: 'Mai' });
  if (posted.status !== 200) throw new Error(JSON.stringify(posted.payload));
}

test('setup: tea (stocked, 10 in at 12,000), cake (not stocked); a sale of 4 teas posted, shipped and paid', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc.getNewDoc('Location', { name: PLACE }).sync();
  await fyo.db.update('POSSettings', { inventory: PLACE });
  await fyo.singles.POSSettings!.load();
  for (const [name, trackItem] of [
    [TEA, true],
    [CAKE, false],
  ] as const) {
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(name === TEA ? 30000 : 20000),
        for: 'Both',
        trackItem,
        incomeAccount: accountName('5111'),
      })
      .sync();
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  const pr = fyo.doc.getNewDoc('PurchaseReceipt', {
    party: CUSTOMER,
    date: daysAgo(5),
  });
  await pr.append('items', {
    item: TEA,
    location: PLACE,
    quantity: 10,
    rate: fyo.pesa(12000),
  });
  await pr.sync();
  await postAgent([pr]);
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
  });
  await sale.append('items', {
    item: TEA,
    quantity: 4,
    rate: fyo.pesa(30000),
  });
  await sale.sync();
  const shp = fyo.doc.getNewDoc('Shipment', {
    party: CUSTOMER,
    date: daysAgo(4),
    backReference: sale.name,
  });
  await shp.append('items', {
    item: TEA,
    location: PLACE,
    quantity: 4,
    rate: fyo.pesa(30000),
  });
  await shp.sync();
  const pay = fyo.doc.getNewDoc('Payment', {
    party: CUSTOMER,
    date: daysAgo(4),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: sale.account as string,
    paymentAccount: accountName('1111'),
    amount: sale.grandTotal as Any,
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: sale.name,
    amount: sale.grandTotal as Any,
  });
  await pay.sync();
  await postAgent([sale, shp, pay]);
  n.sale = sale.name!;
  t.deepEqual(
    [await teaInStock(), await costOfSales()],
    [6, 48000],
    '6 teas left; cost of sales 4 × 12,000'
  );
});

test('a cancelled till refund is not counted while its return draft is open', async (t) => {
  const session = await open();
  const ret = await giveBack(session, 1);
  const before = await paidFor(fyo, session, ret.note);
  t.ok(!before.isZero(), 'the open return has a drafted refund');
  const payments = (await fyo.db.getAllRaw('Payment', {
    fields: ['name'], filters: { tillSession: session, cancelled: false },
  })) as { name: string }[];
  t.equal(payments.length, 1, 'one till payment for the return');
  await fyo.db.update('Payment', { name: payments[0].name, cancelled: true });
  t.ok(
    (await paidFor(fyo, session, ret.note)).isZero(),
    'after cancellation, the open return has no paid amount'
  );
  t.notOk(
    (await fyo.doc.getDoc('SalesInvoice', ret.note)).submitted,
    'the return is still a draft'
  );
  t.end();
});

test('A: two returns of the sale in one session, one discarded: only the other goods post, against its own credit note', async (t) => {
  const s = await open();
  const one = await giveBack(s, 1);
  const two = await giveBack(s, 2);
  const stored = await shipmentsOf(s);
  t.deepEqual(
    stored.map((r) => [r.name, !!r.returnAgainst, r.backReference]).sort(),
    [
      [one.goods, true, one.note],
      [two.goods, true, two.note],
    ].sort(),
    "each return's goods return names its own credit note"
  );
  const out = await discard(s, one.note);
  t.equal(out.status, 200, `the first return discarded (${out.status})`);
  t.deepEqual(
    (out.payload.sale.documents as Any[])
      .filter((d) => d.schemaName === 'Shipment')
      .map((d) => d.name),
    [one.goods],
    'with its goods return, and only that'
  );
  t.equal(
    await fyo.db.exists('Shipment', one.goods),
    false,
    'its goods return is gone'
  );
  t.equal(
    await fyo.db.exists('Shipment', two.goods),
    true,
    "the other return's goods return stays"
  );
  await closeAndPost(s);
  t.deepEqual(
    (await shipmentsOf(s)).map((r) => [r.name, Number(r.submitted)]),
    [[two.goods, 1]],
    "only the second return's goods posted"
  );
  t.deepEqual(
    [await teaInStock(), await costOfSales()],
    [8, 24000],
    '2 teas back (6 → 8); cost of sales 48,000 − 2 × 12,000'
  );
  const left = async (schemaName: string, name: string) =>
    Number(
      (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['stockNotTransferred'],
          filters: { name },
        })) as Any[]
      )[0].stockNotTransferred
    );
  t.deepEqual(
    [await left('SalesInvoice', two.note), await left('SalesInvoice', n.sale)],
    [0, 0],
    "the note's goods are back (0 left); the sale isn't given 2 to ship again"
  );
});

test('B: a return discarded, and a sale discarded, in a session that posts: stock and cost of sales unchanged, no shipment posted; a goods return drafted before #67 goes with its one return', async (t) => {
  const s = await open();
  const stock = await teaInStock();
  const cost = await costOfSales();
  const cake = await till([s, 'sales'], {
    idempotencyKey: key(),
    customer: CUSTOMER,
    draftedBy: 'Mai',
    lines: [{ item: CAKE, quantity: 1 }],
    payments: [{ method: 'Cash', amount: '20000' }],
  });
  t.equal(cake.status, 200, 'a cake sold (nothing shipped)');
  const tea = await till([s, 'sales'], {
    idempotencyKey: key(),
    customer: CUSTOMER,
    draftedBy: 'Mai',
    lines: [{ item: TEA, quantity: 1 }],
    payments: [{ method: 'Cash', amount: '30000' }],
  });
  const teaShipment = tea.payload.sale.shipment as string;
  t.ok(teaShipment, 'a tea sold, its shipment drafted');
  const sold = await discard(s, tea.payload.sale.invoice);
  t.deepEqual(
    [
      sold.status,
      (sold.payload.sale.documents as Any[])
        .filter((d) => d.schemaName === 'Shipment')
        .map((d) => d.name),
    ],
    [200, [teaShipment]],
    "a sale's own discard is unchanged: its shipment goes with it"
  );
  const ret = await giveBack(s, 1);
  const back = await discard(s, ret.note);
  t.deepEqual(
    [back.status, await fyo.db.exists('Shipment', ret.goods)],
    [200, false],
    'a return discarded: its goods return goes with it'
  );

  // A goods return the till drafted before #67: it names the sale.
  const old = await giveBack(s, 1);
  await fyo.db.update('Shipment', { name: old.goods, backReference: n.sale });
  const legacy = await discard(s, old.note);
  t.deepEqual(
    [legacy.status, await fyo.db.exists('Shipment', old.goods)],
    [200, false],
    "one drafted before #67 (naming the sale): taken with the session's one draft return of that sale"
  );

  await closeAndPost(s);
  t.deepEqual(
    await shipmentsOf(s),
    [],
    'no shipment in the session, so none posted'
  );
  t.deepEqual(
    [await teaInStock(), await costOfSales()],
    [stock, cost],
    'stock and cost of sales unchanged'
  );
});

test('C: two goods returns drafted before #67 for one sale: nothing tells whose they are; discarding one return leaves them, as before', async (t) => {
  const s = await open();
  const a = await giveBack(s, 1);
  const b = await giveBack(s, 1);
  for (const r of [a, b])
    await fyo.db.update('Shipment', { name: r.goods, backReference: n.sale });
  const out = await discard(s, a.note);
  t.deepEqual(
    [
      out.status,
      await fyo.db.exists('SalesInvoice', a.note),
      await fyo.db.exists('Shipment', a.goods),
      await fyo.db.exists('Shipment', b.goods),
    ],
    [200, false, true, true],
    'the note goes; both old goods returns stay'
  );
});

test('D (task rsn): a till return states its reason: the cashier\'s, else "Returned at the till" in the company\'s print language', async (t) => {
  // C's session is still open: the return goes on it.
  const [{ name: s }] = (await fyo.db.getAllRaw('TillSession', {
    fields: ['name'],
    filters: { status: 'open' },
  })) as Any[];
  const own = await giveBack(s, 1);
  const country = fyo.singles.AccountingSettings?.country as string | undefined;
  const reasonOf = async (name: string) =>
    ((await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['returnReason'],
      filters: { name },
    })) as Any[])[0]?.returnReason;
  t.equal(
    await reasonOf(own.note),
    TILL_RETURN_REASON[printLanguage(country ?? null)],
    'none given: the till\'s own'
  );
  await discard(s, own.note);
  const given = await till([s, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: n.sale,
    lines: [{ item: TEA, quantity: 1 }],
    refundMethod: 'Cash',
    returnReason: '  Trà bị đổ  ',
  });
  t.equal(given.status, 200);
  t.equal(
    await reasonOf(given.payload.sale.invoice),
    'Trà bị đổ',
    "the cashier's, trimmed"
  );
  await discard(s, given.payload.sale.invoice);
});

closeTestFyo(fyo, __filename);
