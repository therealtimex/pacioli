/**
 * Issue 383: the latest decision about a draft counts (lastDecision.ts). A
 * rejection takes back every earlier approval of the same draft, alone or in a
 * batch, whatever its content was then. What was posted stays posted.
 *
 * All names and figures are made up (shared rule 9).
 */
import test, { Test } from 'tape';
import {
  approvalContent,
  approvalForPosted,
  decideApproval,
  getApproval,
  listApprovalRecords,
} from '../approvals';
import {
  batchItemForPosted,
  decideBatch,
  getBatch,
  getBatchItems,
} from '../batches';
import { invokeAgentTool } from '../invoke';
import { overruledBy } from '../lastDecision';
import {
  Company,
  DAY,
  TOKEN,
  company,
  refusal,
  rule,
  withCompany,
} from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN2 = 'test-approver-token-another-key-383-0123456789';
const SALE = 'SalesInvoice';
const PO = 'PurchaseOrder';
const ORDER = { schemaName: PO, action: 'confirm' };
const ASKED_ANEW =
  'The earlier approval was taken back by a later no; this is a new request.';

const line = (rate: number, more: Any = {}) => ({
  date: DAY,
  items: [
    { item: 'Service', quantity: 1, rate: `${rate}.00`, tax: null, ...more },
  ],
});
const steps = (c: Company) => ({
  /** Two decisions are never in the same millisecond. */
  wait: () => new Promise((done) => setTimeout(done, 5)),
  edit: (name: string, rate: number, more: Any = {}) =>
    c.tool('update_draft_invoice', {
      schemaName: SALE,
      name,
      party: 'Buyer',
      ...line(rate),
      ...more,
    }),
  order: async (rate: number) =>
    (
      await c.tool('create_draft_purchase_order', {
        party: 'Seller',
        ...line(rate),
      })
    ).name as string,
  editOrder: (name: string, rate: number) =>
    c.tool('update_draft_order', { name, party: 'Seller', ...line(rate) }),
  batch: async (...documents: [string, string][]) =>
    (
      await c.tool('request_batch_approval', {
        documents: documents.map(([schemaName, name]) => ({
          schemaName,
          name,
        })),
      })
    ).batch.id as string,
  read: async (name: string, id: string, more: Any = {}): Promise<Any> =>
    (await invokeAgentTool(c.fyo, name, { id, ...more })).result,
  submit: (batchId: string) => c.tool('submit_batch', { batchId }),
  discard: (name: string, schemaName = SALE) =>
    c.tool('discard_draft', { schemaName, name }),
  /** Decided by a Delegate, in a batch. */
  byDelegate: (id: string) =>
    decideBatch(
      c.fyo,
      id,
      {
        decision: 'approve',
        approverId: 'delegate-1',
        approverKind: 'delegate',
        reason: 'checked',
      },
      TOKEN
    ),
});
type Steps = ReturnType<typeof steps>;
const on = (
  name: string,
  run: (t: Test, c: Company, x: Steps) => Promise<void>
) => withCompany(`383: ${name}`, (t, c) => run(t, c, steps(c)));

/* ---- every way an older approval could still be used ---- */

interface Way {
  approved: string;
  rejected: string;
  name: string;
  schemaName?: string;
  use: () => Promise<Any>;
}

const WAYS: Record<string, (c: Company, x: Steps) => Promise<Way>> = {
  'a single, the rules changed and put back': async (c, x) => {
    await c.rules(rule(['owner', c.lan], '500'));
    const name = await c.sale(900);
    const approved = await c.ask(name);
    await c.decide(approved);
    await c.rules(rule([c.lan], '500'));
    await x.wait();
    const rejected = await c.ask(name);
    await c.decide(rejected, c.lan, 'reject');
    await c.rules(rule(['owner', c.lan], '500'));
    return { approved, rejected, name, use: () => c.post(name) };
  },
  'a single, the key replaced and put back': async (c, x) => {
    const name = await c.sale(900);
    const approved = await c.ask(name);
    await c.decide(approved);
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN2;
    await x.wait();
    const rejected = await c.ask(name);
    await decideApproval(
      c.fyo,
      rejected,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'no',
      },
      TOKEN2
    );
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    return { approved, rejected, name, use: () => c.post(name) };
  },
  'a single, then a batch': async (c, x) => {
    const name = await c.sale(900);
    const approved = await c.ask(name);
    await c.decide(approved);
    await x.wait();
    const rejected = (await c.askAll(name, await c.sale(800))).id;
    await c.decideAll(rejected, 'owner', 'reject');
    return { approved, rejected, name, use: () => c.post(name) };
  },
  'a batch, then a single': async (c, x) => {
    const names = [await c.sale(900), await c.sale(800)];
    const approved = (await c.askAll(...names)).id;
    await c.decideAll(approved);
    await x.wait();
    const rejected = await c.ask(names[0]);
    await c.decide(rejected, 'owner', 'reject');
    return { approved, rejected, name: names[0], use: () => c.post(names[0]) };
  },
  'a batch, then another batch': async (c, x) => {
    const names = [await c.sale(900), await c.sale(800)];
    const approved = (await c.askAll(...names)).id;
    await c.decideAll(approved);
    await x.wait();
    const rejected = (await c.askAll(names[0], await c.sale(700))).id;
    await c.decideAll(rejected, 'owner', 'reject');
    return { approved, rejected, name: names[0], use: () => c.post(names[0]) };
  },
  'a single, edited, rejected and put back': async (c, x) => {
    const name = await c.sale(900);
    const approved = await c.ask(name);
    await c.decide(approved);
    await x.edit(name, 950);
    await x.wait();
    const rejected = await c.ask(name);
    await c.decide(rejected, 'owner', 'reject');
    await x.edit(name, 900);
    return { approved, rejected, name, use: () => c.post(name) };
  },
  'a sign-off, the rules changed and put back': async (c, x) => {
    await c.rules(rule(['owner', c.lan], '500', ORDER));
    const name = await x.order(900);
    const approved = await c.ask(name, PO, { action: 'confirm' });
    await c.decide(approved);
    await c.rules(rule([c.lan], '500', ORDER));
    await x.wait();
    const rejected = await c.ask(name, PO, { action: 'confirm' });
    await c.decide(rejected, c.lan, 'reject');
    await c.rules(rule(['owner', c.lan], '500', ORDER));
    const use = () => c.tool('confirm_order', { order: name });
    return { approved, rejected, name, schemaName: PO, use };
  },
  'a sign-off, edited, rejected and put back': async (c, x) => {
    await c.rules(rule(['owner'], '500', ORDER));
    const name = await x.order(900);
    const approved = await c.ask(name, PO, { action: 'confirm' });
    await c.decide(approved);
    await x.editOrder(name, 950);
    await x.wait();
    const rejected = await c.ask(name, PO, { action: 'confirm' });
    await c.decide(rejected, 'owner', 'reject');
    await x.editOrder(name, 900);
    const use = () => c.tool('confirm_order', { order: name });
    return { approved, rejected, name, schemaName: PO, use };
  },
};

