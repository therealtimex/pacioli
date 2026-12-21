/**
 * Issue 197: a sale that earned loyalty points is cancelled, or its goods come
 * back, after later sales used the points. Whoever asks for it and whoever
 * approves it is told which sales, how many points and what they were worth;
 * nothing is refused, and nothing of it is signed. Synthetic books.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { earnedPointsSpent, loyaltyRedemptionShortfalls } from 'models/helpers';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { serializeInvoice } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  Any,
  closingTest as test,
  Country,
  returnsCompany,
  seeded,
} from './returnsWithin';

const TOKEN = 'test-approver-token-points-spent-00001';
let seq = 0;
/** Open for the set-up; `gated` on, it posts only what was approved. */
let gated = false;
const gate = {
  ...approvalsPostingGate,
  check: (...a: Any[]) =>
    ((gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any).check(
      ...a
    ),
  confirmed: (...a: Any[]) =>
    gated ? (approvalsPostingGate as Any).confirmed(...a) : Promise.resolve(),
} as typeof approvalsPostingGate;
const gatedIn = async (run: () => Promise<void>) => {
  const had = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  gated = true;
  try {
    await run();
  } finally {
    gated = false;
    if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = had;
  }
};
const human = {
  decision: 'approve',
  approverId: 'h',
  approverKind: 'human',
  reason: 'ok',
} as const;

/** 1 point per 1 of the total, each worth 0.01. */
async function club(country: Country = 'United States', expiryDays = 30) {
  const c = await returnsCompany(country, { postingGate: gate });
  const { fyo } = c;
  const k = country === 'Vietnam' ? 1000 : 1;
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = async (tool: string, input: Any) =>
    await read(tool, {
      idempotencyKey: `points-spent-key-${++seq}`,
      agentId: 'a',
      reason: 'test',
      ...input,
    });
  const [{ name: expense }] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as Any[];
  await write('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: 'Buyer',
    program: 'Club',
  });
  const draft = async (
    date: string,
    total: number,
    points = 0,
    quantity = 1
  ) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Buyer',
      date: parseCalendarDate(date),
      loyaltyProgram: 'Club',
      ...(points ? { redeemLoyaltyPoints: true, loyaltyPoints: points } : {}),
      items: [{ item: 'One', quantity, rate: fyo.pesa(total).div(quantity) }],
    } as Any) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    return doc;
  };
  const sell = async (...of: Parameters<typeof draft>) => {
    const doc = await draft(...of);
    await doc.submit();
    return doc;
  };
  /** A draft credit note of `quantity`, or of all that is left. */
  const note = async (sale: Invoice, date: string, quantity?: number) => {
    const doc = (await sale.getReturnDoc()) as Invoice;
    if (quantity) await doc.items![0].set('quantity', -quantity);
    doc.returnReason = 'test';
    await doc.set('date', parseCalendarDate(date));
    await doc.runFormulas();
    await doc.sync();
    return doc;
  };
  const again = async (doc: Invoice) =>
    (await fyo.doc.getDoc('SalesInvoice', doc.name, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
  /** As the document's page reads it. */
  const page = async (doc: Invoice) =>
    (await serializeInvoice(fyo, await again(doc))) as Any;
  const of = async (doc: Invoice) => await earnedPointsSpent(await again(doc));
  const short = async () =>
    (await loyaltyRedemptionShortfalls(fyo)).flatMap((p) =>
      p.short.map((s) => [s.invoice, s.short] as [string, number])
    );
  return { fyo, read, write, draft, sell, note, again, page, of, short, k };
}

const spentOn = (
  sale: Invoice,
  done: boolean,
  ...used: [Invoice, number, string][]
) => ({
  sale: sale.name,
  done,
  usedOn: used.map(([s, points, value]) => ({ sale: s.name, points, value })),
});

test('the issue: cancelled after its points were used', async (t) => {
  const b = await club();
  const earned = await b.sell('2026-03-01', 100);
  await gatedIn(async () => {
    const ask = { schemaName: 'SalesInvoice', name: earned.name };
    const first = await b.write('request_approval', {
      ...ask,
      action: 'cancel',
    });
    t.notOk(first.approval.pointsSpent, 'asked before they are used: nothing');

    gated = false;
    const used = await b.sell('2026-03-16', 50, 90);
    gated = true;
    const would = spentOn(earned, false, [used, 90, '0.90']);
    const { id, contentHash } = first.approval;
    const page = (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => b.fyo }
    )) as Any;
    t.deepEqual(
      [page.payload.approval.pointsSpent, page.payload.approval.contentHash],
      [would, contentHash],
      'used before it is approved: the approver sees it; the same is signed'
    );
    t.deepEqual(
      (await b.read('get_approval', { id })).pointsSpent,
      would,
      'and the agent'
    );
    const asked = await b.write('request_approval', {
      ...ask,
      action: 'cancel',
    });
    t.deepEqual(
      [asked.alreadyRequested, asked.approval.pointsSpent],
      [true, would],
      'asked again: in the answer'
    );
    t.notOk(
      (await b.page(earned)).loyaltyPointsSpent,
      'not on the page of a sale nobody cancels'
    );

    await decideApproval(b.fyo, id, human, TOKEN);
    const cancelled = await b.write('cancel_document', ask);
    const has = spentOn(earned, true, [used, 90, '0.90']);
    t.deepEqual(
      [
        cancelled.loyaltyPointsSpent,
        (await b.page(earned)).loyaltyPointsSpent,
        (await b.read('get_approval', { id })).pointsSpent,
      ],
      [has, has, has],
      'not refused: the answer, its page and the approval say it afterwards'
    );
    t.deepEqual(
      (await b.read('get_customer_loyalty', { party: 'Buyer' })).uncovered,
      [{ invoice: used.name, date: '2026-03-16', points: 90, value: '0.90' }],
      'and the customer’s points'
    );
  });
});

