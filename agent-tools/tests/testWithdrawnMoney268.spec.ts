/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
/**
 * Issue 268: whether the books have money that was sent: by the day it left,
 * or because a person says so. Never next month's rent, never one for two. And
 * what the next approver reads of every withdrawal of a payment, not the last
 * one alone. Names and amounts are made up.
 */
import { invokeAgentTool } from '../invoke';
import { withdrawnAtClose } from '../withdrawnAtClose';
import type { Company } from './rulesCompany359';
import { DAY, withCompany } from './rulesCompany359';
import { people } from './withdrawPeople268';

type Any = any;
const PAY = 'Payment';
const ENTRY = 'JournalEntry';
const of = (name: string, schemaName = PAY) => ({ schemaName, name });
/** DAY is in March 2026. */
const MARCH: [string, string] = ['2026-03-01', '2026-03-31'];
const APRIL: [string, string] = ['2026-04-01', '2026-04-30'];

async function kit(c: Company) {
  const { owner } = await people(c);
  const pay = (amount: number, date = DAY) =>
    c.payment('Pay', amount, { date: new Date(date) });
  const ask = (name: string, type = PAY) => c.ask(name, type);
  /** Asked for, approved and withdrawn. */
  const off = async (name: string, money = 'unknown', type = PAY) => {
    const id = await ask(name, type);
    await owner.decide(id);
    const { json } = await owner.withdraw(id, { money, then: 'change' });
    return { id, name, type, number: json.withdrawn.number as string };
  };
  type Off = Awaited<ReturnType<typeof off>>;
  const say = async (w: Off, more: Any) => {
    const { status, json } = await owner.money(w.id, {
      ...{ withdrawal: w.number, document: of(w.name, w.type), ...more },
    });
    if (status !== 200) throw new Error(JSON.stringify(json));
  };
  const post = async (name: string, type = PAY) => {
    await owner.decide(await ask(name, type));
    await c.post(name, type);
    return name;
  };
  const open = async (
    period: [string, string] = MARCH,
    name?: string
  ): Promise<Any[]> =>
    ((await withdrawnAtClose(c.fyo, ...period, 100))?.rows ?? []).filter(
      (r) => r.money?.isOpen && (!name || r.name === name)
    );
  const discard = (name: string) => c.tool('discard_draft', of(name));
  const told = async (name: string): Promise<Any[]> =>
    (await owner.read(await ask(name))).afterWithdrawal[0].money;
  const page = async (w: Off): Promise<Any> =>
    (await owner.read(w.id)).moneyLater[0];
  return { owner, pay, ask, off, say, post, open, discard, told, page };
}

withCompany('268, books: next month’s rent is none', async (t, c) => {
  const k = await kit(c);
  const w = await k.off(await k.pay(500));
  await k.say(w, { money: 'sent', on: '2026-03-04' });
  await k.discard(w.name);
  const april = await k.post(await k.pay(500, '2026-04-02'));
  for (const period of [MARCH, APRIL]) {
    const [row] = await k.open(period);
    t.deepEqual(
      [row?.name, row?.money.on, row?.money.otherDay],
      [w.name, '2026-03-04', [{ ...of(april), date: '2026-04-02' }]],
      'still missing; the other one is asked about'
    );
    t.notOk(row?.instead, 'and named once');
  }
  for (const day of ['20', '06', '15', '12', '09'])
    await k.post(await k.pay(500, `2026-04-${day}`));
  t.deepEqual(
    (await k.page(w)).otherDay.map((p: Any) => p.date.slice(-2)),
    ['02', '06', '09', '12', '15'],
    'the nearest five, not every rent since'
  );
  const right = await k.post(await k.pay(500, '2026-03-04'));
  t.deepEqual(await k.open(), [], 'with its own day it is there');
  t.deepEqual((await k.page(w)).inBooks, [of(right)]);
});

