/**
 * A Vietnamese company whose chart has no account numbers, as in a file from
 * Frappe Books: its VAT is on "33311 - ..." by name. The VAT lists read each
 * VAT as 0 there and said nothing. Now both refuse, as the VAT return does, and
 * the tax calendar says which tax it can't see. A chart with the numbers, and a
 * company in another country, answer as before.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const OUT = '33311 - Thuế GTGT đầu ra';
const IN = '1331 - Thuế GTGT được khấu trừ';
const OCTOBER = { fromDate: '2026-10-01', toDate: '2026-10-31' };

const read = async (name: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
const refusal = async (name: string, input: Record<string, unknown>) => {
  try {
    await read(name, input);
    return null;
  } catch (e) {
    return e as AgentToolError & { details: Any };
  }
};
const list = (kind: string, more = {}) =>
  refusal('get_vat_invoice_list', { kind, ...OCTOBER, ...more });
const calendar = (asOf = '2026-10-31') =>
  read('get_tax_calendar', { asOf, horizon: '13weeks' });
const number = (account: string, accountNumber: string | null) =>
  fyo.db.update('Account', { name: account, accountNumber });
const country = async (name: string, countryCode: string) => {
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ country: name });
  await (await fyo.doc.getDoc('SystemSettings')).setAndSync({ countryCode });
};

test('setup: a Vietnamese company on a chart without numbers', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Công ty TNHH Mẫu Thử',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  for (const [name, rootType, parentAccount] of [
    [OUT, 'Liability', 'Duties and Taxes'],
    [IN, 'Asset', 'Tax Assets'],
  ])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        rootType,
        parentAccount,
        accountType: 'Tax',
      })
      .sync();
  for (const [name, account] of [
    ['VAT 10', OUT],
    ['VAT 10 mua', IN],
  ])
    await fyo.doc
      .getNewDoc('Tax', { name, details: [{ account, rate: 10 }] })
      .sync();
  await fyo.doc.getNewDoc('Party', { name: 'Khách Mẫu', role: 'Both' }).sync();
  for (const [schemaName, account, income, tax] of [
    ['SalesInvoice', 'Debtors', 'Sales', 'VAT 10'],
    ['PurchaseInvoice', 'Creditors', 'Marketing Expenses', 'VAT 10 mua'],
  ]) {
    const item = `Việc ${schemaName}`;
    await fyo.doc
      .getNewDoc('Item', {
        name: item,
        itemType: 'Service',
        rate: fyo.pesa(1_000_000),
        incomeAccount: 'Sales',
        expenseAccount: 'Marketing Expenses',
        unit: 'Unit',
      })
      .sync();
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Khách Mẫu',
      account,
      date: parseCalendarDate('2026-10-05'),
      items: [
        { item, account: income, quantity: 1, rate: fyo.pesa(1_000_000), tax },
      ],
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
  }
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Any[];
  const booked = (account: string) =>
    rows
      .filter((r) => r.account === account)
      .map((r) => [Number(r.debit), Number(r.credit)]);
  t.deepEqual(
    [booked(OUT), booked(IN)],
    [[[0, 100_000]], [[100_000, 0]]],
    'the books have the VAT of both'
  );
  t.end();
});

test('no number: both lists refuse, as the return does', async (t) => {
  for (const [kind, account, other] of [
    ['sales', '33311', '1331 '],
    ['purchase', '1331', '33311, '],
  ]) {
    for (const more of [{}, { format: 'csv' }]) {
      const e = await list(kind, more);
      t.deepEqual(
        [e?.code, e?.details?.reason, e?.details?.account],
        ['BUSINESS_RULE_VIOLATION', 'VAT_LIST_NO_ACCOUNT', account],
        `${kind} ${JSON.stringify(more)}`
      );
      t.ok(
        e?.message.includes(`with the number ${account},`) &&
          !e.message.includes(`number ${other}`),
        `its words name ${account}`
      );
    }
  }
  t.equal(
    (await refusal('get_vat_return', { period: '2026-10' }))?.details?.reason,
    'VAT_RETURN_NOT_VIETNAM_TT133',
    'and the return'
  );
  t.end();
});

test('no number: the calendar says which tax it can’t see', async (t) => {
  const cal = await calendar();
  t.deepEqual(
    cal.unknown
      .map((o: Any) => [o.id, o.kind, o.fact])
      .sort()
      .reverse(),
    [
      [
        'vn-vat',
        'VAT',
        'the chart has no account with the number 33311 or 1331',
      ],
      [
        'vn-cit',
        'CIT provisional',
        'the chart has no account with the number 3334',
      ],
    ],
    'two taxes not known'
  );
  const issue = cal.issues.find(
    (i: Any) => i.code === 'TAX_ACCOUNTS_NOT_FOUND'
  );
  t.deepEqual(issue?.accounts, ['33311', '1331', '3334'], 'the issue');
  t.ok(/33311, 1331, 3334/.test(issue?.message), 'its words name them');
  t.ok(
    /2 tax items can't be sized yet/.test(cal.spendable.sentence.en),
    `the sentence about what can be spent: ${cal.spendable.sentence.en}`
  );
  const brief = await read('get_owner_brief', { asOf: '2026-10-31' });
  t.ok(
    /2 tax items can't be sized yet/.test(JSON.stringify(brief)),
    'and the owner’s brief'
  );
  t.end();
});

test('with one number: that list answers, the other refuses', async (t) => {
  await number(OUT, '33311');
  const sales = await read('get_vat_invoice_list', {
    kind: 'sales',
    ...OCTOBER,
  });
  t.deepEqual(
    [sales.vatAccounts, sales.total.net, sales.total.vat],
    [[OUT], '1000000', '100000'],
    'the sales with their VAT'
  );
  const e = await list('purchase');
  t.equal(e?.details?.account, '1331', 'the purchases still refuse');
  const cal = await calendar();
  t.deepEqual(
    [
      cal.issues.find((i: Any) => i.code === 'TAX_ACCOUNTS_NOT_FOUND')
        ?.accounts,
      cal.unknown.find((o: Any) => o.id === 'vn-vat')?.fact,
    ],
    [['1331', '3334'], 'the chart has no account with the number 1331'],
    'the calendar names the rest'
  );
  t.end();
});

test('with both numbers: both lists answer', async (t) => {
  await number(IN, '1331');
  const purchase = await read('get_vat_invoice_list', {
    kind: 'purchase',
    ...OCTOBER,
  });
  t.deepEqual(
    [purchase.vatAccounts, purchase.total.net, purchase.total.vat],
    [[IN], '1000000', '100000'],
    'the purchases with their VAT'
  );
  t.deepEqual(
    (await calendar()).issues
      .filter((i: Any) => i.code === 'TAX_ACCOUNTS_NOT_FOUND')
      .map((i: Any) => i.accounts),
    [['3334']],
    'only the corporate income tax is left'
  );
  await number(OUT, null);
  await number(IN, null);
  t.end();
});

/** Newer accounts with the numbers, beside the ones without. */
const NEW = ['Thuế đầu ra mới', 'Thuế đầu vào mới'];

