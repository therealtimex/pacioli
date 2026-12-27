/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 400: a payment of corporate tax counts, whatever else is in its entry;
 * what isn't counted is named beside the amount. The same cases on books in
 * đồng and in dollars, at 25,000. Made-up companies.
 */
import tape from 'tape';
import { takeBack } from '../cit/citPayments';
import { invokeAgentTool } from '../invoke';
import { Any, closeAll, company, n, Row } from './taxCalendar393Kit';

/**
 * The companies of the test before are closed first: about 200 open at once
 * need more memory than a part of the suite has on GitHub's Macs.
 */
const test = (name: string, run: (t: tape.Test) => Promise<void> | void) =>
  tape(name, async (t) => {
    await closeAll();
    await run(t);
  });

const CURRENCIES = ['VND', 'USD'] as const;
type Line = [code: string, dong: number, party?: string];
const Q3 = 'vn-cit-2026-Q3';

/** A company with lines given in đồng; money goes through a đồng account. */
async function books(currency: string) {
  const c = await company(currency);
  const usd = currency === 'USD';
  const rows = (lines: Line[]): Row[] =>
    lines.map(([code, dong, party]) =>
      code === 'bank'
        ? usd
          ? ['1121-09', dong / 25_000, Math.abs(dong)]
          : ['1121-01', dong]
        : [code, usd ? dong / 25_000 : dong, undefined, party]
    );
  const pay = async (date: string, lines: Line[], more: Any = {}) => {
    const name = await c.entry(date, rows(lines), more);
    if (usd && !lines.some(([code]) => code === 'bank'))
      await c.rate(name, '25000');
    return name;
  };
  const setAside = (date: string, dong: number) =>
    pay(date, [
      ['821', dong],
      ['3334', -dong],
    ]);
  const quarters = async (year = 2026, more: Any = {}) =>
    (await invokeAgentTool(c.fyo, 'get_cit_quarters', { year, ...more }))
      .result as Any;
  /** What is open of the quarter: in the tool, and in the calendar. */
  const open = async (asOf = '2026-10-31') => {
    const q = await quarters();
    const r = await c.calendar(asOf);
    const o = r.of(Q3);
    return {
      q,
      r,
      o,
      open: [n(q.quarters[2].unpaid), n(o.unpaid)],
      reasons: (q.vndLedger ?? q.ledger).differences.map((d: Any) => d.reason),
      ask: (o.ask ?? []).join(' '),
      codes: q.issues.map((i: Any) => i.code),
    };
  };
  /** The owner's list of payments of contractors' tax, saved that day. */
  const saved = async (year: string, fctPayments: string[], day: string) => {
    const name = await c.add('FctReturnChoice', {
      choice: 'fctPayments',
      year,
      value: JSON.stringify(fctPayments),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'x',
    });
    await c.fyo.db.update('FctReturnChoice', {
      name,
      created: `${day}T05:00:00.000Z`,
    });
  };
  return { ...c, pay, setAside, quarters, open, saved };
}

const TAX = 12_500_000;

test('400: what a payment counts for, by what else is in it', async (t) => {
  for (const currency of CURRENCIES)
    for (const [name, open, reason, lines] of [
      ['alone', 0, null, []],
      ['a bank fee', 0, null, [['6422', 11_000]]],
      ['VAT', 0, null, [['33311', 5_000_000]]],
      [
        'a fine, and late interest',
        0,
        null,
        [
          ['3339', 200_000],
          ['811', 100_000],
        ],
      ],
      ['a supplier’s bill', 0, null, [['331', 5_000_000, 'Nhà cung cấp']]],
      [
        'VAT, less input VAT',
        0,
        null,
        [
          ['33311', 5_000_000],
          ['1331', -2_000_000],
        ],
      ],
      ['a part written off', 5_000_000, 'against', [['711', -5_000_000]]],
      [
        'input VAT, and none paid',
        2_000_000,
        'against',
        [['1331', -2_000_000]],
      ],
      [
        'the same with a fee',
        6_000_000,
        'against',
        [
          ['6422', 1_000_000],
          ['711', -6_000_000],
        ],
      ],
      ['less tax for the year', TAX, 'reduced', [['821', -2_500_000]]],
      ['more takings', TAX, 'moneyIn', [['5113', -20_000_000]]],
      ['no money', TAX, 'notFromBank', [['3388', -TAX]]],
    ] as [string, number, string | null, Line[]][]) {
      const c = await books(currency);
      await c.setAside('2026-09-30', TAX);
      const bank = -TAX - lines.reduce((x, [, dong]) => x + dong, 0);
      const paid = await c.pay('2026-10-15', [
        ['3334', TAX],
        ...lines,
        ...(bank ? ([['bank', bank]] as Line[]) : []),
      ]);
      const x = await c.open();
      t.deepEqual(
        // The VAT here is owed by nobody.
        [
          x.open,
          x.reasons,
          x.r.overpaid.filter((y: Any) => y.queue === 'vn-cit'),
        ],
        [[open, open], reason ? [reason] : [], []],
        `${currency}: ${name}`
      );
      t.equal(x.ask.includes(paid), !!reason, 'named beside the amount');
      t.notOk(x.codes.includes('CIT_PAYMENT_CHECK'), 'nothing to check');
    }
});

test('400: income beside the tax, on books in đồng', async (t) => {
  const c = await books('VND');
  await c.setAside('2026-09-30', TAX);
  await c.pay('2026-10-15', [
    ['3334', TAX],
    ['515', -1_000_000],
    ['bank', -TAX + 1_000_000],
  ]);
  const x = await c.open();
  t.deepEqual(
    [x.open, x.reasons],
    [[1_000_000, 1_000_000], ['against']],
    'all money is đồng: 515 is no exchange difference'
  );
});

test('400: what books in dollars can’t tell apart', async (t) => {
  const c = await books('USD');
  await c.setAside('2026-09-30', TAX);
  // 12,499,900 for the tax and 11,000 for the fee: less than half a cent short.
  await c.post(
    '2026-10-15',
    ['3334', 500],
    ['6422', 0.44],
    ['1121-09', -500.44, 12_510_900]
  );
  t.deepEqual((await c.open()).open, [0, 0], 'open in neither place');
});

test('400: VAT that the same entry adds isn’t paid by it', async (t) => {
  const c = await books('USD');
  await c.setAside('2026-09-30', TAX);
  await c.post(
    '2026-10-15',
    ['3334', 500],
    ['6422', 100],
    ['33311', -100],
    ['1121-09', -490, 12_500_000],
    ['515', -10]
  );
  t.deepEqual((await c.open()).open, [0, 0], 'all of the money is the tax');
});

test('400: counted, and a person should look', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-09-30', TAX);
    const paid = await c.pay('2026-10-15', [
      ['3334', 5_000_000],
      ['6422', 8_000_000],
      ['711', -5_000_000],
      ['bank', -8_000_000],
    ]);
    const x = await c.open();
    t.deepEqual(x.open, [7_500_000, 7_500_000], currency);
    const check = x.q.issues.find((i: Any) => i.code === 'CIT_PAYMENT_CHECK');
    t.deepEqual(
      check.checks.map((y: Any) => [y.name, n(y.amount), y.accounts]),
      [[paid, 5_000_000, [c.acc('711')]]]
    );
    t.match(x.ask, /5000000.00 of the entry stands against .*check that/);
  }
});

test('400: an opening entry is never a payment', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-09-30', TAX);
    const name = await c.pay(
      '2026-10-15',
      [
        ['3334', TAX],
        ['bank', -TAX],
      ],
      { entryType: 'Opening Entry' }
    );
    const x = await c.open();
    t.deepEqual([x.open, x.reasons], [[TAX, TAX], ['opening']], currency);
    t.match(x.ask, new RegExp(`${name} of 2026-10-15 took 12500000.00 đồng`));
    try {
      await c.quarters(2026, { fctPayments: [name] });
      t.fail('an opening entry was named as a contractor’s payment');
    } catch (e) {
      t.match((e as Error).message, /is not a payment/, 'nor a contractor’s');
    }
  }
});

