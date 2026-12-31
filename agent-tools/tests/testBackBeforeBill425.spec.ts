/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
// Issue 425: goods went back to the supplier before their bill, and the bill
// has more of them that is still to come. Synthetic.
import { restIsOff, restWithoutLeftOff } from 'models/inventory/leftOffBill';
import { wentBackBefore } from 'models/inventory/receiptDiscount';
import { waitingNotes } from 'models/inventory/waitingNotes';
import type { PostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { backBeforeLeft } from '../backBeforeBill';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { cancelBackNote } from '../enteredAgain';
import { goodsBackNote } from '../goodsBackNote';
import { REST_SAID } from '../goodsBackSince';
import { withOpensOnlyIn } from '../opensOnlyIn';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';
import { Any, closeAll, make, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
/** Units and price. */
type Line = [number, number];
type Method = 'MovingAverage' | 'FIFO';

const start = async (
  kind: 'household' | 'tt133' = 'tt133',
  method: Method = 'MovingAverage',
  gate: false | PostingGate = false
) => {
  const g: Any = await goods(method, kind, gate);
  const item = await g.item();
  const location = g.location as string;
  const rows = (lines: Line[], sign = 1) =>
    lines.map(([quantity, rate]) => ({
      ...{ item, rate, location },
      quantity: sign * quantity,
    }));
  const receive = (lines: Line[]) =>
    g.post(P, { party: 'NCC', date: day('2026-08-01') }, rows(lines));
  const back = (receipt: Any, lines: Line[], date = '2026-08-02') =>
    g.post(
      P,
      { party: 'NCC', date: day(date), returnAgainst: receipt.name },
      rows(lines, -1)
    );
  const draft = async (receipt: Any, lines: Line[], tax: Any = VAT) => {
    const doc = g.fyo.doc.getNewDoc(PI, {
      party: 'NCC',
      date: day('2026-08-05'),
      account: g.acc('331'),
      backReference: receipt.name,
    });
    for (const [quantity, rate] of lines)
      await doc.append('items', {
        ...{ item, quantity, rate },
        account: g.acc('3389'),
        tax,
      });
    await doc.sync();
    return doc;
  };
  const bill = async (receipt: Any, lines: Line[], tax: Any = VAT) => {
    const doc = await draft(receipt, lines, tax);
    await doc.submit();
    return doc;
  };
  /** The receipt for the rest, as Pacioli drafts it. */
  const rest = async (from: Any) => {
    const its = await from.getStockTransfer();
    const lines = ((its?.items ?? []) as Any[]).map(
      (l): Line => [l.quantity, Math.round(l.rate.float)]
    );
    return { its, lines };
  };
  const come = async ({ its }: { its: Any }) => {
    await its.set('date', day('2026-08-09'));
    for (const l of its.items) await l.set('location', location);
    await its.sync();
    await its.submit();
    return its;
  };
  const open = async () =>
    Math.round((await g.balances('3389'))['3389'] ?? 0) || 0;
  const needs = async () => {
    const found = await g.fyo.db.getSingleValues({
      fieldname: 'minAppVersion',
      parent: 'SystemSettings',
    });
    return String(found[0]?.value ?? '');
  };
  const c = { g, item, receive, back, draft, bill, rest, come, open, needs };
  return { ...c, worth: async () => Math.round(await g.worth(item)) };
};

const CAME: Line[] = [
  [5, 80000],
  [3, 60000],
];
const BILL: Line[] = [
  [5, 80000],
  [1, 60000],
  [9, 100000],
];

test('issue 425: the example, in every kind of company', async (t) => {
  for (const kind of ['tt133', 'household'] as const)
    for (const method of ['MovingAverage', 'FIFO'] as const)
      for (const lines of [BILL, [...BILL].reverse()]) {
        const c = await start(kind, method);
        const what = `${kind}, ${method}, ${lines[0][1]} first`;
        const receipt = await c.receive(CAME);
        await c.back(receipt, [[2, 60000]]);
        const was = await c.needs();
        const bill = await c.bill(receipt, lines);
        t.notEqual(await c.needs(), was, `${what}: needs this version`);
        const own = (n: number) => (kind === 'household' ? n + n / 10 : n);
        const rest = await c.rest(bill);
        t.deepEqual(rest.lines, [[9, own(100000)]], `${what}: 9 still come`);
        t.equal(await c.open(), own(900000), `${what}: they wait on 3389`);
        t.equal(bill.stockNotTransferred, 9, `${what}: the bill's own count`);
        await c.come(rest);
        t.deepEqual(
          [await c.open(), await c.worth()],
          [0, own(1360000)],
          `${what}: nothing is open, and the stock is right`
        );
        t.deepEqual(
          [...(await restIsOff(bill))],
          [],
          `${what}: nothing is off`
        );
        await c.g.ties(t, what);
        await closeAll();
      }
  t.end();
});

test('issue 425: what the prices tell, and what they do not', async (t) => {
  const one: Line[] = [[8, 80000]];
  for (const [what, came, back, lines, rest] of [
    ['one price, as many as came', one, [2, 80000], [[8, 80000]], []],
    [
      ...(['one price, and more', one, [2, 80000]] as const),
      ...([[[15, 80000]], [[7, 80000]]] as const),
    ],
    ['one price, those that stayed', one, [2, 80000], [[6, 80000]], []],
    [
      ...(['more at another price', one, [2, 80000]] as const),
      [
        [6, 80000],
        [9, 100000],
      ],
      [[9, 100000]],
    ],
    [
      ...(['all of a price', CAME, [3, 60000]] as const),
      [
        [5, 80000],
        [4, 100000],
      ],
      [[4, 100000]],
    ],
    [
      'free ones',
      [
        [5, 80000],
        [2, 0],
      ],
      [2, 0],
      [
        [5, 80000],
        [4, 100000],
      ],
      [[4, 100000]],
    ],
    [
      ...(['they are on it', CAME, [2, 60000]] as const),
      [
        [5, 80000],
        [3, 60000],
        [9, 100000],
      ],
      [[9, 100000]],
    ],
    [
      ...(['the price changed', one, [2, 80000], [[9, 90000]]] as const),
      [[1, 90000]],
    ],
  ] as unknown as [string, Line[], Line, Line[], Line[]][]) {
    const c = await start();
    const receipt = await c.receive(came);
    await c.back(receipt, [back]);
    const bill = await c.bill(receipt, lines);
    t.deepEqual((await c.rest(bill)).lines, rest, what);
    await closeAll();
  }
  t.end();
});

test('issue 425: only free ones stay, and the bill has them', async (t) => {
  for (const kind of ['tt133', 'household'] as const) {
    const c = await start(kind);
    const receipt = await c.receive([
      [4, 80000],
      [4, 0],
    ]);
    await c.back(receipt, [[4, 80000]]);
    const bill = await c.bill(receipt, [
      [4, 100000],
      [4, 0],
    ]);
    const each = kind === 'household' ? 110000 : 100000;
    const rest = await c.rest(bill);
    t.deepEqual(rest.lines, [[4, each]], `${kind}: the 4 still come`);
    await c.come(rest);
    t.deepEqual([await c.open(), await c.worth()], [0, 4 * each], kind);
    await closeAll();
  }
  t.end();
});

test('issue 425: goods go back while the bill is a draft', async (t) => {
  const c = await start();
  const receipt = await c.receive(CAME);
  const bill = await c.draft(receipt, BILL);
  await c.back(receipt, [[2, 60000]]);
  await bill.submit();
  t.deepEqual((await c.rest(bill)).lines, [[9, 100000]], 'counted at posting');
  await closeAll();
  t.end();
});

/** What the file has for a bill's `submitted` when the gate is asked. */
const storedAtGate = new Set<boolean>();
/** Bills need their approval; the goods post without one. */
const forBills: PostingGate = {
  ...approvalsPostingGate,
  check: async (request, fyo) => {
    if (request.schemaName !== PI)
      return allowAllPostingGateForTests.check(request, fyo);
    const [row] = (await fyo.db.getAllRaw(PI, {
      fields: ['submitted'],
      filters: { name: request.name },
    })) as { submitted: unknown }[];
    if (row && request.action === 'submit') storedAtGate.add(!!row.submitted);
    return approvalsPostingGate.check(request, fyo);
  },
};

/** Approve as the owner, and post as the agent. */
const asOwner = (c: Any) => {
  const yes = { decision: 'approve', reason: 'ok' } as const;
  const who = { approverId: 'human-1', approverKind: 'human' } as const;
  const post = (its: Any) =>
    c.g.write('submit_document', its).then(
      () => null,
      (e: Any) => e
    );
  const approve = async (its: Any) => {
    const { approval } = await c.g.write('request_approval', its);
    await decideApproval(c.g.fyo, approval.id, { ...yes, ...who }, TOKEN);
    return approval;
  };
  const isPosted = async ({ name }: Any) =>
    !!(await c.g.fyo.getValue(PI, name, 'submitted'));
  return { yes: { ...yes, ...who }, post, approve, isPosted };
};
const itsOf = (bill: Any) => ({ schemaName: PI, name: bill.name as string });

test('issue 425: goods go back after the bill was approved', async (t) => {
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, 'MovingAverage', forBills);
    const { yes, post, approve, isPosted } = asOwner(c);
    const receipt = await c.receive(CAME);
    const its = itsOf(await c.draft(receipt, BILL));
    const first = await approve(its);
    t.notOk(first.opensOnlyIn, 'nothing went back: its page says nothing');
    const sent = await c.back(receipt, [[2, 60000]]);
    const was = await c.needs();
    const error = await post(its);
    t.equal(error?.code, 'APPROVAL_STALE', `${kind}: ${error?.message}`);
    t.notOk(await isPosted(its), 'and nothing posted');
    // So the stop can go by a draft (goodsBackSince.ts).
    t.deepEqual([...storedAtGate], [false], 'a draft when the gate is asked');
    t.equal(await c.needs(), was, 'nor does the file need another version');
    if (kind === 'tt133') {
      // It posts what was approved, but the file would need a newer version.
      t.equal(error.details.staleCause, 'REST_COUNTED_SINCE');
      const { by, goods: toCome, needs } = error.details.staleRest;
      t.deepEqual(by, [sent.name], 'the goods return since');
      t.deepEqual(toCome, [{ item: c.item, units: 9 }], 'all 9 still come');
      t.ok(error.message.includes(`only in Pacioli ${needs} or later`));
      t.ok(error.message.includes('nothing else is different'), 'only that');
    } else {
      // Its VAT goes to the goods now: that isn't "nothing else".
      t.ok(/3389/.test(error.message), `names the amount: ${error.message}`);
      t.notOk(error.details.staleCause, 'and not the other reason');
    }
    const seen = await c.g.read('get_approval', { id: first.id });
    const record = seen.approval ?? seen;
    t.equal(record.effectiveStatus, 'stale', 'its page says so');
    const cause = kind === 'tt133' ? 'REST_COUNTED_SINCE' : null;
    t.equal(record.staleCause ?? null, cause, 'and why');
    // Asked for again, more goes back before the yes, and after it.
    const { approval: again } = await c.g.write('request_approval', its);
    t.ok(again.opensOnlyIn, 'now the page says it');
    // One of the five at 80000: the bill has all five. For a household that
    // changes what the bill posts (its VAT), so it is refused for that.
    const more = async (date: string) => {
      if (kind === 'tt133') await c.back(receipt, [[1, 80000]], date);
    };
    await more('2026-08-03');
    await decideApproval(c.g.fyo, again.id, yes, TOKEN);
    await more('2026-08-04');
    t.equal(await post(its), null, 'it posts after the second yes');
    const now = (await c.g.fyo.doc.getDoc(PI, its.name)) as Any;
    // A household's prices have the VAT in them.
    const own = kind === 'household' ? 110000 : 100000;
    t.deepEqual((await c.rest(now)).lines, [[9, own]], 'and counts anew');
    t.equal(await c.needs(), again.opensOnlyIn.needs, 'needing what it said');
    await closeAll();
  }
  t.end();
});

