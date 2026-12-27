/**
 * [22] of the VAT return from the books is [43] of the return before: without
 * foreign contractors' VAT on 1331 that no return deducts, with what one
 * deducted and nobody booked, and less a refund booked in the period. The
 * rule and its cases are finance-architect's (RULE-22, 2026-12-25). Made-up
 * companies, amounts in thousands of đồng.
 */
import test from 'tape';
import { dateFromISO } from '../money';
import { getVatReturnTool } from '../tools/vatReturn';
import { taxCalendar } from '../finance/taxCalendar';
import { Any, closeAll, make } from './vatCompany287';
import { at, carriedAt, on1331At } from './vatReturnMoment';

const T = 1000;
type Row = [code: string, amount: number, party?: string];
type Book = Awaited<ReturnType<typeof company>>;

const company = async (listed: Record<string, string[]> = { 2026: ['X'] }) => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  const add = async (schemaName: string, values: Any) => {
    const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  // No VAT is withheld for "Office here"; nobody has said for "No terms".
  for (const [name, fctVatGroup] of [
    ['X', 'services'],
    ['Y', 'services'],
    ['Office here', 'notSubject'],
    ['No terms', null],
  ])
    await add('Party', {
      name,
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      ...(fctVatGroup ? { fctVatGroup } : {}),
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
  for (const [year, names] of Object.entries(listed))
    await add('FctReturnChoice', {
      year,
      choice: 'fctContractors',
      value: JSON.stringify(names),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'x',
    });
  /** `tax`: another template; null: a bill without VAT. */
  const invoice = async (
    party: string,
    date: string,
    vat: number,
    tax?: string | null
  ) => {
    const sale = party === 'KH';
    const doc = await add(sale ? 'SalesInvoice' : 'PurchaseInvoice', {
      party,
      account: c.acc(sale ? '131' : '331'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * T),
          tax: tax === undefined ? (sale ? 'VAT-10-OUT' : 'VAT-10-IN') : tax,
          account: c.acc(sale ? '5111' : '6422'),
        },
      ],
    });
    await doc.submit();
    return doc.name as string;
  };
  const post = async (
    date: string,
    rows: Row[],
    link?: string,
    linkedType = 'PurchaseInvoice'
  ) => {
    const doc = await add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, party]) => ({
        account: c.acc(code),
        ...(party ? { party } : {}),
        [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount) * T),
      })),
      links: link ? [{ linkedType, linkedName: link }] : [],
    });
    await doc.submit();
    return doc.name as string;
  };
  const withhold = (date: string, vat = 800, party = 'X') =>
    post(date, [
      ['331', vat * 20, party],
      ['33311', -vat],
      ['1121', -vat * 19],
    ]);
  const book = (date: string, vat = 800, party = 'X') =>
    post(date, [
      ['1331', vat],
      ['331', -vat, party],
    ]);
  let monthly = false;
  const ret = async (period: string, more: Any = {}) => {
    const r = JSON.parse(
      JSON.stringify(
        await getVatReturnTool.run({ fyo } as Any, { period, ...more } as Any)
      )
    );
    return {
      line: (id: string) =>
        Number(r.indicators.find((i: Any) => i.id === id)?.value) / T,
      issue: (code: string) =>
        r.issues.find((i: Any) => i.code === code) as Any,
      codes: r.issues.map((i: Any) => i.code) as string[],
      unnamed: r.issues.filter(
        (i: Any) => i.code === 'CONTRACTOR_VAT_ENTRY_UNNAMED'
      ) as Any[],
      on22: r.indicators.find((i: Any) => i.id === '22') as Any,
    };
  };
  const calendar = async (asOf: string) => {
    if (!monthly) {
      monthly = true;
      await add('TaxFilingChoice', {
        choice: 'vatFrequency',
        value: JSON.stringify([{ from: '2026-07', months: 1 }]),
        approverId: 'Owner',
      });
    }
    const r = JSON.parse(
      JSON.stringify(
        await taxCalendar({ fyo } as Any, { horizon: '13weeks', asOf } as Any)
      )
    );
    return {
      due: (period: string) =>
        thousands(
          [...r.obligations, ...r.credits].find(
            (o: Any) => o.id === `vn-vat-${period}`
          )?.amount ?? 0
        ),
      issue: (code: string) =>
        r.issues.find((i: Any) => i.code === code) as Any,
      ties: r.ties.find((x: Any) => x.queue === 'vn-vat').ties as boolean,
    };
  };
  return { ...c, add, invoice, post, withhold, book, ret, calendar };
};
const thousands = (v: unknown) => Number(v) / T;

test('391: [22] from the books is the last [43], whatever 1331 has', async (t) => {
  // The customer check: own credit 510; X's bill has 1,000; 800 is withheld.
  const cases: [string, number, (c: Book) => Promise<unknown>][] = [
    [
      'the bill, and the 800 not booked',
      800,
      (c) => c.invoice('X', '2026-11-05', 1000),
    ],
    [
      'the bill, and the 800 booked',
      0,
      async (c) => {
        await c.invoice('X', '2026-11-05', 1000);
        await c.book('2026-11-21');
      },
    ],
    [
      'the 800 booked, the bill taken off',
      0,
      async (c) => {
        const bill = await c.invoice('X', '2026-11-05', 1000);
        await c.book('2026-11-21');
        await c.post(
          '2026-11-22',
          [
            ['331', 1000, 'X'],
            ['1331', -1000],
          ],
          bill
        );
      },
    ],
    ['no VAT on the bill, not booked', 800, async () => undefined],
    [
      'no VAT on the bill, booked twice',
      0,
      async (c) => {
        await c.book('2026-11-21');
        await c.book('2026-11-22');
      },
    ],
    ['half of it booked', 400, (c) => c.book('2026-11-21', 400)],
  ];
  for (const paid of [false, true])
    for (const [what, added, run] of cases) {
      const c = await company();
      const name = `${what}${paid ? ', paid to the State' : ''}`;
      await c.invoice('NCC', '2026-11-03', 710);
      await c.invoice('KH', '2026-11-04', 200);
      const voucher = await c.withhold('2026-11-20');
      await run(c);
      if (paid)
        await c.post(
          '2026-11-28',
          [
            ['33311', 800],
            ['1121', -800],
          ],
          voucher,
          'JournalEntry'
        );
      const last = await c.ret('2026-11');
      const r = await c.ret('2026-12');
      t.deepEqual([last.line('43'), r.line('22')], [1310, 1310], name);
      const said = r.issue('CONTRACTOR_VAT_ADDED_TO_22');
      t.equal(
        thousands(said?.amount ?? 0),
        added,
        `${name}: says what it adds`
      );
      if (added)
        t.deepEqual(
          said.contractors.map((x: Any) => [x.party, x.months.join()]),
          [['X', '2026-11']],
          `${name}: for whom, and from when`
        );
      t.notOk(r.codes.includes('CONTRACTOR_VAT_IN_22'), `${name}: it is sure`);
      const stated = await c.ret('2026-12', { carriedForwardIn: '5000' });
      t.deepEqual(
        [stated.line('22'), stated.issue('CONTRACTOR_VAT_ADDED_TO_22')],
        [5, undefined],
        `${name}: a stated [43] wins`
      );
      await closeAll();
    }
});

