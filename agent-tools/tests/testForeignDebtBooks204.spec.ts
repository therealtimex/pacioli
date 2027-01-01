/**
 * Issue 204 (task vn10): the books of debts in a foreign currency, S13-DNN
 * and S14-DNN (Circular 133), S32-DN and S33-DN (Circular 99). Synthetic
 * companies and figures.
 *
 * One Circular 133 company through a year, every USD bank line in date
 * order (the core refuses one back-dated):
 * - Harbor (USD customer): an opening in đồng only; an invoice of 1,000 USD
 *   at 25,000; a credit note of 250; 400 paid into a đồng bank at 25,300,
 *   100 into the USD bank at 25,200; an advance of 300 USD into the USD bank
 *   at 25,400 (read from the bank line); the year-end revaluation at 25,600.
 * - Pacific (USD supplier): an invoice of 600 USD at 25,100; 200 paid from
 *   the USD bank; an advance paid out of it; a deposit on 3388 (S14-DNN).
 * - Delta (USD customer): the four refusals of the bank-line rule: a fee, two
 *   foreign lines, a second party (Echo), a đồng bank. No foreign amount on
 *   any row, so its USD balance is 0 with đồng left.
 * - Lotus (a đồng customer): an invoice in đồng, an advance in USD and one in
 *   EUR: two sections, and the đồng invoice only in the tie to S12-DNN.
 * - Rhein (EUR customer): an invoice of 500 EUR, paid in full: 0 and 0.
 * Then a Circular 99 company: S32-DN and S33-DN (344).
 */
import { Fyo } from 'fyo';
import { knexOf } from './dbFailures';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FOREIGN_MISSING_WORDS } from '../books/foreignDebts';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const TOKEN = 'test-approver-token-foreign-debts-204-0123456789';
const Y = { fromDate: '2026-01-01', toDate: '2026-12-31' };

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const code = new Map<string, string>();
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError)
        err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'books-204',
      reason: 'issue 204 test',
      ...input,
    });
  const post = async (schemaName: string, name: string) => {
    const req = await write('request_batch_approval', {
      documents: [{ schemaName, name }],
    });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== 1)
      throw new Error(`not posted: ${JSON.stringify(out).slice(0, 600)}`);
    return name;
  };
  const je = async (date: string, lines: Record<string, unknown>[]) =>
    post(
      'JournalEntry',
      (
        await write('create_draft_journal_entry', {
          date,
          entryType: 'Journal Entry',
          lines,
        })
      ).name
    );
  const acc = (c: string) => {
    const name = code.get(c);
    if (!name) throw new Error(`no account ${c}`);
    return name;
  };
  const setup = async (options: Record<string, unknown>) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        currency: 'VND',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
        ...options,
      } as Any),
      fyo
    );
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'isGroup'],
    })) as Any[])
      if (r.accountNumber && !r.isGroup) code.set(r.accountNumber, r.name);
  };
  const sub = async (
    c: string,
    parent: string,
    name: string,
    currency?: string
  ) => {
    const out = await createSubAccount(fyo, {
      parent,
      code: c,
      name,
      ...(currency ? { currency } : {}),
    });
    code.set(c, out.name);
  };
  const book = async (id: string, extra: Record<string, unknown> = {}) =>
    read('get_accounting_book', { book: id, ...Y, ...extra });
  return { read, write, post, je, acc, setup, sub, book, code };
}

/** A section's entry rows as [voucher, from, rate, fD, D, fC, C, fBD, BD, fBC, BC]. */
const entries = (s: Any) =>
  s.rows
    .filter((r: Any) => r.kind === 'entry')
    .map((r: Any) => [
      r.cells.voucherNo,
      r.foreignFrom,
      r.foreignMissing ?? '',
      r.cells.exchangeRate,
      r.cells.foreignDebit,
      r.cells.debit,
      r.cells.foreignCredit,
      r.cells.credit,
      r.cells.foreignBalanceDebit,
      r.cells.balanceDebit,
      r.cells.foreignBalanceCredit,
      r.cells.balanceCredit,
    ]);
const fixedRow = (s: Any, kind: string) =>
  s.rows.find((r: Any) => r.kind === kind)?.cells;
const sectionOf = (b: Any, account: string, party: string, currency: string) =>
  b.sections.find(
    (s: Any) =>
      s.account.code === account && s.party === party && s.currency === currency
  );
const checkOf = (b: Any, id: string) => b.checks.find((c: Any) => c.id === id);

/* ================================================================== */
/* A Circular 133 company                                              */
/* ================================================================== */

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const h = harness(fyo, 'fd204');
const { write, post, je, acc } = h;
const v: Record<string, string> = {};

test('setup: a Circular 133 company with USD and EUR banks and its parties', async (t) => {
  await h.setup({
    companyName: 'Công ty Thử Ngoại Tệ 204',
    chartOfAccounts: VN_CHART,
  });
  await h.sub('1121-02', '1121', 'Ngân hàng B (VND)');
  await h.sub('1122-03', '1122', 'Ngân hàng B (USD)', 'USD');
  await h.sub('1122-04', '1122', 'Ngân hàng B (EUR)', 'EUR');
  await h.sub('1112-02', '1112', 'Tiền mặt (USD)', 'USD');
  await h.sub('3411-02', '3411', 'Vay ngắn hạn (USD)', 'USD');
  await h.sub('515-05', '515', 'Lãi tỷ giá');
  await h.sub('635-05', '635', 'Lỗ tỷ giá');
  await write('update_accounting_settings', {
    exchangeGainAccount: acc('515-05'),
    exchangeLossAccount: acc('635-05'),
    enablePartialPayment: true,
  });
  for (const [name, role, currency] of [
    ['Harbor Imports LLC', 'Customer', 'USD'],
    ['Pacific Parts Inc', 'Supplier', 'USD'],
    ['Delta Trading LLC', 'Customer', 'USD'],
    ['Echo Supplies LLC', 'Customer', 'USD'],
    ['Lotus Local', 'Customer', null],
    ['Rhein GmbH', 'Customer', 'EUR'],
  ] as const)
    await write('create_party', {
      name,
      role,
      ...(currency ? { currency } : {}),
    });
  await write('create_item', {
    name: 'Export Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('632'),
    tax: null,
  });
  t.pass('set up');
});

