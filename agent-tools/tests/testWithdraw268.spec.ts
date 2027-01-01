/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/restrict-template-expressions */
/**
 * Issue 268: an approval is withdrawn until it is posted. The rules' numbers
 * are those of the plan. Each refusal has the same call beside it that works.
 * Names and amounts are made up.
 */
import { withDbTransaction } from 'models/dbTransaction';
import { getApproval } from '../approvals';
import { requestFromUi } from '../approverPost';
import { getBatch } from '../batches';
import { approverActionVerifies } from '../selfApproval';
import { withdrawApproval } from '../withdraw';
import { withdrawalsIn } from '../withdrawals';
import type { Company } from './rulesCompany359';
import { INVOICE, refusal, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAY = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };

const withdraw = async (
  c: Company,
  id: string,
  by = 'owner',
  more: Any = {}
) => {
  const names: Record<string, string> = { [c.lan]: 'Lan', [c.minh]: 'Minh' };
  return (
    await withdrawApproval(
      c.fyo,
      id,
      {
        approverId: names[by] ?? 'human-1',
        approverKind: 'human',
        reason: 'wrong customer',
        ...more,
      },
      by
    )
  ).withdrawal;
};
/** Each of another total: one like a withdrawn one is left to two people. */
let total = 100;
const approved = async (c: Company, by = 'owner') => {
  const name = await c.sale(++total);
  const id = await c.ask(name);
  await c.decide(id, by);
  return { name, id };
};
const knexRows = (c: Company, table: string, where: Any = {}) =>
  c.knex(table).where(where) as Promise<Any[]>;

withCompany('268, rule 1: who may withdraw', async (t, c) => {
  const { name, id } = await approved(c, c.lan);
  t.equal(
    await told(() => withdraw(c, id, c.minh)),
    'BUSINESS_RULE_VIOLATION NOT_YOUR_APPROVAL',
    'not another approver'
  );
  t.equal(
    await told(() => withdraw(c, id, c.lan, { approverKind: 'delegate' })),
    'BUSINESS_RULE_VIOLATION NEEDS_PERSON',
    'not a Delegate'
  );
  t.equal(
    await told(() => withdraw(c, id, c.lan, { reason: ' ' })),
    'VALIDATION_ERROR',
    'not without a reason'
  );
  t.deepEqual(await withdrawalsIn(c.fyo), [], 'nothing was written');
  const w = await withdraw(c, id, c.lan);
  t.equal(w.scope, 'own');
  t.equal(w.by, c.lan, 'by the sign-in');
  t.ok(w.isSigned, 'signed');
  t.ok(
    await approverActionVerifies(
      c.fyo,
      process.env.PACIOLI_APPROVER_TOKEN!,
      w.id
    )
  );
  const a = (await getApproval(c.fyo, id))!;
  t.equal(a.status, 'approved', 'the first decision stays as it was');
  t.equal(a.approverId, 'Lan');
  t.notOk(await c.posted(name));

  const other = await approved(c, c.minh);
  const stop = await withdraw(c, other.id);
  t.equal(stop.scope, 'owner', "the owner stops somebody else's");

  // Two people of one name: the sign-in counts, not the name.
  const third = await approved(c, c.lan);
  t.equal(
    await told(() => withdraw(c, third.id, c.minh, { approverId: 'Lan' })),
    'BUSINESS_RULE_VIOLATION NOT_YOUR_APPROVAL'
  );
  await c.post(third.name);
  t.ok(await c.posted(third.name), 'and one that nobody withdrew posts');
});

withCompany('268, rule 2: it posts nothing any more', async (t, c) => {
  const { name, id } = await approved(c, c.lan);
  const w = await withdraw(c, id, c.lan, { then: 'change' });
  t.equal(await told(() => c.post(name)), 'APPROVAL_WITHDRAWN WITHDRAWN');
  t.notOk(await c.posted(name));

  const [event] = await knexRows(c, 'AgentApprovalEvent', {
    code: 'WITHDRAWN',
  });
  await c.knex('AgentApprovalEvent').where({ name: event.name }).del();
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_WITHDRAWN WITHDRAWN',
    'the signed act alone'
  );
  const [act] = await knexRows(c, 'ApproverAction', { name: w.id });
  await c.knex('ApproverAction').where({ name: w.id }).del();
  await c.knex('AgentApprovalEvent').insert(event);
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_WITHDRAWN WITHDRAWN',
    'the event alone'
  );
  await c.knex('ApproverAction').insert({ ...act, signature: '0' });
  await c.knex('AgentApprovalEvent').where({ name: event.name }).del();
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_WITHDRAWN WITHDRAWN',
    'and an act that nobody signed'
  );
  t.notOk(await c.posted(name));
});

