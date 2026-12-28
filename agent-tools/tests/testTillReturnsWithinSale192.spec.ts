/**
 * Issue 192: the till pays back what was paid, however the goods come back.
 *
 * 2 sold at 99,999 less 50%, 109,999 with VAT, and returned one at a time:
 * the till paid back 54,999 and then 109,999 in cash, and the session was
 * approved and posted so. Of 4 sold, the second one back did it. Each return
 * is made, closed, approved and posted in a session of its own.
 *
 * A synthetic VND company; all names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { makeCredential, revokeCredential } from '../../server/credentials';
import { decideApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { invokeAgentTool } from '../invoke';
import { NO_PASSKEY_COLUMNS } from '../passkeyDecision';
import { approvalsPostingGate } from '../postingGate';
import { outsideBooksOf, outsideBooksWords } from '../redeemedReturn';
import { handleTillRequest } from '../till/tillHttp';
import { discardSale } from '../till/tillWrites';
import { tillSessionView } from '../till/tillViews';
import { knexOf } from './dbFailures';
import { ownerBrowser } from './ownerBrowser414';
import { sharedAsBefore } from './returnsWithin';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-till-return-within-01';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const CUSTOMER = 'Khách Trả';
const TEA = 'Trà Trả';
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: new Date().getFullYear() });

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `till-return-within-${tool}-${++seq}`,
      agentId: 'till-agent',
      reason: 'till returns test',
      ...input,
    })
  ).result as Any;
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const key = () => `till-return-within-key-${++seq}-abcdefgh`;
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

async function open() {
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
  });
  if (opened.status !== 200) throw new Error(JSON.stringify(opened.payload));
  return opened.payload.session.name as string;
}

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

test('setup: a service at 99,999 with 10% VAT, line discounts on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: TEA,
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
  ).setAndSync({ enableDiscounting: true } as Any);
  t.pass('ready');
});

async function sell(quantity: number, owes = 0) {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
  }) as Any;
  await sale.append('items', {
    item: TEA,
    quantity,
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
    amount: sale.grandTotal.sub(owes),
  }) as Any;
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: sale.name,
    amount: sale.grandTotal.sub(owes),
  });
  await pay.sync();
  await postAgent([sale, pay]);
  return sale;
}

/** What is paid back for 1 unit, in cash, and what its note says. */
async function giveBack(session: string, sale: string, by = 'Cash') {
  const ret = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines: [{ item: TEA, quantity: 1 }],
    refundMethod: by,
  });
  if (ret.status !== 200) throw new Error(JSON.stringify(ret.payload));
  const note = ret.payload.sale.invoice as string;
  const read = async () => {
    const [doc] = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['grandTotal', 'submitted'],
      filters: { name: note },
    })) as Any[];
    const paid = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['parent', 'amount'],
      filters: { referenceName: note },
    })) as Any[];
    const [payment] = (await fyo.db.getAllRaw('Payment', {
      fields: ['amount', 'submitted'],
      filters: { name: paid[0]?.parent ?? '' },
    })) as Any[];
    return [
      Math.abs(Number(doc.grandTotal)),
      Number(payment?.amount),
      !!doc.submitted && !!payment?.submitted,
    ];
  };
  return { note, read };
}

test('returned one at a time, a session each: the till pays back what was paid', async (t) => {
  for (const [quantity, amounts] of [
    [2, [54999, 55000]],
    [4, [54999, 54999, 54999, 55001]],
  ] as [number, number[]][]) {
    const sale = await sell(quantity);
    const paid = Number(sale.grandTotal.float);
    t.equal(
      amounts.reduce((a, b) => a + b, 0),
      paid,
      `${quantity} sold, paid ${paid}`
    );
    for (const [i, amount] of amounts.entries()) {
      const session = await open();
      const { read } = await giveBack(session, sale.name);
      t.deepEqual(
        await read(),
        [amount, amount, false],
        `return ${i + 1} of ${quantity}: ${amount} in cash`
      );
      await closeAndPost(session);
      t.deepEqual(await read(), [amount, amount, true], 'posted as paid');
    }
  }
});

/**
 * Runs `work` as v0.4.19 to v0.4.25 did: the return loses its line's
 * discount, and nothing compares what it gives back (without the lines it
 * takes from, the limit has nothing to compare).
 */
async function asBefore<T>(work: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const { getReturnTakes, getReturnDoc } = model;
  model.getReturnTakes = async () => [[]];
  model.getReturnDoc = async function () {
    const doc = await getReturnDoc.call(this);
    for (const item of doc.items) await item.set('itemDiscountPercent', 0);
    return doc;
  };
  try {
    return await work();
  } finally {
    Object.assign(model, { getReturnTakes, getReturnDoc });
  }
}

const closeOnly = (session: string) =>
  till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: [{ denomination: '500000', count: 1 }],
    closedBy: 'Mai',
  });
const approve = (batch: string) =>
  approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Mai',
    approverKind: 'human',
    reason: 'counted',
  });
const post = (batch: string) => approvals(batch, 'post', { postedBy: 'Mai' });
const discard = (session: string, invoice: string) =>
  till([session, 'sales', invoice, 'discard'], {
    idempotencyKey: key(),
    discardedBy: 'Mai',
    reason: 'gave back too much',
  });
const held = async (session: string) =>
  (
    ((await tillSessionView(fyo, session)) as Any).session.heldPointsReturns ??
    []
  ).map((h: Any) => [
    h.invoice,
    h.step,
    h.canDiscard,
    h.overSale,
    Number(h.paidBack),
    Number(h.tooMuch),
  ]);
const posted = async (name: string) =>
  (
    (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['submitted'],
      filters: { name },
    })) as Any[]
  ).map((r) => !!r.submitted);

