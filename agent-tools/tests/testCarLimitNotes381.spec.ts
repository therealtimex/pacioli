/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 381: a debit note in a later period, for a bill with a car over the
 * limit. The first answer goes on counting; the owner says what is left of the
 * price, and the note takes off no VAT that was never deducted. Synthetic.
 */
import test from 'tape';
import { company, dong, M, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

type Company = Awaited<ReturnType<typeof company>>;
const left = (bill: Any, period: string, ...prices: number[]) => ({
  bill: bill.name,
  period,
  afterNote: { left: prices.map(dong) },
});
const reason = (r: Any) => JSON.stringify(r.payload);
/** The credit the returns carry, and the calendar's. */
const credits = async (c: Company, ...periods: string[]) => {
  const cal = await c.calendar('2026-12-10');
  const of: number[] = [];
  for (const p of periods) of.push((await c.read(p)).line('43'));
  return {
    ofReturn: of,
    ofCalendar: periods.map((p) => -cal.due(p)),
    ties: cal.tie.ties as boolean,
  };
};
const back = (amount: number): [string, number][] => [
  ['2111', -amount],
  ['1331', amount],
];

test('issue 381: what a later debit note takes off', async (t) => {
  // Part of the bill given back, its price left, [25] before and after the
  // owner's answer, then the credit. The machine keeps [25] above zero.
  for (const [part, price, before, after, credit] of [
    [1, 0, 100, 140, 300],
    [0.15, 1700, 270, 300, 460],
    [0.25, 1500, 250, 290, 450],
  ]) {
    const c = await company(MONTHLY);
    const bill = await c.buy([[2000]]);
    await c.answer(bill, [2000], { filed: null });
    await c.buy([[3000, 1, '6422']], '2026-10-03');
    await c.giveBack(bill, part, '2026-10-05');
    const asked = await c.read('2026-10');
    t.equal(asked.line('25'), before, `${price}: all of the note's VAT is off`);
    const ask = asked.issue('CAR_LIMIT_NOTE_ASK');
    t.equal(Number(ask.amount) / M, Math.min(40, part * 200), 'and says so');
    t.equal((await c.read('2026-08')).line('25'), 160, 'August stays');
    const r = await c.send(left(bill, '2026-10', price));
    t.equal(r.status, 200, reason(r));
    const now = await c.read('2026-10');
    t.equal(now.line('25'), after);
    t.notOk(now.issue('CAR_LIMIT_NOTE_ASK'));
    t.equal(Number(now.issue('CAR_LIMIT_NOTE').amount) / M, after - before);
    t.equal((await c.read('2026-08')).line('25'), 160, 'and stays');
    const all = await credits(c, '2026-10', '2026-11');
    t.deepEqual(all.ofReturn, [credit, credit]);
    t.deepEqual(all.ofCalendar, all.ofReturn, 'the calendar has the same');
    t.ok(all.ties);
  }
});

test('issue 381: with the entry posted, and the car gone back', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  await c.entry(
    '2026-09-10',
    [
      ['2111', 40],
      ['1331', -40],
    ],
    [bill]
  );
  await c.buy([[3000, 1, '6422']], '2026-10-03');
  await c.giveBack(bill, 1, '2026-10-05');
  await c.send(left(bill, '2026-10', 0));
  let all = await credits(c, '2026-10', '2026-11');
  t.deepEqual(
    all.ofReturn,
    [300, 300],
    '1331 is at −40, and [22] gets it back'
  );
  t.deepEqual(all.ofCalendar, all.ofReturn);
  t.ok(all.ties);
  const named = (await c.read('2026-11')).issue('CAR_LIMIT_ENTRY_TOO_MUCH');
  t.equal(Number(named.amount) / M, 40);
  await c.entry('2026-11-10', back(40), [bill]);
  all = await credits(c, '2026-10', '2026-11');
  t.deepEqual(all.ofReturn, [300, 300], 'and the same with the entry back');
  t.deepEqual(all.ofCalendar, all.ofReturn);
  const december = await c.read('2026-12');
  t.equal(december.line('22'), 300);
  t.deepEqual(december.codes, [], 'nothing is left to say');
});

