/**
 * [22] of the VAT return from the books is the last return's [43]: without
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
  const invoice = async (party: string, date: string, vat: number) => {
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
          tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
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
    /400000\.00 for X \(2026-11\); 200000\.00 for Y \(2026-12\).*only if they were filed with it in \[24\].*use its \[43\] instead/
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
    /0\.4\.60.*lower figure, too much VAT may have been paid/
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