test('the numbers on newer accounts: the tax on the old ones is named, in no figure', async (t) => {
  for (const [i, accountNumber, rootType, parentAccount] of [
    [0, '33311', 'Liability', 'Duties and Taxes'],
    [1, '1331', 'Asset', 'Tax Assets'],
  ] as const)
    await fyo.doc
      .getNewDoc('Account', {
        name: NEW[i],
        accountNumber,
        rootType,
        parentAccount,
        accountType: 'Tax',
      })
      .sync();
  for (const [kind, account] of [
    ['sales', OUT],
    ['purchase', IN],
  ]) {
    const got = await read('get_vat_invoice_list', { kind, ...OCTOBER });
    t.deepEqual(
      [got.total.net, got.total.vat, got.rows[0].net, got.rows[0].vat],
      ['1000000', '0', '1000000', '0'],
      `${kind}: the amount before tax is without it`
    );
    t.deepEqual(
      [got.vatElsewhere.vat, got.vatElsewhere.invoices],
      ['100000.00', [{ invoice: got.rows[0].invoice, account, vat: '100000' }]],
      'and it is named'
    );
    t.ok(got.vatElsewhere.note.includes(account), 'in words too');
    t.notOk('unread' in got, 'once');
    const csv = await read('get_vat_invoice_list', {
      kind,
      ...OCTOBER,
      format: 'csv',
    });
    t.ok(
      /Chưa gồm thuế 100\.000 hạch toán ở tài khoản/.test(csv.csv) &&
        csv.csv.includes(account),
      'beside its row in the CSV'
    );
    t.equal(csv.vatElsewhere.vat, '100000.00');
  }
  const cal = await calendar();
  const issue = cal.issues.find((i: Any) => i.code === 'TAX_ON_OTHER_ACCOUNTS');
  t.deepEqual(issue?.accounts, [IN, OUT], 'the calendar names both');
  t.ok(issue?.message.includes(OUT));
  t.ok(
    cal.unknown.some((o: Any) => o.id === 'vn-vat-elsewhere'),
    'as a tax it can’t size'
  );
  t.notOk(
    (await calendar('2026-10-04')).issues.some(
      (i: Any) => i.code === 'TAX_ON_OTHER_ACCOUNTS'
    ),
    'not on a day before anything was on them'
  );
  t.end();
});