test('approved before the update, with two wrong returns and a right one: it stops, and has a way out', async (t) => {
  const sale = await sell(6);
  const session = await open();
  const right = await giveBack(session, sale.name);
  const [first, second] = await asBefore(async () => [
    await giveBack(session, sale.name),
    await giveBack(session, sale.name, 'Bank'),
  ]);
  let batch = '';
  await asBefore(async () => {
    batch = (await closeOnly(session)).payload.batch.id;
    t.equal((await approve(batch)).status, 200, 'approved as it was');
  });

  t.deepEqual(
    await held(session),
    [
      [first.note, 'post', false, true, 109999, 55000],
      [second.note, 'after', false, true, 109999, 55000],
    ],
    'the session shows both, what was paid and what was too much'
  );
  t.equal(
    (await discard(session, first.note)).status,
    409,
    'not tried yet: locked'
  );

  const stopped = (await post(batch)).payload.result;
  t.equal(stopped.stoppedAt?.name, first.note, 'posting stops at the first');
  t.deepEqual(await posted(first.note), [false], 'and it is not posted');
  const nothingMore =
    /hasn't been made again yet, make the return again once.* Hand over nothing: the customer already has the money/;
  t.match(
    JSON.stringify(stopped.stoppedAt),
    nothingMore,
    'it was paid out: why it stopped says so'
  );
  t.equal(
    (await discard(session, right.note)).status,
    409,
    'a right return stays locked'
  );
  const cashier = { login: 'fay', fullName: 'Fay', till: null } as Any;
  const asked = await discardSale(
    fyo,
    session,
    first.note,
    { idempotencyKey: key(), discardedBy: 'Fay', reason: 'wrong' },
    cashier
  ).catch((err: Any) => err);
  t.match(
    String(asked.message),
    /only the owner/,
    "nor by a cashier's sign-in"
  );
  const gone = await discard(session, first.note);
  t.equal(gone.status, 200, 'discarded');
  t.match(
    gone.payload.sale?.message ?? '',
    nothingMore,
    "the discard's answer gives the next step, for cash too"
  );
  t.deepEqual(
    (await held(session)).map((h: Any) => h.slice(0, 3)),
    [[second.note, 'discard', true]],
    'then the second'
  );
  t.equal((await discard(session, second.note)).status, 200, 'discarded too');
  t.equal(
    (await post(batch)).payload.result?.posted ?? 0,
    0,
    'the old approval posts nothing more'
  );

  const again = await closeOnly(session);
  t.equal(again.status, 200, 'closed again');
  t.notEqual(again.payload.batch.id, batch, 'with a new batch to approve');
  t.equal((await approve(again.payload.batch.id)).status, 200, 'approved');
  const done = (await post(again.payload.batch.id)).payload.result;
  t.equal(done.complete, true, 'and it posts to the end');
  t.deepEqual(await posted(right.note), [true], 'the right return with it');
  const view = ((await tillSessionView(fyo, session)) as Any).session;
  t.equal(view.status, 'posted', 'the session has ended');
  const told = (r: Any) => [
    r.invoice,
    Number(r.paidBack),
    Number(r.tooMuch),
    (r.outsideDrawer ?? []).map((o: Any) => [o.method, Number(o.amount)]),
  ];
  const both = [
    [first.note, 109999, 55000, []],
    [second.note, 109999, 55000, [['Bank', 109999]]],
  ];
  t.deepEqual(
    [
      view.section.pointsReturns.map((r: Any) => told(r).slice(0, 3)),
      view.outsideBooks.map((o: Any) => [
        o.invoice,
        o.method,
        Number(o.amount),
        !!o.cash,
      ]),
    ],
    [
      both.map((r) => r.slice(0, 3)),
      [
        [first.note, 'Cash', 109999, true],
        [second.note, 'Bank', 109999, false],
      ],
    ],
    'the session still says what was paid back, in cash and by bank'
  );
  const records = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['note', 'created'],
    filters: { targetName: session, kind: 'TillSaleDiscarded' },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    records.map((r) => told(JSON.parse(String(r.note)).pointsReturn)),
    both,
    "and so do the discards' audit records"
  );

  // Made again, in a later session: what is still to be done, by discard.
  const next = await open();
  const left = async () =>
    (
      ((await tillSessionView(fyo, session)) as Any).session.outsideBooks ?? []
    ).map((o: Any) => [
      o.invoice,
      o.method,
      o.madeAgain ?? null,
      ...(o.otherWay ? ['other way'] : []),
    ]);
  const back = async (quantity: number, refundMethod: string) => {
    const out = await till([next, 'returns'], {
      idempotencyKey: key(),
      draftedBy: 'Mai',
      returnAgainst: sale.name,
      lines: [{ item: TEA, quantity }],
      refundMethod,
    });
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    return out.payload.sale.invoice as string;
  };
  await back(2, 'Cash');
  t.deepEqual(
    await left(),
    [
      [first.note, 'Cash', null],
      [second.note, 'Bank', null],
    ],
    '2 units back, another return of the sale: neither is made again'
  );
  const two = await back(1, 'Bank');
  t.deepEqual(
    await left(),
    [
      [first.note, 'Cash', null],
      [second.note, 'Bank', two],
    ],
    '1 unit back by bank: that one is made again, with its rest to record'
  );
  const one = await back(1, 'Cash');
  t.deepEqual(
    await left(),
    [
      [first.note, 'Cash', one],
      [second.note, 'Bank', two],
    ],
    'and one in cash: by which return'
  );
  const words = async () =>
    outsideBooksWords(await outsideBooksOf(fyo, session));
  t.ok(
    (await words()).startsWith(` ${first.note} was made again as ${one}. `),
    'for an agent: of the cash only that'
  );
  t.match(
    await words(),
    new RegExp(
      `was made again as ${two}\\. If the books don't have the other 55,?000(\\.00)? yet, record it`
    ),
    'and by bank, what is left to record'
  );
  // A record of v0.4.26 doesn't have the goods: by the amount that was right.
  const { getAllRaw } = fyo.db as Any;
  let alsoSold: Any[] = [];
  (fyo.db as Any).getAllRaw = async function (schema: string, options: Any) {
    const rows = (await getAllRaw.call(this, schema, options)) as Any[];
    if (schema === 'SalesInvoiceItem') return [...rows, ...alsoSold];
    if (schema !== 'AuditRecord') return rows;
    return rows.map((r) => {
      const note = JSON.parse(String(r.note ?? '{}'));
      if (!note.pointsReturn) return r;
      t.deepEqual(
        note.pointsReturn.goods,
        [{ item: TEA, quantity: 1 }],
        'the record has the goods'
      );
      delete note.pointsReturn.goods;
      return { ...r, note: JSON.stringify(note) };
    });
  };
  try {
    t.deepEqual(
      await left(),
      [
        [first.note, 'Cash', one],
        [second.note, 'Bank', two],
      ],
      'the same without, and not the one of another amount'
    );
    alsoSold = [{ parent: sale.name, item: 'Cake', quantity: 1 }];
    t.deepEqual(
      await left(),
      [
        [first.note, 'Cash', null],
        [second.note, 'Bank', null],
      ],
      'a sale of two items: the amount alone is no proof'
    );
  } finally {
    (fyo.db as Any).getAllRaw = getAllRaw;
  }
  t.equal((await discard(next, one)).status, 200, 'one of them discarded');
  t.deepEqual(
    await left(),
    [
      [first.note, 'Cash', null],
      [second.note, 'Bank', two],
    ],
    'then the one in cash is to be made again once more'
  );
  const three = await back(1, 'Bank');
  t.deepEqual(
    await left(),
    [
      [first.note, 'Cash', three, 'other way'],
      [second.note, 'Bank', two],
    ],
    'made again by bank: not to be repeated, but to be corrected'
  );
  t.match(
    await words(),
    new RegExp(
      `${three}, but recorded with another payment method than the money was paid back by\\. The owner or the accountant has to correct it`
    ),
    'and an agent hears it'
  );
  await closeAndPost(next);
});