test('a rejected cancel doesn’t warn any more', async (t) => {
  const b = await club();
  const earned = await b.sell('2026-03-01', 100);
  const used = await b.sell('2026-03-16', 50, 90);
  await gatedIn(async () => {
    const { id, pointsSpent } = (
      await b.write('request_approval', {
        schemaName: 'SalesInvoice',
        name: earned.name,
        action: 'cancel',
      })
    ).approval;
    t.deepEqual(pointsSpent, spentOn(earned, false, [used, 90, '0.90']));
    const no = { ...human, decision: 'reject' } as const;
    await decideApproval(b.fyo, id, no, TOKEN);
    t.notOk((await b.read('get_approval', { id })).pointsSpent, 'rejected');
  });
});

test('points taken back are not shown as redeemed', async (t) => {
  const b = await club();
  const sale = await b.sell('2026-03-01', 100, 0, 4);
  const other = await b.sell('2026-03-02', 40);
  const used = await b.sell('2026-03-03', 50, 10);
  await (await b.note(sale, '2026-03-04', 1)).submit();
  await other.cancel();
  await used.cancel();
  const { entries } = await b.read('get_customer_loyalty', {
    party: 'Buyer',
    asOf: '2026-03-05',
  });
  t.deepEqual(
    entries
      .map((e: Any) => [
        e.points,
        e.takenBack ?? false,
        e.redeemedValue,
        e.redeemable,
      ])
      .sort((x: Any, y: Any) => x[0] - y[0]),
    [
      [-40, true, null, undefined],
      [-25, true, null, undefined],
      [-10, false, '0.10', undefined],
      [10, false, null, false],
      [40, true, null, false],
      [100, false, null, true],
    ],
    'a cancel’s and a credit note’s; a redemption is one'
  );
});

test('only points still there say they can be redeemed', async (t) => {
  const b = await club();
  const first = await b.sell('2026-03-01', 100);
  const second = await b.sell('2026-03-02', 40);
  const third = await b.sell('2026-03-03', 30);
  await b.sell('2026-03-10', 50, 120);
  await (await b.note(third, '2026-03-11')).submit();
  const at = async (asOf: string) => {
    const c = await b.read('get_customer_loyalty', { party: 'Buyer', asOf });
    const says = (d: Any) =>
      c.entries.find((e: Any) => e.invoice === d.name && e.points > 0)
        .redeemable;
    return [c.redeemable, says(first), says(second), says(third)];
  };
  t.deepEqual(await at('2026-03-12'), [20, false, true, false], 'after both');
  t.deepEqual(
    await at('2026-03-02'),
    [20, true, false, false],
    'before: the later sale holds the rest'
  );
  const party = await b.fyo.doc.getDoc('Party', 'Buyer');
  await party.setAndSync('loyaltyProgram', '');
  t.deepEqual(
    await at('2026-03-12'),
    [0, false, false, false],
    'out of the program: none'
  );
});

