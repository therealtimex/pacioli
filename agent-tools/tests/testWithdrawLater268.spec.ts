/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 268, head 3: what a person says later of the money of a payment whose
 * approval was withdrawn, and what the next approver then reads. Each refusal
 * has the same call beside it that works. Names and amounts are made up.
 */
import { finishDecision, startDecision } from '../passkeyDecisions';
import {
  finishMoneyLater,
  finishWithdrawal,
  startMoneyLater,
  startWithdrawal,
} from '../passkeyWithdrawals';
import { withdrawApproval } from '../withdraw';
import {
  answersTo,
  answerWithdrawal,
  WITHDRAWAL_ANSWERED,
  withdrawalAnswersIn,
} from '../withdrawalAnswers';
import { withdrawalsIn } from '../withdrawals';
import { isMoneyOpen } from '../withdrawnMoney';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
import type { Company } from './rulesCompany359';
import { DAY, rule, told, withCompany } from './rulesCompany359';
import { people } from './withdrawPeople268';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAY = 'Payment';
const nameOf = (c: Company, by: string) =>
  ({ [c.lan]: 'Lan', [c.minh]: 'Minh' }[by] ?? 'human-1');
const of = (name: string, schemaName = PAY) => ({ schemaName, name });

/** A payment out that was approved and withdrawn, with what was said then. */
async function withdrawn(
  c: Company,
  amount: number,
  money: Any = 'unknown',
  by = 'owner'
) {
  const name = await c.payment('Pay', amount);
  const id = await c.ask(name, PAY);
  await c.decide(id, by);
  const { withdrawal } = await withdrawApproval(
    c.fyo,
    id,
    {
      ...{ approverId: nameOf(c, by), approverKind: 'human' },
      ...{ reason: 'wrong payee', money, then: 'change' },
    },
    by
  );
  return { name, id, w: withdrawal };
}
const answer = (
  c: Company,
  p: { name: string; w: { id: string; approval: string } },
  more: Any,
  by = 'owner'
) =>
  answerWithdrawal(
    c.fyo,
    p.w.id,
    {
      ...{ approverId: nameOf(c, by), approverKind: 'human' },
      ...{ document: of(p.name), approval: p.w.approval },
      ...more,
    },
    by
  );
/** What the next approver of the same payment reads. */
const next = async (c: Company, name: string) => {
  const [first] = (await c.view(await c.ask(name, PAY))).afterWithdrawal;
  return { money: first.money, notSent: first.notSent };
};

withCompany('268, later: who may answer, and what', async (t, c) => {
  const p = await withdrawn(c, 75, 'unknown', c.lan);
  const no = { money: 'notSent' };
  const refusals: [string, () => Promise<unknown>, string][] = [
    [
      'not another approver',
      () => answer(c, p, no, c.minh),
      'BUSINESS_RULE_VIOLATION NOT_YOUR_WITHDRAWAL',
    ],
    [
      'not a Delegate',
      () => answer(c, p, { ...no, approverKind: 'delegate' }, c.lan),
      'BUSINESS_RULE_VIOLATION NEEDS_PERSON',
    ],
    [
      'not another document',
      () => answer(c, p, { ...no, document: of('PAY-9') }),
      'VALIDATION_ERROR',
    ],
    [
      'no withdrawal of that number',
      () => answer(c, { ...p, w: { ...p.w, id: 'APA-9999' } }, no),
      'NOT_FOUND',
    ],
    [
      'nor on the page of another approval',
      () => answer(c, p, { ...no, approval: 'APR-9999' }),
      'NOT_FOUND',
    ],
    [
      'sent, on no day',
      () => answer(c, p, { money: 'sent' }),
      'VALIDATION_ERROR',
    ],
    [
      'on a day there isn’t',
      () => answer(c, p, { money: 'sent', on: '2026-02-30' }),
      'VALIDATION_ERROR',
    ],
    [
      'on a day that is still to come',
      () => answer(c, p, { money: 'sent', on: '2036-01-01' }),
      'VALIDATION_ERROR',
    ],
    [
      'long before the payment itself',
      () => answer(c, p, { money: 'sent', on: '2024-01-01' }),
      'VALIDATION_ERROR',
    ],
    [
      'a day for what wasn’t sent',
      () => answer(c, p, { ...no, on: DAY }),
      'VALIDATION_ERROR',
    ],
  ];
  for (const [why, run, code] of refusals) t.equal(await told(run), code, why);
  t.deepEqual(await withdrawalAnswersIn(c.fyo), [], 'nothing was written');

  const { answer: a, replayed } = await answer(c, p, no, c.lan);
  t.deepEqual([a.money, a.approverId, replayed], ['notSent', 'Lan', false]);
  const [row] = (await c.knex('ApproverAction').where({ name: a.id })) as Any[];
  t.equal(
    row.reason,
    'The money of the withdrawn payment was not sent.',
    'the log says it in words'
  );
  t.ok((await answer(c, p, no, c.lan)).replayed, 'the same again');
  t.notOk((await answer(c, p, no)).replayed, 'the owner says so too');
  t.equal((await withdrawalAnswersIn(c.fyo)).length, 2);

  const comesIn = await c.payment('Receive', 30);
  const id = await c.ask(comesIn, PAY);
  await c.decide(id);
  const { withdrawal: w } = await withdrawApproval(
    c.fyo,
    id,
    { approverId: 'human-1', approverKind: 'human', reason: 'x' },
    'owner'
  );
  t.equal(
    await told(() => answer(c, { name: comesIn, w }, no)),
    'VALIDATION_ERROR',
    'money that comes in: there was no question'
  );
});