withCompany('268, books: the old draft still lies there', async (t, c) => {
  const k = await kit(c);
  const w = await k.off(await k.pay(90));
  await k.say(w, { money: 'sent', on: '2026-03-05' });
  await k.owner.decide(await k.ask(w.name), 'reject');
  const right = await k.post(await k.pay(90, '2026-03-05'));
  t.deepEqual(await k.open(), [], 'the books have it');
  const { draft, inBooks } = await k.page(w);
  t.deepEqual([draft, inBooks], ['same', [of(right)]], 'the draft is spare');
  // Asked for once more, with another day: the same money all the same.
  await c.fyo.db.update(PAY, { name: w.name, date: new Date('2026-03-06') });
  const [said] = await k.told(w.name);
  t.deepEqual(
    [said.said, said.inBooks],
    ['sent', [right]],
    'asked for again: the next approver reads that it is there'
  );
});

withCompany('268, books: a person names one of another day', async (t, c) => {
  const k = await kit(c);
  const w = await k.off(await k.pay(80));
  await k.say(w, { money: 'sent', on: '2026-02-27' });
  t.equal((await k.told(w.name))[0].dated, DAY, 'not the day it left');
  await k.post(w.name);
  const [row] = await k.open();
  t.deepEqual(
    row?.money.otherDay,
    [{ ...of(w.name), date: DAY }],
    'posted for another day: asked, not passed over'
  );
  t.deepEqual((await k.page(w)).otherDay, row?.money.otherDay);
  const it = { money: 'sent', on: '2026-02-27' };
  const other = await k.post(await k.pay(81));
  await k.say(w, { ...it, payments: [of(other)] });
  t.equal((await k.open()).length, 1, 'another amount isn’t it');
  await k.say(w, { ...it, payments: [of(w.name)] });
  t.deepEqual(await k.open(), []);
  // It is this money, but the books still have it on the wrong day.
  const wrong = [{ ...of(w.name), date: DAY }];
  t.deepEqual((await k.page(w)).wrongDay, wrong, 'the page keeps saying so');
  const rows = async (period: [string, string]): Promise<Any[]> =>
    (await withdrawnAtClose(c.fyo, ...period, 100))?.rows ?? [];
  for (const period of [['2026-02-01', '2026-02-28'], MARCH] as const)
    t.deepEqual(
      (await rows([...period])).map((r) => r.money.wrongDay),
      [wrong],
      'and the month that has it, and the one that lacks it'
    );
  t.deepEqual(await rows(APRIL), [], 'no later one');

  // The draft itself, but posted with another amount than what was sent.
  const less = await k.off(await k.pay(84));
  await k.say(less, { money: 'sent', on: DAY });
  await c.fyo.db.update(PAY, { name: less.name, amount: c.fyo.pesa(83) });
  c.fyo.doc.removeFromCache(PAY, less.name);
  await k.post(less.name);
  const [still] = await k.open(MARCH, less.name);
  t.deepEqual(
    [still?.state, still?.money.otherDay],
    ['posted', undefined],
    'posted on that day, but the books lack what was sent'
  );
  await k.say(less, { money: 'notSent' });

  // Dated in April, sent in March: March lacks it.
  const next = await k.off(await k.pay(82, '2026-04-02'));
  await k.say(next, { money: 'sent', on: '2026-03-30' });
  t.equal((await k.open(MARCH, next.name)).length, 1);
  t.equal((await k.open(APRIL, next.name)).length, 1);
});

withCompany('268, books: one payment for one', async (t, c) => {
  const k = await kit(c);
  const x = await k.off(await k.pay(100), 'sentOther');
  const y = await k.off(await k.pay(60));
  await k.say(y, { money: 'sent', on: DAY });
  for (const { name } of [x, y]) await k.discard(name);
  const z = await k.post(await k.pay(60));
  t.deepEqual(
    (await k.open()).map((r) => r.name),
    [x.name],
    'as sent: it is there'
  );
  await k.say(x, { money: 'sentOther', payments: [of(z)] });
  t.deepEqual(
    (await k.open()).map((r) => r.name),
    [y.name],
    'named for the other one, it isn’t this one any more'
  );
});

