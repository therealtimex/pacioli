/**
 * Issue 407 (United States): a customer's own mark as exempt from sales tax
 * changes, and a draft sale keeps the copy that it has.
 *
 * - The approval page says what differs, in every case. A credit note has its
 *   invoice's copy, so nothing is said of it.
 * - When tax may be due (the mark is gone, or another certificate than the
 *   sale's) and the change came after the request, a yes is refused, posting
 *   stops, and so does the owner's own Post; in a batch only that sale stops.
 * - Asked for again, it is a new request that a person approves, and it posts;
 *   the older one never posts again, also when the mark comes back.
 * - The mark is noted with the request. Without a note, or with one that can't
 *   be read, the sale's own copy takes its place: never "so it posts".
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import test from 'tape';
import { describeApproval, getApproval, requestApproval } from '../approvals';
import { outOfDateOnly, shownStatusOf } from '../approverHttp';
import {
  decideBatch,
  describeBatch,
  getBatch,
  getBatchItems,
  requestBatchApproval,
} from '../batches';
import { noteExemptions } from '../exemptionMoved';
import { runAsApprover } from '../selfApproval';
import { submitChecked } from '../tools/invoices';
import { knexOf } from './dbFailures';
import { company, refusal, TOKEN } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Mark = { certificate: string | null } | null;
const SI = 'SalesInvoice';
const EX1 = { certificate: 'EX-1' };
const EX2 = { certificate: 'EX-2' };
const BARE = { certificate: null };
const CHANGED = 'CUSTOMER_EXEMPTION_CHANGED';
const AGAIN = 'EXEMPTION_ASKED_AGAIN';

async function us() {
  const c = await company();
  /** By the tool, so that the day of the change is recorded. */
  const mark = async (to: Mark, party = 'Buyer') =>
    c.tool('set_party_sales_tax_exemption', {
      party,
      exempt: !!to,
      ...(to ? { certificate: to.certificate } : {}),
    });
  const sale = async (as: Mark, more: Any = {}) => {
    await mark(as);
    return c.sale(300, more);
  };
  const page = async (id: string) =>
    (await describeApproval(
      c.fyo,
      (await getApproval(c.fyo, id)) as Any
    )) as Any;
  const batchPage = async (id: string, checkCurrent: true | 'quick' = true) =>
    (await describeBatch(c.fyo, (await getBatch(c.fyo, id)) as Any, {
      checkCurrent,
      checkDisabled: true,
      items: true,
      costsNothing: true,
    })) as Any;
  const byDelegate = (id: string) =>
    c.decide(id, 'owner', 'approve', 'delegate');
  const batchByDelegate = (id: string) =>
    decideBatch(
      c.fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'delegate',
        reason: 'checked',
      } as Any,
      TOKEN,
      'owner'
    );
  const take = (name: string) =>
    c.tool('update_draft_invoice', {
      schemaName: SI,
      name,
      takeExemption: true,
    });
  const submitBatch = (batchId: string) => c.tool('submit_batch', { batchId });
  return {
    ...{ ...c, mark, sale, page, batchPage, byDelegate, batchByDelegate },
    ...{ take, submitBatch },
  };
}
const say = (m: Mark) => (m ? m.certificate ?? 'exempt, no paper' : 'none');

/** The sale's copy, the mark now, what the page says, and whether it stops. */
const ROWS: [Mark, Mark, string, boolean][] = [
  [EX1, null, 'removed', true],
  [BARE, null, 'removed', true],
  [EX1, EX2, 'changed', true],
  [EX1, BARE, 'changed', true],
  [BARE, EX1, 'changed', false],
  [null, EX1, 'nowExempt', false],
  [null, BARE, 'nowExempt', false],
];

