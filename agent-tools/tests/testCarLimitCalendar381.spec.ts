/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 381: a car's VAT over the limit in the tax calendar, the entry for it
 * ready to be drafted, and what is said when the reason for one has gone.
 * Synthetic companies.
 */
import test from 'tape';
import { company, dong, M, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

type Company = Awaited<ReturnType<typeof company>>;
const move = (amount: number, to = '2111'): [string, number][] => [
  [to, amount],
  ['1331', -amount],
];
const FILED = (credit: number) => ({
  filed: { credit: dong(credit), refund: '0' },
});
const PERIODS = ['2026-08', '2026-09', '2026-10', '2026-11'];
const credits = async (c: Company) => {
  const cal = await c.calendar('2026-12-10');
  const [ofCalendar, ofReturn]: number[][] = [[], []];
  for (const p of PERIODS) {
    ofCalendar.push(-cal.due(p));
    const r = await c.read(p);
    ofReturn.push(r.line('43') - r.line('40'));
  }
  return { ofCalendar, ofReturn, ties: cal.tie.ties, car: cal.tie.carLimit };
};

test('issue 381: the calendar has the return’s credit', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  const all = [200, 200, 200, 200];
  t.deepEqual(await credits(c), {
    ...{ ofCalendar: all, ofReturn: all, ties: true, car: undefined },
  });
  await c.answer(bill, [2000], { filed: null });
  const less = [160, 160, 160, 160];
  const now = await credits(c);
  t.deepEqual(now.ofReturn, less);
  t.deepEqual(now.ofCalendar, less);
  t.ok(now.ties, 'it ties, and names what isn’t booked');
  t.equal(Number(now.car) / M, 40);
  const entry = await c.entry('2026-10-15', move(40), [bill]);
  t.deepEqual(await credits(c), {
    ...{ ofCalendar: less, ofReturn: less, ties: true, car: undefined },
  });
  await entry.cancel();
  t.equal(Number((await credits(c)).car) / M, 40);
});

test('issue 381: the calendar with tax to pay', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.sell(300, '2026-08-10');
  await c.answer(bill, [2000], FILED(0));
  await c.buy([[500, 1, '6422']], '2026-09-03');
  const want = [-140, 50, 50, 50];
  let now = await credits(c);
  t.deepEqual(now.ofCalendar, want);
  // Issue 435: VAT that is still unpaid takes nothing off [22].
  t.deepEqual(now.ofReturn, want, 'not paid');
  t.ok(now.ties);
  await c.entry('2026-09-18', [
    ['33311', 100],
    ['1121', -100],
  ]);
  t.deepEqual((await credits(c)).ofReturn, want, 'partly paid');
  await c.entry('2026-10-10', [
    ['33311', 40],
    ['1121', -40],
  ]);
  now = await credits(c);
  t.deepEqual(now.ofCalendar, want);
  t.deepEqual(now.ofReturn, want, 'paid');
  t.ok(now.ties);
  await c.entry('2026-11-05', move(40), [bill]);
  now = await credits(c);
  t.deepEqual(now.ofCalendar, want);
  t.deepEqual(now.ofReturn, want, 'moved');
  t.ok(now.ties);
});

test('issue 381: [37] in the calendar', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], FILED(200));
  await c.sell(300, '2026-10-10');
  await c.send({ bill: bill.name, period: '2026-08', enteredIn: '2026-10' });
  const cal = await c.calendar('2026-12-10');
  t.deepEqual(
    PERIODS.map((p) => cal.due(p)),
    [-200, -200, 140, 0]
  );
  t.match(cal.source('2026-10'), /40000000(\.00)? in \[37\] for the car on/);
  // Issue 455: its amount has it, so it isn't named beside it too.
  t.notOk(/named for/.test(cal.ask('2026-10').join()), 'not said twice');
  t.ok(cal.tie.ties);
  t.equal((await c.read('2026-10')).line('40'), 100, 'the return waits');
  const stated = await c.read('2026-10', { adjustmentDown: dong(40) });
  t.equal(stated.line('40'), 140);

  // In the month that is still running, from the books.
  await c.send({ bill: bill.name, period: '2026-08', enteredIn: null });
  await c.sell(100, c.today);
  const month = c.today.slice(0, 7);
  // As at 2026: the calendar lists twelve months back, whatever today is.
  const october = (await c.calendar('2026-12-10')).due('2026-10');
  t.equal(october, 100, 'no longer there');
  const running = await c.calendar(c.today);
  t.equal(running.due(month), 140, 'but here');
  t.match(running.source(month), /only when \[37\] is stated/);
  t.ok(running.tie.ties);
});

test('issue 381: the car’s bill before the first period listed', async (t) => {
  const c = await company({
    taxFilingFrequency: { stretches: [{ from: '2026-10', months: 1 }] },
  });
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  const cal = await c.calendar('2026-12-10');
  t.equal(cal.due('2026-10'), -160);
  t.ok(cal.tie.ties);
});

test('issue 381: tax the car raised, unpaid before the first period listed', async (t) => {
  const c = await company({
    taxFilingFrequency: { stretches: [{ from: '2026-10', months: 1 }] },
  });
  const bill = await c.buy([[2000]]);
  await c.sell(300, '2026-08-10');
  await c.buy([[500, 1, '6422']], '2026-09-03');
  const before = await c.calendar('2026-12-10');
  await c.answer(bill, [2000], FILED(0));
  const after = await c.calendar('2026-12-10');
  t.equal(before.due('opening'), 50, '100 of tax less a later credit of 50');
  t.equal(
    after.due('opening'),
    90,
    'and the car’s 40, like any tax unpaid by then'
  );
  t.ok(after.tie.ties);
});

