/**
 * Issue 423: tax on a bill that the supplier isn't paid, on an account that
 * isn't for VAT by its number, doesn't lower the amount before tax: neither in
 * the list of purchases nor in [23]. On an account without a number the return
 * also asks whether it is VAT that the company owes itself.
 * Synthetic companies; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { Any, closeAll, group, make } from './vatCompany287';
import { at, notPaidAt, updatedAt } from './vatReturnMoment';

const OUT = '33311 - Thuế cũ ra';
const IN = '1331 - Thuế cũ vào';
type Rows = [account: string, rate: number, onPayment?: string][];
const S: Rows = [
  ['1331', 10],
  ['OUT', -10],
];
const BOTH: Rows = [
  ['IN', 10],
  ['OUT', -10],
];
const PLAIN: Rows = [['1331', 10]];

/** A company with the two old accounts, and `bill` with a line per template. */
async function company(kind = 'tt133', setup: Any = {}, settings?: Any) {
  const c: Any = await make(kind as Any, settings, false, setup);
  const { fyo } = c;
  const all = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup', 'parentAccount', 'rootType'],
  })) as Any[];
  for (const [name, rootType] of [
    [OUT, 'Liability'],
    [IN, 'Asset'],
  ])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        rootType,
        parentAccount: all.find(
          (a) => a.isGroup && !a.parentAccount && a.rootType === rootType
        ).name,
        accountType: 'Tax',
      })
      .sync();
  const account = (n: string) =>
    n === 'OUT'
      ? OUT
      : n === 'IN'
      ? IN
      : (
          all.find((a) => a.accountNumber === n && !a.isGroup) ??
          all.find(
            (a) => String(a.accountNumber ?? '').startsWith(n) && !a.isGroup
          )
        ).name;
  let made = 0;
  const bill = async (
    lines: [Rows, number?][],
    day = '2026-09-10',
    more: Any = {}
  ) => {
    const items = [];
    for (const [rows, price = 1_000_000] of lines) {
      const tax = `Thuế ${++made}`;
      await fyo.doc
        .getNewDoc('Tax', {
          name: tax,
          details: rows.map(([a, rate, later]) => ({
            account: account(a),
            rate,
            ...(later ? { payment_account: account(later) } : {}),
          })),
        })
        .sync();
      items.push({
        item: 'Dịch vụ',
        account: account('642'),
        quantity: 1,
        rate: fyo.pesa(price),
        tax,
      });
    }
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      account: account('331'),
      date: parseCalendarDate(day),
      items,
      ...more,
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc as Any;
  };
  const note = async (doc: Any, day: string) => {
    const back = await doc.getReturnDoc();
    await back.set('date', parseCalendarDate(day));
    await back.set('returnReason', 'Trả lại');
    await back.sync();
    await back.submit();
    return back as Any;
  };
  const list = async (month = '09') => {
    const { rows, total, vatElsewhere } = await c.read('get_vat_invoice_list', {
      kind: 'purchase',
      fromDate: `2026-${month}-01`,
      toDate: `2026-${month}-30`,
    });
    return {
      rows: rows.map((r: Any) => [Number(r.net), Number(r.vat)]),
      net: Number(total.net),
      vat: Number(total.vat),
      elsewhere: (vatElsewhere?.invoices ?? []).map((r: Any) => Number(r.vat)),
      note: vatElsewhere?.note,
    };
  };
  const vatReturn = async (month = '09') => {
    const r = await c.read('get_vat_return', { period: `2026-${month}` });
    const line = (id: string) =>
      Number(r.indicators.find((x: Any) => x.id === id).value);
    return {
      r,
      lines: [line('23'), line('24'), line('25'), line('28')],
      said: r.issues
        .filter((i: Any) => i.code.startsWith('BILLS_'))
        .map((i: Any) => [i.code, Number(i.vat ?? i.net)]),
      issue: (code: string) => r.issues.find((i: Any) => i.code === code),
    };
  };
  return { ...c, bill, note, list, vatReturn };
}

