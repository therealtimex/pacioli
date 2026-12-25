/**
 * Issue 297: bills with VAT the company owes itself (1331 at 10%, 33311 at
 * -10%) are named in every period, instead of the note that the ledger
 * differs when they are all of the difference. The figures don't change.
 * Synthetic TT133 company.
 */
import test from 'tape';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const buy = async (
  date: string,
  tax: string,
  amount: number,
  party = 'Supplier',
  second?: string
) => {
  const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
    party,
    account: at('331'),
    date: dateFromISO(date),
    items: [tax, second].filter(Boolean).map((t, i) => ({
      item: 'Thing',
      quantity: i ? 3 : 1,
      rate: fyo.pesa(amount),
      tax: t,
    })),
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
/** Posted before a tax of the other side was refused (issue 261). */
const old = async (run: () => Promise<unknown>) => {
  const { wrongSideOf, wrongSidesOf } = wrongSide;
  Object.assign(wrongSide, {
    wrongSideOf: () => Promise.resolve(null),
    wrongSidesOf: () => Promise.resolve([]),
  });
  try {
    await run();
  } finally {
    Object.assign(wrongSide, { wrongSideOf, wrongSidesOf });
  }
};
const giveBack = async (bill: Any, date: string) => {
  const note = withReturnReason(await bill.getReturnDoc()) as Any;
  await note.set('date', dateFromISO(date));
  await note.sync();
  await note.submit();
  return note;
};
const read = async (period: string, more: Any = {}) =>
  (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
    .result as Any;
const issues = (r: Any) =>
  r.issues.map((i: Any) => [
    i.code,
    ...(i.documents ? [i.documents, Number(i.vat)] : []),
    ...(i.notes ? ['notes'] : []),
  ]);
const line = (r: Any, ...ids: string[]) =>
  ids.map((id) => Number(r.indicators.find((i: Any) => i.id === id).value));

test('297: setup', async (t) => {
  for (const [name, details] of [
    [
      'Abroad',
      [
        ['1331', 10],
        ['33311', -10],
      ],
    ],
    [
      'Abroad assets',
      [
        ['1332', 10],
        ['33311', -10],
      ],
    ],
    [
      'Abroad held',
      [
        ['1388', 10, '1331'],
        ['33311', -10],
      ],
    ],
    ['Own in', [['1331', 10]]],
    [
      'Abroad half',
      [
        ['1331', 10],
        ['33311', -5],
      ],
    ],
    [
      'Half in cost',
      [
        ['1331', 5],
        ['6422', 5],
        ['33311', -10],
      ],
    ],
    ['Held', [['1388', 10, '1331']]],
    ['Assets', [['1332', 10]]],
    ['Own out', [['33311', 10]]],
    [
      'Import',
      [
        ['1331', 10],
        ['33312', -10],
      ],
    ],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          ...(payment_account ? { payment_account: at(payment_account) } : {}),
        })),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  for (const name of ['Supplier', 'Contractor'])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Supplier',
        defaultAccount: at('331'),
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Buyer',
      role: 'Customer',
      defaultAccount: at('131'),
    })
    .sync();
  t.pass('ready');
});

let bill: Any;
test('297: the bill is named, and takes the place of the ledger’s note', async (t) => {
  bill = await buy('2026-07-10', 'Abroad', 1000000);
  await buy('2026-07-11', 'VAT-10-IN', 500000);
  const july = await read('2026-07');
  t.deepEqual(issues(july), [['BILLS_OWE_VAT', [bill.name], 100000]]);
  t.deepEqual(
    line(july, '23', '24', '25', '28'),
    [1500000, 150000, 150000, 0],
    'the figures are as they were'
  );
  t.deepEqual(
    [july.ledger.ties, Number(july.ledger.outputVat.difference)],
    [false, 100000],
    'the tie still shows it'
  );
  t.match(
    july.issues[0].message,
    /already deducts 100000\.00 of it, in \[24\] and \[25\], but none of that VAT is in \[28\]. It can be deducted only if the company has declared and paid it/
  );
});

test('297: on 1332, and held until payment: the same words, once', async (t) => {
  const asset = await buy('2026-08-10', 'Abroad assets', 2000000);
  const held = await buy('2026-08-11', 'Abroad held', 3000000);
  t.deepEqual(issues(await read('2026-08', { carriedForwardIn: '0' })), [
    ['BILLS_OWE_VAT', [asset.name, held.name], 500000],
  ]);
});