test('a credit note: whole and in part, alone and in a batch', async (t) => {
  const b = await club();
  const earned = await b.sell('2026-03-01', 100, 0, 4);
  const used = await b.sell('2026-03-16', 50, 60);
  const one = await b.note(earned, '2026-03-20', 1);
  t.equal(await b.of(one), null, 'one of four: 75 are left for the 60');
  await one.submit();
  const two = await b.note(earned, '2026-03-21', 2);
  const would = spentOn(earned, false, [used, 35, '0.35']);
  const has = { ...would, done: true };
  const get = { schemaName: 'SalesInvoice', name: two.name };
  t.deepEqual(
    (await b.page(two)).loyaltyPointsSpent,
    would,
    'three of four: 25 are left, 35 short'
  );
  await gatedIn(async () => {
    const asked = await b.write('request_approval', get);
    t.deepEqual(asked.approval.pointsSpent, would, 'asked alone');
    const { batch } = await b.write('request_batch_approval', {
      documents: [get],
    });
    const said = [{ name: two.name, ...would }];
    t.deepEqual(
      [
        batch.pointsSpent,
        (await b.read('get_batch_approval', { id: batch.id })).pointsSpent,
      ],
      [said, said],
      'in a batch: the agent’s answers'
    );
    await decideBatch(b.fyo, batch.id, human, TOKEN);
    const out = await b.write('submit_batch', { batchId: batch.id });
    t.ok(out.complete, 'posted');
    t.deepEqual(
      (await b.page(two)).loyaltyPointsSpent,
      has,
      'its page afterwards'
    );
  });
  const rest = await b.note(earned, '2026-03-22');
  t.deepEqual(
    (await b.of(rest))!.usedOn,
    [{ sale: used.name, points: 25 }],
    'the last one: only its own 25, not the 35 short before it'
  );
  await rest.submit();
  t.deepEqual(await b.short(), [[used.name, 60]], 'all 60');
  await rest.cancel();
  t.equal(await b.of(rest), null, 'a cancelled note takes nothing');
});

test('the customer can still buy, return and use new points', async (t) => {
  for (const undo of ['cancel', 'note']) {
    const b = await club();
    const earned = await b.sell('2026-03-01', 100);
    await b.sell('2026-03-16', 50, 90);
    const small = await b.sell('2026-03-17', 20);
    if (undo === 'cancel') await earned.cancel();
    else await (await b.note(earned, '2026-03-20')).submit();
    const party = await b.fyo.getValue('Party', 'Buyer', 'loyaltyPoints');
    t.equal(party, -70, `${undo}: 70 points too many used`);
    await (await b.note(small, '2026-03-21')).submit();
    await b.sell('2026-03-22', 60);
    const before = await b.short();
    const used = await b.sell('2026-03-23', 50, 60);
    t.deepEqual(
      [used.submitted, await b.short()],
      [true, before],
      `${undo}: a credit note, a sale, and a sale with its new points`
    );
    const over = await b.draft('2026-03-24', 50, 10).catch((e: Error) => e);
    t.match(
      over instanceof Error
        ? over.message
        : await over.submit().then(
            () => 'posted',
            (e: Error) => e.message
          ),
      /point/,
      `${undo}: points it doesn’t have are refused`
    );
  }
});

test('who is named, and who is not', async (t) => {
  const b = await club();
  const first = await b.sell('2026-03-01', 100);
  const second = await b.sell('2026-03-05', 40);
  const a = await b.sell('2026-03-10', 50, 60);
  t.equal(await b.of(second), null, 'the other sale’s points cover it');
  t.deepEqual(
    (await b.of(first))!.usedOn,
    [{ sale: a.name, points: 20 }],
    'covered in part: the rest'
  );
  const c = await b.sell('2026-03-12', 50, 70);
  t.deepEqual(
    (await b.of(first))!.usedOn,
    [
      { sale: a.name, points: 20 },
      { sale: c.name, points: 70 },
    ],
    'two later sales, each with its own'
  );
  await c.cancel();
  t.deepEqual(
    (await b.of(first))!.usedOn,
    [{ sale: a.name, points: 20 }],
    'one cancelled: not named'
  );
  t.equal(await b.of(a), null, 'a sale that used points earned none');
  await first.cancel();
  t.deepEqual(
    [(await b.of(first))!.done, (await b.of(second))!.usedOn],
    [true, [{ sale: a.name, points: 40 }]],
    'the second one now: its 40, without the 20 short already'
  );

  const late = await b.sell('2026-05-01', 30);
  const d = await b.sell('2026-05-02', 50, 30);
  t.deepEqual(
    (await b.of(late))!.usedOn,
    [{ sale: d.name, points: 30 }],
    'points that had expired by then cover nothing'
  );
});