test('issue 425: an approval that stands, and one from before the update', async (t) => {
  const c = await start('tt133', 'MovingAverage', forBills);
  const { post, approve } = asOwner(c);
  const update = (created: string) =>
    c.g.fyo.db.update('PatchRun', { name: REST_SAID, created } as Any);
  const [old] = (await c.g.fyo.db.getAllRaw('PatchRun', {
    fields: ['name', 'created'],
    filters: { name: REST_SAID },
  })) as Any[];
  t.ok(old?.created, 'a new file has the time');

  let receipt = await c.receive(CAME);
  await c.back(receipt, [[2, 60000]]);
  const its = itsOf(await c.draft(receipt, BILL));
  const approval = await approve(its);
  t.ok(approval.opensOnlyIn, 'its page said it');
  await update(new Date(Date.now() + 1).toISOString());
  await new Promise((done) => setTimeout(done, 5));
  const error = await post(its);
  t.equal(error?.details?.staleCause, 'REST_COUNTED_UPDATED', error?.message);
  t.deepEqual(error?.details?.staleRest?.by, [], 'no goods return since');
  await update(old.created);
  t.equal(await post(its), null, 'with the update before it, it posts');

  // The file needs it now: another bill in the same place isn't asked about.
  receipt = await c.receive(CAME);
  const next = itsOf(await c.draft(receipt, BILL));
  await approve(next);
  await c.back(receipt, [[2, 60000]]);
  t.equal(await post(next), null, 'a file that needs it already');
  await closeAll();
  t.end();
});