test('every row: the page, the yes, the posting, and asked again', async (t) => {
  const c = await us();
  for (const [held, now, kind, isStop] of ROWS) {
    const row = `sale ${say(held)}, now ${say(now)}`;
    const name = await c.sale(held);
    const id = await c.ask(name);
    t.equal((await c.page(id)).exemptionMoved, undefined, `${row}: agree`);
    const { openDrafts, note } = await c.mark(now);
    const mine = openDrafts.find((d: Any) => d.name === name);
    t.equal(!!mine.askAgain, isStop, 'the tool that changed it says so');
    t.equal(note.includes("Don't post these on the approval"), isStop, note);
    const seen = await c.page(id);
    const customer = {
      ...{ customer: 'Buyer', before: held, now, sale: held },
    };
    if (!isStop) {
      t.equal(seen.effectiveStatus, 'pending', 'still in order');
      t.equal(seen.exemptionMoved?.kind, kind, 'and the page says it');
      t.notOk(seen.exemptionMoved.needsPerson, 'anybody may approve it');
      // Noted with another mark, it doesn't stand for a new request; a sale
      // that isn't exempt has no note.
      const asked = await c.ask(name);
      t.equal(asked !== id, !!held, 'asked again: a new one, if exempt');
      await c.byDelegate(asked);
      await c.post(name);
      t.ok(await c.posted(name), 'and it posts');
      continue;
    }
    t.deepEqual(
      [seen.effectiveStatus, seen.staleCause, seen.staleCustomer],
      ['stale', CHANGED, customer],
      'the page: out of date, and why'
    );
    t.equal(shownStatusOf(seen), 'out-of-date', 'not "changed"');
    t.ok(outOfDateOnly(seen), 'nobody edited the sale');
    const no = await refusal(() => c.decide(id));
    t.equal(no.code, 'APPROVAL_STALE', 'a yes is refused, also a person’s');
    t.ok(
      /^Nothing was approved\..* after the request /.test(no.message),
      no.message
    );

    // Asked for again: another request, and the first can't be decided.
    const next = await c.ask(name);
    t.notEqual(next, id, 'asked again: a new request');
    t.equal((await getApproval(c.fyo, id))?.status, 'superseded', 'for it');
    const anew = await c.page(next);
    t.equal(anew.effectiveStatus, 'pending', 'which is in order');
    t.deepEqual(
      [anew.exemptionMoved.kind, anew.exemptionMoved.needsPerson],
      [kind, true],
      'its page says what differs'
    );
    const nobody = await refusal(() => c.byDelegate(next));
    t.deepEqual(
      [nobody.code, nobody.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'EXEMPTION_NEEDS_PERSON'],
      'a Delegate can’t approve it'
    );
    await c.decide(next);
    t.notOk('exemptionMoved' in (await c.page(next)), 'nothing left to decide');
    await c.post(name);
    t.ok(await c.posted(name), 'a person can, and it posts');
  }
  await c.fyo.close();
});