test('a batch is judged in the order it posts: two notes of one sale', async (t) => {
  // The verifier's early look, S3: each note was judged alone.
  const b = await club();
  const earned = await b.sell('2026-03-01', 100, 0, 4);
  const use = await b.sell('2026-03-16', 50, 40);
  const n1 = await b.note(earned, '2026-03-20', 2);
  const n2 = await b.note(earned, '2026-03-21', 2);
  await gatedIn(async () => {
    const documents = [n1, n2].map((d) => ({
      schemaName: 'SalesInvoice',
      name: d.name,
    }));
    const { batch } = await b.write('request_batch_approval', { documents });
    t.deepEqual(
      batch.pointsSpent,
      [{ name: n2.name, ...spentOn(earned, false, [use, 40, '0.40']) }],
      'the first leaves 50 for the 40 used; the second is named for them'
    );
    const page = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch.id,
        query: { items: '1', snapshots: '1' },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => b.fyo }
    )) as Any;
    t.deepEqual(
      page.payload.batch.items.map((i: Any) => i.pointsSpent?.usedOn ?? null),
      [null, [{ sale: use.name, points: 40, value: '0.40' }]],
      'the page says the same, on the second'
    );
    await decideBatch(b.fyo, batch.id, human, TOKEN);
    t.ok((await b.write('submit_batch', { batchId: batch.id })).complete);
    t.deepEqual(await b.short(), [[use.name, 40]], 'as the books then lack');
  });
  await b.fyo.close();
  t.end();
});

test('a batch is judged in the order it posts: its own sale uses the points', async (t) => {
  const b = await club();
  const earned = await b.sell('2026-03-01', 100, 0, 4);
  const use = await b.draft('2026-03-16', 50, 90);
  const n1 = await b.note(earned, '2026-03-20');
  await gatedIn(async () => {
    const documents = [use, n1].map((d) => ({
      schemaName: 'SalesInvoice',
      name: d.name,
    }));
    const { batch } = await b.write('request_batch_approval', { documents });
    t.deepEqual(
      batch.pointsSpent?.map((p: Any) => [
        p.name,
        p.usedOn.map((u: Any) => [u.sale, u.points]),
      ]),
      [[n1.name, [[use.name, 90]]]],
      'the note, for the 90 the batch’s own sale uses before it'
    );
    await decideBatch(b.fyo, batch.id, human, TOKEN);
    t.ok((await b.write('submit_batch', { batchId: batch.id })).complete);
    t.deepEqual(await b.short(), [[use.name, 90]], 'as the books then lack');
    const after = (await b.read('get_batch_approval', { id: batch.id })) as Any;
    t.deepEqual(
      after.pointsSpent?.map((p: Any) => [p.name, p.done]),
      [[n1.name, true]],
      'posted: as its own page says it'
    );
  });
  await b.fyo.close();
  t.end();
});

test('a batch whose draft was discarded after a refused submit still opens', async (t) => {
  // Verdict v17 (S2): the page and get_batch_approval answered 404.
  const b = await club();
  const earned = await b.sell('2026-03-01', 100, 0, 4);
  const use = await b.sell('2026-03-16', 50, 40);
  const a = await b.draft('2026-03-18', 30);
  const n1 = await b.note(earned, '2026-03-20', 2);
  const n2 = await b.note(earned, '2026-03-21', 2);
  await gatedIn(async () => {
    const documents = [a, n1, n2].map((d) => ({
      schemaName: 'SalesInvoice',
      name: d.name,
    }));
    const { batch } = await b.write('request_batch_approval', { documents });
    await decideBatch(b.fyo, batch.id, human, TOKEN);
    // Changed since approval: its submit is refused, then it is discarded.
    const changed = await b.again(a);
    await changed.items![0].set('quantity', 2);
    await changed.runFormulas();
    await changed.sync();
    const out = await b.write('submit_batch', { batchId: batch.id });
    t.equal(out.stoppedAt?.name, a.name, 'its submit is refused');
    await b.write('discard_draft', {
      schemaName: 'SalesInvoice',
      name: a.name,
    });
    t.notOk(await b.fyo.db.exists('SalesInvoice', a.name as string), 'gone');
    for (const includeItems of [false, true]) {
      const read = (await b.read('get_batch_approval', {
        id: batch.id,
        includeItems,
      })) as Any;
      t.deepEqual(
        read.pointsSpent?.map((p: Any) => [p.name, p.usedOn[0].points]),
        [[n2.name, 40]],
        `get_batch_approval (includeItems ${includeItems}) opens, in order`
      );
    }
    const page = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch.id,
        query: { items: '1', snapshots: '1' },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => b.fyo }
    )) as Any;
    t.equal(page.status, 200, 'the page opens');
    t.deepEqual(
      page.payload.batch.items.map(
        (i: Any) => i.pointsSpent?.usedOn?.[0]?.sale ?? null
      ),
      [null, null, use.name],
      'and says the same'
    );
  });
  await b.fyo.close();
  t.end();
});