test('400: tax owed at the opening isn’t a contractor’s', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.pay(
      '2026-01-01',
      [
        ['bank', 5_000_000],
        ['3334', -5_000_000],
      ],
      { entryType: 'Opening Entry' }
    );
    await c.setAside('2026-09-30', TAX);
    await c.pay('2026-10-15', [
      ['3334', TAX],
      ['6422', 11_000],
      ['bank', -TAX - 11_000],
    ]);
    const x = await c.open();
    t.equal(x.open[0], 0, `${currency}: a payment with a fee counts`);
    t.notOk(x.reasons.includes('contractors'));
  }
});

test('400: tax of two quarters in one entry, and one cancelled', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-06-30', 5_000_000);
    await c.setAside('2026-09-30', TAX);
    const name = await c.pay('2026-10-15', [
      ['3334', 10_000_000],
      ['6422', 11_000],
      ['bank', -10_011_000],
    ]);
    const x = await c.open();
    t.deepEqual(
      [n(x.q.quarters[1].unpaid), ...x.open],
      [0, 7_500_000, 7_500_000],
      `${currency}: the oldest first`
    );
    await ((await c.fyo.doc.getDoc('JournalEntry', name)) as Any).cancel();
    t.deepEqual((await c.open()).open, [TAX, TAX], 'cancelled: nothing paid');
  }
});

test('400: a payment that comes back', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-06-30', 5_000_000);
    await c.setAside('2026-09-30', TAX);
    const payment: Line[] = [
      ['3334', 5_000_000],
      ['bank', -5_000_000],
    ];
    await c.pay('2026-07-15', payment);
    const late = await c.pay('2026-10-15', payment);
    const again = await c.pay('2026-10-16', payment);
    t.deepEqual((await c.open()).open, [2_500_000, 2_500_000], currency);
    const back = await c.pay('2026-10-20', [
      ['bank', 5_000_000],
      ['3334', -5_000_000],
    ]);
    const x = await c.open();
    t.deepEqual(
      [n(x.q.quarters[1].unpaid), ...x.open, x.reasons],
      [0, 7_500_000, 7_500_000, []],
      'entered twice, and taken back by an entry'
    );
    const rows = (x.q.vndLedger ?? x.q.ledger).payments;
    t.deepEqual(
      rows.map((p: Any) => [p.name === again, p.takenBack?.[0]?.name]),
      [
        [false, undefined],
        [false, undefined],
        [true, back],
      ],
      'the latest, and by which entry'
    );
    const ledger = x.q.vndLedger ?? x.q.ledger;
    t.equal(
      Number(ledger.closing),
      Number(ledger.setAside) - Number(ledger.paidInYear),
      'the account agrees'
    );
    await c.pay(
      '2026-10-21',
      [
        ['bank', 2_500_000],
        ['3334', -2_500_000],
      ],
      { links: [{ linkedType: 'JournalEntry', linkedName: late }] }
    );
    const y = await c.open();
    t.deepEqual(y.open, [10_000_000, 10_000_000], 'the one it names');
    t.match(
      y.o.payments.map((p: Any) => p.note ?? '').join(),
      /2500000.00 đồng of it came back on 2026-10-21/
    );
  }
});

test('400: only a payment before it can be taken back', (t) => {
  const p = (name: string, date: string, amount: bigint) => ({
    name,
    date,
    amount,
  });
  const back = { ...p('B', '2026-10-10', 5n), links: [] as string[] };
  const { left, beyond } = takeBack(
    [p('early', '2026-10-01', 3n), p('late', '2026-10-20', 9n)],
    [back],
    0n
  );
  t.deepEqual([left.get('early'), left.get('late')], [0n, 9n]);
  t.deepEqual(beyond, [p('B', '2026-10-10', 2n)], 'the rest is named');
  t.end();
});

test('400: money back with other lines', async (t) => {
  for (const currency of CURRENCIES)
    for (const [name, open, left, lines] of [
      [
        'a part of it against a cost',
        3_000_000,
        [['notSetAside', 2_000_000]],
        [
          ['bank', 3_000_000],
          ['6422', 2_000_000],
          ['3334', -5_000_000],
        ],
      ],
    ] as [string, number, unknown, Line[]][]) {
      const c = await books(currency);
      await c.setAside('2026-09-30', TAX);
      await c.pay('2026-10-15', [
        ['3334', TAX],
        ['bank', -TAX],
      ]);
      await c.pay('2026-10-20', lines);
      const x = await c.open();
      t.deepEqual(
        [
          x.open[0],
          (x.q.vndLedger ?? x.q.ledger).differences.map((d: Any) => [
            d.reason,
            n(d.amount),
          ]),
        ],
        [open, left],
        `${currency}: ${name}`
      );
    }
});

test('400: money in beside a supplier’s line is no money back', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-09-30', TAX);
    await c.pay('2026-10-05', [
      ['bank', 2_000_000],
      ['331', -1_000_000, 'Nhà cung cấp'],
      ['3334', -1_000_000],
    ]);
    await c.pay('2026-10-15', [
      ['3334', TAX],
      ['6422', 11_000],
      ['bank', -TAX - 11_000],
    ]);
    const x = await c.open();
    t.deepEqual(
      [x.q.ledger.fct.withheld.length, x.open[0], x.reasons],
      [1, TAX, ['contractors']],
      `${currency}: it can be a contractor’s tax, so the owner is asked`
    );
  }
});

test('400: tax that the tax office pays back', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    // 50 paid beyond what 2026 owed; 30 set aside and paid in 2027.
    await c.pay('2026-12-15', [
      ['3334', 50_000_000],
      ['bank', -50_000_000],
    ]);
    await c.setAside('2027-03-31', 30_000_000);
    await c.pay('2027-04-15', [
      ['3334', 30_000_000],
      ['bank', -30_000_000],
    ]);
    await c.pay('2027-06-15', [
      ['bank', 50_000_000],
      ['3334', -50_000_000],
    ]);
    const q = await c.quarters(2027);
    t.equal(n(q.quarters[0].unpaid), 0, `${currency}: the quarter stays paid`);
    const r = await c.calendar('2027-06-30');
    t.deepEqual(
      [n(r.of('vn-cit-2027-Q1').unpaid), r.overpaid],
      [0, []],
      'and nothing is paid beyond any more'
    );
    t.equal(
      n((await c.calendar('2028-01-15')).of('vn-cit-2027-Q1').unpaid),
      0,
      'nor when 2026 isn’t listed any more'
    );
    // More than was ever paid.
    await c.pay('2027-06-20', [
      ['bank', 40_000_000],
      ['3334', -40_000_000],
    ]);
    const more = await c.quarters(2027);
    t.deepEqual(
      [
        n(more.quarters[0].unpaid),
        (more.vndLedger ?? more.ledger).differences.map((d: Any) => [
          d.reason,
          n(d.amount),
        ]),
      ],
      [30_000_000, [['nothingToTakeBack', 10_000_000]]]
    );
  }
});