test('the year: documents in date order', async (t) => {
  const si = async (
    party: string,
    date: string,
    rate: string | null,
    qty: number,
    price: string
  ) =>
    post(
      'SalesInvoice',
      (
        await write('create_draft_sales_invoice', {
          party,
          date,
          receivableAccount: acc('131'),
          ...(rate ? { exchangeRate: rate } : {}),
          items: [
            { item: 'Export Service', quantity: qty, rate: price, tax: null },
          ],
        })
      ).name
    );
  const pay = async (
    invoiceType: string,
    invoice: string,
    date: string,
    amount: string,
    rate: string,
    cash: string
  ) =>
    post(
      'JournalEntry',
      (
        await write('create_draft_payment', {
          invoiceType,
          invoice,
          amount,
          exchangeRate: rate,
          date,
          cashAccount: acc(cash),
          paymentMethod: 'Cash',
        })
      ).journalEntry.name
    );
  // The opening: Harbor owes 5,000,000 đồng, imported with no USD; the USD
  // bank holds 10,000 USD at 25,000.
  v.opening = await post(
    'JournalEntry',
    (
      await write('create_draft_journal_entry', {
        date: '2026-01-01',
        entryType: 'Opening Entry',
        lines: [
          {
            account: acc('131'),
            party: 'Harbor Imports LLC',
            debit: '5000000',
          },
          {
            account: acc('1122-03'),
            foreignDebit: '10000',
            exchangeRate: '25000',
            debit: '250000000',
          },
          { account: acc('4111'), credit: '255000000' },
        ],
      })
    ).name
  );
  v.si = await si('Harbor Imports LLC', '2026-02-01', '25000', 4, '250');
  v.cn = await post(
    'SalesInvoice',
    (
      await write('create_draft_credit_note', {
        returnReason: 'Returned (test)',
        invoiceType: 'SalesInvoice',
        invoice: v.si,
        date: '2026-02-10',
        lines: [{ item: 'Export Service', quantity: 1 }],
      })
    ).name
  );
  v.pi = await post(
    'PurchaseInvoice',
    (
      await write('create_draft_purchase_invoice', {
        party: 'Pacific Parts Inc',
        date: '2026-02-15',
        payableAccount: acc('331'),
        exchangeRate: '25100',
        items: [
          { item: 'Export Service', quantity: 2, rate: '300', tax: null },
        ],
      })
    ).name
  );
  v.pay1 = await pay(
    'SalesInvoice',
    v.si,
    '2026-03-01',
    '400.00',
    '25300',
    '1121-02'
  );
  v.pay2 = await pay(
    'SalesInvoice',
    v.si,
    '2026-03-05',
    '100.00',
    '25200',
    '1122-03'
  );
  // An advance before any invoice: on 131 in đồng, the USD on the bank line.
  v.advance = await je('2026-04-20', [
    {
      account: acc('1122-03'),
      foreignDebit: '300',
      exchangeRate: '25400',
      debit: '7620000',
    },
    { account: acc('131'), party: 'Harbor Imports LLC', credit: '7620000' },
  ]);
  v.ppay = await pay(
    'PurchaseInvoice',
    v.pi,
    '2026-04-25',
    '200.00',
    '25250',
    '1122-03'
  );
  // An advance paid to the supplier out of the USD bank.
  v.padvance = await je('2026-05-01', [
    { account: acc('331'), party: 'Pacific Parts Inc', debit: '2530000' },
    {
      account: acc('1122-03'),
      foreignCredit: '100',
      exchangeRate: '25300',
      credit: '2530000',
    },
  ]);
  // Out of the USD bank below its book rate: a 635 loss is generated.
  v.ploss = await je('2026-05-02', [
    { account: acc('331'), party: 'Pacific Parts Inc', debit: '1245000' },
    {
      account: acc('1122-03'),
      foreignCredit: '50',
      exchangeRate: '24900',
      credit: '1245000',
    },
  ]);
  // An exchange line made by hand: refused, whatever the đồng.
  v.phand = await je('2026-05-03', [
    { account: acc('331'), party: 'Pacific Parts Inc', debit: '2450000' },
    { account: acc('635-05'), debit: '50000' },
    {
      account: acc('1122-03'),
      foreignCredit: '100',
      exchangeRate: '25000',
      credit: '2500000',
    },
  ]);
  // Delta: each way the bank-line rule says no.
  v.fee = await je('2026-05-10', [
    {
      account: acc('1122-03'),
      foreignDebit: '100',
      exchangeRate: '25400',
      debit: '2540000',
    },
    { account: acc('6422'), debit: '20000' },
    { account: acc('131'), party: 'Delta Trading LLC', credit: '2560000' },
  ]);
  v.two = await je('2026-05-11', [
    {
      account: acc('1122-03'),
      foreignDebit: '50',
      exchangeRate: '25400',
      debit: '1270000',
    },
    {
      account: acc('1112-02'),
      foreignDebit: '50',
      exchangeRate: '25400',
      debit: '1270000',
    },
    { account: acc('131'), party: 'Delta Trading LLC', credit: '2540000' },
  ]);
  v.second = await je('2026-05-12', [
    {
      account: acc('1122-03'),
      foreignDebit: '100',
      exchangeRate: '25400',
      debit: '2540000',
    },
    { account: acc('131'), party: 'Delta Trading LLC', credit: '1270000' },
    { account: acc('131'), party: 'Echo Supplies LLC', credit: '1270000' },
  ]);
  v.dong = await je('2026-05-13', [
    { account: acc('1121-02'), debit: '3000000' },
    { account: acc('131'), party: 'Delta Trading LLC', credit: '3000000' },
  ]);
  // A USD line that is not cash or a bank (a loan): not read.
  v.loan = await je('2026-05-14', [
    {
      account: acc('3411-02'),
      foreignDebit: '100',
      exchangeRate: '25400',
      debit: '2540000',
    },
    { account: acc('131'), party: 'Delta Trading LLC', credit: '2540000' },
  ]);
  // Lotus: an invoice in đồng, advances in USD and in EUR.
  v.lotusSi = await si('Lotus Local', '2026-06-01', null, 1, '10000000');
  v.lotusUsd = await je('2026-06-02', [
    {
      account: acc('1122-03'),
      foreignDebit: '200',
      exchangeRate: '25500',
      debit: '5100000',
    },
    { account: acc('131'), party: 'Lotus Local', credit: '5100000' },
  ]);
  v.lotusEur = await je('2026-06-03', [
    {
      account: acc('1122-04'),
      foreignDebit: '100',
      exchangeRate: '27000',
      debit: '2700000',
    },
    { account: acc('131'), party: 'Lotus Local', credit: '2700000' },
  ]);
  // Rhein: 500 EUR, paid in full.
  v.rhein = await si('Rhein GmbH', '2026-06-05', '27100', 1, '500');
  v.rheinPay = await pay(
    'SalesInvoice',
    v.rhein,
    '2026-06-10',
    '500.00',
    '27300',
    '1122-04'
  );
  // The year-end revaluation, with the open invoices.
  const rev = await write('create_draft_revaluation', {
    date: '2026-06-30',
    rates: [
      { currency: 'USD', rate: '25600' },
      { currency: 'EUR', rate: '27500' },
    ],
    invoices: true,
  });
  v.reval = await post('JournalEntry', rev.journalEntry.name);
  // S14-DNN: a deposit received from Pacific on 3388, in USD.
  v.deposit = await je('2026-07-01', [
    {
      account: acc('1122-03'),
      foreignDebit: '100',
      exchangeRate: '25600',
      debit: '2560000',
    },
    { account: acc('3388'), party: 'Pacific Parts Inc', credit: '2560000' },
  ]);
  t.pass(`posted: ${Object.values(v).join(', ')}`);
});

