/**
 * The cash flow statement (#28) and unrealised exchange differences on
 * accounts that are not cash (lead r92, verifier-2's r48 note): IAS 7 §28,
 * VAS 24, ASC 230. A revaluation's difference on a foreign loan, receivable
 * or payable is no cash flow: its own line shows the cash that moved, and
 * the difference is added back on the `unrealisedExchange` adjustment, per
 * account. The difference on cash stays the exchange effect.
 *
 * - United States (USD): a EUR loan received at 5,500 and revalued to 6,000
 *   (a 500 loss): borrowings 5,500, the 500 added back, operating not
 *   reduced by it. A EUR bank revalued too: the exchange effect. In 2027 a
 *   EUR deposit (loans given) and the loan revalued by equal and opposite
 *   amounts: the adjustment's accounts net to zero and still show.
 * - Vietnam (TT133, VND): a USD sales invoice and a USD purchase invoice
 *   left open, a EUR loan (3411) and a EUR bank (1122), all revalued on
 *   31 December (invoices: true): receivables and payables in working
 *   capital at what was invoiced, borrowings at what was received, 4131
 *   (itself on the unrealisedExchange line by TT133) netting to zero.
 *
 * For every period of every statement (yearly, quarterly, monthly): each
 * non-cash balance-sheet account's movement from the raw ledger lands on
 * its lines in full; its part on `unrealisedExchange` is exactly the
 * revaluation entries' rows on it; the lines add up to their accounts;
 * operating = net profit + adjustments + working capital; it reconciles.
 *
 * - A third company, GBP only (the r92 pins verifier-2 asked for): a
 *   revalued liability with no classification, and a revaluation that
 *   touches no cash, named in basis.revaluationEntries.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalsPostingGate } from '../postingGate';
import { Any, APPROVER_TOKEN, harness, line, rows } from './cashFlowHarness';

/* ------------------------------------------------------------------ */
/* United States: verifier-2's EUR loan                                */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cffx-us');
  const { read, write, je, revalue, tieOut } = h;
  const docs: Record<string, string> = {};

  test('US: a EUR loan and a EUR bank revalued in 2026; a EUR deposit in 2027', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'FX Loan Sample Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const parentOf = async (a: string) =>
      (await fyo.getValue('Account', a, 'parentAccount')) as string;
    const account = async (
      name: string,
      parent: string,
      extra: Record<string, unknown> = {}
    ) => {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount: parent,
          rootType,
          isGroup: false,
          ...extra,
        })
        .sync();
    };
    await account('Exchange Gain', 'Indirect Income');
    await account('Exchange Loss', 'Indirect Expenses');
    await account('Exchange Revaluation', 'Equity');
    await account('EUR Bank', await parentOf('Bank'), {
      accountType: 'Bank',
      currency: 'EUR',
    });
    await account('EUR Loan', await parentOf('Secured Loans'), {
      currency: 'EUR',
    });
    await account('EUR Deposit', 'Loans and Advances (Assets)', {
      currency: 'EUR',
    });
    await write('update_accounting_settings', {
      exchangeGainAccount: 'Exchange Gain',
      exchangeLossAccount: 'Exchange Loss',
      exchangeRevaluationAccount: 'Exchange Revaluation',
    });

    await je('2026-01-02', 'CAP-1', [
      { account: 'Cash', debit: '50000' },
      { account: 'Capital Stock', credit: '50000' },
    ]);
    await je('2026-03-01', 'LOAN-EUR', [
      { account: 'Cash', debit: '5500' },
      { account: 'EUR Loan', foreignCredit: '5000', exchangeRate: '1.10' },
    ]);
    await je('2026-06-01', 'EUR-BANK', [
      { account: 'EUR Bank', foreignDebit: '1000', exchangeRate: '1.10' },
      { account: 'Cash', credit: '1100' },
    ]);
    const y26 = await revalue({
      date: '2026-12-31',
      rates: [{ currency: 'EUR', rate: '1.20' }],
    });
    docs.reval26 = y26.journalEntry.name;
    t.equal(y26.net, '-400.00', 'loan −500, bank +100: a 400 loss');

    await je('2027-02-01', 'DEP-EUR', [
      { account: 'EUR Deposit', foreignDebit: '5000', exchangeRate: '1.20' },
      { account: 'Cash', credit: '6000' },
    ]);
    const q1 = await revalue({
      date: '2027-03-31',
      rates: [{ currency: 'EUR', rate: '1.25' }],
    });
    docs.reval27 = q1.journalEntry.name;
    t.equal(q1.net, '50.00', 'loan −250 and deposit +250 offset; the bank +50');
  });

  test("US 2026: borrowings is the 5,500 received; the loan's 500 is added back; the bank's 100 is the exchange effect", async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: rows(line(cf, 'operating', 'unrealisedExchange')),
        onCash: line(cf, 'operating', 'unrealisedExchangeOnCash')?.total,
        operating: cf.operating.total.total,
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
        closingCash: cf.closingCash.total,
      },
      {
        netProfit: '-400.00',
        unrealisedExchange: [['EUR Loan', '500.00']],
        onCash: '-100.00',
        operating: '0.00',
        borrowings: [['EUR Loan', '5500.00']],
        exchangeEffect: '100.00',
        netChange: '55600.00',
        closingCash: '55600.00',
      },
      'profit −400: the loan’s 500 loss added back, the bank’s 100 gain out to the exchange effect, so operating 0; borrowings 5,500 (not 6,000)'
    );
    t.deepEqual(
      cf.basis.revaluationEntries,
      [docs.reval26],
      'the revaluation is named once'
    );
    await tieOut(t, cf, '2026 yearly');
    for (const periodicity of ['quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `2026 ${periodicity}`
      );
  });

  test('US 2027 Q1: the deposit’s +250 and the loan’s −250 net to zero on the adjustment, and both still show', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-03-31',
      periodicity: 'quarterly',
      compare: 'previousYear',
    });
    const fx = line(cf, 'operating', 'unrealisedExchange');
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: [fx?.total, rows(fx)],
        operating: cf.operating.total.total,
        loansGiven: rows(line(cf, 'investing', 'loansGiven')),
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
      },
      {
        netProfit: '50.00',
        unrealisedExchange: [
          '0.00',
          [
            ['EUR Deposit', '-250.00'],
            ['EUR Loan', '250.00'],
          ],
        ],
        operating: '0.00',
        loansGiven: [['EUR Deposit', '-6000.00']],
        borrowings: [['EUR Loan', '0.00']],
        exchangeEffect: '50.00',
        netChange: '-5950.00',
      },
      'the deposit’s 6,000 paid in investing; borrowings 0 (no cash moved on the loan; the row is there for the 2026 comparative’s 5,500); the adjustment 0 with its two accounts'
    );
    await tieOut(t, cf, '2027 Q1');
  });

  test('US: two years by quarter tie out; the comparative equals its own run', async (t) => {
    const two = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2027-03-31',
      periodicity: 'quarterly',
    });
    await tieOut(t, two, '2026-01..2027-03 quarterly');
    const cmp = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      periodicity: 'yearly',
      compare: 'previousYear',
    });
    const own = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    const fx = line(cmp, 'operating', 'unrealisedExchange');
    t.deepEqual(
      [
        fx.accounts.find((a: Any) => a.account === 'EUR Loan')?.comparative
          ?.total,
        line(cmp, 'financing', 'borrowings')?.comparative?.total,
      ],
      [
        line(own, 'operating', 'unrealisedExchange').total,
        line(own, 'financing', 'borrowings').total,
      ],
      'the 2026 comparative: the loan’s 500 added back and 5,500 borrowed, as 2026 on its own'
    );
  });

  test('cleanup: US', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam: USD receivable and payable, a EUR loan, a EUR bank         */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cffx-vn');
  const { read, write, post, je, revalue, tieOut } = h;
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;

  test('Vietnam: a USD sale and purchase left open, a EUR loan and a EUR bank, revalued on 31 December', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Ngoại Tệ Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    for (const [c, parent, name, currency] of [
      ['1121-02', '1121', 'Ngân hàng B (VND)', null],
      ['1122-07', '1122', 'Ngân hàng D (EUR)', 'EUR'],
      ['3411-07', '3411', 'Vay ngân hàng D (EUR)', 'EUR'],
      ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)', null],
      ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)', null],
    ] as const) {
      const out = await createSubAccount(fyo, {
        parent,
        code: c,
        name,
        ...(currency ? { currency } : {}),
      });
      code.set(c, out.name);
    }
    await write('update_accounting_settings', {
      exchangeGainAccount: acc('515-05'),
      exchangeLossAccount: acc('635-05'),
      exchangeRevaluationAccount: '4131',
    });
    await write('create_party', {
      name: 'Harbor Imports LLC',
      role: 'Customer',
      currency: 'USD',
    });
    await write('create_party', {
      name: 'Pacific Parts Inc',
      role: 'Supplier',
      currency: 'USD',
    });
    await write('create_item', {
      name: 'Export Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: acc('5113'),
      expenseAccount: acc('632'),
      tax: null,
    });

    await je('2026-01-05', 'GV-1', [
      { account: acc('1121-02'), debit: '500000000' },
      { account: acc('4111'), credit: '500000000' },
    ]);
    await je('2026-02-10', 'GV-EUR', [
      { account: acc('1122-07'), foreignDebit: '2000', exchangeRate: '27000' },
      { account: acc('4111'), credit: '54000000' },
    ]);
    await je('2026-03-01', 'VAY-EUR', [
      { account: acc('1121-02'), debit: '137500000' },
      { account: acc('3411-07'), foreignCredit: '5000', exchangeRate: '27500' },
    ]);
    const si = await write('create_draft_sales_invoice', {
      party: 'Harbor Imports LLC',
      date: '2026-11-10',
      receivableAccount: acc('131'),
      exchangeRate: '25000',
      items: [
        { item: 'Export Service', quantity: 1, rate: '1000.00', tax: null },
      ],
    });
    const pi = await write('create_draft_purchase_invoice', {
      party: 'Pacific Parts Inc',
      date: '2026-11-20',
      payableAccount: acc('331'),
      exchangeRate: '25300',
      items: [
        { item: 'Export Service', quantity: 1, rate: '500.00', tax: null },
      ],
    });
    await post([
      { schemaName: 'SalesInvoice', name: si.name },
      { schemaName: 'PurchaseInvoice', name: pi.name },
    ]);
    const out = await revalue({
      date: '2026-12-31',
      invoices: true,
      rates: [
        { currency: 'EUR', rate: '27750' },
        { currency: 'USD', receivable: '25400', payable: '25600' },
      ],
    });
    t.deepEqual(
      (out.lines as Any[])
        .map((l) => [l.invoice?.name ?? l.account, l.difference])
        .sort(),
      [
        [acc('1122-07'), '1500000'],
        [acc('3411-07'), '-1250000'],
        [pi.name, '-150000'],
        [si.name, '400000'],
      ].sort(),
      'EUR bank +1,500,000; EUR loan −1,250,000; receivable +400,000; payable −150,000'
    );
    t.equal(out.net, '500000', 'a net gain of 500,000');
  });

  test('Vietnam 2026: receivables and payables at what was invoiced, borrowings at what was received, the differences added back', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      {
        netProfit: cf.operating.netProfit.total,
        unrealisedExchange: rows(line(cf, 'operating', 'unrealisedExchange')),
        onCash: line(cf, 'operating', 'unrealisedExchangeOnCash')?.total,
        receivables: rows(line(cf, 'operating', 'receivables')),
        payables: rows(line(cf, 'operating', 'payables')),
        operating: cf.operating.total.total,
        borrowings: rows(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.total,
        netChange: cf.netChange.total,
        closingCash: cf.closingCash.total,
      },
      {
        netProfit: '12850000.00',
        unrealisedExchange: [
          [acc('131'), '-400000.00'],
          [acc('331'), '150000.00'],
          [acc('3411-07'), '1250000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        onCash: '-1500000.00',
        receivables: [[acc('131'), '-25000000.00']],
        payables: [[acc('331'), '12650000.00']],
        operating: '0.00',
        borrowings: [[acc('3411-07'), '137500000.00']],
        exchangeEffect: '1500000.00',
        netChange: '693000000.00',
        closingCash: '693000000.00',
      },
      'profit 12,850,000 (sale − purchase + 500,000 net gain); the receivable’s gain out, the payable’s and the loan’s losses back; nothing collected or paid, so operating 0; 137,500,000 borrowed; 4131 nets to zero'
    );
    await tieOut(t, cf, 'VN 2026 yearly');
    for (const periodicity of ['quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `VN 2026 ${periodicity}`
      );
  });

  test('Vietnam: an account classified on unrealisedExchange itself shows on it once, with its revaluation', async (t) => {
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: acc('3411-07'),
      section: 'operating',
      line: 'unrealisedExchange',
    });
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'yearly',
    });
    t.deepEqual(
      [
        rows(line(cf, 'operating', 'unrealisedExchange')),
        line(cf, 'financing', 'borrowings'),
      ],
      [
        [
          [acc('131'), '-400000.00'],
          [acc('331'), '150000.00'],
          [acc('3411-07'), '138750000.00'],
        ].sort((a, b) => a[0].localeCompare(b[0])),
        null,
      ],
      'the loan once: the 137,500,000 received and its 1,250,000 loss on one row; no borrowings line'
    );
    await tieOut(t, cf, 'VN 2026, the loan on unrealisedExchange');
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: acc('3411-07'),
      clear: true,
    });
  });

  test('cleanup: Vietnam', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* r92 owed pins: a revalued account with no classification, and a     */
/* revaluation that touches no cash (verifier-2's r92 mutations A, B)  */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cffx-gbp');
  const { read, write, je, revalue, tieOut } = h;
  let reval = '';

  test('US: a GBP liability with no classification, revalued; no foreign cash', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'GBP Note Sample Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const root = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'parentAccount', 'rootType', 'isGroup'],
      })) as Any[]
    ).find((a) => a.rootType === 'Liability' && a.isGroup && !a.parentAccount)
      .name as string;
    const account = async (name: string, parent: string, currency?: string) => {
      const rootType = await fyo.getValue('Account', parent, 'rootType');
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount: parent,
          rootType,
          isGroup: false,
          ...(currency ? { currency } : {}),
        })
        .sync();
    };
    await account('Exchange Gain', 'Indirect Income');
    await account('Exchange Loss', 'Indirect Expenses');
    await account('Exchange Revaluation', 'Equity');
    // Straight under the liability root: no chart rule, no account type.
    await account('GBP Note', root, 'GBP');
    await write('update_accounting_settings', {
      exchangeGainAccount: 'Exchange Gain',
      exchangeLossAccount: 'Exchange Loss',
      exchangeRevaluationAccount: 'Exchange Revaluation',
    });
    await je('2026-01-10', 'GBP-NOTE', [
      { account: 'Cash', debit: '1250' },
      { account: 'GBP Note', foreignCredit: '1000', exchangeRate: '1.25' },
    ]);
    const out = await revalue({
      date: '2026-03-31',
      rates: [{ currency: 'GBP', rate: '1.30' }],
    });
    reval = out.journalEntry.name;
    t.equal(out.net, '-50.00', 'the note revalued to 1,300: a 50 loss');
  });

  test('US Q1: the unclassified note’s 50 on unrealisedExchange, its 1,250 received in unclassified; the revaluation named though it touched no cash', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        unclassifiedBasis: cf.basis.unclassified,
        unrealisedExchange: rows(line(cf, 'operating', 'unrealisedExchange')),
        unclassified: (cf.unclassified.accounts as Any[]).map((a) => [
          a.account,
          a.total,
        ]),
        operating: cf.operating.total.total,
        exchangeEffect: cf.exchangeEffect.total,
        revaluationEntries: cf.basis.revaluationEntries,
      },
      {
        unclassifiedBasis: ['GBP Note'],
        unrealisedExchange: [['GBP Note', '50.00']],
        unclassified: [['GBP Note', '1250.00']],
        operating: '0.00',
        exchangeEffect: '0.00',
        revaluationEntries: [reval],
      },
      'an account with no classification is moved too (mutation A); a revaluation on non-cash accounts only is in basis (mutation B)'
    );
    await tieOut(t, cf, 'GBP 2026 Q1 monthly');
    const step = await read('explain_change', {
      subject: 'step:unclassified',
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      dimension: 'document',
    });
    t.notOk(
      step.drivers.some((d: Any) => d.key === reval || d.referenceName === reval),
      'the in-range FX revaluation is not a driver of the cash bridge step'
    );
    t.equal(step.change, '1250.00', 'the step keeps the actual cash movement');
    t.equal(step.ties.drivers, true, 'drivers and the rest still add to the step');
  });

  test('cleanup: GBP', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}
