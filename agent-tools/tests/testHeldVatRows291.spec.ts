/**
 * Issue 291: input VAT held on 1388 until a bill is paid, beside other money
 * on the same account. 1388 is "other receivables", so only the tax rows of
 * bills, notes, payments and entries are VAT; a loan to a colleague isn't.
 * Synthetic TT133 company, posted directly.
 */
import test from 'tape';
import { heldTaxMovesOf } from 'models/baseModels/Invoice/heldTax';
import { heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const SUPPLIER = 'Nhà cung cấp 291 (synthetic)';
const at = accountName;
const post = async (schemaName: string, values: Any) => {
  const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
const bill = (date: string, amount: number, tax = 'Held') =>
  post(ModelNameEnum.PurchaseInvoice, {
    party: SUPPLIER,
    account: at('331'),
    date: dateFromISO(date),
    items: [{ item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax }],
  });
const pay = (invoice: Any, amount: number, date: string) =>
  post(ModelNameEnum.Payment, {
    party: SUPPLIER,
    date: dateFromISO(date),
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: at('1111'),
    paymentAccount: at('331'),
    amount: fyo.pesa(amount),
    for: [
      {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: invoice.name,
        amount: fyo.pesa(amount),
      },
    ],
  });
const entry = (date: string, lines: [string, number, number, Any?][]) =>
  post(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    accounts: lines.map(([code, debit, credit, more]) => ({
      account: at(code),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...more,
    })),
  });
const cal = async (asOf: string, period: string) => {
  const r = (await taxCalendar(
    { fyo } as Any,
    { asOf, horizon: '13weeks', vatFrequency: 'monthly' } as Any
  )) as Any;
  const o = [...r.obligations, ...r.credits].find(
    (x: Any) => x.id === `vn-vat-${period}`
  );
  return {
    vat: o ? Number(o.amount) : null,
    held: r.held.map((h: Any) => Number(h.held)),
    difference: Number(
      r.ties.find((x: Any) => x.queue === 'vn-vat')?.difference
    ),
  };
};
/** The held rows of the period, debit less credit, by document type. */
const rows = async () =>
  (await heldTaxRows(fyo)).map((r) => [
    r.schemaName,
    r.date,
    r.amount.float,
    r.releasedTo,
  ]);

test('291: a template that holds input VAT on 1388', async (t) => {
  for (const [name, account, payment_account] of [
    ['Held', at('1388'), at('1331')],
    ['Input', at('1331'), undefined],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account, rate: 10, payment_account }],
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
  await fyo.doc
    .getNewDoc('Party', {
      name: SUPPLIER,
      role: 'Supplier',
      defaultAccount: at('331'),
    })
    .sync();
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePartialPayment: true,
  });
  t.deepEqual(await rows(), [], 'nothing held yet');
});

let first: Any;
test('291: the calendar counts the bill’s VAT, not a loan on the same account', async (t) => {
  first = await bill('2026-08-05', 1000000);
  await entry('2026-08-06', [
    ['1388', 700000, 0],
    ['1111', 0, 700000],
  ]);
  t.deepEqual(
    await rows(),
    [['PurchaseInvoice', '2026-08-05', 100000, at('1331')]],
    'one held row'
  );
  t.deepEqual(
    await cal('2026-08-20', '2026-08'),
    { vat: -100000, held: [100000], difference: 0 },
    'VAT of 100,000 to deduct, not 800,000'
  );
});

test('291: paying, returning and cancelling', async (t) => {
  const payment = await pay(first, 550000, '2026-09-04');
  await pay(first, 550000, '2026-09-10');
  t.deepEqual(
    (await rows()).slice(1),
    [
      ['Payment', '2026-09-04', -50000, at('1331')],
      ['Payment', '2026-09-10', -50000, at('1331')],
    ],
    'each payment moves its part'
  );
  t.deepEqual(
    await cal('2026-09-20', '2026-08'),
    { vat: -100000, held: [], difference: 0 },
    'August is as it was, and nothing is held'
  );
  await payment.cancel();
  t.deepEqual(
    (await rows()).map((r) => r[2]),
    [100000, -50000],
    'a cancelled payment moves nothing'
  );

  const other = await bill('2026-10-05', 2000000);
  const note = (await withReturnReason(await other.getReturnDoc())) as Any;
  note.date = dateFromISO('2026-10-08');
  await note.sync();
  await note.submit();
  t.deepEqual(
    (await rows()).slice(2).map((r) => [r[1], r[2]]),
    [
      ['2026-10-05', 200000],
      ['2026-10-08', -200000],
    ],
    'a debit note takes its VAT off'
  );
});

test('291: a journal entry that settles a bill', async (t) => {
  const third = await bill('2026-11-05', 3000000);
  await entry('2026-11-20', [
    [
      '331',
      3300000,
      0,
      {
        party: SUPPLIER,
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: third.name,
      },
    ],
    ['1111', 0, 3300000],
  ]);
  t.deepEqual(
    (await rows())
      .filter((r) => String(r[1]) >= '2026-11')
      .map((r) => [r[0], r[2]]),
    [
      ['PurchaseInvoice', 300000],
      ['JournalEntry', -300000],
    ]
  );
});

