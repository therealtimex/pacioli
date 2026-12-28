/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: what the VAT return's page gets to ask the owner about a car, and
 * that the figure it shows before saving is the one the server saves. All
 * data is synthetic (shared rule 9).
 */
import test from 'tape';
import * as ui from '../../ui/src/lib/carLimit';
import { carLimitPage } from '../carLimitPage';
import { company, dong, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

type C = Awaited<ReturnType<typeof company>>;
const pageOf = async (c: C, period: string) => {
  const { ret } = await c.read(period);
  return JSON.parse(
    JSON.stringify(await carLimitPage(c.fyo, period, ret))
  ) as ui.CarLimitPage | null;
};

test('issue 381 page: nothing without a bill over the limit', async (t) => {
  const c = await company(MONTHLY);
  await c.buy([[1600]]);
  t.equal(await pageOf(c, '2026-08'), null, 'a price of 1.6 billion exactly');
  t.equal(await pageOf(c, '2026-09'), null, 'and nothing in the next month');
});

test('issue 381 page: a bill to answer about, then the answer', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000], [100]]);
  let page = await pageOf(c, '2026-08');
  t.equal(page!.bills.length, 1, 'one bill');
  const b = page!.bills[0];
  t.deepEqual(
    [b.bill, b.period, b.here, b.lines.length, b.notes, b.owed, b.car],
    [bill.name, '2026-08', true, 1, null, false, null],
    'its own return, the line over the limit alone'
  );
  t.equal(Number(b.lines[0].net), 2_000_000_000, 'the price before VAT');
  t.equal(Number(b.credit), 210_000_000, '[41] with all of the VAT in [25]');
  t.equal(ui.stepOf(b, '2026-08'), 'answer', 'the page asks');
  t.ok(
    b.later.every((p) => /^\d{4}-\d{2}$/.test(p) && p > '2026-08'),
    'months'
  );

  const said = await c.answer(bill, [2000], b.ended ? { filed: null } : {});
  t.equal(
    said.status,
    200,
    `saved: ${JSON.stringify(said.payload).slice(0, 200)}`
  );
  page = await pageOf(c, '2026-08');
  const after = page!.bills[0];
  t.equal(ui.stepOf(after, '2026-08'), null, 'nothing more is asked');
  t.equal(
    Number(after.car!.amount),
    Number(ui.overLimit(b.lines[0], 2_000_000_000n)),
    'the amount shown before saving is the one saved'
  );
  t.equal(
    Number(after.credit),
    210_000_000,
    'the credit for the form is still the one before the limit'
  );
});

test('issue 381 page: the credit while an older month’s VAT is unpaid', async (t) => {
  // August owes 100, September ends with 50 of credit: October's own [43] is
  // 50 + 200 − 100, or 50 + 200 − 230 with more sales.
  for (const [sales, credit] of [
    [100, 150],
    [230, 20],
    [300, 0],
  ]) {
    const c = await company(MONTHLY);
    await c.sell(100, '2026-08-10');
    await c.buy([[500, 1, '6422']], '2026-09-10');
    const bill = await c.buy([[2000]], '2026-10-05');
    await c.sell(sales, '2026-10-10');
    const shown = async () =>
      Number((await pageOf(c, '2026-10'))!.bills[0].credit) / 1_000_000;
    t.equal(await shown(), credit, `sales VAT ${sales}: before the answer`);
    await c.answer(bill, [2000], { period: '2026-10', filed: null });
    t.equal(await shown(), credit, 'and after it');
    // Issue 435: and [22] itself is the 50 that September ended with.
    t.equal((await c.read('2026-10')).line('22'), 50, '[22] with an answer');
  }
});

test('issue 381 page: several cars on a line, and odd amounts', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[1777.777, 2]]);
  const b = (await pageOf(c, '2026-08'))!.bills[0];
  const prices = ui.pricesOf(b.lines[0]);
  t.equal(prices.length, 2, 'a price for each');
  const over = prices.reduce((n, p) => n + ui.overLimit(b.lines[0], p), 0n);
  const said = await c.answer(
    bill,
    prices.map((p) => Number(p) / 1_000_000),
    b.ended ? { filed: null } : {}
  );
  t.equal(said.status, 200, 'saved');
  t.equal(
    Number((await pageOf(c, '2026-08'))!.bills[0].car!.amount),
    Number(over),
    'the same amount'
  );
});