withCompany('268, rule 2: approved alone and in a batch', async (t, c) => {
  const name = await c.sale(100);
  const alone = await c.ask(name);
  await c.decide(alone, c.lan);
  const other = await c.sale(70);
  const batch = await c.askAll(name, other);
  await c.decideAll(batch.id, c.minh);
  await withdraw(c, alone, c.lan, { then: 'change' });
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_WITHDRAWN WITHDRAWN',
    'one withdrawal takes back both'
  );
  t.notOk(await c.posted(name));
  await c.tool('submit_batch', { batchId: batch.id });
  t.notOk(await c.posted(name), 'nor by its batch');
  t.ok(await c.posted(other), 'the other one posts');
});

withCompany('268, rule 3: who may approve afterwards', async (t, c) => {
  const { name, id } = await approved(c, c.lan);
  const w = await withdraw(c, id, c.lan);
  const again = w.newRequest!.id;
  t.ok(again, 'a new request waits');
  t.equal((await getApproval(c.fyo, again))!.status, 'pending');
  t.equal(
    await told(() => c.decide(again, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'not another approver'
  );
  t.equal(
    await told(() => c.decide(again, 'owner', 'approve', 'delegate')),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'nor a Delegate'
  );
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_PENDING',
    'waiting: nothing posts'
  );
  await c.decide(again, c.lan);
  await c.post(name);
  t.ok(await c.posted(name), 'who withdrew it approves, and it posts');

  const b = await approved(c, c.lan);
  const stop = await withdraw(c, b.id);
  t.equal(
    await told(() => c.decide(stop.newRequest!.id, c.lan)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'after the owner’s stop not who had approved it'
  );
  t.equal(
    await told(() => c.decide(stop.newRequest!.id, c.minh, 'reject')),
    'accepted',
    'rejecting stays open to all'
  );
});

withCompany('268, rule 3: whatever it is asked for as', async (t, c) => {
  const { name, id } = await approved(c, c.lan);
  const w = await withdraw(c, id, c.lan, { then: 'change' });
  t.equal(w.newRequest, null, 'it has to change: nothing is asked for');
  await c.tool('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name,
    party: 'Buyer',
    date: '2026-03-02',
    items: [{ item: 'Service', quantity: 1, rate: '55.00', tax: null }],
  });
  const again = await c.ask(name);
  t.equal(
    await told(() => c.decide(again, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'with other content too'
  );
  const batch = await c.askAll(name, await c.sale(70));
  t.equal(
    await told(() => c.decideAll(batch.id, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'and in a batch'
  );
  await c.decideAll(batch.id, 'owner');
  await c.tool('submit_batch', { batchId: batch.id });
  t.ok(await c.posted(name), 'the owner may');
});

withCompany('268, rule 3: a draft made anew', async (t, c) => {
  const first = await c.payment('Pay', 90);
  const id = await c.ask(first, 'Payment');
  await c.decide(id, c.lan);
  await withdraw(c, id, c.lan, { money: 'notSent', then: 'change' });
  await c.tool('discard_draft', { schemaName: 'Payment', name: first });
  const second = await c.payment('Pay', 90);
  const again = await c.ask(second, 'Payment');
  t.equal(
    await told(() => c.decide(again, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER',
    'the same payee and total'
  );
  const other = await c.ask(await c.payment('Pay', 41), 'Payment');
  t.equal(
    await told(() => c.decide(other, c.minh)),
    'accepted',
    'another total can’t be told apart, and passes'
  );
  await c.decide(again, c.lan);
  await c.post(second, 'Payment');
  t.ok(await c.posted(second, 'Payment'), 'who withdrew it may');
});

withCompany('268, rule 3: other approvals like it stay', async (t, c) => {
  const one = await c.payment('Pay', 90);
  const two = await c.payment('Pay', 90);
  const [a, b] = [await c.ask(one, 'Payment'), await c.ask(two, 'Payment')];
  await c.decide(a, c.lan);
  await c.decide(b, c.minh);
  await withdraw(c, a, c.lan, { money: 'notSent' });
  await c.post(two, 'Payment');
  t.ok(await c.posted(two, 'Payment'), 'asked for before: it posts');
});

withCompany('268, rule 4: it goes on counting', async (t, c) => {
  await c.rules({
    ...rule(['owner'], '100', PAY),
    together: 30,
  });
  const first = await c.payment('Pay', 60);
  const id = await c.ask(first, 'Payment');
  await c.decide(id, c.lan);
  const second = await c.payment('Pay', 50);
  const held = await c.ask(second, 'Payment');
  t.equal(
    await told(() => c.decide(held, c.lan)),
    'RULE_NOT_MET',
    '60 + 50 is above 100'
  );
  const w = await withdraw(c, id, c.lan, { money: 'notSent' });
  t.equal(
    await told(() => c.decide(held, c.lan)),
    'RULE_NOT_MET',
    'withdrawn: still above'
  );
  await c.decide(w.newRequest!.id, c.lan, 'reject');
  t.equal(
    await told(() => c.decide(held, c.lan)),
    'RULE_NOT_MET',
    'the new request rejected: still above'
  );
  await c.tool('discard_draft', { schemaName: 'Payment', name: first });
  t.equal(
    await told(() => c.decide(held, c.lan)),
    'RULE_NOT_MET',
    'and the draft discarded'
  );
  const small = await c.ask(await c.payment('Pay', 30), 'Payment');
  t.equal(await told(() => c.decide(small, c.lan)), 'RULE_NOT_MET');
  t.equal(
    await told(() => c.decide(held, 'owner')),
    'accepted',
    'the owner may'
  );
});

withCompany('268, rule 4: counted once, at its old place', async (t, c) => {
  await c.rules({ ...rule(['owner'], '100', PAY), together: 30 });
  const first = await c.payment('Pay', 60);
  const id = await c.ask(first, 'Payment');
  await c.decide(id, c.lan);
  const w = await withdraw(c, id, c.lan, { money: 'notSent' });
  const forty = await c.ask(await c.payment('Pay', 40), 'Payment');
  t.equal(
    await told(() => c.decide(forty, c.lan)),
    'accepted',
    '60 once and 40 stay within 100'
  );
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.lan)),
    'accepted',
    'and the new request stands where the first did, before the 40'
  );
  await c.post(first, 'Payment');
  t.ok(await c.posted(first, 'Payment'));
});

withCompany('268, rule 4: what came after it', async (t, c) => {
  await c.rules({ ...rule(['owner'], '100', PAY), together: 30 });
  const first = await c.payment('Pay', 60);
  const id = await c.ask(first, 'Payment');
  await c.decide(id, c.lan);
  const fifty = await c.ask(await c.payment('Pay', 50), 'Payment');
  await c.decide(fifty, 'owner');
  const w = await withdraw(c, id, c.lan, { money: 'notSent' });
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.lan)),
    'accepted',
    'the 50 came after the 60, and it still does'
  );
});

withCompany('268, rule 3: asked for before the withdrawal', async (t, c) => {
  const [first, second] = [
    await c.payment('Pay', 90),
    await c.payment('Pay', 90),
  ];
  const id = await c.ask(first, 'Payment');
  const older = await c.ask(second, 'Payment');
  await c.decide(id, c.lan);
  await withdraw(c, id, c.lan, { money: 'notSent' });
  t.equal(
    await told(() => c.decide(older, c.minh)),
    'accepted',
    'another payment like it was there already'
  );
});

withCompany('268, rule 5: money that goes out', async (t, c) => {
  const name = await c.payment('Pay', 90);
  const id = await c.ask(name, 'Payment');
  await c.decide(id, c.lan);
  t.equal(
    await told(() => withdraw(c, id, c.lan)),
    'VALIDATION_ERROR MONEY_NOT_ANSWERED',
    'the server asks, not only the page'
  );
  t.equal(
    await told(() => withdraw(c, id, c.lan, { money: 'sent' })),
    'BUSINESS_RULE_VIOLATION MONEY_SENT'
  );
  t.equal(
    await told(() => withdraw(c, id, c.lan, { money: 'sentOther' })),
    'BUSINESS_RULE_VIOLATION HAS_TO_CHANGE'
  );
  t.deepEqual(await withdrawalsIn(c.fyo), [], 'nothing was written');
  const w = await withdraw(c, id, c.lan, { money: 'unknown' });
  t.equal(w.documents[0].money, 'unknown', 'signed with it');

  const inn = await c.payment('Receive', 90);
  const other = await c.ask(inn, 'Payment');
  await c.decide(other, c.lan);
  t.equal(
    (await withdraw(c, other, c.lan)).documents[0].money,
    undefined,
    'money that comes in: no question'
  );
});

withCompany('268, rule 6: a part of a batch', async (t, c) => {
  const [a, b, d] = [await c.sale(10), await c.sale(20), await c.sale(30)];
  const batch = await c.askAll(a, b, d);
  await c.decideAll(batch.id, c.lan);
  await c.post(a);
  t.equal(
    await told(() =>
      withdraw(c, batch.id, c.lan, {
        documents: [{ schemaName: 'SalesInvoice', name: a }],
      })
    ),
    'CONFLICT TOO_LATE',
    'not the posted one'
  );
  const w = await withdraw(c, batch.id, c.lan, {
    documents: [{ schemaName: 'SalesInvoice', name: b }],
  });
  t.deepEqual(
    w.documents.map((x) => x.name),
    [b]
  );
  t.notEqual(await told(() => c.post(b)), 'accepted');
  await c.tool('submit_batch', { batchId: batch.id });
  t.ok(await c.posted(d), 'the third one posts');
  t.notOk(await c.posted(b));
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER'
  );
  await c.decide(w.newRequest!.id, c.lan);
  await c.post(b);
  t.ok(await c.posted(b));
});