test('391: [22] over a year’s end, by quarter, and for several contractors', async (t) => {
  const c = await company({ 2026: ['X', 'Y'], 2027: [] });
  await c.invoice('NCC', '2026-11-03', 710);
  await c.withhold('2026-10-20', 300);
  await c.withhold('2026-11-20', 500);
  await c.withhold('2026-12-20', 200, 'Y');
  await c.book('2026-12-21', 400);
  const r = await c.ret('2027-01');
  t.equal(r.line('22'), 1710, 'chosen for 2026 only');
  t.equal((await c.ret('2026-12')).line('43'), 1710, 'December’s [43]');
  t.equal((await c.ret('2026-Q4')).line('43'), 1710, 'by quarter too');
  t.equal((await c.ret('2027-Q1')).line('22'), 1710);
  const said = r.issue('CONTRACTOR_VAT_ADDED_TO_22');
  t.deepEqual(
    said.contractors.map((x: Any) => [
      x.party,
      thousands(x.amount),
      x.months.join(),
    ]),
    [
      ['X', 400, '2026-11'],
      ['Y', 200, '2026-12'],
    ],
    'the oldest is booked first'
  );
  t.match(
    said.message,
    /400000\.00 for X \(2026-11\); 200000\.00 for Y \(2026-12\).*only if they were filed with it in \[24\].*use \[43\] of the return for the period just before this one, as first filed/
  );
  await closeAll();
  // Nobody chosen: no return deducts what is withheld.
  const none = await company({});
  await none.invoice('NCC', '2026-11-03', 710);
  await none.withhold('2026-11-20');
  const n = await none.ret('2026-12');
  t.notOk(n.issue('CONTRACTOR_VAT_NOT_IN_22'), 'July 2026 is the limit');
  t.deepEqual(
    [n.line('22'), n.codes.includes('CONTRACTOR_VAT_ADDED_TO_22')],
    [710, false],
    'none chosen'
  );
  const named = await none.ret('2026-12', { fctContractors: [{ party: 'X' }] });
  t.equal(named.line('22'), 1510, 'named in the request, for all periods');
  await closeAll();
});

test('391: withheld before the form, or by another method', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-06-03', 710);
  await c.withhold('2026-06-20', 100);
  await c.withhold('2026-07-20', 200);
  await c.book('2026-07-21', 60);
  const r = await c.ret('2026-08');
  t.equal(r.line('22'), 910, 'June’s isn’t added; July’s is booked first');
  const early = r.issue('CONTRACTOR_VAT_NOT_IN_22');
  t.deepEqual(
    [thousands(early.amount), early.contractors[0].months],
    [100, ['2026-06']]
  );
  t.match(
    early.message,
    /before 2026-07-01.*If a return deducted it, \[22\] is too low/
  );
  await closeAll();
  const direct = await company();
  for (const [method, effectiveFrom] of [
    ['direct', '2026-08-01'],
    ['deduction', '2026-09-01'],
  ])
    await direct.set({ vatMethod: { method, effectiveFrom } });
  await direct.withhold('2026-07-20', 100);
  await direct.withhold('2026-08-20', 200);
  await direct.withhold('2026-09-20', 400);
  const back = await direct.ret('2026-09');
  t.equal(back.line('22'), 0, 'nothing comes back after another method');
  const said = back.issue('CONTRACTOR_VAT_NOT_IN_22');
  t.equal(thousands(said.amount), 300, 'it is named');
  t.match(
    said.message,
    /before 2026-09-01, when .* wasn't on 1331 by that day/
  );
  t.equal((await direct.ret('2026-10')).line('22'), 400, 'September’s is');
  await closeAll();
});

test('391: after a change of method, new entries are for new VAT', async (t) => {
  // finance-architect's: 100 withheld in July, the direct method in August.
  // What is booked from September on is September's first.
  for (const [what, moves, left = 100, line22 = 200] of [
    [
      'withheld and booked',
      [
        ['w', '09-10', 200],
        ['b', '09-20', 200],
      ],
    ],
    [
      'half of it booked',
      [
        ['w', '09-10', 200],
        ['b', '09-20', 100],
      ],
    ],
    [
      'booked before it is withheld',
      [
        ['b', '09-05', 200],
        ['w', '09-10', 200],
      ],
    ],
    ['not booked', [['w', '09-10', 200]]],
    [
      'more booked than September’s: July’s is next',
      [
        ['w', '09-10', 200],
        ['b', '09-20', 250],
      ],
      50,
      // What is booked stays in the books' credit until it is moved to cost,
      // as the company's own VAT from before the change does.
      250,
    ],
    [
      'booked before the change: July’s',
      [
        ['b', '07-25', 100],
        ['w', '09-10', 200],
      ],
      0,
      300,
    ],
  ] as [string, ['w' | 'b', string, number][], number?, number?][]) {
    const c = await company();
    for (const [method, effectiveFrom] of [
      ['direct', '2026-08-01'],
      ['deduction', '2026-09-01'],
    ])
      await c.set({ vatMethod: { method, effectiveFrom } });
    await c.withhold('2026-07-20', 100);
    for (const [move, day, vat] of moves)
      await (move === 'w' ? c.withhold : c.book)(`2026-${day}`, vat);
    const r = await c.ret('2026-10');
    t.equal(r.line('22'), line22, what);
    const old = r.issue('CONTRACTOR_VAT_NOT_IN_22');
    t.deepEqual(
      old && [
        thousands(old.amount),
        old.contractors[0].months,
        old.afterMethod,
      ],
      left ? [left, ['2026-07'], true] : undefined,
      `${what}: what is left of July’s is named`
    );
    if (old) {
      t.match(
        old.message,
        /changed its VAT method.*belongs in cost.*accountant/
      );
      t.doesNotMatch(old.message, /\[43\]/, 'not sent to July’s [43]');
    }
    const cal = await c.calendar('2026-11-10');
    t.equal(cal.due('2026-10'), -line22, `${what}: so has the calendar`);
    await closeAll();
  }
});