on('an order says that its approval was taken back', async (t, c, x) => {
  const w = await WAYS['a sign-off, the rules changed and put back'](c, x);
  const { order } = (await invokeAgentTool(c.fyo, 'get_order', { order: w.name }))
    .result as Any;
  const { approval } = order.signOff;
  t.equal(approval.id, w.approved);
  t.equal(approval.overruled?.by, w.rejected, 'by the later rejection');
});

on('a batch: only what was rejected before it was approved', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const early = await c.ask(names[1]);
  await c.decide(early, 'owner', 'reject');
  await x.wait();
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  await c.decide(await c.ask(names[0]), 'owner', 'reject');
  const view = await x.read('get_batch_approval', batch);
  t.equal(view.rejectedBefore?.count, 1, 'the later one is not "before"');
  t.deepEqual(
    view.rejectedBefore?.documents.map((d: Any) => d.name),
    [names[1]]
  );
  t.deepEqual(
    view.overruled?.map((d: Any) => d.name),
    [names[0]],
    'it is what takes the approval back'
  );
});

for (const [what, make] of Object.entries(WAYS))
  test(`383: ${what}: refused, and the draft can go`, async (t) => {
    const c = await company();
    try {
      const x = steps(c);
      const w = await make(c, x);
      const said = await refusal(w.use);
      t.equal(said.code, 'APPROVAL_REJECTED', 'refused');
      t.equal(said.details?.reason, 'REJECTED_LATER', 'its own reason');
      t.equal(said.details?.approved, w.approved, 'names the approval');
      t.equal(said.details?.overruledBy?.by, w.rejected, 'and the rejection');
      t.equal(
        Boolean(said.details?.overruledBy?.batch),
        w.rejected.startsWith('APB'),
        'says whether that was a batch'
      );
      t.match(
        said.message,
        /A later decision said no to this draft .* no longer counts\./,
        'in words'
      );
      t.match(
        said.message,
        /tell the Human why it was rejected/i,
        'and a step'
      );
      t.notOk(await c.posted(w.name, w.schemaName ?? SALE), 'nothing posted');
      const gone = await refusal(() =>
        w.schemaName === PO
          ? c.tool('cancel_order', { order: w.name })
          : x.discard(w.name)
      );
      t.equal(gone.code, 'accepted', 'the draft can be discarded');
    } finally {
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
      await c.fyo.close();
    }
  });

/* ---- the rest of a batch ---- */

on('submit_batch goes past the taken-back draft', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800), await c.sale(700)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  const no = await c.ask(names[1]);
  await c.decide(no, 'owner', 'reject');

  const view = await x.read('get_batch_approval', batch);
  t.equal(view.overruled?.length, 1, 'the agent sees it before it posts');
  t.equal(view.overruled?.[0].name, names[1]);
  t.match(view.overruled?.[0].words, /no longer counts/, 'with the words');
  t.deepEqual(view.leftOut, {
    count: 1,
    documents: [{ schemaName: SALE, name: names[1], why: 'overruled', by: no }],
  });

  const out = await x.submit(batch);
  t.equal(out.stoppedAt, null, 'it does not stop');
  t.deepEqual(
    out.documents.map((d: Any) => d.name),
    [names[0], names[2]],
    'the others post'
  );
  t.deepEqual(
    out.notPosted,
    [{ schemaName: SALE, name: names[1], why: 'overruled', by: no }],
    'and it is named'
  );
  t.equal(out.complete, false);
  t.notOk(await c.posted(names[1]), 'not posted');
});

on('discarding the taken-back draft leaves the others', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  await c.decide(await c.ask(names[0]), 'owner', 'reject');
  const out = await x.discard(names[0]);
  t.deepEqual(out.lapsed, [], 'the batch does not lapse');
  t.equal(
    (await refusal(() => x.discard(names[1]))).details?.draftCode,
    'DRAFT_IN_APPROVAL',
    'one whose approval can still post isn’t discarded by it'
  );
  await c.post(names[1]);
  t.ok(await c.posted(names[1]), 'the other one posts');
});