withCompany('268, rule 6: a batch that posts whole', async (t, c) => {
  const expense = await c.leaf({ rootType: 'Expense' });
  const income = await c.leaf({ rootType: 'Income' });
  const entry = () => c.journal([expense, 10, 0], [income, 0, 10]);
  const make = async () => {
    const names = [await entry(), await entry()];
    const { batch } = await c.tool('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await c.decideAll(batch.id, c.lan);
    return { names, id: batch.id as string };
  };
  const one = await make();
  t.equal(
    await told(() =>
      withdraw(c, one.id, c.lan, {
        documents: [{ schemaName: 'JournalEntry', name: one.names[0] }],
      })
    ),
    'BUSINESS_RULE_VIOLATION WHOLE_BATCH'
  );
  const w = await withdraw(c, one.id, c.lan);
  t.equal(w.documents.length, 2);
  t.ok(w.newRequest!.isBatch, 'asked for again together');
  t.equal(
    await told(() => c.tool('submit_batch', { batchId: one.id })),
    'APPROVAL_WITHDRAWN WITHDRAWN'
  );
  await c.decideAll(w.newRequest!.id, c.lan);
  await c.tool('submit_batch', { batchId: w.newRequest!.id });
  t.ok(await c.posted(one.names[1], 'JournalEntry'));

  const two = await make();
  await c.post(two.names[0], 'JournalEntry');
  t.equal(
    await told(() => withdraw(c, two.id, c.lan)),
    'CONFLICT TOO_LATE',
    'not once one of it posted'
  );
});

withCompany('268, rule 9: the draft waits as it is', async (t, c) => {
  const change = (name: string) =>
    c.tool('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name,
      party: 'Buyer',
      date: '2026-03-02',
      items: [{ item: 'Service', quantity: 1, rate: '55.00', tax: null }],
    });
  const discard = (name: string) =>
    c.tool('discard_draft', { schemaName: 'SalesInvoice', name });
  const { name, id } = await approved(c, c.lan);
  t.equal(
    await told(() => change(name)),
    'accepted',
    'before it can be changed'
  );
  const again = await c.ask(name);
  await c.decide(again, c.lan);
  const w = await withdraw(c, again, c.lan);
  t.notEqual(id, again);
  for (const run of [change, discard])
    t.equal(
      await told(() => run(name)),
      'APPROVAL_WITHDRAWN WAITS_AFTER_WITHDRAWAL'
    );
  await c.decide(w.newRequest!.id, c.lan, 'reject');
  t.equal(await told(() => change(name)), 'accepted', 'rejected: it is free');
  t.equal(await told(() => discard(name)), 'accepted');
});