/**
 * Issue 213: runs `work` as if the till's return had its lines above zero.
 * No version's till made one; a file brought over could hold it.
 */
async function positive<T>(work: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const own = {
    negateReturnLines: model.negateReturnLines,
    hasPositiveReturnLine: model.hasPositiveReturnLine,
    getReturnTakes: model.getReturnTakes,
    sync: model.sync,
  };
  model.negateReturnLines = () => undefined;
  model.hasPositiveReturnLine = () => false;
  model.getReturnTakes = async () => [[]];
  model.sync = async function () {
    if (this.isReturn && this.notInserted) {
      for (const item of this.items) item.quantity = Math.abs(item.quantity);
      await this.runFormulas();
    }
    return await own.sync.call(this);
  };
  try {
    return await work();
  } finally {
    Object.assign(model, own);
  }
}

test('issue 213: approved with returns saved above zero: it stops, says why, and the session can be finished', async (t) => {
  // 1 of 2: 109,999 less half is 54,999 with VAT; above zero the discount is
  // added and the VAT taken off.
  const sale = await sell(6);
  const session = await open();
  const right = await giveBack(session, sale.name);
  const [first, second] = await positive(async () => [
    await giveBack(session, sale.name),
    await giveBack(session, sale.name, 'Bank'),
  ]);
  const [paid] = await first.read();
  const tooMuch = Math.max(0, (paid as number) - 54999);
  const refused = await closeOnly(session);
  t.deepEqual(
    [refused.status, refused.payload.code],
    [409, 'SESSION_HOLDS_POINTS_RETURN'],
    'not closed with one in it'
  );
  t.match(
    refused.payload.error,
    /saved with a positive quantity, so its discount and tax go the wrong way and it can't post.*Discard \S+, then close.*hand over only what the new return gives back beyond that/,
    'says why, and what to do'
  );

  const batch = await positive(async () => {
    const { payload } = await closeOnly(session);
    const id = payload.batch.id as string;
    t.equal((await approve(id)).status, 200, 'approved as it was');
    return id;
  });
  t.deepEqual(
    (await held(session)).map((h: Any) => h.slice(0, 4)),
    [
      [first.note, 'post', false, true],
      [second.note, 'after', false, true],
    ],
    'the session holds both'
  );
  const shown = (await tillSessionView(fyo, session)) as Any;
  t.deepEqual(
    shown.session.heldPointsReturns.map((h: Any) => [
      h.positive,
      Number(h.paidBack),
      Number(h.tooMuch),
    ]),
    [
      [true, paid, tooMuch],
      [true, paid, tooMuch],
    ],
    'as returns saved above zero, with what was paid back'
  );
  const batchShown = (await describeBatch(
    fyo,
    (await getBatch(fyo, batch))!
  )) as Any;
  t.deepEqual(
    batchShown.summary.till.heldReturns.map((h: Any) => [
      h.invoice,
      h.positive,
    ]),
    [
      [first.note, true],
      [second.note, true],
    ],
    'the batch’s page marks both as saved above zero'
  );
  const { stoppedAt } = (await post(batch)).payload.result;
  t.equal(stoppedAt?.name, first.note, 'posting stops at the first');
  t.match(
    JSON.stringify(stoppedAt),
    /saved with a positive quantity.*discard it on the page of till session \S+, and the session can be closed.*make the return again once, paid back the same way.*hand over only what the new return gives back beyond that/,
    'and says how to finish'
  );
  const gone = await discard(session, first.note);
  t.equal(gone.status, 200, 'discarded');
  t.match(
    gone.payload.sale?.message ?? '',
    /make the return again once, paid back in cash\. The customer already has the [\d.]+: hand over only what the new return gives back beyond that\.$/,
    'the next step, in cash'
  );
  t.equal((await discard(session, second.note)).status, 200, 'the second too');
  const again = await closeOnly(session);
  t.equal(again.status, 200, 'closed again');
  t.equal((await approve(again.payload.batch.id)).status, 200, 'approved');
  t.equal(
    (await post(again.payload.batch.id)).payload.result.complete,
    true,
    'posted to the end'
  );
  const view = ((await tillSessionView(fyo, session)) as Any).session;
  t.deepEqual(
    [view.status, view.outsideBooks.map((o: Any) => [o.method, o.positive])],
    [
      'posted',
      [
        ['Cash', true],
        ['Bank', true],
      ],
    ],
    'the session has ended, and still says what is to be made again'
  );
  t.deepEqual(await posted(right.note), [true], 'the right return with it');

  const next = await open();
  const made = await giveBack(next, sale.name);
  t.equal((await made.read())[0], 54999, 'made again: what was paid');
  const after = ((await tillSessionView(fyo, session)) as Any).session;
  t.equal(
    after.outsideBooks.find((o: Any) => o.cash)?.madeAgain,
    made.note,
    'and the old session says by which'
  );
  await closeAndPost(next);
});