/**
 * The database reads `run` makes, each as [method, schema, options]: the
 * read methods of `fyo.db` are wrapped for the call only.
 */
async function readsOf<T>(fyo: Any, run: () => Promise<T>) {
  const db = fyo.db as Any;
  const methods = [
    'get',
    'getAll',
    'getAllRaw',
    'exists',
    'count',
    'getSingleValues',
  ];
  const real = new Map(methods.map((m) => [m, db[m]]));
  const reads: [string, string, Any][] = [];
  for (const m of methods)
    db[m] = function (schemaName: string, options: Any, ...rest: Any[]) {
      reads.push([m, schemaName, options]);
      return real.get(m).call(this, schemaName, options, ...rest);
    };
  try {
    return { out: await run(), reads };
  } finally {
    for (const m of methods) db[m] = real.get(m);
  }
}

test('a batch of 300 credit notes reads each customer once', async (t) => {
  // Issue 248: this was a 2,000 ms wall-clock check in the shared suite, and
  // it failed on load alone. What it stood for is a read count: the slow
  // version (2.5 s) read the customer's points again for every note. The
  // reads are counted instead; the time is printed, and checked only when
  // asked for (PACIOLI_PERF=1, tests/README.md).
  const b = await club();
  const documents: Any[] = [];
  for (let i = 0; i < 300; i++) {
    const n = await b.note(await b.sell('2026-03-01', 10 + i), '2026-03-20');
    documents.push({ schemaName: 'SalesInvoice', name: n.name });
  }
  await b.sell('2026-03-16', 50, 4000);
  const { batchPointsSpent } = await import('../pointsSpent');
  /** The reads of the batch's first `n` notes, judged as a batch. */
  const judged = (n: number) =>
    readsOf(b.fyo, () =>
      batchPointsSpent(b.fyo, documents.slice(0, n), 'pending')
    );
  // Once for the first 150 before the 300 and once after: the same count, so
  // nothing read for the 300 is cached for the 150, nor the other way round.
  const before = await judged(150);
  const at = Date.now();
  const { out, reads } = await judged(300);
  const ms = Date.now() - at;
  const after = await judged(150);
  t.comment(`300 notes: ${ms} ms (diagnostic only), ${reads.length} reads`);
  t.equal(
    after.reads.length,
    before.reads.length,
    `150 notes, before the 300 and after: ${before.reads.length} reads both times`
  );
  /** The customer's points, and which of their sales redeem. */
  const points = ([, s, o]: [string, string, Any]) =>
    s === 'LoyaltyPointEntry' && Boolean(o?.filters?.customer);
  const redeeming = ([, s, o]: [string, string, Any]) =>
    s === 'SalesInvoice' && Array.isArray(o?.filters?.name);
  /** What the points took off a sale named: one read per sale it names. */
  const value = ([, s, o]: [string, string, Any]) =>
    s === 'SalesInvoice' && o?.fields?.includes('postedLoyaltyValue');
  t.deepEqual(
    [reads.filter(points).length, reads.filter(redeeming).length],
    [1, 1],
    'the customer’s points and which of their sales redeem: read once for the batch, not once a note'
  );
  const named = (o: typeof out) =>
    (o.pointsSpent ?? []).reduce((n, p) => n + p.usedOn.length, 0);
  t.deepEqual(
    [reads.filter(value).length, before.reads.filter(value).length],
    [named(out), named(before.out)],
    'a value read for each sale the warning names, no more'
  );
  /** The rest: each note's own reads. */
  const own = (r: typeof reads) =>
    r.filter((x) => !points(x) && !redeeming(x) && !value(x)).length;
  t.equal(
    own(reads),
    2 * own(before.reads),
    `each note’s own reads, the same for every note: ${own(
      reads
    )} for 300, ${own(before.reads)} for 150`
  );
  // Wall-clock time is not a gate in the shared suite: a clock there fails
  // on load, not on the code. Opt-in, run alone on an idle machine.
  if (process.env.PACIOLI_PERF === '1')
    t.ok(ms < 2000, `well under the 2.5 s it took (${ms} ms)`);
  else t.comment('time budget not checked: PACIOLI_PERF not set');
  // Judged one by one, none said anything; in posting order, together they
  // take back every point, so the 4,000 used are named, once in all.
  t.equal(
    (out.pointsSpent ?? []).reduce(
      (sum, p) => sum + p.usedOn.reduce((n, u) => n + u.points, 0),
      0
    ),
    4000,
    'the 4,000 used, once in all'
  );
  await b.fyo.close();
  t.end();
});