withCompany('268, books: all that was said of a payment', async (t, c) => {
  const k = await kit(c);
  for (const [first, more] of [
    ['unknown', { money: 'sent', on: DAY }],
    ['notSent', { money: 'sentOther', payments: [] }],
  ] as const) {
    const name = await k.pay(60);
    const one = await k.off(name, first);
    const two = await k.off(name, 'notSent');
    const id = await k.ask(name);
    const quiet = (await k.owner.read(id)).afterWithdrawal[0];
    t.notOk(quiet.money, 'not sent, said last: no warning');
    await k.say(one, more);
    const [said] = (await k.owner.read(id)).afterWithdrawal;
    t.deepEqual(
      [said.approval, said.money],
      [
        two.id,
        [
          {
            ...{ name, said: more.money, earlier: one.id },
            ...('on' in more ? { on: more.on } : {}),
          },
        ],
      ],
      'the first one left after all: said to who approves the third'
    );
    await k.owner.decide(id, 'reject');
  }
  const name = await k.pay(61);
  const one = await k.off(name);
  await k.say(one, { money: 'sent', on: DAY });
  await k.off(name);
  t.deepEqual(
    (await k.told(name)).map((m) => [m.said, m.earlier]),
    [
      ['unknown', undefined],
      ['sent', one.id],
    ],
    'what is known stands beside what isn’t'
  );
  await c.fyo.db.update(PAY, { name, amount: c.fyo.pesa(50) });
  const [, sent] = await k.told(name);
  t.ok(sent.changed, 'another amount now: not “approve it for the books”');
});

withCompany('268, books: entered twice, one withdrawn', async (t, c) => {
  const k = await kit(c);
  const first = await k.post(await k.pay(500));
  const w = await k.off(await k.pay(500));
  await k.say(w, { money: 'sent', on: DAY });
  const it = [{ ...of(first), date: DAY }];
  t.deepEqual(
    (await k.open()).map((r) => r.money.otherDay),
    [it],
    'the first one can be it: asked, not taken for it'
  );
  t.deepEqual((await k.page(w)).otherDay, it);
  const again = await k.ask(w.name);
  const [told] = (await k.owner.read(again)).afterWithdrawal[0].money;
  t.deepEqual(told.otherDay, it, 'who approves the second reads of the first');
  const agent = await invokeAgentTool(c.fyo, 'get_approval', { id: again });
  t.ok(JSON.stringify(agent).includes('otherDay'), 'and so does the agent');
  await k.owner.decide(again, 'reject');
  await k.say(w, { money: 'sent', on: DAY, payments: [of(first)] });
  t.deepEqual(await k.open(), [], 'the person says that it is');
  t.notOk((await k.page(w)).wrongDay, 'on the right day');

  // Both were sent: the second is entered, and the question ends.
  const both = await k.post(await k.pay(510));
  const x = await k.off(await k.pay(510));
  await k.say(x, { money: 'sent', on: DAY });
  t.equal((await k.open(MARCH, x.name))[0]?.money.otherDay[0].name, both);
  await k.post(x.name);
  t.deepEqual(await k.open(MARCH, x.name), [], 'its own payment settles it');
});

withCompany('268, books: wages of each week are none', async (t, c) => {
  const k = await kit(c);
  for (const day of ['03', '10', '17', '20'])
    await k.post(await k.pay(300, `2026-03-${day}`));
  const w = await k.off(await k.pay(300, '2026-03-24'));
  await k.say(w, { money: 'sent', on: '2026-03-24' });
  t.deepEqual(
    (await k.open())[0].money.otherDay.map((p: Any) => p.date),
    ['2026-03-20'],
    'of those from before, only one that is near'
  );
  await k.say(w, { money: 'sent', on: '2026-03-27' });
  t.notOk((await k.open())[0].money.otherDay, 'a week before: not asked');
});