withCompany('268, rule 10: by the row, not by consumedAt', async (t, c) => {
  const { name, id } = await approved(c, c.lan);
  await c.post(name);
  // As if the server had stopped after the posting was saved.
  await c
    .knex('AgentApproval')
    .where({ name: id })
    .update({ consumedAt: null });
  t.equal(
    await told(() => withdraw(c, id, c.lan)),
    'CONFLICT TOO_LATE',
    'posted: too late'
  );
  t.deepEqual(await withdrawalsIn(c.fyo), []);
});

withCompany('268: all or nothing, and once', async (t, c) => {
  const { id } = await approved(c, c.lan);
  const count = async () =>
    (await knexRows(c, 'AgentApprovalEvent')).length +
    (await knexRows(c, 'ApproverAction')).length +
    (await knexRows(c, 'AgentApproval')).length;
  const before = await count();
  await told(() =>
    withDbTransaction(c.fyo, async () => {
      await withdraw(c, id, c.lan);
      throw new Error('stopped');
    })
  );
  t.equal(await count(), before, 'undone: nothing is left of it');
  const w = await withdraw(c, id, c.lan);
  const after = await count();
  t.equal(after, before + 3, 'the event, the act and the request');
  t.equal((await withdraw(c, id, c.lan)).id, w.id, 'said again: the same');
  t.equal(await count(), after, 'and nothing more is written');
  t.equal(
    await told(() => withdraw(c, id, 'owner', { reason: 'another' })),
    'CONFLICT ALREADY_WITHDRAWN'
  );
});