withCompany('268, later: the last answer stands', async (t, c) => {
  const p = await withdrawn(c, 80);
  const unknown = [{ name: p.name, said: 'unknown' }];
  t.deepEqual(await next(c, p.name), { money: unknown, notSent: undefined });
  t.ok(await isMoneyOpen(c.fyo, p.w, of(p.name)));

  await answer(c, p, { money: 'notSent' });
  const quiet = await next(c, p.name);
  t.equal(quiet.money, undefined, 'no warning');
  t.deepEqual(
    quiet.notSent.map((x: Any) => [x.name, x.by, typeof x.at]),
    [[p.name, 'human-1', 'string']],
    'but who said so, and when'
  );
  t.notOk(await isMoneyOpen(c.fyo, p.w, of(p.name)));

  await answer(c, p, { money: 'sent', on: DAY });
  t.deepEqual(
    await next(c, p.name),
    { money: [{ name: p.name, said: 'sent', on: DAY }], notSent: undefined },
    'a later answer brings the warning back'
  );
  t.ok(await isMoneyOpen(c.fyo, p.w, of(p.name)), 'until the books have it');
  const [view] = (await c.view(p.id)).withdrawn;
  t.equal(view.documents[0].money, 'unknown', 'said with the withdrawal: kept');
  t.deepEqual(
    [view.documents[0].later.said, view.documents[0].later.on],
    ['sent', DAY]
  );
  t.equal((await answersTo(c.fyo, p.w, of(p.name))).length, 2, 'each is kept');
  t.equal((await withdrawalsIn(c.fyo)).length, 1, 'no withdrawal was added');

  // It approves nothing: the draft still needs a yes of its own.
  t.equal(await told(() => c.post(p.name, PAY)), 'APPROVAL_PENDING');
  await c.decide(await c.ask(p.name, PAY));
  await c.post(p.name, PAY);
  t.notOk(
    await isMoneyOpen(c.fyo, p.w, of(p.name)),
    'posted: the books have it'
  );
});

withCompany('268, later: an answer that nobody signed', async (t, c) => {
  const p = await withdrawn(c, 85);
  const { answer: a1 } = await answer(c, p, { money: 'notSent' });
  const rows = () =>
    c.knex('ApproverAction').where({ action: WITHDRAWAL_ANSWERED });
  const [{ signature }] = (await rows()) as Any[];
  await rows().update({ signature: '0' });
  t.deepEqual(
    (await next(c, p.name)).money,
    [{ name: p.name, said: 'unknown' }],
    'takes no warning away'
  );
  await rows().update({ signature: '0' });
  const q = await withdrawn(c, 86, 'notSent');
  await answer(c, q, { money: 'sent', on: DAY });
  await rows().update({ signature: '0' });
  t.deepEqual(
    (await next(c, q.name)).money,
    [{ name: q.name, said: 'sent', on: DAY }],
    'but it still adds one: the key can have been replaced'
  );
  t.ok(await isMoneyOpen(c.fyo, q.w, of(q.name)), 'and Month end asks');
  await rows().where({ name: a1.id }).update({ signature });
  t.equal((await next(c, p.name)).money, undefined, 'signed, it does');
});