test('the list: the two books apply to a Circular 133 company, Circular 99’s two do not', async (t) => {
  const books = (await h.read('list_accounting_books', {})).books as Any[];
  t.deepEqual(
    books
      .filter((b) => /^VN-S(13|14)-DNN$|^VN-S(32|33)-DN$/.test(b.id))
      .map((b) => [b.id, b.applies, b.status]),
    [
      ['VN-S13-DNN', true, 'preview'],
      ['VN-S14-DNN', true, 'preview'],
      ['VN-S32-DN', false, 'preview'],
      ['VN-S33-DN', false, 'preview'],
    ],
    'listed, previews'
  );
  const s13 = books.find((b) => b.id === 'VN-S13-DNN');
  t.deepEqual(
    s13.columns.map((c: Any) => [c.key, c.code]),
    [
      ['postingDate', 'A'],
      ['voucherNo', 'B'],
      ['voucherDate', 'C'],
      ['description', 'D'],
      ['contraAccount', 'E'],
      ['exchangeRate', '1'],
      ['discountTerm', '2'],
      ['foreignDebit', '3'],
      ['debit', '4'],
      ['foreignCredit', '5'],
      ['credit', '6'],
      ['foreignBalanceDebit', '7'],
      ['balanceDebit', '8'],
      ['foreignBalanceCredit', '9'],
      ['balanceCredit', '10'],
    ],
    "S13-DNN's columns, numbered as the form"
  );
  t.deepEqual(
    books.find((b) => b.id === 'VN-S14-DNN').columns.map((c: Any) => c.code),
    ['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    "S14-DNN's: no discount term"
  );
  t.ok(
    /posted at/.test(s13.statusNote) &&
      /Q-204-1/.test(s13.statusNote) &&
      /sub-account set up before its first entry/.test(s13.statusNote),
    'the note: the posted rate, the question for the accountant, a USD sub-account'
  );
});

test('S13-DNN, Harbor: invoice, credit note, payments, the advance from the bank line, the revaluation', async (t) => {
  const b = await h.book('VN-S13-DNN');
  const s = sectionOf(b, '131', 'Harbor Imports LLC', 'USD');
  t.ok(/Loại ngoại tệ: USD$/.test(s.heading), `heading: ${s.heading}`);
  t.deepEqual(
    fixedRow(s, 'opening'),
    {
      ...fixedRow(s, 'opening'),
      description: '- Số dư đầu kỳ (gồm JV-1001: không ghi nhận nguyên tệ)',
      foreignBalanceDebit: '',
      balanceDebit: '5000000.00',
      foreignBalanceCredit: '',
      balanceCredit: '',
    },
    'the opening: 5,000,000 đồng, no USD recorded, marked with the row it folds in that has none (follow-up S3-1 b)'
  );
  t.deepEqual(
    entries(s),
    [
      [
        v.si,
        'invoice',
        '',
        '25000',
        '1000.00',
        '25000000.00',
        '',
        '',
        '1000.00',
        '30000000.00',
        '',
        '',
      ],
      [
        v.cn,
        'invoice',
        '',
        '25000',
        '',
        '',
        '250.00',
        '6250000.00',
        '750.00',
        '23750000.00',
        '',
        '',
      ],
      [
        v.pay1,
        'row',
        '',
        '25000',
        '',
        '',
        '400.00',
        '10000000.00',
        '350.00',
        '13750000.00',
        '',
        '',
      ],
      [
        v.pay2,
        'row',
        '',
        '25000',
        '',
        '',
        '100.00',
        '2500000.00',
        '250.00',
        '11250000.00',
        '',
        '',
      ],
      [
        v.advance,
        'moneyLine',
        '',
        '25400',
        '',
        '',
        '300.00',
        '7620000.00',
        '',
        '3630000.00',
        '50.00',
        '',
      ],
      [
        v.reval,
        'revaluation',
        '',
        '',
        '',
        '150000.00',
        '',
        '',
        '',
        '3780000.00',
        '50.00',
        '',
      ],
    ],
    'each row in USD and đồng at the rate it was posted at; payments at the invoice’s book rate, not the bank’s'
  );
  t.ok(
    /nguyên tệ theo dòng tiền cùng chứng từ/.test(
      s.rows.find((r: Any) => r.cells.voucherNo === v.advance).cells.description
    ),
    'the advance says where its USD comes from'
  );
  t.ok(
    /đánh giá lại/.test(
      s.rows.find((r: Any) => r.cells.voucherNo === v.reval).cells.description
    ),
    'the revaluation says what it is'
  );
  t.deepEqual(
    [
      fixedRow(s, 'total').foreignDebit,
      fixedRow(s, 'total').debit,
      fixedRow(s, 'total').foreignCredit,
      fixedRow(s, 'total').credit,
    ],
    ['1000.00', '25150000.00', '1050.00', '26370000.00'],
    'the total'
  );
  t.deepEqual(
    [s.opening, s.debit, s.credit, s.closing],
    ['5000000.00', '25150000.00', '26370000.00', '3780000.00'],
    'the section in đồng'
  );
  t.equal(
    checkOf(b, 'foreign-sections-equal-party-book').ties,
    true,
    'each party’s đồng = its S12-DNN section (Lotus’s đồng invoice counted there)'
  );
  t.equal(
    checkOf(b, 'foreign-balance-equals-open-invoices').ties,
    true,
    'USD balance −50 = the invoice’s 250 still owed − the 300 advance'
  );
  const s12 = await h.book('VN-S12-DNN', { party: 'Harbor Imports LLC' });
  t.equal(s12.sections[0].closing, s.closing, 'S12-DNN: the same closing');
});

test('S13-DNN, the bank-line rule: each refusal, named', async (t) => {
  const b = await h.book('VN-S13-DNN');
  const d = sectionOf(b, '131', 'Delta Trading LLC', 'USD');
  t.deepEqual(
    entries(d).map((r: Any) => [r[0], r[1], r[2], r[4], r[6], r[7]]),
    [
      [v.fee, 'none', 'extraLines', '', '', '2560000.00'],
      [v.two, 'none', 'twoForeignLines', '', '', '2540000.00'],
      [v.second, 'none', 'otherLines', '', '', '1270000.00'],
      [v.dong, 'none', 'noForeignLine', '', '', '3000000.00'],
      [v.loan, 'none', 'noForeignLine', '', '', '2540000.00'],
    ],
    'a fee, two foreign lines, a second party, a đồng bank, a USD loan line: đồng only'
  );
  t.ok(
    d.rows
      .filter((r: Any) => r.kind === 'entry')
      .every((r: Any) => /không ghi nhận nguyên tệ/.test(r.cells.description)),
    'each says no foreign amount is recorded'
  );
  t.deepEqual(
    entries(sectionOf(b, '131', 'Echo Supplies LLC', 'USD')).map((r: Any) => [
      r[0],
      r[2],
    ]),
    [[v.second, 'otherLines']],
    'the second party’s row too'
  );
  const named = checkOf(b, 'foreign-amounts-recorded');
  t.deepEqual(
    [named.ties, named.notice],
    [false, true],
    'the check names them, as a notice: the book still ties to the ledger'
  );
  t.deepEqual(
    b.checks.filter((c: Any) => c.notice).map((c: Any) => c.id),
    ['foreign-amounts-recorded', 'foreign-zero-dong-left'],
    'only these two are notices'
  );
  for (const x of [v.opening, v.fee, v.two, v.second, v.dong, v.loan, v.phand])
    t.ok(
      named.differences.some((l: string) => l.startsWith(`${x} `)),
      `${x} is named`
    );
  t.equal(
    named.differences.length,
    8,
    'eight rows (the second party’s twice), no more'
  );
  const left = checkOf(b, 'foreign-zero-dong-left');
  t.ok(
    left.differences[0].endsWith(
      ': 0 USD, 11910000.00 VND left on the credit side'
    ),
    `said plainly: ${left.differences[0]}`
  );
  t.deepEqual(
    left.differences.map((l: string) => /Đối tượng: ([^;]+);/.exec(l)![1]),
    ['Delta Trading LLC', 'Echo Supplies LLC'],
    '0 USD with đồng left: named'
  );
  // Follow-up (Product/UX S3-1, S3-2): the same, as data for the page.
  t.deepEqual(
    named.items.map((i: Any) => [
      i.reference.referenceName,
      i.reason,
      !!i.inOpening,
      i.date,
      typeof i.section === 'string' && typeof i.heading === 'string',
    ]),
    named.differences.map((l: string) => {
      const [, name, date] = /^(\S+) (\d{4}-\d{2}-\d{2})/.exec(l)!;
      const reason = Object.entries(FOREIGN_MISSING_WORDS).find(([, w]) =>
        l.includes(w.en)
      )![0];
      return [name, reason, l.endsWith('; in the opening balance'), date, true];
    }),
    'each named row as data: its voucher, why, its day, and whether the opening balance holds it'
  );
  t.deepEqual(
    named.items
      .filter((i: Any) => i.inOpening)
      .map((i: Any) => i.reference.referenceName),
    [v.opening],
    'only the opening entry is in an opening balance'
  );
  t.deepEqual(
    left.items.map((i: Any) => [i.reason, i.amount, i.currency, i.side]),
    [
      ['zeroForeign', '11910000.00', 'VND', 'credit'],
      ['zeroForeign', left.items[1].amount, 'VND', left.items[1].side],
    ],
    'what is left, as data: the đồng, its side'
  );
  const delta = sectionOf(b, '131', 'Delta Trading LLC', 'USD');
  t.deepEqual(
    [
      fixedRow(delta, 'closing').foreignBalanceCredit,
      fixedRow(delta, 'closing').balanceCredit,
    ],
    ['0.00', '11910000.00'],
    'the closing row: 0.00 USD beside the đồng left, on its side (S3-1 c)'
  );
});

test('S13-DNN, Pacific (331): advances paid out, a 515 gain and a 635 loss read; a hand-made exchange line refused', async (t) => {
  const b = await h.book('VN-S13-DNN');
  const s = sectionOf(b, '331', 'Pacific Parts Inc', 'USD');
  t.deepEqual(
    entries(s).map((r: Any) => r.slice(0, 8)),
    [
      [v.pi, 'invoice', '', '25100', '', '', '600.00', '15060000.00'],
      [v.ppay, 'row', '', '25100', '200.00', '5020000.00', '', ''],
      [v.padvance, 'moneyLine', '', '25300', '100.00', '2530000.00', '', ''],
      [v.ploss, 'moneyLine', '', '24900', '50.00', '1245000.00', '', ''],
      [v.phand, 'none', 'extraLines', '', '', '2450000.00', '', ''],
      [v.reval, 'revaluation', '', '', '', '', '', '200000.00'],
    ],
    'at the voucher’s own rate, beside the generated 515 / 635 line'
  );
  const generated = async (je: string) =>
    (
      (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['account', 'isExchangeDifference'],
        filters: { parent: je, isExchangeDifference: true },
      })) as Any[]
    ).map((l) => l.account.slice(0, 3));
  t.deepEqual(
    [await generated(v.padvance), await generated(v.ploss)],
    [['515'], ['635']],
    'the posting generated a gain, then a loss'
  );
  t.equal(
    checkOf(b, 'foreign-balance-equals-open-invoices').ties,
    true,
    'USD balance −250 = the 400 still owed less the two advances'
  );
});

