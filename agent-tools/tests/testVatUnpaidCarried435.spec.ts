/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 435: VAT that is still unpaid takes nothing off [22] of a later return.
 * October has 500 to pay, November ends with 900 to carry on, and December's
 * [22] is that 900 by the form, whatever was paid. Worked out by hand;
 * synthetic companies, amounts in thousands.
 */
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { MONTHLY } from './carCompany381';
import { Any, closeAll, make } from './vatCompany287';
import { file } from './vatFiled403';
import { at, unpaidAt } from './vatReturnMoment';

const LOW = 'UNPAID_VAT_IN_22';
const ADDED = 'UNPAID_VAT_NOT_IN_22';
const thousand = (x: unknown) => Number(x) / 1000;
type Rows = [account: string, debit: number, party?: string][];
type Company = Awaited<ReturnType<typeof start>>;

async function start(filing: Any = MONTHLY) {
  const c = (await make('tt133', filing, false)) as Any;
  const { fyo } = c;
  for (const [name, account] of [
    ['Bán', '33311'],
    ['Mua', '1331'],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account: c.acc(account), rate: 10 }],
      } as any)
      .sync();
  const invoice =
    (schema: string, party: string, [own, its]: string[], tax: string) =>
    async (date: string, vat: number) => {
      const doc = fyo.doc.getNewDoc(schema, {
        ...{ party, account: c.acc(own), date: parseCalendarDate(date) },
        items: [
          {
            ...{ item: 'Dịch vụ', account: c.acc(its), quantity: 1, tax },
            rate: fyo.pesa(vat * 10_000),
          },
        ],
      });
      await doc.runFormulas();
      await doc.sync();
      await doc.submit();
      return doc;
    };
  const entry = async (date: string, rows: Rows) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: parseCalendarDate(date) },
      accounts: rows.map(([account, n, party]) => ({
        ...{ party, account: c.acc(account) },
        debit: fyo.pesa(Math.max(n, 0) * 1000),
        credit: fyo.pesa(Math.max(-n, 0) * 1000),
      })),
    });
    await doc.sync();
    await doc.submit();
  };
  const read = async (period: string, more: Any = {}) => {
    const r = await c.read('get_vat_return', { period, ...more });
    const of = (id: string) =>
      thousand(r.indicators.find((i: Any) => i.id === id).value);
    const issue = (code: string) => r.issues.find((i: Any) => i.code === code);
    return { of, low: issue(LOW), added: issue(ADDED) };
  };
  return {
    ...{ fyo, entry, read },
    sale: invoice('SalesInvoice', 'KH', ['131', '5113'], 'Bán'),
    bill: invoice('PurchaseInvoice', 'NCC', ['331', '6422'], 'Mua'),
    pay: (date: string, n: number) =>
      entry(date, [
        ['33311', n],
        ['1121', -n],
      ]),
    calendar: (asOf: string) =>
      c.read('get_tax_calendar', { asOf, horizon: '13weeks' }),
    filed: async (period: string, f: Record<string, number>) => {
      const out = (await file(c, period, f)) as Any;
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    },
  };
}

/** October 500 to pay; November 1,200 less 300. */
async function autumn(c: Company) {
  const october = await c.sale('2026-10-05', 500);
  await c.bill('2026-11-05', 1200);
  const november = await c.sale('2026-11-06', 300);
  return { october, november };
}

/** [22] of a period; what is said: added, too low, or nothing. */
async function shown(c: Company, period = '2026-12') {
  const r = await c.read(period);
  return [
    r.of('22'),
    r.added
      ? ['added', thousand(r.added.before), thousand(r.added.amount)]
      : r.low
      ? ['low', thousand(r.low.amount)]
      : null,
  ];
}

test('the rows of the table: 900, however much of October is paid', async (t) => {
  const rows: [string, (c: Company) => Promise<unknown>, unknown][] = [
    ['paid in time', (c) => c.pay('2026-11-18', 500), [900, null]],
    ['not paid', () => Promise.resolve(), [900, ['added', 400, 500]]],
    ['half', (c) => c.pay('2026-11-18', 250), [900, ['added', 650, 250]]],
    ['later', (c) => c.pay('2026-12-05', 500), [900, ['added', 400, 500]]],
    [
      'September overpaid by 200, October not paid',
      async (c) => {
        await c.sale('2026-09-05', 300);
        await c.pay('2026-10-18', 500);
      },
      [900, ['added', 600, 300]],
    ],
    [
      'September not paid either',
      (c) => c.sale('2026-09-05', 300),
      [900, ['added', 100, 800]],
    ],
    [
      'a credit from before the books: 200 left to pay',
      (c) =>
        c.entry('2026-09-30', [
          ['1331', 300],
          ['4111', -300],
        ]),
      [900, ['added', 700, 200]],
    ],
    [
      'set off against 1331 in December: no credit of November pays it',
      (c) =>
        c.entry('2026-12-01', [
          ['33311', 500],
          ['1331', -500],
        ]),
      [900, ['added', 400, 500]],
    ],
    // Too much paid is a limit of its own, and stays as it was.
    ['paid 200 too much', (c) => c.pay('2026-11-18', 700), [1100, null]],
  ];
  for (const [what, act, want] of rows) {
    const c = await start();
    await autumn(c);
    await act(c);
    t.deepEqual(await shown(c), want, what);
  }
  t.end();
});