on(
  'goods left out are named where the batch stops for want of them',
  async (t, c, x) => {
    for (const name of ['Gear', 'Bolt'])
      await c.tool('create_item', {
        name,
        for: 'Both',
        itemType: 'Product',
        incomeAccount: await c.leaf({ rootType: 'Income' }),
        tax: null,
        trackItem: true,
      });
    const goods = async (tool: string, party: string, item: string) =>
      (
        await c.tool(tool, {
          party,
          date: DAY,
          items: [{ item, quantity: 1, location: 'Stores', rate: '10.00' }],
        })
      ).name as string;
    const RECEIPT = 'PurchaseReceipt';
    const receipt = 'create_draft_purchase_receipt';
    // One is in stock, so that both shipments can be drafted.
    const first = await goods(receipt, 'Seller', 'Gear');
    await c.decide(await c.ask(first, RECEIPT));
    await c.post(first, RECEIPT);
    const gear = await goods(receipt, 'Seller', 'Gear');
    const bolt = await goods(receipt, 'Seller', 'Bolt');
    const [has, out] = [
      await goods('create_draft_shipment', 'Buyer', 'Gear'),
      await goods('create_draft_shipment', 'Buyer', 'Gear'),
    ];
    const batch = await x.batch(
      [RECEIPT, gear],
      [RECEIPT, bolt],
      ['Shipment', has],
      ['Shipment', out]
    );
    await c.decideAll(batch);
    await x.wait();
    for (const name of [gear, bolt])
      await c.decide(await c.ask(name, RECEIPT), 'owner', 'reject');
    const did = await x.submit(batch);
    t.equal(did.stoppedAt?.name, out, 'nothing links it, so it stops there');
    t.ok(
      did.stoppedAt.error.endsWith(
        ` ${gear}, with the same goods, was left out, as it was rejected.`
      ),
      `the receipt of the same goods is named, the other one isn't (${did.stoppedAt.error})`
    );
    t.ok(await c.posted(has, 'Shipment'), 'the goods in stock went out');
    t.notOk(await c.posted(out, 'Shipment'));
  }
);

on('with a journal entry taken back nothing posts', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const wages = await c.journal([cost, 900, 0], [cash, 0, 900]);
  const paid = await c.journal([cost, 100, 0], [cash, 0, 100]);
  const sale = await c.sale(800);
  const JE = 'JournalEntry';
  const batch = await x.batch([SALE, sale], [JE, paid], [JE, wages]);
  await c.decideAll(batch);
  await x.wait();
  const no = await c.ask(wages, JE);
  await c.decide(no, 'owner', 'reject');

  const said = await refusal(() => x.submit(batch));
  t.equal(said.code, 'APPROVAL_REJECTED');
  t.equal(said.details?.reason, 'JOURNAL_ENTRY_TAKEN_BACK');
  t.equal(said.details?.overruledBy?.by, no);
  t.match(said.message, /nothing of it posts/);
  t.match(said.message, /in a new batch/, 'says what to do');
  t.notOk(await c.posted(sale), 'looked before the first posting');
  t.notOk(await c.posted(paid, JE));
  const view = await x.read('get_batch_approval', batch, {
    includeItems: true,
  });
  t.equal(view.leftOut?.nothingPosts, true, 'its view says so before');
  t.deepEqual(
    [view.leftOut?.count, view.leftOut?.alsoHeld],
    [1, { entry: wages, count: 2 }],
    'AV: the other two stay out because of the entry'
  );
  t.deepEqual(view.leftOut?.documents, said.details?.notPosted);
  t.ok(
    view.items.every((i: Any) => i.wontPost),
    'every row of it, as nothing posts'
  );
  for (const [of, name] of [
    [JE, paid],
    [SALE, sale],
  ]) {
    const alone = await refusal(() => c.post(name, of));
    t.equal(
      alone.details?.reason,
      'JOURNAL_ENTRY_TAKEN_BACK',
      `${name} by itself doesn't post on this batch either`
    );
    t.notOk(await c.posted(name, of));
  }

  await x.discard(wages, JE);
  const still = await refusal(() => x.submit(batch));
  t.equal(
    still.details?.reason,
    'JOURNAL_ENTRY_TAKEN_BACK',
    'nor once the entry is discarded'
  );
  const next = await x.batch([SALE, sale], [JE, paid]);
  await c.decideAll(next);
  const out = await x.submit(next);
  t.equal(out.complete, true, 'the others post in a new batch');
});

on('the others of a batch that posts nothing can go', async (t, c, x) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const entry = await c.journal([cost, 900, 0], [cash, 0, 900]);
  const sale = await c.sale(800);
  const batch = await x.batch([SALE, sale], ['JournalEntry', entry]);
  await c.decideAll(batch);
  t.equal(
    (await refusal(() => x.discard(sale))).details?.draftCode,
    'DRAFT_IN_APPROVAL',
    'held while the batch would post it'
  );
  await x.wait();
  const no = await c.ask(entry, 'JournalEntry');
  await c.decide(no, 'owner', 'reject');
  t.equal((await refusal(() => x.discard(sale))).code, 'accepted');
});

on('a batch of which all was taken back', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  for (const n of names) await c.decide(await c.ask(n), 'owner', 'reject');
  const view = await x.read('get_batch_approval', batch);
  t.equal(view.leftOut?.count, 2);
  t.equal(view.leftOut?.nothingPosts, true);
  t.equal(view.leftOut?.alsoHeld, undefined, 'no entry holds another');
  const out = await x.submit(batch);
  t.deepEqual([out.posted, out.notPosted.length], [0, 2]);
});