test('400: while a contractor’s tax may be among the payments', async (t) => {
  for (const currency of CURRENCIES)
    for (const [name, booked] of [
      [
        'withheld',
        [
          ['331', 2_000_000, 'Nhà cung cấp'],
          ['33311', -1_000_000],
          ['3334', -1_000_000],
        ],
      ],
      [
        'borne by the company',
        [
          ['6422', 2_000_000],
          ['33311', -1_000_000],
          ['3334', -1_000_000],
        ],
      ],
    ] as [string, Line[]][]) {
      const c = await books(currency);
      await c.setAside('2026-09-30', TAX);
      await c.pay('2026-10-05', booked);
      const theirs = await c.pay('2026-10-15', [
        ['33311', 1_000_000],
        ['3334', 1_000_000],
        ['bank', -2_000_000],
      ]);
      const x = await c.open();
      t.deepEqual(x.open, [TAX, TAX], `${currency}, ${name}: not the own tax`);
      t.ok(x.reasons.includes('contractors') && x.ask.includes(theirs));
      const own = await c.pay('2026-10-16', [
        ['3334', TAX],
        ['6422', 11_000],
        ['bank', -TAX - 11_000],
      ]);
      t.ok((await c.open()).ask.includes(own), 'nor the own one, but named');
      t.deepEqual(
        [
          (await c.quarters(2026, { fctPayments: [theirs] })).quarters[2],
          (await c.quarters(2026, { fctPayments: [] })).quarters[2],
        ].map((y: Any) => n(y.unpaid)),
        [0, 0],
        'once it is said'
      );
      t.ok(
        x.q.ledger.fct.candidates.some((y: Any) => y.name === theirs),
        'the owner can choose it'
      );
      // With money alone it counts, as before.
      await c.pay('2026-10-17', [
        ['3334', 2_000_000],
        ['bank', -2_000_000],
      ]);
      t.equal((await c.open()).open[0], TAX - 2_000_000, 'money alone counts');
      await c.pay('2026-10-18', [
        ['bank', 2_000_000],
        ['3334', -2_000_000],
      ]);
      const sent = await c.open();
      t.equal(sent.open[0], TAX - 2_000_000, 'nor is it known whose came back');
      t.equal(sent.reasons.filter((y: Any) => y === 'contractors').length, 3);
      // Books in dollars: VAT withheld for a supplier isn't asked about here.
      if (currency === 'USD')
        t.equal(
          !!(await c.calendar('2026-11-10'))
            .of('vn-vat-2026-10')
            ?.ask?.join()
            .includes('isn’t on an invoice in the return'),
          name !== 'withheld'
        );
      // A list the owner saved before the entry doesn't speak of it.
      for (const [day, held] of [
        ['2026-10-10', true],
        ['2026-10-20', false],
      ] as const) {
        await c.saved('2026', [], day);
        const y = await c.open();
        t.equal(y.reasons.includes('contractors'), held, `saved on ${day}`);
      }
    }
});

test('400: a contractor’s two taxes in one entry', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.add('Party', {
      name: 'X',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
    await c.pay('2026-10-05', [
      ['331', 20_000_000, 'X'],
      ['33311', -1_000_000],
      ['3334', -1_000_000],
      ['bank', -18_000_000],
    ]);
    const paid = await c.pay('2026-10-15', [
      ['33311', 1_000_000],
      ['3334', 1_000_000],
      ['bank', -2_000_000],
    ]);
    await c.saved('2026', [paid], '2026-10-16');
    const theirs = (await c.calendar('2026-10-31')).obligations.find(
      (o: Any) => o.kind === 'FCT'
    );
    t.deepEqual([n(theirs.unpaid), theirs.status], [0, 'paid'], currency);
  }
});

test('400: the fourth quarter, paid in January', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-31', TAX);
    await c.pay('2026-12-20', [
      ['6422', 1_000_000],
      ['3334', -1_000_000],
    ]);
    const name = await c.pay('2027-01-15', [
      ['3334', TAX],
      ['33311', 1_000_000],
      ['bank', -TAX - 1_000_000],
    ]);
    const q = await c.quarters();
    t.equal(n(q.quarters[3].unpaid), TAX, currency);
    const [row] = (q.vndLedger ?? q.ledger).differences.filter(
      (d: Any) => d.name === name
    );
    t.deepEqual([row.reason, row.afterYearEnd], ['contractors', true]);
    t.match(
      q.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS').message,
      new RegExp(name),
      'said although it is dated in the next year'
    );
    const o = (await c.calendar('2027-01-20')).of('vn-cit-2026-Q4');
    t.ok(o.ask.join().includes(name), 'and beside the amount');
    const other = await c.pay('2027-01-18', [
      ['3334', 1_000_000],
      ['3388', -1_000_000],
    ]);
    const named = async (more: Any) =>
      (await c.quarters(2026, more)).issues.some((i: Any) =>
        String(i.message).includes(other)
      );
    t.ok(await named({}), 'every one, while tax of the year is open');
    const said = await c.quarters(2026, { fctPayments: [] });
    t.equal(n(said.quarters[3].unpaid), 0, 'once it is said');
    t.notOk(
      await named({ fctPayments: [] }),
      'and then the next year’s aren’t'
    );
  }
});

test('400: a contractor’s tax of December, paid in January', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-31', TAX);
    await c.pay('2026-12-20', [
      ['331', 1_000_000, 'Nhà cung cấp'],
      ['3334', -1_000_000],
    ]);
    const theirs = await c.pay('2027-01-05', [
      ['3334', 1_000_000],
      ['bank', -1_000_000],
    ]);
    // The owner names it on the page of the year it is dated in.
    await c.saved('2027', [theirs], '2027-01-06');
    const q = await c.quarters();
    t.equal(n(q.quarters[3].unpaid), TAX, `${currency}: not the company’s tax`);
  }
});

test('400: a contractor’s tax of the next year holds nothing back', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-09-30', TAX);
    await c.pay('2026-10-15', [
      ['3334', TAX],
      ['6422', 11_000],
      ['bank', -TAX - 11_000],
    ]);
    await c.pay('2027-02-10', [
      ['6422', 1_000_000],
      ['3334', -1_000_000],
    ]);
    const q = await c.quarters();
    t.equal(n(q.quarters[2].unpaid), 0, currency);
  }
});

test('400: tax paid from a dollar account, on books in đồng', async (t) => {
  const c = await books('VND');
  await c.setAside('2026-09-30', TAX);
  // $496 at 25,000 on the account; the tax office gets 12,500,000.
  await c.entry('2026-10-15', [], {
    accounts: [
      { account: c.acc('3334'), debit: c.fyo.pesa(TAX) },
      {
        account: c.acc('1121-10'),
        credit: c.fyo.pesa(12_400_000),
        currency: 'USD',
        exchangeRate: 25_000,
        foreignCredit: 496,
      },
      { account: c.acc('515'), credit: c.fyo.pesa(100_000) },
    ],
  });
  const x = await c.open();
  t.deepEqual([x.open, x.reasons], [[0, 0], []], 'the gain is part of it');
  // 5,000,000 comes back, as $196 at 25,000 and a loss.
  await c.entry('2026-10-20', [], {
    accounts: [
      {
        account: c.acc('1121-10'),
        debit: c.fyo.pesa(4_900_000),
        currency: 'USD',
        exchangeRate: 25_000,
        foreignDebit: 196,
      },
      { account: c.acc('635'), debit: c.fyo.pesa(100_000) },
      { account: c.acc('3334'), credit: c.fyo.pesa(5_000_000) },
    ],
  });
  const y = await c.open();
  t.deepEqual(
    [y.open, y.reasons],
    [[5_000_000, 5_000_000], []],
    'and so is the loss on what comes back'
  );
});

test('400: what a dollar company’s payment shares out', async (t) => {
  const c = await books('USD');
  await c.setAside('2026-09-30', TAX);
  const name = await c.post(
    '2026-10-15',
    ['3334', 500],
    ['33311', 300],
    ['1121-09', -784.31, 20_000_000],
    ['515', -15.69]
  );
  const x = await c.open();
  t.deepEqual(x.open, [0, 0]);
  const shared = x.q.issues.find((i: Any) => i.code === 'CIT_PAYMENT_SHARED');
  t.deepEqual(shared?.shared, [{ name, with: [c.acc('33311')] }]);
});

