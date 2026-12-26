/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 beside issue 381: VAT paid at customs in a company that also has
 * a car over the limit. Such a company owes what one owes that bought the same
 * with only the VAT that can be deducted. Synthetic companies.
 */
import test from 'tape';
import { company, M, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { taxCalendar } from '../finance/taxCalendar';

type Company = Awaited<ReturnType<typeof company>>;
const PERIODS = ['2026-08', '2026-09', '2026-10'];

const customs = async (c: Company, date: string, vat: number, paid = true) => {
  await c.entry(date, [
    ['1331', vat],
    ['33312', -vat],
  ]);
  if (paid)
    await c.entry(date, [
      ['33312', vat],
      ['1121', -vat],
    ]);
};
const tax = (c: Company, date: string, amount: number) =>
  c.entry(date, [
    ['33311', amount],
    ['1121', -amount],
  ]);

const read = async (c: Company) => {
  const got = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf: '2026-12-10' } as Any
      )
    )
  );
  const months = PERIODS.map((p) => {
    const o = [...got.obligations, ...got.credits].find(
      (x: Any) => x.id === `vn-vat-${p}`
    );
    return o
      ? [Number(o.amount) / M, Number(o.unpaid) / M, o.ask ?? null]
      : null;
  });
  const returns = [];
  for (const p of PERIODS) {
    const r = await c.read(p);
    returns.push([
      ...['22', '40', '43'].map((id) => r.line(id)),
      ...r.ret.issues
        .filter((i: Any) => i.code.startsWith('IMPORT_VAT'))
        .map((i: Any) => [i.code, i.amount, i.in22 ?? null]),
    ]);
  }
  const tie = got.ties.find((x: Any) => x.queue === 'vn-vat');
  return { months, returns, tie };
};

const CASES: [string, (c: Company) => Promise<unknown>, number[]][] = [
  ['nothing paid', () => Promise.resolve(), [90, 60, 0]],
  [
    'paid with the VAT at customs',
    (c) => tax(c, '2026-09-15', 57),
    [57, 60, 0],
  ],
  ['paid as the return says', (c) => tax(c, '2026-09-15', 90), [90, 60, 0]],
  [
    'and a part of it taken back',
    async (c) => {
      await tax(c, '2026-09-15', 57);
      await c.entry('2026-09-20', [
        ['33312', 10],
        ['1331', -10],
      ]);
    },
    [57, 60, 0],
  ],
  [
    'and more at customs in October',
    async (c) => {
      await tax(c, '2026-09-15', 57);
      await customs(c, '2026-10-05', 25);
      await c.sell(20, '2026-10-06');
      await tax(c, '2026-10-15', 60);
    },
    [57, 60, 20],
  ],
];

test('issue 403: VAT paid at customs beside a car over the limit', async (t) => {
  for (const sold of [250, 100])
    for (const [label, then, want] of CASES) {
      const books = async (car: boolean) => {
        const c = await company(MONTHLY);
        if (car) {
          const bill = await c.buy([[2000]]);
          await c.answer(bill, [2000], { filed: null });
        } else await c.buy([[1600]]);
        await c.sell(sold, '2026-08-10');
        await customs(c, '2026-08-12', 33);
        await c.sell(60, '2026-09-05');
        if (sold === 250) await then(c);
        else if (label.includes('customs in October'))
          await customs(c, '2026-10-05', 25);
        return read(c);
      };
      const [withCar, plain] = [await books(true), await books(false)];
      const name = `${sold}, ${label}`;
      if (sold === 250)
        t.deepEqual(
          plain.months.map((m) => m?.[0] ?? 0),
          want,
          name
        );
      t.deepEqual(withCar.months, plain.months, `${name}: the same is due`);
      t.deepEqual(withCar.returns, plain.returns, `${name}: and returned`);
      t.ok(plain.tie.ties, `${name}: ${JSON.stringify(plain.tie)}`);
      t.ok(withCar.tie.ties, `${name}: ${JSON.stringify(withCar.tie)}`);
      t.equal(Number(withCar.tie.carLimit) / M, 40, 'the car is named');
      t.equal(withCar.tie.importVat, plain.tie.importVat, 'and the imports');
      await closeAll();
    }
  t.end();
});
