/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 381: [22] of the returns after the one a car's amount counts in. The
 * books hold the amount until its entry has posted. Synthetic companies.
 */
import test from 'tape';
import { parseUnits } from '../decimal';
import { stillUnpaid } from '../vatUnpaid';
import { company, dong, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

type Company = Awaited<ReturnType<typeof company>>;
const on22 = async (c: Company, ...periods: string[]) => {
  const out: number[] = [];
  for (const p of periods) out.push((await c.read(p)).line('22'));
  return out;
};
const FILED = (credit: number) => ({
  filed: { credit: dong(credit), refund: '0' },
});

test('issue 381: payments go to the oldest period first', (t) => {
  const n = (x: number) => parseUnits(String(x))!;
  const of = (paid: number) =>
    [
      ...stillUnpaid(
        [
          { key: 'before', amount: n(-5) },
          { key: 'a', amount: n(50) },
          { key: 'b', amount: n(-30) },
          { key: 'c', amount: n(140) },
        ],
        n(paid)
      ).values(),
    ].map((x) => Number(x / n(1)));
  t.deepEqual(of(0), [0, 50, 0, 140]);
  t.deepEqual(of(60), [0, 0, 0, 130]);
  t.deepEqual(of(500), [0, 0, 0, 0]);
  t.deepEqual(of(-5), [0, 50, 0, 140]);
  t.end();
});

test('issue 381: [22] until the car’s entry posts, and after it', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  t.deepEqual(await on22(c, '2026-09', '2026-10'), [200, 200]);
  await c.answer(bill, [2000], { filed: null });
  const september = await c.read('2026-09');
  t.equal(september.line('22'), 160);
  t.deepEqual(september.codes, ['CAR_LIMIT_IN_22']);
  t.match(
    september.issue('CAR_LIMIT_IN_22').message,
    /40000000(\.00)? lower than the books.*until its entry posts/
  );
  t.equal((await c.read('2026-08')).line('43'), 160, 'as August carried on');

  const moved = await c.entry(
    '2026-09-15',
    [
      ['2111', 40],
      ['1331', -40],
    ],
    [bill]
  );
  t.deepEqual(
    await on22(c, '2026-09', '2026-10'),
    [160, 160],
    'the same with the entry'
  );
  const october = await c.read('2026-10');
  t.deepEqual(october.codes, [], 'and then nothing is left to say');
  const tie = (await c.read('2026-09')).ret.ledger;
  t.ok(tie.ties, 'and the books agree with the return');
  t.equal(tie.carLimit[0].name, moved.name);
  await moved.cancel();
  t.deepEqual(await on22(c, '2026-09', '2026-10'), [160, 160], 'cancelled');

  const stated = await c.read('2026-09', { carriedForwardIn: dong(77) });
  t.equal(stated.line('22'), 77, 'a stated [22] stays');
  t.deepEqual(stated.codes, []);
});

test('issue 381: the amount in [37] of a later return', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], FILED(200));
  const month = c.today.slice(0, 7);
  const next = `${Number(month.slice(0, 4)) + 1}-01`;
  t.deepEqual(await on22(c, '2026-09', month), [200, 200], 'filed with it');
  const after = await c.read(next);
  t.equal(after.line('22'), 160, 'from the return after the one with [37]');
  t.deepEqual(after.codes, ['CAR_LIMIT_37_BEFORE', 'CAR_LIMIT_IN_22']);
  t.match(after.issue('CAR_LIMIT_37_BEFORE').message, /already without it/);
  const stated = await c.read(next, { carriedForwardIn: dong(200) });
  t.deepEqual(stated.codes, ['CAR_LIMIT_37_BEFORE']);
  t.match(
    stated.issue('CAR_LIMIT_37_BEFORE').message,
    /it has to be in \[37\] here/
  );

  // The entry comes before the return with [37]: the books are too low then.
  await c.entry(
    '2026-10-10',
    [
      ['2111', 40],
      ['1331', -40],
    ],
    [bill]
  );
  t.deepEqual(await on22(c, '2026-10', '2026-11'), [200, 200]);
  t.ok((await c.read('2026-11')).issue('CAR_LIMIT_IN_22').higher);

  await c.send({ bill: bill.name, period: '2026-08', enteredIn: month });
  const quiet = await c.read(next);
  t.equal(quiet.line('22'), 160);
  t.deepEqual(quiet.codes, [], 'dealt with');
});

