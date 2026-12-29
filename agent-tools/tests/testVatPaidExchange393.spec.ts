/**
 * Issue 393: VAT paid from an account in another currency than the books.
 * Pacioli books the exchange difference on the payment itself. That line goes
 * with the money: the month in which you pay must not have less VAT by it, and
 * the return's check against the ledger must not name the payment. Synthetic.
 */
import test from 'tape';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { company as withCars, MONTHLY } from './carCompany381';
import { Any, closeAll, company, n } from './taxCalendar393Kit';
import { closeAll as closeCars } from './vatCompany287';

type Company = Awaited<ReturnType<typeof company>>;
const M = 1_000_000;

/** Dollar books: đồng came in at one rate, and leave for VAT at 25,000. */
const inDollars = async (perMillion = 0) => {
  const c = await company('USD');
  if (perMillion)
    await c.entry('2026-08-03', [
      ['1121-09', perMillion * 5, 5 * M],
      ['4111', -perMillion * 5],
    ]);
  await c.post('2026-08-03', ['1121-01', 1000], ['4111', -1000]);
  return c;
};
const vat = async (c: Company, period: string) =>
  (await invokeAgentTool(c.fyo, 'get_vat_return', { period })).result as Any;
const generated = async (c: Company, parent: string) =>
  (
    (await c.fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['isExchangeDifference'],
      filters: { parent },
    })) as Any[]
  ).filter((l) => Number(l.isExchangeDifference)).length;
/** What the return's check names, and what it takes as a payment. */
const tie = (r: Any) => [
  r.ledger.differences.map((d: Any) => d.name),
  r.ledger.settlementsLeftOut.map((d: Any) => [d.name, d.kind]),
  r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'),
];
const figures = (r: Any) =>
  ['22', '25', '28', '36', '40', '43'].map((id) =>
    n(r.indicators.find((i: Any) => i.id === id).value)
  );

test('393: the month of the payment has the VAT of its own sales', async (t) => {
  for (const [about, perMillion, lines] of [
    ['a loss', 41, 1],
    ['a gain', 39, 1],
    ['no difference', 40, 0],
    ['from the account in dollars', 0, 0],
  ] as [string, number, number][])
    for (const sale of [0, 5 * M]) {
      const c = await inDollars(perMillion);
      await c.invoice(true, '2026-08-05', 1.25 * M);
      if (sale) await c.invoice(true, '2026-09-05', sale);
      const name = await c.entry('2026-09-15', [
        ['33311', 50],
        perMillion ? ['1121-09', -50, 1.25 * M] : ['1121-01', -50],
      ]);
      if (!perMillion) await c.rate(name, '25000');
      const of = `${about}, ${sale ? 'with' : 'without'} a sale`;
      t.equal(await generated(c, name), lines, `${of}: the line of its own`);

      const now = await c.calendar('2026-09-20');
      const running = now.of('vn-vat-2026-09');
      t.deepEqual(
        running && [n(running.amount), running.currency, n(running.unpaid)],
        sale ? [200, 'USD', 200] : undefined,
        `${of}: the running month`
      );
      t.equal(
        n(now.spendable.total),
        sale ? 200 : 0,
        `${of}: what is set aside before you can spend`
      );
      const paid = now.of('vn-vat-2026-08');
      t.deepEqual(
        [n(paid.amount), n(paid.paid), n(paid.unpaid), paid.currency],
        [1.25 * M, 1.25 * M, 0, 'VND'],
        `${of}: the month that was paid`
      );
      const after = (await c.calendar('2026-10-10')).of('vn-vat-2026-09');
      t.deepEqual(
        after && [n(after.amount), after.currency],
        sale ? [sale, 'VND'] : undefined,
        `${of}: once the month has ended`
      );
      const r = await vat(c, '2026-09');
      t.deepEqual(tie(r), [[], [[name, 'payment']], false], `${of}: the check`);
      t.deepEqual(figures(r), [0, 0, sale, sale, sale, 0], `${of}: the return`);
    }
  t.end();
});