test('the last day, with an expiry and without', async (t) => {
  for (const [days, last] of [
    [30, '2026-03-30'],
    [1, '2026-03-01'],
    [0, null],
  ] as [number, string | null][]) {
    const b = await club('United States', days);
    await b.sell('2026-03-01', 100);
    const at = async (asOf: string) =>
      await b.read('get_customer_loyalty', { party: 'Buyer', asOf });
    const { entries } = await at('2026-03-01');
    t.equal(entries[0].lastDay, last, `${days} days: ${String(last)}`);
    const next = last === '2026-03-01' ? '2026-03-02' : '2026-03-31';
    t.deepEqual(
      [
        (await at(last ?? '2036-01-01')).redeemable,
        (await at(next)).redeemable,
      ],
      [100, last ? 0 : 100],
      `${days} days: usable on it, not after`
    );
  }
});

test('the warning is what the books then lack, at random', async (t) => {
  for (const country of ['United States', 'Vietnam', 'India'] as Country[]) {
    const b = await club(country);
    const r = seeded(197);
    let day = 1;
    const date = () =>
      new Date(Date.UTC(2026, 2, ++day)).toISOString().slice(0, 10);
    const live: Invoice[] = [];
    const wrong: string[] = [];
    let warned = 0;
    for (let i = 0; i < 40; i++) {
      const on = date();
      const what = r.int(1, 10);
      const { redeemable } = await b.read('get_customer_loyalty', {
        party: 'Buyer',
        asOf: on,
      });
      if (what <= 4 || !live.length) {
        live.push(await b.sell(on, r.int(2, 9) * 10 * b.k, 0, r.int(1, 4)));
        continue;
      }
      if (what <= 7) {
        const points = Math.min(redeemable, r.int(5, 80) * b.k);
        // Near the total a sale can be refused though it fits (issue 122).
        if (points > 0)
          await b.sell(on, 100 * b.k, points).catch((err: Error) => {
            if (!/^no need/.test(err.message)) throw err;
          });
        continue;
      }
      const sale = r.of(live);
      const left = (await (await b.again(sale)).getReturnableByLine())[0];
      const before = new Map(await b.short());
      let doc: Invoice;
      if (what === 8 && left === sale.items![0].quantity) {
        doc = await b.again(sale);
        live.splice(live.indexOf(sale), 1);
      } else {
        if (left <= 0) continue;
        doc = await b.note(await b.again(sale), on, r.int(1, left));
      }
      const said = (await b.of(doc))?.usedOn ?? [];
      if (doc.isReturn) await doc.submit();
      else await doc.cancel();
      const found = (await b.short())
        .map(([s, n]) => ({ sale: s, points: n - (before.get(s) ?? 0) }))
        .filter((s) => s.points);
      const after = (await b.of(doc))?.usedOn ?? [];
      if (said.length) warned++;
      const texts = [said, after, found].map((l) => JSON.stringify(l));
      if (texts[0] !== texts[2] || texts[1] !== texts[2])
        wrong.push(`${i} ${doc.name!}: ${texts.join(' | ')}`);
    }
    t.deepEqual(wrong, [], `${country}: before, after and the books agree`);
    t.ok(warned > 1, `${country}: ${warned} warnings`);
    await b.fyo.close();
  }
});
