/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381 beside issue 403: VAT paid at customs is on 1331 and on no return,
 * so in the books it covers a month's tax as a payment does. The [22] of a
 * company with a car over the limit is then never higher than it should be,
 * whether the entry for the car has posted or not. Synthetic companies, amounts in million đồng.
 */
import test from 'tape';
import { company, MONTHLY } from './carCompany381';
import { closeAll } from './vatCompany287';

type Company = Awaited<ReturnType<typeof company>>;
const WHO = ['plain', 'car', 'car, its entry posted'] as const;

const tax = (c: Company, date: string, amount: number) =>
  c.entry(date, [
    ['33311', amount],
    ['1121', -amount],
  ]);

/** August: `sold`, 33 at customs. September: 50 on a purchase. */
async function books(
  who: typeof WHO[number],
  sold: number,
  customs = 33,
  bought = 500
) {
  const c = await company(MONTHLY);
  const bill = await c.buy([[who === 'plain' ? 1600 : 2000]]);
  if (who !== 'plain') await c.answer(bill, [2000], { filed: null });
  if (who === 'car, its entry posted')
    await c.entry(
      '2026-08-31',
      [
        ['2111', 40],
        ['1331', -40],
      ],
      [bill]
    );
  await c.sell(sold, '2026-08-10');
  if (customs) {
    await c.entry('2026-08-12', [
      ['1331', customs],
      ['33312', -customs],
    ]);
    await c.entry('2026-08-12', [
      ['33312', customs],
      ['1121', -customs],
    ]);
  }
  if (bought) await c.buy([[bought, 1, '6422']], '2026-09-20');
  return c;
}

interface Case {
  sold: number;
  customs?: number;
  paid?: [amount: number, on: string];
  period?: string;
  /** What customs takes back of it, and when. */
  back?: [amount: number, on: string];
  /** Of the plain company, and of the two with a car. */
  want: [number, number];
}
// 50 is right in each: September's own credit. VAT at customs that nobody
// declared is still in it. Tax that is unpaid takes nothing of it (issue 435),
// but with entries for customs the returns don't prove that.
const CASES: Record<string, Case> = {
  'paid with it': { sold: 250, paid: [57, '2026-09-15'], want: [50, 50] },
  'paid with it, 7': { sold: 200, paid: [7, '2026-09-15'], want: [50, 50] },
  'paid with it, late': {
    sold: 250,
    paid: [57, '2026-10-10'],
    period: '2026-11',
    want: [50, 50],
  },
  'paid as shown': { sold: 250, paid: [90, '2026-09-15'], want: [83, 83] },
  'none at customs': {
    sold: 250,
    customs: 0,
    paid: [90, '2026-09-15'],
    want: [50, 50],
  },
  'none, not paid': { sold: 200, customs: 0, want: [50, 50] },
  'not paid': { sold: 200, want: [43, 50] },
  'not paid, more to pay': { sold: 250, want: [0, 33] },
  // Right is 17: what customs takes back lowers September's credit.
  'paid with it, and it is taken back': {
    sold: 250,
    paid: [57, '2026-09-15'],
    back: [33, '2026-09-25'],
    want: [17, 17],
  },
  'not paid, and it is taken back': {
    sold: 200,
    back: [33, '2026-09-25'],
    want: [10, 17],
  },
  // Taken back in the month itself, it was never there: 50 is right.
  'as shown, taken back in August': {
    sold: 250,
    paid: [90, '2026-09-15'],
    back: [33, '2026-08-25'],
    want: [50, 50],
  },
  'half, taken back in August': {
    sold: 200,
    paid: [20, '2026-09-15'],
    back: [33, '2026-08-25'],
    want: [50, 50],
  },
};

for (const [what, x] of Object.entries(CASES))
  test(`381: [22] of a later month, ${what}`, async (t) => {
    for (const who of WHO) {
      const c = await books(who, x.sold, x.customs);
      if (x.paid) await tax(c, x.paid[1], x.paid[0]);
      if (x.back)
        await c.entry(x.back[1], [
          ['33312', x.back[0]],
          ['1331', -x.back[0]],
        ]);
      t.equal(
        (await c.read(x.period ?? '2026-10')).line('22'),
        x.want[who === 'plain' ? 0 : 1],
        who
      );
      await closeAll();
    }
    t.end();
  });

test('381: VAT at customs beyond what was to pay', async (t) => {
  for (const who of WHO) {
    const c = await books(who, 200, 60, 0);
    await c.sell(100, '2026-09-10');
    const r = await c.read('2026-09');
    t.deepEqual([r.line('22'), r.line('40')], [20, 80], who);
    await closeAll();
  }
  t.end();
});

test('381: two months, each paid with the VAT at customs', async (t) => {
  for (const who of WHO) {
    const c = await books(who, 250);
    await tax(c, '2026-09-15', 57);
    await c.sell(150, '2026-09-21');
    await c.entry('2026-09-22', [
      ['1331', 20],
      ['33312', -20],
    ]);
    await c.entry('2026-09-22', [
      ['33312', 20],
      ['1121', -20],
    ]);
    await tax(c, '2026-10-15', 80);
    await c.buy([[300, 1, '6422']], '2026-10-20');
    t.equal((await c.read('2026-09')).line('40'), 100, `${who}: September`);
    t.equal((await c.read('2026-11')).line('22'), 30, `${who}: November`);
    await closeAll();
  }
  t.end();
});