test('S13-DNN, Lotus (a đồng customer): a USD and a EUR advance, two sections; Rhein (EUR) paid in full', async (t) => {
  const b = await h.book('VN-S13-DNN');
  t.deepEqual(
    b.sections
      .filter((s: Any) => s.party === 'Lotus Local')
      .map((s: Any) => [
        s.currency,
        entries(s).map((r: Any) => [r[0], r[3], r[6], r[7]]),
      ]),
    [
      ['EUR', [[v.lotusEur, '27000', '100.00', '2700000.00']]],
      ['USD', [[v.lotusUsd, '25500', '200.00', '5100000.00']]],
    ],
    'one section per currency; the đồng invoice is not in this book'
  );
  const r = sectionOf(b, '131', 'Rhein GmbH', 'EUR');
  t.deepEqual(
    [
      fixedRow(r, 'closing').foreignBalanceDebit,
      fixedRow(r, 'closing').balanceDebit,
    ],
    ['0.00', '0.00'],
    'Rhein: 0 EUR and 0 đồng'
  );
});

test('S14-DNN: a USD deposit on 3388', async (t) => {
  const b = await h.book('VN-S14-DNN');
  t.deepEqual(
    b.sections.map((s: Any) => [
      s.account.code,
      s.party,
      s.currency,
      entries(s).map((r: Any) => [r[0], r[1], r[3], r[6], r[7]]),
    ]),
    [
      [
        '338',
        'Pacific Parts Inc',
        'USD',
        [[v.deposit, 'moneyLine', '25600', '100.00', '2560000.00']],
      ],
    ],
    'one section, read from the bank line'
  );
  t.ok(
    b.checks.every((c: Any) => c.ties),
    'its checks tie'
  );
  t.deepEqual(
    b.columns.filter((c: Any) => c.foreign).map((c: Any) => c.key),
    [
      'foreignDebit',
      'foreignCredit',
      'foreignBalanceDebit',
      'foreignBalanceCredit',
    ],
    'the foreign columns are marked'
  );
});