test('391: whose VAT is added', async (t) => {
  const c = await company({ 2026: ['X', 'Y', 'Office here', 'No terms'] });
  await c.invoice('NCC', '2026-08-03', 710);
  await c.withhold('2026-08-20', 50, 'No terms');
  await c.book('2026-08-21', 60, 'Office here');
  await c.withhold('2026-08-22', 30, 'Office here');
  const first = await c.ret('2026-10');
  t.deepEqual(
    [first.line('22'), first.issue('CONTRACTOR_VAT_ADDED_TO_22')],
    [770, undefined],
    'none without terms, nor of one for whom none is withheld'
  );
  await c.withhold('2026-08-24', 200, 'Y');
  await c.withhold('2026-09-01', 100);
  await c.withhold('2026-09-15', 200);
  await c.book('2026-09-20', 300);
  await c.withhold('2026-10-01', 400);
  const r = await c.ret('2026-10');
  t.equal(r.line('22'), 1270, 'the first day of the period isn’t before it');
  const parts = (x: Any) =>
    x
      .issue('CONTRACTOR_VAT_ADDED_TO_22')
      .contractors.map((y: Any) => [y.party, thousands(y.amount), y.months]);
  t.deepEqual(parts(r), [['Y', 200, ['2026-08']]], 'booked for X, not for Y');
  await c.withhold('2026-10-20', 100);
  t.deepEqual(
    parts(await c.ret('2026-11')),
    [
      ['X', 500, ['2026-10']],
      ['Y', 200, ['2026-08']],
    ],
    'a month once'
  );
  await closeAll();
});

test('391: one entry for two contractors', async (t) => {
  for (const [what, run] of [
    [
      'booked',
      async (c) => {
        await c.post('2026-08-06', [
          ['1331', 320],
          ['331', -200, 'X'],
          ['331', -120, 'Y'],
        ]);
        await c.withhold('2026-08-20', 200);
        await c.withhold('2026-08-21', 200, 'Y');
      },
    ],
    [
      'withheld',
      async (c) => {
        await c.post('2026-08-06', [
          ['331', 4800, 'X'],
          ['331', 1600, 'Y'],
          ['33311', -320],
          ['1121', -6080],
        ]);
        await c.book('2026-08-20', 240);
      },
    ],
  ] as [
    string,
    (c: Awaited<ReturnType<typeof company>>) => Promise<unknown>
  ][]) {
    const c = await company({ 2026: ['X', 'Y'] });
    await run(c);
    const { contractors } = (await c.ret('2026-10')).issue(
      'CONTRACTOR_VAT_ADDED_TO_22'
    );
    t.deepEqual(
      contractors.map((x: Any) => [x.party, thousands(x.amount)]),
      [['Y', 80]],
      `${what}: each has their own part`
    );
    await closeAll();
  }
});

test('391: the calendar says what nobody has booked', async (t) => {
  // Chosen for 2026 only; the calendar's first month is in 2027.
  const c = await company({ 2026: ['X'], 2027: [] });
  await c.invoice('NCC', '2026-08-03', 710);
  await c.withhold('2026-10-20', 300);
  const cal = await c.calendar('2027-04-10');
  t.equal(cal.due('2027-03'), -1010);
  t.equal((await c.ret('2027-04')).line('22'), 1010, 'as the return');
  t.ok(cal.ties, 'it ties');
  const said = cal.issue('CONTRACTOR_VAT_IN_CREDIT');
  t.deepEqual(
    [thousands(said.amount), said.contractors[0].months],
    [300, ['2026-10']]
  );
  t.match(said.message, /only if the returns .* more VAT to pay than shown/);
  await c.book('2027-04-05', 300);
  t.notOk(
    (await c.calendar('2027-04-10')).issue('CONTRACTOR_VAT_IN_CREDIT'),
    'booked since'
  );
  await closeAll();
  // Two years on, the first month listed is in 2028: 2026's list still counts.
  const d = await company({ 2026: ['X'], 2027: [], 2028: [] });
  await d.invoice('NCC', '2026-08-03', 710);
  await d.withhold('2026-10-20', 300);
  const late = await d.calendar('2029-01-10');
  t.equal(late.due('2028-12'), -1010, 'withheld long before the first month');
  await closeAll();
});

test('391: a refund booked in the period, and [42]', async (t) => {
  const refund = (c: Book, date: string, amount: number, to = '1388') =>
    c.post(date, [
      [to, amount],
      ['1331', -amount],
    ]);
  const cases: [
    what: string,
    taken: [date: string, amount: number][],
    asked: number | null,
    lines: number[],
    said: number[] | null
  ][] = [
    ['none', [], null, [100, 0, 100], null],
    ['no [42]', [['2026-10-31', 60]], null, [40, 0, 40], [60, 0, 60, 0]],
    ['its own [42]', [['2026-10-31', 60]], 60, [100, 60, 40], [60, 60, 0, 0]],
    ['[42] of less', [['2026-10-31', 60]], 40, [80, 40, 40], [60, 40, 20, 0]],
    ['[42] of more', [['2026-10-31', 60]], 90, [100, 90, 10], [60, 60, 0, 0]],
    [
      'more than [22]',
      [
        ['2026-10-01', 90],
        ['2026-10-31', 60],
      ],
      null,
      [0, 0, 0],
      [150, 0, 100, 50],
    ],
    ['booked before it', [['2026-09-30', 60]], null, [40, 0, 40], null],
    ['booked after it', [['2026-11-01', 60]], null, [100, 0, 100], null],
  ];
  for (const [what, taken, asked, lines, said] of cases) {
    const c = await company({});
    await c.invoice('NCC', '2026-08-03', 100);
    for (const [date, amount] of taken) await refund(c, date, amount);
    for (const period of [
      '2026-10',
      ...(/before|after/.test(what) ? [] : ['2026-Q4']),
    ]) {
      const r = await c.ret(
        period,
        asked === null ? {} : { refundRequested: String(asked * T) }
      );
      t.deepEqual(['22', '42', '43'].map(r.line), lines, `${what}, ${period}`);
      const issue = r.issue('VAT_OFF_1331_IN_PERIOD');
      t.deepEqual(
        issue
          ? [
              issue.amount,
              issue.ownRefund,
              issue.takenOff22,
              issue.beyond22,
            ].map(thousands)
          : null,
        said,
        `${what}, ${period}: what it says`
      );
      if (said) {
        t.equal(
          /If this return itself asks for that refund/.test(issue.message),
          asked === null && said[2] > 0,
          `${what}: asks for [42] only if there is none`
        );
        t.equal(/The form has no line for it/.test(issue.message), said[3] > 0);
        t.equal(!!issue.asks42, asked === null && said[2] > 0);
        t.equal(/can't be told apart/.test(issue.message), said[1] > 0);
      }
    }
    await closeAll();
  }
});

test('391: a refund that a second entry takes back', async (t) => {
  for (const [back, line22, off] of [
    [60, 710, null],
    [50, 650, 60],
  ] as const) {
    const c = await company();
    await c.invoice('NCC', '2026-08-03', 710);
    await c.post('2026-10-05', [
      ['1121', 60],
      ['1331', -60],
    ]);
    await c.post('2026-10-06', [
      ['1331', back],
      ['1121', -back],
    ]);
    const r = await c.ret('2026-10');
    const issue = r.issue('VAT_OFF_1331_IN_PERIOD');
    t.deepEqual(
      [r.line('22'), issue ? thousands(issue.amount) : null],
      [line22, off],
      `${back} put back`
    );
    await closeAll();
  }
});

test('391: a large credit asks for a refund that isn’t booked', async (t) => {
  const ASKS = 'VAT_REFUND_NOT_BOOKED';
  for (const [vat, asks] of [
    [299_999, false],
    [300_000, true],
  ] as const) {
    const c = await company({});
    await c.invoice('NCC', '2026-08-03', vat);
    const r = await c.ret('2026-10');
    t.equal(!!r.issue(ASKS), asks, `${vat}`);
    if (asks)
      t.match(r.issue(ASKS).message, /still in this figure: ask the owner/);
    const stated = await c.ret('2026-10', { carriedForwardIn: '400000000' });
    t.notOk(stated.issue(ASKS), 'not of a stated figure');
    await closeAll();
  }
});

test('391: an entry that doesn’t say whose VAT it was', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-11-03', 710);
  await c.invoice('X', '2026-11-05', 300);
  const taken = await c.post('2026-11-08', [
    ['6422', 50],
    ['1331', -50],
  ]);
  const r = await c.ret('2026-12');
  t.equal(r.line('22'), 660, 'the company’s own');
  const asks = r.issue('CONTRACTOR_VAT_ENTRY_UNNAMED');
  t.deepEqual([asks.entries, asks.countedAs], [[taken], 'own']);
  t.match(
    asks.message,
    /If it was on one of those bills, \[22\] from the books is too low by it\./
  );
  await c.withhold('2026-11-20', 80);
  await c.post('2026-11-21', [
    ['1331', 80],
    ['6422', -80],
  ]);
  const on = await c.ret('2026-12');
  t.equal(on.line('22'), 740, 'taken as the withheld VAT');
  t.deepEqual(
    on.unnamed.map((i: Any) => [!!i.on, i.countedAs]),
    [
      [false, 'own'],
      [true, 'contractors'],
    ],
    'one took it off, one put it there'
  );
  t.match(
    on.issue('CONTRACTOR_VAT_ENTRY_UNNAMED') &&
      JSON.stringify(on.codes) +
        (await getVatReturnTool
          .run(
            { fyo: c.fyo } as Any,
            {
              period: '2026-12',
            } as Any
          )
          .then((x: Any) => x.issues.map((i: Any) => i.message).join(' '))),
    /If it was the company’s own, \[22\] from the books is too low by it\./
  );
  await closeAll();
});