/** The page, and a yes given on it: alone or in a batch. */
const ofPage = (c: Any) => {
  const http = async (method: string, id: string, more: Any = {}) =>
    (await handleApprovalsRequest(
      {
        ...{ method, id, query: {}, ...more },
        headers: { authorization: `Bearer ${TOKEN}`, ...more.headers },
      } as Any,
      { getFyo: () => c.g.fyo } as Any
    )) as Any;
  const open = async (id: string) => {
    const query = { snapshots: '1' };
    const { payload } = await http('GET', id, { query });
    return payload.approval ?? payload.batch;
  };
  const approve = async ({ id, notesShown }: Any) => {
    const { yes } = asOwner(c);
    const r = await http('POST', id, {
      action: 'decide',
      headers: { origin: 'http://127.0.0.1:8090' },
      body: { ...yes, notesShown },
    });
    return [
      r.status,
      (r.payload?.error?.details ?? r.payload?.details)?.reason ?? null,
    ];
  };
  return { open, approve };
};

test('issue 425: goods go back while the page is open', async (t) => {
  for (const isBatch of [false, true]) {
    const c = await start('tt133', 'MovingAverage', forBills);
    const { open, approve } = ofPage(c);
    const receipt = await c.receive(CAME);
    const its = itsOf(await c.draft(receipt, BILL));
    const { id } = isBatch
      ? (await c.g.write('request_batch_approval', { documents: [its] })).batch
      : (await c.g.write('request_approval', its)).approval;
    const page = await open(id);
    t.notOk(page.opensOnlyIn, 'the page says nothing');
    await c.back(receipt, [[2, 60000]]);
    t.deepEqual(await approve(page), [409, 'NOTES_CHANGED'], 'the old page');
    const again = await open(id);
    t.ok(again.opensOnlyIn, 'read again, it says so');
    t.deepEqual(await approve(again), [200, null], 'and the yes counts');
    if (isBatch) await c.g.write('submit_batch', { batchId: id });
    else await c.g.write('submit_document', its);
    t.ok(await asOwner(c).isPosted(its), 'it posts');
    t.equal(await c.needs(), again.opensOnlyIn.needs, 'needing what it said');
    await closeAll();
  }
  t.end();
});