on('the sums of the rules still count it', async (t, c, x) => {
  const pay = {
    ...rule([c.lan], '500', {
      schemaName: 'Payment',
      action: 'submit',
      paymentType: 'pay',
    }),
    together: 7,
  };
  await c.rules(pay);
  const P = 'Payment';
  const first = await c.payment('Pay', 300);
  await c.decide(await c.ask(first, P));
  await x.wait();
  const no = await x.batch([P, first]);
  await c.decideAll(no, 'owner', 'reject');
  const view = await c.view(await c.ask(await c.payment('Pay', 300), P));
  t.equal(view.rulesApply?.[0]?.together?.sum, '600.00');
});

on('what waits for a taken-back invoice is left out', async (t, c, x) => {
  const [sale, other] = [await c.sale(900), await c.sale(800)];
  const pay = await c.payment('Receive', 900, {
    for: [
      {
        referenceType: SALE,
        referenceName: sale,
        amount: c.fyo.pesa(900),
      },
    ],
  });
  const batch = await x.batch([SALE, sale], ['Payment', pay], [SALE, other]);
  await c.decideAll(batch);
  await x.wait();
  await c.decide(await c.ask(sale), 'owner', 'reject');
  const out = await x.submit(batch);
  t.deepEqual(
    out.notPosted.map((n: Any) => [n.name, n.why, n.on]),
    [
      [sale, 'overruled', undefined],
      [pay, 'waitsFor', sale],
    ]
  );
  t.ok(await c.posted(other), 'the one after them posts');
});

on('approved again since: the batch posts it', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  const no = (await c.askAll(names[0], await c.sale(700))).id;
  await c.decideAll(no, 'owner', 'reject');
  await x.wait();
  const again = await c.request(names[0]);
  await c.decide(again.approval.id);
  const out = await x.submit(batch);
  t.equal(out.notPosted, undefined, 'nothing is left out');
  t.ok(await c.posted(names[0]), 'by the later approval');
  t.ok(await c.posted(names[1]));
});

on('approved again since in another batch', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await x.wait();
  await c.decide(await c.ask(names[0]), 'owner', 'reject');
  await x.wait();
  await c.decideAll((await c.askAll(names[0], await c.sale(700))).id);
  const out = await x.submit(batch);
  t.equal(out.notPosted, undefined, 'nothing is left out');
  t.ok(await c.posted(names[0]), 'by the later batch');
});

on('what was made from a taken-back draft waits for it', async (t, c, x) => {
  // The tools make a credit note only from a posted invoice; a file made
  // elsewhere may have one of a draft.
  const names = [await c.sale(900), await c.sale(800), await c.sale(700)];
  const batch = (await c.askAll(...names)).id;
  await c.decideAll(batch);
  await c
    .knex(SALE)
    .where({ name: names[1] })
    .update({ returnAgainst: names[0] });
  await x.wait();
  await c.decide(await c.ask(names[0]), 'owner', 'reject');
  const view = await x.read('get_batch_approval', batch);
  t.deepEqual(
    view.leftOut?.documents.map((d: Any) => [d.name, d.why, d.on]),
    [
      [names[0], 'overruled', undefined],
      [names[1], 'waitsFor', names[0]],
    ]
  );
});

/* ---- asking again ---- */

on('asking again makes a new request that says so', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const first = await c.ask(names[0]);
  await c.decide(first);
  await x.wait();
  const no = (await c.askAll(...names)).id;
  await c.decideAll(no, 'owner', 'reject');

  const view = await x.read('get_approval', first);
  const seen = view.approval ?? view;
  t.equal(seen.overruled?.by, no, 'get_approval names the rejection');
  t.equal(seen.overruled?.batch, true);
  t.match(seen.overruled?.words, /no longer counts/);

  const again = await c.request(names[0]);
  t.equal(again.alreadyRequested, false, 'never "already requested"');
  t.notEqual(again.approval.id, first);
  t.equal(again.overruled?.approval, first);
  t.equal(again.overruled?.words, ASKED_ANEW);
  t.equal(again.approval.rejectedBefore?.count, 1, 'the approver sees the no');
  t.equal(again.approval.rejectedBefore?.last[0].reason, 'checked');
  t.deepEqual(again.approval.rejectedBefore?.last[0].changed, {}, 'unchanged');
  await c.decide(again.approval.id);
  await c.post(names[0]);
  t.ok(await c.posted(names[0]), 'a later yes counts');
});

on('a batch asked for again', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800)];
  const first = (await c.askAll(...names)).id;
  await c.decideAll(first);
  await x.wait();
  await c.decide(await c.ask(names[0]), 'owner', 'reject');
  const again = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: SALE, name })),
  });
  t.equal(again.alreadyRequested, false);
  t.notEqual(again.batch.id, first);
  t.equal(again.overruled?.batch, first);
  t.equal(again.overruled?.words, ASKED_ANEW);
  t.equal(again.batch.rejectedBefore?.count, 1, 'rejected before, as it is');
  t.equal(again.batch.rejectedBefore?.documents[0].name, names[0]);
  t.deepEqual(again.batch.rejectedBefore?.documents[0].changed, {});
  t.equal(again.batch.needsPerson, true, 'so a person decides');
});

/* ---- a Delegate after a person's no ---- */

