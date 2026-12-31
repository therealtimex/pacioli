/**
 * Issue 328: a rejected cancel may be asked for again (rejectedCancels.ts).
 * The agent names the newest rejection and says what is different; after the
 * second one it waits. The last decision counts, and a Delegate can't
 * overturn a person: at deciding and at the posting gate. Rejected drafts,
 * batches and budgets are refused as before.
 *
 * All names and figures are made up (shared rule 9).
 */
import test, { Test } from 'tape';
import { companyTimeZone, wallClockIn } from 'models/companyTimeZone';
import { decideApproval, getApproval, listApprovalRecords } from '../approvals';
import { correctionOf } from '../householdOwnerAnswers';
import { overruledBy } from '../lastDecision';
import { Company, TOKEN, refusal, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const CANCEL = 'cancel_document';
const SALE = 'SalesInvoice';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { shiftedDate } = require('tests/clock.cjs') as {
  shiftedDate: (real: DateConstructor, now: () => number) => DateConstructor;
};

/** `at(ms)` moves the clock to that time; it goes on from there. */
async function onClock(run: (at: (ms: number) => void) => Promise<void>) {
  const real = globalThis.Date;
  let ahead = 0;
  globalThis.Date = shiftedDate(real, () => real.now() + ahead);
  try {
    await run((ms) => {
      ahead = ms - real.now();
    });
  } finally {
    globalThis.Date = real;
  }
}

const KINDS = {
  human: { approverId: 'Mai', approverKind: 'human' as const },
  delegate: { approverId: 'DLG-1', approverKind: 'delegate' as const },
};

/** One posted sale at a time, and its cancel. */
function cancels(c: Company) {
  const ask = (name: string, more: Any = {}) =>
    c.tool('request_approval', {
      schemaName: SALE,
      name,
      action: 'cancel',
      ...more,
    });
  let n = 0;
  return {
    posted: async (total = 100) => {
      const name = await c.sale(total);
      await c.decide(await c.ask(name));
      await c.post(name);
      return name;
    },
    ask,
    /** With a reason of its own, unless `more` has one. */
    again: (name: string, rejected: string, more: Any = {}) =>
      ask(name, { rejected, reason: `different now ${++n}`, ...more }),
    decide: (
      id: string,
      decision: 'approve' | 'reject',
      kind: keyof typeof KINDS = 'human',
      reason = 'wait for the customer'
    ) => decideApproval(c.fyo, id, { decision, ...KINDS[kind], reason }, TOKEN),
    undo: (name: string) => c.tool(CANCEL, { schemaName: SALE, name }),
    requests: async (name: string) =>
      (
        await c.fyo.db.getAllRaw('AgentApproval', {
          fields: ['name'],
          filters: { referenceName: name, action: 'cancel' } as Any,
        })
      ).length,
    isCancelled: async (name: string) =>
      Boolean((await c.fyo.doc.getDoc(SALE, name)).cancelled),
    decidedAt: async (id: string) =>
      Date.parse((await getApproval(c.fyo, id))!.decidedAt!),
  };
}
type Cancels = ReturnType<typeof cancels>;
const spec = (
  name: string,
  run: (t: Test, x: Cancels, c: Company) => Promise<void>
) => withCompany(`328: ${name}`, (t, c) => run(t, cancels(c), c));

/** Asked `count` times and rejected each time; the ids, the last one last. */
async function rejectedTimes(
  x: Cancels,
  name: string,
  count: number,
  at: (ms: number) => void,
  kind: keyof typeof KINDS = 'human'
) {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const last = ids[ids.length - 1];
    if (last) at((await x.decidedAt(last)) + 10 * DAY);
    const out = last ? await x.again(name, last) : await x.ask(name);
    ids.push(out.approval.id);
    await x.decide(out.approval.id, 'reject', kind);
  }
  return ids;
}