test('what the books can’t prove stays as it was, and is named', async (t) => {
  // Tax owed from before the books is on no list; nor is a refund.
  for (const [what, rows, want] of [
    [
      'owed from before',
      [
        ['4111', 200],
        ['33311', -200],
      ],
      [200, ['low', 700]],
    ],
    [
      'VAT of sales entered by hand',
      [
        ['131', 100],
        ['33311', -100],
      ],
      [300, ['low', 600]],
    ],
  ] as [string, Rows, unknown][]) {
    const c = await start();
    await autumn(c);
    await c.entry('2026-10-01', rows);
    t.deepEqual(await shown(c), want, what);
  }
  // By hand on 1331 in November: no return has it.
  const c = await start();
  await autumn(c);
  await c.entry('2026-11-09', [
    ['1331', 50],
    ['1121', -50],
  ]);
  t.deepEqual(await shown(c), [450, ['low', 500]], 'input VAT by hand');
  t.end();
});

test('a sale cancelled since', async (t) => {
  const c = await start();
  const { october } = await autumn(c);
  await october.cancel();
  t.deepEqual(await shown(c), [900, null], 'nothing is unpaid any more');
  const two = await start();
  await autumn(two);
  const more = await two.sale('2026-10-09', 150);
  t.deepEqual(await shown(two), [900, ['added', 250, 650]]);
  await more.cancel();
  t.deepEqual(await shown(two), [900, ['added', 400, 500]]);
  t.end();
});

test('the periods after it, and those with tax to pay', async (t) => {
  const c = await start();
  await c.sale('2026-10-05', 500);
  t.deepEqual(await shown(c, '2026-11'), [0, null], 'November: no credit');
  await c.bill('2026-11-05', 1200);
  await c.sale('2026-11-06', 300);
  await c.sale('2026-12-06', 100);
  t.deepEqual(await shown(c, '2027-01'), [800, ['added', 300, 500]]);
  await c.sale('2027-01-06', 1000);
  t.deepEqual(await shown(c, '2027-02'), [0, null], 'January had 200 to pay');
  const r = await c.read('2026-12');
  t.equal(r.of('43'), 800, 'and it goes on in [43]');
  t.match(r.added.message, /isn't made up for in a later one/);
  t.equal(
    (await c.read('2026-12', { carriedForwardIn: '750000' })).of('22'),
    750,
    'a stated [43] counts'
  );
  t.end();
});

test('by the quarter', async (t) => {
  const c = await start({
    ...MONTHLY,
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  });
  await c.sale('2026-08-05', 500);
  await c.bill('2026-11-05', 1200);
  await c.sale('2026-12-06', 300);
  t.deepEqual(await shown(c, '2026-Q4'), [0, null]);
  t.deepEqual(await shown(c, '2027-Q1'), [900, ['added', 400, 500]]);
  t.end();
});

test('recorded returns: they win, or they have to fit', async (t) => {
  const c = await start();
  await autumn(c);
  await c.filed('2026-11', { '40': 0, '43': 0.9 });
  t.deepEqual(await shown(c), [900, null], 'the one before: its [43]');
  t.deepEqual(await shown(c, '2027-01'), [900, ['added', 400, 500]]);
  const other = await start();
  await autumn(other);
  await other.filed('2026-11', { '40': 0, '43': 0.7 });
  t.deepEqual(await shown(other), [700, null]);
  t.deepEqual(
    await shown(other, '2027-01'),
    [400, ['low', 500]],
    'filed with another credit: not told by the books'
  );
  t.end();
});

test('a return that an earlier version showed too low', async (t) => {
  // December ended before the update: it can have been filed with 400.
  const c = await start();
  await autumn(c);
  await unpaidAt(c.fyo, '2027-01-10T03:00:00.000Z');
  t.deepEqual(await shown(c), [900, ['added', 400, 500]], 'December itself');
  t.deepEqual(await shown(c, '2027-01'), [400, ['low', 500]], 'then January');
  const { low } = await c.read('2027-01');
  t.deepEqual(
    [low.period, thousand(low.by), thousand(low.now)],
    ['2026-12', 500, 900]
  );
  t.match(low.message, /records the return for the period just before/);
  await at('2027-01-20T03:00:00.000Z', () =>
    c.filed('2026-12', { '40': 0, '43': 0.4 })
  );
  t.deepEqual(await shown(c, '2027-01'), [400, null], 'filed so');
  t.end();
});

test('the tax calendar has the same credit', async (t) => {
  const c = await start();
  await autumn(c);
  await c.sale('2026-12-06', 1000);
  const { obligations } = await c.calendar('2027-01-05');
  const row = (of: string) =>
    obligations.find((o: Any) => o.id === `vn-vat-${of}`);
  t.equal(thousand(row('2026-12').amount), (await c.read('2026-12')).of('40'));
  t.equal(thousand(row('2026-12').amount), 100);
  t.equal(thousand(row('2026-10').unpaid), 500, 'October is still to pay');
  t.end();
});

test('close', closeAll);