test('issue 213: one that paid back too little: nothing is called too much', async (t) => {
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
  }) as Any;
  await sale.append('items', {
    item: TEA,
    quantity: 2,
    rate: fyo.pesa(99999),
    tax: 'VAT-10-OUT',
  });
  await sale.sync();
  // Paid, so what was paid for 1 unit is 109,999, not nothing.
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
  const session = await open();
  const less = await positive(() => giveBack(session, sale.name));
  const [back] = await less.read();
  t.ok(
    (back as number) > 0 && (back as number) < 109999,
    `paid back ${String(back)} of 109,999`
  );
  const refused = (await closeOnly(session)).payload.error as string;
  t.match(refused, /was paid back for it\. /, 'the close says what was paid');
  t.doesNotMatch(refused, /too much/, 'and nothing of it too much');
  const [h] = ((await tillSessionView(fyo, session)) as Any).session
    .heldPointsReturns;
  t.deepEqual(
    [h.invoice, h.positive, Number(h.tooMuch), h.step],
    [less.note, true, 0, 'discard'],
    'held, none of it too much'
  );
  const gone = await discard(session, less.note);
  t.doesNotMatch(
    String(gone.payload.sale?.message ?? ''),
    /Hand over nothing/,
    'the customer may still have something to get'
  );
  const empty = await closeOnly(session);
  t.deepEqual(
    [empty.status, empty.payload.batch],
    [200, null],
    'and the session closes, with nothing to approve'
  );
});

test('one return made again answers for one discard, whichever session', async (t) => {
  const sale = await sell(5);
  const wrong = async () => {
    const session = await open();
    const { note } = await asBefore(() => giveBack(session, sale.name));
    t.equal((await discard(session, note)).status, 200, `${note} discarded`);
    await closeOnly(session);
    return session;
  };
  const sessions = [await wrong(), await wrong()];
  const next = await open();
  const again = async () =>
    (await Promise.all(sessions.map((s) => outsideBooksOf(fyo, s)))).map(
      ([o]) => o.madeAgain ?? null
    );
  t.deepEqual(await again(), [null, null], 'both are to be made again');
  const inApp = (await (
    (await fyo.doc.getDoc('SalesInvoice', sale.name)) as Any
  ).getReturnDoc()) as Any;
  await inApp.items[0].set('quantity', -1);
  await inApp.set('returnReason', 'Returned in the shop');
  await inApp.sync();
  t.deepEqual(await again(), [null, null], "a return that isn't the till's");
  const one = (await giveBack(next, sale.name)).note;
  t.deepEqual(await again(), [one, null], 'one made again: the first');
  const two = (await giveBack(next, sale.name)).note;
  t.deepEqual(await again(), [one, two], 'and the other');
  await closeAndPost(next);
});

test('the sale still owed money: what was too much, and what is left to record', async (t) => {
  const settings = fyo.singles.AccountingSettings as Any;
  await settings.setAndSync('enablePartialPayment', true);
  // 109,999 given back for goods of 54,999: first off what is owed, the rest
  // paid out. A right one would have paid out 24,999, or nothing.
  for (const [owes, paidOut, tooMuch, recorded026] of [
    [30000, 79999, 55000, '25000.00'],
    [60000, 49999, 49999, '0.00'],
  ] as const) {
    const sale = await sell(4, owes);
    const session = await open();
    const giving = async (at: string) => {
      const ret = await till([at, 'returns'], {
        idempotencyKey: key(),
        draftedBy: 'Mai',
        returnAgainst: sale.name,
        lines: [{ item: TEA, quantity: 1 }],
        refundMethod: 'Bank',
      });
      if (ret.status !== 200) throw new Error(JSON.stringify(ret.payload));
      return ret.payload.sale.invoice as string;
    };
    const wrong = await asBefore(() => giving(session));
    t.deepEqual(
      (await held(session)).map((h: Any) => h.slice(4)),
      [[paidOut, tooMuch]],
      `${owes} owed: what was paid out, and what of it was too much`
    );
    const gone = await discard(session, wrong);
    const rest = `the other ${tooMuch}`;
    const plain = (text: string) => text.replace(/,|\.00/g, '');
    t.ok(plain(gone.payload.sale.message).includes(rest), `"${rest}"`);

    const told = async () => {
      const rows = await outsideBooksOf(fyo, session);
      return { rows, words: plain(outsideBooksWords(rows)) };
    };
    // As v0.4.26 recorded it.
    const as026 = async () => {
      const { getAllRaw } = fyo.db as Any;
      (fyo.db as Any).getAllRaw = async function (schema: string, o: Any) {
        const rows = (await getAllRaw.call(this, schema, o)) as Any[];
        if (schema !== 'AuditRecord') return rows;
        return rows.map((row) => {
          const note = JSON.parse(String(row.note ?? '{}'));
          if (note.pointsReturn?.invoice !== wrong) return row;
          delete note.pointsReturn.goods;
          note.pointsReturn.tooMuch = recorded026;
          return { ...row, note: JSON.stringify(note) };
        });
      };
      try {
        return await told();
      } finally {
        (fyo.db as Any).getAllRaw = getAllRaw;
      }
    };
    const known = recorded026 !== '0.00';
    const first = await as026();
    t.equal(
      first.words.includes(rest),
      known,
      `a record of v0.4.26: ${known ? 'the same' : 'no amount'}`
    );
    t.equal(/the other/.test(first.words), known, 'and no other figure');
    t.match(first.words, /make the return again once/, 'the step stays');

    await closeOnly(session);
    const next = await open();
    const again = await giving(next);
    for (const [what, { rows, words }, figure] of [
      ['made again', await told(), true],
      ['the record of v0.4.26', await as026(), known],
    ] as const) {
      if (!figure) continue;
      t.deepEqual(
        rows.map((o) => [o.madeAgain, o.otherWay ?? false]),
        [[again, false]],
        `${what}: by which, and not called another method`
      );
      t.ok(words.includes(rest), `${what}: "${rest}"`);
    }
    await closeAndPost(next);
  }
  await settings.setAndSync('enablePartialPayment', false);
});