spec(
  'asking again names the rejection and says what is different',
  async (t, x, c) => {
    const name = await x.posted();
    const first = (await x.ask(name, { reason: 'The customer  sent it BACK' }))
      .approval.id as string;
    await x.decide(first, 'reject');
    const other = await x.posted();
    const others = (await x.ask(other)).approval.id as string;
    await x.decide(others, 'reject');

    for (const [rejected, what] of [
      [undefined, 'without it'],
      ['APR-9999', 'one that there isn’t'],
      [others, 'another document’s'],
    ]) {
      const e = await refusal(() =>
        x.ask(name, { ...(rejected ? { rejected } : {}), reason: 'new' })
      );
      t.equal(e.code, 'APPROVAL_REJECTED', what!);
      t.deepEqual(
        [
          e.details.rejected,
          e.details.approvalId,
          e.details.count,
          e.details.askAgainFrom,
          e.details.next,
        ],
        [first, first, 1, null, 'name_rejection'],
        `${what!}: the details`
      );
      t.ok(
        e.message.startsWith(
          `name: the cancel of SalesInvoice ${name} was rejected in ${first} by Mai on `
        ) &&
          e.message.endsWith(
            `: “wait for the customer”. Rejected 1 time. Ask again only if the reason for the rejection is gone: tell the owner first, then request_approval with rejected: "${first}" and a reason that says what is different now. Don't undo it another way: no credit note, return or entry in its place. Nothing was requested.`
          ),
        e.message
      );
    }
    const same = await refusal(() =>
      x.ask(name, { rejected: first, reason: ' the customer sent it back ' })
    );
    t.deepEqual(
      [same.code, same.details.field, same.message],
      [
        'VALIDATION_ERROR',
        'reason',
        `reason: the same as in ${first}, which was rejected. Say what is different now. Nothing was requested.`,
      ]
    );
    t.equal(await x.requests(name), 1, 'nothing was made');
    // Finding AP (v0.4.59): with a full stop, and the rejection's own words.
    const stop = await refusal(() =>
      x.ask(name, { rejected: first, reason: 'The customer sent it back.' })
    );
    t.equal(stop.details?.approvalId, first, 'a full stop added: the same');
    const theirs = await refusal(() =>
      x.ask(name, { rejected: first, reason: 'Wait for the customer!' })
    );
    t.deepEqual(
      [theirs.code, theirs.details.field, theirs.message],
      [
        'VALIDATION_ERROR',
        'reason',
        `reason: the words of the rejection of ${first}. Say what is different now, in your own words: Pacioli doesn't judge the reason, the owner reads it. Nothing was requested.`,
      ],
      'the rejection’s own words given back: refused'
    );
    t.equal(await x.requests(name), 1, 'nothing was made');

    const out = await x.again(name, first);
    t.equal(out.alreadyRequested, false);
    const { approval } = out;
    t.notEqual(approval.id, first, 'a request of its own');
    t.deepEqual(
      [
        approval.needsPerson,
        approval.rejectedBefore.count,
        approval.rejectedBefore.askAgainFrom,
        approval.rejectedBefore.last.map((r: Any) => [
          r.id,
          r.by,
          r.byKind,
          r.reason,
          r.asked,
        ]),
      ],
      [
        true,
        1,
        null,
        [
          [
            first,
            'Mai',
            'human',
            'wait for the customer',
            'The customer  sent it BACK',
          ],
        ],
      ],
      'what the agent and the approver see'
    );
    const twice = await x.ask(name, { rejected: 'APR-9999', reason: 'x' });
    t.deepEqual(
      [twice.alreadyRequested, twice.approval.id],
      [true, approval.id],
      'the open one is returned, whatever `rejected` says'
    );
    const flip = await refusal(() => x.decide(first, 'approve'));
    t.equal(
      flip.details.reason,
      'ALREADY_DECIDED',
      'the old one stays rejected'
    );
    await x.decide(approval.id, 'approve');
    await x.undo(name);
    t.ok(await x.isCancelled(name), 'and the new one cancels it');
    t.notOk(
      (await c.view(first)).rejectedBefore,
      'the first request says nothing of an earlier one'
    );
    t.ok(await c.posted(other), 'the other document is as it was');
  }
);