test('it changes after the yes: posting stops, also the owner’s own', async (t) => {
  const c = await us();
  for (const [held, now, kind, isStop] of ROWS) {
    const name = await c.sale(held);
    const id = await c.ask(name);
    await c.decide(id);
    await c.mark(now);
    if (!isStop) {
      await c.post(name);
      t.ok(await c.posted(name), `sale ${say(held)}, now ${say(now)}: posts`);
      continue;
    }
    t.equal((await c.page(id)).effectiveStatus, 'stale', `${kind}: the page`);
    const e = await refusal(() => c.post(name));
    t.equal(e.code, 'APPROVAL_STALE', 'it doesn’t post');
    t.deepEqual(
      [e.details?.staleCause, e.details?.approvalId],
      [CHANGED, id],
      'with the cause'
    );
    t.ok(
      /^Nothing was posted\. .* after this sale was approved \(Approval APR-\d+\): from .* to .*\. The sale has .*\. Ask the Human (which certificate held|whether the customer was still exempt) on .*, the day of the sale\./.test(
        e.message
      ),
      e.message
    );
    t.deepEqual(
      [
        e.message.split('ask for approval again (request_approval)').length > 2,
        e.message.includes('takeExemption: true'),
        e.message.includes('which tax the lines need'),
        e.message.includes("it is the customer's of now"),
      ],
      [true, true, true, !!now],
      `each way on, to its end: ${e.message}`
    );
    t.notOk(await c.posted(name), 'nothing in the ledger');
    const next = await c.ask(name);
    t.notEqual(next, id, 'asked again: a new request');

    // The mark comes back: the first must not post beside the second.
    await c.mark(held);
    const old = await c.page(id);
    t.deepEqual(
      [old.effectiveStatus, old.staleCause, old.staleCustomer.newerRequest],
      ['stale', AGAIN, next],
      'the first says that the newer one counts'
    );
    t.equal(shownStatusOf(old), 'asked-again', 'in the list too');
    const still = await refusal(() => c.post(name));
    t.equal(still.code, 'APPROVAL_STALE', 'and it doesn’t post');
    await c.mark(now);
    await c.decide(next);
    await c.post(name);
    t.ok(await c.posted(name), 'the second does, once approved');
  }

  // Asked for twice since: the last one is named.
  const thrice = await c.sale(EX1);
  const oldest = await c.ask(thrice);
  await c.decide(oldest);
  await c.mark(null);
  const second = await c.ask(thrice);
  await c.mark(EX2);
  const third = await c.ask(thrice);
  t.notEqual(third, second, 'another request');
  t.equal((await c.page(oldest)).staleCustomer.newerRequest, third, 'the last');

  // A draft a person made in the UI, posted by its own button.
  const own = await c.sale(EX1);
  const { record } = await requestApproval(c.fyo, {
    ...{ schemaName: SI, name: own, action: 'submit', agentId: 'ui' },
    ...{ reason: 'mine', key: 'ui-1', draftedBy: 'Lan' },
  } as Any);
  await c.decide(record.id);
  await c.mark(null);
  const doc = () => c.fyo.doc.getDoc(SI, own);
  const post = async () =>
    runAsApprover(async () => submitChecked(c.fyo, await doc()));
  const e = await refusal(post);
  t.equal(e.code, 'APPROVAL_STALE', 'the owner’s own Post stops too');
  t.ok(/Look at the customer's certificate/.test(e.message), e.message);
  t.notOk(/update_draft_invoice/.test(e.message), 'no words for an agent');
  await c.mark(EX1);
  await post();
  t.ok(await c.posted(own), 'changed back: it posts');
  await c.fyo.close();
});

test('changed and changed back, once or twice', async (t) => {
  const c = await us();
  const name = await c.sale(EX1);
  const id = await c.ask(name);
  await c.mark(null);
  await c.mark(EX1);
  t.equal((await c.page(id)).effectiveStatus, 'pending', 'back: in order');
  await c.decide(id);
  await c.mark(null);
  t.equal((await c.page(id)).effectiveStatus, 'stale', 'gone again');
  await c.mark(EX1);
  await c.post(name);
  t.ok(await c.posted(name), 'back again: it posts, nothing else to do');

  // Asked for while the mark is gone, and it is back when somebody looks:
  // the page would say nothing, so a yes would be blind to what was noted.
  const other = await c.sale(EX1);
  await c.mark(null);
  const asked = await c.ask(other);
  await c.mark(EX1);
  const seen = await c.page(asked);
  t.deepEqual([seen.staleCause, seen.exemptionMoved], [CHANGED, undefined]);
  t.equal((await refusal(() => c.decide(asked))).code, 'APPROVAL_STALE');
  await c.byDelegate(await c.ask(other));
  await c.post(other);
  t.ok(await c.posted(other), 'asked again: no person needed, and it posts');
  await c.fyo.close();
});

test('no note, or one that can’t be read: never "so it posts"', async (t) => {
  const c = await us();
  let last = '';
  const knex = (await knexOf(c.fyo)) as Any;
  const noteOf = (approval: string) =>
    knex('AgentApprovalEvent').where({ approval, kind: 'customerExemption' });
  const spoil: [string, (id: string) => Promise<unknown>][] = [
    ['none, as before v0.4.73', async (id) => noteOf(id).del()],
    ...['', '{', 'null', '[]', '{"X":1}', '{"NAME":7}', '{"NAME":{}}'].map(
      (message): [string, (id: string) => Promise<unknown>] => [
        `the note is ${message || 'empty'}`,
        async (id) =>
          noteOf(id).update({ message: message.replace('NAME', last) }),
      ]
    ),
  ];
  for (const [what, by] of spoil) {
    const name = await c.sale(EX1);
    last = name;
    const id = await c.ask(name);
    await c.decide(id);
    t.equal(await by(id), 1, what);
    await c.mark(EX2);
    const e = await refusal(() => c.post(name));
    t.equal(e.code, 'APPROVAL_STALE', 'the marks differ: it stops');
    t.ok(/changed after this sale was made/.test(e.message), e.message);
    t.equal(e.details?.staleCustomer.unnoted, true, 'said as it is known');
    await c.mark(EX1);
    await c.post(name);
    t.ok(await c.posted(name), 'they agree: it posts');
  }
  // A mark that means no tax is due doesn't stop one without a note either.
  const more = await c.sale(BARE);
  const id = await c.ask(more);
  await c.decide(id);
  await noteOf(id).del();
  await c.mark(EX1);
  await c.post(more);
  t.ok(await c.posted(more), 'a paper came: posts');
  await c.fyo.close();
});

test('a batch: only that sale stops', async (t) => {
  const c = await us();
  const three = async () => {
    await c.mark(EX1);
    await c.mark(null, 'Other');
    const mine = async () => c.sale(EX1);
    const names = [
      await mine(),
      await c.sale(EX1, { party: 'Other' }),
      await mine(),
    ];
    return { names, id: (await c.askAll(...names)).id as string };
  };
  await c.tool('create_party', { name: 'Other', role: 'Customer' });

  // While it waits.
  const waits = await three();
  t.equal(
    (
      await (
        await knexOf(c.fyo)
      )('AgentApprovalEvent').where({ approval: waits.id })
    ).length,
    1,
    'one note for the batch'
  );
  await c.mark(null);
  for (const how of [true, 'quick'] as const) {
    const seen = await c.batchPage(waits.id, how);
    t.deepEqual(
      seen.staleCauses.map((x: Any) => [x.name, x.cause]),
      [
        [waits.names[0], CHANGED],
        [waits.names[2], CHANGED],
      ],
      `the page names the two (${String(how)})`
    );
    t.equal(seen.effectiveStatus, 'stale');
    t.ok(outOfDateOnly(seen), 'nobody edited them');
  }
  const no = await refusal(() => c.decideAll(waits.id));
  t.equal(no.code, 'APPROVAL_STALE', 'a yes is refused');
  t.ok(
    /2 of 3 documents.*exemption has changed, from/.test(no.message),
    no.message
  );
  const again = (await c.askAll(...waits.names)).id as string;
  t.notEqual(again, waits.id, 'asked again: a new batch');
  t.equal((await getBatch(c.fyo, waits.id))?.supersededBy, again, 'for it');
  const anew = await c.batchPage(again);
  t.deepEqual(
    anew.exemptionsMoved.map((x: Any) => [x.name, x.kind, x.needsPerson]),
    [
      [waits.names[0], 'removed', true],
      [waits.names[2], 'removed', true],
    ],
    'its page says what differs, of the two'
  );
  const nobody = await refusal(() => c.batchByDelegate(again));
  t.deepEqual(nobody.details?.reason, 'EXEMPTION_NEEDS_PERSON', 'no Delegate');
  t.deepEqual(
    nobody.details?.documents.map((d: Any) => d.name),
    [waits.names[0], waits.names[2]],
    'because of these'
  );
  await c.decideAll(again);
  t.notOk(
    'exemptionsMoved' in (await c.batchPage(again)),
    'decided: how to decide isn’t said any more'
  );
  const all = await c.submitBatch(again);
  t.deepEqual(
    [all.posted, all.complete],
    [3, true],
    'a person’s yes: all post'
  );

  // After the yes: the first stops; by itself, and the batch goes on.
  const { names, id } = await three();
  await c.decideAll(id);
  await c.mark(null);
  const since = await c.batchPage(id);
  t.deepEqual(
    [since.staleCauses.map((x: Any) => x.name), since.exemptionsMoved],
    [[names[0], names[2]], undefined],
    'decided: its page still names the change, not how to decide'
  );
  const first = await c.submitBatch(id);
  t.deepEqual([first.posted, first.stoppedAt?.name], [0, names[0]], 'it stops');
  t.deepEqual(
    first.stoppedAt.outdated.map((x: Any) => [x.name, x.staleCause]),
    [
      [names[0], CHANGED],
      [names[2], CHANGED],
    ],
    'and names the two'
  );
  t.ok(
    /^Nothing was posted\..*Approval batch APB/.test(first.stoppedAt.error),
    first.stoppedAt.error
  );
  await c.post(names[1]);
  t.ok(await c.posted(names[1]), 'the other customer’s posts');
  for (const n of [names[0], names[2]]) await c.decide(await c.ask(n));
  const last = await c.submitBatch(id);
  t.deepEqual([last.complete, last.stoppedAt], [true, null], 'then it ends');

  // Approved again as a batch: the older one stays out, mark back or not.
  const b = await three();
  await c.decideAll(b.id);
  await c.mark(null);
  const newer = (await c.askAll(...b.names)).id as string;
  t.notEqual(newer, b.id, 'approved, and asked again: a new batch');
  await c.mark(EX1);
  const old = await c.batchPage(b.id);
  t.deepEqual(
    old.staleCauses.map((x: Any) => [x.cause, x.customer.newerRequest]),
    [
      [AGAIN, newer],
      [AGAIN, newer],
    ],
    'the older one says that the newer counts'
  );
  const stop = await c.submitBatch(b.id);
  t.equal(stop.stoppedAt?.name, b.names[0], 'and doesn’t post them');
  t.ok(
    stop.stoppedAt.error.includes(
      `again once ${newer} is approved (get_batch_approval)`
    ),
    stop.stoppedAt.error
  );
  await c.fyo.close();
});

test('a batch request that broke off: its note is never a later one', async (t) => {
  const c = await us();
  const knex = (await knexOf(c.fyo)) as Any;
  const noteOf = (approval: string) =>
    knex('AgentApprovalEvent').where({ approval, kind: 'customerExemption' });
  let seq = 0;
  const go = (names: string[], more: Any = {}) =>
    requestBatchApproval(c.fyo, {
      documents: names.map((name) => ({ schemaName: SI, name })),
      agentId: 'agent-1',
      reason: 'test',
      key: `broke-off-407-${++seq}`,
      ...more,
    } as Any);

  // All of its documents, but no note: broken off there by a version that
  // wrote the note last, or made by v0.4.72.
  const [name, waiting] = [await c.sale(EX1), await c.sale(EX1)];
  const { id } = (await go([name])).batch;
  t.equal(await noteOf(id).del(), 1, 'it had one');
  await c.decideAll(id);
  await c.mark(null);
  const again = await go([name], { resumeId: id });
  t.equal(again.batch.id, id, 'the call goes on with that batch');
  t.equal((await noteOf(id)).length, 0, 'decided: no note any more');
  t.equal(
    (await c.batchPage(id)).staleCauses?.[0]?.cause,
    CHANGED,
    'its page names the change'
  );
  const { stoppedAt, posted } = await c.submitBatch(id);
  t.deepEqual(
    [posted, stoppedAt?.name, stoppedAt?.outdated[0].staleCustomer.unnoted],
    [0, name, true],
    'it stops, by the sale’s copy'
  );
  await noteExemptions(c.fyo, id, [
    { name, snapshot: (await getBatchItems(c.fyo, id))[0].snapshot as Any },
  ]);
  t.equal((await noteOf(id)).length, 0, 'nor by any other way');

  // One that waits gets it: nobody has decided.
  await c.mark(EX1);
  const open = (await go([waiting])).batch.id;
  await noteOf(open).del();
  await go([waiting], { resumeId: open });
  t.equal((await noteOf(open)).length, 1, 'still waiting: noted');

  // Broken off before its documents: the note is there already, and stays.
  const two = [await c.sale(EX1), await c.sale(EX1)];
  let begun = '';
  await knex.raw(
    "CREATE TRIGGER zz_no_items BEFORE INSERT ON AgentApprovalBatchItem BEGIN SELECT RAISE(ABORT, 'broken off'); END"
  );
  const onCreate = (made: string) => {
    begun = made;
    return Promise.resolve();
  };
  await go(two, { onCreate }).then(
    () => t.fail('it should break off'),
    () => t.pass('it breaks off')
  );
  await knex.raw('DROP TRIGGER zz_no_items');
  t.deepEqual(
    [(await getBatchItems(c.fyo, begun)).length, (await noteOf(begun)).length],
    [0, 1],
    'no document, but the note'
  );
  await c.mark(null);
  const done = await go(two, { resumeId: begun });
  t.deepEqual([done.batch.id, done.items.length], [begun, 2], 'completed');
  const no = await refusal(() => c.decideAll(begun));
  t.equal(no.code, 'APPROVAL_STALE', 'what changed meanwhile is seen');
  await c.fyo.close();
});

test('a batch that a person asked for: the older one doesn’t stay open', async (t) => {
  const c = await us();
  let seq = 0;
  for (const draftedBy of [undefined, 'Lan'])
    for (const [first, then] of [
      [EX1, null],
      [EX1, EX2],
      [null, EX2],
    ] as [Mark, Mark][]) {
      const names = [await c.sale(EX1), await c.sale(EX1)];
      await c.mark(first);
      const go = async () =>
        (
          await requestBatchApproval(c.fyo, {
            documents: names.map((name) => ({ schemaName: SI, name })),
            agentId: draftedBy ? 'ui' : 'agent-1',
            reason: 'test',
            key: `asked-by-a-person-407-${++seq}`,
            draftedBy,
          } as Any)
        ).batch.id;
      const row = `${draftedBy ?? 'agent'}: ${say(first)}, then ${say(then)}`;
      const one = await go();
      t.equal(await go(), one, `${row}: the same, as nothing changed`);
      await c.mark(then);
      t.notEqual(await go(), one, 'then another');
      t.equal((await c.batchPage(one)).effectiveStatus, 'superseded');
      const no = await refusal(() => c.decideAll(one));
      t.equal(no.details?.reason, 'SUPERSEDED', 'a yes is refused');
    }
  await c.fyo.close();
});

test('rejected, then with the customer’s new mark: that has changed', async (t) => {
  const c = await us();
  const name = await c.sale(EX1);
  await c.decide(await c.ask(name), 'owner', 'reject');
  await c.mark(EX2);
  await c.take(name);
  const id = await c.ask(name);
  const no = await refusal(() => c.byDelegate(id));
  t.ok(
    /only the sale's exemption from sales tax has changed since/.test(
      no.message
    ) && !/nothing that Pacioli compares/.test(no.message),
    no.message
  );
  await c.decide(id);
  await c.post(name);
  t.ok(await c.posted(name), 'a person may');
  await c.fyo.close();
});