test('391: what earlier versions showed in [22]', async (t) => {
  const WAS = 'VAT_ON_1331_WAS_IN_22';
  const make22 = async () => {
    const c = await company();
    await c.invoice('NCC', '2026-07-03', 710);
    await c.withhold('2026-07-20');
    return c;
  };
  const c = await make22();
  t.notOk((await c.ret('2026-08')).codes.includes(WAS), 'a new file: nothing');
  await on1331At(c.fyo);
  const low = (await c.ret('2026-08')).issue(WAS);
  t.deepEqual(
    [thousands(low.before), thousands(low.now), low.higher],
    [710, 1510, undefined],
    'the withheld VAT was left out'
  );
  t.match(
    low.message,
    /0\.4\.62.*lower figure, too much VAT may have been paid/
  );
  await c.invoice('X', '2026-07-05', 1000);
  const high = (await c.ret('2026-08')).issue(WAS);
  t.deepEqual(
    [thousands(high.before), thousands(high.now), high.higher],
    [1710, 1510, true],
    'the bill’s VAT was in it'
  );
  t.match(high.message, /too little VAT may have been paid/);
  t.notOk((await c.ret('2026-07')).codes.includes(WAS), 'the same figure');
  const august = await company();
  await at('2026-07-21T03:00:00.000Z', async () => {
    await august.invoice('NCC', '2026-07-03', 710);
    await august.withhold('2026-07-20');
  });
  await carriedAt(august.fyo, '2026-07-25T05:00:00.000Z');
  await on1331At(august.fyo, '2026-08-15T05:00:00.000Z');
  t.ok((await august.ret('2026-08')).codes.includes(WAS), 'then running');
  t.notOk((await august.ret('2026-09')).codes.includes(WAS), 'begun since');
  // A file that went from 0.4.58 to this version never showed 0.4.59's.
  await carriedAt(c.fyo);
  const both = await c.ret('2026-08');
  t.deepEqual(
    [both.codes.includes(WAS), both.codes.includes('CONTRACTOR_TAX_WAS_IN_22')],
    [false, true],
    'one figure of before'
  );
  await on1331At(c.fyo, '2099-06-15T05:00:00.000Z');
  t.ok((await c.ret('2026-08')).codes.includes(WAS), 'it had 0.4.59 as well');
  await closeAll();
});

test('391: the calendar and the return have the same credit', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-08-03', 710);
  await c.invoice('X', '2026-08-05', 1000);
  await c.withhold('2026-08-20');
  await c.post('2026-10-05', [
    ['1121', 60],
    ['1331', -60],
  ]);
  const cal = await c.calendar('2026-12-10');
  for (const period of ['2026-08', '2026-09', '2026-10', '2026-11']) {
    t.equal(-cal.due(period), (await c.ret(period)).line('43'), period);
  }
  await closeAll();
});

/** The company's own [43] of November is 510; for X, 800 is withheld. */
const withheldForX = async () => {
  const c = await company();
  await c.add('Tax', {
    name: 'Import',
    details: [
      { account: c.acc('1331'), rate: 10 },
      { account: c.acc('33312'), rate: -10 },
    ],
  });
  await c.invoice('NCC', '2026-11-03', 710);
  await c.invoice('KH', '2026-11-04', 200);
  return { ...c, voucher: await c.withhold('2026-11-20') };
};
const ON: Row[] = [
  ['1331', 800],
  ['6422', -800],
];
const OFF: Row[] = [
  ['6422', 800],
  ['1331', -800],
];
const told = (r: Awaited<ReturnType<Book['ret']>>) =>
  r.unnamed.map((i: Any) => [i.countedAs, thousands(i.amount)]);