/** A sale of one line for each tax, and what is posted of it. */
const sale = async (
  taxes: (string | null)[],
  more: Record<string, unknown> = {}
) => {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Mẫu',
    account: 'Debtors',
    date: parseCalendarDate('2026-11-05'),
    items: taxes.map((tax) => ({
      item: 'Việc SalesInvoice',
      account: 'Sales',
      quantity: 1,
      rate: fyo.pesa(1_000_000),
      tax,
    })),
    ...more,
  });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
};
const NOVEMBER = { fromDate: '2026-11-01', toDate: '2026-11-30' };
const november = async () =>
  read('get_vat_invoice_list', { kind: 'sales', ...NOVEMBER });
const figures = (list: Any) =>
  list.rows.map((r: Any) => [r.invoice, r.rate, r.net, r.vat]);

test('beside VAT that the list reads, and on a credit note', async (t) => {
  for (const [name, account] of [
    ['VAT 10 mới', NEW[0]],
    ['Phụ thu 5', 'Phụ thu (mẫu)'],
  ]) {
    if (name === 'Phụ thu 5')
      await fyo.doc
        .getNewDoc('Account', {
          name: account,
          accountNumber: '7118',
          rootType: 'Income',
          parentAccount: 'Direct Income',
        })
        .sync();
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account, rate: name === 'Phụ thu 5' ? 5 : 10 }],
      })
      .sync();
  }
  const mixed: Any = await sale(['VAT 10 mới', 'VAT 10', null]);
  let list: Any = await november();
  t.deepEqual(
    figures(list),
    [
      [mixed.name, '10', '1000000', '100000'],
      [mixed.name, 'VAT 10', '1000000', '0'],
      [mixed.name, 'none', '1000000', '0'],
    ],
    'each line has its own amount before tax'
  );
  t.deepEqual(list.vatElsewhere.invoices, [
    { invoice: mixed.name, account: OUT, vat: '100000' },
  ]);

  const note = (await mixed.getReturnDoc()) as Any;
  await note.set('date', parseCalendarDate('2026-11-06'));
  await note.set('returnReason', 'Hàng trả lại (mẫu)');
  await note.sync();
  await note.submit();
  list = await november();
  t.deepEqual(
    [list.total.net, list.total.vat, list.vatElsewhere.vat],
    ['0', '0', '0.00'],
    'its credit note takes all of it back'
  );
  t.deepEqual(
    list.vatElsewhere.invoices.map((r: Any) => r.vat),
    ['100000', '-100000']
  );

  const charge = await sale(['Phụ thu 5']);
  list = await november();
  t.deepEqual(
    figures(list).filter((r: Any) => r[0] === charge.name),
    [[charge.name, 'Phụ thu 5', '1050000', '0']],
    'a charge on an account whose number isn’t VAT’s: as before'
  );
  t.notOk(
    list.vatElsewhere.invoices.some((r: Any) => r.invoice === charge.name)
  );
  t.end();
});