withCompany('268, later: another amount or payee', async (t, c) => {
  const p = await withdrawn(c, 90, 'sentOther');
  const q = await withdrawn(c, 95, 'sentOther');
  const say = (x: Any, ...names: string[]) =>
    answer(c, x, { money: 'sentOther', payments: names.map((n) => of(n)) });
  const isOpen = (x: Any) => isMoneyOpen(c.fyo, x.w, of(x.name));
  const right = await c.payment('Pay', 91);
  const inn = await c.payment('Receive', 91);
  for (const name of [right, inn]) {
    if (name === right)
      t.equal(
        await told(() => say(p, right)),
        'BUSINESS_RULE_VIOLATION NOT_A_PAYMENT_OUT',
        'a draft isn’t in the books'
      );
    await c.decide(await c.ask(name, PAY));
    await c.post(name, PAY);
  }
  t.equal(
    await told(() => say(p, inn)),
    'BUSINESS_RULE_VIOLATION NOT_A_PAYMENT_OUT',
    'money that came in'
  );
  t.equal(await told(() => say(p, right, right)), 'VALIDATION_ERROR', 'twice');
  await say(p);
  t.ok(await isOpen(p), 'not in the books yet: it stays open');
  await say(p, right);
  t.notOk(await isOpen(p), 'the books have it');
  t.equal(
    await told(() => say(q, right)),
    'BUSINESS_RULE_VIOLATION NAMED_ALREADY',
    'one payment, one withdrawal'
  );
  t.deepEqual(
    (await next(c, p.name)).money,
    [{ name: p.name, said: 'sentOther' }],
    'the old draft still warns: its money left in another way'
  );
  await say(p);
  t.equal(await told(() => say(q, right)), 'accepted', 'free again');
  t.notOk(await isOpen(q));

  const cancel = await c.ask(right, PAY, { action: 'cancel' });
  await c.decide(cancel);
  await c.tool('cancel_document', of(right));
  t.ok(await isOpen(q), 'cancelled since: open again');
});

withCompany('268, later: the page’s route', async (t, c) => {
  const { an, binh, viewer, owner } = await people(c);
  const name = await c.payment('Pay', 60);
  const id = await c.ask(name, PAY);
  await an.decide(id);
  const { json } = await an.withdraw(id, { money: 'unknown' });
  const said = {
    withdrawal: json.withdrawn.number,
    document: of(name),
    money: 'notSent',
  };
  for (const [who, page] of [
    ['another approver', binh],
    ['a viewer', viewer],
  ] as const)
    t.ok((await page.money(id, said)).status >= 400, who);
  t.equal(
    (await an.money(id, { ...said, money: 'unknown' })).status,
    400,
    '“I don’t know” is no later answer'
  );
  t.deepEqual(await withdrawalAnswersIn(c.fyo), [], 'nothing was written');

  const done = await an.money(id, said);
  t.equal(done.status, 200, JSON.stringify(done.json));
  t.deepEqual([done.json.later.said, done.json.later.by], ['notSent', 'An']);
  const [document] = (await binh.read(id)).withdrawn[0].documents;
  t.equal(document.later.by, 'An', 'everybody reads it there');
  t.equal((await owner.money(id, { ...said, on: DAY })).status, 400);
  t.equal(
    (await owner.money(id, { ...said, money: 'sent', on: DAY })).json.later.by,
    'human-1',
    'the owner can say otherwise'
  );
});

withCompany('268, later: of what a passkey approved', async (t, c) => {
  const { owner: key } = await people(c);
  const owner = new Person(c.fyo, {
    ...{ approverCredential: 'owner', approverId: 'human-1' },
  });
  const { device: phone } = await owner.first();
  const pays = { schemaName: PAY, action: 'submit', paymentType: 'pay' };
  await signer(c, phone).save([
    { ...rule(['owner'], '100', pays), passkey: true },
  ]);
  const sign = (asked: Any) =>
    phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
      signCount: owner.counts.get(phone) ?? 0,
    });
  const by = await owner.name(phone);
  const { here } = owner;
  const name = await c.payment('Pay', 500);
  const id = await c.ask(name, PAY);
  const yes = await startDecision(here, { id, by, reason: 'ok' });
  await finishDecision(here, yes.ceremony, sign(yes));
  const off = await startWithdrawal(here, {
    ...{ id, by },
    said: { reason: 'wrong', money: 'unknown' },
  });
  const { withdrawal: w } = await finishWithdrawal(
    here,
    off.ceremony,
    sign(off)
  );
  const said = (money: Any, more: Any = {}) => ({
    ...{ withdrawal: w.id, document: of(name), money },
    ...more,
  });
  t.equal(
    (await key.money(id, said('notSent'))).json.code,
    'PASSKEY_REQUIRED',
    'the key alone'
  );
  const start = (...a: Parameters<typeof said>) =>
    startMoneyLater(here, { id, by, said: said(...a) });
  t.equal(await told(() => start('sent')), 'VALIDATION_ERROR', 'on which day?');

  const no = await start('notSent');
  const { statement } = no;
  t.deepEqual(
    [statement.v, statement.decision, statement.approval],
    ['passkey-withdrawal-money-1', 'money', id]
  );
  t.deepEqual(
    [statement.withdrawal, statement.document, statement.money],
    [w.id, of(name), 'notSent'],
    'it names what it answers'
  );
  const yesSent = await start('sent', { on: DAY });
  t.match(
    await told(() => finishMoneyLater(here, no.ceremony, sign(yesSent))),
    /OTHER_STATEMENT/,
    'a signature for another answer is none for this'
  );
  t.deepEqual(await withdrawalAnswersIn(c.fyo), [], 'nothing was written');

  const again = await start('notSent');
  const signed = sign(again);
  const a = await finishMoneyLater(here, again.ceremony, signed);
  t.equal(a.money, 'notSent');
  const [row] = (await c.knex('ApproverAction').where({ name: a.id })) as Any[];
  t.equal(row.passkey, statement.passkey, 'its signature is kept');
  t.equal(JSON.parse(row.passkeyStatement).withdrawal, w.id);
  t.match(
    await told(() => finishMoneyLater(here, again.ceremony, signed)),
    /CEREMONY_ENDED/,
    'and counts once'
  );
  t.match(await told(() => start('notSent')), /ALREADY_SAID/);
});