test('issue 381: a foreign contractor’s bill with the same VAT', async (t) => {
  const c = await company(MONTHLY);
  const party = c.fyo.doc.getNewDoc('Party', {
    name: 'X',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  } as Any);
  await party.sync();
  for (const year of ['2026', c.today.slice(0, 4)])
    await c.fyo.doc
      .getNewDoc('FctReturnChoice', {
        year,
        choice: 'fctContractors',
        value: JSON.stringify(['X']),
        approverId: 'Owner',
        reason: 'test',
        actionId: 'x',
      } as Any)
      .sync();
  const theirs = c.fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'X',
    account: c.acc('331'),
    date: new Date('2026-08-06T00:00:00.000Z'),
    items: [
      {
        item: 'Dịch vụ',
        quantity: 1,
        rate: c.fyo.pesa(400 * M),
        tax: 'VAT-10-IN',
        account: c.acc('6422'),
      },
    ],
  } as Any) as Any;
  await theirs.sync();
  await theirs.submit();
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  const before = await credits(c);
  t.deepEqual(before.ofReturn, [160, 160, 160, 160]);
  t.deepEqual(before.ofCalendar, before.ofReturn);
  await c.entry('2026-09-15', move(40), [bill]);
  const after = await credits(c);
  t.deepEqual(after.ofReturn, before.ofReturn, 'the entry is the car’s');
  t.deepEqual(after.ofCalendar, before.ofReturn);
  t.ok(after.ties);
});

test('issue 381: the entry ready to be drafted', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]], '2026-08-05', {
    invoiceSeries: '1C26TAA',
    invoiceNumber: '123',
  });
  t.notOk((await c.read('2026-08')).ret.carLimit, 'none before an answer');
  await c.answer(bill, [2000], { filed: null });
  const [car] = (await c.read('2026-08')).ret.carLimit;
  const { tool, input } = car.carLimitEntry;
  t.equal(input.date, '2026-08-31', 'in the bill’s month');
  t.ok(
    input.userRemark.includes(`trên hóa đơn 1C26TAA 123 (${bill.name}):`),
    'with the supplier’s own number'
  );
  t.deepEqual(input.links, [
    { schemaName: 'PurchaseInvoice', name: bill.name },
  ]);
  const drafted = await c.write(tool, input);
  t.notOk(drafted.vatNotOnReturn, 'no note about a missing bill');
  t.notOk(drafted.vatNotDeducted);
  t.ok((await c.read('2026-08')).ret.carLimit[0].carLimitEntry, 'a draft yet');
  const [{ name }] = (await c.fyo.db.getAllRaw('JournalEntry', {
    fields: ['name'],
  })) as { name: string }[];
  await ((await c.fyo.doc.getDoc('JournalEntry', name)) as Any).submit();
  const { ret } = await c.read('2026-08');
  t.notOk(ret.carLimit[0].carLimitEntry, 'posted: none any more');
  t.equal(Number(ret.carLimit[0].toMove), 0);
  t.ok(ret.ledger.ties);
  t.deepEqual(await c.balances('2111', '1331'), {
    2111: 2040 * M,
    1331: 160 * M,
  });

  // The owner takes the answer back: the entry stays, and is named.
  await c.send({
    ...{ bill: bill.name, period: '2026-08' },
    ...{ cars: null, declared: false },
  });
  const [gone, later] = [await c.read('2026-08'), await c.read('2026-09')];
  t.equal(gone.line('25'), 200);
  t.deepEqual(gone.codes, ['CAR_LIMIT_ENTRY_TOO_MUCH']);
  t.match(gone.issue('CAR_LIMIT_ENTRY_TOO_MUCH').message, /cancel the entry/);
  t.equal(later.line('22'), 200, 'as the return carried on');
  t.ok(gone.ret.issues.some((i: Any) => i.code === 'BILLS_CAR_LIMIT'));
});

test('issue 381: the entry when the VAT was set off before', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.sell(300, '2026-08-10');
  await c.entry('2026-08-31', [
    ['33311', 200],
    ['1331', -200],
  ]);
  await c.answer(bill, [2000], FILED(0));
  const [car] = (await c.read('2026-08')).ret.carLimit;
  t.equal(car.carLimitEntry.input.date, c.today, 'it is filed: today');
  t.match(car.carLimitEntry.note, /second entry .* on 33311/);
  await c.entry('2026-09-10', move(40), [bill]);
  await c.entry(
    '2026-09-10',
    [
      ['1331', 40],
      ['33311', -40],
    ],
    [bill]
  );
  const { ret } = await c.read('2026-09');
  t.ok(ret.ledger.ties, 'both entries are the car’s');
  t.equal(ret.ledger.carLimit.length, 2);
  const cal = await c.calendar('2026-12-10');
  t.equal(cal.due('2026-08'), 140);
  t.ok(cal.tie.ties);
});

test('issue 381: the bill is cancelled after its entry', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: null });
  const entry = await c.entry('2026-09-15', move(40), [bill]);
  let cancelled = true;
  try {
    await bill.cancel();
  } catch {
    cancelled = false;
  }
  if (cancelled) {
    const r = await c.read('2026-10');
    t.equal(r.line('22'), 0);
    t.match(
      r.issue('CAR_LIMIT_ENTRY_TOO_MUCH').message,
      /the bill is cancelled/
    );
    await entry.cancel();
    t.deepEqual((await c.read('2026-10')).codes, []);
  } else {
    t.comment('a linked bill is kept');
    t.deepEqual((await credits(c)).ofReturn, [160, 160, 160, 160]);
  }
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