test('issue 425: a return from a clock that was ahead', async (t) => {
  const c = await start('tt133', 'MovingAverage', forBills);
  const { post, approve } = asOwner(c);
  const receipt = await c.receive(CAME);
  const its = itsOf(await c.draft(receipt, BILL));
  await approve(its);
  const sent = await c.back(receipt, [[2, 60000]]);
  await (
    await knexOf(c.g.fyo)
  )('AccountingLedgerEntry')
    .where({ referenceName: sent.name })
    .update({ created: new Date(Date.now() + 86400000).toISOString() });
  // Each new approval would be before it: it would never post.
  t.equal((await post(its))?.message ?? null, null, 'it stops nothing');
  await closeAll();
  t.end();
});

test('issue 425: what else must not stop a bill', async (t) => {
  // [what goes back since, the bill]: the count stays, or the prices don't tell.
  for (const [name, back, lines] of [
    ['they do not tell', [[2, 80000]], [[5, 80000], CAME[1], BILL[2]]],
    ['the bill has them', [[2, 60000]], [CAME[0], CAME[1], BILL[2]]],
    ['nothing is to come', [[2, 60000]], [CAME[0], [1, 60000]]],
  ] as [string, Line[], Line[]][]) {
    const c = await start('tt133', 'MovingAverage', forBills);
    const { post, approve } = asOwner(c);
    const receipt = await c.receive(CAME);
    const its = itsOf(await c.draft(receipt, lines));
    await approve(its);
    await c.back(receipt, back);
    const was = await c.needs();
    t.equal((await post(its))?.message ?? null, null, `${name}: it posts`);
    t.equal(await c.needs(), was, 'and the file needs nothing newer');
    await closeAll();
  }
  t.end();
});

test('issue 425: rejected once, then approved, and goods go back', async (t) => {
  const c = await start('tt133', 'MovingAverage', forBills);
  const { yes, post, approve, isPosted } = asOwner(c);
  const receipt = await c.receive(CAME);
  const bill = await c.draft(receipt, BILL);
  const its = itsOf(bill);
  const { approval } = await c.g.write('request_approval', its);
  const no = { ...yes, decision: 'reject', reason: 'not yet' };
  await decideApproval(c.g.fyo, approval.id, no as Any, TOKEN);
  // Not again as it is, so an old no is never about what was approved since.
  const again = await c.g.write('request_approval', its).catch((e: Any) => e);
  t.equal(again.code, 'APPROVAL_REJECTED', 'the draft has to change first');
  await bill.set('date', day('2026-08-06'));
  // Another day looks the prices up again: as the supplier's invoice has them.
  for (const [i, [, rate]] of BILL.entries())
    await bill.items[i].set('rate', c.g.fyo.pesa(rate));
  await bill.sync();
  const second = await approve(its);
  await c.back(receipt, [[2, 60000]]);
  const error = await post(its);
  t.equal(error?.code, 'APPROVAL_STALE', `not the old no: ${error?.message}`);
  t.equal(error?.details?.approvalId, second.id, 'the newer one');
  t.equal(error?.details?.staleCause, 'REST_COUNTED_SINCE');
  t.notOk(await isPosted(its));
  // Rejected again since: that no counts.
  const third = (await c.g.write('request_approval', its)).approval;
  await decideApproval(c.g.fyo, third.id, no as Any, TOKEN);
  t.equal((await post(its))?.code, 'APPROVAL_REJECTED', 'the newest is a no');
  await closeAll();
  t.end();
});

test('issue 425: in a batch only that bill stops, by name', async (t) => {
  const c = await start('tt133', 'MovingAverage', forBills);
  const { yes, approve, isPosted, post } = asOwner(c);
  const [one, two] = [await c.receive(CAME), await c.receive(CAME)];
  const fine = itsOf(await c.draft(one, [CAME[0], CAME[1]]));
  const its = itsOf(await c.draft(two, BILL));
  const { batch } = await c.g.write('request_batch_approval', {
    documents: [fine, its],
  });
  await decideBatch(c.g.fyo, batch.id, yes, TOKEN);
  const sent = await c.back(two, [[2, 60000]]);
  const { stoppedAt } = await c.g.write('submit_batch', { batchId: batch.id });
  t.equal(stoppedAt?.name, its.name, JSON.stringify(stoppedAt));
  const [first] = stoppedAt.outdated;
  t.equal(first.staleCause, 'REST_COUNTED_SINCE');
  t.deepEqual(first.staleRest.by, [sent.name]);
  t.deepEqual([await isPosted(fine), await isPosted(its)], [true, false]);
  const seen = await c.g.read('get_batch_approval', {
    ...{ id: batch.id, checkCurrent: true },
  });
  t.equal(seen.staleCauses?.[0]?.cause, 'REST_COUNTED_SINCE', 'its page too');
  t.deepEqual(seen.staleCauses?.[0]?.rest?.by, [sent.name]);
  await approve(its);
  t.equal(await post(its), null, 'approved by itself, it posts');
  await closeAll();
  t.end();
});