test('a bill whose tax the company owes itself: its net is what the supplier is paid', async (t) => {
  const IMPORT = 'Thuế GTGT hàng nhập khẩu (mẫu)';
  await fyo.doc
    .getNewDoc('Account', {
      name: IMPORT,
      accountNumber: '33312',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
    })
    .sync();
  for (const [name, rows] of [
    [
      'Tự nộp cũ',
      [
        [IN, 10],
        [OUT, -10],
      ],
    ],
    [
      'Tự nộp một nửa',
      [
        [IN, 10],
        [OUT, -5],
      ],
    ],
    [
      'Cũ vào, mới ra',
      [
        [IN, 10],
        [NEW[0], -10],
      ],
    ],
    [
      'Cũ vào, nhập khẩu',
      [
        [IN, 10],
        [IMPORT, -10],
      ],
    ],
    ['VAT 10 mua mới', [[NEW[1], 10]]],
  ] as [string, [string, number][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate]) => ({ account, rate })),
      })
      .sync();
  const bill = async (day: string, taxes: (string | null)[]) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Khách Mẫu',
      account: 'Creditors',
      date: parseCalendarDate(day),
      items: taxes.map((tax) => ({
        item: 'Việc PurchaseInvoice',
        account: 'Marketing Expenses',
        // Larger than the others, so that no rest hides on it.
        quantity: tax === 'VAT 10 mua mới' ? 3 : 1,
        rate: fyo.pesa(1_000_000),
        tax,
      })),
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc as Any;
  };
  const december = async () =>
    (await read('get_vat_invoice_list', {
      kind: 'purchase',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    })) as Any;
  const of = (l: Any, name: string) =>
    figures(l).filter((r: Any) => r[0] === name);
  const old = await bill('2026-12-02', ['Tự nộp cũ']);
  t.equal(old.grandTotal.float, 1_000_000, 'the supplier gets no tax');
  const half = await bill('2026-12-03', ['Tự nộp một nửa']);
  const newOut = await bill('2026-12-04', ['Cũ vào, mới ra']);
  const customs = await bill('2026-12-04', ['Cũ vào, nhập khẩu']);
  const mixed = await bill('2026-12-05', [
    'Tự nộp cũ',
    'VAT 10 mua mới',
    'VAT 10 mua',
  ]);
  let l = await december();
  t.deepEqual(
    [old, half, newOut, customs].map((d) =>
      of(l, d.name).map((r: Any) => r.slice(2))
    ),
    Array(4).fill([['1000000', '0']]),
    'none of its tax comes off the amount before tax'
  );
  t.deepEqual(
    of(l, mixed.name).map((r: Any) => r.slice(2)),
    [
      ['1000000', '0'],
      ['3000000', '300000'],
      ['1000000', '0'],
    ],
    'nor beside other lines'
  );
  t.deepEqual(
    l.vatElsewhere.invoices.map((r: Any) => [r.invoice, r.account, r.vat]),
    [
      [old.name, IN, '100000'],
      [half.name, IN, '100000'],
      [newOut.name, IN, '100000'],
      [customs.name, IN, '100000'],
      [mixed.name, IN, '200000'],
    ],
    'the tax is named as before'
  );
  const before = [l.total.net, l.total.vat];
  const extra = await bill('2026-12-06', ['Tự nộp cũ']);
  const note = (await extra.getReturnDoc()) as Any;
  await note.set('date', parseCalendarDate('2026-12-07'));
  await note.set('returnReason', 'Hàng trả lại (mẫu)');
  await note.sync();
  await note.submit();
  l = await december();
  t.deepEqual(
    [l.total.net, l.total.vat],
    before,
    'its debit note takes all of it back'
  );
  t.end();
});

test('no number and no tax on the invoices: the list answers', async (t) => {
  await number(NEW[0], null);
  await number(NEW[1], null);
  await fyo.doc
    .getNewDoc('Party', { name: 'Khách Hai', role: 'Customer' })
    .sync();
  const december = { fromDate: '2026-12-01', toDate: '2026-12-31' };
  await sale([null], { date: parseCalendarDate('2026-12-05') });
  const got = await read('get_vat_invoice_list', {
    kind: 'sales',
    ...december,
  });
  t.deepEqual(
    [got.vatAccounts, got.total.net, got.total.vat, got.vatElsewhere],
    [[], '1000000', '0', undefined],
    'its VAT is 0, and that is right'
  );
  t.equal(
    (await list('sales'))?.details?.reason,
    'VAT_LIST_NO_ACCOUNT',
    'October still refuses'
  );
  t.end();
});

test('another country: nothing changes', async (t) => {
  await country('Poland', 'pl');
  for (const kind of ['sales', 'purchase'])
    t.deepEqual(
      (await read('get_vat_invoice_list', { kind, ...OCTOBER })).vatAccounts,
      [],
      `${kind}: answers as before`
    );
  t.notOk(
    (await calendar()).issues.some(
      (i: Any) => i.code === 'TAX_ACCOUNTS_NOT_FOUND'
    ),
    'and its calendar says nothing of it'
  );
  await country('Vietnam', 'vn');
  t.end();
});

closeTestFyo(fyo, __filename);
