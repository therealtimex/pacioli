/**
 * Issue 222, follow-up S3-3: two tills each hold a return of one sale. The
 * one recorded first posts first (Invoice.validateNoTillReturnWaiting), so
 * the later one is worked out, paid back and approved counting it
 * (Invoice.pendingTillReturnsBefore). Paid back without it, the later one
 * was always refused at its close as changed, and had to be discarded and
 * recorded again. Synthetic Vietnam company, two tills (two POS profiles),
 * through the till's own API.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { accountName, setupVnTestFyo } from './vnFixture';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-till-two-tills-222';
type Any = any;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const CUSTOMER = 'Khách Hai Quầy';
let seq = 0;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: new Date().getFullYear() });

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};
const key = () => `till-two-tills-222-${++seq}-abcdefgh`;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(),
      agentId: 'till-agent',
      reason: 'two tills test',
      ...input,
    })
  ).result as Any;
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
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

async function open(tillName: string) {
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
    till: tillName,
  });
  if (opened.status !== 200) throw new Error(JSON.stringify(opened.payload));
  return opened.payload.session.name as string;
}

const post = (batch: string) => approvals(batch, 'post', { postedBy: 'Mai' });

/** Close, approve and post a session: where it stopped, and the batch. */
async function closeAndPost(session: string) {
  const c = await till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: [{ denomination: '500000', count: 1 }],
    closedBy: 'Mai',
  });
  if (c.status !== 200) return { step: 'close', payload: c.payload };
  const batch = c.payload.batch.id as string;
  const d = await approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
  if (d.status !== 200) return { step: 'decide', payload: d.payload, batch };
  const p = await post(batch);
  return {
    step: p.status === 200 && p.payload.result?.complete ? 'done' : 'post',
    payload: p.payload,
    batch,
  };
}

async function giveBack(session: string, sale: string) {
  const r = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines: [{ item: 'Trà Hai', quantity: 1 }],
    refundMethod: 'Cash',
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  return r.payload.sale.invoice as string;
}

/** A sale of 2, paid in cash, whose halves round apart (54,999 + 55,000). */
async function sell() {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
  }) as Any;
  await sale.append('items', {
    item: 'Trà Hai',
    quantity: 2,
    rate: fyo.pesa(99999),
    tax: 'VAT-10-OUT',
    itemDiscountPercent: 50,
  });
  await sale.sync();
  const pay = fyo.doc.getNewDoc('Payment', {
    party: CUSTOMER,
    date: daysAgo(4),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: sale.account,
    paymentAccount: accountName('1111'),
    amount: sale.grandTotal,
  }) as Any;
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: sale.name,
    amount: sale.grandTotal,
  });
  await pay.sync();
  await postAgent([sale, pay]);
  return sale as Invoice;
}

/** A credit note as saved, what the till paid for it, and if it posted. */
async function read(note: string) {
  const d = (await fyo.doc.getDoc('SalesInvoice', note, {
    skipDocumentCache: true,
  } as Any)) as Any;
  const p = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['amount'],
    filters: { referenceName: note },
  })) as Any[];
  return {
    saved: Math.abs(d.grandTotal.float as number),
    paid: p.reduce((a, x) => a + Math.abs(Number(x.amount)), 0),
    posted: !!d.submitted,
  };
}

const env = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

test('setup: two tills', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Trà Hai',
      rate: fyo.pesa(99999),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: accountName('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  } as Any);
  await fyo.doc.getNewDoc('Location', { name: 'Quầy chính' }).sync();
  for (const name of ['Front Till', 'Back Till'])
    await fyo.doc
      .getNewDoc('POSProfile', { name, inventory: 'Quầy chính' })
      .sync();
  t.end();
});