test('issue 425: the needed version, said before the yes', async (t) => {
  // [what went back, the bill, whether only this version reads the file then]
  for (const [name, back, lines, isNeeded] of [
    ['its prices tell', [[2, 60000]], BILL, true],
    ['nothing went back', [], [CAME[0], CAME[1], BILL[2]], false],
    ['they do not tell', [[2, 80000]], [[5, 80000], CAME[1], BILL[2]], false],
    ['nothing is to come', [[2, 60000]], [CAME[0], [1, 60000]], false],
  ] as [string, Line[], Line[], boolean][]) {
    const c = await start();
    const receipt = await c.receive(CAME);
    if (back.length) await c.back(receipt, back);
    const bill = await c.draft(receipt, lines);
    const was = await c.needs();
    const its = { schemaName: PI, name: bill.name! };
    const said = (await withOpensOnlyIn(c.g.fyo, its)).opensOnlyIn;
    t.equal(!!said, isNeeded, `${name}: ${said?.note ?? 'nothing said'}`);
    const stored = (await c.g.fyo.doc.getDoc(PI, bill.name)) as Any;
    t.equal(!!(await restWithoutLeftOff(stored)), isNeeded, 'by its count');
    t.equal(await c.needs(), was, 'asking changes nothing');
    await bill.submit();
    t.equal(await c.needs(), said?.needs ?? was, 'and posting does as said');
    await closeAll();
  }
  t.end();
});

test('issue 425: goods go back after the bill', async (t) => {
  const c = await start();
  const receipt = await c.receive(CAME);
  const was = await c.needs();
  const bill = await c.bill(receipt, [CAME[0], CAME[1], BILL[2]]);
  t.equal(await c.needs(), was, 'no later version for it');
  await c.back(receipt, [[2, 60000]], '2026-08-06');
  t.deepEqual(await wentBackBefore(bill), [], 'none before it');
  t.deepEqual(
    (await c.rest(bill)).lines,
    [[9, 100000]],
    'the rest is as it was'
  );
  await closeAll();
  t.end();
});

test('issue 425: a bill from before, and a cancelled return', async (t) => {
  const c = await start();
  const receipt = await c.receive(CAME);
  const sent = await c.back(receipt, [[2, 60000]]);
  const bill = await c.bill(receipt, BILL);
  await sent.cancel();
  t.deepEqual([...(await restIsOff(bill))], [[c.item, -2]], '2 too many');
  t.deepEqual((await c.rest(bill)).lines, [[9, 100000]], 'the count stays');
  await closeAll();

  const o = await start();
  const first = await o.receive(CAME);
  await o.back(first, [[2, 60000]]);
  const old = await o.bill(first, BILL);
  // As v0.4.76 counted it.
  const last = old.items[2];
  await o.g.fyo.db.update('PurchaseInvoiceItem', {
    ...{ name: last.name, stockNotTransferred: 7 },
  });
  last.stockNotTransferred = 7;
  t.deepEqual([...(await restIsOff(old))], [[o.item, 2]], '2 too few');
  const rest = await o.rest(old);
  t.deepEqual(rest.lines, [[7, 100000]], 'its count stays, too');
  await o.come(rest);
  t.deepEqual([...(await restIsOff(old))], [[o.item, 2]], 'also when it is in');
  t.equal(await o.open(), 200000, 'and what they cost is open');
  await closeAll();
  t.end();
});

/** Month end's list: which kind, how many units. */
const listed = async (c: Any) => {
  const waits = await waitingNotes(c.g.fyo, '2026-12-31');
  const left = await backBeforeLeft(c.g.fyo, '2026-12-31', 50, waits.before);
  return {
    kinds: (left?.bills ?? []).map((b) => [b.kind, b.units]),
    words: (left?.bills ?? []).map((b) => b.words.en).join(' '),
    backs: waits.backs.length,
    amounts: waits.backs.map((b) => [
      ...[b.amount.float, b.owed.float],
      ...(b.ifOn ?? []).map((x) => x.bill),
    ]),
  };
};
const said = async (doc: Any) => (await goodsBackNote(doc))?.words?.en ?? '';

