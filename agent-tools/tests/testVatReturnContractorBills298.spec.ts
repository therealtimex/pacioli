/**
 * Issue 298: a named foreign contractor's VAT is in [24] once, as withheld.
 * Their bill's own VAT is left out and named, except VAT on imports (33312)
 * and the VAT of a contractor for whom none is withheld. Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { accountName as at, setupVnTestFyo } from './vnFixture';
import { contractorsAt, updatedAt } from './vatReturnMoment';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

type Line = [tax: string | null, amount: number];
const billOf = async (
  vatInvoice: Any,
  date: string,
  party: string,
  ...lines: Line[]
) => {
  const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
    party,
    ...vatInvoice,
    account: at('331'),
    date: dateFromISO(date),
    items: lines.map(([tax, amount], i) => ({
      item: i ? 'Work' : 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount),
      tax,
    })),
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
const buy = (...of: [string, string, ...Line[]]) => billOf({}, ...of);
/** With the seller's VAT invoice, as an import or the agent enters it. */
const invoiced = (
  invoiceSeries: string,
  invoiceNumber: string,
  ...of: [string, string, ...Line[]]
) => billOf({ invoiceSeries, invoiceNumber }, ...of);
const giveBack = async (bill: Any, date: string) => {
  const note = withReturnReason(await bill.getReturnDoc()) as Any;
  await note.set('date', dateFromISO(date));
  await note.sync();
  await note.submit();
  return note;
};
const post = async (date: string, rows: [string, number, string?][]) => {
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    accounts: rows.map(([account, amount, party]) => ({
      account: at(account),
      ...(party ? { party } : {}),
      ...(amount > 0
        ? { debit: fyo.pesa(amount) }
        : { credit: fyo.pesa(-amount) }),
    })),
  }) as Any;
  await entry.sync();
  await entry.submit();
  return entry;
};
/** Paid from the bank, with 5% VAT and 5% CIT withheld. */
const pay = (date: string, party: string, amount: number) =>
  post(date, [
    ['331', amount, party],
    ['33311', -amount / 20],
    ['3334', -amount / 20],
    ['1121', -amount * 0.9],
  ]);
const NAMED = { fctContractors: [{ party: 'Contractor' }] };
const read = async (period: string, more: Any = {}) =>
  (
    await invokeAgentTool(fyo, 'get_vat_return', {
      period,
      carriedForwardIn: '0',
      ...NAMED,
      ...more,
    })
  ).result as Any;
const line = (r: Any, ...ids: string[]) =>
  ids.map((id) => Number(r.indicators.find((i: Any) => i.id === id).value));
const issues = (r: Any) =>
  r.issues
    // The notes on the contractors' terms and entries have tests of their own.
    .filter((i: Any) => !i.code.startsWith('FCT_'))
    .map((i: Any) => [
      i.code,
      ...(i.documents ? [i.documents] : []),
      ...(i.vat ? [Number(i.vat)] : []),
      ...(i.notes ? ['notes'] : []),
    ]);