test('391: whichever way an entry says whose VAT it is, [22] is the same', async (t) => {
  type With = Awaited<ReturnType<typeof withheldForX>>;
  const ways: [string, (c: With, rows: Row[], date: string) => Promise<Any>][] =
    [
      ['not at all', (c, rows, date) => c.post(date, rows)],
      [
        'the entry that withheld',
        (c, rows, date) => c.post(date, rows, c.voucher, 'JournalEntry'),
      ],
      [
        'a payable line',
        (c, rows, date) =>
          c.post(
            date,
            rows.map(([code, n]) =>
              code === '6422' ? ['331', n, 'X'] : [code, n]
            )
          ),
      ],
      [
        'a bill with VAT',
        async (c, rows, date) =>
          c.post(date, rows, await c.invoice('X', '2026-11-05', 1000)),
      ],
      [
        'a bill without VAT',
        async (c, rows, date) =>
          c.post(date, rows, await c.invoice('X', '2026-11-05', 1600, null)),
      ],
    ];
  for (const [way, post] of ways) {
    for (const off of [false, true]) {
      const c = await withheldForX();
      if (off) await c.book('2026-11-21');
      const entry = await post(c, off ? OFF : ON, '2026-11-22');
      const name = `${off ? 'off' : 'on'}, ${way}`;
      const r = await c.ret('2026-12');
      t.equal(r.line('22'), 1310, name);
      t.equal(
        -(await c.calendar('2026-12-10')).due('2026-11'),
        1310,
        `${name}: the calendar`
      );
      // Off a bill with VAT, it is that bill's: the 800 stays booked.
      t.equal(
        thousands(r.issue('CONTRACTOR_VAT_ADDED_TO_22')?.amount ?? 0),
        off && way !== 'a bill with VAT' ? 800 : 0,
        `${name}: what isn’t booked`
      );
      t.deepEqual(
        told(r),
        way === 'not at all' ? [['contractors', 800]] : [],
        `${name}: asked`
      );
      if (way === 'not at all')
        t.ok(
          r.unnamed[0].message.startsWith(
            `${entry} ${off ? 'took' : 'put'} 800000.00 ${
              off ? 'off' : 'on'
            } 1331 without naming a contractor or a bill. It is taken as the VAT withheld for X, as the amount is the same. `
          ),
          `${name}: says so`
        );
      await closeAll();
    }
  }
});

test('391: through another entry, and beside a bill of the company’s own', async (t) => {
  const c = await withheldForX();
  const plain = await c.invoice('X', '2026-11-05', 1600, null);
  const booked = await c.post('2026-11-21', ON, plain);
  await c.post('2026-11-22', OFF, booked, 'JournalEntry');
  const r = await c.ret('2026-12');
  t.deepEqual(
    [r.line('22'), told(r)],
    [1310, []],
    'taken back with a link to the booking, which has a link to the bill'
  );
  await closeAll();

  // 90 isn't what was withheld; nothing is withheld for "Office here".
  for (const party of ['NCC', 'Office here'])
    for (const n of [1, -1]) {
      const o = await withheldForX();
      await o.post(
        '2026-11-22',
        [
          ['1331', 90 * n],
          ['6422', -90 * n],
        ],
        await o.invoice(party, '2026-11-06', 1600, null)
      );
      const own = await o.ret('2026-12');
      t.deepEqual(
        [own.line('22'), told(own)],
        [1310 + 90 * n, []],
        `${party}, ${n > 0 ? 'on' : 'off'}: the company’s own`
      );
      t.equal(
        -(await o.calendar('2027-01-10')).due('2026-12'),
        1310 + 90 * n,
        `${party}: the calendar`
      );
      await closeAll();
    }
});

test('391: the calendar’s running month, and VAT withheld before the form', async (t) => {
  const c = await company();
  await c.withhold('2026-06-20', 100);
  await c.withhold('2026-08-20', 100);
  await c.invoice('NCC', '2026-09-05', 710);
  await c.book('2026-10-05', 200);
  await c.invoice('KH', '2026-10-06', 1000);
  // August's 100 was in its [43]; June's is in no return.
  t.equal((await c.calendar('2026-10-25')).due('2026-10'), 190, 'so far');
  t.equal((await c.calendar('2026-11-10')).due('2026-10'), 190, 'ended');
  t.equal((await c.ret('2026-10')).line('40'), 190, 'the return');
  await closeAll();

  // June's is taken back in the running month: no return deducts it, so nothing
  // changes. August's 50 is booked in it, and counts since August.
  const b = await company();
  await b.withhold('2026-06-20', 100);
  await b.book('2026-06-25', 100);
  await b.withhold('2026-08-20', 50);
  await b.invoice('NCC', '2026-09-05', 710);
  await b.book('2026-10-04', 50);
  await takeBack(b, '2026-10-05', 100);
  await b.invoice('KH', '2026-10-06', 1000);
  for (const day of ['2026-10-25', '2026-11-10'])
    t.equal((await b.calendar(day)).due('2026-10'), 240, `taken back, ${day}`);
  await closeAll();
});

test('391: booked, taken back, and more withheld later', async (t) => {
  type C = Awaited<ReturnType<typeof company>>;
  const back = (c: C, date: string, vat = 100) => c.book(date, -vat);
  // [22] of October, and its months not on 1331: what a return deducts, and not.
  for (const [name, right, added, early, story] of [
    [
      'June’s, booked in July',
      860,
      ['2026-09'],
      ['2026-06'],
      async (c: C) => {
        await c.withhold('2026-06-05', 100);
        await c.book('2026-07-05', 100);
        await c.withhold('2026-09-05', 150);
      },
    ],
    [
      'June’s, booked in July, taken back in August',
      860,
      ['2026-09'],
      ['2026-06'],
      async (c: C) => {
        await c.withhold('2026-06-05', 100);
        await c.book('2026-07-05', 100);
        await back(c, '2026-08-05');
        await c.withhold('2026-09-05', 150);
      },
    ],
    [
      'the same, and booked once more',
      860,
      ['2026-09'],
      ['2026-06'],
      async (c: C) => {
        await c.withhold('2026-06-05', 100);
        await c.book('2026-07-05', 100);
        await back(c, '2026-08-05');
        await c.book('2026-08-20', 100);
        await c.withhold('2026-09-05', 150);
      },
    ],
    [
      'a part of it taken back',
      860,
      ['2026-09'],
      ['2026-06'],
      async (c: C) => {
        await c.withhold('2026-06-05', 100);
        await c.book('2026-07-05', 100);
        await back(c, '2026-08-05', 60);
        await c.withhold('2026-09-05', 150);
      },
    ],
    [
      'July’s',
      960,
      ['2026-07', '2026-09'],
      undefined,
      async (c: C) => {
        await c.withhold('2026-07-05', 100);
        await c.book('2026-08-05', 100);
        await back(c, '2026-08-20');
        await c.withhold('2026-09-05', 150);
      },
    ],
  ] as const) {
    const c = await company();
    await c.invoice('NCC', '2026-07-01', 710);
    await story(c);
    const r = await c.ret('2026-10');
    const months = (code: string) => r.issue(code)?.contractors[0].months;
    t.deepEqual(
      [
        r.line('22'),
        months('CONTRACTOR_VAT_ADDED_TO_22'),
        months('CONTRACTOR_VAT_NOT_IN_22'),
      ],
      [right, added, early],
      name
    );
    t.equal(
      (await c.calendar('2026-11-10')).due('2026-10'),
      -right,
      `${name}: so has the calendar`
    );
    await closeAll();
  }
});