on('a Delegate and what a person rejected', async (t, c, x) => {
  const name = await c.sale(900);
  await c.decide(await c.ask(name), 'owner', 'reject');
  const other = await c.sale(800);
  const same = (await c.askAll(name, other)).id;
  const inBatch = await refusal(() => x.byDelegate(same));
  t.equal(inBatch.details?.reason, 'DRAFT_NEEDS_PERSON', 'nor in a batch');
  await c.decideAll(same, 'owner', 'reject');

  // Only words changed.
  await x.edit(name, 900, line(900, { description: 'Other words' }));
  const words = await c.request(name);
  t.equal(words.approval.needsPerson, true);
  t.deepEqual(words.approval.rejectedBefore.last[0].changed, {});
  const no = await refusal(() =>
    c.decide(words.approval.id, 'owner', 'approve', 'delegate')
  );
  t.equal(no.details?.reason, 'DRAFT_NEEDS_PERSON', 'words are no correction');

  await x.edit(name, 950);
  const corrected = await c.request(name);
  t.equal(corrected.approval.needsPerson, undefined, 'a real correction');
  const { changed, reason } = corrected.approval.rejectedBefore.last[0];
  t.equal(reason, 'checked', "shows the person's reason");
  t.equal(Number(changed.items.was[0].rate), 900, 'and what changed');
  t.equal(Number(changed.items.now[0].rate), 950);
  t.ok(changed.posting, 'in the posting too');
  await c.decide(corrected.approval.id, 'owner', 'approve', 'delegate');
  await c.post(name);
  t.ok(await c.posted(name), 'a Delegate may approve that');
});

/* ---- discarded and made again, under another name ---- */

const NEEDS = 'DRAFT_NEEDS_PERSON';
/** Rejected by a person, discarded, and the same sale drafted again. */
const madeAgain = async (c: Company, x: Steps, batch = false) => {
  const old = await c.sale(900);
  const no = batch
    ? (await c.askAll(old, await c.sale(1))).id
    : await c.ask(old);
  await (batch ? c.decideAll : c.decide)(no, 'owner', 'reject');
  await x.discard(old);
  return { old, no, name: await c.sale(900) };
};
const delegated = (c: Company, id: string) => () =>
  c.decide(id, 'owner', 'approve', 'delegate');

for (const batch of [false, true])
  on(
    `made again after a no ${batch ? 'in a batch' : 'by itself'}`,
    async (t, c, x) => {
      const { old, no, name } = await madeAgain(c, x, batch);
      t.notEqual(name, old, 'another name');
      const { approval } = await c.request(name);
      t.equal(approval.needsPerson, true, 'a person decides');
      t.equal(approval.rejectedBefore?.count, 1);
      const last = approval.rejectedBefore?.last[0];
      t.deepEqual([last?.id, last?.as], [no, old], 'which one it was');
      t.deepEqual(last?.changed, {}, 'the same');
      const said = await refusal(delegated(c, approval.id));
      t.equal(said.details?.reason, NEEDS, 'a Delegate can’t approve it');
      t.equal(said.details?.documents?.[0].as, old);
      t.ok(
        said.message.includes(
          `${name}: a person rejected ${old} in ${no}, and this draft is of the same type, party and total. Nothing was approved`
        ),
        said.message
      );

      const other = await c.sale(800);
      const all = (await c.askAll(other, name)).id;
      const seen = await x.read('get_batch_approval', all);
      t.equal(seen.needsPerson, true, 'nor in a batch');
      t.equal(seen.rejectedBefore?.documents[0].as, old);
      t.equal((await refusal(() => x.byDelegate(all))).details?.reason, NEEDS);
      await c.decide(approval.id);
      await c.post(name);
      t.ok(await c.posted(name), 'a person can');
    }
  );

on('made again, but not the same', async (t, c, x) => {
  await madeAgain(c, x);
  await c.tool('create_party', { name: 'Another', role: 'Customer' });
  const ways: [string, () => Promise<string>][] = [
    ['another amount', () => c.sale(901)],
    ['another customer', () => c.sale(900, { party: 'Another' })],
  ];
  for (const [what, make] of ways) {
    const { approval } = await c.request(await make());
    t.equal(approval.needsPerson, undefined, what);
    t.equal(approval.rejectedBefore, undefined);
    t.equal((await refusal(delegated(c, approval.id))).code, 'accepted');
  }
  const words = await c.request(
    await c.sale(900, line(900, { description: 'Other words' }))
  );
  t.equal(words.approval.needsPerson, true, 'other words are no correction');
});

/** As if it had been decided so many days ago; not signed any more. */
const daysAgo = async (c: Company, id: string, days: number) => {
  const at = new Date(Date.now() - days * 24 * 3600_000).toISOString();
  await c.knex('AgentApproval').where({ name: id }).update({ decidedAt: at });
  c.fyo.doc.removeFromCache('AgentApproval', id);
};

on('the same party and total for seven days', async (t, c, x) => {
  const old = await c.sale(900);
  const no = await c.ask(old);
  await c.decide(no, 'owner', 'reject');
  const asked = async (more: Any = {}) =>
    (await c.request(await c.sale(900, more))).approval;
  const other = { date: '2026-03-03' };
  const twin = await asked(other);
  t.equal(twin.needsPerson, true, 'the rejected one is still there');
  t.equal(twin.rejectedBefore?.last[0].as, old);
  t.deepEqual(
    twin.rejectedBefore?.last[0].changed,
    { date: { was: DAY, now: other.date } },
    'and what differs'
  );
  t.equal((await refusal(delegated(c, twin.id))).details?.reason, NEEDS);

  await daysAgo(c, no, 6.9);
  t.equal((await asked(other)).needsPerson, true, 'nearly seven days');
  await daysAgo(c, no, 7.1);
  t.equal((await asked(other)).needsPerson, undefined, 'after them');
  t.equal((await asked()).needsPerson, undefined, 'two sales, by themselves');
  await x.discard(old);
  t.equal((await asked(other)).needsPerson, undefined, 'another day');
  t.equal((await asked()).needsPerson, true, 'the same: without a limit');
  await daysAgo(c, no, 60);
  t.equal((await asked()).needsPerson, true, 'also two months later');
});