test('issue 425: what the pages say when the prices tell', async (t) => {
  const c = await start();
  const receipt = await c.receive(CAME);
  const sent = await c.back(receipt, [[2, 60000]]);
  const bill = await c.draft(receipt, BILL);
  const note = await goodsBackNote(bill);
  t.ok(
    note!.words!.en.includes(
      "By its prices they aren't on it, so 9 are still to come."
    ),
    `the bill's draft: ${note!.words!.en}`
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.notOk(/[{}]|undefined/.test(note!.words![lang]), `${lang} is filled in`);
  await bill.submit();
  t.deepEqual((await listed(c)).kinds, [], 'Month end has nothing to say');
  t.equal((await listed(c)).backs, 0, 'and asks for no debit note');
  const { its } = await c.rest(bill);
  t.equal(await said(its), '', 'nor has the receipt for the rest');
  const cancel = await cancelBackNote(sent);
  t.ok(
    cancel!.words.en.includes('receive what really comes'),
    `cancelling the return: ${cancel!.words.en}`
  );
  await sent.cancel();
  const many = await listed(c);
  t.deepEqual(many.kinds, [['many', 2]], 'then Month end says it');
  t.ok(many.words.includes('receive what really comes'), many.words);
  await closeAll();
  t.end();
});

test('issue 425: what they say when the prices do not', async (t) => {
  const c = await start();
  const receipt = await c.receive([[8, 80000]]);
  await c.back(receipt, [[2, 80000]]);
  const bill = await c.draft(receipt, [[15, 80000]]);
  const note = await goodsBackNote(bill);
  t.ok(note!.above!.en.includes("can't tell whether they are on it"), 'asks');
  for (const [of, wanted] of [
    [
      'only what was kept',
      "don't enter a second one with this invoice's number",
    ],
    ['all, with a credit', 'record only the missing part once as a debit note'],
    ['a delivery still to come', 'enter only the part for the goods kept'],
  ])
    t.ok(note!.words!.en.includes(wanted), `the invoice has ${of}`);
  await bill.submit();
  const { its } = await c.rest(bill);
  t.ok((await said(its)).includes('2 can be missing'), 'the rest: 2 fewer');
  const left = await listed(c);
  t.deepEqual(left.kinds, [['untold', 2]], 'Month end asks');
  t.deepEqual(
    left.amounts,
    [[160000, 176000, bill.name]],
    'with the amounts, if the bill has them'
  );
  await closeAll();
  t.end();
});

test('issue 425: the bill has only what stayed, or all that came', async (t) => {
  // With 7, one of the two is on it, or one more is still to come.
  for (const [lines, amounts, kinds] of [
    [[[6, 80000]], [], []],
    [[[7, 80000]], [[80000, 88000]], [['untold', 2]]],
    [[[8, 80000]], [[160000, 176000]], []],
  ] as [Line[], Any[], Any[]][]) {
    const c = await start();
    const receipt = await c.receive([[8, 80000]]);
    await c.back(receipt, [[2, 80000]]);
    const bill = await c.bill(receipt, lines);
    const left = await listed(c);
    t.deepEqual(left.kinds, kinds, `${lines[0][0]} billed: what is asked`);
    t.deepEqual(
      left.amounts.map((x: Any[]) => x.slice(0, 2)),
      amounts,
      'what the supplier owes'
    );
    t.equal(left.amounts[0]?.[2], kinds.length ? bill.name : undefined);
    t.equal(
      (await said(bill)).includes('with all bills recorded for it'),
      !!amounts.length
    );
    await closeAll();
  }
  t.end();
});

test('issue 425: two bills that have together what came', async (t) => {
  for (const method of ['MovingAverage', 'FIFO'] as Method[]) {
    const c = await start('tt133', method);
    const receipt = await c.receive([[10, 80000]]);
    await c.back(receipt, [[4, 80000]]);
    await c.bill(receipt, [[6, 80000]]);
    t.deepEqual((await listed(c)).amounts, [], `${method}: what stayed`);
    // The 4 can be new ones as well: a bill for as many as came is read as one
    // for all of them, and its own page asks.
    const second = await c.draft(receipt, [[4, 80000]]);
    const asks = (await goodsBackNote(second))?.above?.en ?? '';
    t.ok(asks.includes("can't tell whether they are on it"), asks);
    await second.submit();
    const left = await listed(c);
    t.deepEqual(left.amounts, [[320000, 352000]], `${method}: the amounts`);
    t.deepEqual(left.kinds, [], `${method}: with no question`);
    await closeAll();
  }
  t.end();
});

test('issue 425: a household’s amount is what the supplier owes', async (t) => {
  // Came at 80,000, went back, billed; what the supplier owes; the bill's price.
  for (const [came, gone, billed, owed, price = 80000] of [
    [10, 4, 8, 176000],
    [8, 2, 8, 176000],
    [8, 3, 6, 88000],
    [8, 2, 15, 176000],
    [8, 3, 9, 264000],
    [8, 2, 8, 198000, 90000],
    [8, 2, 8, 154000, 70000],
    [8, 2, 15, 198000, 90000],
  ])
    for (const method of ['MovingAverage', 'FIFO'] as Method[]) {
      const what = `${method}, ${came} came, ${gone} back, ${billed} billed at ${price}`;
      const c = await start('household', method);
      const receipt = await c.receive([[came, 80000]]);
      await c.back(receipt, [[gone, 80000]]);
      const bill = await c.bill(receipt, [[billed, price]]);
      const named = async () =>
        (await listed(c)).amounts.map((x: Any[]) => x.slice(0, 2));
      t.deepEqual(await named(), [[owed, owed]], what);
      const rest = await c.rest(bill);
      if (rest.lines.length) {
        await c.come(rest);
        t.deepEqual(await named(), [[owed, owed]], `${what}, the rest is in`);
      }
      await closeAll();
    }
  t.end();
});

test('issue 425: nor the receipt’s price, on a bill without VAT', async (t) => {
  for (const method of ['MovingAverage', 'FIFO'] as Method[])
    for (const [price, owed] of [
      [80000, 160000],
      [90000, 180000],
      [70000, 140000],
    ]) {
      const c = await start('household', method);
      const receipt = await c.receive([[8, 80000]]);
      await c.back(receipt, [[2, 80000]]);
      await c.bill(receipt, [[8, price]], null);
      const { amounts } = await listed(c);
      t.deepEqual(amounts, [[owed, owed]], `${method}, at ${price}`);
      await closeAll();
    }
  t.end();
});

test('issue 425: goods at two prices are rounded together', async (t) => {
  const c = await start('household');
  const receipt = await c.receive([
    [3, 33333],
    [3, 44443],
  ]);
  await c.g.post(
    P,
    { party: 'NCC', date: day('2026-08-02'), returnAgainst: receipt.name },
    [33333, 44443].map((rate) => ({
      ...{ item: c.item, rate, location: c.g.location, quantity: -1 },
    }))
  );
  await c.bill(receipt, [
    [3, 33333],
    [3, 44443],
  ]);
  const [[amount, owed]] = (await listed(c)).amounts;
  // 36,666.3 and 48,887.3 are 85,553.6: each by itself would give 85,553.
  t.deepEqual([amount, owed], [85554, 85554]);
  await closeAll();
  t.end();
});

test('issue 425: all billed, and a debit note for dearer ones', async (t) => {
  for (const method of ['MovingAverage', 'FIFO'] as Method[]) {
    const c = await start('tt133', method);
    const receipt = await c.receive([
      [3, 30000],
      [3, 40000],
    ]);
    await c.back(receipt, [[2, 30000]]);
    const bill = await c.bill(receipt, [
      [3, 30000],
      [3, 40000],
    ]);
    const note = await c.g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: '2026-08-10' },
      ...{ returnReason: 'x', lines: [{ line: 2, item: c.item, quantity: 2 }] },
    });
    await ((await c.g.fyo.doc.getDoc(PI, note.name)) as Any).submit();
    const { kinds, amounts } = await listed(c);
    t.deepEqual([kinds, amounts, await c.open()], [[], [], 0], method);
    await closeAll();
  }
  t.end();
});