const MAY = 'BILLS_MAY_OWE_VAT';
const CASES: [
  what: string,
  lines: [Rows, number?][],
  net: number,
  lines23and24: [number, number],
  said: [string, number][]
][] = [
  [
    'VAT on 1331, the debt on an old account',
    [[S]],
    1e6,
    [1e6, 1e5],
    [[MAY, 1e5]],
  ],
  [
    'VAT that goes to 1331 on payment, the debt on an old account',
    [
      [
        [
          ['1388', 10, '1331'],
          ['OUT', -10],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [
      ['BILLS_VAT_HELD', 1e5],
      [MAY, 1e5],
    ],
  ],
  [
    'half of it owed',
    [
      [
        [
          ['1331', 10],
          ['OUT', -5],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [[MAY, 5e4]],
  ],
  [
    'a part on 33311 comes first, the rest on the old account',
    [
      [
        [
          ['1331', 10],
          ['33311', -8],
          ['OUT', -5],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [
      ['BILLS_OWE_VAT', 8e4],
      [MAY, 2e4],
    ],
  ],
  [
    'more owed than is deducted',
    [
      [
        [
          ['1331', 5],
          ['OUT', -10],
        ],
      ],
    ],
    1e6,
    [1e6, 5e4],
    [[MAY, 5e4]],
  ],
  [
    '2% withheld on 3335',
    [
      [
        [
          ['1331', 10],
          ['3335', -2],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [],
  ],
  [
    '5% kept back on 338',
    [
      [
        [
          ['1331', 10],
          ['338', -5],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [],
  ],
  ['2% withheld, and no VAT', [[[['3335', -2]]]], 1e6, [1e6, 0], []],
  [
    '5% off on an income account: a lower price, as before',
    [
      [
        [
          ['1331', 10],
          ['711', -5],
        ],
      ],
    ],
    95e4,
    [95e4, 1e5],
    [],
  ],
  [
    '5% off on a cost account: a lower price, as before',
    [
      [
        [
          ['1331', 10],
          ['632', -5],
        ],
      ],
    ],
    95e4,
    [95e4, 1e5],
    [],
  ],
  [
    'both on old accounts: what the supplier is paid, as before',
    [[BOTH]],
    1e6,
    [1e6, 0],
    [['BILLS_OWE_UNKNOWN_VAT', 1e5]],
  ],
  [
    'a line of each kind',
    [[S], [BOTH]],
    2e6,
    [2e6, 1e5],
    [
      ['BILLS_OWE_UNKNOWN_VAT', 1e5],
      [MAY, 1e5],
    ],
  ],
  [
    'beside a line with VAT on the old 1331 only',
    [[S], [[['IN', 10]]]],
    2e6,
    [21e5, 1e5],
    [
      ['BILLS_ON_UNKNOWN_ACCOUNT', 1e5],
      [MAY, 1e5],
    ],
  ],
  [
    'VAT on the old 1331, 2% withheld on 3335',
    [
      [
        [
          ['IN', 10],
          ['3335', -2],
        ],
      ],
    ],
    1e6,
    [11e5, 0],
    [['BILLS_ON_UNKNOWN_ACCOUNT', 1e5]],
  ],
  [
    'numbered accounts, as before',
    [
      [
        [
          ['1331', 10],
          ['33311', -10],
        ],
      ],
    ],
    1e6,
    [1e6, 1e5],
    [['BILLS_OWE_VAT', 1e5]],
  ],
];
const part = (n: number) => CASES.filter((_, i) => i % 2 === n);
for (const n of [0, 1])
  test(`the amount before tax is the price, part ${n + 1}`, async (t) => {
    for (const [what, lines, net, [v23, v24], said] of part(n)) {
      const c = await company();
      await c.bill(lines);
      t.equal((await c.list()).net, net, `the list: ${what}`);
      const got = await c.vatReturn();
      t.deepEqual(got.lines, [v23, v24, v24, 0], `the return: ${what}`);
      t.deepEqual(
        got.said.sort(),
        [...said].sort(),
        `what the return says: ${what}`
      );
    }
    t.end();
  });

test('beside another line, each keeps its own amounts', async (t) => {
  const c = await company();
  await c.bill([[S], [PLAIN, 3_000_000]]);
  t.deepEqual(
    (await c.list()).rows,
    [
      [1_000_000, 100_000],
      [3_000_000, 300_000],
    ],
    'the list'
  );
  const got = await c.vatReturn();
  t.deepEqual(got.lines, [4_000_000, 400_000, 400_000, 0], 'the return');
  t.equal(got.r.ledger.ties, true, 'the ledger ties: 33311 has none of it');
  const { message, account, documents } = got.issue(MAY);
  t.equal(account, OUT, 'which account');
  t.equal(documents.length, 1, 'which bill');
  t.ok(
    message.includes('can be deducted only if the company has declared') &&
      message.includes('If it is tax withheld from the supplier'),
    'it may be VAT of its own or tax withheld'
  );
  t.end();
});

test('its debit note takes the same off, in its own month', async (t) => {
  const c = await company();
  await c.note(await c.bill([[S]]), '2026-10-06');
  const got = await c.vatReturn('10');
  t.deepEqual((await c.list('10')).net, -1_000_000, 'the list');
  t.deepEqual(got.lines, [-1_000_000, -100_000, -100_000, 0], 'the return');
  const issue = got.issue(MAY);
  t.deepEqual([issue.notes, Number(issue.vat)], [true, 100_000], 'named');
  t.ok(issue.message.includes('bills of another period'), 'as a note');
  t.end();
});

test('a bill in dollars, and books in dollars', async (t) => {
  const c = await company();
  await c.fyo.doc
    .getNewDoc('Party', { name: 'NCC USD', role: 'Supplier', currency: 'USD' })
    .sync();
  await c.bill([[S, 100.55]], undefined, {
    party: 'NCC USD',
    currency: 'USD',
    exchangeRate: 25_413,
  });
  const got = await c.vatReturn();
  // 2,555,277.15 and 10.06 dollars of VAT.
  t.deepEqual(
    [(await c.list()).net, got.lines],
    [2_555_277, [2_555_277, 255_655, 255_655, 0]],
    'at its rate, to the đồng'
  );
  t.equal(Number(got.issue(MAY).vat), 255_655);

  const usd = await company('tt133', { currency: 'USD' });
  const { name } = await usd.bill([[S, 100]]);
  await usd.write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'PurchaseInvoice',
        referenceName: name,
        rate: '25000',
        source: 'Made up',
      },
    ],
  });
  const vnd = await usd.vatReturn();
  t.deepEqual(
    [(await usd.list()).net, vnd.lines, Number(vnd.issue(MAY).vat)],
    [2_500_000, [2_500_000, 250_000, 250_000, 0], 250_000],
    'the return of books in dollars is in đồng'
  );
  t.end();
});

test('a household has the price in its list too', async (t) => {
  const c = await company('household');
  await c.bill([[S]]);
  t.equal((await c.list()).net, 1_000_000);
  t.end();
});

test('VAT in the cost: the price, and no word on what is owed', async (t) => {
  const c = await company('micro', {}, group(1));
  await c.bill([[S]], '2026-08-05');
  await c.bill(
    [
      [
        [
          ['1331', 8],
          ['IN', 2],
        ],
      ],
    ],
    '2026-08-06'
  );
  // Held on an old account until payment: VAT too, and not what is owed.
  await c.bill(
    [
      [
        [
          ['IN', 10, '1331'],
          ['OUT', -10],
        ],
      ],
    ],
    '2026-08-07'
  );
  const { rows, elsewhere, note } = await c.list('08');
  t.deepEqual(
    rows,
    [
      [1_000_000, 100_000],
      [1_000_000, 80_000],
      [1_000_000, 100_000],
    ],
    'each has its price, also with tax on the old 1331'
  );
  t.deepEqual(elsewhere, [20_000], 'which is named');
  t.ok(
    note.includes("can't deduct its VAT: so if this is VAT, it belongs in") &&
      !note.includes('return is filed'),
    'with where it belongs, and no word of a return'
  );
  const list = await getVatInvoiceList(c.fyo, {
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.equal(list.mayOwe, undefined, 'nothing is deducted, so nothing is asked');
  t.end();
});

test('VAT in the cost until August, deducted from September: each bill by its own', async (t) => {
  const c = await company('micro', {}, group(1));
  const rows: Rows = [
    ['1331', 8],
    ['IN', 2],
  ];
  const first = await c.bill([[rows]], '2026-08-05');
  await c.set(group(3, '2026-09-01'));
  const second = await c.bill([[rows]], '2026-09-05');
  const { vatElsewhere } = await c.read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-09-30',
  });
  t.deepEqual(
    vatElsewhere.invoices.map((r: Any) => [r.invoice, r.vatInCost ?? false]),
    [
      [first.name, true],
      [second.name, false],
    ]
  );
  t.ok(
    vatElsewhere.note.includes(`can't deduct the VAT of ${first.name}:`) &&
      !vatElsewhere.note.includes(second.name) &&
      vatElsewhere.note.includes('or the return is filed'),
    'only the first belongs in the cost'
  );
  t.end();
});

test('each line has its own VAT beside one that is owed on 33311', async (t) => {
  const own: Rows = [
    ['1331', 10],
    ['33311', -10],
  ];
  const c = await company();
  await c.bill([[[['1331', 8]], 3_000_000], [own, 2_000_000], [[['IN', 10]]]]);
  const { rows, net, vat, elsewhere } = await c.list();
  t.deepEqual(
    rows,
    [
      [3_000_000, 240_000],
      [2_000_000, 200_000],
      [1_000_000, 0],
    ],
    'by template'
  );
  t.deepEqual([net, vat, elsewhere], [6_000_000, 440_000, [100_000]]);
  t.end();
});

test('a period shown before the update says what changed', async (t) => {
  const c = await company();
  const doc = await c.bill([[S]]);
  await c.note(
    await c.bill([
      [
        [
          ['1331', 10],
          ['3335', -2],
        ],
      ],
    ]),
    '2026-10-06'
  );
  t.notOk(
    (await c.vatReturn()).issue('BILLS_PRICE_ANEW'),
    'a file made with this rule: nothing'
  );
  await notPaidAt(c.fyo);
  const september = (await c.vatReturn()).issue('BILLS_PRICE_ANEW');
  t.deepEqual(
    [Number(september.net), september.documents.length, september.notes],
    [120_000, 2, undefined],
    'September was too low by both'
  );
  t.ok(september.documents.includes(doc.name), 'with the names');
  t.ok(september.message.includes('120000.00 too low'), 'and the amount');
  const october = (await c.vatReturn('10')).issue('BILLS_PRICE_ANEW');
  t.deepEqual(
    [Number(october.net), october.notes],
    [20_000, true],
    'October too high by the debit note'
  );
  t.ok(
    september.message.includes('added it to [23] by hand') &&
      october.message.includes('took it off [23] by hand'),
    'who put it right by hand has a right return'
  );
  await notPaidAt(c.fyo, '2026-08-01T05:00:00.000Z');
  t.notOk(
    (await c.vatReturn()).issue('BILLS_PRICE_ANEW'),
    'a period that began after the update: nothing'
  );
  await notPaidAt(c.fyo);
  await updatedAt(c.fyo);
  const both = await c.vatReturn();
  t.ok(
    both.r.changes.causes.some((x: Any) => x.why === 'notPaid'),
    'a file older than issue 289 has it among its changes'
  );
  t.notOk(both.issue('BILLS_PRICE_ANEW'), 'and not twice');
  t.end();
});

test('a bill entered before the update, of a month after it', async (t) => {
  const c = await company();
  // Its file had the rules of issue 289 from the start.
  await updatedAt(c.fyo, '2026-07-01T05:00:00.000Z');
  await at('2026-07-20T05:00:00.000Z', () => c.bill([[S]]));
  await notPaidAt(c.fyo, '2026-10-02T05:00:00.000Z');
  t.ok((await c.vatReturn()).issue('BILLS_PRICE_ANEW'), 'shown before it');
  await notPaidAt(c.fyo, '2026-08-01T05:00:00.000Z');
  t.notOk((await c.vatReturn()).issue('BILLS_PRICE_ANEW'), 'never shown');
  t.end();
});

test('a bill posted since the update was never shown otherwise', async (t) => {
  const c = await company();
  const first = await c.bill([[S]]);
  await notPaidAt(c.fyo, new Date().toISOString());
  await c.bill([[S]]);
  const { net, documents } = (await c.vatReturn()).issue('BILLS_PRICE_ANEW');
  t.deepEqual([Number(net), documents], [100_000, [first.name]]);
  t.end();
});

test('close', closeAll);