test('393: by the quarter, the running quarter too', async (t) => {
  const c = await inDollars(41);
  await c.invoice(true, '2026-08-05', 1.25 * M);
  await c.invoice(true, '2026-10-05', 5 * M);
  await c.entry('2026-10-20', [
    ['33311', 50],
    ['1121-09', -50, 1.25 * M],
  ]);
  const quarterly = { vatFrequency: 'quarterly' };
  const o = (await c.calendar('2026-12-20', quarterly)).obligations.filter(
    (x: Any) => x.queue === 'vn-vat'
  );
  t.deepEqual(
    o.map((x: Any) => [x.period.to, n(x.amount), x.currency, n(x.unpaid)]),
    [
      ['2026-09-30', 1.25 * M, 'VND', 0],
      ['2026-12-31', 200, 'USD', 200],
    ]
  );
  t.end();
});

test('393: input VAT set off in the payment’s own entry', async (t) => {
  const c = await inDollars(41);
  await c.invoice(true, '2026-08-05', 2.5 * M);
  await c.invoice(false, '2026-08-06', 1.25 * M);
  const both = await c.entry('2026-09-15', [
    ['33311', 100],
    ['1331', -50],
    ['1121-09', -50, 1.25 * M],
  ]);
  t.equal(await generated(c, both), 1);
  t.deepEqual(tie(await vat(c, '2026-09')), [[], [[both, 'offset']], false]);
  const running = (await c.calendar('2026-09-20')).of('vn-vat-2026-09');
  t.equal(running, undefined, 'nothing in the running month');
  t.end();
});

test('393: what else is in the entry isn’t money', async (t) => {
  for (const [about, rows] of [
    [
      'a line on 635 that a person wrote',
      [
        ['33311', 50],
        ['635', 1],
        ['1121-01', -51],
      ],
    ],
    [
      'a fee, beside the line of its own',
      [
        ['33311', 50],
        ['6422', 2],
        ['1121-09', -52, 1.3 * M],
      ],
    ],
    [
      'a fee on the same account as that line',
      [
        ['33311', 50],
        ['635', 2],
        ['1121-09', -52, 1.3 * M],
      ],
    ],
    [
      'corporate tax, beside the line of its own',
      [
        ['33311', 50],
        ['3334', 50],
        ['1121-09', -100, 2.5 * M],
      ],
    ],
    [
      'only that line’s account, no money',
      [
        ['33311', 50],
        ['635', -50],
      ],
    ],
  ] as [string, [string, number, number?][]][]) {
    const c = await inDollars(41);
    await c.invoice(true, '2026-08-05', 1.25 * M);
    await c.invoice(true, '2026-09-05', 5 * M);
    const name = await c.entry('2026-09-15', rows);
    // Issue 410: another tax, a fee or late interest in the same transfer. It
    // is a payment, if money left at all.
    const joint = rows.some(([account]) => account.startsWith('1121'));
    t.deepEqual(
      tie(await vat(c, '2026-09')),
      joint ? [[], [[name, 'payment']], false] : [[name], [], true],
      about
    );
    const o = (await c.calendar('2026-09-20')).of('vn-vat-2026-09');
    t.deepEqual(o && [n(o.amount), o.currency], [200, 'USD'], `${about}: 200`);
  }
  t.end();
});