test('391: a booking for two later months, half of it taken back', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-07-01', 710);
  await c.withhold('2026-06-05', 100);
  await c.book('2026-07-05', 100);
  await c.book('2026-08-05', -50);
  await c.withhold('2026-09-05', 50);
  await c.withhold('2026-10-05', 80);
  const r = await c.ret('2026-11');
  t.deepEqual(
    [r.line('22'), r.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors[0].months],
    [840, ['2026-10']],
    'the last one is taken back first'
  );
  await closeAll();
});

test('391: a take-back leaves a later entry alone that books what it withholds', async (t) => {
  // Contractors on the return by year; February 2027's [22] and credit.
  // June's VAT is on no return.
  for (const [listed, after, expected, months] of [
    [{ 2026: ['X'], 2027: [] }, 0, 1060, ['2026-09']],
    [{ 2026: ['X'], 2027: ['X'] }, 0, 1060, ['2026-09']],
    // One taken back after that entry does reach it, and it first: what a
    // return deducts stays in the credit, the rest is as the books have it.
    [{ 2026: ['X'], 2027: ['X'] }, 50, 1060, ['2026-09', '2027-01']],
    [{ 2026: ['X'], 2027: [] }, 50, 1010, ['2026-09']],
  ] as const) {
    const c = await company(
      Object.fromEntries(
        Object.entries(listed).map(([year, names]) => [year, [...names]])
      )
    );
    await c.invoice('NCC', '2026-07-01', 710);
    await c.withhold('2026-06-05', 100);
    await c.book('2026-07-05', 100);
    await c.book('2026-08-05', -100);
    await c.withhold('2026-09-05', 150);
    const name = `${JSON.stringify(listed)}, ${after} taken back after it`;
    await c.post('2027-01-10', [
      ['331', 4000, 'X'],
      ['1331', 200],
      ['33311', -200],
      ['1121', -4000],
    ]);
    if (after) await c.book('2027-01-20', -after);
    const r = await c.ret('2027-02');
    t.equal(r.line('22'), expected, `${name}: [22]`);
    t.deepEqual(
      r.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors[0].months,
      months,
      `${name}: the months it names`
    );
    t.equal(-(await c.calendar('2027-03-10')).due('2027-02'), expected, name);
    await closeAll();
  }
});

test('391: withheld and booked in one entry, and that taken back later', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-07-01', 710);
  await c.post('2026-08-10', [
    ['331', 4000, 'X'],
    ['1331', 200],
    ['33311', -200],
    ['1121', -4000],
  ]);
  await c.withhold('2026-09-12', 80);
  await c.book('2026-10-05', -200);
  const r = await c.ret('2026-11');
  t.deepEqual(
    [r.line('22'), r.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors[0].months],
    [990, ['2026-08', '2026-09']]
  );
  await closeAll();
});

test('391: a running month, and what its entries book', async (t) => {
  type C = Awaited<ReturnType<typeof company>>;
  // The credit so far, and once the month has ended.
  for (const [name, listed, month, sofar, ended, story] of [
    [
      'no return deducts it',
      [],
      '2026-07',
      710,
      710,
      async (c: C) => {
        await c.withhold('2026-07-19', 190);
        await c.book('2026-07-19', 190);
      },
    ],
    [
      'nor what was withheld the month before',
      [],
      '2026-08',
      710,
      710,
      async (c: C) => {
        await c.withhold('2026-07-19', 190);
        await c.book('2026-08-05', 190);
      },
    ],
    [
      'a booking of June’s counts first for what a return deducts',
      ['X'],
      '2026-08',
      1230,
      1290,
      async (c: C) => {
        await c.withhold('2026-06-25', 260);
        await c.book('2026-07-20', 260);
        await c.withhold('2026-08-12', 320);
      },
    ],
    [
      'an earlier one still waits, and this one is booked',
      ['X'],
      '2026-08',
      1130,
      1130,
      async (c: C) => {
        await c.withhold('2026-07-11', 80);
        await c.withhold('2026-08-06', 340);
        await c.book('2026-08-18', 340);
      },
    ],
    [
      'an earlier booking taken back, and this one not booked',
      ['X'],
      '2026-08',
      810,
      950,
      async (c: C) => {
        await c.withhold('2026-07-11', 100);
        await c.book('2026-07-12', 100);
        await c.book('2026-08-05', -100);
        await c.withhold('2026-08-06', 140);
      },
    ],
    [
      'one entry withholds and books, and a later one only withholds',
      ['X'],
      '2026-08',
      910,
      990,
      async (c: C) => {
        await c.post('2026-08-10', [
          ['331', 4000, 'X'],
          ['1331', 200],
          ['33311', -200],
          ['1121', -4000],
        ]);
        await c.withhold('2026-08-12', 80);
      },
    ],
    [
      'booked on the month’s first day',
      ['X'],
      '2026-10',
      860,
      860,
      async (c: C) => {
        await c.withhold('2026-09-05', 150);
        await c.book('2026-10-01', 150);
      },
    ],
    [
      'withheld on the last day before it',
      ['X'],
      '2026-10',
      860,
      860,
      async (c: C) => {
        await c.withhold('2026-09-30', 150);
        await c.book('2026-10-05', 150);
      },
    ],
    [
      'the same, and no return deducts them',
      [],
      '2026-08',
      710,
      710,
      async (c: C) => {
        await c.withhold('2026-07-11', 100);
        await c.book('2026-07-12', 100);
        await c.book('2026-08-05', -100);
        await c.withhold('2026-08-06', 140);
      },
    ],
  ] as const) {
    const c = await company({ 2026: [...listed] });
    await c.invoice('NCC', '2026-07-01', 710);
    await story(c);
    const next = `2026-${String(+month.slice(5) + 1).padStart(2, '0')}-10`;
    t.deepEqual(
      [
        (await c.calendar(`${month}-25`)).due(month),
        (await c.calendar(next)).due(month),
      ],
      [-sofar, -ended],
      name
    );
    await closeAll();
  }
});

test('391: a booking is taken back from what was withheld before', async (t) => {
  const c = await company();
  const withheldAndBooked = (date: string) =>
    c.post(date, [
      ['331', 2000, 'X'],
      ['1331', 100],
      ['33311', -100],
      ['1121', -2000],
    ]);
  await c.invoice('NCC', '2026-08-03', 710);
  await withheldAndBooked('2026-08-20');
  await takeBack(c, '2026-09-05', 100);
  await withheldAndBooked('2026-10-20');
  const r = await c.ret('2026-11');
  t.deepEqual(
    [r.line('22'), r.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors[0].months],
    [910, ['2026-08']],
    'August’s, not October’s'
  );
  await closeAll();
});