/** G1, G2 and what the return says of money that came back. */
const returned = async (c: Any, year: number) => {
  const r = (await invokeAgentTool(c.fyo, 'get_cit_return', { year }))
    .result as Any;
  const of = (id: string) => r.indicators.find((i: Any) => i.id === id);
  return {
    e1: of('E1').value,
    g: [n(of('G1').value), n(of('G2').value)],
    back: of('G1').takenBack?.map((x: Any) => [x.name, n(x.amount)]),
    later: r.issues.find(
      (i: Any) => i.code === 'CIT_BACK_AFTER_FILING_DEADLINE'
    )?.entries,
  };
};
const back = (dong: number): Line[] => [
  ['bank', dong],
  ['3334', -dong],
];
const paid = (dong: number, fee = 0): Line[] => [
  ['3334', dong],
  ...((fee ? [['6422', fee]] : []) as Line[]),
  ['bank', -dong - fee],
];

test('400: what comes back is off G1 or G2 once', async (t) => {
  for (const currency of CURRENCIES)
    for (const [how, g] of [
      ['nothing', [50_000_000, 30_000_000]],
      ['the tax office pays back', [0, 30_000_000]],
      ['April is sent back', [20_000_000, 30_000_000]],
      ['more than was overpaid', [0, 20_000_000]],
      ['after the last day to file', [50_000_000, 30_000_000]],
    ] as [string, number[]][]) {
      const c = await books(currency);
      await c.pay('2026-12-15', paid(50_000_000));
      await c.setAside('2027-03-31', 30_000_000);
      const april = await c.pay('2027-04-15', paid(30_000_000));
      let name: string | undefined;
      let amount = 50_000_000;
      if (how.startsWith('the tax office'))
        name = await c.pay('2027-06-15', back(amount));
      if (how.startsWith('April')) {
        amount = 30_000_000;
        name = await c.pay('2027-04-20', back(amount), {
          links: [{ linkedType: 'JournalEntry', linkedName: april }],
        });
      }
      if (how.startsWith('more'))
        name = await c.pay('2028-03-31', back(60_000_000));
      if (how.startsWith('after')) {
        name = await c.pay('2028-04-01', back(amount));
        t.deepEqual((await returned(c, 2027)).later, [name], 'and it is said');
      }
      const x = await returned(c, 2027);
      t.deepEqual(x.g, g, `${currency}, ${how}`);
      t.deepEqual(
        x.back,
        name && !how.startsWith('after') ? [[name, amount]] : undefined,
        'the entry beside G1'
      );
      if (!how.startsWith('after')) t.equal(x.later, undefined);
    }
});

test('400: the calendar’s final remainder counts what came back', async (t) => {
  for (const currency of CURRENCIES)
    for (const refund of [false, true]) {
      const c = await books(currency);
      await c.pay('2026-12-15', paid(50_000_000));
      await c.pay('2027-02-10', [
        ['131', 500_000_000, 'Khách'],
        ['5113', -500_000_000],
      ]);
      await c.setAside('2027-03-31', 30_000_000);
      await c.pay('2027-04-15', paid(30_000_000));
      if (refund) await c.pay('2027-06-15', back(50_000_000));
      // The year's tax less what is set aside, and less the overpaid part
      // that is still there.
      const r = await c.calendar('2028-02-15', { horizon: '12months' });
      const o = r.of('vn-cit-final-2027');
      t.equal(
        n(o.amount),
        Number((await returned(c, 2027)).e1) -
          30_000_000 -
          (refund ? 0 : 50_000_000),
        `${currency}, ${refund ? 'with' : 'without'} a refund`
      );
    }
});

test('400: a payment sent back after the filing day stays in G2', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-31', TAX);
    await c.pay('2026-12-31', paid(1_000_000));
    await c.pay('2027-01-20', paid(TAX));
    const name = await c.pay('2027-04-02', back(TAX + 1_000_000));
    const x = await returned(c, 2026);
    t.deepEqual([x.g, x.later], [[0, TAX], [name]], currency);
    t.equal(n((await c.quarters()).quarters[3].unpaid), TAX, 'open since');
  }
});

test('400: tax booked later can’t be what was paid', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    const contractor = (date: string) =>
      c.pay(date, [
        ['331', 1_000_000, 'Nhà cung cấp'],
        ['3334', -1_000_000],
      ]);
    await c.setAside('2026-03-31', TAX);
    await c.setAside('2026-12-31', TAX);
    await c.pay('2026-04-20', paid(TAX, 11_000));
    const unpaid = async () => n((await c.quarters()).quarters[0].unpaid);
    t.equal(await unpaid(), 0, currency);
    await contractor('2026-05-01');
    t.equal(await unpaid(), 0, 'booked in the month after');
    // Its own fourth quarter, in January: the same on both years and in the
    // calendar.
    await c.pay('2027-01-20', paid(TAX, 11_000));
    const january = async () => {
      const next = await c.quarters(2027);
      const o = (await c.calendar('2027-01-31')).of('vn-cit-2026-Q4');
      return [
        n((await c.quarters()).quarters[3].unpaid),
        n(o.unpaid),
        (next.vndLedger ?? next.ledger).differences.length,
      ];
    };
    t.deepEqual(await january(), [0, 0, 0], 'a contractor in May');
    await contractor('2026-09-30');
    t.deepEqual(await january(), [0, 0, 0], 'and in September');
    await contractor('2027-01-31');
    t.deepEqual(await january(), [TAX, TAX, 1], 'in the same month: asked');
    await contractor('2026-04-30');
    t.equal(await unpaid(), TAX, 'as for the first quarter');
  }
  const c = await books('VND');
  await c.setAside('2026-12-31', TAX);
  await c.pay('2026-10-01', [
    ['331', 1_000_000, 'Nhà cung cấp'],
    ['3334', -1_000_000],
  ]);
  await c.pay('2027-01-20', paid(TAX, 11_000));
  t.equal(n((await c.quarters()).quarters[3].unpaid), TAX, 'from 1 October');
});

test('400: an exchange difference is no other line', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-09-30', TAX);
    await c.pay('2026-10-05', [
      ['331', 1_000_000, 'Nhà cung cấp'],
      ['3334', -1_000_000],
    ]);
    if (currency === 'VND')
      await c.entry('2026-10-15', [], {
        accounts: [
          { account: c.acc('3334'), debit: c.fyo.pesa(TAX) },
          {
            account: c.acc('1121-10'),
            credit: c.fyo.pesa(12_400_000),
            currency: 'USD',
            exchangeRate: 25_000,
            foreignCredit: 496,
          },
          { account: c.acc('515'), credit: c.fyo.pesa(100_000) },
        ],
      });
    else
      await c.post(
        '2026-10-15',
        ['3334', 500],
        ['1121-09', -490, TAX],
        ['515', -10]
      );
    const x = await c.open();
    t.deepEqual(
      [x.open, x.reasons],
      [[0, 0], []],
      `${currency}: counted while a contractor’s tax is there`
    );
  }
});

