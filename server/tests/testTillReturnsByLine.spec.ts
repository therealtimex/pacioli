/**
 * #66: till returns match a sale per line, not per item.
 *
 * A till sale with one item on two lines (scanned twice, at two rates),
 * posted. Returns of it, in one session (drafts counted) and after posting:
 * - till-return-source: what is left per line (the core's
 *   getReturnableByLine), not the item's returns taken off every line;
 * - …/returns: the quantity asked for an item is shared over its lines in
 *   line order, each up to what it has left, on the credit note (at each
 *   line's rate) and on the goods return (per shipment line, this
 *   session's draft goods returns taken off first). By item, a return of 1
 *   returned 1 from every line: 2 units, refunded twice;
 * - more than is left in all: RETURN_EXCEEDS_SOLD, the item's total.
 *
 * Synthetic VN company; all names made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-till-returns-by-line-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-returns-by-line-0123';
const MAIN_AGENT = 'main-agent-token-for-returns-by-line-0123456';
let running: RunningServer;
let seq = 0;
const key = () => `returns-by-line-${++seq}-abcdefgh`;
async function call(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, json };
}
const tool = (name: string, input: Record<string, unknown>) =>
  call('POST', `/api/agent-tools/${name}`, MAIN_AGENT, { idempotencyKey: key(), agentId: 'returns-by-line', reason: '#66 test', ...input });
const till = (parts: string, body: Record<string, unknown>) => call('POST', `/api/till/sessions${parts}`, MAIN_TOKEN, body);
const mainFyo = () => companies().find((c) => c.id === 'main')!.fyo()!;
async function approveAndSubmit(schemaName: string, name: string) {
  const req = await tool('request_approval', { schemaName, name });
  await call('POST', `/api/approvals/${req.json.result.approval.id as string}/decide`, MAIN_TOKEN, {
    decision: 'approve',
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'ok',
  });
  return tool('submit_document', { schemaName, name });
}

const rowsOf = async (schema: string, parent: string) =>
  ((await mainFyo().db.getAllRaw(schema, { fields: ['item', 'quantity', 'rate', 'idx'], filters: { parent }, orderBy: 'idx', order: 'asc' })) as Any[]).map(
    (r) => [Number(r.quantity), Number(r.rate)]
  );
const n = { sale: '', s2: '', shipment: '' };
const left = async () =>
  ((await call('GET', `/api/view/till-return-source?session=${n.s2}&invoice=${n.sale}`, MAIN_TOKEN)).json.source.lines as Any[]).map(
    (l) => [l.sold, l.returnable]
  );
const giveBack = (...quantities: number[]) =>
  till(`/${n.s2}/returns`, {
    idempotencyKey: key(),
    draftedBy: 'Owner',
    returnAgainst: n.sale,
    lines: quantities.map((quantity) => ({ item: 'R Hàng', quantity })),
    refundMethod: 'Cash',
  });
const stockOnHand = async () =>
  ((await mainFyo().db.getAllRaw('StockLedgerEntry', { fields: ['quantity'], filters: { item: 'R Hàng' } })) as Any[]).reduce(
    (a, r) => a + Number(r.quantity),
    0
  );
async function closeAndPost(session: string, count: number) {
  const closed = await till(`/${session}/close`, { idempotencyKey: key(), closedBy: 'Owner', closingCount: [{ denomination: '100000', count }] });
  const batch = closed.json.batch?.id as string;
  await call('POST', `/api/approvals/${batch}/decide`, MAIN_TOKEN, { decision: 'approve', approverId: 'owner-1', approverKind: 'human', reason: 'counted' });
  return call('POST', `/api/approvals/${batch}/post`, MAIN_TOKEN, { postedBy: 'owner-1' });
}

test('setup: a VND shop, a stock item (10 in), a till; a sale of it on two lines (2 at 50,000, 1 at 45,000), posted', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({ port: 0, dbPath, newCompany: { companyName: 'Cửa Hàng Trả Hàng', country: 'Vietnam' } });
  const fyo = mainFyo();
  const acc = async (code: string) =>
    ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: code } })) as Any[])[0].name;
  await tool('create_party', { name: 'R Khách', role: 'Customer', defaultAccount: await acc('131') });
  await tool('create_party', { name: 'R NCC', role: 'Supplier' });
  await fyo.doc.getNewDoc('Location', { name: 'R Kho' }).sync();
  await fyo.db.update('POSSettings', { inventory: 'R Kho' });
  await fyo.singles.POSSettings!.load();
  await fyo.doc
    .getNewDoc('Item', { name: 'R Hàng', rate: fyo.pesa(50000), for: 'Both', trackItem: true, incomeAccount: await acc('5111') })
    .sync();
  await fyo.doc.getNewDoc('POSProfile', { name: 'R Quầy', inventory: 'R Kho', posUI: 'Classic', itemVisibility: 'Inventory Items' }).sync();
  const pr = await tool('create_draft_purchase_receipt', {
    party: 'R NCC',
    date: '2026-03-01',
    items: [{ item: 'R Hàng', quantity: 10, location: 'R Kho', rate: '30000' }],
  });
  t.equal((await approveAndSubmit('PurchaseReceipt', pr.json.result.name)).status, 200, '10 in');

  const opened = await till('', { idempotencyKey: key(), till: 'R Quầy', openedBy: 'Owner', openingCount: [{ denomination: '100000', count: 1 }] });
  const s = opened.json.session.name as string;
  const sold = await till(`/${s}/sales`, {
    idempotencyKey: key(),
    customer: 'R Khách',
    draftedBy: 'Owner',
    lines: [
      { item: 'R Hàng', quantity: 2 },
      { item: 'R Hàng', quantity: 1, rate: '45000' },
    ],
    payments: [{ method: 'Cash', amount: '145000' }],
    expectedGrandTotal: '145000',
  });
  n.sale = sold.json.sale.invoice as string;
  t.deepEqual(await rowsOf('SalesInvoiceItem', n.sale), [[2, 50000], [1, 45000]], 'the sale: the item on two lines, not merged');
  const posted = await closeAndPost(s, 2);
  t.equal(posted.status, 200, `posted (${JSON.stringify(posted.json).slice(0, 120)})`);
  n.shipment = ((await fyo.db.getAllRaw('Shipment', { fields: ['name'], filters: { backReference: n.sale } })) as Any[])[0].name;
  t.equal(await stockOnHand(), 7, 'stock: 10 − 3');
  n.s2 = (await till('', { idempotencyKey: key(), till: 'R Quầy', openedBy: 'Owner', openingCount: [{ denomination: '100000', count: 2 }] })).json.session.name;
});

test('a return of 1: from line 1 only, at its rate; the goods from its shipment line (by item, 1 from each line: 2 back, refunded twice)', async (t) => {
  t.deepEqual(await left(), [[2, 2], [1, 1]], 'till-return-source: per line');
  const one = await giveBack(1);
  t.deepEqual(
    [one.status, one.json.sale?.payments?.map((p: Any) => p.amount), one.json.sale?.receipt?.grandTotal],
    [200, ['50000.00'], '-50000'],
    `refunded 50,000 (${JSON.stringify(one.json).slice(0, 140)})`
  );
  t.deepEqual(await rowsOf('SalesInvoiceItem', one.json.sale.invoice), [[-1, 50000]], 'the credit note: 1 of line 1, at 50,000');
  t.deepEqual((await rowsOf('ShipmentItem', one.json.sale.shipment?.name ?? one.json.sale.shipment)).map((r) => r[0]), [-1], 'the goods: 1');
  t.deepEqual(await left(), [[2, 1], [1, 1]], 'left: 1 on each line (the draft counted)');
});

test("a return of 2 in the same session: line 1's last and line 2's, each at its rate; the goods per line, the draft taken off", async (t) => {
  // Asked as two lines of 1: an item asked twice is summed.
  const two = await giveBack(1, 1);
  t.deepEqual(
    [two.status, two.json.sale?.payments?.map((p: Any) => p.amount)],
    [200, ['95000.00']],
    `refunded 50,000 + 45,000 (${JSON.stringify(two.json).slice(0, 140)})`
  );
  t.deepEqual(await rowsOf('SalesInvoiceItem', two.json.sale.invoice), [[-1, 50000], [-1, 45000]], 'the credit note: 1 of each line');
  const goods = await mainFyo().db.getAllRaw('ShipmentItem', {
    fields: ['quantity', 'idx'],
    filters: { parent: String(two.json.sale.shipment?.name ?? two.json.sale.shipment) },
    orderBy: 'idx',
    order: 'asc',
  });
  t.deepEqual(goods.map((r: Any) => Number(r.quantity)), [-1, -1], "the goods: 1 per shipment line (line 1's other unit, line 2's)");
  t.deepEqual(await left(), [[2, 0], [1, 0]], 'nothing left');
  const more = await giveBack(1);
  t.deepEqual(
    [more.status, more.json.code, more.json.details?.returnable],
    [409, 'RETURN_EXCEEDS_SOLD', 0],
    `a third: refused, 0 left of the item (${JSON.stringify(more.json).slice(0, 160)})`
  );
});

test('the session posts: both credit notes and both goods returns; stock back to 10; nothing left once posted', async (t) => {
  const posted = await closeAndPost(n.s2, 1);
  t.equal(posted.status, 200, `the returns post, none past its line (${JSON.stringify(posted.json).slice(0, 160)})`);
  t.equal(await stockOnHand(), 10, 'stock: 7 + 3');
  n.s2 = (await till('', { idempotencyKey: key(), till: 'R Quầy', openedBy: 'Owner', openingCount: [{ denomination: '100000', count: 1 }] })).json.session.name;
  t.deepEqual(await left(), [[2, 0], [1, 0]], 'posted: nothing left per line');
});

test('verifier-2 r96: a return posted in one session, then the rest in the next: the goods per shipment line, not a return of the return', async (t) => {
  // A second sale, the same two lines, in the open session; posted.
  const sold = await till(`/${n.s2}/sales`, {
    idempotencyKey: key(),
    customer: 'R Khách',
    draftedBy: 'Owner',
    lines: [
      { item: 'R Hàng', quantity: 2 },
      { item: 'R Hàng', quantity: 1, rate: '45000' },
    ],
    payments: [{ method: 'Cash', amount: '145000' }],
    expectedGrandTotal: '145000',
  });
  n.sale = sold.json.sale.invoice as string;
  t.equal((await closeAndPost(n.s2, 2)).status, 200, 'the sale posts');
  t.equal(await stockOnHand(), 7, 'stock: 10 − 3');
  const next = async () =>
    (n.s2 = (await till('', { idempotencyKey: key(), till: 'R Quầy', openedBy: 'Owner', openingCount: [{ denomination: '100000', count: 1 }] })).json.session.name);
  await next();
  const one = await giveBack(1);
  t.equal(one.status, 200, 'a return of 1');
  t.equal((await closeAndPost(n.s2, 1)).status, 200, 'its session posts (the goods return posted; since #67 its backReference is the credit note)');
  t.equal(await stockOnHand(), 8, 'stock: 8');
  await next();
  t.deepEqual(await left(), [[2, 1], [1, 1]], 'the next session: 1 left on each line');
  const rest = await giveBack(2);
  t.deepEqual(await rowsOf('SalesInvoiceItem', rest.json.sale.invoice), [[-1, 50000], [-1, 45000]], 'the credit note: 1 of each line');
  const goods = await mainFyo().db.getAllRaw('ShipmentItem', {
    fields: ['quantity', 'idx'],
    filters: { parent: String(rest.json.sale.shipment?.name ?? rest.json.sale.shipment) },
    orderBy: 'idx',
    order: 'asc',
  });
  t.deepEqual(
    goods.map((r: Any) => Number(r.quantity)),
    [-1, -1],
    "the goods: 1 per line of the sale's shipment (a return of the earlier goods return gave one line of +1)"
  );
  t.equal((await closeAndPost(n.s2, 1)).status, 200, 'its session posts');
  t.equal(await stockOnHand(), 10, 'stock: back to 10 (3 sold, 3 back)');
});

test('#66 × #67 (lead r126): a return of line 1 discarded, then the same return again: it takes line 1; one return posts', async (t) => {
  const fyo = mainFyo();
  const cogs = ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: '632' } })) as Any[])[0].name;
  const cogsBalance = async () =>
    ((await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['debit', 'credit'], filters: { account: cogs, reverted: false } })) as Any[]).reduce(
      (a, r) => a + Number(r.debit) - Number(r.credit),
      0
    );
  const next = async () =>
    (n.s2 = (await till('', { idempotencyKey: key(), till: 'R Quầy', openedBy: 'Owner', openingCount: [{ denomination: '100000', count: 1 }] })).json.session.name);
  await next();
  const sold = await till(`/${n.s2}/sales`, {
    idempotencyKey: key(),
    customer: 'R Khách',
    draftedBy: 'Owner',
    lines: [
      { item: 'R Hàng', quantity: 2 },
      { item: 'R Hàng', quantity: 1, rate: '45000' },
    ],
    payments: [{ method: 'Cash', amount: '145000' }],
    expectedGrandTotal: '145000',
  });
  n.sale = sold.json.sale.invoice as string;
  t.equal((await closeAndPost(n.s2, 2)).status, 200, 'a sale of 2 + 1 posts');
  const stock0 = await stockOnHand();
  const cogs0 = await cogsBalance();
  await next();

  const first = await giveBack(1);
  t.deepEqual(await left(), [[2, 1], [1, 1]], 'a return of 1: line 1');
  const gone = await till(`/${n.s2}/sales/${first.json.sale.invoice as string}/discard`, {
    idempotencyKey: key(),
    discardedBy: 'Owner',
    reason: 'the customer kept it',
  });
  t.equal(gone.status, 200, `the return discarded (${JSON.stringify(gone.json).slice(0, 120)})`);
  t.deepEqual(
    (await fyo.db.getAllRaw('Shipment', { fields: ['name'], filters: { tillSession: n.s2 } })).length,
    0,
    'its goods return went with it (#67)'
  );
  t.deepEqual(await left(), [[2, 2], [1, 1]], 'line 1 is free again');

  const again = await giveBack(1);
  t.deepEqual(await rowsOf('SalesInvoiceItem', again.json.sale.invoice), [[-1, 50000]], 'the same return again: line 1, at 50,000');
  const goods = await fyo.db.getAllRaw('ShipmentItem', {
    fields: ['quantity'],
    filters: { parent: String(again.json.sale.shipment?.name ?? again.json.sale.shipment) },
  });
  t.deepEqual(goods.map((r: Any) => Number(r.quantity)), [-1], 'its goods: 1');
  t.equal((await closeAndPost(n.s2, 1)).status, 200, 'the session posts');
  t.deepEqual(
    [await stockOnHand() - stock0, await cogsBalance() - cogs0],
    [1, -30000],
    'stock +1 and cost of sales −30,000 (1 at the receipt cost): one return only'
  );
  const left1 = async (parent: string) =>
    ((await fyo.db.getAllRaw('SalesInvoiceItem', { fields: ['stockNotTransferred', 'idx'], filters: { parent }, orderBy: 'idx', order: 'asc' })) as Any[]).map(
      (r) => Number(r.stockNotTransferred)
    );
  t.deepEqual(await left1(again.json.sale.invoice), [0], "the note's goods left: 0");
  t.deepEqual(await left1(n.sale), [0, 0], "the sale's left to ship: 0 on both lines");
});

test('close', async () => {
  await running.close();
  // Its temp company folder too, as testTillCashierRules does.
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
});
