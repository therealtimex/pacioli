/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293, part 2: an answer never takes a bill, or cash the books show,
 * off a list without a word in the same period; and the notice before a
 * payment goes by the same rule. Synthetic company (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { answerPurchasePayment } from '../answerPurchasePayment';
import { costNotByBank, vatNotByBank, withCashCost } from '../notByBank';
import { deduction, kit, YEAR } from './notByBankKit';
import { Any, closeAll, make, PI } from './vatCompany287';

pinClock('2026-12-31T09:00:00+07:00');
const owner = {
  approverId: 'Chủ Thử',
  approverKind: 'human' as const,
  credential: 'owner',
};
const DAY = '2026-08-05';
const JE = 'JournalEntry';

async function company() {
  const c = await make(null, deduction, false);
  await c.write('update_accounting_settings', { enablePartialPayment: true });
  const k = kit(c);
  const other = async (b: string, date: string, amount: number) =>
    k.entry(date, [
      {
        account: c.acc('331'),
        party: (await c.doc(PI, b)).party,
        debit: String(amount),
        against: k.against(b),
      },
      { account: c.acc('3388'), credit: String(amount) },
    ]);
  const pays = (b: string, by: string, answer: string, day?: string) =>
    answerPurchasePayment(c.fyo, {
      ...owner,
      about: 'payment',
      answer,
      payment: { schemaName: JE, name: by },
      bills: [{ invoice: b, day: DAY }],
      ...(day ? { day, papers: 'Biên bản 7' } : {}),
    } as Any);
  const due = (b: string, dueDate: string) =>
    answerPurchasePayment(c.fyo, {
      ...owner,
      about: 'dueDate',
      answer: 'agreed',
      papers: 'HĐ 12',
      inWriting: true,
      bills: [{ invoice: b, day: DAY, dueDate }],
    } as Any);
  const said = (rows: Any[] | undefined, b: string) =>
    (rows ?? [])
      .filter((r) => r.bill === b)
      .map((r) =>
        r.about === 'restInCash'
          ? [r.about, r.amount, r.paidOn, r.payment.name, ...r.settled].join(
              ' '
            )
          : [r.about, r.answer].join(' ')
      );
  const named = async (period: string, b: string) =>
    said((await vatNotByBank(c.fyo, period, '2026-12-31'))!.answered, b);
  const costs = async (b: string) =>
    said((await costNotByBank(c.fyo, [YEAR], '2026-12-31'))[0]!.answered, b);
  return { c, k, other, pays, due, named, costs };
}

test('293: cash after a set-off is named, with its amount', async (t) => {
  const { c, k, other, pays, named, costs } = await company();
  const b = await k.bill(await k.supplier(), 8e6, DAY, {
    dueDate: '2026-10-20',
  });
  const by = await other(b, '2026-08-10', 4.8e6);
  const cash = await k.pay(b, 4e6, '2026-09-05');
  const listed = ['off 4000000 363636 paidInCash 2026-09-05'];
  t.same(
    [await k.vat('2026-09', [b]), await named('2026-09', b)],
    [listed, []],
    'without an answer'
  );
  await pays(b, by, 'setOffGoods', '2026-08-10');
  const rest = `restInCash 4000000 2026-09-05 ${cash} ${b}`;
  t.same(
    [await k.vat('2026-09', [b]), (await named('2026-09', b)).includes(rest)],
    [[], true],
    'September: off the list, and named with its amount'
  );
  t.ok((await named('2026-08', b)).includes('payment setOffGoods'), 'August');
  t.same(await named('2026-10', b), [], 'a month it doesn’t change');
  t.same(await k.cost(YEAR, [b]), [], 'beside the costs');
  t.same((await costs(b)).sort(), ['payment setOffGoods', rest].sort());
  const [row] = (await vatNotByBank(c.fyo, '2026-09'))!.answered!.filter(
    (r) => r.about === 'restInCash'
  );
  t.same([row.by, row.answer], ['Chủ Thử', 'setOffGoods'], 'whose answer');

  await pays(b, by, 'undone');
  t.same(
    [await k.vat('2026-09', [b]), await named('2026-09', b)],
    [listed, []],
    'taken back: as before'
  );
  await pays(b, by, 'employee', '2026-08-10');
  t.same(
    await k.vat('2026-09', [b]),
    listed,
    'an employee’s payment allows no cash'
  );
});

test('293: cash paid before the set-off stays on the list', async (t) => {
  const { k, other, pays, named } = await company();
  /** Cash on 20 August; the entry's day, and the one the papers have. */
  const rows = async (entered: string, signed: string) => {
    const b = await k.bill(await k.supplier(), 8e6, DAY, {
      dueDate: '2026-10-20',
    });
    await k.pay(b, 4e6, '2026-08-20');
    await pays(b, await other(b, entered, 4.8e6), 'setOffGoods', signed);
    const said = (await named('2026-08', b)).some((r) => r.startsWith('rest'));
    return [await k.vat('2026-08', [b]), said];
  };
  const listed = [['off 4000000 363636 paidInCash 2026-08-20'], false];
  t.same(await rows('2026-10-10', '2026-10-10'), listed, 'set off later');
  t.same(await rows('2026-08-21', '2026-08-21'), listed, 'a day later');
  t.same(await rows('2026-08-20', '2026-08-20'), [[], true], 'the same day');
  t.same(await rows('2026-08-10', '2026-09-30'), [[], true], 'signed later');
  t.same(await rows('2026-09-30', '2026-08-10'), [[], true], 'entered later');
});

test('293: another bill of the supplier and day', async (t) => {
  const { k, other, pays, named, costs } = await company();
  const party = await k.supplier();
  const due = { dueDate: '2026-10-20' };
  const a = await k.bill(party, 5e6, DAY, due);
  const b = await k.bill(party, 3e6, DAY, due);
  const by = await other(a, '2026-08-20', 5.5e6);
  const cash = await k.pay(b, 3.3e6, '2026-08-21');
  t.same(await k.vat('2026-08', [b]), [
    'off 3300000 300000 paidInCash 2026-08-21',
  ]);
  await pays(a, by, 'thirdParty', '2026-08-20');
  const rest = [`restInCash 3300000 2026-08-21 ${cash} ${a}`];
  t.same(
    [await k.vat('2026-08', [b]), await named('2026-08', b), await costs(b)],
    [[], rest, rest],
    'named by its own number, with the bill that was settled'
  );
});

test('293: the answer that allows cash stands above it, in its month too', async (t) => {
  const { c, k, other, pays, costs } = await company();
  const party = await k.supplier();
  const due = { dueDate: '2026-10-20' };
  const cashFirst = await k.bill(party, 1e6, DAY, due);
  const settled = await k.bill(party, 5e6, DAY, due);
  const more = await k.bill(party, 1e6, DAY, due);
  const elsewhere = await k.bill(await k.supplier(), 5e6, DAY, due);
  const by = await other(settled, '2026-08-20', 5.5e6);
  const its = await other(elsewhere, '2026-09-10', 5.5e6);
  await k.pay(cashFirst, 1.1e6, '2026-09-05');
  await k.pay(more, 1.1e6, '2026-09-06');
  await pays(settled, by, 'setOffGoods', '2026-08-20');
  await pays(elsewhere, its, 'bank');
  const all = async (period: string) =>
    (await vatNotByBank(c.fyo, period, '2026-12-31'))!.answered!.map((r) => [
      r.bill,
      r.about,
      r.payment!.name === by,
    ]);
  const three = [
    [settled, 'payment', true],
    [cashFirst, 'restInCash', false],
    [more, 'restInCash', false],
  ];
  t.same(
    await all('2026-09'),
    [...three, [elsewhere, 'payment', false]],
    'September: the answer of August, then the cash it allows'
  );
  t.same(await all('2026-08'), [three[0]], 'August: the answer alone');
  t.same(await costs(settled), ['payment setOffGoods'], 'the year: once');
});

test('293: an answer “cash” keeps its line beside the cash it is', async (t) => {
  const { c, k, other, pays, named, costs } = await company();
  const b = await k.bill(await k.supplier(), 8e6, DAY, {
    dueDate: '2026-10-20',
  });
  const set = await other(b, '2026-08-10', 4.8e6);
  const cash = await other(b, '2026-09-05', 4e6);
  const byDelegate = (answer: string) =>
    answerPurchasePayment(c.fyo, {
      approverId: 'Trợ lý Delegate',
      approverKind: 'delegate',
      credential: 'delegate',
      about: 'payment',
      answer,
      payment: { schemaName: JE, name: cash },
      bills: [{ invoice: b, day: DAY }],
    } as Any);
  await byDelegate('cash');
  const listed = ['off 4000000 363636 paidInCash 2026-09-05'];
  t.same(
    [await k.vat('2026-09', [b]), await named('2026-09', b)],
    [listed, ['payment cash']]
  );
  await pays(b, set, 'setOffGoods', '2026-08-10');
  const lines = [
    'payment setOffGoods',
    `restInCash 4000000 2026-09-05 ${cash} ${b}`,
    'payment cash',
  ];
  t.same(
    [await k.vat('2026-09', [b]), await named('2026-09', b), await costs(b)],
    [[], lines, lines],
    'the set-off, the cash, and who said that it was cash'
  );
  const own = (await vatNotByBank(c.fyo, '2026-09'))!.answered!.find(
    (r) => r.answer === 'cash'
  )!;
  t.same(
    [own.by, own.kind, own.payment!.name, String(own.amount)],
    ['Trợ lý Delegate', 'delegate', cash, '4000000']
  );
  await byDelegate('undone');
  t.notOk((await named('2026-09', b)).includes('payment cash'), 'taken back');
});

test('293: which rest may be cash', async (t) => {
  const { k, other, pays, named } = await company();
  /** A bill of `net`, `settled` set off in August, the rest in cash. */
  const rest = async (
    net: number,
    settled: number,
    cashOn: string,
    more: { due?: string; note?: string } = {}
  ) => {
    const b = await k.bill(await k.supplier(), net, DAY, {
      dueDate: more.due ?? '2026-10-20',
      ...(more.note ? k.five(net / 5) : {}),
    });
    const by = await other(b, '2026-08-10', settled);
    if (more.note) await k.note(b, more.note);
    const cash = net * 1.1 * (more.note ? 0.8 : 1) - settled;
    await k.pay(b, cash, cashOn);
    await pays(b, by, 'setOffDebt', '2026-08-10');
    return { rows: await k.vat(cashOn.slice(0, 7), [b]), b };
  };
  t.equal((await rest(1e7, 6e6, '2026-08-20')).rows.length, 1, '5,000,000: no');
  t.same((await rest(1e7, 6e6 + 1, '2026-08-20')).rows, [], '4,999,999: yes');
  t.same(
    (await rest(1e7, 6e6, '2026-08-20', { note: '2026-08-15' })).rows,
    [],
    'a debit note is no rest'
  );
  t.same(
    (await rest(1e7, 5e6, '2026-08-20', { note: '2026-08-20' })).rows,
    [],
    'one of the same day'
  );
  const noted = await rest(1e7, 5e6, '2026-08-20', { note: '2026-11-10' });
  t.same(
    [noted.rows, await named('2026-08', noted.b)],
    [['off 3800000 345455 paidInCash 2026-08-20'], ['payment setOffDebt']],
    'one after the cash: 6,000,000 was left that day'
  );
  t.same((await rest(8e6, 4.8e6, '2026-10-31')).rows, [], 'the due month');
  const later = await rest(8e6, 4.8e6, '2026-11-02');
  t.same(
    [await k.vat('2026-10', [later.b]), await named('2026-11', later.b)],
    [['off 4000000 363636 pastDue 2026-10-20'], []],
    'a later month: its VAT came off when it was due'
  );
});

test('293: a due date by contract, in the months it empties', async (t) => {
  const { c, k, due, named, other, pays } = await company();
  const b = await k.bill(await k.supplier(), 5e6, DAY, {
    dueDate: '2026-09-10',
  });
  await due(b, '2026-11-10');
  t.same(
    [await k.vat('2026-09', [b]), await named('2026-09', b)],
    [[], ['dueDate agreed']],
    'the month of the bill’s old date'
  );
  t.same(await named('2026-10', b), [], 'a month between');
  const undated = await k.bill(await k.supplier(), 5e6, DAY);
  await c.fyo.db.update(PI, { name: undated, dueDate: null });
  await k.pay(undated, 5.5e6, '2026-09-20');
  t.same(await k.vat('2026-09', [undated]), [
    'check 5500000 500000 noDueDate 2026-09-20',
  ]);
  await due(undated, '2026-08-31');
  t.same(
    [await k.vat('2026-09', [undated]), await named('2026-09', undated)],
    [[], ['dueDate agreed']],
    'the month of the cash, neither its day nor its due date'
  );
  // Paid from 3388 in November, and by the answer before it was due.
  const early = await k.bill(await k.supplier(), 5e6, DAY, {
    dueDate: '2026-10-20',
  });
  const by = await other(early, '2026-11-10', 5.5e6);
  t.equal((await k.vat('2026-10', [early])).length, 1, 'past due');
  await pays(early, by, 'setOffGoods', '2026-09-15');
  t.same(
    [await k.vat('2026-10', [early]), await named('2026-10', early)],
    [[], ['payment setOffGoods']],
    'the month it was due, between the two days'
  );
});

test('293: before the payment as after it', async (t) => {
  const { c, k, other, pays } = await company();
  const b = await k.bill(await k.supplier(), 8e6, DAY, {
    dueDate: '2026-12-31',
  });
  const by = await other(b, '2026-08-20', 4.8e6);
  const warned = async (name: string) =>
    (await withCashCost(c.fyo, { schemaName: 'Payment', name })).cashCost?.vat;
  const draft = await k.pays(b, 4e6, '2026-12-31');
  t.equal(await warned(draft), '363636', 'without an answer');
  await pays(b, by, 'setOffGoods', '2026-08-20');
  t.equal(await warned(draft), undefined, 'a rest that may be cash');
  await k.submit('Payment', draft);
  t.same(await k.vat('2026-12', [b]), [], 'and no list names it');

  const first = await k.bill(await k.supplier(), 8e6, DAY, {
    dueDate: '2026-12-31',
  });
  const set = await other(first, '2026-12-20', 4.8e6);
  await pays(first, set, 'setOffGoods', '2026-12-20');
  t.equal(
    await warned(await k.pays(first, 4e6, '2026-12-19')),
    '363636',
    'dated before the set-off: still said'
  );

  const back = await k.bill(await k.supplier(), 1e7, DAY, {
    dueDate: '2026-12-31',
    ...k.five(2e6),
  });
  const half = await other(back, '2026-08-10', 5e6);
  await pays(back, half, 'setOffGoods', '2026-08-10');
  const early = await k.pays(back, 3.8e6, '2026-08-20');
  t.equal(await warned(early), '345455', '6,000,000 is left');
  await k.note(back, '2026-11-10');
  t.equal(await warned(early), '345455', 'goods sent back since: still said');

  const past = await k.bill(await k.supplier(), 8e6, DAY, {
    dueDate: '2026-11-20',
  });
  const its = await other(past, '2026-08-20', 4.8e6);
  await pays(past, its, 'setOffGoods', '2026-08-20');
  t.equal(
    await warned(await k.pays(past, 4e6, '2026-12-31')),
    '363636',
    'after the month it was due: still said'
  );
});

test('close', async () => await closeAll());