withCompany('268: a withdrawn yes to a cancel', async (t, c) => {
  const { name } = await approved(c, c.lan);
  await c.post(name);
  const id = await c.ask(name, 'SalesInvoice', { action: 'cancel' });
  await c.decide(id, c.lan);
  const w = await withdraw(c, id, c.lan);
  const cancel = () =>
    c.tool('cancel_document', { schemaName: 'SalesInvoice', name });
  t.equal(await told(cancel), 'APPROVAL_PENDING');
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.minh)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER'
  );
  await c.decide(w.newRequest!.id, c.lan);
  t.equal(await told(cancel), 'accepted', 'approved again: it cancels');
});

withCompany('268: rules by kind still hold', async (t, c) => {
  await c.rules(rule(['owner'], '50', INVOICE));
  const name = await c.sale(100);
  const id = await c.ask(name);
  await c.decide(id);
  const w = await withdraw(c, id);
  t.equal(
    await told(() => c.decide(w.newRequest!.id, c.lan)),
    'BUSINESS_RULE_VIOLATION NEEDS_WITHDRAWER'
  );
  t.equal(await told(() => c.decide(w.newRequest!.id)), 'accepted');
});

// core-dev, v0.4.100: a stop never fails because the request after it does.
for (const [what, error, holds] of [
  ['an error of the core', () => new Error('No such account'), true],
  ['a fault in the program', () => new TypeError('x is undefined'), true],
  [
    'the file in use',
    () =>
      Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' }),
    false,
  ],
] as [string, () => Error, boolean][])
  withCompany(`268, the new request fails: ${what}`, async (t, c) => {
    const { name, id } = await approved(c, c.lan);
    const acts = () =>
      knexRows(c, 'ApproverAction', { action: 'approval_withdrawn' });
    const proto = (c.fyo.doc.models.SalesInvoice as Any).prototype;
    const own = Object.getOwnPropertyDescriptor(proto, 'getPosting');
    const was = proto.getPosting;
    let failed = 0;
    // Only once the withdrawal is written, as the new request is made.
    proto.getPosting = async function (this: Any) {
      if ((await acts()).length && ++failed) throw error();
      return await was.call(this);
    };
    let said: Any;
    try {
      said = await refusal(async () => {
        const w = await withdraw(c, id, c.lan);
        t.equal(w.newRequest, null, 'no new request');
      });
    } finally {
      if (own) Object.defineProperty(proto, 'getPosting', own);
      else delete proto.getPosting;
    }
    t.ok(failed > 0, 'it did fail there');
    t.equal(said.code === 'accepted', holds, 'whether it is withdrawn');
    t.equal((await acts()).length, holds ? 1 : 0, 'one act, or none at all');
    const all = await knexRows(c, 'AgentApproval', { referenceName: name });
    t.equal(all.length, 1, 'nothing left of the new request');
    const post = await refusal(() => c.post(name));
    t.equal(await c.posted(name), !holds, 'posts only if it still stands');
    if (!holds) return;
    t.equal(post.details?.reason, 'WITHDRAWN');
    const next = await c.ask(name);
    await c.decide(next, c.lan);
    await c.post(name);
    t.ok(await c.posted(name), 'asked for again by the agent');
  });