test('400: a payment of December sent back in January', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-28', TAX);
    await c.pay('2026-12-28', paid(TAX));
    const name = await c.pay('2027-01-05', back(TAX));
    const opening = async () => {
      const q = await c.quarters(2027);
      const o = q.openingOwed;
      return [
        n(o.amount),
        o.reopened?.map((x: Any) => [x.name, n(x.amount)]),
        n(o.unpaid),
        (q.vndLedger ?? q.ledger).differences.length,
      ];
    };
    const last = async () => [
      n((await c.quarters()).quarters[3].unpaid),
      n((await c.calendar('2027-01-31')).of('vn-cit-2026-Q4').unpaid),
      n((await c.calendar('2028-02-15')).of('vn-cit-opening-2027')?.unpaid),
    ];
    t.deepEqual(await opening(), [0, [[name, TAX]], TAX, 0], currency);
    t.deepEqual(await last(), [TAX, TAX, TAX], 'the same everywhere');
    await c.pay('2027-02-01', paid(TAX));
    t.deepEqual(await opening(), [0, [[name, TAX]], 0, 0], 'paid again');
    const q = await c.quarters(2027);
    t.equal(n(q.yearTotals.paidAhead), 0, 'and not for 2027');
    t.deepEqual(
      [n((await c.quarters()).quarters[3].unpaid), (await returned(c, 2026)).g],
      [0, [0, TAX]]
    );
  }
});

test('400: a link names a payment of the year before', async (t) => {
  const link = (name: string) => [
    { linkedType: 'JournalEntry', linkedName: name },
  ];
  const PART = 2_500_000;
  // January's payment names its own quarter, or it goes to the oldest tax.
  for (const currency of CURRENCIES)
    for (const own of [true, false])
      for (const [how, amount, last, first] of [
        // What is open of December's tax, and of 2027's first quarter.
        ['linked', TAX, ...(own ? [TAX, 0] : [0, TAX])],
        ['part of it', PART, ...(own ? [PART, 0] : [0, PART])],
        // More than December's: the rest is off the latest one before it.
        ['more', TAX + PART, ...(own ? [TAX, PART] : [PART, TAX])],
        ['no link', TAX, 0, TAX],
      ] as [string, number, number, number][]) {
        const c = await books(currency);
        await c.setAside('2026-12-28', TAX);
        const december = await c.pay('2026-12-28', paid(TAX));
        const quarter = await c.setAside('2027-01-02', TAX);
        await c.pay(
          '2027-01-03',
          paid(TAX),
          own ? { links: link(quarter) } : {}
        );
        await c.pay('2027-01-05', back(amount), {
          links: how === 'no link' ? [] : link(december),
        });
        const [was, is] = [await c.quarters(2026), await c.quarters(2027)];
        const what = `${currency}, ${how}, ${own ? 'own quarter' : 'oldest'}`;
        t.deepEqual(
          [
            n(was.quarters[3].unpaid),
            n(is.quarters[0].unpaid),
            n(is.openingOwed.unpaid ?? 0),
            (is.vndLedger ?? is.ledger).differences.length,
          ],
          [last, first, last, 0],
          `${what}: both years`
        );
        const open = async (asOf: string) => {
          const { of } = await c.calendar(asOf);
          return [
            'vn-cit-2026-Q4',
            'vn-cit-opening-2027',
            'vn-cit-2027-Q1',
          ].map((id) => n(of(id)?.unpaid ?? 0));
        };
        t.deepEqual(
          [await open('2027-12-15'), await open('2028-02-15')],
          [
            [last, 0, first],
            [0, last, first],
          ],
          `${what}: the calendar from 2026 and from 2027`
        );
        t.deepEqual(
          [(await returned(c, 2026)).g[1], (await returned(c, 2027)).g[1]],
          [TAX - last, TAX - first],
          `${what}: both returns`
        );
      }
});

test('400: a link names a payment of two years before', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-28', TAX);
    const old = await c.pay('2026-12-28', paid(TAX));
    await c.setAside('2027-06-30', TAX);
    await c.pay('2027-07-05', paid(TAX));
    await c.setAside('2028-01-02', TAX);
    await c.pay('2028-01-03', paid(TAX));
    const name = await c.pay('2028-01-05', back(TAX), {
      links: [{ linkedType: 'JournalEntry', linkedName: old }],
    });
    const q = await c.quarters(2028);
    t.deepEqual(
      [
        n((await c.quarters(2027)).quarters[1].unpaid),
        n(q.quarters[0].unpaid),
        (q.vndLedger ?? q.ledger).differences.map((d: Any) => [
          d.name,
          d.reason,
        ]),
      ],
      [0, 0, [[name, 'nothingToTakeBack']]],
      `${currency}: off no other payment, and named`
    );
    const { of } = await c.calendar('2028-01-31');
    t.deepEqual(
      ['vn-cit-2027-Q2', 'vn-cit-2028-Q1'].map((id) => n(of(id)?.unpaid ?? 0)),
      [0, 0],
      'nor in the calendar'
    );
  }
});

test('400: December’s contractor tax, named on either year’s page', async (t) => {
  const M = 1_000_000;
  // Paid for the contractor: December's 1, or 3 with 2 more of nobody's.
  for (const currency of CURRENCIES)
    for (const lists of [[], ['2026'], ['2027'], ['2026', '2027']])
      for (const much of [M, 3 * M]) {
        const c = await books(currency);
        await c.pay('2026-12-20', [
          ['331', M, 'Nhà cung cấp'],
          ['3334', -M],
        ]);
        await c.setAside('2026-12-31', 12 * M);
        const theirs = await c.pay('2027-01-12', paid(much));
        await c.pay('2027-01-20', paid(12 * M));
        await c.setAside('2027-03-31', 5 * M);
        await c.pay('2027-04-20', paid(5 * M));
        for (const year of lists) await c.saved(year, [theirs], '2027-01-25');
        const what = `${currency}, ${
          lists.join(' and ') || 'no list'
        }, ${much}`;
        const q = await c.quarters(2027);
        t.deepEqual(
          [
            n((await c.quarters(2026)).quarters[3].unpaid),
            n(q.quarters[0].unpaid),
            Number(q.openingOwed.amount) - Number(q.openingOwed.paid),
          ],
          [0, 0, 0],
          `${what}: nothing is open`
        );
        t.deepEqual(
          [(await returned(c, 2026)).g[1], (await returned(c, 2027)).g[1]],
          [12 * M, 5 * M + (lists.length ? 0 : much - M)],
          `${what}: G2 of both years`
        );
        for (const asOf of ['2027-12-15', '2028-01-15', '2028-04-15']) {
          const r = await c.calendar(asOf);
          t.deepEqual(
            [...r.obligations, ...r.unknown]
              .filter(
                (o: Any) => /^vn-(cit|fct)/.test(o.id) && Number(o.unpaid) > 0
              )
              .map((o: Any) => [o.id, n(o.unpaid)]),
            [],
            `${what}: nothing open in the calendar at ${asOf}`
          );
          if (asOf > '2028' && much === M)
            t.deepEqual(r.overpaid, [], `${what}: nor overpaid at ${asOf}`);
        }
      }
});

test('400: the contractors’ tax of the year before is listed once', async (t) => {
  const M = 1_000_000;
  // One marked as a foreign contractor has an item of its own.
  for (const currency of CURRENCIES)
    for (const marked of [true, false]) {
      const c = await books(currency);
      const party = marked ? 'Nhà thầu' : 'Nhà cung cấp';
      if (marked)
        await c.add('Party', {
          name: party,
          role: 'Supplier',
          currency: 'VND',
          defaultAccount: c.acc('331'),
          foreignContractor: true,
        });
      const december = await c.pay('2025-12-20', [
        ['331', M, party],
        ['3334', -M],
      ]);
      await c.setAside('2025-12-31', 12 * M);
      const seen = async (asOf: string) => {
        const r = await c.calendar(asOf);
        return [
          ...[`vn-fct-${december}`, 'vn-cit-opening-2026'].map((id) => {
            const o = r.of(id);
            const rate = !o || o.currency === 'VND' ? 1 : 25_000;
            return Number(o?.unpaid ?? 0) * rate;
          }),
          r.overpaid.length,
        ];
      };
      const what = `${currency}, ${party}`;
      const own = marked ? M : 0;
      // The window begins 12 months before: with December, and then without.
      t.deepEqual(await seen('2026-01-05'), [own, 13 * M - own, 0], what);
      t.deepEqual(await seen('2027-02-15'), [0, 13 * M, 0], `${what}, later`);
      const theirs = await c.pay('2026-01-12', paid(M));
      await c.saved('2026', [theirs], '2026-01-25');
      for (const asOf of ['2026-03-15', '2027-01-05', '2027-02-15'])
        t.deepEqual(
          await seen(asOf),
          [0, 12 * M, 0],
          `${what}, paid, at ${asOf}`
        );
    }
});

