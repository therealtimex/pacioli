/**
 * Issue 415: the cancel of a goods return that later goods counted on is
 * refused when it is asked for and when it is approved, with the words that
 * posting has, by the same function. A request that waits can still be read and
 * rejected, and one that was approved before is refused when it posts.
 */
import test from 'tape';
import type { PostingGate } from 'models/posting/gate';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import type { Any } from './vatCompany287';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
const HUMAN = { approverId: 'human-1', approverKind: 'human' as const };

/** The books are made without approvals; the cancels here need one. */
const cancelsGate: PostingGate = {
  ...approvalsPostingGate,
  check: async (request, fyo) =>
    request.action === 'cancel'
      ? approvalsPostingGate.check(request, fyo)
      : { allow: true, ref: 'made up' },
};

/**
 * At average cost: a receipt at two prices, and a bill at two others, or at the
 * same ones less `off` percent.
 */
async function books(off = 0) {
  const g = await goods('MovingAverage', 'tt133', cancelsGate);
  const { fyo } = g;
  const item = await g.item();
  let d = 0;
  const at = () => `2026-11-${String(++d).padStart(2, '0')}`;
  const get = async (type: string, name: string) =>
    (await fyo.doc.getDoc(type, name, { skipDocumentCache: true })) as Any;
  const receipt = (await g.receive(
    [100000, 120000].map((rate) => ({ item, quantity: 5, rate })),
    at()
  )) as Any;
  const bill = await g.post(
    BILL,
    {
      ...{ party: 'NCC', date: day(at()), account: g.acc('331') },
      ...{ backReference: receipt.name, discountPercent: off },
    },
    (off ? [100000, 120000] : [110000, 130000]).map((rate) => ({
      ...{ item, quantity: 5, rate, tax: VAT, account: g.acc('3389') },
    }))
  );
  /** A debit note for one unit of the line, and its goods return. */
  const sendBack = async (line: number): Promise<string> => {
    const note = (await g.write('create_draft_credit_note', {
      ...{ invoiceType: BILL, invoice: bill.name, date: at() },
      ...{ returnReason: 'Hàng lỗi', lines: [{ item, line, quantity: 1 }] },
    })) as Any;
    await (await get(BILL, note.name)).submit();
    const { drafts } = (await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: BILL, note: note.name, date: at() },
    })) as Any;
    await (await get(RECEIPT, drafts[0].name)).submit();
    return drafts[0].name as string;
  };
  const of = (name: string, schemaName = RECEIPT) => ({ schemaName, name });
  const ask = async (name: string, type = RECEIPT) =>
    (
      (await g.write('request_approval', {
        ...of(name, type),
        action: 'cancel',
      })) as Any
    ).approval.id as string;
  const decide = (id: string, decision: 'approve' | 'reject') =>
    decideApproval(fyo, id, { decision, reason: 'checked', ...HUMAN }, TOKEN);
  const statusOf = async (id: string) =>
    (await fyo.getValue('AgentApproval', id, 'status')) as string;
  const cancel = (name: string) => g.write('cancel_document', of(name));
  const read = (id: string) => g.read('get_approval', { id });
  const isCancelled = async (name: string) =>
    !!Number(await fyo.getValue(RECEIPT, name, 'cancelled'));
  /** The core's own words, without a request. */
  const core = async (name: string, type = RECEIPT) =>
    (await get(type, name)).cancel();
  const billName = bill.name as string;
  return {
    ...{ sendBack, ask, decide, statusOf, cancel, read, isCancelled, core },
    billName,
  };
}

const refusal = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  return { message: 'not refused' };
};

test('415: a cancel that waits, when later goods went back', async (t) => {
  const b = await books();
  const first = await b.sendBack(1);
  const waits = await b.ask(first);
  const second = await b.sendBack(2);

  const words = (await refusal(() => b.core(first))).message as string;
  t.ok(
    words.startsWith(`First cancel goods return ${second}, then ${first}`),
    words
  );
  const approve = await refusal(() => b.decide(waits, 'approve'));
  t.ok(approve.message.includes(words), 'approved: refused, in the same words');
  const { reason, cancelFirst } = approve.details ?? {};
  t.equal(reason, 'LATER_GOODS_COUNTED_ON_IT', 'the reason');
  t.deepEqual(cancelFirst, [{ schemaName: RECEIPT, name: second }], 'and what');
  t.equal(await b.statusOf(waits), 'pending', 'it still waits');
  t.ok(JSON.stringify(await b.read(waits)).includes(first), 'it can be read');
  await b.decide(waits, 'reject');
  t.equal(await b.statusOf(waits), 'rejected', 'and rejected');

  await closeAll();
  t.end();
});

test('415: what posting says first, the request and Approve say too', async (t) => {
  // Later goods counted on the bill, and something else is in the way as well.
  for (const [off, why] of [
    [0, 'its debit notes'],
    [10, 'goods that went back at the price less its discount'],
  ] as const) {
    const b = await books(off);
    const waits = await b.ask(b.billName, BILL);
    await b.sendBack(1);
    await b.sendBack(2);
    const posting = await refusal(() => b.core(b.billName, BILL));
    const words = posting.message as string;
    t.ok(words.includes(b.billName) && !words.startsWith('First'), words);
    const approve = await refusal(() => b.decide(waits, 'approve'));
    t.ok(approve.message.includes(words), `Approve: ${why}`);
    await b.decide(waits, 'reject');
    const other = await books(off);
    await other.sendBack(1);
    await other.sendBack(2);
    const asked = await refusal(() => other.ask(other.billName, BILL));
    const its = await refusal(() => other.core(other.billName, BILL));
    t.ok(asked.message.includes(its.message), `the request: ${why}`);
    await closeAll();
  }
  t.end();
});