test('391: linked to a contractor’s bill with VAT on imports', async (t) => {
  const run = async (
    vat: number,
    rows: Row[],
    booked = false,
    linked = true
  ) => {
    const c = await withheldForX();
    if (booked) await c.book('2026-11-21');
    const bill = await c.invoice('X', '2026-11-05', vat, 'Import');
    await c.post('2026-11-22', rows, linked ? bill : undefined);
    const r = await c.ret('2026-12');
    const cal = await c.calendar('2027-01-10');
    t.equal(-cal.due('2026-12'), r.line('22'), 'the calendar has the same');
    await closeAll();
    return [r.line('22'), told(r), r.unnamed[0]?.message ?? ''];
  };
  const part = (n: number, rows: Row[]) =>
    rows.map(([code, v]) => [code, (v / 800) * n]) as Row[];
  const [on, onAsked, onSays] = await run(300, ON);
  t.deepEqual([on, onAsked], [1610, [['contractors', 800]]], 'on, it fits');
  t.match(
    onSays,
    /on 1331, and its links don’t say whose VAT it was\. It is taken as the VAT withheld for X,/
  );
  const [more, moreAsked, moreSays] = await run(300, part(500, ON));
  t.deepEqual([more, moreAsked], [2110, [['own', 500]]], 'on, it doesn’t fit');
  t.match(
    moreSays,
    /though it can be VAT withheld for a foreign contractor \(X\)/
  );
  t.match(
    moreSays,
    /If it was withheld for a contractor, \[22\] from the books is too high by it/
  );
  const [off, offAsked] = await run(300, OFF, true);
  t.deepEqual([off, offAsked], [1610, [['contractors', 800]]], 'off, it fits');
  const [less, lessAsked, lessSays] = await run(300, part(300, OFF), true);
  t.deepEqual(
    [less, lessAsked],
    [1310, [['own', 300]]],
    'off, as much as the VAT on imports'
  );
  t.match(
    lessSays,
    /If it was withheld for a contractor, \[22\] from the books is too low by it/
  );
  t.deepEqual(
    (await run(300, part(300, OFF))).slice(0, 2),
    [1310, []],
    'off, and nothing withheld is booked: nothing to ask'
  );
});

test('391: the entry against VAT on imports is the company’s own', async (t) => {
  const c = await withheldForX();
  const bill = await c.invoice('X', '2026-11-05', 8000, null);
  await c.post(
    '2026-11-22',
    [
      ['1331', 800],
      ['33312', -800],
    ],
    bill
  );
  const r = await c.ret('2026-12');
  t.deepEqual([r.line('22'), told(r)], [2110, []], 'with a link to the bill');
  t.equal(-(await c.calendar('2027-01-10')).due('2026-12'), 2110);
  await closeAll();
});

/** Takes what `book` put on 1331 off it again, with an entry of its own. */
const takeBack = (c: Book, date: string, vat: number) =>
  c.post(date, [
    ['331', vat, 'X'],
    ['1331', -vat],
  ]);

test('391: a booking taken back leaves the VAT its own day', async (t) => {
  for (const [what, listed, withheldOn, backOn, period, right, code] of [
    [
      'withheld before July, in no return',
      { 2026: ['X'] },
      '2026-06-20',
      '2026-08-05',
      '2026-09',
      710,
      'CONTRACTOR_VAT_NOT_IN_22',
    ],
    [
      'withheld in August, taken back in October',
      { 2026: ['X'] },
      '2026-08-20',
      '2026-10-05',
      '2026-11',
      810,
      'CONTRACTOR_VAT_ADDED_TO_22',
    ],
    [
      'chosen for the year it was withheld',
      { 2026: ['X'], 2027: [] },
      '2026-12-20',
      '2027-01-05',
      '2027-02',
      810,
      'CONTRACTOR_VAT_ADDED_TO_22',
    ],
    [
      'chosen only for the year it was taken back',
      { 2026: [], 2027: ['X'] },
      '2026-12-20',
      '2027-01-05',
      '2027-02',
      710,
      null,
    ],
  ] as [
    string,
    Record<string, string[]>,
    string,
    string,
    string,
    number,
    string | null
  ][])
    for (const together of [false, true]) {
      const c = await company(listed);
      const name = `${what}${together ? ', booked in the same entry' : ''}`;
      await c.invoice('NCC', '2026-07-03', 710);
      if (together)
        await c.post(withheldOn, [
          ['331', 1900, 'X'],
          ['1331', 100],
          ['33311', -100],
          ['1121', -1900],
        ]);
      else {
        await c.withhold(withheldOn, 100);
        await c.book(withheldOn, 100);
      }
      await takeBack(c, backOn, 100);
      const r = await c.ret(period);
      t.equal(r.line('22'), right, name);
      const said = r.codes.filter((x) => /^CONTRACTOR_VAT_(NOT|ADDED)/.test(x));
      t.deepEqual(said, code ? [code] : [], `${name}: the notice`);
      if (code)
        t.deepEqual(
          r.issue(code).contractors,
          [
            {
              party: 'X',
              amount: '100000.00',
              months: [withheldOn.slice(0, 7)],
            },
          ],
          `${name}: the month it was withheld`
        );
      const before = backOn.slice(0, 7);
      const cal = await c.calendar(`${period}-20`);
      t.equal(-cal.due(before), right, `${name}: the calendar’s ${before}`);
      const own = await c.ret(before);
      t.equal(own.line('43'), right, `${name}: that month’s return`);
      const during = await c.calendar(`${before}-20`);
      t.equal(-during.due(before), right, `${name}: the same while it runs`);
      await closeAll();
    }
});

test('391: which booking an entry takes back', async (t) => {
  // 100 of June, in no return, and 100 of August: June's goes first, as 1331
  // had both, and [22] is to have August's alone.
  const c = await company();
  await c.invoice('NCC', '2026-07-03', 710);
  for (const day of ['2026-06-20', '2026-08-20']) {
    await c.withhold(day, 100);
    await c.book(day, 100);
  }
  await takeBack(c, '2026-09-05', 100);
  t.equal((await c.ret('2026-10')).line('22'), 810, 'one of them');
  await takeBack(c, '2026-10-05', 100);
  const both = await c.ret('2026-11');
  t.equal(both.line('22'), 810, 'and then the other');
  t.deepEqual(
    both.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors[0].months,
    ['2026-08'],
    'August’s is added'
  );
  await c.book('2026-11-05', 200);
  const again = await c.ret('2026-12');
  t.notOk(
    again.codes.some((x) => /^CONTRACTOR_VAT_(NOT|ADDED)/.test(x)),
    'booked once more: nothing is missing'
  );
  await closeAll();
});