test('a wrong return, approved with a key replaced since: no way out, and it says so', async (t) => {
  const sale = await sell(4);
  const session = await open();
  const wrong = await asBefore(() => giveBack(session, sale.name));
  let batch = '';
  await asBefore(async () => {
    batch = (await closeOnly(session)).payload.batch.id;
    await approve(batch);
  });
  const newKey = `${APPROVER_TOKEN}-replaced`;
  process.env.PACIOLI_APPROVER_TOKEN = newKey;
  try {
    t.deepEqual(
      (await held(session)).map((h: Any) => h.slice(0, 3)),
      [[wrong.note, 'keyReplaced', false]],
      'the session says there is none'
    );
    const out = (await handleTillRequest(
      {
        method: 'POST',
        parts: [session, 'sales', wrong.note, 'discard'],
        body: { idempotencyKey: key(), discardedBy: 'Mai', reason: 'wrong' },
        headers: { authorization: `Bearer ${newKey}` },
      },
      { getFyo: () => fyo }
    )) as Any;
    t.equal(out.status, 409, 'it stays locked');
    t.match(out.payload.error, /can't check this session's approval/, 'why');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
  await post(batch);
  t.equal(
    (await discard(session, wrong.note)).status,
    200,
    'with the old key back: the way out'
  );
  t.equal((await closeOnly(session)).status, 200, 'and the session closes');
});

type By = 'Ann' | 'a browser';
const EACH: By[] = ['Ann', 'a browser'];
/**
 * Approved by a named approver, or (issue 414) in a browser signed in with the
 * owner's password; `run` gets what to do with the session.
 */
async function approvedBy(
  by: By,
  run: (x: {
    session: string;
    note: string;
    batch: string;
    /** The owner revokes the sign-in, or ends the browser. */
    revoke: () => Promise<unknown>;
    /** As an older Pacioli leaves the company file; what it answers undoes it. */
    drop: () => Promise<() => Promise<unknown>>;
    step: () => Promise<unknown>;
    discardUnder: (token: string) => Promise<Any>;
  }) => Promise<void>
) {
  const who = { approverId: 'Mai', approverKind: 'human', reason: 'made up' };
  const sale = await sell(4);
  const session = await open();
  const { note } = await asBefore(() => giveBack(session, sale.name));
  const { credential } = await makeCredential(
    fyo,
    { kind: 'approver', fullName: `Ann Synthetic ${++seq}` },
    who as Any
  );
  const browser = by === 'Ann' ? null : await ownerBrowser(fyo, APPROVER_TOKEN);
  const knex = (await knexOf(fyo)) as Any;
  let batch = '';
  await asBefore(async () => {
    batch = (await closeOnly(session)).payload.batch.id;
    await decideBatch(
      fyo,
      batch,
      {
        ...who,
        decision: 'approve',
        approverId: browser ? 'human-1' : credential.fullName,
      } as Any,
      APPROVER_TOKEN,
      browser ? 'owner' : credential.id,
      NO_PASSKEY_COLUMNS,
      browser?.id ?? null
    );
  });
  try {
    await run({
      session,
      note,
      batch,
      revoke: () =>
        browser?.end() ?? revokeCredential(fyo, credential.id, who as Any),
      drop: async () => {
        if (browser) return await browser.drop();
        const its = () =>
          knex('ApproverCredential').where({ name: credential.id });
        const [{ keyId, signature }] = await its();
        await its().update({ keyId: null, signature: null });
        return async () => void (await its().update({ keyId, signature }));
      },
      step: async () => (await held(session)).map((h: Any) => h.slice(0, 3))[0],
      discardUnder: (token) =>
        handleTillRequest(
          {
            method: 'POST',
            parts: [session, 'sales', note, 'discard'],
            body: { idempotencyKey: key(), discardedBy: 'Mai', reason: 'x' },
            headers: { authorization: `Bearer ${token}` },
          },
          { getFyo: () => fyo }
        ) as Promise<Any>,
    });
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  }
}
const NEW_KEY = `${APPROVER_TOKEN}-replaced`;

test('365: the same where a named approver approved it, revoked or not', async (t) => {
  // Whether the lapse was written down (a post refused), and when the owner
  // revoked the approver: under the new key, or before the key was replaced.
  for (const [what, tried, before] of [
    ['revoked under the new key', false, false],
    ['revoked under it, the lapse written down', true, false],
    ['revoked before the key was replaced', false, true],
  ] as [string, boolean, boolean][])
    for (const by of EACH)
      await approvedBy(by, async (x) => {
        const locked = async (when: string) => {
          t.deepEqual(
            await x.step(),
            [x.note, 'keyReplaced', false],
            `${by}, ${what}, ${when}: locked`
          );
          const no = await x.discardUnder(NEW_KEY);
          t.equal(no.status, 409, 'not discarded');
          const closed = (await handleTillRequest(
            {
              method: 'POST',
              parts: [x.session, 'close'],
              body: {
                idempotencyKey: key(),
                closingCount: [{ denomination: '500000', count: 1 }],
                closedBy: 'Mai',
              },
              headers: { authorization: `Bearer ${NEW_KEY}` },
            },
            { getFyo: () => fyo }
          )) as Any;
          t.equal(closed.status, 409, 'nor closed again');
          for (const { payload } of [no, closed]) {
            t.match(payload.error, /key in use now can't check/, 'it says why');
            t.match(
              payload.error,
              /can't be finished yet/,
              'and how it stands'
            );
            t.doesNotMatch(payload.error, /revok/i, 'and names no revoking');
          }
        };
        if (before) await x.revoke();
        process.env.PACIOLI_APPROVER_TOKEN = NEW_KEY;
        if (tried) {
          const r = await postUiBatch(fyo, x.batch, 'Mai').then(
            (out: Any) => out.result.stoppedAt?.error,
            (e: Any) => e
          );
          const words = String(r?.message ?? r);
          t.match(
            words,
            by === 'Ann'
              ? /which the owner's key hasn't signed/
              : /earlier approver key, replaced since/,
            'nothing posts'
          );
          t.doesNotMatch(words, /revoke/i, 'and it names no revoking');
        }
        if (!before) {
          await locked('not revoked');
          await x.revoke();
        }
        await locked('revoked');
        process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
        t.deepEqual(
          await x.step(),
          [x.note, 'discard', true],
          'the old key back: as ever'
        );
        t.equal(
          (await x.discardUnder(APPROVER_TOKEN)).status,
          200,
          'discarded'
        );
        t.equal((await closeOnly(x.session)).status, 200, 'and it closes');
      });
});

test('365: revoked, and the key not replaced: it can go, as before', async (t) => {
  for (const by of EACH)
    await approvedBy(by, async (x) => {
      t.deepEqual(await x.step(), [x.note, 'post', false], 'not yet');
      await x.revoke();
      t.deepEqual(await x.step(), [x.note, 'discard', true], 'revoked');
      t.equal((await x.discardUnder(APPROVER_TOKEN)).status, 200, 'discarded');
      t.equal((await closeOnly(x.session)).status, 200, 'and it closes');
    });
});

test('414: an older Pacioli dropped what it was approved with: locked until it ends', async (t) => {
  for (const by of EACH)
    for (const replaced of [false, true])
      await approvedBy(by, async (x) => {
        const undo = await x.drop();
        if (replaced) process.env.PACIOLI_APPROVER_TOKEN = NEW_KEY;
        const key = replaced ? NEW_KEY : APPROVER_TOKEN;
        const locked = async (when: string) => {
          const [, step, canDiscard] = (await x.step()) as Any[];
          t.equal(canDiscard, false, `${by}, ${when}: ${String(step)}`);
          t.equal((await x.discardUnder(key)).status, 409, 'not discarded');
        };
        await locked('dropped');
        await x.revoke();
        if (!replaced) {
          t.deepEqual(await x.step(), [x.note, 'discard', true], 'ended');
          t.equal((await x.discardUnder(key)).status, 200, 'it can go');
          t.equal((await closeOnly(x.session)).status, 200, 'and it closes');
          return;
        }
        await locked('ended under the new key');
        // Put right again, and the old key back: it ended.
        process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
        if (by === 'a browser') await undo();
        t.equal((await x.discardUnder(APPROVER_TOKEN)).status, 200, by);
        t.equal((await closeOnly(x.session)).status, 200, 'and it closes');
      });
});

test('an earlier return gave too much: the rest, in one return, gives back what is left', async (t) => {
  // [sold, wrong returns, then the till's: goods, and what it gives back or
  // null where it is refused].
  for (const [quantity, wrongs, asks] of [
    [5, 1, [[4, 164998]]],
    [
      5,
      1,
      [
        [2, 109999],
        [2, 54999],
      ],
    ],
    [
      4,
      2,
      [
        [1, null],
        [2, 0],
      ],
    ],
  ] as [number, number, [number, number | null][]][]) {
    const sale = await sell(quantity);
    const names = [sale.name as string];
    await asBefore(async () => {
      for (let i = 0; i < wrongs; i++) {
        const session = await open();
        names.push((await giveBack(session, sale.name)).note);
        await closeAndPost(session);
      }
    });
    const audit = (await invokeAgentTool(fyo, 'get_return_tax_audit', {}))
      .result as Any;
    t.deepEqual(
      (audit.candidates as Any[])
        .filter((c) => c.returnAgainst === sale.name)
        .map((c) => [
          names.includes(c.name),
          c.categories.includes('GAVE_BACK_TOO_MUCH'),
          +c.gaveBack,
          +c.tooMuch,
        ]),
      Array(wrongs).fill([true, true, 109999, 55000]),
      'the audit names them, and what was too much'
    );
    for (const [count, amount] of asks) {
      const session = await open();
      const out = await till([session, 'returns'], {
        idempotencyKey: key(),
        draftedBy: 'Mai',
        returnAgainst: sale.name,
        lines: [{ item: TEA, quantity: count }],
        refundMethod: 'Cash',
      });
      const what = `${quantity} sold, ${wrongs} gave back 109,999: ${count} more`;
      if (amount === null) {
        const { code, details, error } = out.payload;
        t.deepEqual(
          [code, names.includes(details.earlier), +details.gave, +details.paid],
          ['RETURN_OVER_SALE', true, 109999, 54999],
          `${what}: refused, naming the earlier return`
        );
        t.match(
          error,
          /Return all that is left of .* in one return/,
          'what to do'
        );
        await closeOnly(session);
        continue;
      }
      t.equal(out.status, 200, what);
      names.push(out.payload.sale.invoice);
      const paid = (out.payload.sale.payments as Any[]).reduce(
        (sum, p) => sum + Number(p.amount),
        0
      );
      t.equal(paid, amount, `${what}: ${amount} in cash`);
      await closeAndPost(session);
    }
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names], reverted: false },
    })) as Any[];
    const sums = new Map<string, number>();
    for (const r of rows)
      sums.set(
        r.account,
        (sums.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
      );
    t.deepEqual(
      [...sums].filter(([, v]) => v !== 0),
      [],
      'the sale and its returns come to 0 on every account'
    );
  }
});

