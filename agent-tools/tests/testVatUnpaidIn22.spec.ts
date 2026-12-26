/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 390 and 402: [22] from the books while VAT of an earlier period is
 * unpaid: too low once a later period ended in credit. The return says by how
 * much, as the tax calendar knows it.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { unpaidIn22 } from '../vatUnpaidIn22';
import { Any, closeAll, company, n } from './taxCalendar393Kit';

const M = 1_000_000;
const CODE = 'UNPAID_VAT_IN_22';

test('the rule by itself', (t) => {
  for (const [what, balances, inBooks, want] of [
    ['owed, and nothing after it', [0n, -8n], -8n, 0n],
    ['owed 8, then a credit of 25', [0n, -8n, 17n], 17n, 8n],
    ['3 of it paid', [0n, -8n, 17n], 20n, 5n],
    ['all paid', [0n, -8n, 17n], 25n, 0n],
    ['paid beyond it', [0n, -8n, 17n], 26n, 0n],
    ['less credit than is unpaid', [0n, -8n, -3n], -3n, 5n],
    ['owed 8, a credit of 3, then 2 due', [0n, -8n, -5n, -7n], -7n, 1n],
    ['owed twice, 8 paid', [0n, -8n, -2n, -10n, 1n], 9n, 2n],
    ['only ever in credit', [0n, 5n, 9n], 9n, 0n],
    ['less credit, and nothing owed', [0n, 5n, 2n, 4n], 9n, 0n],
    ['owed before the first day', [0n, 0n, 9n], 5n, 4n],
    ['wherever the balance starts', [100n, 92n, 117n], 17n, 8n],
    ['no period', [], 0n, 0n],
  ] as [string, bigint[], bigint, bigint][])
    t.equal(unpaidIn22(balances, inBooks), want, what);
  t.end();
});

async function books() {
  const c = await company('VND');
  const post = (date: string, lines: [string, number][], about?: string) =>
    c.entry(
      date,
      lines,
      about
        ? { links: [{ linkedType: 'JournalEntry', linkedName: about }] }
        : undefined
    );
  /** A sale's VAT, a purchase's, and VAT paid to the tax office. */
  const sold = (date: string, vat: number) =>
    post(date, [
      ['131', 11 * vat],
      ['5111', -10 * vat],
      ['33311', -vat],
    ]);
  const bought = (date: string, vat: number) =>
    post(date, [
      ['6422', 10 * vat],
      ['1331', vat],
      ['1121-01', -11 * vat],
    ]);
  const paid = (date: string, vat: number) =>
    post(date, [
      ['33311', vat],
      ['1121-01', -vat],
    ]);
  const read = async (period: string, more: Any = {}) => {
    const r = (
      await invokeAgentTool(c.fyo, 'get_vat_return', { period, ...more })
    ).result as Any;
    const line = r.indicators.find((i: Any) => i.id === '22');
    const said = r.issues.find((i: Any) => i.code === CODE);
    return [n(line.value), said ? n(said.amount) : 0];
  };
  return { ...c, post, sold, bought, paid, read };
}

test('October’s VAT unpaid, November in credit', async (t) => {
  const c = await books();
  await c.bought('2026-08-10', 2 * M);
  await c.sold('2026-09-10', 2_500_000);
  await c.sold('2026-10-10', 800_000);
  t.deepEqual(await c.read('2026-10'), [0, 0], 'October');
  t.deepEqual(await c.read('2026-11'), [0, 0], 'November: owed, no credit');
  await c.paid('2026-10-20', 500_000);
  await c.bought('2026-11-10', 2_500_000);
  t.deepEqual(await c.read('2026-11'), [0, 0], 'September’s paid in time');
  t.deepEqual(await c.read('2026-12'), [1_700_000, 800_000], 'December');
  t.deepEqual(await c.read('2027-01'), [1_700_000, 800_000], 'and January');
  t.deepEqual(
    await c.read('2026-12', { carriedForwardIn: '2500000' }),
    [2_500_000, 0],
    'with the filed [43], nothing is said'
  );
  t.deepEqual(await c.read('2026-Q4'), [0, 0], 'by quarter: none ended yet');
  t.deepEqual(
    await c.read('2027-Q1'),
    [1_700_000, 0],
    'by quarter, October and November are one'
  );
  await c.paid('2026-11-30', 300_000);
  t.deepEqual(await c.read('2026-12'), [2 * M, 500_000], 'a part paid');
  await c.paid('2026-12-01', 500_000);
  t.deepEqual(
    [await c.read('2026-12'), await c.read('2027-01')],
    [
      [2 * M, 500_000],
      [2_500_000, 0],
    ],
    'the rest paid in December: right from January on'
  );
});