test('issue 381: tax that the amount raised, unpaid and paid', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.sell(300, '2026-08-10');
  await c.answer(bill, [2000], FILED(0));
  t.equal((await c.read('2026-08')).line('40'), 140);
  // 50 of VAT in September, on something else.
  await c.buy([[500, 1, '6422']], '2026-09-03');
  const pay = (amount: number, date: string) =>
    c.entry(date, [
      ['33311', amount],
      ['1121', -amount],
    ]);
  await pay(100, '2026-09-18');
  t.deepEqual(
    await on22(c, '2026-09', '2026-10'),
    [0, 50],
    'nothing comes off while the 40 is unpaid'
  );
  await pay(40, '2026-10-10');
  t.deepEqual(await on22(c, '2026-10', '2026-11'), [50, 50], 'then it does');
  const november = await c.read('2026-11');
  t.deepEqual(november.codes, ['CAR_LIMIT_IN_22']);

  await c.entry(
    '2026-11-05',
    [
      ['2111', 40],
      ['1331', -40],
    ],
    [bill]
  );
  t.equal((await c.read('2026-12')).line('22'), 50);
});

test('issue 381: VAT that is unpaid takes nothing off [22], beside a car', async (t) => {
  // October's [22] would be 0 by the books: what August owes is more than the
  // credit. Issue 435: it is the credit, or says by how much it is too low.
  const tooLow = async (c: Company, period = '2026-10') =>
    Number((await c.read(period)).issue('UNPAID_VAT_IN_22')?.amount ?? 0) /
    1_000_000;
  // The car in the month with the credit, 50 of which 40 can't be deducted.
  const c = await company(MONTHLY);
  await c.sell(100, '2026-08-10');
  const bill = await c.buy([[2000]], '2026-09-05');
  await c.sell(150, '2026-09-10');
  t.deepEqual(await on22(c, '2026-10'), [50]);
  const said = await c.answer(bill, [2000], { period: '2026-09', filed: null });
  t.equal(said.status, 200);
  t.deepEqual(
    await on22(c, '2026-10'),
    [10],
    'only what September really carries on'
  );
  await c.entry(
    '2026-09-30',
    [
      ['2111', 40],
      ['1331', -40],
    ],
    [bill]
  );
  t.deepEqual(
    await on22(c, '2026-10'),
    [10],
    'the same once the entry has posted'
  );
  t.equal(await tooLow(c), 0);

  // The car in the month that owes: the credit after it is whole.
  const d = await company(MONTHLY);
  const other = await d.buy([[2000]]);
  await d.sell(300, '2026-08-10');
  await d.buy([[500, 1, '6422']], '2026-09-03');
  t.deepEqual(await on22(d, '2026-10'), [50]);
  await d.answer(other, [2000], { filed: null });
  t.deepEqual(await on22(d, '2026-10'), [50]);
  t.equal(await tooLow(d), 0);

  // In [37] of November: a credit until then, and none from December on.
  const e = await company(MONTHLY);
  await e.sell(100, '2026-07-10');
  const late = await e.buy([[2000]]);
  await e.answer(late, [2000], FILED(200));
  await e.send({ bill: late.name, period: '2026-08', enteredIn: '2026-11' });
  t.deepEqual(
    await on22(e, '2026-10', '2026-11', '2026-12'),
    [200, 200, 60],
    'the credit; no return of Pacioli’s has the filed [37]'
  );
  t.equal(await tooLow(e, '2026-11'), 0, 'November');
  t.equal(await tooLow(e, '2026-12'), 100, 'December: July’s VAT');
});