test('earlier till returns gave back more than the whole sale: the last is refused, and not told to cancel them', async (t) => {
  const sale = await sell(4);
  const names: string[] = [];
  await asBefore(async () => {
    for (let i = 0; i < 3; i++) {
      const session = await open();
      names.push((await giveBack(session, sale.name)).note);
      await closeAndPost(session);
    }
  });
  const session = await open();
  const { status, payload } = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: sale.name,
    lines: [{ item: TEA, quantity: 1 }],
    refundMethod: 'Cash',
  });
  t.notEqual(status, 200, '4 sold for 219,998, 3 gave back 329,997: refused');
  t.equal(payload.code, 'RETURN_OVER_SALE', 'as over the sale');
  t.match(
    payload.error,
    /went back at the till and can't be cancelled.*Ask your accountant/,
    'a till return can’t be cancelled, so it says who to ask'
  );
  t.ok(
    names.every((name) => String(payload.error).includes(name)),
    'and names the earlier ones'
  );
  await closeOnly(session);
});

/**
 * Issue 210: a return's total goes the way of its goods, or it is refused.
 * `goods`: 1 of 2, no discount. `free`: the free one of two items, with 20,000
 * off the whole: it cost nothing, so it has no share of that (issue 196).
 * `charged`: the same, shared by prices as before that issue, so its share is
 * more than it cost.
 * Issue 213: a line added with a quantity above zero comes out the same.
 */