spec('where `rejected` doesn’t belong', async (t, x, c) => {
  const name = await x.posted();
  const none = await refusal(() => x.ask(name, { rejected: 'APR-0001' }));
  t.deepEqual(
    [none.code, none.details.field, none.message],
    [
      'VALIDATION_ERROR',
      'rejected',
      `rejected: no cancel of SalesInvoice ${name} was rejected. Leave it out. Nothing was requested.`,
    ]
  );
  t.equal(await x.requests(name), 0);
  const draft = await c.sale(50);
  const id = await c.ask(draft);
  await c.decide(id, 'owner', 'reject');
  const words = `name: SalesInvoice ${draft} with this exact content was rejected in ${id} by human-1 (checked). Tell the Human why it was rejected. Change the draft before asking again; only if the Human says nothing in it is wrong, discard it and make it again.`;
  const e = await refusal(() => c.ask(draft));
  t.deepEqual(
    [e.code, e.message, Object.keys(e.details)],
    ['APPROVAL_REJECTED', words, ['field', 'approvalId', 'contentHash']],
    'a rejected draft: word for word as before'
  );
  const named = await refusal(() => c.ask(draft, SALE, { rejected: id }));
  t.deepEqual(
    [named.code, named.details.field],
    ['VALIDATION_ERROR', 'rejected'],
    named.message
  );
  const posting = await refusal(() => c.post(draft));
  t.equal(
    posting.message,
    `Approval ${id} for SalesInvoice ${draft} was rejected by human-1: checked. Nothing was posted.`,
    'and at the gate'
  );
});

spec('it waits after the second and the third rejection', async (t, x, c) => {
  await onClock(async (at) => {
    for (const [count, wait] of [
      [2, DAY],
      [3, 3 * DAY],
      [4, 3 * DAY],
    ]) {
      const doc = await x.posted();
      const ids = await rejectedTimes(x, doc, count, at);
      const last = ids[ids.length - 1];
      const from = (await x.decidedAt(last)) + wait;
      at(from - 2000);
      const unnamed = await refusal(() => x.ask(doc));
      t.deepEqual(
        [unnamed.details.next, unnamed.details.askAgainFrom],
        ['name_rejection', new Date(from).toISOString()],
        `${count}: naming it comes first, and the time is said already`
      );
      const e = await refusal(() => x.again(doc, last));
      t.deepEqual(
        [e.code, e.details.next, e.details.count, e.details.askAgainFrom],
        ['APPROVAL_REJECTED', 'wait', count, new Date(from).toISOString()],
        `${count}: not yet`
      );
      t.ok(
        /Rejected \d times\. It can't be asked for again before \d+ \w+ \d{4}, \d\d:\d\d \(.+\)\. Tell the owner now\. After that, ask again only if the reason for the rejection is gone: /.test(
          e.message
        ),
        e.message
      );
      // Told to the minute, and never a minute that is still too early.
      const { timeZone } = await companyTimeZone(c.fyo);
      const minute = Math.ceil(from / 60000) * 60000;
      t.ok(
        e.message.includes(
          `, ${wallClockIn(new Date(minute), timeZone).slice(
            11,
            16
          )} (${timeZone})`
        ),
        e.message
      );
      const gate = await refusal(() => x.undo(doc));
      t.deepEqual(
        [gate.code, gate.details.next, gate.details.askAgainFrom],
        ['APPROVAL_REJECTED', 'wait', new Date(from).toISOString()],
        `${count}: cancel_document says the same`
      );
      t.equal(await x.requests(doc), count, 'nothing was made');
      at(from + 1000);
      t.equal(
        (await x.again(doc, last)).alreadyRequested,
        false,
        `${count}: a second after`
      );
    }
  });
});

spec(
  'counted over all agents and whatever the content was',
  async (t, x, c) => {
    await onClock(async (at) => {
      const name = await x.posted();
      const [first, second] = await rejectedTimes(x, name, 2, at);
      // The content of the first one isn't today's any more.
      await c
        .knex('AgentApproval')
        .where({ name: first })
        .update({ contentHash: 'f'.repeat(64) });
      const e = await refusal(() =>
        x.again(name, second, { agentId: 'agent-2' })
      );
      t.deepEqual([e.details.next, e.details.count], ['wait', 2]);
      await c
        .knex('AgentApproval')
        .where({ name: second })
        .update({ contentHash: 'e'.repeat(64) });
      t.equal(
        (await refusal(() => x.ask(name))).details.rejected,
        second,
        'with other content it is no free way either'
      );
    });
  }
);

spec(
  'what can’t be cancelled any more says that, not a time',
  async (t, x, c) => {
    await onClock(async (at) => {
      const name = await x.posted();
      const [, last] = await rejectedTimes(x, name, 2, at);
      const cash = await c.leaf({ accountType: 'Cash' });
      const pay = await c.payment('Receive', 100, {
        for: [
          {
            referenceType: SALE,
            referenceName: name,
            amount: c.fyo.pesa(100),
          },
        ],
        paymentAccount: cash,
      });
      await c.decide(await c.ask(pay, 'Payment'));
      await c.post(pay, 'Payment');
      const e = await refusal(() => x.again(name, last));
      t.equal(e.code, 'CONFLICT', e.message);
      t.ok(e.message.includes(pay), 'the payment is named');
    });
  }
);