test('298: setup', async (t) => {
  for (const [name, details] of [
    [
      'Import',
      [
        ['1331', 10],
        ['33312', -10],
      ],
    ],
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
    ['Held', [['1388', 10, '1331']]],
    [
      'Import, half in the cost',
      [
        ['1331', 5],
        ['6422', 5],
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
  for (const name of ['Thing', 'Work'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(1),
        for: 'Purchases',
        itemType: 'Service',
        trackItem: false,
        expenseAccount: at('6422'),
        incomeAccount: at('5111'),
      })
      .sync();
  const terms = { fctCitLine: 'services', fctPriceIncludesTax: 'includes' };
  for (const [name, more] of [
    ['Supplier', {}],
    [
      'Contractor',
      { foreignContractor: true, fctVatGroup: 'services', ...terms },
    ],
    ['Other', { foreignContractor: true, fctVatGroup: 'services', ...terms }],
    [
      'Has an office here',
      { foreignContractor: true, fctVatGroup: 'notSubject', ...terms },
    ],
    ['Not decided', { foreignContractor: true }],
    [
      'Reinsurer',
      {
        foreignContractor: true,
        fctVatGroup: 'services',
        fctCitLine: 'securitiesReinsurance',
        fctSecuritiesKind: 'reinsurance',
        fctPriceIncludesTax: 'includes',
      },
    ],
  ] as [string, Any][])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Supplier',
        defaultAccount: at('331'),
        ...more,
      })
      .sync();
  t.pass('ready');
});

const documents: Any[] = [];
test('298: by whose VAT it is', async (t) => {
  for (const [period, lines, v24, left] of [
    ['2026-07', [['Import', 3000000]], 300000, 0],
    ['2026-08', [['Abroad', 3000000]], 0, 300000],
    ['2026-09', [['VAT-10-IN', 3000000]], 0, 300000],
    [
      '2026-10',
      [
        ['Import', 3000000],
        ['VAT-10-IN', 1000000],
      ],
      300000,
      100000,
    ],
    [
      '2026-11',
      [
        ['Import', 3000000],
        ['Abroad', 1000000],
      ],
      300000,
      100000,
    ],
    ['2026-12', [['Held', 1000000]], 0, 100000],
    [
      '2027-01',
      [
        ['Abroad assets', 1000000],
        [null, 500000],
      ],
      0,
      100000,
    ],
  ] as [string, Line[], number, number][]) {
    const bill = await buy(`${period}-05`, 'Contractor', ...lines);
    documents.push(bill);
    const r = await read(period);
    const net = lines.reduce((n, [, amount]) => n + amount, 0);
    t.deepEqual(line(r, '23', '24', '25'), [net, v24, v24], `${period} lines`);
    t.deepEqual(
      issues(r),
      left ? [['CONTRACTOR_BILL_VAT', [bill.name], left]] : [],
      `${period}: said once, and the ledger’s note isn’t`
    );
    t.equal(r.ledger.ties, !left, `${period}: the tie still shows it`);
    t.deepEqual(
      line(await read(period, { fctContractors: [] }), '24'),
      [v24 + left],
      `${period}: with no contractor in use, as before`
    );
  }
});

test('298: the VAT withheld counts in the month it is withheld', async (t) => {
  const bill = await buy('2027-02-05', 'Contractor', ['VAT-10-IN', 1000000]);
  await pay('2027-02-20', 'Contractor', 1100000);
  const same = await read('2027-02');
  t.deepEqual(line(same, '24', '25'), [55000, 55000]);
  t.deepEqual(issues(same)[0], ['CONTRACTOR_BILL_VAT', [bill.name], 100000]);

  await buy('2027-03-05', 'Contractor', [null, 1000000]);
  await buy('2027-03-06', 'Contractor', ['VAT-10-IN', 1000000]);
  await pay('2027-04-20', 'Contractor', 2000000);
  t.deepEqual(line(await read('2027-03'), '24'), [0], 'billed');
  t.deepEqual(line(await read('2027-04'), '24'), [100000], 'paid');
});

test('298: every marked contractor, and only they', async (t) => {
  const other = await buy('2027-05-05', 'Other', ['VAT-10-IN', 1000000]);
  const undecided = await buy('2027-05-06', 'Not decided', [
    'VAT-10-IN',
    2000000,
  ]);
  await buy('2027-05-07', 'Supplier', ['VAT-10-IN', 4000000]);
  const r = await read('2027-05');
  t.deepEqual(line(r, '24'), [400000], 'the supplier’s');
  t.ok(
    r.issues.some((i: Any) => i.code === 'FCT_UNDECIDED'),
    'and that one isn’t decided stands beside it'
  );
  t.deepEqual(issues(r), [
    ['CONTRACTOR_BILL_VAT', [other.name, undecided.name], 300000],
  ]);
});

test('298: no VAT is withheld for them: it stays, and is named', async (t) => {
  const own = await buy('2027-06-05', 'Has an office here', [
    'VAT-10-IN',
    1000000,
  ]);
  const owed = await buy('2027-06-06', 'Has an office here', [
    'Abroad',
    2000000,
  ]);
  await buy('2027-06-07', 'Has an office here', ['Import', 4000000]);
  const r = await read('2027-06');
  t.deepEqual(line(r, '24'), [700000]);
  t.deepEqual(issues(r), [
    ['BILLS_OWE_VAT', [owed.name], 200000],
    ['CONTRACTOR_OWN_VAT', [own.name], 100000],
  ]);
  t.match(
    r.issues[1].message,
    /only if they gave the company a Vietnamese VAT invoice/
  );
  // Terms given in the call win over the stored ones.
  const terms = {
    party: 'Has an office here',
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
  };
  t.deepEqual(line(await read('2027-06', { fctContractors: [terms] }), '24'), [
    400000,
  ]);
});

test('298: debit notes, in the same period and in a later one', async (t) => {
  const one = await buy('2027-07-05', 'Contractor', ['VAT-10-IN', 1000000]);
  const two = await buy('2027-07-06', 'Contractor', ['Import', 3000000]);
  await giveBack(one, '2027-07-08');
  const july = await read('2027-07');
  t.deepEqual([line(july, '24'), issues(july)], [[300000], []]);
  const three = await buy('2027-07-09', 'Contractor', ['VAT-10-IN', 2000000]);
  const note = await giveBack(three, '2027-08-02');
  await giveBack(two, '2027-08-03');
  const august = await read('2027-08');
  t.deepEqual(line(august, '24'), [-300000], 'only the import VAT comes off');
  t.deepEqual(issues(august), [
    ['CONTRACTOR_BILL_VAT', [note.name], 200000, 'notes'],
  ]);
});

test('298: a debit note of one with no VAT withheld', async (t) => {
  const bill = await buy('2030-01-05', 'Has an office here', [
    'VAT-10-IN',
    1000000,
  ]);
  const note = await giveBack(bill, '2030-02-02');
  const r = await read('2030-02');
  t.deepEqual(
    [line(r, '24'), issues(r)],
    [[-100000], [['CONTRACTOR_OWN_VAT', [note.name], 100000, 'notes']]]
  );
  t.match(r.issues[0].message, /take back VAT on bills of foreign contractors/);
});

test('298: [22] from the books, up to what the bills put there', async (t) => {
  // Seven bills in the table, and those of February, March, May and July.
  const r = await read('2027-09', { carriedForwardIn: undefined });
  const [v22] = line(r, '22');
  const said = r.issues.find((i: Any) => i.code === 'CONTRACTOR_VAT_IN_22');
  t.ok(v22 > 0 && said, 'said');
  t.ok(Number(said.vat) > 0 && Number(said.vat) <= v22, 'never more than [22]');
  const codes = (await read('2027-09')).issues.map((i: Any) => i.code);
  t.notOk(codes.includes('CONTRACTOR_VAT_IN_22'), 'not when it is stated');
  const first = await read('2026-08', { carriedForwardIn: undefined });
  t.notOk(
    first.issues.some((i: Any) => i.code === 'CONTRACTOR_VAT_IN_22'),
    'July’s import VAT isn’t such VAT'
  );
  const october = await read('2026-10', { carriedForwardIn: undefined });
  t.equal(
    Number(
      october.issues.find((i: Any) => i.code === 'CONTRACTOR_VAT_IN_22').vat
    ),
    600000,
    'August’s too, though it is on 33311: [22] isn’t less by that (issue 390)'
  );
  const most = async (period: string, more: Any = {}) => {
    const { issues: all } = await read(period, {
      carriedForwardIn: undefined,
      ...more,
    });
    const i = all.find((x: Any) => x.code === 'CONTRACTOR_VAT_IN_22');
    return i ? Number(i.vat) : null;
  };
  t.equal(await most('2027-01'), 900000, 'with what December’s bill holds');
  t.equal(
    await most('2027-07'),
    1500000,
    'without June’s, of the one with no VAT withheld'
  );
  t.equal(
    await most('2027-07', { carriedForwardIn: '700000' }),
    null,
    'not of a figure the caller gives'
  );
});

test('298: a period that an earlier version showed', async (t) => {
  t.notOk(
    (await read('2026-09')).issues[0].earlier,
    'a file made with this rule has none'
  );
  await contractorsAt(fyo);
  const r = await read('2026-09');
  t.deepEqual(
    r.issues[0].earlier.lines.map((l: Any) => [
      l.id,
      Number(l.before),
      Number(l.now),
    ]),
    [
      ['24', 300000, 0],
      ['25', 300000, 0],
      ['36', -300000, 0],
      ['41', 300000, 0],
      ['43', 300000, 0],
    ]
  );
  t.match(
    r.issues[0].message,
    /Earlier versions of Pacioli counted the VAT on all bills/
  );
  // A period that begins after the update, whenever this test runs.
  await buy('2090-05-05', 'Contractor', ['VAT-10-IN', 1000000]);
  t.ok((await read('2090-05')).issues[0].earlier, 'begun before the update');
  await contractorsAt(fyo, new Date(Date.now() + 3600000).toISOString());
  const after = await read('2090-05');
  t.equal(after.issues[0].code, 'CONTRACTOR_BILL_VAT');
  t.notOk(after.issues[0].earlier, 'begun after it');
});

test('298: a period that issue 289’s rules changed too', async (t) => {
  const own = await buy('2027-10-05', 'Supplier', ['Held', 1000000]);
  const theirs = await buy('2027-10-06', 'Contractor', ['Held', 2000000]);
  await buy('2027-10-07', 'Contractor', ['Abroad assets', 4000000]);
  await updatedAt(fyo);
  await contractorsAt(fyo);
  const r = await read('2027-10');
  t.deepEqual(line(r, '24'), [100000]);
  t.deepEqual(
    r.changes.causes.map((x: Any) => [x.why, x.documents, Number(x.vat ?? 0)]),
    [
      ['inputVat', [own.name], 100000],
      ['contractorVat', [theirs.name], 0],
    ],
    'the VAT is the supplier’s only; the contractor’s was in [23]'
  );
  t.equal(r.changes.effect, 'carried', 'and none of it is owed by the company');
  t.deepEqual(
    r.issues
      .find((i: Any) => i.code === 'CONTRACTOR_BILL_VAT')
      .earlier.lines.filter((l: Any) => l.id === '24')
      .map((l: Any) => [Number(l.before), Number(l.now)]),
    [[700000, 100000]],
    'and this rule’s part is on its own bills'
  );
});

test('298: a bill that is a Vietnamese VAT invoice has words of its own', async (t) => {
  const theirs = await invoiced(
    '1C29TAA',
    '100',
    '2029-10-05',
    'Contractor',
    ['VAT-10-IN', 600000],
    ['VAT-10-IN', 400000]
  );
  const plain = await buy('2029-10-06', 'Contractor', ['VAT-10-IN', 2000000]);
  const sales = await invoiced('2C29TAA', '101', '2029-10-07', 'Contractor', [
    'VAT-10-IN',
    1000000,
  ]);
  const both = [
    ['CONTRACTOR_VAT_INVOICE', [theirs.name], 100000],
    ['CONTRACTOR_BILL_VAT', [plain.name, sales.name], 300000],
  ];
  const r = await read('2029-10');
  t.deepEqual([line(r, '24'), issues(r)], [[0], both], 'neither is in [24]');
  t.match(r.issues[0].message, /isn't in \[24\] or \[25\] yet\. Ask the accou/);
  // One line given back within the period: with its bill, less that.
  const part = withReturnReason(await theirs.getReturnDoc()) as Any;
  await part.set('date', dateFromISO('2029-10-20'));
  await part.remove('items', 0);
  await part.sync();
  await part.submit();
  t.deepEqual(issues(await read('2029-10'))[0], [
    'CONTRACTOR_VAT_INVOICE',
    [theirs.name, part.name],
    60000,
  ]);
  // Not subject: all their bills count, with or without such an invoice.
  const terms = { party: 'Contractor', vatGroup: 'notSubject' };
  const free = await read('2029-10', { fctContractors: [terms] });
  t.deepEqual([line(free, '24'), issues(free).map((i: Any) => i[0])].flat(), [
    360000,
    'CONTRACTOR_OWN_VAT',
  ]);
});

test('298: a debit note for such a bill of an earlier period', async (t) => {
  const bill = await invoiced('C29TAA', '7', '2029-11-05', 'Contractor', [
    'VAT-10-IN',
    1000000,
  ]);
  const note = await giveBack(bill, '2029-12-02');
  const r = await read('2029-12');
  t.deepEqual(
    [line(r, '24'), issues(r)],
    [[0], [['CONTRACTOR_BILL_VAT', [note.name], 100000, 'notes']]]
  );
  const was = (x: Any) =>
    x.earlier?.lines
      .filter((l: Any) => l.id === '24')
      .map((l: Any) => [Number(l.before), Number(l.now)]);
  t.deepEqual(
    r.issues.filter((i: Any) => i.earlier).map(was),
    [[[-100000, 0]]],
    'earlier versions took its VAT off'
  );
  // Beside a bill, the lines stand once, on the bill.
  await buy('2029-12-06', 'Contractor', ['VAT-10-IN', 3000000]);
  const both = await read('2029-12');
  t.deepEqual(
    both.issues
      .filter((i: Any) => i.code === 'CONTRACTOR_BILL_VAT')
      .map((i: Any) => [Boolean(i.notes), was(i) ?? null])
      .sort(),
    [
      [false, [[200000, 0]]],
      [true, null],
    ]
  );
});

test('298: such a bill alone, in a period that an earlier version showed', async (t) => {
  const bill = await invoiced('1C29TAA', '8', '2029-09-05', 'Contractor', [
    'VAT-10-IN',
    1000000,
  ]);
  const r = await read('2029-09');
  t.deepEqual(issues(r), [['CONTRACTOR_VAT_INVOICE', [bill.name], 100000]]);
  t.deepEqual(
    r.issues[0].earlier.lines
      .filter((l: Any) => l.id === '24')
      .map((l: Any) => [Number(l.before), Number(l.now)]),
    [[100000, 0]]
  );
});

test('298: a reinsurer, who is on a form of their own', async (t) => {
  const bill = await buy('2028-01-05', 'Reinsurer', ['VAT-10-IN', 1000000]);
  const r = await read('2028-01');
  t.deepEqual(line(r, '24'), [0]);
  t.deepEqual(issues(r), [['CONTRACTOR_BILL_VAT', [bill.name], 100000]]);
});

test('298: VAT on imports that is half in the cost', async (t) => {
  await buy('2028-02-05', 'Contractor', ['Import, half in the cost', 1000000]);
  const r = await read('2028-02');
  t.deepEqual([line(r, '24'), issues(r)], [[50000], []], 'no less, no more');
});

test('298: [22] is less than those bills once an entry took VAT off', async (t) => {
  const from = { carriedForwardIn: undefined };
  const [v22] = line(await read('2028-04', from), '22');
  await post('2028-03-10', [
    ['6422', v22 - 50000],
    ['1331', 50000 - v22],
  ]);
  const r = await read('2028-04', from);
  t.deepEqual(line(r, '22'), [50000]);
  t.equal(
    Number(r.issues.find((i: Any) => i.code === 'CONTRACTOR_VAT_IN_22').vat),
    50000
  );
});

test('298: the list itself doesn’t change', async (t) => {
  const { result } = (await invokeAgentTool(fyo, 'get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-10-01',
    toDate: '2026-10-31',
  })) as Any;
  t.equal(Number(result.total.vat), 400000);
  t.notOk('importVat' in result, 'nor what an agent is given');
});

closeTestFyo(fyo, __filename);