withCompany('268, books: an entry by its line on the account', async (t, c) => {
  const k = await kit(c);
  const cash = await c.leaf({ accountType: 'Cash' });
  const cost = await c.leaf({ rootType: 'Expense' });
  const entry = async (amount: number, date = DAY) => {
    const { fyo } = c;
    const [none, all] = [fyo.pesa(0), fyo.pesa(amount)];
    const doc = fyo.doc.getNewDoc(ENTRY, {
      // As text: a Date of it is the day before, west of UTC.
      ...{ entryType: 'Journal Entry', date },
      accounts: [
        { account: cost, debit: all, credit: none },
        { account: cash, debit: none, credit: all },
      ],
    });
    await doc.sync();
    return doc.name!;
  };
  const first = await k.post(await entry(45), ENTRY);
  await k.post(await entry(46), ENTRY);
  const w = await k.off(await entry(45), 'unknown', ENTRY);
  await k.say(w, { money: 'sent', on: DAY });
  t.deepEqual(
    (await k.page(w)).otherDay,
    [{ ...of(first, ENTRY), date: DAY }],
    'the same amount from the same account'
  );
  await c.tool('discard_draft', of(w.name, ENTRY));
  const [row] = await k.open();
  t.notOk(row.instead, 'nothing was entered since');
  t.notOk((await k.page(w)).entered, 'nothing entered since');
  await entry(46);
  const right = await entry(45);
  t.deepEqual((await k.page(w)).entered, [of(right, ENTRY)], 'not posted yet');
  await k.post(right, ENTRY);
  t.deepEqual(await k.open(), [], 'entered since, for its day: it is there');
  t.deepEqual((await k.page(w)).inBooks, [of(right, ENTRY)]);
});

withCompany('268, books: entered again, not posted yet', async (t, c) => {
  const k = await kit(c);
  const w = await k.off(await k.pay(66));
  await k.say(w, { money: 'sent', on: '2026-02-27' });
  await k.discard(w.name);
  const entered = async () => (await k.page(w)).entered;
  await k.pay(67);
  await k.off(await k.pay(66));
  t.notOk(await entered(), 'another amount, and one withdrawn itself');
  const next = await k.pay(66, '2026-02-27');
  t.deepEqual(await entered(), [of(next)], 'a draft');
  const request = await k.ask(next);
  t.deepEqual(await entered(), [of(next)], 'it waits for an approval');
  await k.say(w, { money: 'notSent' });
  t.notOk(await entered(), 'not sent: nothing has to be entered');
  await k.say(w, { money: 'sent', on: '2026-02-27' });
  await k.owner.decide(request);
  await c.post(next, PAY);
  const { inBooks, entered: none } = await k.page(w);
  t.deepEqual([inBooks, none], [[of(next)], undefined], 'posted: it is there');
  const { approval } = await c.request(next, PAY, { action: 'cancel' });
  await k.owner.decide(approval.id);
  await c.tool('cancel_document', of(next));
  t.notOk(await entered(), 'cancelled: it can’t be approved any more');
});

withCompany('268, books: not missing before it left', async (t, c) => {
  const k = await kit(c);
  const w = await k.off(await k.pay(91, '2026-03-30'));
  await k.say(w, { money: 'sent', on: '2026-04-02' });
  t.deepEqual(await k.open(MARCH), [], 'March lacks nothing');
  t.equal((await k.open(APRIL)).length, 1, 'April does');
  t.equal((await k.page(w)).dated, '2026-03-30', 'the draft has another day');
});