const WAYS: [
  where: 'till' | 'SalesInvoice' | 'PurchaseInvoice',
  quantity: -1 | 1,
  what: 'goods' | 'free' | 'charged',
  /** Its total, where it posts; else what the refusal says. */
  outcome: number | RegExp
][] = [
  ['SalesInvoice', -1, 'goods', -99999],
  ['SalesInvoice', 1, 'goods', -99999],
  ['SalesInvoice', -1, 'charged', /would charge Khách Trả .*10[.]000/],
  ['SalesInvoice', 1, 'charged', /would charge Khách Trả .*10[.]000/],
  ['PurchaseInvoice', -1, 'goods', -99999],
  ['PurchaseInvoice', 1, 'goods', -99999],
  ['PurchaseInvoice', -1, 'charged', /would add .*10[.]000.* to what you owe/],
  ['PurchaseInvoice', 1, 'charged', /would add .*10[.]000.* to what you owe/],
  ['till', -1, 'charged', /10[.]000.* that the customer owes/],
  ['till', -1, 'goods', -99999],
  ['SalesInvoice', -1, 'free', 0],
  ['SalesInvoice', 1, 'free', 0],
  ['PurchaseInvoice', -1, 'free', 0],
  ['PurchaseInvoice', 1, 'free', 0],
  ['till', -1, 'free', 0],
];

test('which returns go against their goods (issues 196, 210)', async (t) => {
  const FREE = 'Bánh Tặng';
  await fyo.doc
    .getNewDoc('Item', {
      name: FREE,
      rate: fyo.pesa(99999),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: accountName('5111'),
      expenseAccount: accountName('6421'),
    })
    .sync();
  const SUPPLIER = 'Nhà Cung Cấp Trả';
  await fyo.doc
    .getNewDoc('Party', {
      name: SUPPLIER,
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  const session = await open();
  for (const [where, quantity, what, outcome] of WAYS) {
    const purchase = where === 'PurchaseInvoice';
    const schemaName = purchase ? where : 'SalesInvoice';
    const label = `${where}, ${quantity}, ${what}`;
    const account = accountName(purchase ? '6421' : '5111');
    const row = (item: string, of: number, percent = 0) => ({
      item,
      quantity: of,
      rate: fyo.pesa(99999),
      account,
      tax: null,
      itemDiscountPercent: percent,
    });
    const source = fyo.doc.getNewDoc(schemaName, {
      party: purchase ? SUPPLIER : CUSTOMER,
      date: daysAgo(4),
      ...(what !== 'goods'
        ? { setDiscountAmount: true, discountAmount: fyo.pesa(20000) }
        : {}),
    }) as Any;
    for (const line of what !== 'goods'
      ? [row(TEA, 1), row(FREE, 1, 100)]
      : [row(TEA, 2)])
      await source.append('items', line);
    await source.sync();
    await postAgent([source]);
    const before = (await fyo.db.getAllRaw(schemaName)).length;

    const shared: typeof sharedAsBefore =
      what === 'charged' ? sharedAsBefore : (work) => work();
    let said = '';
    if (where === 'till') {
      const { status, payload } = await shared(() =>
        till([session, 'returns'], {
          idempotencyKey: key(),
          draftedBy: 'Mai',
          returnAgainst: source.name,
          lines: [{ item: what !== 'goods' ? FREE : TEA, quantity: 1 }],
          refundMethod: 'Cash',
        })
      );
      if (status !== 200) {
        said = payload.error as string;
        t.deepEqual(
          [status, payload.code],
          [409, 'RETURN_OVER_SALE'],
          `${label}: the till's own code`
        );
      }
    } else {
      const ret = (await source.getReturnDoc()) as Any;
      ret.returnReason = 'test';
      ret.items = [];
      await ret.append(
        'items',
        row(what !== 'goods' ? FREE : TEA, quantity, what !== 'goods' ? 100 : 0)
      );
      try {
        await shared(async () => {
          await ret.runFormulas();
          await ret.sync();
          await postAgent([ret]);
        });
      } catch (err) {
        said = (err as Error).message;
      }
    }
    const notes = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'grandTotal', 'outstandingAmount', 'submitted'],
      filters: { returnAgainst: source.name },
    })) as Any[];
    if (outcome instanceof RegExp) {
      t.match(said, outcome, `${label}: refused, and says why`);
      t.deepEqual(
        [notes, (await fyo.db.getAllRaw(schemaName)).length],
        [[], before],
        `${label}: nothing is recorded`
      );
    } else {
      t.deepEqual(
        [said, notes.map((n) => Number(n.grandTotal))],
        ['', [outcome]],
        `${label}: it gives back`
      );
    }
    if (where === 'till') {
      const paid = await fyo.db.getAllRaw('Payment', {
        filters: { tillSession: session },
      });
      t.deepEqual(paid, [], `${label}: nothing is paid on an unpaid sale`);
      continue;
    }
    const names = [source.name, ...notes.map((n) => n.name)];
    const [stored] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['outstandingAmount'],
      filters: { name: source.name },
    })) as Any[];
    const owed = (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { referenceName: ['in', names], account: source.account },
      })) as Any[]
    ).reduce((sum, r) => sum + Number(r.debit) - Number(r.credit), 0);
    t.equal(
      Math.abs(owed),
      Number(stored.outstandingAmount) +
        notes.reduce((sum, n) => sum + Number(n.outstandingAmount), 0),
      `${label}: what is open is in the ledger`
    );
  }
  await closeAndPost(session);
});

