/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: an answer about a car in companies of other kinds: filing by
 * quarter, at 8% on 1332, on the chart of Circular 99, after a refund, and with
 * the books in dollars. All data is synthetic (shared rule 9).
 */
import test from 'tape';
import { company, dong, M, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';

type C = Awaited<ReturnType<typeof company>>;
const QUARTERLY = {
  taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
};
const postReady = async (c: C, car: Any) => {
  const before = new Set(
    (
      (await c.fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })) as Any[]
    ).map((r) => r.name)
  );
  await c.write(car.carLimitEntry.tool, car.carLimitEntry.input);
  const [made] = (
    (await c.fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })) as Any[]
  ).filter((r) => !before.has(r.name));
  await ((await c.fyo.doc.getDoc('JournalEntry', made.name)) as Any).submit();
};

test('issue 381: a company that files by quarter', async (t) => {
  const c = await company(QUARTERLY);
  const bill = await c.buy([[2000]]);
  const said = await c.answer(bill, [2000], {
    period: '2026-Q3',
    filed: null,
  });
  t.equal(said.status, 200, JSON.stringify(said.payload).slice(0, 200));
  const q3 = await c.read('2026-Q3');
  t.deepEqual([q3.line('24'), q3.line('25'), q3.line('43')], [200, 160, 160]);
  const q4 = await c.read('2026-Q4');
  t.equal(q4.line('22'), 160, 'the next quarter carries on from it');
  const calendar = await c.calendar('2026-12-10');
  t.equal(calendar.due('2026-Q3'), -160, 'a credit, nothing to pay');

  const [car] = q3.ret.carLimit;
  t.equal(car.carLimitEntry.input.date, '2026-09-30', 'on its last day');
  await postReady(c, car);
  t.equal((await c.read('2026-Q4')).line('22'), 160, 'and once: the entry');
  t.equal((await c.read('2026-Q3')).line('25'), 160);
  t.ok((await c.read('2026-Q3')).ret.ledger.ties);
});

test('issue 381: filed by quarter, then [37] of the running one', async (t) => {
  const c = await company(QUARTERLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], {
    period: '2026-Q3',
    filed: { credit: dong(200), refund: '0' },
  });
  const q3 = await c.read('2026-Q3');
  t.equal(q3.line('25'), 200, 'the filed quarter stays');
  const at = q3.ret.carLimit[0].counts[0];
  t.equal(at.line, '37');
  t.match(at.period, /^20\d\d-Q[1-4]$/, 'a quarter');
  t.ok((await c.read(at.period)).codes.includes('CAR_LIMIT_IN_37'));
});

test('issue 381: at 8%, on 1332', async (t) => {
  const c = await company(MONTHLY);
  await c.fyo.doc
    .getNewDoc('Tax', {
      name: 'Assets 8',
      details: [{ account: c.acc('1332'), rate: 8 }],
    } as Any)
    .sync();
  const bill = await c.buy([[2000, 1, '2111', 'Assets 8']]);
  await c.answer(bill, [2000], { filed: null });
  const aug = await c.read('2026-08');
  t.deepEqual([aug.line('24'), aug.line('25')], [160, 128]);
  t.equal((await c.read('2026-09')).line('22'), 128);
  await postReady(c, aug.ret.carLimit[0]);
  t.deepEqual(await c.balances('1331', '1332', '2111'), {
    1331: 0,
    1332: 128 * M,
    2111: 2032 * M,
  });
  t.equal((await c.read('2026-09')).line('22'), 128, 'once');
  const again = await c.read('2026-08');
  t.equal(again.line('25'), 128);
  t.ok(again.ret.ledger.ties);
});

test('issue 381: on the chart of Circular 99', async (t) => {
  const c = await company(MONTHLY, 'tt99');
  const bill = await c.buy([[2000, 1, '211']]);
  await c.answer(bill, [2000], { filed: null });
  const aug = await c.read('2026-08');
  t.deepEqual([aug.line('24'), aug.line('25')], [200, 160]);
  await postReady(c, aug.ret.carLimit[0]);
  t.deepEqual(await c.balances('133', '211'), {
    133: 160 * M,
    211: 2040 * M,
  });
  t.equal((await c.read('2026-09')).line('22'), 160);
  t.ok((await c.read('2026-08')).ret.ledger.ties);
});