test('400: a list names what is no payment, or one of the year before', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    // 2 withheld, 1 of it paid in December; own quarter 4 of 12.
    await c.pay('2026-11-20', [
      ['331', 2 * M, 'Nhà cung cấp'],
      ['3334', -2 * M],
    ]);
    const own = await c.setAside('2026-12-20', 12 * M);
    const some = await c.pay('2026-12-22', paid(M));
    const rest = await c.pay('2027-01-12', paid(M));
    const first = await c.setAside('2027-03-20', 5 * M);
    await c.saved('2026', [some, own, first], '2027-01-25');
    await c.saved('2027', [rest, first], '2027-04-25');
    const q = await c.quarters(2027);
    const ledger = q.vndLedger ?? q.ledger;
    t.deepEqual(
      [
        n(q.openingOwed.amount),
        n(q.openingOwed.contractors.amount),
        n(q.openingOwed.contractors.paid),
        ledger.fct.payments.map((p: Any) => [p.name, n(p.ofOpening)]),
        n(q.quarters[0].setAside),
      ],
      [13 * M, M, M, [[rest, M]], 5 * M],
      currency
    );
    const asked = await c.quarters(2027, { fctPayments: [rest] });
    t.deepEqual(
      asked.openingOwed,
      q.openingOwed,
      'named in the call: the same'
    );
  }
});

test('400: what a refund’s links can name', async (t) => {
  const link = (...names: string[]) => ({
    links: names.map((name) => ({
      linkedType: 'JournalEntry',
      linkedName: name,
    })),
  });
  const M = 1_000_000;
  for (const currency of CURRENCIES) {
    const year = async (c: Any, y: number) => {
      const q = await c.quarters(y);
      return [
        n(q.quarters[y === 2026 ? 3 : 0].unpaid),
        n(q.openingOwed.unpaid ?? 0),
        (q.vndLedger ?? q.ledger).differences.map((d: Any) => d.reason),
      ];
    };
    /** Quarter 4 of 2026 and quarter 1 of 2027, both paid. */
    const both = async (inDecember = 0) => {
      const c = await books(currency);
      const set = await c.setAside('2026-12-28', TAX);
      const old = await c.pay('2026-12-28', paid(TAX));
      if (inDecember) await c.pay('2026-12-30', back(inDecember), link(old));
      const quarter = await c.setAside('2027-01-02', TAX);
      const mine = await c.pay('2027-01-03', paid(TAX), link(quarter));
      return { c, set, old, mine };
    };
    let x = await both();
    await x.c.pay('2027-01-05', back(TAX), link(x.set));
    t.deepEqual(
      [await year(x.c, 2026), await year(x.c, 2027)],
      [
        [0, 0, []],
        [TAX, 0, []],
      ],
      `${currency}: a set-aside of the year before is no payment: the latest`
    );
    x = await both();
    await x.c.pay('2027-01-05', back(TAX), link(x.old, x.mine));
    t.deepEqual(
      await year(x.c, 2027),
      [TAX, 0, []],
      `${currency}: a payment of each year: this year’s own`
    );
    // Some of December's comes back in December, the rest in January.
    x = await both(2 * M);
    await x.c.pay('2027-01-05', back(3 * M), link(x.old));
    t.deepEqual(
      [await year(x.c, 2026), await year(x.c, 2027)],
      [
        [5 * M, 0, []],
        [0, 3 * M + 2 * M, []],
      ],
      `${currency}: in both years`
    );

    // Paid before 2026, and it comes back in 2026.
    const c = await books(currency);
    await c.setAside('2025-12-20', TAX);
    const before = await c.pay('2025-12-22', paid(TAX));
    await c.setAside('2026-12-28', TAX);
    await c.pay('2026-12-29', paid(TAX));
    await c.pay('2026-12-30', back(TAX), link(before));
    t.deepEqual(
      await year(c, 2026),
      [0, 0, ['nothingToTakeBack']],
      `${currency}: a payment from before 2026: named`
    );

    // A balance overpaid on 1 January 2026 comes back a year later.
    const over = await books(currency);
    await over.pay('2025-12-22', paid(TAX));
    await over.setAside('2026-12-28', TAX);
    await over.pay('2027-01-05', back(TAX));
    t.deepEqual(
      [await year(over, 2026), await year(over, 2027)],
      [
        [TAX, 0, []],
        [0, TAX, []],
      ],
      `${currency}: what was overpaid before 2026 is owed again`
    );
  }
});

test('400: the year before ended overpaid, and money comes back', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES)
    for (const between of [false, true]) {
      const c = await books(currency);
      await c.setAside('2026-10-31', 100 * M);
      await c.pay('2026-11-10', paid(130 * M));
      const december = await c.pay('2026-12-10', paid(20 * M));
      const linked = () => ({
        links: [{ linkedType: 'JournalEntry', linkedName: december }],
      });
      await c.setAside('2027-01-02', 40 * M);
      await c.pay('2027-01-03', paid(40 * M));
      // 20 off December's, 40 off January's, 20 off November's: 10 stays over.
      if (between) {
        // The same money in two parts, and a payment between them.
        await c.pay('2027-01-05', back(30 * M), linked());
        await c.setAside('2027-01-06', 15 * M);
        await c.pay('2027-01-07', paid(15 * M));
        await c.pay('2027-01-09', back(50 * M), linked());
      } else await c.pay('2027-01-05', back(80 * M), linked());
      const what = `${currency}, ${between ? 'in two parts' : 'at once'}`;
      const [was, is] = [await returned(c, 2026), await returned(c, 2027)];
      t.deepEqual(
        [was.g[1], ...is.g],
        // In two parts: 20 + 10, then 15 + 30 + 5; 25 stays over.
        between ? [125 * M, 25 * M, 0] : [110 * M, 10 * M, 0],
        `${what}: both returns`
      );
      const q = await c.quarters(2027);
      t.deepEqual(
        [n(q.quarters[0].unpaid), (q.vndLedger ?? q.ledger).differences.length],
        [between ? 55 * M : 40 * M, 0],
        `${what}: quarter 1`
      );
    }
});

test('400: a refusal names the year it comes from', async (t) => {
  const c = await books('USD');
  // A cost of 2025 in dollars, without a rate: 2026 needs it, 2027 doesn't.
  await c.entry('2025-11-05', [
    ['6422', 100],
    ['1121-01', -100],
  ]);
  await c.setAside('2026-12-20', TAX);
  const old = await c.pay('2026-12-28', paid(TAX));
  t.ok(await c.quarters(2027), 'read, while nothing came back');
  const name = await c.pay('2027-01-05', back(TAX), {
    links: [{ linkedType: 'JournalEntry', linkedName: old }],
  });
  const e = await c.quarters(2027).then(
    () => null,
    (x: Any) => x
  );
  t.equal(e?.details?.year, 2026);
  t.ok(
    String(e?.message).startsWith(
      `For 2026, read because money came back in 2027 (${name}): `
    ),
    String(e?.message)
  );
});