test('415: a cancel approved before later goods went back', async (t) => {
  const b = await books();
  const first = await b.sendBack(1);
  const id = await b.ask(first);
  await b.decide(id, 'approve');
  const second = await b.sendBack(2);
  const words = (await refusal(() => b.core(first))).message as string;
  const posting = await refusal(() => b.cancel(first));
  t.ok(posting.message.includes(words), `refused as it posts: ${words}`);
  const { reason, cancelFirst } = posting.details ?? {};
  t.equal(reason, 'LATER_GOODS_COUNTED_ON_IT', 'the reason');
  t.deepEqual(cancelFirst, [{ schemaName: RECEIPT, name: second }], 'and what');
  t.equal(await b.statusOf(id), 'approved', 'its approval stays');
  t.notOk(await b.isCancelled(first), 'and the goods return, too');

  const undo = await b.ask(second);
  await b.decide(undo, 'approve');
  await b.cancel(second);
  await b.cancel(first);
  t.ok(await b.isCancelled(first), 'the way on, with the same approval');
  await closeAll();
  t.end();
});

test('415: the newest is named first, and in that order each goes', async (t) => {
  const b = await books();
  const sent: string[] = [];
  for (const line of [1, 2, 1, 2]) sent.push(await b.sendBack(line));
  const refused = await refusal(() => b.ask(sent[0]));
  const said = refused.message as string;
  const names = [...sent].reverse();
  t.deepEqual(
    refused.details?.cancelFirst,
    names.slice(0, -1).map((name) => ({ schemaName: RECEIPT, name })),
    'the list'
  );
  const places = names.map((n) => said.indexOf(n));
  t.ok(
    places.every((p, i) => p >= 0 && (!i || p > places[i - 1])),
    said
  );
  t.ok(said.endsWith('No approval was requested.'), 'and nothing is asked');
  for (const name of names) {
    await b.decide(await b.ask(name), 'approve');
    await b.cancel(name);
    t.ok(await b.isCancelled(name), `${name} is cancelled`);
  }
  await closeAll();
  t.end();
});

/**
 * Issue 404, at average cost: the first goods return left a difference in the
 * stock, and a later goods return or another receipt's bill counted on it.
 */
for (const [later, isWaiting] of [
  ['goods return', true],
  ['goods return', false],
  ['bill', true],
  ['bill', false],
] as const)
  test(`404: a cancel under a later ${later}, ${
    isWaiting ? 'asked before it' : 'asked after it'
  }`, async (t) => {
    const g = (await goods('MovingAverage', 'household', cancelsGate)) as Any;
    const { fyo } = g;
    const isBill = later === 'bill';
    const item = await g.item();
    let d = 0;
    const at = () => `2026-11-${String(++d).padStart(2, '0')}`;
    const receive = (quantity: number) =>
      g.receive([{ item, quantity, rate: 120000 }], at());
    const billOf = (receipt: Any, quantity: number) =>
      g.post(
        BILL,
        {
          ...{ party: 'NCC', date: day(at()), account: g.acc('331') },
          backReference: receipt.name,
        },
        [
          {
            ...{ item, account: g.acc('3389'), rate: 120000 },
            ...{ tax: VAT, quantity },
          },
        ]
      );
    const one = await receive(isBill ? 11 : 6);
    const two = isBill ? await receive(10) : null;
    const bill = await billOf(one, isBill ? 4 : 2);
    await g.ship(item, at(), isBill ? 20 : 5);
    await g.noteOf(bill, at(), { [item]: 1 });
    const back = (await g.sendBack(one, item, at(), 1, 120000)).name as string;

    const of = (name: string, schemaName = RECEIPT) => ({ schemaName, name });
    const ask = async (its: Any) =>
      (await g.write('request_approval', { ...its, action: 'cancel' })).approval
        .id as string;
    const decide = (id: string, decision: 'approve') =>
      decideApproval(fyo, id, { decision, reason: 'checked', ...HUMAN }, TOKEN);
    const waits = isWaiting ? await ask(of(back)) : null;
    if (!isBill) await receive(6);
    const last = isBill
      ? await billOf(two, 5)
      : await g.sendBack(one, item, at(), 3, 120000);
    const its = of(last.name as string, isBill ? BILL : RECEIPT);

    // A request that waits is refused at its approval, a new one at once.
    const said = await refusal(() =>
      waits ? decide(waits, 'approve') : ask(of(back))
    );
    const words = `First cancel ${later} ${its.name}, then ${back}`;
    t.ok(said.message.includes(words), said.message);

    // The way on, to its end.
    for (const x of [its, of(back)]) {
      const id = (x !== its && waits) || (await ask(x));
      await decide(id, 'approve');
      await g.write('cancel_document', x);
      const gone = await fyo.getValue(x.schemaName, x.name, 'cancelled');
      t.ok(Number(gone), `${x.name} is cancelled`);
    }
    await closeAll();
    t.end();
  });