test('CSV and PDF', async (t) => {
  const csv = (
    await h.book('VN-S13-DNN', { format: 'csv', party: 'Harbor Imports LLC' })
  ).csv as string;
  t.ok(/Loại ngoại tệ: USD/.test(csv), 'the CSV has the section’s currency');
  t.ok(
    csv.includes('1000.00') && csv.includes('25000000.00'),
    'and both amounts, exact'
  );
  const pdf = await h.read('print_accounting_book', {
    book: 'VN-S13-DNN',
    ...Y,
    party: 'Harbor Imports LLC',
  });
  t.ok(
    pdf.pages >= 1 && pdf.pdfBase64.length > 1000,
    `a PDF (${pdf.pages} pages)`
  );
  const cells = pdf.model.rows.flatMap((r: Any) => r.cells);
  t.ok(cells.includes('1.000,00'), 'USD in the USD’s decimals: 1.000,00');
  t.ok(cells.includes('25.000.000'), 'đồng in whole đồng: 25.000.000');
  t.ok(cells.includes('25.000'), 'the rate: 25.000');
});

/* ================================================================== */
/* A Circular 99 company: S32-DN and S33-DN                            */
/* ================================================================== */

const fyo99 = getTestFyo({ postingGate: approvalsPostingGate });
const k = harness(fyo99, 'fd204-99');

test('Circular 99: S32-DN for a USD invoice and payment, S33-DN for a deposit on 344; Circular 133’s two do not apply', async (t) => {
  await k.setup({
    companyName: 'Công ty TT99 Ngoại Tệ 204',
    organizationType: 'tt99',
  });
  await k.sub('1121-02', '1121', 'Ngân hàng B (VND)');
  await k.sub('1122-03', '1122', 'Ngân hàng B (USD)', 'USD');
  // Addendum 2: a deposit kept in đồng and one kept in USD, both 244.
  await k.sub('2441', '244', 'Ký quỹ (VND)');
  await k.sub('2442', '244', 'Ký quỹ (USD)', 'USD');
  await k.sub('515-05', '515', 'Lãi tỷ giá');
  await k.sub('635-05', '635', 'Lỗ tỷ giá');
  await k.write('update_accounting_settings', {
    exchangeGainAccount: k.acc('515-05'),
    exchangeLossAccount: k.acc('635-05'),
    enablePartialPayment: true,
  });
  await k.write('create_party', {
    name: 'Harbor Imports LLC',
    role: 'Customer',
    currency: 'USD',
  });
  await k.write('create_item', {
    name: 'Export Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: k.acc('5113'),
    expenseAccount: k.acc('632'),
    tax: null,
  });
  const si = await k.post(
    'SalesInvoice',
    (
      await k.write('create_draft_sales_invoice', {
        party: 'Harbor Imports LLC',
        date: '2026-02-01',
        receivableAccount: k.acc('131'),
        exchangeRate: '25000',
        items: [
          { item: 'Export Service', quantity: 1, rate: '100', tax: null },
        ],
      })
    ).name
  );
  const pay = await k.post(
    'JournalEntry',
    (
      await k.write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: si,
        amount: '40.00',
        exchangeRate: '25100',
        date: '2026-03-01',
        cashAccount: k.acc('1121-02'),
        paymentMethod: 'Cash',
      })
    ).journalEntry.name
  );
  const deposit = await k.je('2026-04-01', [
    {
      account: k.acc('1122-03'),
      foreignDebit: '20',
      exchangeRate: '25200',
      debit: '504000',
    },
    { account: k.acc('344'), party: 'Harbor Imports LLC', credit: '504000' },
  ]);
  const books = (await k.read('list_accounting_books', {})).books as Any[];
  t.deepEqual(
    books
      .filter((b) => /^VN-S(13|14)-DNN$|^VN-S(32|33)-DN$/.test(b.id))
      .map((b) => [b.id, b.applies]),
    [
      ['VN-S13-DNN', false],
      ['VN-S14-DNN', false],
      ['VN-S32-DN', true],
      ['VN-S33-DN', true],
    ],
    'Circular 99’s apply'
  );
  t.ok(
    /244, 334, 336, 338 and 344/.test(
      books.find((b) => b.id === 'VN-S33-DN').statusNote
    ) && /S32-DN/.test(books.find((b) => b.id === 'VN-S33-DN').statusNote),
    'S33-DN’s note: 244 and 344, and S32-DN for 131 and 331'
  );
  const s32 = await k.book('VN-S32-DN');
  t.deepEqual(
    s32.sections.map((s: Any) => [
      s.account.code,
      s.party,
      s.currency,
      entries(s).map((r: Any) => [r[0], r[1], r[3], r[4], r[5], r[6], r[7]]),
    ]),
    [
      [
        '131',
        'Harbor Imports LLC',
        'USD',
        [
          [si, 'invoice', '25000', '100.00', '2500000.00', '', ''],
          [pay, 'row', '25000', '', '', '40.00', '1000000.00'],
        ],
      ],
    ],
    'S32-DN: as S13-DNN'
  );
  const s33 = await k.book('VN-S33-DN');
  t.deepEqual(
    s33.sections.map((s: Any) => [
      s.account.code,
      s.currency,
      entries(s).map((r: Any) => [r[0], r[1], r[3], r[6], r[7]]),
    ]),
    [['344', 'USD', [[deposit, 'moneyLine', '25200', '20.00', '504000.00']]]],
    'S33-DN: the deposit on 344'
  );
  t.ok(
    [...s32.checks, ...s33.checks].every((c: Any) => c.ties),
    'all their checks tie'
  );
  const refused = await k
    .read('get_accounting_book', { book: 'VN-S13-DNN', ...Y })
    .then(
      () => '',
      (e: Any) => String(e.message)
    );
  t.ok(
    /not for organization type tt99/.test(refused),
    'S13-DNN refused to a tt99 company'
  );

  // A book from before WP1.1 (or Frappe Books): the invoice's stored total
  // is not what its row posted. Its USD is not read from the invoice.
  const knex = await knexOf(fyo99);
  await knex('SalesInvoice')
    .where({ name: si })
    .update({ baseGrandTotal: '2500001' });
  const old = await k.book('VN-S32-DN');
  t.deepEqual(
    entries(old.sections[0])
      .filter((r: Any) => r[0] === si)
      .map((r: Any) => [r[1], r[2], r[4], r[5]]),
    [['none', 'invoiceRows', '', '2500000.00']],
    'a stored total that differs from the posted row: đồng only'
  );
  t.ok(
    old.checks
      .find((c: Any) => c.id === 'foreign-amounts-recorded')
      .differences.some((l: string) => l.startsWith(`${si} `)),
    'and named'
  );
});