test('400: of an earlier year, and a balance overpaid', (t) => {
  const p = { name: 'P', date: '2027-01-03', amount: 9n };
  const b = { name: 'B', date: '2027-01-05', amount: 10n, links: ['old'] };
  const { left, opening, beyond } = takeBack([p], [{ ...b, earlier: 6n }], 6n);
  t.deepEqual(
    [left.get('P'), opening[0].amount, beyond],
    [5n, 6n, []],
    'the balance is what was of the earlier year; the rest is off this one'
  );
  const more = takeBack([p], [{ ...b, earlier: 6n }], 2n);
  t.deepEqual(
    [more.left.get('P'), more.opening[0].amount, more.beyond[0].amount],
    [5n, 2n, 4n],
    'what the balance doesn’t cover is owed again'
  );
  t.end();
});

test('400: a contractor’s tax and the balance on 1 January', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES) {
    const theirs: Line[] = [
      ['331', M, 'Nhà cung cấp'],
      ['3334', -M],
    ];
    // Named in the year after: it pays nothing of this year's opening.
    const c = await books(currency);
    await c.pay('2025-12-20', theirs);
    await c.pay('2026-12-20', theirs);
    const late = await c.pay('2027-01-12', paid(M));
    await c.saved('2027', [late], '2027-01-25');
    t.deepEqual(
      [
        n((await c.quarters(2026)).openingOwed.paid),
        n((await c.quarters(2027)).openingOwed.contractors.paid),
      ],
      [0, M],
      `${currency}: paid a year later`
    );
    // The company had overpaid: 1 January owes less than the contractors' tax.
    const less = await books(currency);
    await less.pay('2025-11-05', paid(400_000));
    await less.pay('2025-12-20', theirs);
    const pay = await less.pay('2026-01-12', paid(M));
    await less.saved('2026', [pay], '2026-01-25');
    const q = await less.quarters(2026);
    t.deepEqual(
      [
        q.openingOwed.amount,
        q.openingOwed.contractors.amount,
        q.openingOwed.paid,
      ].map(n),
      [600_000, M, 600_000],
      `${currency}: what the balance hides of it`
    );
    // Paid in November for September: it leaves December's whole.
    const more = await books(currency);
    await more.pay('2026-09-20', theirs);
    const november = await more.pay('2026-11-10', paid(M));
    await more.pay('2026-12-20', theirs);
    const january = await more.pay('2027-01-12', paid(M));
    await more.saved('2026', [november, january], '2027-01-25');
    const { contractors } = (await more.quarters(2027)).openingOwed;
    t.deepEqual(
      [contractors.amount, contractors.paid].map(n),
      [M, M],
      `${currency}: September’s, paid in November, isn’t taken off December’s`
    );
    // Named on the page of the year before it alone, which offers it as well.
    const two = await books(currency);
    await two.pay('2027-10-10', theirs);
    const named = await two.pay('2027-11-10', paid(M));
    await two.setAside('2027-12-31', 12 * M);
    await two.saved('2026', [named], '2027-11-25');
    const opening = (await two.quarters(2028)).openingOwed;
    t.deepEqual(
      [n(opening.amount), n(opening.contractors?.amount ?? 0)],
      [12 * M, 0],
      `${currency}: paid in November, whichever page says whose it was`
    );
  }
});

test('400: own tax overpaid, and a contractor’s open, on 1 January', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES)
    for (const [how, dec, jan] of [
      ['theirs open', false, false],
      ['theirs paid in December, unnamed', true, false],
      ['the same, and theirs of January', true, true],
      ['theirs open, and of January', false, true],
    ] as [string, boolean, boolean][])
      for (const lists of [[], ['2026'], ['2027'], ['2026', '2027']]) {
        const c = await books(currency);
        const withhold = (date: string) =>
          c.pay(date, [
            ['331', M, 'Nhà cung cấp'],
            ['3334', -M],
          ]);
        await c.pay('2026-12-15', paid(10 * M));
        await withhold('2026-12-20');
        if (dec) await c.pay('2026-12-22', paid(M));
        if (jan) await withhold('2027-01-03');
        const names = [];
        // What is open of theirs in January: paid on the 5th, and named.
        const due = (dec ? 0 : 1) + (jan ? 1 : 0);
        for (let i = 0; i < due; i++)
          names.push(await c.pay('2027-01-05', paid(M)));
        await c.setAside('2027-03-20', 5 * M);
        await c.pay('2027-04-20', paid(5 * M));
        for (const year of lists) await c.saved(year, names, '2027-01-25');
        const what = `${currency}, ${how}, ${lists.join(' and ') || 'no list'}`;
        const { g } = await returned(c, 2027);
        // Nobody named January's: it counts as the company's own.
        const own = lists.length ? 0 : due * M;
        t.equal(
          Number(g[0]) + Number(g[1]),
          (dec ? 10 : lists.length ? 10 : 9) * M + 5 * M + own,
          `${what}: G1 and G2 together`
        );
        if (lists.length) t.deepEqual(g, [10 * M, 5 * M], what);
        t.equal(n((await c.quarters(2027)).quarters[0].unpaid), 0, what);
        const r = await c.calendar('2028-01-15');
        t.deepEqual(
          [...r.obligations, ...r.unknown]
            .filter(
              (o: Any) =>
                /^vn-(cit|fct)/.test(o.id) && Number(o.unpaid ?? 0) > 0
            )
            .map((o: Any) => o.id),
          [],
          `${what}: nothing open in the calendar`
        );
      }
});

test('400: the 1 January balance, with more than one thing in it', async (t) => {
  const M = 1_000_000;
  const theirs: Line[] = [
    ['331', M, 'Nhà cung cấp'],
    ['3334', -M],
  ];
  for (const currency of CURRENCIES) {
    // Own tax open, a contractor's of December and of January, both paid.
    const two = await books(currency);
    await two.setAside('2026-12-15', 12 * M);
    await two.pay('2026-12-20', theirs);
    await two.pay('2027-01-04', theirs);
    const names = [
      await two.pay('2027-01-12', paid(M)),
      await two.pay('2027-01-13', paid(M)),
    ];
    await two.saved('2027', names, '2027-01-25');
    const { openingOwed } = await two.quarters(2027);
    t.deepEqual(
      [openingOwed.amount, openingOwed.paid, openingOwed.contractors.paid].map(
        n
      ),
      [13 * M, M, M],
      `${currency}: the second payment is for January’s`
    );

    // Own overpaid by 10; theirs of March isn't what January's payment was for.
    const later = await books(currency);
    await later.pay('2026-12-15', paid(10 * M));
    await later.pay('2026-12-20', theirs);
    const jan = await later.pay('2027-01-05', paid(M));
    await later.pay('2027-03-10', theirs);
    await later.saved('2027', [jan], '2027-03-25');
    t.deepEqual(
      (await returned(later, 2027)).g,
      [10 * M, 0],
      `${currency}: G1, with theirs of March open`
    );

    // Own overpaid by 10, then 12 of it comes back: 2 are owed again.
    const again = await books(currency);
    await again.setAside('2026-12-10', 5 * M);
    const own = await again.pay('2026-12-15', paid(15 * M));
    await again.pay('2026-12-20', theirs);
    const one = await again.pay('2027-01-05', paid(M));
    await again.pay('2027-01-08', back(12 * M), {
      links: [{ linkedType: 'JournalEntry', linkedName: own }],
    });
    await again.saved('2027', [one], '2027-01-25');
    const q = await again.quarters(2027);
    t.deepEqual(
      [
        n(q.openingOwed.unpaid),
        (await returned(again, 2027)).g,
        Number(
          (await again.calendar('2028-02-15')).of('vn-cit-opening-2027')?.unpaid
        ),
      ],
      [2 * M, [0, 0], 2 * M],
      `${currency}: owed again, beside a contractor’s`
    );

    // More comes back than December's payment has left: the rest is nobody's.
    const most = await books(currency);
    await most.setAside('2026-12-10', 12 * M);
    const december = await most.pay('2026-12-15', paid(12 * M));
    const link = () => ({
      links: [{ linkedType: 'JournalEntry', linkedName: december }],
    });
    await most.pay('2026-12-28', back(2 * M), link());
    await most.pay('2027-01-08', back(12 * M), link());
    const x = await most.quarters(2027);
    t.deepEqual(
      [
        n(x.openingOwed.unpaid),
        (x.vndLedger ?? x.ledger).differences.map((d: Any) => [
          d.reason,
          n(d.amount),
        ]),
      ],
      [12 * M, [['nothingToTakeBack', 2 * M]]],
      `${currency}: what no payment stood for`
    );
  }
});

