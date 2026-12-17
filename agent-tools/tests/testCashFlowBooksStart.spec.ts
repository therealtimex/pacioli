/**
 * #85 S2 (lead core2-task r111, Product/UX's v0.4.4 release check): a
 * company whose books start on 2026-07-01 (an Opening Entry: the bank
 * 12,000 against capital; then 700 in, 300 out), read over a range that
 * starts before the books.
 *
 * Before: by quarter, Q3 opened at 12,000 but the Total read "cash at the
 * beginning 0 + net change 400 = cash at the end 12,400" and reconciled;
 * over one column from 2026-01-01 the opening was owner contributions.
 *
 * Lead's decisions (r111):
 * 1. An Opening Entry with no posted row dated before it is where the books
 *    start, wherever it falls: its rows are opening balances brought in,
 *    never movements. One dated after earlier rows is a movement, its
 *    first day in a column included (r112, option B).
 * 2. Its cash is `openingBalances` ("Opening balances brought in") in the
 *    column it falls in and in the Total: start + brought in + net change =
 *    end, per column and for the Total.
 * 3. `reconciles` checks the Total too.
 * 4. basis.openingEntryDetails: each one's date, column and cash.
 * 5. The statement of changes in equity: its rows are the opening balance.
 *
 * The same in a United States and a Vietnam (TT133, VND) company. Synthetic
 * companies only (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { approvalsPostingGate } from '../postingGate';
import { Any, APPROVER_TOKEN, harness, line } from './cashFlowHarness';

const eqRow = (cie: Any, row: string) =>
  (cie.rows as Any[]).find((r) => r.row === row)?.amounts ?? null;

interface Company {
  tag: string;
  setup: Record<string, unknown>;
  /** Account names from codes or names, found after setup. */
  accounts: (fyo: Fyo) => Promise<{
    bank: string;
    capital: string;
    income: string;
    expense: string;
  }>;
  /** 1 for USD; 1,000 for VND (12,000,000 đồng). */
  scale: number;
  decimals: string;
}

const byNumber = async (fyo: Fyo, code: string) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: code, isGroup: false },
  })) as Any[];
  if (!rows.length) throw new Error(`no leaf account ${code}`);
  return rows[0].name as string;
};