spec('the last decision counts, at the gate too', async (t, x, c) => {
  const name = await x.posted();
  const a = (await x.ask(name)).approval.id as string;
  await x.decide(a, 'approve');
  // A second request beside it, as from the other way of asking.
  const [row] = await c.knex('AgentApproval').where({ name: a });
  const beside = async (id: string, more: Any = {}) => {
    await c.knex('AgentApproval').insert({
      ...row,
      name: id,
      status: 'pending',
      decidedAt: null,
      signature: null,
      approverId: null,
      approverKind: null,
      decisionReason: null,
      requestReason: `beside ${id}`,
      contentHash: row.contentHash,
      ...more,
    });
  };
  t.deepEqual(
    await correctionOf(c.fyo, SALE, name),
    { approval: a, status: 'approved' },
    'the household page: it is being corrected'
  );
  await beside('APR-8001');
  await x.decide('APR-8001', 'reject');
  const view = await c.view(a);
  t.deepEqual(
    [view.overruled, view.rejectedBefore],
    [{ by: 'APR-8001', why: 'REJECTED_LATER' }, undefined],
    'its page says so'
  );
  t.equal(
    await correctionOf(c.fyo, SALE, name),
    null,
    'and the household page doesn’t say that it is being corrected'
  );
  const e = await refusal(() => x.undo(name));
  t.deepEqual(
    [
      e.code,
      e.details.rejected,
      e.details.approved,
      e.details.next,
      e.details.schemaName,
    ],
    ['APPROVAL_REJECTED', 'APR-8001', a, 'name_rejection', SALE]
  );
  t.ok(
    e.message.includes(
      `It was approved in ${a}, but the rejection in APR-8001 counts. Ask again only if`
    ) && e.message.endsWith('Nothing was posted.'),
    e.message
  );
  t.notOk(await x.isCancelled(name));

  // At the same time, or without one: it isn't known to be the last word.
  const at = (await c.knex('AgentApproval').where({ name: a }))[0].decidedAt;
  for (const decidedAt of [at, null]) {
    await c
      .knex('AgentApproval')
      .where({ name: 'APR-8001' })
      .update({ decidedAt });
    t.equal(
      (await refusal(() => x.undo(name))).code,
      'APPROVAL_REJECTED',
      `rejected ${decidedAt ? 'at the same time' : 'at no known time'}`
    );
  }
  t.equal(
    (await refusal(() => x.ask(name))).code,
    'APPROVAL_REJECTED',
    'the overruled one doesn’t stand for a new request'
  );
  const pay = await c.payment('Receive', 100, {
    for: [
      { referenceType: SALE, referenceName: name, amount: c.fyo.pesa(100) },
    ],
    paymentAccount: await c.leaf({ accountType: 'Cash' }),
  });
  await c.decide(await c.ask(pay, 'Payment'));
  await c.post(pay, 'Payment');
  t.equal(
    (await refusal(() => x.ask(name))).details.next,
    'name_rejection',
    'and what was rejected is said before what stands in the way'
  );

  // Asked for earlier, approved after the rejection: that is the last word.
  const other = await x.posted();
  const early = (await x.ask(other)).approval.id as string;
  // By a person on the page: an agent's own would have replaced the first.
  await beside('APR-9500', { referenceName: other, draftedBy: 'Hoa' });
  await c
    .knex('AgentApproval')
    .where({ name: 'APR-9500' })
    .update({
      contentHash: (
        await c.knex('AgentApproval').where({ name: early })
      )[0].contentHash,
      snapshot: (
        await c.knex('AgentApproval').where({ name: early })
      )[0].snapshot,
    });
  await x.decide('APR-9500', 'reject');
  await x.decide(early, 'approve');
  await x.undo(other);
  t.ok(await x.isCancelled(other), 'asked for earlier, approved later');
});