test('400: money back that names no payment of before is off the balance', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES)
    for (const names of [
      'nothing',
      'this year’s payment',
      'an old set-aside',
    ]) {
      const c = await books(currency);
      const old = await c.setAside('2026-12-10', 12 * M);
      await c.pay('2026-12-15', paid(22 * M));
      // A contractor's tax, still open on 1 January: it hides 1 of the 10.
      await c.pay('2026-12-20', [
        ['331', M, 'Nhà cung cấp'],
        ['3334', -M],
      ]);
      const theirs = await c.pay('2027-01-05', paid(M));
      await c.setAside('2027-01-31', 5 * M);
      const own = await c.pay('2027-02-01', paid(5 * M));
      const about = { nothing: '', 'this year’s payment': own }[names] ?? old;
      await c.pay(
        '2027-02-10',
        back(10 * M),
        about
          ? { links: [{ linkedType: 'JournalEntry', linkedName: about }] }
          : {}
      );
      await c.saved('2027', [theirs], '2027-02-15');
      const q = await c.quarters(2027);
      const calendar = await c.calendar('2028-02-15');
      t.deepEqual(
        [
          n(q.quarters[0].unpaid),
          Number(q.openingOwed?.unpaid ?? 0),
          n(calendar.of('vn-cit-2027-Q1')?.unpaid),
          Number(calendar.of('vn-cit-opening-2027')?.unpaid ?? 0),
        ],
        [0, 0, 0, 0],
        `${currency}: it names ${names}`
      );
    }
});

test('400: a payment for the next year’s quarter, and more', async (t) => {
  const M = 1_000_000;
  for (const currency of CURRENCIES)
    for (const rest of [0, 2 * M]) {
      const c = await books(currency);
      await c.setAside('2026-12-28', TAX);
      // Of quarter 1's 5, `rest` is 2026's tax, booked late.
      const quarter = await c.setAside('2027-03-20', 5 * M);
      await c.pay('2027-04-20', paid(7 * M), {
        links: [{ linkedType: 'JournalEntry', linkedName: quarter }],
      });
      if (rest)
        await c.add('CitReturnChoice', {
          choice: 'priorYearInQ1',
          year: '2027',
          value: String(rest),
          approverId: 'Owner',
          reason: 'test',
          actionId: 'x',
        });
      const q = await c.quarters(2026);
      const [row] = (q.vndLedger ?? q.ledger).payments;
      t.deepEqual(
        [n(q.quarters[3].paid), n(row.settles.notThisYear)],
        [2 * M + rest, 5 * M - rest],
        `${currency}, ${rest}: its quarter first, the rest is 2026’s`
      );
    }
});

test('400: tax of an earlier year is overdue after 31 March', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2025-12-31', TAX);
    const seen = async (asOf: string, year = 2026) => {
      const r = await c.calendar(asOf);
      const o = r.of(`vn-cit-opening-${year}`);
      return [
        o?.status,
        o?.date.used,
        (o?.ask ?? []).filter((x: string) => x.startsWith('Part of it')).length,
        r.spendable.undated ?? [],
      ];
    };
    const day = '2026-03-31';
    t.deepEqual(await seen('2026-02-15'), ['unpaid', day, 1, []], currency);
    t.deepEqual(await seen('2026-03-31'), ['unpaid', day, 1, []], 'that day');
    t.deepEqual(await seen('2026-04-01'), ['overdue', day, 0, []], 'after it');
    t.deepEqual(await seen('2027-02-10'), ['overdue', day, 0, []], 'later');
    const { spendable } = await c.calendar('2027-02-10');
    t.equal(
      n((currency === 'VND' ? spendable : spendable.inVnd).dueWithin30.amount),
      TAX,
      'and due now'
    );
  }
});

test('400: tax owed from before is in the calendar’s list', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.setAside('2026-12-31', TAX);
    const seen = async (asOf: string) => {
      const r = await c.calendar(asOf);
      const o = r.obligations.find(
        (x: Any) => x.queue === 'vn-cit' && n(x.unpaid)
      );
      return o && [o.id, n(o.unpaid), o.ask?.length ?? 0];
    };
    t.deepEqual(
      await seen('2028-02-15'),
      ['vn-cit-opening-2027', TAX, 0],
      currency
    );
    // A payment that may be a contractor's: the question stands beside it.
    await c.pay('2028-02-16', [
      ['331', 1_000_000, 'Nhà cung cấp'],
      ['3334', -1_000_000],
    ]);
    await c.pay('2028-02-17', paid(TAX, 11_000));
    t.deepEqual(await seen('2028-02-20'), ['vn-cit-opening-2027', TAX, 1]);
    const plain = await books(currency);
    await plain.setAside('2026-12-31', TAX);
    await plain.pay('2028-02-17', paid(TAX));
    const r = await plain.calendar('2028-02-20');
    t.equal(n(r.of('vn-cit-opening-2027').unpaid), 0, 'paid');
    // What can be spent: cash less this tax (issue 393: in dollar books the
    // two aren't taken together).
    const cash = await books(currency);
    await cash.pay('2026-09-01', [
      ['bank', 100_000_000],
      ['4111', -100_000_000],
    ]);
    await cash.setAside('2026-12-31', TAX);
    const { spendable } = await cash.calendar('2028-02-15');
    t.deepEqual(
      [n(spendable.spendable), n(spendable.inVnd?.total), spendable.undated],
      currency === 'VND' ? [100_000_000 - TAX, undefined, []] : [null, TAX, []],
      'and off what can be spent'
    );
  }
});

test('400: the list of either year speaks of a payment', async (t) => {
  for (const currency of CURRENCIES) {
    const c = await books(currency);
    await c.pay('2026-12-20', [
      ['331', 1_000_000, 'Nhà cung cấp'],
      ['3334', -1_000_000],
    ]);
    await c.setAside('2027-03-31', TAX);
    const theirs = await c.pay('2027-01-05', paid(1_000_000));
    await c.pay('2027-01-06', paid(TAX, 11_000));
    const first = async () => n((await c.quarters(2027)).quarters[0].unpaid);
    t.equal(await first(), TAX, `${currency}: nobody said, so it is asked`);
    // On the page of the year it was withheld in. Theirs settles the tax
    // that was open for them on 1 January, and the own one the quarter.
    await c.saved('2026', [theirs], '2027-01-10');
    t.equal(await first(), 0, 'said once, for both years');
  }
});

test('400: entries of one day are taken in their order', (t) => {
  const p = (name: string) => ({ name, date: '2026-10-01', amount: 3n });
  const { left } = takeBack(
    [p('JV-1002'), p('JV-999')],
    [{ ...p('JV-1003'), links: [] }],
    0n
  );
  t.deepEqual([left.get('JV-999'), left.get('JV-1002')], [3n, 0n]);
  t.end();
});

test('400: close', async (t) => {
  await closeAll();
  t.end();
});