test('issue 381: an older month’s VAT was paid late', async (t) => {
  // August owes 100. September ends with 50 of credit. October: sales 230 and
  // a car with 200, of which 160 counts, so 230 − 160 − 50 = 20 to pay, and
  // nothing goes on to November. Issue 435: the same, whenever it was paid.
  const cases: [string, Any, number[]][] = [
    ['paid in time', { paid: '2026-09-18' }, [50, 0, 0]],
    ['paid late', { paid: '2026-10-21' }, [50, 0, 0]],
    ['with the entry', { paid: '2026-10-21', entry: true }, [50, 0, 0]],
    ['October paid', { paid: '2026-10-21', then: '2026-11-20' }, [50, 0, 0]],
    // [40] is 180 − 160 in the books, less than those 50: 30 of credit.
    ['in credit really', { paid: '2026-10-21', sales: 180 }, [50, 30, 30]],
  ];
  for (const [what, { paid, entry, then, sales = 230 }, want] of cases) {
    const c = await company(MONTHLY);
    await c.sell(100, '2026-08-10');
    await c.buy([[500, 1, '6422']], '2026-09-10');
    const bill = await c.buy([[2000]], '2026-10-05');
    await c.sell(sales, '2026-10-10');
    const pay = (date: string, amount: number) =>
      c.entry(date, [
        ['33311', amount],
        ['1121', -amount],
      ]);
    await pay(paid, 100);
    const said = await c.answer(bill, [2000], {
      period: '2026-10',
      filed: null,
    });
    t.equal(said.status, 200, what);
    if (entry)
      await c.entry(
        '2026-10-31',
        [
          ['2111', 40],
          ['1331', -40],
        ],
        [bill]
      );
    if (then) await pay(then, 20);
    t.deepEqual(await on22(c, '2026-10', '2026-11', '2026-12'), want, what);
    const calendar = await c.calendar('2026-12-26');
    // The month's whole tax; what is paid of it stands apart there.
    const due = sales < 230 ? 0 : 20;
    t.equal(Math.max(0, calendar.due('2026-10')), due, `${what}: the calendar`);
  }
});

test('issue 381: where Pacioli can’t tell', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  await c.sell(300, '2026-08-10');
  await c.answer(bill, [2000], FILED(0));
  const said = await c.read('2026-09');
  t.deepEqual(said.codes, ['CAR_LIMIT_22_UNKNOWN'], 'how often it files');
  t.match(said.issue('CAR_LIMIT_22_UNKNOWN').message, /carriedForwardIn/);
});

test('issue 381: entries that aren’t the car’s', async (t) => {
  const c = await company();
  const [bill, other] = [await c.buy([[2000]]), await c.buy([[1000]])];
  await c.answer(bill, [2000], { filed: null });
  const no = async (why: string, lines: Any, bills: Any[], unclear = 1) => {
    const e = await c.entry('2026-09-15', lines, bills);
    const r = await c.read('2026-10');
    const said = r.issue('CAR_LIMIT_ENTRY_UNCLEAR');
    t.equal(said?.entries.length ?? 0, unclear, why);
    const [car] = r.ret.carLimit;
    t.equal(Number(car.off22), 40_000_000, 'it moved nothing of the car’s');
    await e.cancel();
  };
  const move = (amount: number, to = '2111') => [
    [to, amount],
    ['1331', -amount],
  ];
  await no('another amount', move(30), [bill]);
  await no('one entry for two bills', move(40), [bill, other]);
  await no('without a link', move(40), [], 0);
  await no('a refund', move(40, '1121'), [bill], 0);
  const rounded = [
    ['2111', 41],
    ['1331', -40],
    ['711', -1],
  ];
  await no('a rounding line beside it', rounded, [bill]);
  const extra = [
    ['2111', 20],
    ['1331', 2],
    ['331', -22],
  ];
  await no('an extra cost with its own VAT', extra, [bill], 0);
  const twice = [
    await c.entry('2026-09-15', move(40) as Any, [bill]),
    await c.entry('2026-09-16', move(40, '6422') as Any, [bill]),
  ];
  const r = await c.read('2026-10');
  t.equal(r.issue('CAR_LIMIT_ENTRY_UNCLEAR').entries.length, 2, 'two of them');
  await twice[1].cancel();
  t.notOk((await c.read('2026-10')).issue('CAR_LIMIT_ENTRY_UNCLEAR'));
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