test('addendum 2: an advance set against a USD invoice by a journal entry, read exactly; a fee or a split stays đồng only, named', async (t) => {
  for (const name of ['Kilo Test Co', 'Lima Test Co', 'Mike Test Co'])
    await k.write('create_party', { name, role: 'Customer', currency: 'USD' });
  const usd = (date: string, party: string) =>
    k.je(date, [
      {
        account: k.acc('1122-03'),
        foreignDebit: '100',
        exchangeRate: '25400',
        debit: '2540000',
      },
      { account: k.acc('131'), party, credit: '2540000' },
    ]);
  const sale = async (party: string) =>
    k.post(
      'SalesInvoice',
      (
        await k.write('create_draft_sales_invoice', {
          party,
          date: '2026-05-05',
          receivableAccount: k.acc('131'),
          exchangeRate: '25000',
          items: [
            { item: 'Export Service', quantity: 1, rate: '100', tax: null },
          ],
        })
      ).name
    );
  const against = (invoice: string, party: string) => ({
    account: k.acc('131'),
    party,
    foreignCredit: '100',
    exchangeRate: '25400',
    credit: '2540000',
    against: { schemaName: 'SalesInvoice', name: invoice },
  });
  const v: Record<string, string> = {};
  v.kAdv = await usd('2026-05-01', 'Kilo Test Co');
  v.lAdv = await usd('2026-05-02', 'Lima Test Co');
  v.mAdv = await usd('2026-05-03', 'Mike Test Co');
  v.kSi = await sale('Kilo Test Co');
  v.lSi = await sale('Lima Test Co');
  v.mSi = await sale('Mike Test Co');
  // The verifier's K1: Dr 131 (the advance), Cr 131 against the invoice.
  v.kSet = await k.je('2026-05-10', [
    { account: k.acc('131'), party: 'Kilo Test Co', debit: '2540000' },
    against(v.kSi, 'Kilo Test Co'),
  ]);
  // The same with a bank fee: not read.
  v.lSet = await k.je('2026-05-10', [
    { account: k.acc('131'), party: 'Lima Test Co', debit: '2530000' },
    { account: k.acc('6422'), debit: '10000' },
    against(v.lSi, 'Lima Test Co'),
  ]);
  // The advance taken in two lines: not read (never a share).
  v.mSet = await k.je('2026-05-10', [
    { account: k.acc('131'), party: 'Mike Test Co', debit: '1270000' },
    { account: k.acc('131'), party: 'Mike Test Co', debit: '1270000' },
    against(v.mSi, 'Mike Test Co'),
  ]);
  // A balance moved from the đồng deposit to the USD one: the USD line
  // names no invoice, so it is no set-off; the đồng side stays đồng only.
  v.dep = await k.je('2026-05-11', [
    { account: k.acc('2441'), party: 'Kilo Test Co', debit: '2540000' },
    { account: k.acc('1121-02'), credit: '2540000' },
  ]);
  v.move = await k.je('2026-05-12', [
    {
      account: k.acc('2442'),
      party: 'Kilo Test Co',
      foreignDebit: '100',
      exchangeRate: '25400',
      debit: '2540000',
    },
    { account: k.acc('2441'), party: 'Kilo Test Co', credit: '2540000' },
  ]);
  const s33 = await k.book('VN-S33-DN');
  t.deepEqual(
    s33.sections
      .flatMap((s: Any) => entries(s))
      .filter((r: Any) => r[0] === v.move)
      .map((r: Any) => `${r[1]} ${r[2]}`)
      .sort(),
    ['none otherLines', 'row '],
    'a move to a USD sub-account: not read as a set-off'
  );
  const b = await k.book('VN-S32-DN');
  const sec = (party: string) =>
    b.sections.find((s: Any) => s.party === party && s.currency === 'USD');
  const closing = (party: string) => {
    const c = sec(party).rows.find((r: Any) => r.kind === 'closing').cells;
    return [
      c.foreignBalanceDebit || c.foreignBalanceCredit || '',
      c.balanceDebit || c.balanceCredit || '',
    ];
  };
  t.deepEqual(
    entries(sec('Kilo Test Co'))
      .filter((r: Any) => r[0] === v.kSet)
      .map((r: Any) => [r[1], r[3], r[4], r[5], r[6], r[7]]),
    [
      ['setOff', '25400', '100.00', '2540000.00', '', ''],
      ['row', '25000', '', '', '100.00', '2500000.00'],
    ],
    'K1: the on-account line takes the invoice line’s 100 USD, at its own 25,400'
  );
  t.ok(
    /nguyên tệ theo các dòng cấn trừ hóa đơn cùng chứng từ/.test(
      sec('Kilo Test Co').rows.find(
        (r: Any) => r.cells.voucherNo === v.kSet && r.foreignFrom === 'setOff'
      ).cells.description
    ),
    'and says so'
  );
  t.deepEqual(
    closing('Kilo Test Co'),
    ['0.00', '0.00'],
    'K1 closes at 0 USD and 0 đồng'
  );
  const named = (id: string) =>
    b.checks.find((c: Any) => c.id === id).differences as string[];
  t.notOk(
    [
      ...named('foreign-amounts-recorded'),
      ...named('foreign-zero-dong-left'),
    ].some((l) => l.includes('Kilo Test Co') || l.startsWith(`${v.kSet} `)),
    'K1: nothing named'
  );
  for (const [x, who] of [
    [v.lSet, 'a fee'],
    [v.mSet, 'a split'],
  ])
    t.ok(
      entries(
        b.sections
          .flatMap((s: Any) => [s])
          .find((s: Any) => entries(s).some((r: Any) => r[0] === x))
      )
        .filter((r: Any) => r[0] === x && r[1] === 'none')
        .every((r: Any) => r[2] === 'otherLines') &&
        named('foreign-amounts-recorded').some((l) => l.startsWith(`${x} `)),
      `${who}: đồng only, named`
    );
  t.ok(
    named('foreign-zero-dong-left').some(
      (l) =>
        l.includes('Mike Test Co') &&
        l.endsWith(': 100.00 USD left on the credit side, 0 VND')
    ),
    `the split leaves 100 USD with 0 đồng: named (${named(
      'foreign-zero-dong-left'
    ).join(' | ')})`
  );
  t.end();
});