test('297: a debit note, in the same period and in a later one', async (t) => {
  const own = await buy('2026-09-01', 'Abroad', 400000);
  await giveBack(own, '2026-09-02');
  const note = await giveBack(bill, '2026-09-03');
  const september = await read('2026-09', { carriedForwardIn: '0' });
  t.deepEqual(issues(september), [
    ['BILLS_OWE_VAT', [note.name], 100000, 'notes'],
  ]);
  t.match(
    september.issues[0].message,
    /100000\.00 of it is taken off \[24\] and \[25\] but not off \[28\]/
  );
});

test('297: with another difference, both are said', async (t) => {
  const mine = await buy('2026-10-05', 'Abroad', 1000000);
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-10-06'),
    accounts: [
      { account: at('6422'), debit: fyo.pesa(7000) },
      { account: at('33311'), credit: fyo.pesa(7000) },
    ],
  }) as Any;
  await entry.sync();
  await entry.submit();
  t.deepEqual(issues(await read('2026-10', { carriedForwardIn: '0' })), [
    ['BILLS_OWE_VAT', [mine.name], 100000],
    ['LEDGER_DIFFERS'],
  ]);
});

test('297: the ledger’s note stays when something else is hidden in it', async (t) => {
  const codes = async (period: string) =>
    issues(await read(period, { carriedForwardIn: '0' })).map((i: Any) => i[0]);
  // January: two entries on 33311 that cancel out.
  await buy('2027-01-05', 'Abroad', 1000000);
  for (const [debit, credit] of [
    ['6422', '33311'],
    ['33311', '6422'],
  ]) {
    const entry = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2027-01-06'),
      accounts: [
        { account: at(debit), debit: fyo.pesa(7000) },
        { account: at(credit), credit: fyo.pesa(7000) },
      ],
    }) as Any;
    await entry.sync();
    await entry.submit();
  }
  t.deepEqual(await codes('2027-01'), ['BILLS_OWE_VAT', 'LEDGER_DIFFERS']);
  // February: a sale whose VAT is on 1331 differs there, with no entry named.
  await buy('2027-02-05', 'Abroad', 1000000);
  const sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Buyer',
    account: at('131'),
    date: dateFromISO('2027-02-06'),
    items: [
      { item: 'Thing', quantity: 1, rate: fyo.pesa(1000000), tax: 'Own in' },
    ],
  }) as Any;
  await old(async () => {
    await sale.sync();
    await sale.submit();
  });
  t.deepEqual(await codes('2027-02'), [
    'BILLS_OWE_VAT',
    'SALES_ON_PURCHASE_VAT',
    'LEDGER_DIFFERS',
  ]);
  // March: a bill with VAT it owes, and three times as much
  // on 33311 for another reason.
  await old(() => buy('2027-03-05', 'Abroad', 1000000, 'Supplier', 'Own out'));
  const march = await codes('2027-03');
  t.ok(march.includes('BILLS_OWE_VAT') && march.includes('BILLS_ON_SALES_VAT'));
  t.ok(march.includes('LEDGER_DIFFERS'), 'its other row isn’t explained');
});

test('297: VAT on imports is not named: it isn’t on 33311', async (t) => {
  await buy('2026-11-05', 'Import', 1000000);
  const november = await read('2026-11', { carriedForwardIn: '0' });
  t.notOk(november.issues.some((i: Any) => i.code === 'BILLS_OWE_VAT'));
});

test('297: a foreign contractor’s bill too, unless they are named on the return', async (t) => {
  const theirs = await buy('2026-12-05', 'Abroad', 1000000, 'Contractor');
  const mine = await buy('2026-12-06', 'Abroad', 2000000);
  t.deepEqual(issues(await read('2026-12', { carriedForwardIn: '0' })), [
    ['BILLS_OWE_VAT', [theirs.name, mine.name], 300000],
  ]);
  t.deepEqual(
    issues(
      await read('2026-12', {
        carriedForwardIn: '0',
        fctContractors: [
          {
            party: 'Contractor',
            vatGroup: 'services',
            citLine: 'services',
            priceIncludesTax: false,
            treatyCitReliefPercent: 0,
          },
        ],
      })
    ),
    [
      ['BILLS_OWE_VAT', [mine.name], 200000],
      ['CONTRACTOR_BILL_VAT', [theirs.name], 100000],
    ],
    'then it is left out of [24] (issue 298)'
  );
});