withCompany('268, later: what the page asks about', async (t, c) => {
  const { an, binh, viewer, owner } = await people(c);
  const pay = async (amount: number) => c.payment('Pay', amount);
  const paid = await pay(41);
  const inn = await c.payment('Receive', 41);
  const old = await c.payment('Pay', 41, { date: new Date('2026-01-05') });
  for (const name of [paid, inn, old]) {
    await c.decide(await c.ask(name, PAY));
    await c.post(name, PAY);
  }
  const waits = await pay(42);
  const name = await pay(40);
  const id = await c.ask(name, PAY);
  await an.decide(id);
  t.notOk((await an.read(id)).moneyLater, 'nothing was withdrawn yet');
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'change' });
  for (const page of [binh, viewer])
    t.notOk((await page.read(id)).moneyLater, 'only who can say it');
  const asked = async () => (await an.read(id)).moneyLater[0];
  const { pays, payments, ...rest } = await asked();
  t.deepEqual(rest, {
    ...{ withdrawal: json.withdrawn.number, schemaName: PAY, name },
    ...{ said: 'unknown', passkey: false, draft: 'same' },
  });
  t.deepEqual([pays.to, pays.amounts[0].amount], ['Seller', '40.00']);
  t.deepEqual(
    payments,
    [{ ...of(paid), date: DAY, amount: '41.00', party: 'Seller' }],
    `not ${waits}, a draft, nor money that came in, nor one long before`
  );
  t.equal((await owner.read(id)).moneyLater.length, 1, 'the owner too');

  await c.fyo.db.update(PAY, { name, amount: c.fyo.pesa(44) });
  const changed = await asked();
  t.deepEqual(
    [changed.draft, changed.pays.amounts[0].amount],
    ['changed', '40.00'],
    'what was withdrawn, not the draft of today'
  );
  await c.tool('discard_draft', { ...of(name) });
  t.equal((await asked()).draft, 'gone');
  await an.money(id, {
    ...{ withdrawal: json.withdrawn.number, document: of(name) },
    ...{ money: 'sentOther', payments: [of(paid)] },
  });
  const after = await asked();
  t.deepEqual(
    [after.said, after.payments.length],
    ['sentOther', 1],
    'its own stays offered'
  );
});

withCompany('268, later: two of one batch', async (t, c) => {
  const { owner } = await people(c);
  const right = await c.payment('Pay', 51);
  await c.decide(await c.ask(right, PAY));
  await c.post(right, PAY);
  const documents = [
    of(await c.payment('Pay', 52)),
    of(await c.payment('Pay', 53)),
  ];
  const { batch } = await c.tool('request_batch_approval', { documents });
  await owner.decide(batch.id);
  const { json } = await owner.withdraw(batch.id, {
    ...{ money: 'sentOther', then: 'change' },
  });
  const say = (document: Any) =>
    owner.money(batch.id, {
      ...{ withdrawal: json.withdrawn.number, document },
      ...{ money: 'sentOther', payments: [of(right)] },
    });
  t.equal((await say(documents[0])).status, 200);
  t.equal(
    (await say(documents[1])).json.details.reason,
    'NAMED_ALREADY',
    'one payment is the money of one'
  );
  const asked = (await owner.read(batch.id)).moneyLater;
  t.deepEqual(
    asked.map((x: Any) => [x.name, x.payments.length]),
    [
      [documents[0].name, 1],
      [documents[1].name, 0],
    ]
  );
});