test('issue 425: a bill for goods that are gone still needs its note', async (t) => {
  const c = await start();
  const receipt = await c.receive([
    [4, 100000],
    [4, 80000],
  ]);
  await c.back(receipt, [[4, 100000]]);
  const bill = await c.bill(receipt, [[1, 100000]]);
  const left = await listed(c);
  t.deepEqual(
    [left.kinds, left.backs],
    [[], 1],
    'fewer than stayed: nothing to ask, so Month end names the missing note'
  );
  t.equal(await c.open(), -220000, 'which is open on 3389');
  t.notOk(
    (await said(bill)).includes('with all bills recorded for it'),
    'nor asks its page'
  );
  await closeAll();
  t.end();
});

/** With the tools, as an agent does it; a Vietnamese invoice number is once only. */
test('issue 425: a bill for each goods receipt, as the question says', async (t) => {
  const c: Any = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const receive = async (quantity: number, date: string) => {
    const its = await c.write('create_draft_purchase_receipt', {
      ...{ party: 'NCC', date },
      items: [{ item: 'Hàng', quantity, rate: '80000', location: c.location }],
    });
    await c.post(P, its.name);
    return its.name as string;
  };
  const number = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };
  const billOf = async (receipt: string, more: Any) => {
    const its = await c.write('draft_invoice_from_receipt', {
      receipt,
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
      ...more,
    });
    await c.post(PI, its.name);
    return its.items.map((l: Any) => l.quantity);
  };
  const first = await receive(8, '2026-08-01');
  const back = await c.write('draft_stock_return', {
    against: { schemaName: P, name: first },
    lines: [{ item: 'Hàng', quantity: 2 }],
    date: '2026-08-02',
  });
  await c.post(P, back.name);
  // The invoice is for 15: the draft for all of it asks, the part doesn't.
  const draft = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: first, ...number, invoiceDate: '2026-08-05' },
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  const asks = async (quantity: number) => {
    const { goodsBack } = await c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: draft.name, party: 'NCC' },
      date: '2026-08-05',
      items: [{ item: 'Hàng', quantity, rate: '80000', tax: 'VAT-10-IN' }],
    });
    return !!goodsBack?.words.en.includes('cover only the goods you kept?');
  };
  t.deepEqual(
    [await asks(15), await asks(6)],
    [true, false],
    'one now, for the goods that were kept'
  );
  await c.post(PI, draft.name);
  const second = await receive(9, '2026-09-09');
  const rest = { ...number, partOfInvoice: true, date: '2026-09-10' };
  // An invoice for the kept ones alone is billed: 6 at 80,000, with VAT.
  const more = await billOf(second, {
    ...{ ...rest, partOfInvoiceTotal: '528000' },
  }).catch((e: Any) => String(e.message));
  t.ok(
    String(more).includes('more than the 528000.00 on the invoice'),
    'by its total, no second bill for goods that are not on it'
  );
  t.deepEqual(
    await billOf(second, { ...rest, partOfInvoiceTotal: '1320000' }),
    [9],
    'and one with the same number for the rest'
  );
  const rows = (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Any[];
  const on = (code: string) =>
    rows
      .filter((r) => String(r.account).startsWith(code))
      .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0) || 0;
  t.deepEqual(
    [on('3389'), on('1561'), on('331')],
    [0, 1200000, -1320000],
    'nothing is open, and what is owed is the invoice'
  );
  const vat = async (month: string) => {
    const { indicators } = await c.read('get_vat_return', {
      period: `2026-${month}`,
    });
    return Number(indicators.find((x: Any) => x.id === '25').value);
  };
  t.deepEqual(
    [await vat('08'), await vat('09')],
    [48000, 72000],
    'the VAT of each bill is in its own month, together the invoice once'
  );
  const { findings } = await c.read('get_control_findings', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    findings.filter((f: Any) => f.rule === 'DUPLICATE_BILL'),
    [],
    'and neither is named as a double'
  );
  const left = await listed({ g: c });
  t.deepEqual([left.kinds, left.backs], [[], 0], 'Month end has nothing');
  await closeAll();
  t.end();
});