test('297: a bill that owes less than its VAT, and a held bill’s debit note', async (t) => {
  const part = await buy('2027-04-05', 'Abroad half', 1000000);
  t.deepEqual(issues(await read('2027-04', { carriedForwardIn: '0' })), [
    ['BILLS_OWE_VAT', [part.name], 50000],
  ]);
  const held = await buy('2027-05-05', 'Held', 1000000);
  t.deepEqual(issues(await read('2027-05', { carriedForwardIn: '0' })), [
    ['BILLS_VAT_HELD', [held.name], 100000],
  ]);
  await giveBack(held, '2027-06-05');
  t.deepEqual(
    issues(await read('2027-06', { carriedForwardIn: '0' })),
    [],
    'the note takes it off in its own month: nothing to ask'
  );
});

test('297: a bill that deducts half of what it owes: only that half, and the ledger’s note stays', async (t) => {
  const half = await buy('2027-08-05', 'Half in cost', 1000000);
  const august = await read('2027-08', { carriedForwardIn: '0' });
  t.deepEqual(issues(august), [
    ['BILLS_OWE_VAT', [half.name], 50000],
    ['LEDGER_DIFFERS'],
  ]);
  t.equal(Number(august.ledger.outputVat.difference), 100000);
  t.match(august.issues[0].message, /already deducts 50000\.00 of it/);
  // Beside another line's VAT, still only its own half.
  const mixed = await buy(
    '2027-09-05',
    'Half in cost',
    1000000,
    'Supplier',
    'VAT-10-IN'
  );
  t.deepEqual(issues(await read('2027-09', { carriedForwardIn: '0' })), [
    ['BILLS_OWE_VAT', [mixed.name], 50000],
    ['LEDGER_DIFFERS'],
  ]);
});

test('297: VAT held on another line of such a bill is still named', async (t) => {
  // 100,000 owed itself, and 300,000 held for another reason.
  const both = await buy('2027-10-05', 'Abroad', 1000000, 'Supplier', 'Held');
  t.deepEqual(issues(await read('2027-10', { carriedForwardIn: '0' })).sort(), [
    ['BILLS_OWE_VAT', [both.name], 100000],
    ['BILLS_VAT_HELD', [both.name], 300000],
  ]);
  const same = await buy(
    '2027-11-05',
    'Abroad held',
    1000000,
    'Supplier',
    'Held'
  );
  t.deepEqual(
    issues(await read('2027-11', { carriedForwardIn: '0' })).sort(),
    [
      ['BILLS_OWE_VAT', [same.name], 100000],
      ['BILLS_VAT_HELD', [same.name], 300000],
    ],
    'also on the same account'
  );
});

test('297: bills in dollars at odd rates: each row as it was posted', async (t) => {
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Abroad Ltd',
      role: 'Supplier',
      currency: 'USD',
      defaultAccount: at('331'),
    })
    .sync();
  const usd = async (date: string, amount: number, rate: number) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Abroad Ltd',
      account: at('331'),
      date: dateFromISO(date),
      currency: 'USD',
      exchangeRate: rate,
      items: [
        { item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax: 'Abroad' },
      ],
    }) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const bills = [
    await usd('2027-12-05', 1000.33, 25437.13),
    await usd('2027-12-06', 77.77, 25391.77),
    await usd('2027-12-07', 61.13, 25391.77),
  ];
  const december = await read('2027-12', { carriedForwardIn: '0' });
  t.deepEqual(
    december.issues.map((i: Any) => [i.code, i.documents]),
    [['BILLS_OWE_VAT', bills.map((b) => b.name)]]
  );
  t.equal(
    Number(december.issues[0].vat),
    Number(december.ledger.outputVat.difference),
    'the VAT named is what the books differ by'
  );
  const list = (
    (await invokeAgentTool(fyo, 'get_vat_invoice_list', {
      kind: 'purchase',
      fromDate: '2027-12-01',
      toDate: '2027-12-31',
    })) as Any
  ).result;
  t.equal(list.rows.length, 3);
  t.notOk(
    'selfOwed' in list,
    'the list doesn’t give what only the return uses'
  );
});

test('291: 1332 offset in the entry that settles the tax is no difference', async (t) => {
  await buy('2027-07-05', 'Assets', 1000000);
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2027-07-31'),
    accounts: [
      { account: at('33311'), debit: fyo.pesa(100000) },
      { account: at('1332'), credit: fyo.pesa(100000) },
    ],
  }) as Any;
  await entry.sync();
  await entry.submit();
  const july = await read('2027-07', { carriedForwardIn: '0' });
  t.deepEqual([july.ledger.ties, july.ledger.differences], [true, []]);
  t.equal(july.ledger.settlementsLeftOut.length, 1);
});
closeTestFyo(fyo, __filename);