// 74ded1b8, v0.4.100: rejected alone before, it isn't asked for alone again.
for (const size of [1, 2, 5])
  for (const isRejected of [true, false])
    withCompany(
      `268, withdrawn from a batch of ${size}, ${
        isRejected ? 'rejected alone before' : 'never rejected'
      }`,
      async (t, c) => {
        const names: string[] = [];
        for (let i = 0; i < size; i++) names.push(await c.sale(++total));
        const [name] = names;
        if (isRejected) await c.decide(await c.ask(name), c.minh, 'reject');
        const { id } = await c.askAll(...names);
        await c.decideAll(id, c.lan);
        const w = await withdraw(c, id, c.lan, {
          documents: [{ schemaName: 'SalesInvoice', name, then: 'wait' }],
        });
        t.equal(w.newRequest?.isBatch, isRejected, 'a batch only where needed');
        const next = w.newRequest!.id;
        const said = await refusal(() =>
          c.tool('discard_draft', { schemaName: 'SalesInvoice', name })
        );
        t.match(
          said.message,
          new RegExp(`Lan or the owner to decide in ${next}`)
        );
        await refusal(() => c.post(name));
        t.notOk(await c.posted(name), 'nothing posts while it waits');
        if (isRejected) {
          const items = await knexRows(c, 'AgentApprovalBatchItem', {
            batch: next,
          });
          t.deepEqual(
            items.map((i) => i.referenceName),
            [name],
            'with only this draft'
          );
          await c.decideAll(next, c.lan);
        } else await c.decide(next, c.lan);
        await c.post(name);
        t.ok(await c.posted(name));
      }
    );

withCompany('268, rejected to an agent, approved on the page', async (t, c) => {
  const name = await c.sale(++total);
  const agents = await c.ask(name);
  const { approval } = (await requestFromUi(c.fyo, {
    ...{ schemaName: 'SalesInvoice', name, draftedBy: 'Hoa' },
    reason: 'asked on the page',
  })) as Any;
  await c.decide(agents, c.minh, 'reject');
  await c.decide(approval.id, c.lan);
  const w = await withdraw(c, approval.id, c.lan, { then: 'wait' });
  t.ok(w.newRequest, 'asked for again');
  const { id, isBatch } = w.newRequest!;
  await (isBatch ? c.decideAll(id, c.lan) : c.decide(id, c.lan));
  const batch = isBatch ? await getBatch(c.fyo, id) : null;
  t.equal((batch ?? (await getApproval(c.fyo, id)))!.draftedBy, 'Hoa');
});

// Where no new request can be made at all, the refusals name what works.
for (const isRejected of [true, false])
  withCompany(
    `268, no new request, ${isRejected ? 'rejected before' : 'never rejected'}`,
    async (t, c) => {
      const name = await c.sale(++total);
      if (isRejected) await c.decide(await c.ask(name), c.minh, 'reject');
      const { id } = await c.askAll(name);
      await c.decideAll(id, c.lan);
      const proto = (c.fyo.doc.models.SalesInvoice as Any).prototype;
      const own = Object.getOwnPropertyDescriptor(proto, 'getPosting');
      const was = proto.getPosting;
      const acts = { action: 'approval_withdrawn' };
      proto.getPosting = async function (this: Any) {
        if ((await knexRows(c, 'ApproverAction', acts)).length)
          throw new Error('No such account');
        return await was.call(this);
      };
      try {
        const w = await withdraw(c, id, c.lan, { then: 'wait' });
        t.equal(w.newRequest, null);
      } finally {
        if (own) Object.defineProperty(proto, 'getPosting', own);
        else delete proto.getPosting;
      }
      const of = { schemaName: 'SalesInvoice', name };
      for (const act of [
        () => c.post(name),
        () => c.tool('discard_draft', of),
      ]) {
        const { code, message } = await refusal(act);
        t.equal(code, 'APPROVAL_WITHDRAWN');
        t.match(message, /Ask for its approval again/);
        t.equal(
          message.includes('request_batch_approval'),
          isRejected,
          message
        );
      }
      const { message } = await refusal(() => c.post(name));
      const named = /documents: (\[.*?\]) \}/.exec(message)?.[1];
      // As it says: the tool and the documents that it names.
      if (named) {
        const documents = JSON.parse(
          named.replace(/(schemaName|name):/g, '"$1":')
        ) as Any[];
        const { batch } = await c.tool('request_batch_approval', { documents });
        await c.decideAll(batch.id, c.lan);
      } else await c.decide(await c.ask(name), c.lan);
      await c.post(name);
      t.ok(await c.posted(name), 'and it ends');
    }
  );