on('a list reads the rejections of a type once', async (t, c, x) => {
  const old = await c.sale(900);
  await c.decide(await c.ask(old), 'owner', 'reject');
  const names = [await c.sale(900), await c.sale(900), await c.sale(901)];
  for (const n of names) await c.request(n);
  const { db } = c.fyo as Any;
  const all = db.getAllRaw;
  let reads = 0;
  db.getAllRaw = (schemaName: string, options: Any) => {
    if (
      options?.filters?.status === 'rejected' &&
      options.filters.referenceType
    )
      reads++;
    return all.call(db, schemaName, options);
  };
  const out = (
    await invokeAgentTool(c.fyo, 'list_approvals', {
      status: 'pending',
    }).finally(() => delete db.getAllRaw)
  ).result as Any;
  t.deepEqual(
    names.map((n) => out.approvals.find((a: Any) => a.name === n)?.needsPerson),
    [true, true, undefined]
  );
  t.equal(reads, 1, 'once for all of them');

  await c.decide(await c.ask(names[2]), 'owner', 'reject');
  const next = (await c.request(await c.sale(901))).approval;
  t.equal(next.needsPerson, true, 'and again after a write');
});

on('only its date corrected: a person, for seven days', async (t, c, x) => {
  const name = await c.sale(900);
  await c.decide(await c.ask(name), 'owner', 'reject');
  await x.edit(name, 900, { date: '2026-03-03' });
  const { approval } = await c.request(name);
  t.equal(approval.needsPerson, true);
  t.equal(approval.rejectedBefore?.last[0].as, undefined, 'its own');
  const said = await refusal(delegated(c, approval.id));
  t.equal(said.details?.reason, NEEDS);
  t.match(
    said.message,
    /it is still of the same type, party and total, less than 7 days later/
  );
});

on('a payment and a journal entry like a rejected one', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const entry = (of: number) => c.journal([cost, of, 0], [cash, 0, of]);
  const pay = (of: number) => c.payment('Pay', of);
  for (const [type, make] of [
    ['JournalEntry', entry],
    ['Payment', pay],
  ] as const) {
    await c.decide(await c.ask(await make(300), type), 'owner', 'reject');
    const like = (await c.request(await make(300), type)).approval;
    t.equal(like.needsPerson, true, type);
    const { message } = await refusal(delegated(c, like.id));
    t.ok(
      message.includes(
        type === 'Payment'
          ? 'is of the same type, party and total.'
          : 'is of the same type and total.'
      ),
      `an entry has no party: ${message}`
    );
    const other = (await c.request(await make(301), type)).approval;
    t.equal(other.needsPerson, undefined, 'not with another total');
  }
  const sale = (await c.request(await c.sale(300))).approval;
  t.equal(sale.needsPerson, undefined, 'nor of another type');
});

on('made again without a total', async (t, c, x) => {
  const old = await c.sale(0);
  await c.decide(await c.ask(old), 'owner', 'reject');
  const twin = (await c.request(await c.sale(0))).approval;
  t.equal(twin.needsPerson, undefined, 'nothing to go by for seven days');
  await x.discard(old);
  const next = (await c.request(await c.sale(0))).approval;
  t.equal(next.needsPerson, true, 'the same, and the old one is gone');
});

on('made again after a Delegate’s no', async (t, c, x) => {
  const old = await c.sale(900);
  await c.decide(await c.ask(old), 'owner', 'reject', 'delegate');
  await x.discard(old);
  const { approval } = await c.request(await c.sale(900));
  t.equal(approval.needsPerson, undefined);
  t.equal(approval.rejectedBefore, undefined);
  t.equal((await refusal(delegated(c, approval.id))).code, 'accepted');
});

on('made again: a no that isn’t signed counts too', async (t, c, x) => {
  const { no, name } = await madeAgain(c, x);
  await c
    .knex('AgentApproval')
    .where({ name: no })
    .update({ signature: '0'.repeat(64) });
  c.fyo.doc.removeFromCache('AgentApproval', no);
  const { approval } = await c.request(name);
  t.equal(approval.needsPerson, true);
});

on('made again: an order that was cancelled', async (t, c, x) => {
  await c.rules(rule(['owner'], '500', ORDER));
  const old = await x.order(900);
  const ask = async (name: string) =>
    (await c.request(name, PO, { action: 'confirm' })).approval;
  const no = (await ask(old)).id;
  await c.decide(no, 'owner', 'reject');
  const twin = await ask(await x.order(900));
  t.equal(twin.needsPerson, true, 'the same total');
  await daysAgo(c, no, 8);
  const later = await ask(await x.order(900));
  t.equal(later.needsPerson, undefined, 'while it is there: another order');
  await c.tool('cancel_order', { order: old });
  const next = await ask(await x.order(900));
  t.equal(next.needsPerson, true);
  t.equal(next.rejectedBefore?.last[0].as, old);
});

/** A Delegate approved the new draft before a person rejected the old one. */
const letThrough = async (c: Company, x: Steps, batch: boolean, of = 900) => {
  const old = await c.sale(of);
  const no = await c.ask(old);
  const name = await c.sale(of);
  const other = await c.sale(800);
  const yes = batch ? (await c.askAll(name, other)).id : await c.ask(name);
  await (batch ? x.byDelegate(yes) : delegated(c, yes)());
  await x.wait();
  await c.decide(no, 'owner', 'reject');
  await x.discard(old);
  return { old, no, name, other, yes };
};