spec('a Delegate can’t overturn a person', async (t, x, c) => {
  const name = await x.posted();
  const first = (await x.ask(name)).approval.id as string;
  await x.decide(first, 'reject');
  const second = (await x.again(name, first)).approval.id as string;
  const e = await refusal(() => x.decide(second, 'approve', 'delegate'));
  t.deepEqual(
    [e.code, e.details.reason, e.message],
    [
      'BUSINESS_RULE_VIOLATION',
      'CANCEL_NEEDS_PERSON',
      `Approval ${second}: a person rejected the cancel of SalesInvoice ${name} before (${first}), so only a person can approve it now. Nothing was approved; a Delegate may reject it.`,
    ]
  );
  t.equal((await getApproval(c.fyo, second))!.status, 'pending');
  await x.decide(second, 'reject', 'delegate');
  t.equal((await getApproval(c.fyo, second))!.status, 'rejected', 'rejecting');

  // Rejected by a Delegate only: a Delegate may approve the next one.
  const other = await x.posted();
  const one = (await x.ask(other)).approval.id as string;
  await x.decide(one, 'reject', 'delegate');
  const out = await x.again(other, one);
  t.notOk(out.approval.needsPerson, 'no person rejected it');
  const two = out.approval.id as string;
  // A record that can't say who rejected it counts as a person's.
  const kinds = c.knex('AgentApproval').where({ name: one });
  for (const [change, back] of [
    [{ approverKind: null }, { approverKind: 'delegate' }],
    [{ approverId: 'DLG-2' }, { approverId: 'DLG-1' }],
  ]) {
    await kinds.clone().update(change);
    t.equal((await c.view(two)).needsPerson, true, JSON.stringify(change));
    t.equal(
      (await refusal(() => x.decide(two, 'approve', 'delegate'))).details
        .reason,
      'CANCEL_NEEDS_PERSON'
    );
    await kinds.clone().update(back);
  }
  await x.decide(two, 'approve', 'delegate');
  // At the gate, by what is signed: a person's rejection from before.
  await kinds.clone().update({ approverKind: 'human' });
  const gate = await refusal(() => x.undo(other));
  t.deepEqual(
    [gate.code, gate.details.needsPerson, gate.details.approved],
    ['APPROVAL_REJECTED', true, two]
  );
  t.ok(
    gate.message.includes(
      `It was approved in ${two} by a Delegate, but a person rejected it in ${one}: only a person can approve it now.`
    ),
    gate.message
  );
  t.deepEqual((await c.view(two)).overruled, { by: one, why: 'NEEDS_PERSON' });
  await kinds.clone().update({ approverKind: 'delegate' });
  await x.undo(other);
  t.ok(await x.isCancelled(other), 'a Delegate’s yes after a Delegate’s no');
});

spec('the clock went back after a rejection', async (t, x) => {
  await onClock(async (at) => {
    const name = await x.posted();
    const first = (await x.ask(name)).approval.id as string;
    await x.decide(first, 'reject');
    const rejectedAt = await x.decidedAt(first);
    const second = (await x.again(name, first)).approval.id as string;
    at(rejectedAt - HOUR);
    const e = await refusal(() => x.decide(second, 'approve'));
    t.deepEqual(
      [e.code, e.details.reason],
      ['BUSINESS_RULE_VIOLATION', 'REJECTED_LATER'],
      e.message
    );
    t.ok(e.message.includes('this same request'), 'it waits, and is not lost');
    const other = await x.posted();
    const one = (await x.ask(other)).approval.id as string;
    at(rejectedAt + HOUR);
    await x.decide(one, 'reject');
    at(rejectedAt - HOUR);
    const wait = await refusal(() => x.again(other, one));
    t.deepEqual(
      [wait.details.next, wait.details.askAgainFrom],
      ['wait', new Date(await x.decidedAt(one)).toISOString()],
      'asking waits until the clock is past it'
    );
    at(rejectedAt + 2 * HOUR);
    await x.decide(second, 'approve');
    await x.undo(name);
    t.ok(await x.isCancelled(name), 'once the clock is right');
  });
});

spec(
  'seven rejections: five are listed, with the count of all',
  async (t, x, c) => {
    await onClock(async (at) => {
      const name = await x.posted();
      const ids = await rejectedTimes(x, name, 7, at);
      const last = ids[6];
      const own = await c.view(last);
      t.deepEqual(
        [own.rejectedBefore.count, own.rejectedBefore.askAgainFrom],
        [6, new Date((await x.decidedAt(last)) + 3 * DAY).toISOString()],
        'the last one’s page: six before it, and not before then'
      );
      at((await x.decidedAt(last)) + 3 * DAY + 1000);
      const { approval } = await x.again(name, last);
      t.equal(approval.rejectedBefore.count, 7);
      t.deepEqual(
        approval.rejectedBefore.last.map((r: Any) => r.id),
        ids.slice(2).reverse(),
        'the newest first'
      );
    });
  }
);