test('issue 381: a refund was asked for on the filed return', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], {
    filed: { credit: dong(200), refund: dong(200) },
  });
  const aug = await c.read('2026-08');
  t.equal(aug.line('25'), 160, 'the refund gets smaller, in that return');
  t.deepEqual(aug.codes, ['CAR_LIMIT_APPLIED']);
  t.ok(aug.issue('CAR_LIMIT_APPLIED').filed);
  t.match(
    aug.issue('CAR_LIMIT_APPLIED').message,
    /needs a supplementary return/,
    'and it says what that means'
  );
  t.notOk((await c.read('2026-09')).codes.includes('CAR_LIMIT_IN_37'));
});

test('issue 381: the calendar while the accountant has to share it', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [2000], { filed: { credit: dong(20), refund: '0' } });
  const issue = (await c.calendar('2026-12-10')).issue('CAR_LIMIT_NOT_COUNTED');
  t.equal(Number(issue?.amount), 40 * M);
  t.match(issue.message, /in which return it belongs/);
  await c.send({
    bill: bill.name,
    period: '2026-08',
    split: { here: dong(40), later: '0' },
  });
  t.notOk((await c.calendar('2026-12-10')).issue('CAR_LIMIT_NOT_COUNTED'));
});

test('issue 381: books in dollars', async (t) => {
  const c = await company(MONTHLY, 'tt133', { currency: 'USD' });
  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Dealer',
      role: 'Supplier',
      currency: 'VND',
      defaultAccount: c.acc('331'),
    } as Any)
    .sync();
  const bill = await c.buy([[2000]], '2026-08-05', {
    party: 'Dealer',
    currency: 'VND',
    exchangeRate: 0.00004,
  });
  const said = await c.answer(bill, [2000], { filed: null });
  t.equal(said.status, 200, JSON.stringify(said.payload).slice(0, 300));
  const aug = await c.read('2026-08');
  t.deepEqual([aug.line('24'), aug.line('25')], [200, 160], 'in đồng');
  const [car] = aug.ret.carLimit;
  t.deepEqual(
    car.carLimitEntry.input.lines.map((l: Any) => Number(l.debit ?? l.credit)),
    [1600, 1600],
    'the entry is in dollars'
  );
  await postReady(c, car);
  const after = await c.read('2026-08');
  t.equal(after.line('25'), 160);
  t.equal(Number(after.ret.carLimit[0].toMove), 0, 'recognised by its amount');
  t.ok(after.ret.ledger.ties, 'and the ledger agrees');
  t.deepEqual(after.codes, ['CAR_LIMIT_APPLIED'], 'nothing else is asked');
  t.deepEqual(await c.balances('1331', '2111'), { 1331: 6400, 2111: 81600 });
  const running = (await c.calendar('2026-08-20')).issue(
    'CAR_LIMIT_NOT_COUNTED'
  );
  t.equal(
    Number(running?.amount),
    40 * M,
    'the calendar’s dollars of a running month are without it, and it says so'
  );
  // Taken back: all of the entry is too much, and it says how much in đồng.
  await c.send({
    ...{ bill: bill.name, period: '2026-08' },
    ...{ cars: null, declared: false },
  });
  t.equal(
    Number((await c.read('2026-08')).issue('CAR_LIMIT_ENTRY_TOO_MUCH')?.amount),
    40 * M
  );
});

test('issue 381: books in dollars, and the bill’s rate changes', async (t) => {
  const c = await company(MONTHLY, 'tt133', { currency: 'USD' });
  const bill = await c.buy([[0.08]]);
  const rate = (dong: string) =>
    c.write('set_vnd_rates', {
      rates: [
        {
          referenceType: 'PurchaseInvoice',
          referenceName: bill.name,
          rate: dong,
          source: 'Made up',
        },
      ],
    });
  await rate('25000');
  const first = await c.answer(bill, [2000], { filed: null });
  t.equal(first.status, 200, JSON.stringify(first.payload).slice(0, 300));
  await postReady(c, (await c.read('2026-08')).ret.carLimit[0]);
  await rate('26000');
  t.deepEqual((await c.read('2026-08')).codes, ['CAR_LIMIT_ASK_AGAIN']);
  await c.answer(bill, [2080], { filed: null });
  const now = await c.read('2026-08');
  t.equal(now.line('25'), 160, '208 less 48');
  const [car] = now.ret.carLimit;
  t.deepEqual(car.unclear, [], 'the entry was for the answer before');
  t.deepEqual([car.entries.length, Number(car.toMove)], [1, 8 * M]);
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