on('made again: a Delegate’s approval doesn’t post', async (t, c, x) => {
  const { old, no, name, yes } = await letThrough(c, x, false);
  const said = await refusal(() => c.post(name));
  t.equal(said.code, 'APPROVAL_REJECTED');
  t.equal(said.details?.reason, 'NEEDS_PERSON', 'its own reason');
  t.deepEqual(
    [said.details?.overruledBy?.by, said.details?.overruledBy?.as],
    [no, old]
  );
  t.ok(
    said.message.includes(`A person said no to ${old} (`) &&
      said.message.includes('of the same type, party and total'),
    said.message
  );
  t.notOk(await c.posted(name));
  t.equal((await c.view(yes)).overruled?.as, old, 'its page says so');
  const again = await c.request(name);
  t.equal(again.alreadyRequested, false, 'asked for again');
  t.equal(again.overruled?.approval, yes);
  await c.decide(again.approval.id);
  await c.post(name);
  t.ok(await c.posted(name), 'a person approved it');
});

on('made again: it can be discarded', async (t, c, x) => {
  const one = await letThrough(c, x, false);
  t.equal((await refusal(() => x.discard(one.name))).code, 'accepted');
  const two = await letThrough(c, x, true, 700);
  t.equal((await refusal(() => x.discard(two.name))).code, 'accepted');
});

on('made again: a Delegate’s batch leaves it out', async (t, c, x) => {
  const { old, no, name, other, yes } = await letThrough(c, x, true);
  const alone = await refusal(() => c.post(name));
  t.equal(alone.details?.reason, 'NEEDS_PERSON', 'nor by itself');
  const view = await x.read('get_batch_approval', yes, {
    includeItems: true,
  });
  const left = [{ schemaName: SALE, name, why: 'overruled', by: no, as: old }];
  t.deepEqual(view.leftOut?.documents, left, 'its view says so');
  t.deepEqual(
    view.items.map((i: Any) => [i.name, i.wontPost]),
    [
      [name, true],
      [other, undefined],
    ],
    'and which row it is'
  );
  const out = await x.submit(yes);
  t.deepEqual(out.notPosted, left);
  t.ok(
    out.notPostedWords.includes(
      `${name} has the same type, party and total as ${old}, which a person rejected in ${no}`
    ),
    out.notPostedWords
  );
  t.notOk(await c.posted(name));
  t.ok(await c.posted(other), 'the other one posts');
});

on('made again: a person’s approval stands', async (t, c, x) => {
  const old = await c.sale(900);
  const no = await c.ask(old);
  const name = await c.sale(900);
  const [one, two] = [name, await c.sale(900)];
  await c.decide(await c.ask(one));
  const batch = (await c.askAll(two, await c.sale(800))).id;
  await c.decideAll(batch);
  await x.wait();
  await c.decide(no, 'owner', 'reject');
  await x.discard(old);
  await c.post(one);
  t.ok(await c.posted(one), 'though the no came later');
  const out = await x.submit(batch);
  t.equal(out.notPosted, undefined, 'in a batch too');
  t.equal(out.complete, true);
});

on('made again: both in one rejected batch', async (t, c, x) => {
  const [old, name] = [await c.sale(900), await c.sale(900)];
  const no = (await c.askAll(old, name)).id;
  await c.decideAll(no, 'owner', 'reject');
  await x.discard(old);
  const { approval } = await c.request(name);
  t.equal(approval.rejectedBefore?.count, 1, 'said once');
  t.equal(approval.rejectedBefore?.last[0].as, undefined, 'as its own');
});

on('a rejection that cannot be compared', async (t, c, x) => {
  const name = await c.sale(900);
  const no = await c.ask(name);
  await c.decide(no, 'owner', 'reject');
  await c
    .knex('AgentApproval')
    .where({ name: no })
    .update({ signature: '0'.repeat(64) });
  c.fyo.doc.removeFromCache('AgentApproval', no);
  await x.edit(name, 950);
  const again = await c.request(name);
  t.equal(again.approval.rejectedBefore.last[0].changed, null, 'not told');
  t.equal(again.approval.needsPerson, true, 'a person decides');
  const said = await refusal(() =>
    c.decide(again.approval.id, 'owner', 'approve', 'delegate')
  );
  t.equal(said.details?.reason, 'DRAFT_NEEDS_PERSON');
  await c.decide(again.approval.id);
  await c.post(name);
  t.ok(await c.posted(name), 'and can');
});

on('a Delegate: content of no known kind, and any cancel', async (t, c) => {
  const name = await c.sale(900);
  const later = new Date(Date.now() + 60_000).toISOString();
  /** A Delegate's later approval of `id`'s request, with other content. */
  const approvedAs = async (id: string, change: (content: Any) => Any) => {
    const rejected = (await getApproval(c.fyo, id))!;
    const snapshot = change(rejected.snapshot);
    const now = {
      ...rejected,
      id: 'APR-9005',
      status: 'approved' as const,
      approverKind: 'delegate' as const,
      decidedAt: later,
      snapshot,
    };
    return overruledBy(now, [rejected])?.why;
  };
  const no = await c.ask(name);
  await c.decide(no, 'owner', 'reject');
  const other = (content: Any) => ({ ...content, date: '2026-03-09' });
  const both = (content: Any) => ({ ...other(content), grandTotal: '901' });
  t.equal(
    await approvedAs(no, both),
    undefined,
    'another date and total: corrected'
  );
  t.equal(await approvedAs(no, other), 'NEEDS_PERSON', 'the same total');
  t.equal(
    await approvedAs(no, (s) => ({ ...both(s), date: undefined })),
    'NEEDS_PERSON',
    'without a date it can’t be compared'
  );
  const posted = await c.sale(800);
  await c.decide(await c.ask(posted));
  await c.post(posted);
  const keep = await c.ask(posted, SALE, { action: 'cancel' });
  await c.decide(keep, 'owner', 'reject');
  t.equal(
    await approvedAs(keep, (s) => ({ ...s, document: both(s.document) })),
    'NEEDS_PERSON',
    'a cancel can’t be corrected'
  );
});