test('a refund, an offset and a contractor’s VAT aren’t unpaid VAT', async (t) => {
  const c = await books();
  await c.bought('2026-08-10', 5 * M);
  await c.post('2026-09-15', [
    ['1121-01', 3 * M],
    ['1331', -3 * M],
  ]);
  t.deepEqual(await c.read('2026-10'), [2 * M, 0], 'a refund received');
  await c.sold('2026-10-10', M);
  await c.post('2026-10-31', [
    ['33311', M],
    ['1331', -M],
  ]);
  t.deepEqual(await c.read('2026-11'), [M, 0], 'an offset');
  await c.add('Party', {
    name: 'Northwind',
    role: 'Supplier',
    currency: 'VND',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  const held = await c.entry('2026-11-10', [
    ['331', 400_000, undefined, 'Northwind'],
    ['33311', -400_000],
  ]);
  const fctContractors = [{ party: 'Northwind' }];
  const december = () => c.read('2026-12', { fctContractors });
  t.equal((await december())[1], 0, 'withheld, unpaid and not on 1331');
  await c.post(
    '2026-11-30',
    [
      ['1331', 400_000],
      ['6422', -400_000],
    ],
    held
  );
  t.deepEqual(await december(), [1_400_000, 0], 'and booked on 1331');
});

test('unpaid VAT beside a contractor’s', async (t) => {
  const c = await books();
  await c.add('Party', {
    name: 'Northwind',
    role: 'Supplier',
    currency: 'VND',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  const read = (period: string) =>
    c.read(period, { fctContractors: [{ party: 'Northwind' }] });
  const withhold = (date: string, vat: number) =>
    c.entry(date, [
      ['331', vat, undefined, 'Northwind'],
      ['33311', -vat],
    ]);
  const book = (date: string, vat: number, about: string) =>
    c.post(
      date,
      [
        ['1331', vat],
        ['6422', -vat],
      ],
      about
    );
  // September: 1,500,000 to pay, less the contractor's 1,000,000.
  await c.sold('2026-09-10', 1_500_000);
  const september = await withhold('2026-09-25', M);
  await c.paid('2026-10-20', 500_000);
  await c.bought('2026-10-22', 2 * M);
  t.deepEqual(await read('2026-11'), [2 * M, 0], 'paid; not on 1331 yet');
  await book('2026-10-25', M, september);
  t.deepEqual(await read('2026-11'), [2 * M, 0], 'on 1331 a month later');
  // November: 2,800,000 to pay, so 800,000 beyond the credit: unpaid.
  await c.sold('2026-11-10', 2_800_000);
  await c.bought('2026-12-10', 2 * M);
  const december = await withhold('2026-12-15', 400_000);
  t.deepEqual(
    await read('2027-01'),
    [1_600_000, 800_000],
    'withheld in the month of the credit: 2,400,000 in all'
  );
  await book('2026-12-31', 400_000, december);
  t.deepEqual(await read('2027-01'), [1_600_000, 800_000], 'and booked');
});

test('whatever is booked for a contractor, only own unpaid VAT is named', async (t) => {
  const cases: [
    string,
    number,
    number,
    (c: Any, x: Any) => Promise<unknown>
  ][] = [
    [
      'a bill whose VAT no return deducts',
      1_700_000,
      800_000,
      (_, x) => x.bill(),
    ],
    [
      'the same, taken off 1331 again',
      1_700_000,
      800_000,
      async (c, x) =>
        c.entry(
          '2026-10-20',
          [
            ['6422', 500_000],
            ['1331', -500_000],
          ],
          {
            links: [
              { linkedType: 'PurchaseInvoice', linkedName: await x.bill() },
            ],
          }
        ),
    ],
    ['withheld', 2_100_000, 800_000, (_, x) => x.withhold()],
    [
      'more on 1331 than was withheld',
      2_100_000,
      800_000,
      async (_, x) => x.book(await x.withhold(), M),
    ],
    [
      'booked, and taken back',
      2_100_000,
      800_000,
      async (_, x) => {
        const held = await x.withhold();
        await x.book(held, 400_000);
        await x.book(held, -400_000);
      },
    ],
  ];
  for (const [what, line, unpaid, happens] of cases)
    for (const chosen of [true, false]) {
      // No return deducts what is withheld when no contractor is chosen.
      if (!chosen && what !== 'withheld') continue;
      const c = await books();
      await c.add('Party', {
        name: 'Northwind',
        role: 'Supplier',
        currency: 'VND',
        defaultAccount: c.acc('331'),
        foreignContractor: true,
        fctVatGroup: 'services',
        fctCitLine: 'services',
        fctPriceIncludesTax: 'includes',
      });
      await c.sold('2026-09-10', 800_000);
      await c.bought('2026-10-05', 2_500_000);
      await happens(c, {
        bill: () =>
          c.add(
            'PurchaseInvoice',
            {
              party: 'Northwind',
              account: c.acc('331'),
              date: new Date(2026, 9, 10),
              items: [
                {
                  item: 'Tư vấn',
                  quantity: 1,
                  rate: c.fyo.pesa(5 * M),
                  tax: 'VAT-10-IN',
                  account: c.acc('6422'),
                },
              ],
            },
            true
          ),
        withhold: () =>
          c.entry('2026-10-12', [
            ['331', 400_000, undefined, 'Northwind'],
            ['33311', -400_000],
          ]),
        book: (about: string, vat: number) =>
          c.post(
            '2026-10-15',
            [
              ['1331', vat],
              ['6422', -vat],
            ],
            about
          ),
      });
      t.deepEqual(
        await c.read(
          '2026-11',
          chosen ? { fctContractors: [{ party: 'Northwind' }] } : {}
        ),
        [chosen ? line : 1_700_000, unpaid],
        `${what}${chosen ? '' : ', none chosen'}`
      );
    }
});

test('a sale’s VAT held until it is paid is due in its own month', async (t) => {
  const c = await books();
  const template = await c.add('Tax', {
    name: 'VAT-10-HELD',
    details: [
      { account: c.acc('3388'), rate: 10, payment_account: c.acc('33311') },
    ],
  });
  await c.add(
    'SalesInvoice',
    {
      party: 'Khách',
      account: c.acc('131'),
      date: new Date(2026, 8, 10),
      items: [
        {
          item: 'Tư vấn',
          quantity: 1,
          rate: c.fyo.pesa(8 * M),
          tax: template,
          account: c.acc('5113'),
        },
      ],
    },
    true
  );
  await c.bought('2026-08-10', 500_000);
  await c.bought('2026-10-10', 2 * M);
  t.deepEqual(await c.read('2026-11'), [1_700_000, 300_000]);
});

test('the calendar says when no contractor is chosen', async (t) => {
  const c = await books();
  await c.add('Party', {
    name: 'Northwind',
    role: 'Supplier',
    currency: 'VND',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  const said = async (asOf = '2026-12-26') =>
    (await c.calendar(asOf)).issues.filter(
      (i: Any) => i.code === 'CONTRACTORS_NOT_CHOSEN'
    );
  const withhold = (date: string) =>
    c.entry(date, [
      ['331', M, undefined, 'Northwind'],
      ['33311', -M],
    ]);
  await withhold('2026-06-20');
  t.deepEqual(await said(), [], 'before July 2026, no return here has it');
  const held = await c.entry('2026-09-25', [
    ['331', M, undefined, 'Northwind'],
    ['33311', -M],
  ]);
  const next = await withhold('2027-01-10');
  t.deepEqual(
    (await said('2027-01-20')).map((i: Any) => [i.year, i.entries]),
    [
      ['2026', [held]],
      ['2027', [next]],
    ],
    'each year with its own'
  );
  const [one, ...more] = await said();
  t.deepEqual(
    [one?.year, one?.entries, more.length],
    ['2026', [held], 0],
    'said, with the entry'
  );
  await c.add('FctReturnChoice', {
    year: '2026',
    choice: 'fctContractors',
    value: JSON.stringify(['Northwind']),
    approverId: 'Owner',
    reason: 'test',
    actionId: 'x',
  });
  t.deepEqual(await said(), [], 'chosen: no more');
});

test('close', closeAll);