test('the later till counts the earlier till’s return, and posts the first time', async (t) => {
  const sale = await sell();
  const front = await open('Front Till');
  const back = await open('Back Till');
  const rf = await giveBack(front, sale.name!);
  const rb = await giveBack(back, sale.name!);
  const later = (await fyo.doc.getDoc('SalesInvoice', rb)) as Invoice;
  t.deepEqual(
    (await later.pendingTillReturnsBefore(sale)).map((r) => r.name),
    [rf],
    "the back till's return counts the front's, recorded before it"
  );
  const earlier = (await fyo.doc.getDoc('SalesInvoice', rf)) as Invoice;
  t.deepEqual(
    (await earlier.pendingTillReturnsBefore(sale)).map((r) => r.name),
    [],
    "the front's counts none: the back's came later"
  );
  const [f, b] = [await read(rf), await read(rb)];
  t.equal(
    f.saved + b.saved,
    Math.abs(sale.grandTotal!.float),
    `the two take the whole sale between them (${f.saved} + ${b.saved})`
  );
  t.equal((await closeAndPost(front)).step, 'done', 'the front till posts');
  const second = await closeAndPost(back);
  t.equal(
    second.step,
    'done',
    `the back till posts on its first close${
      second.step === 'done'
        ? ''
        : ` (${JSON.stringify(second.payload).slice(0, 500)})`
    }`
  );
  for (const [name, r] of [
    [rf, await read(rf)],
    [rb, await read(rb)],
  ] as const)
    t.deepEqual(
      [r.posted, r.saved],
      [true, r.paid],
      `${name} posted at what the till paid (${r.paid})`
    );
  t.end();
});

test('the later till closed first waits, then posts as approved, nothing recorded again', async (t) => {
  const sale = await sell();
  const front = await open('Front Till');
  const back = await open('Back Till');
  const rf = await giveBack(front, sale.name!);
  const rb = await giveBack(back, sale.name!);
  // Not approved while it can't post (issue 259).
  const early = await closeAndPost(back);
  t.equal(early.step, 'decide', 'the back till closes; not approved yet');
  t.match(
    JSON.stringify(early.payload),
    new RegExp(`has a return waiting in till session ${front}, ${rf}`),
    "its return waits for the front's"
  );
  // Approved before issue 259.
  const approved = await approvedEarlier(() =>
    approvals(early.batch!, 'decide', {
      decision: 'approve',
      approverId: 'Mai',
      approverKind: 'human',
      reason: 'counted',
    })
  );
  t.equal(approved.status, 200, 'an older version approved it…');
  const first = await post(early.batch!);
  t.match(
    JSON.stringify(first.payload),
    new RegExp(`has a return waiting in till session ${front}, ${rf}`),
    "…but its return waits for the front's"
  );
  t.equal((await closeAndPost(front)).step, 'done', 'the front till posts');
  const again = await post(early.batch!);
  t.ok(
    again.status === 200 && again.payload.result?.complete,
    `the back till's batch, posted again, completes (${JSON.stringify(
      again.payload
    ).slice(0, 300)})`
  );
  for (const [name, r] of [
    [rf, await read(rf)],
    [rb, await read(rb)],
  ] as const)
    t.deepEqual(
      [r.posted, r.saved],
      [true, r.paid],
      `${name} posted at what the till paid (${r.paid})`
    );
  t.end();
});

test('a draft return outside any till, made before, is not counted', async (t) => {
  const sale = await sell();
  const desk = withReturnReason((await sale.getReturnDoc()) as Doc) as Any;
  await desk.items[0].set('quantity', -1);
  await desk.sync();
  const front = await open('Front Till');
  const rf = await giveBack(front, sale.name!);
  const r = (await fyo.doc.getDoc('SalesInvoice', rf)) as Invoice;
  t.deepEqual(
    (await r.pendingTillReturnsBefore(sale)).map((x) => x.name),
    [],
    `the till's return counts no draft outside a till (${String(desk.name)})`
  );
  t.equal(
    (await read(rf)).saved,
    54999,
    'it gives back the first half, as if alone'
  );
  t.equal((await closeAndPost(front)).step, 'done', 'the till posts');
  await desk.delete();
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', env.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', env.agent],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  t.end();
});