test('the sale takes the new mark: a Delegate may approve it', async (t) => {
  const c = await us();
  const name = await c.sale(EX1);
  await c.mark(EX2);
  await c.take(name);
  const id = await c.ask(name);
  t.equal((await c.page(id)).exemptionMoved, undefined, 'nothing differs');
  await c.byDelegate(id);
  await c.post(name);
  t.ok(await c.posted(name), 'and it posts');
  await c.fyo.close();
});

test('a credit note, a cancellation, a taxed sale; and the words', async (t) => {
  const c = await us();
  const sold = await c.sale(EX1);
  await c.decide(await c.ask(sold));
  await c.post(sold);
  const { name: credit } = await c.tool('create_draft_credit_note', {
    invoiceType: SI,
    invoice: sold,
    date: '2026-03-09',
    returnReason: 'synthetic',
  });
  const gone = await c.sale(EX1);
  await c.decide(await c.ask(gone));
  await c.post(gone);
  const cancel = await c.ask(gone, SI, { action: 'cancel' });
  await c.decide(cancel);
  const id = await c.ask(credit);
  await c.mark(null);
  t.equal((await c.page(id)).exemptionMoved, undefined, 'a credit note: none');
  await c.byDelegate(id);
  await c.post(credit);
  t.ok(await c.posted(credit), 'and it posts');
  const seen = await c.page(cancel);
  t.deepEqual(
    [seen.staleCause, seen.exemptionMoved],
    [undefined, undefined],
    'nor of an approval to cancel'
  );
  await c.tool('cancel_document', { schemaName: SI, name: gone });
  t.ok((await c.fyo.doc.getDoc(SI, gone)).cancelled, 'which cancels');

  const tax = 'Sales Tax 7';
  await c.tool('create_account', {
    ...{ name: 'Sales Tax Payable', parentAccount: 'Duties and Taxes' },
    isGroup: false,
  });
  await c.tool('create_tax_template', {
    name: tax,
    details: [
      {
        ...{ account: 'Sales Tax Payable', rate: '7' },
        ...{ jurisdiction: 'Florida', jurisdictionType: 'State' },
      },
    ],
  });
  const taxed = () =>
    c.sale(null, {
      items: [{ item: 'Service', quantity: 1, rate: '300.00', tax }],
    });
  const [one, two] = [await taxed(), await taxed()];
  await c.mark(EX1);
  const asked = await c.ask(one);
  const { words, kind, needsPerson } = (await c.page(asked)).exemptionMoved;
  t.deepEqual([kind, needsPerson], ['nowExemptTaxed', undefined]);
  t.ok(
    /^Buyer has been marked as exempt from sales tax since \d+ \w+ \d{4}, and this sale charges Sales Tax 7\./.test(
      words.en
    ),
    words.en
  );
  await c.byDelegate(asked);
  const answer = await c.post(one);
  t.deepEqual(answer.customerExemptNow?.taxes, [tax], 'said once more');
  const { id: batch } = await c.askAll(two);
  await c.decideAll(batch);
  t.deepEqual(
    (await c.submitBatch(batch)).customersExemptNow.map((x: Any) => x.name),
    [two],
    'and by a batch'
  );

  // Changed without the tool: no record of the day, so none is said.
  const plain = await c.sale(EX1);
  const party = await c.fyo.doc.getDoc('Party', 'Buyer');
  await party.setAndSync({ exemptionCertificate: 'EX-9 {now} $& {was}' });
  const said = (await c.page(await c.ask(plain))).exemptionMoved.words;
  t.ok(
    said.en.includes('On the sale: EX-1. Now: EX-9 {now} $& {was}. Which one'),
    said.en
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.notOk(
      /\{(day|date|customer|tax)\}|undefined/.test(said[lang]),
      said[lang]
    );
  await c.fyo.close();
});

test('the notes: only for exempt sales, and in no other place', async (t) => {
  const c = await us();
  const events = async () =>
    (await c.fyo.db.getAllRaw('AgentApprovalEvent', {
      fields: ['approval', 'kind', 'message'],
    })) as Any[];
  await c.ask(await c.sale(null));
  t.deepEqual(await events(), [], 'a sale that isn’t exempt: none');
  const name = await c.sale(EX1);
  const id = await c.ask(name);
  t.deepEqual(
    (await events()).map((e) => [e.approval, e.kind, JSON.parse(e.message)]),
    [[id, 'customerExemption', { [name]: EX1 }]],
    'an exempt one: the mark'
  );
  t.equal(await c.ask(name), id, 'asked again, nothing changed: the same');
  t.equal((await events()).length, 1, 'and no second note');
  const view = await c.page(id);
  t.deepEqual(
    [view.lapsed, view.submitRefusals ?? []],
    [null, []],
    'the page reads no refusal or lapse in it'
  );
  await c.fyo.close();
});