test('issue 381: part of the entry goes back', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  const [car] = (await c.read('2026-08')).ret.carLimit;
  t.equal(Number(car.toMove) / M, 40);
  await c.buy([[3000, 1, '6422']], '2026-10-03');
  await c.giveBack(bill, 0.15, '2026-10-05');
  await c.send(left(bill, '2026-10', 1700));
  const [now] = (await c.read('2026-08')).ret.carLimit;
  t.equal(Number(now.toMove) / M, 10, 'the entry is for what is left');
  t.equal(Number(now.carLimitEntry.input.lines[0].debit) / M, 10);
  t.equal(now.carLimitEntry.input.date, c.today, 'not before the note');
  await c.entry(
    '2026-10-20',
    [
      ['2111', 10],
      ['1331', -10],
    ],
    [bill]
  );
  const all = await credits(c, '2026-10', '2026-11');
  t.deepEqual(all.ofReturn, [460, 460]);
  t.deepEqual(all.ofCalendar, all.ofReturn);
  t.ok(all.ties);
});

test('issue 381: two debit notes, and one that changes', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  await c.buy([[3000, 1, '6422']], '2026-10-03');
  await c.buy([[3000, 1, '6422']], '2026-11-03');
  await c.giveBack(bill, 0.15, '2026-10-05');
  await c.send(left(bill, '2026-10', 1700));
  await c.giveBack(bill, 0.1, '2026-11-05');
  const asked = await c.read('2026-11');
  t.equal(Number(asked.issue('CAR_LIMIT_NOTE_ASK').amount) / M, 10);
  await c.send(left(bill, '2026-11', 1500));
  t.equal((await c.read('2026-11')).line('25'), 290);
  t.equal((await c.read('2026-10')).line('25'), 300, 'October stays');
  // A second note in October: October is asked again, and what stands on it.
  await c.giveBack(bill, 0.05, '2026-10-20');
  const october = await c.read('2026-10');
  t.equal(october.line('25'), 260);
  t.ok(october.issue('CAR_LIMIT_NOTE_ASK'));
  t.ok((await c.read('2026-11')).issue('CAR_LIMIT_NOTE_ASK'));
  await c.send(left(bill, '2026-10', 1600));
  t.equal((await c.read('2026-10')).line('25'), 300);
  t.notOk((await c.read('2026-11')).issue('CAR_LIMIT_NOTE_ASK'), 'all is back');
});

test('issue 381: an answer after the debit note, and what is refused', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.buy([[3000, 1, '6422']], '2026-10-03');
  await c.giveBack(bill, 0.15, '2026-10-05');
  t.notOk((await c.read('2026-10')).issue('CAR_LIMIT_NOTE_ASK'), 'no answer');
  const early = await c.send(left(bill, '2026-10', 1700));
  t.match(reason(early), /There is no answer about/);
  await c.answer(bill, [2000], { filed: null });
  t.equal((await c.read('2026-08')).line('25'), 160);
  t.ok((await c.read('2026-10')).issue('CAR_LIMIT_NOTE_ASK'));
  for (const [what, words] of [
    [left(bill, '2026-10', 1600), /takes 300000000(\.00)? before VAT off/],
    [left(bill, '2026-10', 2100), /can't be more than before the debit note/],
    [left(bill, '2026-10', 1700, 1), /give what is left of each/],
    [left(bill, '2026-09', 1700), /There is no debit note for/],
  ] as [Any, RegExp][]) {
    const r = await c.send(what);
    t.notEqual(r.status, 200);
    t.match(reason(r), words);
  }
  t.equal((await c.send(left(bill, '2026-10', 1700))).status, 200);
  t.equal((await c.read('2026-10')).line('25'), 300);
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
