/**
 * #85 (lead core2 r100, the bookkeeper's v0.4.3 check): an Opening Entry
 * dated the first day of a period holds the balances the books start from.
 * It is no cash flow, and no movement in equity either.
 *
 * - The cash flow counts its cash in the period's opening cash. Its other
 *   lines (opening capital, retained earnings, stock, and any income
 *   carried in an opening) are on no line and not in the profit.
 * - The statement of changes in equity counts its lines in the opening row,
 *   not as owner contributions or other movements.
 * - The same holds for every periodicity and for a comparison period. On the
 *   owner's view, an account row's `moved` includes its rows, so figure +
 *   moved is still the account's −movement in the ledger the row opens.
 * - Lead r111 (#85 S2): one where the books start (no posted row before
 *   it) is no movement wherever it falls: in a period that starts before
 *   the books, its cash is opening balances brought in (`openingBalances`),
 *   in that period and in the total. A day-one opening is unchanged: its
 *   cash is the opening cash and nothing is brought in.
 *   testCashFlowBooksStart has the by-quarter case and an opening after
 *   earlier rows (a movement).
 *
 * Before the fix, the cash flow from that day read "Cash at the start 0" and
 * showed the opening capital as owner contributions.
 *
 * Synthetic companies only (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { Any, APPROVER_TOKEN, harness, line } from './cashFlowHarness';

const amountsOf = (l: Any) => (l ? (l.amounts as string[]) : null);
const eqRow = (cie: Any, row: string) =>
  (cie.rows as Any[]).find((r) => r.row === row)?.amounts ?? null;
/** The equity columns these companies use (the US chart also has otherEquity, all 0). */
const pick = (r: Any) =>
  r && {
    capital: r.capital,
    retainedEarnings: r.retainedEarnings,
    unclosedProfit: r.unclosedProfit,
  };

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cfob-us');
  const { read, write, post, je, tieOut } = h;
  let ob = '';

  test('US: opening balances posted as an Opening Entry on 2026-01-01, then a sale, a stock purchase and a contribution', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Opening Balance Sample Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    ob = (
      await write('create_draft_journal_entry', {
        date: '2026-01-01',
        entryType: 'Opening Entry',
        referenceNumber: 'OB-2026',
        userRemark: 'synthetic opening balances',
        lines: [
          { account: 'Cash', debit: '10000' },
          { account: 'Stock In Hand', debit: '3000' },
          { account: 'Capital Stock', credit: '11000' },
          { account: 'Retained Earnings', credit: '2000' },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: ob }]);
    await je('2026-01-15', 'SALE-1', [
      { account: 'Cash', debit: '500' },
      { account: 'Sales', credit: '500' },
    ]);
    await je('2026-02-10', 'STOCK-1', [
      { account: 'Stock In Hand', debit: '300' },
      { account: 'Cash', credit: '300' },
    ]);
    await je('2026-03-05', 'CAP-2', [
      { account: 'Cash', debit: '1000' },
      { account: 'Capital Stock', credit: '1000' },
    ]);
  });

  test('US Q1 2026 by month: the opening is cash at the start, not owner contributions; only the period’s own entries move', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        openingCash: cf.openingCash.amounts,
        netProfit: cf.operating.netProfit.amounts,
        inventories: amountsOf(line(cf, 'operating', 'inventories')),
        operating: cf.operating.total.amounts,
        ownerContributions: amountsOf(
          line(cf, 'financing', 'ownerContributions')
        ),
        otherEquity: amountsOf(line(cf, 'financing', 'otherEquity')),
        financing: cf.financing.total.amounts,
        netChange: cf.netChange.amounts,
        closingCash: cf.closingCash.amounts,
        openingEntries: cf.basis.openingEntries,
        openingBalances: [cf.openingBalances.amounts, cf.openingBalances.total],
        details: cf.basis.openingEntryDetails,
      },
      {
        openingCash: ['10000.00', '10500.00', '10200.00'],
        netProfit: ['500.00', '0.00', '0.00'],
        inventories: ['0.00', '-300.00', '0.00'],
        operating: ['500.00', '-300.00', '0.00'],
        ownerContributions: ['0.00', '0.00', '1000.00'],
        otherEquity: null,
        financing: ['0.00', '0.00', '1000.00'],
        netChange: ['500.00', '-300.00', '1000.00'],
        closingCash: ['10500.00', '10200.00', '11200.00'],
        openingEntries: [ob],
        // Lead r111: a day-one opening is unchanged: nothing brought in.
        openingBalances: [['0.00', '0.00', '0.00'], '0.00'],
        details: [
          {
            entry: ob,
            date: '2026-01-01',
            period: 0,
            comparative: false,
            cash: '10000.00',
            countedIn: 'openingCash',
          },
        ],
      },
      'January opens with the 10,000 the opening entry put in Cash; its capital, retained earnings and stock move nothing; February’s stock and March’s contribution are the only movements'
    );
    await tieOut(t, cf, 'US Q1 2026 monthly');
  });

  test('US: every periodicity ties out, and a 2026 comparison equals 2026 on its own', async (t) => {
    for (const periodicity of ['yearly', 'quarterly', 'monthly'])
      await tieOut(
        t,
        await read('get_cash_flow_statement', {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity,
        }),
        `US 2026 ${periodicity}`
      );
    const q1 = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      periodicity: 'quarterly',
    });
    t.deepEqual(
      [
        q1.openingCash.amounts,
        amountsOf(line(q1, 'financing', 'ownerContributions')),
        amountsOf(line(q1, 'operating', 'inventories')),
      ],
      [['10000.00'], ['1000.00'], ['-300.00']],
      'Q1: opening cash 10,000; contributions only March’s 1,000; stock only February’s 300'
    );
    const cmp = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-03-31',
      periodicity: 'quarterly',
      compare: 'previousYear',
    });
    t.deepEqual(
      [
        cmp.openingCash.comparative,
        line(cmp, 'financing', 'ownerContributions').comparative.amounts,
        cmp.basis.openingEntries,
      ],
      [
        { amounts: q1.openingCash.amounts, total: q1.openingCash.total },
        ['1000.00'],
        [ob],
      ],
      'the Q1 2026 comparison opens with the same 10,000 and the same contributions; basis names the opening entry'
    );
  });

  test('US: a range that starts before the books (lead r111): the opening is brought in where it falls, not movements', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2025-12-15',
      toDate: '2026-01-14',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        openingCash: cf.openingCash.amounts,
        openingBalances: cf.openingBalances.amounts,
        ownerContributions: amountsOf(
          line(cf, 'financing', 'ownerContributions')
        ),
        inventories: amountsOf(line(cf, 'operating', 'inventories')),
        netChange: cf.netChange.amounts,
        closingCash: cf.closingCash.amounts,
        openingEntries: cf.basis.openingEntries,
      },
      {
        openingCash: ['0.00'],
        openingBalances: ['10000.00'],
        ownerContributions: null,
        inventories: null,
        netChange: ['0.00'],
        closingCash: ['10000.00'],
        openingEntries: [ob],
      },
      'from 2025-12-15 the books start inside the period: 0 + 10,000 brought in + 0 = 10,000; capital and stock are no movement (before r111: contributions 11,000, stock −3,000, change 10,000)'
    );
    await tieOut(t, cf, 'US 2025-12-15..2026-01-14');
    const m = await read('get_cash_flow_statement', {
      fromDate: '2025-12-01',
      toDate: '2026-02-28',
      periodicity: 'monthly',
    });
    t.deepEqual(
      [
        m.openingCash.amounts,
        m.openingBalances.amounts,
        m.netChange.amounts,
        m.closingCash.amounts,
        [
          m.openingCash.total,
          m.openingBalances.total,
          m.netChange.total,
          m.closingCash.total,
        ],
        amountsOf(line(m, 'financing', 'ownerContributions')),
        m.reconciles,
      ],
      [
        ['0.00', '0.00', '10500.00'],
        ['0.00', '10000.00', '0.00'],
        ['0.00', '500.00', '-300.00'],
        ['0.00', '10500.00', '10200.00'],
        ['0.00', '10000.00', '200.00', '10200.00'],
        null,
        true,
      ],
      '2025-12-01 – 2026-02-28 by month: January brings in 10,000; the Total reads 0 + 10,000 + 200 = 10,200'
    );
    await tieOut(t, m, 'US 2025-12..2026-02 monthly');
  });

  test('US: the statement of changes in equity opens with the opening entry, not owner contributions (#29)', async (t) => {
    const cie = await read('get_changes_in_equity', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
    });
    t.deepEqual(
      {
        opening: pick(eqRow(cie, 'opening')),
        profit: pick(eqRow(cie, 'profit')),
        contributions: pick(eqRow(cie, 'contributions')),
        other: pick(eqRow(cie, 'other')),
        closing: pick(eqRow(cie, 'closing')),
        openingEntries: cie.openingEntries,
        otherEquity: (cie.rows as Any[]).every(
          (r) => (r.amounts.otherEquity ?? '0.00') === '0.00'
        ),
      },
      {
        opening: {
          capital: '11000.00',
          retainedEarnings: '2000.00',
          unclosedProfit: '0.00',
        },
        profit: {
          capital: '0.00',
          retainedEarnings: '0.00',
          unclosedProfit: '500.00',
        },
        contributions: {
          capital: '1000.00',
          retainedEarnings: '0.00',
          unclosedProfit: '0.00',
        },
        other: {
          capital: '0.00',
          retainedEarnings: '0.00',
          unclosedProfit: '0.00',
        },
        closing: {
          capital: '12000.00',
          retainedEarnings: '2000.00',
          unclosedProfit: '500.00',
        },
        openingEntries: [ob],
        otherEquity: true,
      },
      'opening: capital 11,000 and retained earnings 2,000 from the opening entry; contributions only March’s 1,000'
    );
    const cmp = await read('get_changes_in_equity', {
      fromDate: '2027-01-01',
      toDate: '2027-03-31',
      compare: 'previousYear',
    });
    t.deepEqual(
      [eqRow(cmp.comparative, 'opening'), cmp.comparative.openingEntries],
      [eqRow(cie, 'opening'), [ob]],
      'the 2026 comparison opens the same way'
    );
  });

  test('US: on the owner’s view, figure + moved is still each row’s −movement in the ledger it opens', async (t) => {
    const cf = (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'cash-flow' as Any,
          query: { from: '2026-01-01', to: '2026-03-31', periodicity: 'none' },
          params: {},
          headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
        },
        { getFyo: () => fyo }
      )) as Any
    ).payload.cashFlow;
    const all = [
      ...cf.operating.adjustments,
      ...cf.operating.workingCapital,
      ...cf.investing.lines,
      ...cf.financing.lines,
    ];
    const rowsOf = all.flatMap((l: Any) =>
      (l.accounts as Any[]).map((a) => [
        l.line,
        a.account,
        a.total,
        a.moved.total,
      ])
    );
    t.deepEqual(
      rowsOf.sort((a: Any, b: Any) => String(a[1]).localeCompare(b[1])),
      [
        ['ownerContributions', 'Capital Stock', '1000.00', '11000.00'],
        ['inventories', 'Stock In Hand', '-300.00', '-3000.00'],
      ],
      'Capital Stock: 1,000 + 11,000 = its 12,000 credit in Q1; Stock In Hand: −300 − 3,000 = −3,300, its debit: the opening entry’s rows are in moved'
    );
    t.deepEqual(
      [cf.openingCash.total, cf.basis.openingEntries],
      ['10000.00', [ob]],
      'the view’s opening cash includes the opening entry'
    );
  });

  test('US: an opening entry’s foreign lines realise nothing on its first day, even when their stored rates differ', async (t) => {
    // A second opening on 2027-01-01: a EUR bank and a EUR loan at 1.10.
    const parentOf = async (a: string) =>
      (await fyo.getValue('Account', a, 'parentAccount')) as string;
    for (const [name, parent, extra] of [
      ['Exchange Gain', 'Indirect Income', {}],
      ['Exchange Loss', 'Indirect Expenses', {}],
      [
        'EUR Bank',
        await parentOf('Bank'),
        { accountType: 'Bank', currency: 'EUR' },
      ],
      ['EUR Loan', await parentOf('Secured Loans'), { currency: 'EUR' }],
    ] as const) {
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
    }
    await write('update_accounting_settings', {
      exchangeGainAccount: 'Exchange Gain',
      exchangeLossAccount: 'Exchange Loss',
    });
    const ob2 = (
      await write('create_draft_journal_entry', {
        date: '2027-01-01',
        entryType: 'Opening Entry',
        referenceNumber: 'OB-2027-EUR',
        userRemark: 'synthetic EUR opening balances',
        lines: [
          { account: 'EUR Bank', foreignDebit: '1000', exchangeRate: '1.10' },
          { account: 'EUR Loan', foreignCredit: '1000', exchangeRate: '1.10' },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: ob2 }]);
    // As verifier-2's P8 (r99): stored rates that no longer explain the
    // amounts posted, here both at 1.20, so the bank's −100 and the loan's
    // +100 cancel (no generated line) and the guard keeps them. Only the
    // first-day rule keeps them off the statement.
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['name', 'exchangeRate'],
      filters: { parent: ob2 },
    })) as Any[];
    for (const l of lines)
      await fyo.db.update('JournalEntryAccount', {
        name: l.name,
        exchangeRate: 1.2,
      });
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2027-01-01',
      toDate: '2027-01-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        openingCash: cf.openingCash.amounts,
        realisedExchangeOnCash: amountsOf(
          line(cf, 'operating', 'realisedExchangeOnCash')
        ),
        realisedExchange: amountsOf(line(cf, 'operating', 'realisedExchange')),
        borrowings: amountsOf(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.amounts,
        netChange: cf.netChange.amounts,
        openingEntries: cf.basis.openingEntries,
      },
      {
        openingCash: ['12300.00'],
        realisedExchangeOnCash: null,
        realisedExchange: null,
        borrowings: null,
        exchangeEffect: ['0.00'],
        netChange: ['0.00'],
        openingEntries: [ob2],
      },
      'January 2027 opens with 2026’s 11,200 and the EUR bank’s 1,100; the opening moves nothing, its lines’ differences included'
    );
    await tieOut(t, cf, 'US 2027-01, the EUR opening');
    for (const l of lines)
      await fyo.db.update('JournalEntryAccount', {
        name: l.name,
        exchangeRate: l.exchangeRate,
      });
  });

  test('cleanup: US', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Vietnam (TT133)                                                     */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cfob-vn');
  const { read, write, post, je, tieOut } = h;
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  let ob = '';

  test('Vietnam: an Opening Entry on 2026-01-01 with cash, goods, capital, retained earnings and an income balance carried in', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Số Dư Đầu Kỳ Thử',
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
    ob = (
      await write('create_draft_journal_entry', {
        date: '2026-01-01',
        entryType: 'Opening Entry',
        referenceNumber: 'SDDK-2026',
        userRemark: 'số dư đầu kỳ (thử nghiệm)',
        lines: [
          { account: acc('1111'), debit: '100000000' },
          { account: acc('1561'), debit: '30000000' },
          { account: acc('4111'), credit: '110000000' },
          { account: acc('4212'), credit: '15000000' },
          { account: acc('5111'), credit: '5000000' },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: ob }]);
    await je('2026-01-15', 'BAN-1', [
      { account: acc('1111'), debit: '8000000' },
      { account: acc('5111'), credit: '8000000' },
    ]);
    await je('2026-02-10', 'MUA-1', [
      { account: acc('1561'), debit: '4000000' },
      { account: acc('1111'), credit: '4000000' },
    ]);
    await je('2026-03-05', 'GOP-2', [
      { account: acc('1111'), debit: '20000000' },
      { account: acc('4111'), credit: '20000000' },
    ]);
  });

  test('Vietnam Q1 2026 by month: cash at the start 100,000,000; the opening’s 5,000,000 income is no profit of January', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      {
        openingCash: cf.openingCash.amounts,
        netProfit: cf.operating.netProfit.amounts,
        inventories: amountsOf(line(cf, 'operating', 'inventories')),
        operating: cf.operating.total.amounts,
        ownerContributions: amountsOf(
          line(cf, 'financing', 'ownerContributions')
        ),
        netChange: cf.netChange.amounts,
        closingCash: cf.closingCash.amounts,
        openingEntries: cf.basis.openingEntries,
        openingBalances: cf.openingBalances.amounts,
      },
      {
        openingCash: ['100000000.00', '108000000.00', '104000000.00'],
        netProfit: ['8000000.00', '0.00', '0.00'],
        inventories: ['0.00', '-4000000.00', '0.00'],
        operating: ['8000000.00', '-4000000.00', '0.00'],
        ownerContributions: ['0.00', '0.00', '20000000.00'],
        netChange: ['8000000.00', '-4000000.00', '20000000.00'],
        closingCash: ['108000000.00', '104000000.00', '124000000.00'],
        openingEntries: [ob],
        openingBalances: ['0.00', '0.00', '0.00'],
      },
      'January opens with 100,000,000; profit is January’s own 8,000,000 sale; February’s goods and March’s capital are the only other movements'
    );
    await tieOut(t, cf, 'VN Q1 2026 monthly');
    for (const periodicity of ['yearly', 'quarterly'])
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

  test('Vietnam: the statement of changes in equity opens with capital, retained earnings and the carried profit (#29)', async (t) => {
    const cie = await read('get_changes_in_equity', {
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
    });
    t.deepEqual(
      {
        opening: pick(eqRow(cie, 'opening')),
        profit: pick(eqRow(cie, 'profit')),
        contributions: pick(eqRow(cie, 'contributions')),
        closing: pick(eqRow(cie, 'closing')),
        openingEntries: cie.openingEntries,
      },
      {
        opening: {
          capital: '110000000.00',
          retainedEarnings: '15000000.00',
          unclosedProfit: '5000000.00',
        },
        profit: {
          capital: '0.00',
          retainedEarnings: '0.00',
          unclosedProfit: '8000000.00',
        },
        contributions: {
          capital: '20000000.00',
          retainedEarnings: '0.00',
          unclosedProfit: '0.00',
        },
        closing: {
          capital: '130000000.00',
          retainedEarnings: '15000000.00',
          unclosedProfit: '13000000.00',
        },
        openingEntries: [ob],
      },
      'opening: 4111 110,000,000, 4212 15,000,000 and the 5,000,000 carried in; contributions only March’s 20,000,000; closing as the balance sheet'
    );
  });

  test('cleanup: Vietnam', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}
