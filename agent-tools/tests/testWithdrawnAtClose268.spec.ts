/**
 * Issue 268, head 3: Month end names each approval that was withdrawn, and what
 * became of it. Names and amounts are made up.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { invokeAgentTool } from '../invoke';
import type { Company } from './rulesCompany359';
import { DAY, withCompany } from './rulesCompany359';
import { people } from './withdrawPeople268';

type Any = any;
const PAY = 'Payment';
const SALE = 'SalesInvoice';
const MONTH = DAY.slice(0, 7);
const FROM = `${MONTH}-01`;
const lastOf = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
const firstAfter = (day: string) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + 86_400_000)
    .toISOString()
    .slice(0, 10);
const NEXT = firstAfter(lastOf(MONTH));

const check = async (c: Company, from = FROM): Promise<Any> =>
  (
    await invokeAgentTool(c.fyo, 'get_period_close_check', {
      fromDate: from,
      toDate: lastOf(from.slice(0, 7)),
    })
  ).result;
const rows = async (c: Company, from?: string): Promise<Any[]> =>
  (await check(c, from)).withdrawnApprovals?.rows ?? [];
const row = async (c: Company, name: string, from?: string): Promise<Any> =>
  (await rows(c, from)).find((r) => r.name === name);
const set = (c: Company, schemaName: string, name: string, values: Any) =>
  c.fyo.db.update(schemaName, { name, ...values });

withCompany('268, month end: nothing withdrawn, no word', async (t, c) => {
  const { an } = await people(c);
  const name = await c.sale(100);
  await an.decide(await c.ask(name));
  const before = await check(c);
  t.notOk('withdrawnApprovals' in before);
  const id = (await an.read(await c.ask(await c.sale(50)))).id;
  await an.decide(id);
  await an.withdraw(id, { then: 'change' });
  const after = await check(c);
  t.equal(after.ready, before.ready, 'it changes nothing of ready');
  t.deepEqual(
    [after.withdrawnApprovals.count, after.withdrawnApprovals.open],
    [1, 0]
  );
  t.notOk(
    (await check(c, NEXT)).withdrawnApprovals,
    'not in the next month: no money is open'
  );
});

withCompany('268, month end: what became of a sale', async (t, c) => {
  const { an, owner } = await people(c);
  const withdrawn = async (then: 'wait' | 'change', total = 100) => {
    const name = await c.sale(total);
    const id = await c.ask(name);
    await an.decide(id);
    const { json } = await an.withdraw(id, { then });
    return { name, id, next: json.withdrawn.newRequest?.id as string };
  };
  const a = await withdrawn('wait');
  t.deepEqual(
    await row(c, a.name).then(({ withdrawn: w, ...r }) => [r, w.by]),
    [
      {
        ...{ approval: a.id, isBatch: false, action: 'submit' },
        ...{ schemaName: SALE, name: a.name, date: DAY },
        ...{ state: 'waits', request: a.next },
      },
      'An',
    ]
  );
  await an.decide(a.next);
  const yes = await row(c, a.name);
  t.deepEqual([yes.state, yes.by], ['approvedAgain', 'An']);
  await c.post(a.name);
  const posted = await row(c, a.name);
  t.deepEqual(
    [posted.state, posted.changed],
    ['posted', undefined],
    'posted as it was: nothing differs'
  );

  const b = await withdrawn('wait');
  await owner.decide(b.next, 'reject');
  t.equal((await row(c, b.name)).state, 'rejected');

  const d = await withdrawn('change');
  t.equal((await row(c, d.name)).state, 'draft', 'nobody has asked');
  await c.tool('discard_draft', { schemaName: SALE, name: d.name });
  t.equal((await row(c, d.name)).state, 'gone');
  const again = await c.sale(120);
  t.deepEqual(
    (await row(c, d.name)).instead,
    [{ schemaName: SALE, name: again }],
    'entered since: named, or somebody enters it a third time'
  );
  t.notOk((await row(c, b.name)).instead, 'only of one that is gone');
});

withCompany('268, month end: another date, amount, payee', async (t, c) => {
  const { an } = await people(c);
  const pay = async () => {
    const name = await c.payment('Pay', 40);
    const id = await c.ask(name, PAY);
    await an.decide(id);
    await an.withdraw(id, { money: 'notSent', then: 'change' });
    return name;
  };
  const [same, amount, date] = [await pay(), await pay(), await pay()];
  await set(c, PAY, amount, { amount: c.fyo.pesa(44) });
  await set(c, PAY, date, { date: new Date(`${NEXT}T12:00:00Z`) });
  t.equal((await row(c, same)).changed, undefined);
  t.deepEqual((await row(c, amount)).changed.amount, {
    ...{ from: '40.00', to: '44.00' },
  });
  t.deepEqual(
    (await row(c, date)).changed,
    { date: { from: DAY, to: NEXT } },
    'it stays on the list of the month it was approved for'
  );
  t.notOk(await row(c, date, NEXT), 'and money that was not sent is not open');
  const { money } = await row(c, same);
  t.deepEqual(money, { said: 'notSent' });
});

withCompany('268, month end: open money, every later month', async (t, c) => {
  const { an, owner } = await people(c);
  const name = await c.payment('Pay', 60);
  const id = await c.ask(name, PAY);
  await an.decide(id);
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'wait' });
  const say = (more: Any) =>
    an.money(id, {
      ...{ withdrawal: json.withdrawn.number },
      ...{ document: { schemaName: PAY, name }, ...more },
    });
  const OPEN = { said: 'unknown', isOpen: true };
  t.deepEqual((await row(c, name)).money, OPEN);
  t.equal((await row(c, name)).withdrawn.mayAnswer, 'An');
  t.deepEqual((await row(c, name, NEXT)).money, OPEN, 'the next month too');
  t.equal((await check(c, NEXT)).withdrawnApprovals.open, 1);

  await owner.decide(json.withdrawn.newRequest.id);
  await c.post(name, PAY);
  const posted = await row(c, name, NEXT);
  t.deepEqual(
    [posted.state, posted.money],
    ['posted', OPEN],
    'posting is no answer: it can have been sent twice'
  );
  await say({ money: 'notSent' });
  t.notOk(await row(c, name, NEXT), 'answered: gone from later months');
  t.deepEqual(
    (await row(c, name)).money,
    { said: 'notSent' },
    'not from its own'
  );
  await say({ money: 'sent', on: DAY });
  t.deepEqual(
    (await row(c, name)).money,
    { said: 'sent', on: DAY },
    'the books have it'
  );
  await say({ money: 'sentOther', payments: [] });
  t.deepEqual((await row(c, name, NEXT)).money, {
    ...{ said: 'sentOther', isOpen: true },
  });
});

withCompany('268, month end: sent, and entered again', async (t, c) => {
  const { an } = await people(c);
  const sent = async () => {
    const name = await c.payment('Pay', 70);
    const id = await c.ask(name, PAY);
    await an.decide(id);
    const { json } = await an.withdraw(id, {
      money: 'unknown',
      then: 'change',
    });
    const of = { schemaName: PAY, name };
    await an.money(id, {
      ...{ withdrawal: json.withdrawn.number, document: of },
      ...{ money: 'sent', on: DAY },
    });
    return of;
  };
  const [one, two] = [await sent(), await sent()];
  t.ok((await row(c, one.name)).money.isOpen, 'the books need it');
  for (const of of [one, two]) await c.tool('discard_draft', of);
  t.equal((await check(c)).withdrawnApprovals.open, 2, 'discarded: still');
  const post = async (amount: number) => {
    const name = await c.payment('Pay', amount);
    await c.decide(await c.ask(name, PAY));
    await c.post(name, PAY);
  };
  await post(71);
  t.equal((await check(c)).withdrawnApprovals.open, 2, 'another amount: no');
  await post(70);
  t.equal((await check(c)).withdrawnApprovals.open, 1, 'one stands for one');
  await post(70);
  t.equal((await check(c)).withdrawnApprovals.open, 0);
});

withCompany('268, month end: the bank line answers', async (t, c) => {
  const { an, owner } = await people(c);
  const name = await c.payment('Pay', 80);
  const id = await c.ask(name, PAY);
  await an.decide(id);
  const { json } = await an.withdraw(id, { money: 'unknown', then: 'wait' });
  await owner.decide(json.withdrawn.newRequest.id);
  await c.post(name, PAY);
  const [out] = (
    await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'credit'],
      filters: { referenceName: name },
    })
  ).filter((r: Any) => Number(r.credit) > 0) as Any[];
  const base = {
    ...{ createdBy: 'Administrator', modifiedBy: 'Administrator' },
    ...{ created: new Date(), modified: new Date() },
  };
  await c.fyo.db.insert('BankStatement', {
    ...{ name: 'ST-1', account: out.account, ...base },
  } as Any);
  const line = async (n: string, more: Any = {}) =>
    c.fyo.db.insert('BankStatementLine', {
      ...{ name: n, account: out.account, date: new Date(`${DAY}T00:00:00Z`) },
      ...{ amount: c.fyo.pesa(-80), status: 'Unreconciled', hash: n },
      ...{ statement: 'ST-1', kind: 'Gross', ...base, ...more },
    } as Any);
  await line('L-1');
  t.ok((await row(c, name)).money.isOpen, 'a line that nothing is matched to');
  await set(c, 'BankStatementLine', 'L-1', {
    ...{ status: 'Reconciled', payment: name },
  });
  t.notOk((await row(c, name)).money.isOpen, 'matched, once');
  await line('L-2');
  t.ok((await row(c, name)).money.isOpen, 'a second one like it: asked again');
});

withCompany('268, month end: withdrawn twice, and a batch', async (t, c) => {
  const { an, owner } = await people(c);
  const name = await c.sale(100);
  const id = await c.ask(name);
  await an.decide(id);
  const { json } = await an.withdraw(id, { then: 'change' });
  t.ok(json.withdrawn);
  await set(c, SALE, name, { date: new Date(`${NEXT}T12:00:00Z`) });
  const second = await c.ask(name);
  await an.decide(second);
  await an.withdraw(second, { then: 'change' });
  t.equal((await row(c, name)).approval, id, 'this month keeps its own');
  t.equal((await row(c, name, NEXT)).approval, second);
  t.equal((await rows(c, NEXT)).length, 1);

  const documents = [];
  for (const total of [11, 12, 13])
    documents.push({ schemaName: SALE, name: await c.sale(total) });
  const { batch } = await c.tool('request_batch_approval', { documents });
  await owner.decide(batch.id);
  await owner.withdraw(batch.id, { then: 'change' });
  await c.tool('discard_draft', documents[2]);
  await c.decide(await c.ask(documents[0].name));
  await c.post(documents[0].name);
  await c.ask(documents[1].name);
  const states = [];
  for (const d of documents) states.push((await row(c, d.name)).state);
  t.deepEqual(states, ['posted', 'waits', 'gone']);
});