test('verifier v2 S2: one entry for two invoices (the ledger merges its lines): every check ties', async (t) => {
  for (const name of ['Oscar Test Co', 'Papa Test Co'])
    await k.write('create_party', { name, role: 'Customer', currency: 'USD' });
  const sale = async (party: string, price: string) =>
    k.post(
      'SalesInvoice',
      (
        await k.write('create_draft_sales_invoice', {
          party,
          date: '2026-06-01',
          receivableAccount: k.acc('131'),
          exchangeRate: '25000',
          items: [
            { item: 'Export Service', quantity: 1, rate: price, tax: null },
          ],
        })
      ).name
    );
  const line = (party: string, invoice: string, usd: string, rate: string) => ({
    account: k.acc('131'),
    party,
    foreignCredit: usd,
    exchangeRate: rate,
    credit: String(Number(usd) * Number(rate)),
    against: { schemaName: 'SalesInvoice', name: invoice },
  });
  // The verifier's K9: one receipt into the USD bank for two invoices.
  const o1 = await sale('Oscar Test Co', '100');
  const o2 = await sale('Oscar Test Co', '200');
  const oPay = await k.je('2026-06-05', [
    {
      account: k.acc('1122-03'),
      foreignDebit: '300',
      exchangeRate: '25000',
      debit: '7500000',
    },
    line('Oscar Test Co', o1, '100', '25000'),
    line('Oscar Test Co', o2, '200', '25000'),
  ]);
  // The verifier's K7: an advance set against two invoices.
  await k.je('2026-06-06', [
    {
      account: k.acc('1122-03'),
      foreignDebit: '300',
      exchangeRate: '25400',
      debit: '7620000',
    },
    { account: k.acc('131'), party: 'Papa Test Co', credit: '7620000' },
  ]);
  const p1 = await sale('Papa Test Co', '100');
  const p2 = await sale('Papa Test Co', '200');
  const pSet = await k.je('2026-06-10', [
    { account: k.acc('131'), party: 'Papa Test Co', debit: '7620000' },
    line('Papa Test Co', p1, '100', '25400'),
    line('Papa Test Co', p2, '200', '25400'),
  ]);
  for (const [party, voucher, from] of [
    ['Oscar Test Co', oPay, 'row'],
    ['Papa Test Co', pSet, 'setOff'],
  ]) {
    const b = await k.book('VN-S32-DN', { party });
    const s = b.sections.find((x: Any) => x.party === party);
    t.deepEqual(
      entries(s)
        .filter((r: Any) => r[0] === voucher)
        .map((r: Any) => r[1])
        .sort(),
      from === 'row' ? ['row', 'row'] : ['row', 'row', 'setOff'],
      `${party}: one book row per journal line (each invoice line its own)`
    );
    const c = s.rows.find((r: Any) => r.kind === 'closing').cells;
    t.deepEqual(
      [
        c.foreignBalanceDebit || c.foreignBalanceCredit,
        c.balanceDebit || c.balanceCredit,
      ],
      ['0.00', '0.00'],
      `${party}: closes at 0 / 0`
    );
    t.deepEqual(
      b.checks
        .filter((x: Any) => !x.ties)
        .map((x: Any) => [x.id, x.differences]),
      [],
      `${party}: every check ties (no red alert on right books)`
    );
  }
  t.end();
});

test('verifier v3 S2 (K10): one receipt pays an invoice and leaves 50 USD on account: the invoice line at its own rate, the rest đồng only, named', async (t) => {
  await k.write('create_party', {
    name: 'Romeo Test Co',
    role: 'Customer',
    currency: 'USD',
  });
  const si = await k.post(
    'SalesInvoice',
    (
      await k.write('create_draft_sales_invoice', {
        party: 'Romeo Test Co',
        date: '2026-06-12',
        receivableAccount: k.acc('131'),
        exchangeRate: '25000',
        items: [
          { item: 'Export Service', quantity: 1, rate: '100', tax: null },
        ],
      })
    ).name
  );
  const pay = await k.je('2026-06-15', [
    {
      account: k.acc('1122-03'),
      foreignDebit: '150',
      exchangeRate: '25000',
      debit: '3750000',
    },
    {
      account: k.acc('131'),
      party: 'Romeo Test Co',
      foreignCredit: '100',
      exchangeRate: '25000',
      credit: '2500000',
      against: { schemaName: 'SalesInvoice', name: si },
    },
    { account: k.acc('131'), party: 'Romeo Test Co', credit: '1250000' },
  ]);
  const b = await k.book('VN-S32-DN', { party: 'Romeo Test Co' });
  const s = b.sections.find((x: Any) => x.party === 'Romeo Test Co');
  t.deepEqual(
    entries(s)
      .filter((r: Any) => r[0] === pay)
      .map((r: Any) => [r[1], r[2], r[3], r[6], r[7]])
      .sort(),
    [
      ['none', 'otherLines', '', '', '1250000.00'],
      ['row', '', '25000', '100.00', '2500000.00'],
    ],
    'the invoice line: 100 USD at 25,000; the 50 on account: đồng only'
  );
  const tie = (id: string) => b.checks.find((c: Any) => c.id === id).ties;
  t.ok(
    tie('foreign-sections-equal-party-book') &&
      tie('foreign-balance-equals-open-invoices'),
    'no red check'
  );
  t.ok(
    b.checks
      .find((c: Any) => c.id === 'foreign-amounts-recorded')
      .differences.some((l: string) => l.startsWith(`${pay} `)),
    'the on-account line named'
  );
  t.end();
});

test('one receipt pays the same part of two invoices (equal đồng lines): each row keeps its own invoice', async (t) => {
  await k.write('create_party', {
    name: 'Whiskey Test Co',
    role: 'Customer',
    currency: 'USD',
  });
  const sale = async () =>
    k.post(
      'SalesInvoice',
      (
        await k.write('create_draft_sales_invoice', {
          party: 'Whiskey Test Co',
          date: '2026-06-20',
          receivableAccount: k.acc('131'),
          exchangeRate: '25000',
          items: [
            { item: 'Export Service', quantity: 1, rate: '100', tax: null },
          ],
        })
      ).name
    );
  const w1 = await sale();
  const w2 = await sale();
  const half = (invoice: string) => ({
    account: k.acc('131'),
    party: 'Whiskey Test Co',
    foreignCredit: '50',
    exchangeRate: '25000',
    credit: '1250000',
    against: { schemaName: 'SalesInvoice', name: invoice },
  });
  await k.je('2026-06-25', [
    {
      account: k.acc('1122-03'),
      foreignDebit: '100',
      exchangeRate: '25000',
      debit: '2500000',
    },
    half(w1),
    half(w2),
  ]);
  const b = await k.book('VN-S32-DN', { party: 'Whiskey Test Co' });
  const c = b.checks.find(
    (x: Any) => x.id === 'foreign-balance-equals-open-invoices'
  );
  t.deepEqual(
    [c.ties, c.differences],
    [true, []],
    'both invoices counted: 50 + 50 USD still owed'
  );
  t.end();
});