/** A dear item and one at half price, with 30,000 off the whole, paid. */
async function sellDearAndHalf(terms?: Record<string, unknown>) {
  for (const name of ['Dear', 'Half'])
    if (!(await fyo.db.exists('Item', name)))
      await fyo.doc
        .getNewDoc('Item', {
          name,
          rate: fyo.pesa(100000),
          for: 'Both',
          itemType: 'Service',
          trackItem: false,
          incomeAccount: accountName(name === 'Dear' ? '5111' : '5112'),
        })
        .sync();
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    date: daysAgo(4),
    ...(terms ?? {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(30000),
    }),
  }) as Any;
  for (const [item, itemDiscountPercent] of [
    ['Dear', 0],
    ['Half', 50],
  ])
    await sale.append('items', {
      item,
      quantity: 1,
      rate: fyo.pesa(100000),
      itemDiscountPercent,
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
  return sale;
}

/** Takes one `item` of `sale` back, for cash; what its note and refund say. */
async function takeBack(session: string, sale: Any, item: string) {
  const { status, payload } = await till([session, 'returns'], {
    idempotencyKey: key(),
    draftedBy: 'Mai',
    returnAgainst: sale.name,
    lines: [{ item, quantity: 1 }],
    refundMethod: 'Cash',
  });
  if (status !== 200) throw new Error(JSON.stringify(payload));
  const note = payload.sale.invoice as string;
  const read = async () => {
    const [doc] = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['grandTotal', 'submitted'],
      filters: { name: note },
    })) as Any[];
    const paid = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['amount'],
      filters: { referenceName: note },
    })) as Any[];
    return [
      Math.abs(Number(doc.grandTotal)),
      paid.reduce((sum, p) => sum + Number(p.amount), 0),
      !!doc.submitted,
    ];
  };
  return { note, read };
}

/** Issues 195, 196: 120,000 was paid: 80,000 for Dear and 40,000 for Half. */
test('an amount off the whole sale: the till pays back what each item cost', async (t) => {
  for (const order of [
    ['Dear', 'Half'],
    ['Half', 'Dear'],
  ]) {
    const sale = await sellDearAndHalf();
    for (const item of order) {
      const cost = item === 'Dear' ? 80000 : 40000;
      const session = await open();
      const { read } = await takeBack(session, sale, item);
      t.deepEqual(
        await read(),
        [cost, cost, false],
        `${item}: ${cost} in cash`
      );
      await closeAndPost(session);
      t.deepEqual(await read(), [cost, cost, true], 'posted as paid');
    }
  }
});

test('a return recorded at the till before that gave too little: its session still finishes', async (t) => {
  for (const upTo of ['recorded', 'counted', 'approved']) {
    const sale = await sellDearAndHalf();
    const session = await open();
    let batch = '';
    const count = async () => {
      const closed = await closeOnly(session);
      if (closed.status !== 200)
        throw new Error(JSON.stringify(closed.payload));
      batch = closed.payload.batch.id as string;
    };
    const { read } = await sharedAsBefore(async () => {
      const made = await takeBack(session, sale, 'Half');
      if (upTo !== 'recorded') await count();
      if (upTo === 'approved') t.equal((await approve(batch)).status, 200);
      return made;
    });
    t.deepEqual(await read(), [35000, 35000, false], `${upTo}: 35,000 paid`);

    if (upTo === 'recorded') await count();
    if (upTo !== 'approved') t.equal((await approve(batch)).status, 200);
    const posted = await approvals(batch, 'post', { postedBy: 'Mai' });
    t.deepEqual(
      [posted.status, await read()],
      [200, [35000, 35000, true]],
      `${upTo} before: posted at what was paid back`
    );

    const next = await open();
    const last = await takeBack(next, sale, 'Dear');
    t.deepEqual(
      await last.read(),
      [85000, 85000, false],
      'the last return gives the rest, 5,000 of it for Half'
    );
    await closeAndPost(next);
  }
});

test('one that gave too much is named, discarded and made again', async (t) => {
  const sale = await sellDearAndHalf();
  const session = await open();
  const { validateReturnLimit } = Invoice.prototype;
  Invoice.prototype.validateReturnLimit = async () => undefined;
  const { note } = await sharedAsBefore(() =>
    takeBack(session, sale, 'Dear')
  ).finally(() => {
    Invoice.prototype.validateReturnLimit = validateReturnLimit;
  });
  const closed = await closeOnly(session);
  t.equal(closed.status, 409, 'the session can’t close with it');
  t.match(
    closed.payload.error,
    new RegExp(
      `85000.* was paid back for it, 5000.* too much. Discard ${note}`
    ),
    'and says how much was too much, and what to do'
  );
  t.equal((await discard(session, note)).status, 200, 'discarded');
  const { read } = await takeBack(session, sale, 'Dear');
  await closeAndPost(session);
  t.deepEqual(await read(), [80000, 80000, true], 'made again at 80,000');
});

test('a return recorded at the till since is never read as one from before', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync(
    'discountAccount',
    accountName('5111')
  );
  // The rest of a sale, at the till; then the credit note before it is
  // cancelled, so it is the rest no more, and is worked out again.
  for (const [label, terms, cost] of [
    ['an amount', undefined, 80000],
    [
      'a percentage after tax',
      { discountAfterTax: true, discountPercent: 25 },
      66667,
    ],
  ] as [string, Record<string, unknown> | undefined, number][]) {
    const sale = await sellDearAndHalf(terms);
    const half = await sale.getReturnDoc();
    half.returnReason = 'Test return (synthetic)';
    await half.remove('items', 0);
    await half.runFormulas();
    await half.sync();
    await postAgent([half]);
    const session = await open();
    const { note, read } = await takeBack(session, sale, 'Dear');
    t.deepEqual(
      (await read()).slice(0, 2),
      [cost, cost],
      `${label}: ${cost} paid`
    );

    const req = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: half.name,
      action: 'cancel',
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'ok',
      },
      APPROVER_TOKEN
    );
    await write('cancel_document', {
      schemaName: 'SalesInvoice',
      name: half.name,
    });
    const again = (await fyo.doc.getDoc('SalesInvoice', note, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
    await again.runFormulas();
    t.deepEqual(
      [Math.abs(again.grandTotal!.float), again.returnDiscountSplit],
      [cost, 'ByLine'],
      `${label}: opened again, it is shared by line`
    );
    await closeAndPost(session);
    t.deepEqual(await read(), [cost, cost, true], `${label}: posted as paid`);
  }
});

closeTestFyo(fyo, __filename);