/* ---- what stays as it was ---- */

on('what is posted stays posted and bound', async (t, c, x) => {
  const names = [await c.sale(900), await c.sale(800), await c.sale(700)];
  const single = await c.ask(names[0]);
  await c.decide(single);
  await c.post(names[0]);
  const batch = (await c.askAll(names[1], names[2])).id;
  await c.decideAll(batch);
  await c.post(names[1]);
  await x.wait();
  // As an older Pacioli left them: rejected later, and posted all the same.
  for (const [id, name] of [
    ['APR-9001', names[0]],
    ['APR-9002', names[1]],
  ]) {
    const [row] = await c.knex('AgentApproval').where({ name: single });
    await c.knex('AgentApproval').insert({
      ...row,
      name: id,
      referenceName: name,
      status: 'rejected',
      decidedAt: new Date().toISOString(),
      consumedAt: null,
      consumedBy: null,
      consumedByKey: null,
    });
  }
  const content = async (name: string) => {
    const doc = await c.fyo.doc.getDoc(SALE, name);
    return { doc, content: approvalContent(doc, 'submit') };
  };
  const { doc } = await content(names[0]);
  const key = (await getApproval(c.fyo, single))!.consumedByKey!;
  t.equal(
    (await approvalForPosted(c.fyo, doc, 'submit', key))?.id,
    single,
    'still bound'
  );
  const item = (await getBatchItems(c.fyo, batch))[0];
  const second = await content(names[1]);
  t.equal(
    (
      await batchItemForPosted(c.fyo, {
        schemaName: SALE,
        name: names[1],
        content: second.content,
        key: item.consumedByKey!,
      })
    )?.id,
    item.id,
    'in a batch too'
  );
  t.notOk((await c.view(single)).overruled, 'nothing to say of a posted one');
});

on('a rejected cancel takes back no posting', async (t, c) => {
  const name = await c.sale(900);
  const yes = await c.ask(name);
  await c.decide(yes);
  const all = await listApprovalRecords(c.fyo, { schemaName: SALE, name });
  const cancel = {
    ...all[0],
    id: 'APR-9003',
    action: 'cancel' as const,
    status: 'rejected' as const,
    decidedAt: new Date(Date.now() + 1000).toISOString(),
  };
  t.equal(overruledBy(all[0], [cancel]), null, 'each action by itself');
  await c.post(name);
  t.ok(await c.posted(name));
});

on('a replaced request is no rejection', async (t, c, x) => {
  const name = await c.sale(900);
  const yes = await c.ask(name);
  await c.decide(yes);
  await x.wait();
  await x.edit(name, 950);
  await c.ask(name);
  await x.edit(name, 960);
  await c.ask(name);
  await x.edit(name, 900);
  await c.post(name);
  t.ok(await c.posted(name), 'the approval still counts');
});

on('the times: equal, missing, and a clock that was early', async (t, c, x) => {
  const name = await c.sale(900);
  const yes = await c.ask(name);
  await c.decide(yes);
  const approved = (await getApproval(c.fyo, yes))!;
  const at = (decidedAt: string | null) => [
    { ...approved, id: 'APR-9004', status: 'rejected' as const, decidedAt },
  ];
  const time = Date.parse(approved.decidedAt!);
  const by = { by: 'APR-9004', why: 'REJECTED_LATER' };
  t.deepEqual(overruledBy(approved, at(approved.decidedAt)), by, 'equal');
  t.deepEqual(overruledBy(approved, at(null)), by, 'missing');
  t.deepEqual(
    overruledBy(approved, at(new Date(time + 1).toISOString())),
    by,
    'later'
  );
  // The limit that APPROVALS.md names.
  t.equal(
    overruledBy(approved, at(new Date(time - 1).toISOString())),
    null,
    'written while the clock stood earlier: it does not take it back'
  );
  await x.wait();
});

/* ---- many decisions, against the rule said in one line ---- */

on('random histories', async (t, c, x) => {
  let seed = 383;
  const next = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const wrong: string[] = [];
  let refused = 0;
  let posted = 0;
  for (let round = 0; round < 40; round++) {
    const name = await c.sale(1000 + round);
    const filler = await c.sale(1);
    const history: string[] = [];
    let last: boolean | null = null;
    for (let step = 0; step < 2 + next(4); step++) {
      const batch = next(2) === 0;
      const yes = next(3) > 0;
      await x.wait();
      const id = await (batch
        ? c.askAll(name, await c.sale(2)).then((b) => b.id as string)
        : c.request(name).then(
            (r) => r.approval.id as string,
            () => null
          ));
      if (!id) continue;
      const status = batch
        ? (await getBatch(c.fyo, id))!.status
        : (await getApproval(c.fyo, id))!.status;
      if (status !== 'pending') continue;
      await (batch ? c.decideAll : c.decide)(
        id,
        'owner',
        yes ? 'approve' : 'reject'
      );
      history.push(`${batch ? 'batch' : 'single'} ${yes ? 'yes' : 'no'}`);
      last = yes;
    }
    await c.ask(filler);
    const said = await refusal(() => c.post(name));
    const went = said.code === 'accepted';
    if (went) posted++;
    else refused++;
    if (went !== (last === true))
      wrong.push(`${history.join(', ')}: ${String(said.code)}`);
  }
  t.deepEqual(wrong, [], 'it posts only when the last decision was a yes');
  t.ok(posted > 5 && refused > 5, `both happen (${posted}, ${refused})`);
});