test('issue 381 page: filed, [37] of a later return, and entered', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  const said = await c.answer(bill, [2000], {
    filed: { credit: dong(200), refund: '0' },
  });
  t.equal(
    said.status,
    200,
    `saved: ${JSON.stringify(said.payload).slice(0, 300)}`
  );
  const own = (await pageOf(c, '2026-08'))!.bills[0];
  const c37 = own.car!.counts.find((x) => x.line === '37')!;
  t.equal(own.unsaid37, null, 'its return runs: nobody has filed it');
  t.ok(c37, 'it belongs in [37]');
  const later = await pageOf(c, c37.period);
  t.equal(later!.bills[0].here, false, 'on that return too, as another one');
  t.equal(later!.bills[0].period, '2026-08', 'with its own return named');
  t.equal(ui.stepOf(later!.bills[0], c37.period), null, 'nothing asked there');
  t.equal(
    ui.stepOf({ ...later!.bills[0] }, '2027-06'),
    'entered',
    'after it, in which return it was'
  );
  const entered = await c.send({
    bill: bill.name,
    period: '2026-08',
    enteredIn: c37.period,
  });
  t.equal(entered.status, 200, 'the body the page sends is taken');
  t.equal(
    ui.stepOf((await pageOf(c, '2026-08'))!.bills[0], '2026-08'),
    null,
    'and nothing more is asked'
  );
});

test('issue 381 page: for [37] of a return that can be filed', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: { credit: dong(20), refund: '0' } });
  const send = (more: object) =>
    c.send({ bill: bill.name, period: '2026-08', ...more });
  await send({
    split: { here: '0', later: dong(40), laterPeriod: '2026-09' },
  });
  const own = async () => (await pageOf(c, '2026-08'))!.bills[0].unsaid37;
  const unsaid = await own();
  t.deepEqual(
    [unsaid?.period, Number(unsaid?.amount)],
    ['2026-09', 40_000_000],
    'the page asks whether one has it'
  );
  await send({ enteredIn: '2026-09' });
  t.equal(await own(), null, 'said');
});

test('issue 381 page: over the limit on several lines only together', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[1600], [900]]);
  const b = (await pageOf(c, '2026-08'))!.bills[0];
  t.equal(b.lines.length, 2, 'the return asks, so both are there to answer');
  t.ok(b.severalLines, 'and the page says who to ask about one car on both');
  const said = await c.send({
    bill: bill.name,
    period: '2026-08',
    cars: b.lines.map((l) => ({
      line: l.line,
      price: l.net,
      answer: 'limited',
    })),
    ...(b.ended ? { filed: null } : {}),
  });
  t.equal(said.status, 200, JSON.stringify(said.payload).slice(0, 300));
  const { ret, line } = await c.read('2026-08');
  t.equal(line('25'), 250, 'two cars, each within the limit');
  t.notOk(
    ret.issues.some((i: Any) => i.code === 'BILLS_CAR_LIMIT'),
    'and it is not asked again'
  );
});

test('issue 381 page: a debit note in the same month', async (t) => {
  const c = await company(MONTHLY);
  const bill: Any = await c.buy([[2000, 1]]);
  await c.giveBack(bill, 0.1, '2026-08-20');
  const b = (await pageOf(c, '2026-08'))!.bills[0];
  t.equal(Number(b.notes), 200_000_000, 'what it takes off');
  const said = await c.send({
    bill: bill.name,
    period: '2026-08',
    cars: [
      {
        line: bill.items[0].name,
        price: dong(2000),
        answer: 'transportTourismHotel',
      },
    ],
  });
  t.equal(said.status, 200, 'without the limit nobody asks what is left');

  const other: Any = await c.buy([[2000]]);
  await c.answer(other, [2000], { filed: null });
  await c.giveBack(other, 0.1, '2026-09-10');
  const later = (await pageOf(c, '2026-09'))!.bills.find(
    (x) => x.bill === other.name
  )!;
  t.equal(later.notes, null, 'one of a later month is asked about by itself');
  t.equal(ui.stepOf(later, '2026-09'), 'note');
});

test('issue 381 page: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