test('391: a booking taken back beside one for another contractor', async (t) => {
  const c = await company({ 2026: ['X', 'Y'] });
  await c.invoice('NCC', '2026-07-03', 710);
  await c.withhold('2026-08-10', 100);
  await c.withhold('2026-09-10', 100);
  await c.withhold('2026-09-12', 50, 'Y');
  await c.book('2026-09-15', 200);
  await c.book('2026-10-05', 50, 'Y');
  await takeBack(c, '2026-10-06', 100);
  const during = await c.calendar('2026-10-20');
  t.equal(-during.due('2026-10'), 960, 'while the month runs');
  const later = await c.calendar('2026-11-05');
  t.equal(-later.due('2026-10'), 960, 'and once it has ended');
  const r = await c.ret('2026-11');
  t.equal(r.line('22'), 960, 'the next return');
  t.deepEqual(
    r.issue('CONTRACTOR_VAT_ADDED_TO_22').contractors,
    [{ party: 'X', amount: '100000.00', months: ['2026-09'] }],
    'the last VAT booked is the first taken back'
  );
  await closeAll();
});

test('391: only what was taken back leaves the month’s [22]', async (t) => {
  // June's 100 is booked in August. September's own VAT is withheld and not
  // booked: that isn't an entry that takes June's booking back.
  const c = await company();
  await c.invoice('NCC', '2026-07-03', 710);
  await c.withhold('2026-06-20', 100);
  await c.book('2026-08-05', 100);
  t.equal((await c.ret('2026-09')).line('22'), 810, 'on 1331');
  await c.withhold('2026-09-20', 100);
  t.equal((await c.ret('2026-09')).line('22'), 810, 'and still');
  // Half of it taken back, and other VAT that was never booked.
  await c.withhold('2026-06-25', 30);
  await takeBack(c, '2026-09-25', 40);
  const r = await c.ret('2026-09');
  t.equal(r.line('22'), 770, 'less what was taken back');
  t.equal(
    thousands(r.issue('CONTRACTOR_VAT_NOT_IN_22').amount),
    70,
    'named with the VAT that was never booked'
  );
  await closeAll();
  // Taken back and booked again in one month: nothing has left it.
  const same = await company();
  await same.invoice('NCC', '2026-07-03', 710);
  await same.withhold('2026-06-20', 100);
  await same.withhold('2026-06-25', 30);
  await same.book('2026-08-05', 100);
  await takeBack(same, '2026-09-05', 40);
  t.equal((await same.ret('2026-09')).line('22'), 770, 'taken back');
  await same.book('2026-09-28', 40);
  t.equal((await same.ret('2026-09')).line('22'), 810, 'and booked again');
  await closeAll();
});

test('391: an entry that names nobody, booked before it is withheld', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-07-03', 710);
  await c.post('2026-10-10', [
    ['1331', 425],
    ['3388', -425],
  ]);
  t.equal((await c.ret('2026-11')).line('22'), 1135, 'nothing says whose');
  await c.withhold('2026-11-20', 425);
  const r = await c.ret('2026-11');
  t.equal(r.line('22'), 710, 'the entry of the period says it');
  t.equal(r.unnamed[0]?.countedAs, 'contractors', 'and it is asked about');
  t.equal((await c.ret('2026-12')).line('22'), 1135, 'then it is deducted');
  // Both in one month: its [22] is without either, so there is nothing to ask.
  await c.post('2026-12-05', [
    ['1331', 60],
    ['3388', -60],
  ]);
  await c.withhold('2026-12-20', 60);
  t.deepEqual(
    (await c.ret('2026-12')).unnamed.flatMap((x) => x.amount),
    ['425000.00'],
    'the entries of the month itself aren’t asked about'
  );
  await closeAll();
});

test('391: a contractor’s bill of the period isn’t in its [22]', async (t) => {
  const c = await company();
  await c.invoice('NCC', '2026-07-03', 710);
  await c.invoice('X', '2026-08-05', 1000);
  t.equal((await c.ret('2026-08')).line('22'), 710, 'nor taken off it');
  t.equal((await c.ret('2026-09')).line('22'), 710, 'and off the next');
  await closeAll();
});

test('391: every reason why earlier versions had another [22]', async (t) => {
  const reasons = (i: Any) =>
    i?.reasons.map((r: Any) => [r.why, thousands(r.amount)]);
  for (const [name, bill, was, now, all] of [
    [
      'a bill and a refund as well',
      300,
      910,
      750,
      [
        ['unpaid', 100],
        ['notBooked', 100],
        ['notDeducted', 300],
        ['refund', 60],
      ],
    ],
    [
      'only what was withheld',
      0,
      610,
      810,
      [
        ['unpaid', 100],
        ['notBooked', 100],
      ],
    ],
  ] as const) {
    const c = await company();
    await c.invoice('NCC', '2026-07-03', 710);
    await c.withhold('2026-08-20', 100);
    if (bill) {
      await c.invoice('X', '2026-08-05', bill);
      await c.post('2026-10-05', [
        ['1121', 60],
        ['1331', -60],
      ]);
    }
    await on1331At(c.fyo);
    await carriedAt(c.fyo);
    const i = (await c.ret('2026-10')).issue('CONTRACTOR_TAX_WAS_IN_22');
    t.deepEqual(
      [thousands(i?.before), thousands(i?.now), !!i?.higher],
      [was, now, was > now],
      name
    );
    t.deepEqual(reasons(i), all, `${name}: each with its amount`);
    t.notOk(/paid for foreign contractors/.test(i?.message), 'none was paid');
    t.match(i?.message, /took off 100000\.00 .* left out 100000\.00/, 'words');
    // One that had 0.4.59 as well: what changed since that.
    await on1331At(c.fyo, '2099-06-15T05:00:00.000Z');
    const since = (await c.ret('2026-10')).issue('VAT_ON_1331_WAS_IN_22');
    t.deepEqual(
      [thousands(since?.before), reasons(since)],
      [was + 100, all.slice(1)],
      `${name}: since 0.4.62`
    );
    await closeAll();
  }
});

test('391: the reasons add up when VAT was set off and paid as well', async (t) => {
  // August's 500 of own VAT is due. 300 of it is set off by the VAT of a
  // contractor's bill, which no return deducts, and all of it is paid.
  const c = await company();
  await c.invoice('KH', '2026-08-01', 500);
  await c.invoice('X', '2026-08-05', 300);
  await c.withhold('2026-08-20', 100);
  await c.post('2026-08-28', [
    ['33311', 300],
    ['1331', -300],
  ]);
  await c.post('2026-09-20', [
    ['33311', 500],
    ['1121', -500],
  ]);
  await c.invoice('NCC', '2026-09-25', 710);
  await on1331At(c.fyo);
  await carriedAt(c.fyo);
  const i = (await c.ret('2026-10')).issue('CONTRACTOR_TAX_WAS_IN_22');
  const less = ['unpaid', 'notBooked'];
  const sum = (i?.reasons ?? []).reduce(
    (n: number, r: Any) =>
      n + (less.includes(r.why) ? 1 : -1) * thousands(r.amount),
    thousands(i?.before)
  );
  t.equal(sum, thousands(i?.now), JSON.stringify(i?.reasons));
  await closeAll();
});