withCompany('268, books: what isn’t entered for it since', async (t, c) => {
  const k = await kit(c);
  await k.pay(66, '2026-02-27');
  const w = await k.off(await k.pay(66));
  await k.say(w, { money: 'sent', on: '2026-02-27' });
  await k.discard(w.name);
  const page = () => k.page(w);
  t.notOk((await page()).entered, 'one that was there before it');
  const bank = await c.leaf({ accountType: 'Bank' });
  await c.payment('Pay', 66, { account: bank });
  t.notOk((await page()).entered, 'one from another account');
  const other = await k.post(await k.pay(66, '2026-03-20'));
  const { entered, otherDay } = await page();
  t.deepEqual(
    [entered, otherDay?.[0].name],
    [undefined, other],
    'a posted one of another day is asked about, not entered and waiting'
  );
  const next = await k.pay(66, '2026-02-27');
  t.deepEqual((await page()).entered, [of(next)], 'the control');
});

withCompany('268, books: “yes” for one entered twice', async (t, c) => {
  const k = await kit(c);
  const first = await k.post(await k.pay(500));
  const id = await k.ask(await k.pay(500));
  await k.owner.decide(id);
  const offer = (await k.owner.read(id)).withdraw;
  t.deepEqual(offer.documents[0].asMuch, [{ ...of(first), date: DAY }]);
  const no = await k.owner.withdraw(id, { money: 'sent', then: 'change' });
  t.equal(no.json.details.reason, 'MONEY_SENT');
  t.match(String(no.json.error), /can't be withdrawn\. It stays approved and/);
  t.ok(
    no.json.error.includes(`the books already have as much: ${first} (${DAY})`),
    'it names the payment that the books have'
  );
  const single = await k.ask(await k.pay(501));
  await k.owner.decide(single);
  t.notOk((await k.owner.read(single)).withdraw.documents[0].asMuch);
  const plain = await k.owner.withdraw(single, { money: 'sent', then: 'wait' });
  t.notOk(/already have/.test(plain.json.error), 'and else says nothing of it');
});

withCompany(
  '268, books: cancelled for its day, entered again',
  async (t, c) => {
    const k = await kit(c);
    const ON = '2026-02-27';
    const cancel = async (name: string) => {
      const { approval } = await c.request(name, PAY, { action: 'cancel' });
      await k.owner.decide(approval.id);
      await c.tool('cancel_document', of(name));
    };
    const w = await k.off(await k.pay(66));
    await k.say(w, { money: 'sent', on: ON });
    await k.post(w.name);
    await k.say(w, { money: 'sent', on: ON, payments: [of(w.name)] });
    const quiet = await k.owner.read(await k.ask(await k.pay(5)));
    t.notOk(quiet.withdrawnNearby, 'in the books: nobody has to be told');
    await cancel(w.name);
    t.equal((await k.page(w)).draft, 'cancelled', 'not “posted otherwise”');
    const again = await k.pay(66, ON);
    const request = await k.ask(again);
    const read = await k.owner.read(request);
    t.deepEqual(
      read.withdrawnNearby?.map((n: Any) => [n.name, n.money, n.on]),
      [[w.name, 'sent', ON]],
      'who approves the new one reads that the money has left'
    );
    t.notOk(read.afterWithdrawal, 'and the old withdrawal binds nobody');
    await k.owner.decide(request);
    await c.post(again, PAY);
    t.deepEqual(await k.open(), []);
    const later = await k.owner.read(await k.ask(await k.pay(6)));
    t.notOk(later.withdrawnNearby, 'the books have it: silent again');

    // Settled by another payment, and the draft posted and cancelled since.
    const x = await k.off(await k.pay(70), 'sentOther');
    const other = await k.post(await k.pay(71));
    await k.say(x, { money: 'sentOther', payments: [of(other)] });
    await k.post(x.name);
    await cancel(x.name);
    const last = await k.owner.read(await k.ask(await k.pay(7)));
    t.notOk(last.withdrawnNearby, 'nothing of it is open');
  }
);