/** [22] to [25] and [40a], what is named, the ledger's difference and accounts. */
const read = async (period: string, more: Any = {}) => {
  const r = (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
    .result as Any;
  return {
    lines: ['22', '23', '24', '25', '43'].map((id) =>
      Number(r.indicators.find((i: Any) => i.id === id).value)
    ),
    named: r.issues
      .filter((i: Any) => /^(BILLS|SALES)_/.test(i.code))
      .map((i: Any) => [i.code, Number(i.vat)]),
    ties: r.ledger.ties,
    others: r.ledger.inputVat.otherAccounts,
  };
};

test('291: held VAT is in the return of the bill’s month, however it is paid', async (t) => {
  const august = {
    lines: [0, 1000000, 100000, 100000, 100000],
    ties: true,
    others: [at('1388')],
  };
  // Half of the first bill is paid by now (the other payment was cancelled).
  t.deepEqual(
    await read('2026-08'),
    { ...august, named: [['BILLS_VAT_HELD', 100000]] },
    'part paid: named, as some of it is still held'
  );
  const september = await read('2026-09');
  t.deepEqual(
    [september.lines, september.ties],
    [[100000, 0, 0, 0, 100000], true],
    'its payment changes nothing there'
  );
  await pay(first, 550000, '2026-09-25');
  t.deepEqual(
    await read('2026-08'),
    { ...august, named: [] },
    'paid in full: the same figures, and no notice'
  );
  t.deepEqual(
    (await read('2026-09')).lines,
    september.lines,
    'nor in September'
  );
  t.deepEqual(
    [(await read('2026-10')).lines, (await read('2026-10')).ties],
    [[100000, 0, 0, 0, 100000], true],
    'a bill returned in its month leaves nothing'
  );
  t.deepEqual(
    [(await read('2026-11')).lines, (await read('2026-11')).ties],
    [[100000, 3000000, 300000, 300000, 400000], true],
    'settled by a journal entry in the same month'
  );
});

test('291: VAT on 1332, by itself, beside 1331 and in a reverse charge', async (t) => {
  for (const [name, details] of [
    ['Assets', [[at('1332'), 10]]],
    [
      'Reverse 1331',
      [
        [at('1331'), 10],
        [at('33311'), -10],
      ],
    ],
    [
      'Reverse 1332',
      [
        [at('1332'), 10],
        [at('33311'), -10],
      ],
    ],
  ] as [string, [string, number][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([account, rate]) => ({ account, rate })),
      })
      .sync();
  await bill('2026-12-03', 1000000, 'Assets');
  await bill('2026-12-04', 2000000, 'Input');
  const december = await read('2026-12');
  t.deepEqual(
    december,
    {
      lines: [400000, 3000000, 300000, 300000, 700000],
      named: [],
      ties: true,
      others: [at('1332')],
    },
    "the issue's example, beside a bill on 1331"
  );
  t.deepEqual(
    await cal('2026-12-20', '2026-12'),
    { vat: -700000, held: [], difference: 0 },
    'the calendar reads the same'
  );
  await bill('2026-07-03', 1000000, 'Reverse 1332');
  t.deepEqual(
    (await read('2026-07')).lines,
    [0, 1000000, 100000, 100000, 100000],
    'a reverse charge on 1332: its value is what the supplier is paid'
  );
  await bill('2026-07-04', 1000000, 'Reverse 1331');
  t.deepEqual(
    (await read('2026-07')).lines,
    [0, 2000000, 200000, 200000, 200000],
    'and on 1331'
  );
});

test('291: read from the stored rows, it is what opening each invoice gives', async (t) => {
  const rows = (await heldTaxRows(fyo)).filter((r) =>
    r.schemaName.endsWith('Invoice')
  );
  let opened = 0;
  const getDoc = fyo.doc.getDoc.bind(fyo.doc);
  fyo.doc.getDoc = ((...args: Parameters<typeof getDoc>) => {
    opened++;
    return getDoc(...args);
  }) as typeof getDoc;
  const again = await heldTaxRows(fyo).finally(() => {
    fyo.doc.getDoc = getDoc;
  });
  t.equal(opened, 0, 'no invoice in the books’ currency is opened');
  t.equal(
    again.filter((r) => r.schemaName.endsWith('Invoice')).length,
    rows.length
  );
  t.ok(rows.length >= 4, `${rows.length} rows, a debit note among them`);
  const got: Record<string, number> = {};
  const want: Record<string, number> = {};
  for (const r of rows)
    got[`${r.name} ${r.holding} ${r.releasedTo}`] =
      (got[`${r.name} ${r.holding} ${r.releasedTo}`] ?? 0) + r.amount.float;
  for (const name of new Set(rows.map((r) => r.name))) {
    const doc = (await fyo.doc.getDoc('PurchaseInvoice', name)) as Any;
    for (const m of await heldTaxMovesOf(fyo, doc))
      if (!m.amount.isZero())
        want[`${name} ${m.account} ${m.payment_account}`] = m.amount.float;
  }
  t.deepEqual(got, want);
});

test('291: one account held for two: each bill by its own template', async (t) => {
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held assets',
      details: [{ account: at('1388'), rate: 10, payment_account: at('1332') }],
    })
    .sync();
  const van = await bill('2026-08-20', 3000000, 'Held assets');
  const desk = await bill('2026-08-21', 1000000);
  const rows = await heldTaxRows(fyo);
  t.deepEqual(
    [van, desk].map((d) =>
      rows
        .filter((r) => r.name === d.name)
        .map((r) => [r.releasedTo, r.amount.float])
    ),
    [[[at('1332'), 300000]], [[at('1331'), 100000]]]
  );
});
closeTestFyo(fyo, __filename);