test('393: books in đồng, paid from the account in dollars', async (t) => {
  for (const [rate, about] of [
    [25_500, 'a loss'],
    [24_500, 'a gain'],
    [25_000, 'no difference'],
  ] as [number, string][]) {
    const c = await company('VND');
    const line = (side: string, dollars: number, exchangeRate: number) => ({
      account: c.acc('1121-10'),
      currency: 'USD',
      [side]: dollars,
      exchangeRate,
    });
    const enter = (month: number, day: number, accounts: Any[]) =>
      c.add(
        'JournalEntry',
        {
          entryType: 'Journal Entry',
          date: new Date(2026, month - 1, day),
          accounts,
        },
        true
      );
    await enter(8, 3, [
      line('foreignDebit', 200, rate),
      { account: c.acc('4111'), credit: c.fyo.pesa(200 * rate) },
    ]);
    await c.invoice(true, '2026-08-05', 1.25 * M);
    await c.invoice(true, '2026-09-05', 5 * M);
    const name = await enter(9, 15, [
      { account: c.acc('33311'), debit: c.fyo.pesa(1.25 * M) },
      line('foreignCredit', 50, 25_000),
    ]);
    t.equal(await generated(c, name), rate === 25_000 ? 0 : 1, about);
    const now = await c.calendar('2026-09-20');
    t.deepEqual(
      ['2026-08', '2026-09'].map((p) => {
        const o = now.of(`vn-vat-${p}`);
        return [n(o.amount), n(o.unpaid)];
      }),
      [
        [1.25 * M, 0],
        [5 * M, 5 * M],
      ],
      `${about}: both months`
    );
    t.equal(n(now.spendable.total), 5 * M, `${about}: set aside`);
    t.deepEqual(tie(await vat(c, '2026-09')), [[], [[name, 'payment']], false]);
  }
  t.end();
});

test('393: [22] beside a car is the same, whatever account pays', async (t) => {
  // What is unpaid of an earlier month keeps VAT on a car in [22] (#381).
  const read = async (from: 'đồng' | 'dollars' | 'nothing') => {
    const c = await withCars(MONTHLY);
    const dollars = (
      await createSubAccount(c.fyo, {
        parent: '1122',
        code: '1122-01',
        name: 'Ngân hàng Mẫu (USD)',
        currency: 'USD',
      })
    ).name as string;
    const enter = async (date: string, accounts: Any[]) => {
      const doc = c.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: dateFromISO(date),
        accounts,
      }) as Any;
      await doc.sync();
      await doc.submit();
      return doc.name as string;
    };
    await enter('2026-08-01', [
      {
        account: dollars,
        currency: 'USD',
        foreignDebit: 10_000,
        exchangeRate: 25_500,
      },
      { account: c.acc('4111'), credit: c.fyo.pesa(255 * M) },
    ]);
    const bill = await c.buy([[2000]]);
    await c.sell(300, '2026-08-10');
    await c.answer(bill, [2000], {
      filed: { credit: '0', refund: '0' },
    });
    await c.buy([[500, 1, '6422']], '2026-09-03');
    if (from === 'đồng')
      await c.entry('2026-09-18', [
        ['33311', 140],
        ['1121', -140],
      ]);
    if (from === 'dollars')
      t.equal(
        await generated(
          c as Any,
          await enter('2026-09-18', [
            { account: c.acc('33311'), debit: c.fyo.pesa(140 * M) },
            {
              account: dollars,
              currency: 'USD',
              foreignCredit: 5_600,
              exchangeRate: 25_000,
            },
          ])
        ),
        1
      );
    return Promise.all(
      ['2026-10', '2026-11'].map(async (p) => {
        const { ret, codes } = await c.read(p);
        return [...figures(ret), ...codes];
      })
    );
  };
  const paid = await read('đồng');
  // [22] and [43]: 90 less the 40 over the car's limit. v0.4.68 and v0.4.67
  // gave 90 when the dollar account paid: too little tax.
  t.deepEqual(
    paid,
    ['2026-10', '2026-11'].map(() => [
      50 * M,
      0,
      0,
      0,
      0,
      50 * M,
      'CAR_LIMIT_IN_22',
    ])
  );
  t.deepEqual(await read('dollars'), paid, '50, not 90 as in v0.4.68');
  t.notDeepEqual(await read('nothing'), paid, 'and it matters');
  t.end();
});

test('393: close', async (t) => {
  await closeAll();
  await closeCars();
  t.end();
});