spec('with the owner’s approval rules', async (t, x, c) => {
  const name = await x.posted(100);
  const kinds = [
    { schemaName: SALE, action: 'submit' },
    { schemaName: SALE, action: 'cancel' },
  ];
  await c.rules(rule([c.lan], '50.00', ...kinds));
  const first = (await x.ask(name)).approval.id as string;
  await c.decide(first, c.minh, 'reject');
  const second = (await x.again(name, first)).approval.id as string;
  t.equal(
    (await refusal(() => c.decide(second, c.minh))).code,
    'RULE_NOT_MET',
    'whoever rejected it doesn’t have to be the one who approves'
  );
  await c.decide(second, c.lan);
  await x.undo(name);
  t.ok(await x.isCancelled(name), 'by the person the rule names');
});

spec(
  'after an overruled approval, asking again is a new request',
  async (t, x, c) => {
    const name = await x.posted();
    const one = (await x.ask(name)).approval.id as string;
    await x.decide(one, 'reject', 'delegate');
    const two = (await x.again(name, one)).approval.id as string;
    await x.decide(two, 'approve', 'delegate');
    // By a person after all: the Delegate's approval counts no more.
    await c
      .knex('AgentApproval')
      .where({ name: one })
      .update({ approverKind: 'human' });
    const out = await x.again(name, one);
    t.deepEqual(
      [out.alreadyRequested, out.approval.status, out.approval.needsPerson],
      [false, 'pending', true],
      'not the approval that cancels nothing'
    );
    t.deepEqual(await correctionOf(c.fyo, SALE, name), {
      approval: out.approval.id,
      status: 'pending',
    });
    t.notEqual(out.approval.id, two);
    await x.decide(out.approval.id, 'approve');
    await x.undo(name);
    t.ok(await x.isCancelled(name));
  }
);

// No tool makes a person's own request for a cancel today; the gate reads
// both ways of asking all the same.
spec('a rejection of a person’s own request counts too', async (t, x, c) => {
  const name = await x.posted();
  const one = (await x.ask(name)).approval.id as string;
  await x.decide(one, 'approve');
  const [row] = await c.knex('AgentApproval').where({ name: one });
  const later = (hours: number) =>
    new Date(Date.parse(row.decidedAt) + hours * HOUR).toISOString();
  await c.knex('AgentApproval').insert({
    ...row,
    name: 'APR-8101',
    status: 'rejected',
    draftedBy: 'Somebody',
    decidedAt: later(-1),
    decisionReason: 'not mine',
    requestReason: 'my own',
  });
  const theirs = () =>
    c.knex('AgentApproval').where({ name: 'APR-8101' }).first();
  t.ok((await theirs()).draftedBy, 'of a person');
  // Rejected at the very time of the approval: the approval cancels nothing.
  await c
    .knex('AgentApproval')
    .where({ name: 'APR-8101' })
    .update({ decidedAt: row.decidedAt });
  const gate = await refusal(() => x.undo(name));
  t.deepEqual(
    [gate.code, gate.details.rejected, gate.details.approved],
    ['APPROVAL_REJECTED', 'APR-8101', one],
    'at the gate'
  );
  t.notOk(await x.isCancelled(name));
  const out = await x.again(name, 'APR-8101');
  t.deepEqual(
    [out.alreadyRequested, out.approval.status],
    [false, 'pending'],
    'asking: the approval doesn’t stand for the new request'
  );
  await x.decide(out.approval.id, 'reject');
  // The agent's own latest was rejected; theirs is the newer rejection.
  await c.knex('AgentApproval').where({ name: one }).update({
    status: 'superseded',
  });
  await c
    .knex('AgentApproval')
    .where({ name: 'APR-8101' })
    .update({ decidedAt: later(1) });
  const refused = await refusal(() => x.undo(name));
  t.deepEqual(
    [refused.code, refused.details.rejected, refused.details.count],
    ['APPROVAL_REJECTED', 'APR-8101', 2],
    'the refusal counts and names both'
  );
});