test('the lead: random vouchers mixing invoices, on account, a fee and exchange lines, sales and purchases: the ledger checks tie, each invoice line its own', async (t) => {
  // A seeded generator: the same vouchers every run.
  let seed = 204;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 2147483648) * n);
  };
  const customers = ['Sierra Test Co', 'Tango Test Co'];
  const supplier = 'Uniform Test Co';
  for (const name of customers)
    await k.write('create_party', { name, role: 'Customer', currency: 'USD' });
  await k.write('create_party', {
    name: supplier,
    role: 'Supplier',
    currency: 'USD',
  });
  // Open USD left on each invoice, as the vouchers take from it.
  const open = new Map<string, { party: string; type: string; usd: number }>();
  const invoice = async (party: string, type: string, day: number) => {
    const sales = type === 'SalesInvoice';
    const usd = 100 * (1 + rnd(3));
    const name = await k.post(
      type,
      (
        await k.write(
          sales
            ? 'create_draft_sales_invoice'
            : 'create_draft_purchase_invoice',
          {
            party,
            date: `2026-07-${String(day).padStart(2, '0')}`,
            ...(sales
              ? { receivableAccount: k.acc('131') }
              : { payableAccount: k.acc('331') }),
            exchangeRate: String(25000 + 100 * rnd(3)),
            items: [
              {
                item: 'Export Service',
                quantity: 1,
                rate: String(usd),
                tax: null,
              },
            ],
          }
        )
      ).name
    );
    open.set(name, { party, type, usd });
  };
  for (const party of customers)
    for (const day of [1, 2, 3, 4]) await invoice(party, 'SalesInvoice', day);
  for (const day of [1, 2, 3, 4])
    await invoice(supplier, 'PurchaseInvoice', day);

  // Đồng on account with each party: a receipt gives back no more than that.
  const held = new Map<string, number>();
  const made: {
    je: string;
    party: string;
    sales: boolean;
    against: number;
    onAccount: boolean;
    fee: boolean;
    refund: boolean;
  }[] = [];
  let day = 10;
  let n = 0;
  // Receipts first (the USD bank takes them in), then payments out of it.
  for (const party of [
    ...customers,
    ...customers,
    ...customers,
    ...customers,
    supplier,
    supplier,
    supplier,
    supplier,
  ]) {
    const sales = party !== supplier;
    n++;
    const side = sales ? 'credit' : 'debit';
    const account = k.acc(sales ? '131' : '331');
    const rate = 24900 + 100 * rnd(7);
    const mine = [...open.entries()].filter(
      ([, o]) => o.party === party && o.usd > 0
    );
    const lines: Record<string, unknown>[] = [];
    let usd = 0;
    let against = 0;
    for (const [name, o] of mine.slice(0, rnd(mine.length + 1))) {
      const take = Math.min(o.usd, 50 * (1 + rnd(4)));
      o.usd -= take;
      usd += take;
      against++;
      lines.push({
        account,
        party,
        [sales ? 'foreignCredit' : 'foreignDebit']: String(take),
        exchangeRate: String(rate),
        [side]: String(take * rate),
        against: { schemaName: o.type, name },
      });
    }
    // USD left on account; some on the third receipt, which gives some back.
    const extra = n === 3 ? 10 * (1 + rnd(5)) : 10 * rnd(6);
    const fee = rnd(2) ? rate : 0; // one dollar's đồng, as a bank fee
    // On account: the extra USD's đồng; on a receipt also the fee, which
    // the customer's money bore. Every voucher balances at `rate`.
    const onAccount = extra * rate + (sales ? fee : 0);
    const has = (held.get(party) ?? 0) + onAccount;
    // A receipt that also gives 10 USD back on account: the other side.
    // (Always on the third receipt, so the mix holds one.)
    const refund =
      sales && usd + extra > 10 && (n === 3 || rnd(3) === 0) && has >= 10 * rate
        ? 10
        : 0;
    held.set(party, has - refund * rate);
    if (onAccount) lines.push({ account, party, [side]: String(onAccount) });
    if (refund)
      lines.push({
        account,
        party,
        [sales ? 'debit' : 'credit']: String(refund * rate),
      });
    if (fee) lines.push({ account: k.acc('6422'), debit: String(fee) });
    const bankUsd = usd + extra - refund + (sales || !fee ? 0 : 1);
    if (!bankUsd) continue;
    lines.unshift({
      account: k.acc('1122-03'),
      [sales ? 'foreignDebit' : 'foreignCredit']: String(bankUsd),
      exchangeRate: String(rate),
      [sales ? 'debit' : 'credit']: String(bankUsd * rate),
    });
    const je = await k.je(`2026-07-${day++}`, lines);
    made.push({
      je,
      party,
      sales,
      against,
      onAccount: Boolean(onAccount),
      fee: Boolean(fee),
      refund: Boolean(refund),
    });
    t.comment(
      `${je} ${party}: ${against} invoice line(s), ${extra} USD on account, fee ${fee}, refund ${refund}, rate ${rate}`
    );
  }
  t.ok(
    made.some((m) => m.against > 1 && m.onAccount) &&
      made.some((m) => m.fee && m.sales) &&
      made.some((m) => m.fee && !m.sales) &&
      made.some((m) => !m.sales && m.against && m.onAccount) &&
      made.some((m) => m.refund && m.against),
    'the mix has: several invoices with some on account, a fee on each side, a purchase with some on account, a receipt with a refund'
  );

  for (const party of [...customers, supplier]) {
    const b = await k.book('VN-S32-DN', { party });
    const tie = (id: string) => b.checks.find((c: Any) => c.id === id);
    for (const id of [
      'foreign-sections-equal-party-book',
      'foreign-balance-equals-open-invoices',
    ])
      t.deepEqual(
        [tie(id).ties, tie(id).differences],
        [true, []],
        `${party}: ${id} ties`
      );
    const rows = b.sections.flatMap((s: Any) => entries(s));
    const named = b.checks.find((c: Any) => c.id === 'foreign-amounts-recorded')
      .differences as string[];
    for (const m of made.filter((x) => x.party === party)) {
      const mine = rows.filter((r: Any) => r[0] === m.je);
      t.equal(
        mine.filter((r: Any) => r[1] === 'row').length,
        m.against,
        `${m.je}: each invoice line its own row, with its USD`
      );
      t.equal(
        mine.length,
        m.against + (m.onAccount ? 1 : 0) + (m.refund ? 1 : 0),
        `${m.je}: one book row per journal line on the account`
      );
      t.ok(
        mine
          .filter((r: Any) => r[1] !== 'row')
          .every(
            (r: Any) =>
              r[1] === 'moneyLine' ||
              (r[1] === 'none' && named.some((l) => l.startsWith(`${m.je} `)))
          ),
        `${m.je}: the rest read from the bank line, or đồng only and named`
      );
    }
  }
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  await closeTestFyo(fyo99, __filename);
  t.end();
});