test('issue 425: a bill from before v0.4.90 is put right', async (t) => {
  const c = await start();
  const receipt = await c.receive(CAME);
  await c.back(receipt, [[2, 60000]]);
  const bill = await c.bill(receipt, BILL);
  const last = bill.items[2];
  const old = { name: last.name, stockNotTransferred: 7 };
  await c.g.fyo.db.update('PurchaseInvoiceItem', old);
  last.stockNotTransferred = 7;
  await c.come(await c.rest(bill));
  const left = await listed(c);
  t.deepEqual(left.kinds, [['short', 2]], 'Month end names it');
  t.ok(/200[.,]000/.test(left.words), `with its amount: ${left.words}`);
  await c.receive([[2, 100000]]);
  t.deepEqual((await listed(c)).kinds, [], 'gone once those are in');
  t.deepEqual([await c.open(), await c.worth()], [0, 1360000], 'and it fits');
  await closeAll();
  t.end();
});

test('issue 425: a bill from before v0.4.90 that has a debit note', async (t) => {
  for (const method of ['MovingAverage', 'FIFO'] as Method[]) {
    const c = await start('tt133', method);
    const { g, item } = c;
    const receipt = await c.receive(CAME);
    await c.back(receipt, [[2, 60000]]);
    const bill = await c.bill(receipt, BILL);
    const last = bill.items[2];
    const old = { name: last.name, stockNotTransferred: 7 };
    await g.fyo.db.update('PurchaseInvoiceItem', old);
    last.stockNotTransferred = 7;
    await c.come(await c.rest(bill));
    const noteFor = async (line: number, date: string) => {
      const note = await g.write('create_draft_credit_note', {
        ...{ invoiceType: PI, invoice: bill.name, date, returnReason: 'x' },
        lines: [{ item, line, quantity: 1 }],
      });
      await ((await g.fyo.doc.getDoc(PI, note.name)) as Any).submit();
    };
    await noteFor(1, '2026-08-10');
    const left = await listed(c);
    t.deepEqual(left.kinds, [['short', 2]], `${method}: a note for others`);
    t.ok(/200[.,]000/.test(left.words), `${method}: ${left.words}`);
    await noteFor(3, '2026-08-11');
    t.deepEqual(
      (await listed(c)).kinds,
      [],
      `${method}: one that can be for those that are missing`
    );
    await closeAll();
  }
  t.end();
});

test('issue 425: with its credit note in, the question ends', async (t) => {
  // The bill has the two that went back: nothing more is to come, or 7.
  for (const kind of ['tt133', 'household'] as const)
    for (const method of ['MovingAverage', 'FIFO'] as Method[])
      for (const more of [0, 7]) {
        const what = `${kind}, ${method}, ${more} to come`;
        const c = await start(kind, method);
        const receipt = await c.receive([[8, 80000]]);
        await c.back(receipt, [[2, 80000]]);
        const bill = await c.draft(receipt, [[8 + more, 80000]]);
        const asks = (await goodsBackNote(bill))?.above?.en ?? '';
        t.ok(/can't tell|are on it|went back/.test(asks), `${what}: ${asks}`);
        await bill.submit();
        const asked = await listed(c);
        t.deepEqual(asked.kinds, more ? [['untold', 2]] : [], 'Month end asks');
        t.equal(asked.backs, 1, `${what}: and names the amount`);
        const note = await c.g.write('create_draft_credit_note', {
          ...{ invoiceType: PI, invoice: bill.name, date: '2026-08-10' },
          ...{ returnReason: 'x', lines: [{ item: c.item, quantity: 2 }] },
        });
        await ((await c.g.fyo.doc.getDoc(PI, note.name)) as Any).submit();
        const done = async (when: string) => {
          const left = await listed(c);
          t.deepEqual([left.kinds, left.backs], [[], 0], `${what}, ${when}`);
          t.notOk(
            (await said(bill)).includes('with all bills recorded for it'),
            `${what}, ${when}: nor does its page ask`
          );
        };
        await done('with the note');
        const rest = await c.rest(bill);
        t.equal(rest.lines[0]?.[0] ?? 0, more, `${what}: the rest`);
        if (more) {
          t.notOk(
            (await said(rest.its)).includes('can be missing'),
            'its draft'
          );
          await c.come(rest);
          await done('with the rest');
        }
        t.equal(await c.open(), 0, `${what}: nothing is open`);
        await closeAll();
      }
  t.end();
});