spec('the same reason in other bytes is the same', async (t, x, c) => {
  const reason = 'Khách hàng đã trả hàng';
  const name = await x.posted();
  const one = (await x.ask(name, { reason })).approval.id as string;
  await x.decide(one, 'reject');
  // The tools compose what they are given; a stored one may be older.
  for (const [stored, asked] of [
    ['NFC', 'NFD'],
    ['NFD', 'NFC'],
  ]) {
    await c
      .knex('AgentApproval')
      .where({ name: one })
      .update({ requestReason: reason.normalize(stored) });
    const e = await refusal(() =>
      x.ask(name, { rejected: one, reason: reason.normalize(asked) })
    );
    t.deepEqual(
      [e.code, e.details.field],
      ['VALIDATION_ERROR', 'reason'],
      `${stored}, then ${asked}`
    );
  }
});

spec(
  'without the approver token, nobody is known to be a Delegate',
  async (t, x, c) => {
    const name = await x.posted();
    const one = (await x.ask(name)).approval.id as string;
    await x.decide(one, 'reject', 'delegate');
    const two = (await x.again(name, one)).approval.id as string;
    await x.decide(two, 'approve', 'delegate');
    const records = await listApprovalRecords(c.fyo, {
      schemaName: SALE,
      name,
      action: 'cancel',
    });
    const approved = records.find((a) => a.id === two)!;
    t.equal(
      overruledBy(approved, records),
      null,
      'a Delegate after a Delegate'
    );
    const token = process.env.PACIOLI_APPROVER_TOKEN;
    delete process.env.PACIOLI_APPROVER_TOKEN;
    try {
      t.deepEqual(
        overruledBy(approved, records),
        { by: one, why: 'NEEDS_PERSON' },
        'the signature can’t be checked, so it counts as a person’s'
      );
    } finally {
      if (token !== undefined) process.env.PACIOLI_APPROVER_TOKEN = token;
    }
  }
);

spec('the newest rejection is the one decided last', async (t, x, c) => {
  await onClock(async (at) => {
    const name = await x.posted();
    const [first, second] = await rejectedTimes(x, name, 2, at);
    const row = (id: string) => c.knex('AgentApproval').where({ name: id });
    at((await x.decidedAt(second)) + 30 * DAY);
    const older = await refusal(() => x.again(name, first));
    t.deepEqual(
      [older.details.next, older.details.rejected],
      ['name_rejection', second],
      'an older one is not enough'
    );
    // Decided in the other order than asked for.
    const { decidedAt } = (await getApproval(c.fyo, second))!;
    await row(first).update({
      decidedAt: new Date(Date.parse(decidedAt!) + HOUR).toISOString(),
    });
    t.equal(
      (await refusal(() => x.again(name, second))).details.rejected,
      first,
      'by the time of the decision, not the number'
    );
    // One that doesn't say when may be the last word: nothing passes it.
    const third = (await x.again(name, first)).approval.id as string;
    await row(second).update({ decidedAt: null });
    const e = await refusal(() => x.decide(third, 'approve'));
    t.deepEqual(
      [e.details.reason, e.details.rejected],
      ['REJECTED_LATER', second]
    );
    t.match(e.message, /does not say when/);
    await row(second).update({ decidedAt });
    await x.decide(third, 'approve');
    t.notOk((await c.view(third)).needsPerson, 'only while it waits');
    await x.undo(name);
    t.ok(await x.isCancelled(name));
    at((await x.decidedAt(first)) + 2 * HOUR);
    t.deepEqual(
      [
        (await c.view(first)).rejectedBefore.askAgainFrom,
        (await c.view(third)).overruled,
      ],
      [null, undefined],
      'once cancelled there is nothing to ask for'
    );
    await row(first).update({ decidedAt: '2099-01-01T00:00:00.000Z' });
    t.equal((await c.view(third)).overruled, undefined, 'nor to overrule');
    await row(third).update({ status: 'superseded', consumedAt: null });
    t.equal((await c.view(third)).rejectedBefore, undefined, 'a replaced one');
  });
});