const COMPANIES: Company[] = [
  {
    tag: 'US',
    setup: {
      country: 'United States',
      companyName: 'Late Start Supply Co',
      fiscalYearStart: '2026-01-01',
    },
    accounts: async (fyo) => {
      const expense = (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType: 'Expense', isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
      return {
        bank: 'Cash',
        capital: 'Capital Stock',
        income: 'Sales',
        expense,
      };
    },
    scale: 1,
    decimals: '.00',
  },
  {
    tag: 'VN',
    setup: {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Mở Sổ Giữa Năm Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    },
    accounts: async (fyo) => ({
      bank: await byNumber(fyo, '1121'),
      capital: await byNumber(fyo, '4111'),
      income: await byNumber(fyo, '5111'),
      expense: await byNumber(fyo, '6422'),
    }),
    scale: 1000,
    decimals: '.00',
  },
];

for (const co of COMPANIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, `cfbs-${co.tag.toLowerCase()}`);
  const { read, write, post, je, tieOut } = h;
  /** An amount in the company's money, as the tool writes it. */
  const a = (n: number) => `${n * co.scale}${co.decimals}`;
  const w = (n: number) => String(n * co.scale);
  let acc: Awaited<ReturnType<Company['accounts']>>;
  let ob = '';
  const tag = co.tag;

  test(`${tag}: books that start on 2026-07-01: an Opening Entry (bank ${w(
    12000
  )} against capital), then ${w(700)} in and ${w(300)} out`, async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, co.setup as Any),
      fyo
    );
    acc = await co.accounts(fyo);
    ob = (
      await write('create_draft_journal_entry', {
        date: '2026-07-01',
        entryType: 'Opening Entry',
        referenceNumber: 'OB-JUL',
        userRemark: 'synthetic opening balances, books start 1 July',
        lines: [
          { account: acc.bank, debit: w(12000) },
          { account: acc.capital, credit: w(12000) },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: ob }]);
    await je('2026-07-20', 'IN-700', [
      { account: acc.bank, debit: w(700) },
      { account: acc.income, credit: w(700) },
    ]);
    await je('2026-08-10', 'OUT-300', [
      { account: acc.expense, debit: w(300) },
      { account: acc.bank, credit: w(300) },
    ]);
  });

  test(`${tag} 2026 by quarter: Q3 brings in the opening; the Total reads 0 + ${w(
    12000
  )} brought in + ${w(400)} = ${w(12400)}, and reconciles`, async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'quarterly',
    });
    t.deepEqual(
      {
        openingCash: [cf.openingCash.amounts, cf.openingCash.total],
        openingBalances: [cf.openingBalances.amounts, cf.openingBalances.total],
        netChange: [cf.netChange.amounts, cf.netChange.total],
        closingCash: [cf.closingCash.amounts, cf.closingCash.total],
        netProfit: cf.operating.netProfit.total,
        ownerContributions: line(cf, 'financing', 'ownerContributions'),
        reconciles: cf.reconciles,
        openingEntries: cf.basis.openingEntries,
        details: cf.basis.openingEntryDetails,
      },
      {
        openingCash: [[a(0), a(0), a(0), a(12400)], a(0)],
        openingBalances: [[a(0), a(0), a(12000), a(0)], a(12000)],
        netChange: [[a(0), a(0), a(400), a(0)], a(400)],
        closingCash: [[a(0), a(0), a(12400), a(12400)], a(12400)],
        netProfit: a(400),
        ownerContributions: null,
        reconciles: true,
        openingEntries: [ob],
        details: [
          {
            entry: ob,
            date: '2026-07-01',
            period: 2,
            comparative: false,
            cash: a(12000),
            countedIn: 'openingBalances',
          },
        ],
      },
      `Q3: 0 + ${w(12000)} + ${w(400)} = ${w(12400)}; Total: 0 + ${w(
        12000
      )} + ${w(400)} = ${w(12400)}; no owner contributions`
    );
    await tieOut(t, cf, `${tag} 2026 quarterly`);
  });

  test(`${tag} 2026-06-01 – 2026-08-31 by month: a range starting before the books`, async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-06-01',
      toDate: '2026-08-31',
      periodicity: 'monthly',
    });
    t.deepEqual(
      [
        cf.openingCash.amounts,
        cf.openingBalances.amounts,
        cf.netChange.amounts,
        cf.closingCash.amounts,
        [
          cf.openingCash.total,
          cf.openingBalances.total,
          cf.netChange.total,
          cf.closingCash.total,
        ],
        cf.reconciles,
      ],
      [
        [a(0), a(0), a(12700)],
        [a(0), a(12000), a(0)],
        [a(0), a(700), a(-300)],
        [a(0), a(12700), a(12400)],
        [a(0), a(12000), a(400), a(12400)],
        true,
      ],
      `July brings in ${w(12000)}; the Total: 0 + ${w(12000)} + ${w(400)} = ${w(
        12400
      )}`
    );
    await tieOut(t, cf, `${tag} 2026-06..08 monthly`);
  });

  test(`${tag} 2026 in one column (the default, year to date): cash at the start 0 + opening ${w(
    12000
  )} + change ${w(400)}`, async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'none',
    });
    t.deepEqual(
      [
        cf.openingCash.total,
        cf.openingBalances.total,
        cf.netChange.total,
        cf.closingCash.total,
        cf.operating.netProfit.total,
        line(cf, 'financing', 'ownerContributions'),
        cf.reconciles,
      ],
      [a(0), a(12000), a(400), a(12400), a(400), null, true],
      'the opening is brought in, not owner contributions'
    );
    await tieOut(t, cf, `${tag} 2026 one column`);
  });

  test(`${tag}: the statement of changes in equity for 2026 opens with the capital brought in, not owner contributions`, async (t) => {
    const cie = await read('get_changes_in_equity', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    t.deepEqual(
      [
        eqRow(cie, 'opening').capital,
        eqRow(cie, 'contributions').capital,
        eqRow(cie, 'profit').unclosedProfit,
        eqRow(cie, 'closing').capital,
        cie.openingEntries,
        cie.openingEntryDetails,
      ],
      [
        a(12000),
        a(0),
        a(400),
        a(12000),
        [ob],
        [{ entry: ob, date: '2026-07-01' }],
      ],
      `opening capital ${w(12000)}; contributions 0; profit ${w(
        400
      )}; the opening entry with its date (lead r112: the page says it)`
    );
    const q3 = await read('get_changes_in_equity', {
      fromDate: '2026-07-01',
      toDate: '2026-09-30',
      compare: 'previousYear',
    });
    t.deepEqual(
      [q3.openingEntryDetails, q3.comparative.openingEntryDetails],
      [[{ entry: ob, date: '2026-07-01' }], []],
      'Q3 from the books’ first day: the entry on fromDate; the comparison none'
    );
  });

  test(`${tag} (verifier-2 r111 Z2/Z4): 2026-07-01 – 12-31 by quarter against the previous period: the main range opens on the books' start, the comparison before them`, async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-07-01',
      toDate: '2026-12-31',
      periodicity: 'quarterly',
      compare: 'previousPeriod',
    });
    t.deepEqual(
      {
        openingCash: [cf.openingCash.amounts, cf.openingCash.total],
        openingBalances: [cf.openingBalances.amounts, cf.openingBalances.total],
        closingCash: cf.closingCash.total,
        comparative: [
          cf.openingCash.comparative.amounts,
          cf.openingBalances.comparative.amounts,
          cf.closingCash.comparative.amounts,
        ],
        details: cf.basis.openingEntryDetails,
        reconciles: cf.reconciles,
      },
      {
        openingCash: [[a(12000), a(12400)], a(12000)],
        openingBalances: [[a(0), a(0)], a(0)],
        closingCash: a(12400),
        comparative: [
          [a(0), a(0)],
          [a(0), a(0)],
          [a(0), a(0)],
        ],
        details: [
          {
            entry: ob,
            date: '2026-07-01',
            period: 0,
            comparative: false,
            cash: a(12000),
            countedIn: 'openingCash',
          },
        ],
        reconciles: true,
      },
      `Q3 opens with ${w(
        12000
      )} (the main range's first day, after a comparison); the detail is main period 0; the comparison (H1) is all 0`
    );
    await tieOut(t, cf, `${tag} H2 2026 vs previous period`);
  });

  test(`${tag} (lead r112, option B): an Opening Entry on 2026-10-01, after earlier rows, is a movement by quarter, by month and over one column; the equity statement agrees across ranges`, async (t) => {
    const late = (
      await write('create_draft_journal_entry', {
        date: '2026-10-01',
        entryType: 'Opening Entry',
        besideOpening: [ob],
        referenceNumber: 'OB-LATE',
        userRemark: 'synthetic late opening',
        lines: [
          { account: acc.bank, debit: w(500) },
          { account: acc.capital, credit: w(500) },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: late }]);
    for (const [what, input, contributions, brought, change] of [
      [
        '2026 by quarter',
        {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          periodicity: 'quarterly',
        },
        [a(0), a(0), a(0), a(500)],
        [a(0), a(0), a(12000), a(0)],
        a(900),
      ],
      [
        '2026 in one column',
        { fromDate: '2026-01-01', toDate: '2026-12-31', periodicity: 'none' },
        [a(500)],
        [a(12000)],
        a(900),
      ],
      [
        'Q4 by month (from its first day)',
        {
          fromDate: '2026-10-01',
          toDate: '2026-12-31',
          periodicity: 'monthly',
        },
        [a(500), a(0), a(0)],
        [a(0), a(0), a(0)],
        a(500),
      ],
    ] as [string, Record<string, string>, string[], string[], string][]) {
      const cf = await read('get_cash_flow_statement', input);
      t.deepEqual(
        [
          line(cf, 'financing', 'ownerContributions')?.amounts ?? null,
          cf.openingBalances.amounts,
          cf.netChange.total,
          cf.closingCash.total,
          cf.basis.openingEntries.includes(late),
          cf.reconciles,
        ],
        [contributions, brought, change, a(12900), false, true],
        `${what}: the late opening's ${w(
          500
        )} is an owner contribution, never opening`
      );
      await tieOut(t, cf, `${tag} ${what} with a late opening`);
    }
    for (const [what, fromDate, toDate, opening] of [
      ['2026', '2026-01-01', '2026-12-31', a(12000)],
      ['Q4', '2026-10-01', '2026-12-31', a(12000)],
      ['October', '2026-10-01', '2026-10-31', a(12000)],
    ] as [string, string, string, string][]) {
      const cie = await read('get_changes_in_equity', { fromDate, toDate });
      t.deepEqual(
        [
          eqRow(cie, 'opening').capital,
          eqRow(cie, 'contributions').capital,
          eqRow(cie, 'closing').capital,
          cie.openingEntries.includes(late),
        ],
        [opening, a(500), a(12500), false],
        `equity ${what}: opening capital ${w(12000)}; the late ${w(
          500
        )} is a contribution`
      );
    }
  });

  test(`cleanup: ${tag}`, async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* verifier-2 r111 Z6: an opening's foreign lines mid-period            */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cfbs-fx');
  const { read, write, post, tieOut } = h;
  let ob = '';

  test('US FX: books that start on 2026-07-15 (not a column’s first day) with a EUR bank and a EUR loan at 1.10, their stored rates then changed to 1.20', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: 'United States',
        companyName: 'Late Start Imports Co',
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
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
    ob = (
      await write('create_draft_journal_entry', {
        date: '2026-07-15',
        entryType: 'Opening Entry',
        referenceNumber: 'OB-JUL-EUR',
        userRemark: 'synthetic opening balances with EUR',
        lines: [
          { account: 'Cash', debit: '1000' },
          { account: 'Capital Stock', credit: '1000' },
          { account: 'EUR Bank', foreignDebit: '1000', exchangeRate: '1.10' },
          { account: 'EUR Loan', foreignCredit: '1000', exchangeRate: '1.10' },
        ],
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name: ob }]);
    // As verifier-2's r99 P8: stored rates that no longer explain the
    // amounts posted (the bank's −100 and the loan's +100 cancel, so no
    // generated line and the per-entry guard keeps them). Only the
    // book-start rule keeps them off the statement mid-period.
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['name', 'currency'],
      filters: { parent: ob },
    })) as Any[];
    for (const l of lines.filter((x) => x.currency))
      await fyo.db.update('JournalEntryAccount', {
        name: l.name,
        exchangeRate: 1.2,
      });
  });

  test('US FX 2026 by quarter: Q3 brings in 2,100 (cash 1,000, the EUR bank 1,100); nothing realised, no borrowings, no exchange effect', async (t) => {
    const cf = await read('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'quarterly',
    });
    const amountsOf = (l: Any) => (l ? (l.amounts as string[]) : null);
    t.deepEqual(
      {
        openingBalances: cf.openingBalances.amounts,
        realisedExchangeOnCash: amountsOf(
          line(cf, 'operating', 'realisedExchangeOnCash')
        ),
        realisedExchange: amountsOf(line(cf, 'operating', 'realisedExchange')),
        borrowings: amountsOf(line(cf, 'financing', 'borrowings')),
        exchangeEffect: cf.exchangeEffect.amounts,
        netChange: cf.netChange.amounts,
        closingCash: cf.closingCash.total,
        openingEntries: cf.basis.openingEntries,
        reconciles: cf.reconciles,
      },
      {
        openingBalances: ['0.00', '0.00', '2100.00', '0.00'],
        realisedExchangeOnCash: null,
        realisedExchange: null,
        borrowings: null,
        exchangeEffect: ['0.00', '0.00', '0.00', '0.00'],
        netChange: ['0.00', '0.00', '0.00', '0.00'],
        closingCash: '2100.00',
        openingEntries: [ob],
        reconciles: true,
      },
      'the opening’s lines’ differences are no movement on 2026-07-15 either (r111 Z6)'
    );
    await tieOut(t, cf, 'US FX 2026 quarterly');
  });

  test('cleanup: US FX', async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}