spec('a person’s no counts behind a Delegate’s', async (t, x) => {
  await onClock(async (at) => {
    const name = await x.posted();
    const [first] = await rejectedTimes(x, name, 1, at);
    const second = (await x.again(name, first)).approval.id as string;
    await x.decide(second, 'reject', 'delegate');
    at((await x.decidedAt(second)) + 2 * DAY);
    const { approval } = await x.again(name, second);
    t.equal(approval.needsPerson, true);
    const e = await refusal(() => x.decide(approval.id, 'approve', 'delegate'));
    t.deepEqual(
      [e.details.reason, e.details.rejected],
      ['CANCEL_NEEDS_PERSON', first]
    );
    await x.decide(approval.id, 'approve');
    await x.undo(name);
    t.ok(await x.isCancelled(name));
  });
});

spec('an approval the rules don’t take opens no other way', async (t, x, c) => {
  const name = await x.posted(100);
  const first = (await x.ask(name)).approval.id as string;
  await x.decide(first, 'reject');
  const second = (await x.again(name, first)).approval.id as string;
  await c.decide(second, c.minh);
  await c.rules(rule([c.lan], '50.00', { schemaName: SALE, action: 'cancel' }));
  const e = await refusal(() => x.ask(name, { reason: 'the rules changed' }));
  t.deepEqual(
    [e.code, e.details.next, e.details.rejected],
    ['APPROVAL_REJECTED', 'name_rejection', first],
    'the rejection is still named'
  );
  t.equal(await x.requests(name), 2);
  const third = (await x.again(name, first)).approval.id as string;
  await c.decide(third, c.lan);
  await x.undo(name);
  t.ok(await x.isCancelled(name));
});

spec('rejections count whichever agent asked', async (t, x, c) => {
  await onClock(async (at) => {
    const name = await x.posted();
    const one = (await x.ask(name, { agentId: 'agent-1' })).approval
      .id as string;
    await x.decide(one, 'reject');
    at((await x.decidedAt(one)) + HOUR);
    const two = (await x.again(name, one, { agentId: 'agent-2' })).approval
      .id as string;
    await x.decide(two, 'reject');
    for (const agentId of ['agent-1', 'agent-2', 'agent-3']) {
      const e = await refusal(() => x.again(name, two, { agentId }));
      t.deepEqual(
        [e.details.next, e.details.count, e.details.rejected],
        ['wait', 2, two],
        agentId
      );
    }
    const { requestReason } = (await getApproval(c.fyo, one))!;
    const e = await refusal(() =>
      x.ask(name, { agentId: 'agent-3', rejected: two, reason: requestReason })
    );
    t.deepEqual(
      [e.code, e.details.field],
      ['VALIDATION_ERROR', 'reason'],
      'nor with another agent’s words'
    );
  });
});

spec(
  'the rules add up what is asked for, not what was rejected',
  async (t, x, c) => {
    const cancelPayment = (name: string, more: Any = {}) =>
      c.request(name, 'Payment', { action: 'cancel', ...more });
    const paid = async () => {
      const name = await c.payment('Pay', 300);
      await c.decide(await c.ask(name, 'Payment'));
      await c.post(name, 'Payment');
      return name;
    };
    const [one, two] = [await paid(), await paid()];
    await c.rules({
      ...rule([c.lan], '500', { schemaName: 'Payment', action: 'cancel' }),
      together: 7,
    });
    const applied = async (id: string) =>
      ((await c.view(id)).rulesApply ?? []).map((r: Any) => r.together?.sum);
    const first = (await cancelPayment(one)).approval.id as string;
    await x.decide(first, 'reject');
    const second = (await cancelPayment(two)).approval.id as string;
    t.deepEqual(await applied(second), [], 'the rejected one doesn’t count');
    const again = (
      await cancelPayment(one, { rejected: first, reason: 'agreed now' })
    ).approval.id as string;
    t.deepEqual(await applied(again), ['600.00'], 'once, not twice');
    t.equal((await refusal(() => c.decide(again))).code, 'RULE_NOT_MET');
    await c.decide(again, c.lan);
    await c.tool(CANCEL, { schemaName: 'Payment', name: one });
    t.ok((await c.fyo.doc.getDoc('Payment', one)).cancelled);
  }
);

spec('a long reason is kept whole', async (t, x) => {
  const name = await x.posted();
  const first = (await x.ask(name)).approval.id as string;
  const why = `${'đ '.repeat(900)}end`;
  await x.decide(first, 'reject', 'human', why);
  const { approval } = await x.again(name, first);
  t.equal(approval.rejectedBefore.last[0].reason, why);
});

test('328: teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
