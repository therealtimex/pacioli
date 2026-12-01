/**
 * get_profit_and_loss, get_balance_sheet and get_general_ledger (Spike 08;
 * issues #2, #3, #4) against the trial balance and the ledger, on three
 * synthetic companies: the United States (Standard chart, USD), India (GST,
 * fiscal year from April, no Equity root: capital is a liability) and
 * Vietnam (TT133, VND). Each books, through the agent tools and approved
 * batches, a prior-year sale, capital paid in, then a month (October 2026)
 * of sales, purchases, payments both ways, a cancelled invoice and a EUR
 * bank account whose statement lines post at two rates (an exchange
 * difference), and one sale after it.
 *
 * Invariants checked on each company:
 * - P&L: net profit = income − expense = the trial balance's income and
 *   expense accounts for the period, in total, per account and per month;
 *   monthly, quarterly and yearly agree.
 * - Balance sheet: assets = liabilities + equity (with the profit carried
 *   into it) at five dates, one mid-period; each figure equals the trial
 *   balance's closing; the period's profit equals the P&L for its dates.
 * - General ledger: for the whole ledger, every account, each root group,
 *   a party, a kind of document and one document, the totals equal the
 *   trial balance's movement (or the ledger's live rows) for the same
 *   dates, and opening + debits − credits = closing; a cancelled invoice
 *   has no lines; the pages put together are the whole ledger.
 * - The CSV columns (pinned here; #48 added `label` after `account`).
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { ledgerDateToISO, moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';
import {
  BALANCE_SHEET_CSV_COLUMNS,
  comparisonRange,
  GENERAL_LEDGER_CSV_COLUMNS,
} from '../tools/statements';
import { VN_SUB_ACCOUNTS } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-statements-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface Accounts {
  receivable: string;
  payable: string;
  income: string;
  expense: string;
  cash: string;
  capital: string;
  otherIncome: string;
  fees: string;
  gain: string;
  loss: string;
  eurBank: string;
}

interface Company {
  label: string;
  fiscalYearStart: string;
  tax: string | null;
  /** Company currency per EUR, on the two bank advices. */
  rates: [string, string];
  setup(fyo: Fyo): Promise<Accounts>;
}

/** A leaf account for a non-VN chart: a new one under `parent`. */
async function newAccount(
  fyo: Fyo,
  name: string,
  parent: string,
  extra: Record<string, unknown> = {}
) {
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
  return name;
}

async function firstExisting(fyo: Fyo, names: string[]) {
  for (const n of names) if (await fyo.db.exists('Account', n)) return n;
  throw new Error(`none of ${names.join(', ')}`);
}

async function genericSetup(
  fyo: Fyo,
  country: string,
  fiscalYearStart: string
): Promise<Accounts> {
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Statements ${country} Co`,
    fiscalYearStart,
  });
  await setupInstance(':memory:', options, fyo);
  const bankParent = (await fyo.getValue(
    'Account',
    'Bank',
    'parentAccount'
  )) as string;
  const incomeParent = await firstExisting(fyo, ['Indirect Income', 'Income']);
  const expenseParent = await firstExisting(fyo, [
    'Indirect Expenses',
    'Expenses',
  ]);
  const equity = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Equity', isGroup: false },
    orderBy: 'name',
  })) as { name: string }[];
  return {
    receivable: 'Debtors',
    payable: 'Creditors',
    income: 'Sales',
    expense: 'Cost of Goods Sold',
    cash: 'Cash',
    // India's chart has no Equity root: its capital is under Liabilities.
    capital: equity[0]?.name ?? 'Shareholders Funds',
    otherIncome: await newAccount(fyo, 'Sundry Receipts', incomeParent),
    fees: await newAccount(fyo, 'Bank Fees', expenseParent),
    gain: await newAccount(fyo, 'Exchange Gain', incomeParent),
    loss: await newAccount(fyo, 'Exchange Loss', expenseParent),
    eurBank: await newAccount(fyo, 'EUR Bank', bankParent, {
      accountType: 'Bank',
      currency: 'EUR',
    }),
  };
}

const COMPANIES: Company[] = [
  {
    label: 'United States',
    fiscalYearStart: '2026-01-01',
    tax: null,
    rates: ['1.08', '1.10'],
    setup: (fyo) => genericSetup(fyo, 'United States', '2026-01-01'),
  },
  {
    label: 'India',
    fiscalYearStart: '2026-04-01',
    tax: 'GST-18',
    rates: ['90', '91.5'],
    setup: (fyo) => genericSetup(fyo, 'India', '2026-04-01'),
  },
  {
    label: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    tax: null,
    rates: ['27000', '27400'],
    async setup(fyo) {
      const options = await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty TNHH Báo Cáo Thử',
        currency: 'VND',
        chartOfAccounts: VN_CHART,
        fiscalYearStart: '2026-01-01',
      });
      await setupInstance(':memory:', options, fyo);
      const byCode = new Map<string, string>();
      for (const r of (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as { name: string; accountNumber: string | null }[]) {
        if (r.accountNumber) byCode.set(r.accountNumber, r.name);
      }
      for (const [code, parent, name] of [
        ...VN_SUB_ACCOUNTS,
        ['1122-07', '1122', 'Ngân hàng D (EUR)'],
      ]) {
        const out = await createSubAccount(fyo, {
          parent,
          code,
          name,
          ...(code === '1122-07' ? { currency: 'EUR' } : {}),
        });
        byCode.set(code, out.name);
      }
      const code = (c: string) => byCode.get(c)!;
      return {
        receivable: code('131'),
        payable: code('331'),
        income: code('5111'),
        expense: code('632'),
        cash: code('1111'),
        capital: code('4111'),
        otherIncome: code('5113-05'),
        fees: code('64227'),
        gain: code('515-05'),
        loss: code('635-05'),
        eurBank: code('1122-07'),
      };
    },
  },
];

/* ------------------------------------------------------------------ */

for (const company of COMPANIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const who = { agentId: 'statements-agent', reason: 'statements test' };
  let seq = 0;
  const k = (label: string) => `stmt-${label}-${++seq}`;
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
    read(tool, { idempotencyKey: k(tool), ...who, ...input });
  const m = (v: string | number) => fyo.pesa(String(v));
  const s = (v: Any) => moneyToString(v);
  let acc: Accounts;
  const docs: Record<string, string> = {};

  async function post(documents: { schemaName: string; name: string }[]) {
    const req = await write('request_batch_approval', { documents });
    await decideBatch(
      fyo,
      req.batch.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== documents.length) {
      throw new Error(
        `posted ${String(out.posted)} of ${documents.length}: ${JSON.stringify(
          out
        ).slice(0, 600)}`
      );
    }
  }
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  const line = (item: string, quantity: number, rate: string) => ({
    item,
    quantity,
    rate,
    tax: company.tax,
  });
  const sale = async (date: string, party: string, q: number, rate: string) =>
    (
      await write('create_draft_sales_invoice', {
        date,
        party,
        receivableAccount: acc.receivable,
        items: [line('Statement Widget', q, rate)],
      })
    ).name as string;
  const purchase = async (
    date: string,
    party: string,
    q: number,
    rate: string
  ) =>
    (
      await write('create_draft_purchase_invoice', {
        date,
        party,
        payableAccount: acc.payable,
        items: [line('Statement Widget', q, rate)],
      })
    ).name as string;

  /** Live ledger rows' debit and credit for filters, by calendar day. */
  async function ledgerSums(
    filters: Record<string, unknown>,
    from: string | null,
    to: string
  ) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['date', 'debit', 'credit'],
      filters: { ...filters, reverted: false },
    })) as Any[];
    let debit = m(0);
    let credit = m(0);
    let count = 0;
    for (const r of rows) {
      const day = ledgerDateToISO(r.date)!;
      if ((from && day < from) || day > to) continue;
      debit = debit.add(r.debit);
      credit = credit.add(r.credit);
      count++;
    }
    return { debit, credit, net: debit.sub(credit), count };
  }

  const tbNet = (tb: Any, rootTypes: string[]) =>
    (tb.accounts as Any[])
      .filter((a) => rootTypes.includes(a.rootType))
      .reduce((x, a) => x.add(a.credit).sub(a.debit), m(0));
  const closingNet = (a: Any) => m(a.closingDebit).sub(a.closingCredit);

  test(`${company.label}: setup and a month of books`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    acc = await company.setup(fyo);
    await write('update_accounting_settings', {
      exchangeGainAccount: acc.gain,
      exchangeLossAccount: acc.loss,
    });
    for (const [name, role] of [
      ['Cedar Customer', 'Customer'],
      ['Maple Customer', 'Customer'],
      ['Birch Supplier', 'Supplier'],
    ]) {
      await write('create_party', { name, role });
    }
    await write('create_item', {
      name: 'Statement Widget',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: acc.income,
      expenseAccount: acc.expense,
      tax: company.tax,
    });

    // Before the month: a sale of the prior fiscal year, then capital.
    docs.prior = await je('2025-12-20', 'PRIOR-1', [
      { account: acc.cash, debit: '300' },
      { account: acc.income, credit: '300' },
    ]);
    docs.capital = await je('2026-04-15', 'CAP-1', [
      { account: acc.cash, debit: '10000' },
      { account: acc.capital, credit: '10000' },
    ]);
    await post([
      { schemaName: 'JournalEntry', name: docs.prior },
      { schemaName: 'JournalEntry', name: docs.capital },
    ]);

    // October: sales, purchases, a cancelled sale.
    docs.si1 = await sale('2026-10-03', 'Cedar Customer', 2, '250.00');
    docs.si2 = await sale('2026-10-10', 'Maple Customer', 4, '125.50');
    docs.si3 = await sale('2026-10-20', 'Cedar Customer', 1, '999.00');
    docs.pi1 = await purchase('2026-10-05', 'Birch Supplier', 3, '80.00');
    docs.pi2 = await purchase('2026-10-18', 'Birch Supplier', 1, '45.25');
    await post(
      [
        ['SalesInvoice', docs.si1],
        ['SalesInvoice', docs.si2],
        ['SalesInvoice', docs.si3],
        ['PurchaseInvoice', docs.pi1],
        ['PurchaseInvoice', docs.pi2],
      ].map(([schemaName, name]) => ({ schemaName, name }))
    );
    const cancel = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: docs.si3,
      action: 'cancel',
    });
    await decideApproval(
      fyo,
      cancel.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'raised in error',
      },
      APPROVER_TOKEN
    );
    await write('cancel_document', {
      schemaName: 'SalesInvoice',
      name: docs.si3,
    });

    // Payments both ways, in full.
    const outstanding = async (schemaName: string, name: string) =>
      (await fyo.getValue(schemaName, name, 'outstandingAmount')) as Any;
    docs.pay1 = (
      await write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: docs.si1,
        amount: s(await outstanding('SalesInvoice', docs.si1)),
        date: '2026-10-15',
        cashAccount: acc.cash,
        paymentMethod: 'Cash',
      })
    ).payment.name;
    docs.pay2 = (
      await write('create_draft_payment', {
        invoiceType: 'PurchaseInvoice',
        invoice: docs.pi1,
        amount: s(await outstanding('PurchaseInvoice', docs.pi1)),
        date: '2026-10-22',
        cashAccount: acc.cash,
        paymentMethod: 'Cash',
      })
    ).payment.name;
    await post([
      { schemaName: 'Payment', name: docs.pay1 },
      { schemaName: 'Payment', name: docs.pay2 },
    ]);

    // A EUR bank statement: money in at one rate, a fee out at another.
    const statement = await write('import_bank_statement', {
      account: acc.eurBank,
      content:
        'date,amount,description,reference\n' +
        '2026-10-12,500.00,EUR receipt,EUR-IN-1\n' +
        '2026-10-28,-20.00,EUR bank fee,EUR-FEE-1\n',
      mapping: {
        date: 'date',
        amount: 'amount',
        description: 'description',
        reference: 'reference',
      },
    });
    const lines = (
      await read('list_unreconciled_bank_lines', {
        statement: statement.statement,
      })
    ).lines as Any[];
    // One at a time: the fee is drafted at the balance the receipt leaves.
    const fx: string[] = [];
    for (const [i, counter] of [
      [0, acc.otherIncome],
      [1, acc.fees],
    ] as const) {
      const d = await write('create_draft_from_bank_line', {
        line: lines[i].name,
        type: 'JournalEntry',
        account: counter,
        exchangeRate: company.rates[i],
      });
      fx.push(d.draft.name);
      await post([{ schemaName: 'JournalEntry', name: d.draft.name }]);
    }
    docs.fxIn = fx[0];
    docs.fxFee = fx[1];

    // After the month.
    docs.si4 = await sale('2026-11-05', 'Maple Customer', 1, '77.00');
    await post([{ schemaName: 'SalesInvoice', name: docs.si4 }]);

    const tb = await read('get_trial_balance', {
      fromDate: '2025-01-01',
      toDate: '2026-12-31',
    });
    t.ok(tb.balanced, 'the trial balance balances');
    const fee = await read('get_general_ledger', {
      fromDate: '2026-10-28',
      toDate: '2026-10-28',
      referenceName: docs.fxFee,
    });
    t.ok(
      fee.lines.some(
        (l: Any) => l.account === acc.gain || l.account === acc.loss
      ),
      `the EUR fee posts an exchange difference (${fee.count} rows)`
    );
  });

  test(`${company.label}: profit and loss = the trial balance's income and expense`, async (t) => {
    for (const [from, to] of [
      ['2026-10-01', '2026-10-31'],
      ['2026-10-10', '2026-10-20'],
      [company.fiscalYearStart, '2026-12-31'],
      ['2025-01-01', '2026-12-31'],
    ]) {
      const tb = await read('get_trial_balance', {
        fromDate: from,
        toDate: to,
      });
      const pl = await read('get_profit_and_loss', {
        fromDate: from,
        toDate: to,
        periodicity: 'yearly',
      });
      t.equal(
        pl.netProfit.total,
        s(tbNet(tb, ['Income', 'Expense'])),
        `${from}..${to}: net profit ${pl.netProfit.total} = TB income + expense`
      );
      t.equal(
        pl.income.total.total,
        s(tbNet(tb, ['Income'])),
        `${from}..${to}: income = TB income`
      );
      t.equal(
        pl.expense.total.total,
        s(tbNet(tb, ['Expense']).neg()),
        `${from}..${to}: expense = TB expense`
      );
      t.equal(
        s(m(pl.income.total.total).sub(pl.expense.total.total)),
        pl.netProfit.total,
        `${from}..${to}: net profit = income − expense`
      );
      const byAccount = new Map(
        (tb.accounts as Any[]).map((a) => [a.account, a])
      );
      const leaves = [...pl.income.accounts, ...pl.expense.accounts].filter(
        (a: Any) => !a.isGroup
      );
      t.ok(
        leaves.length > 0 &&
          leaves.every((a: Any) => {
            const row = byAccount.get(a.account);
            const net = m(row.credit).sub(row.debit);
            const signed = pl.income.accounts.includes(a) ? net : net.neg();
            return s(signed) === a.total;
          }),
        `${from}..${to}: each of ${leaves.length} accounts = its TB row`
      );
    }

    // October excludes the cancelled sale.
    const oct = await read('get_profit_and_loss', {
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
    });
    const income = oct.income.accounts.find(
      (a: Any) => a.account === acc.income
    );
    t.equal(
      income.total,
      '1002.00',
      'October sales: 500 + 502, the cancelled 999 left out'
    );

    // Monthly over the fiscal year: each month = that month's TB.
    const fyEnd =
      company.fiscalYearStart === '2026-04-01' ? '2027-03-31' : '2026-12-31';
    const monthly = await read('get_profit_and_loss', {
      fromDate: company.fiscalYearStart,
      toDate: fyEnd,
      periodicity: 'monthly',
    });
    t.equal(monthly.periods.length, 12, 'twelve months');
    let all = true;
    for (const [i, p] of (monthly.periods as Any[]).entries()) {
      const tb = await read('get_trial_balance', {
        fromDate: p.fromDate,
        toDate: p.toDate,
      });
      all &&=
        monthly.netProfit.amounts[i] === s(tbNet(tb, ['Income', 'Expense']));
    }
    t.ok(all, 'every month = its trial balance');
    t.equal(
      monthly.periods[6].label,
      company.fiscalYearStart === '2026-04-01' ? '2026-10' : '2026-07',
      'periods are labelled by month'
    );
    for (const periodicity of ['quarterly', 'yearly']) {
      const other = await read('get_profit_and_loss', {
        fromDate: company.fiscalYearStart,
        toDate: fyEnd,
        periodicity,
      });
      t.equal(
        other.netProfit.total,
        monthly.netProfit.total,
        `${periodicity}: the same total (${other.periods.length} periods)`
      );
    }
  });

  test(`${company.label}: balance sheet: assets = liabilities + equity`, async (t) => {
    const fyStartOf = (date: string) => {
      const md = company.fiscalYearStart.slice(5);
      const same = `${date.slice(0, 4)}-${md}`;
      return same <= date ? same : `${Number(date.slice(0, 4)) - 1}-${md}`;
    };
    for (const date of [
      '2025-12-31',
      '2026-04-15',
      '2026-10-16',
      '2026-10-31',
      '2026-12-31',
    ]) {
      const bs = await read('get_balance_sheet', { date });
      const tb = await read('get_trial_balance', {
        fromDate: '2000-01-01',
        toDate: date,
      });
      const sum = (rootType: string, sign: 1 | -1) =>
        (tb.accounts as Any[])
          .filter((a) => a.rootType === rootType)
          .reduce(
            (x, a) =>
              sign === 1 ? x.add(closingNet(a)) : x.sub(closingNet(a)),
            m(0)
          );
      const assets = sum('Asset', 1);
      const liabilities = sum('Liability', -1);
      const equity = sum('Equity', -1);
      const profit = sum('Income', -1).add(sum('Expense', -1));

      t.equal(
        bs.periodStart,
        fyStartOf(date),
        `${date}: period starts ${bs.periodStart}`
      );
      t.ok(bs.balanced, `${date}: balanced`);
      t.equal(
        bs.totalAsset,
        bs.totalLiabilityAndEquity,
        `${date}: assets ${bs.totalAsset} = liabilities + equity`
      );
      t.deepEqual(
        [bs.totalAsset, bs.totalLiability, bs.equity.accountsTotal],
        [s(assets), s(liabilities), s(equity)],
        `${date}: totals = the TB's closing`
      );
      t.equal(
        s(m(bs.equity.profitBroughtForward).add(bs.equity.profitForPeriod)),
        s(profit),
        `${date}: profit carried in = TB income and expense to date (${s(
          profit
        )})`
      );
      t.equal(
        bs.totalLiabilityAndEquity,
        s(liabilities.add(equity).add(profit)),
        `${date}: liabilities + equity accounts + profit`
      );
      const pl = await read('get_profit_and_loss', {
        fromDate: bs.periodStart,
        toDate: date,
        periodicity: 'yearly',
      });
      t.equal(
        bs.equity.profitForPeriod,
        pl.netProfit.total,
        `${date}: the period's profit = the P&L`
      );
      const byAccount = new Map(
        (tb.accounts as Any[]).map((a) => [a.account, a])
      );
      const rows = [
        ...bs.asset.accounts.map((a: Any) => [a, 1]),
        ...bs.liability.accounts.map((a: Any) => [a, -1]),
        ...bs.equity.accounts.map((a: Any) => [a, -1]),
      ].filter(([a]) => !a.isGroup);
      t.ok(
        rows.every(([a, sign]) => {
          const net = closingNet(byAccount.get(a.account));
          return s(sign === 1 ? net : net.neg()) === a.balance;
        }),
        `${date}: each of ${rows.length} accounts = its TB closing`
      );
    }
    const prior = await read('get_balance_sheet', { date: '2026-10-31' });
    t.equal(
      prior.equity.profitBroughtForward,
      '300.00',
      'the prior-year sale is brought forward'
    );
    const custom = await read('get_balance_sheet', {
      date: '2026-10-31',
      periodStart: '2026-10-01',
    });
    t.deepEqual(
      [
        custom.totalLiabilityAndEquity,
        s(
          m(custom.equity.profitBroughtForward).add(
            custom.equity.profitForPeriod
          )
        ),
      ],
      [
        prior.totalLiabilityAndEquity,
        s(
          m(prior.equity.profitBroughtForward).add(prior.equity.profitForPeriod)
        ),
      ],
      'another periodStart splits the same profit'
    );
  });

  test(`${company.label}: general ledger totals = the trial balance`, async (t) => {
    for (const [from, to] of [
      ['2026-10-01', '2026-10-31'],
      ['2026-10-10', '2026-10-20'],
    ]) {
      const tb = await read('get_trial_balance', {
        fromDate: from,
        toDate: to,
      });
      const range = `${from}..${to}`;
      const gl = (input: Record<string, unknown>) =>
        read('get_general_ledger', {
          fromDate: from,
          toDate: to,
          limit: 5000,
          ...input,
        });
      const balanced = (g: Any) =>
        g.closingBalance ===
        s(m(g.openingBalance).add(g.totals.debit).sub(g.totals.credit));
      const runs = (g: Any) => {
        let b = m(g.openingBalance);
        return (g.lines as Any[]).every((l) => {
          b = b.add(l.debit).sub(l.credit);
          return s(b) === l.balance;
        });
      };

      const whole = await gl({});
      const live = await ledgerSums({}, from, to);
      t.deepEqual(
        [whole.totals, whole.openingBalance, whole.closingBalance, whole.count],
        [
          { debit: tb.totals.debit, credit: tb.totals.credit },
          '0.00',
          '0.00',
          live.count,
        ],
        `${range}: the whole ledger = the TB's movement (${whole.count} lines)`
      );
      t.ok(runs(whole), `${range}: running balance`);

      let accountsOk = true;
      for (const row of tb.accounts as Any[]) {
        const g = await gl({ account: row.account });
        accountsOk &&=
          g.totals.debit === row.debit &&
          g.totals.credit === row.credit &&
          g.openingBalance === s(m(row.openingDebit).sub(row.openingCredit)) &&
          g.closingBalance === s(closingNet(row)) &&
          balanced(g) &&
          runs(g);
        if (!accountsOk) {
          t.fail(
            `${range}: ${row.account}: ${JSON.stringify([
              g.totals,
              g.openingBalance,
              g.closingBalance,
              row,
            ])}`
          );
          break;
        }
      }
      t.ok(
        accountsOk,
        `${range}: each of ${tb.accounts.length} accounts = its TB row`
      );

      const roots = (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'rootType'],
        filters: { parentAccount: null } as never,
      })) as Any[];
      for (const root of roots) {
        const g = await gl({ account: root.name });
        const rows = (tb.accounts as Any[]).filter(
          (a) => a.rootType === root.rootType
        );
        t.deepEqual(
          g.totals,
          {
            debit: s(rows.reduce((x, a) => x.add(a.debit), m(0))),
            credit: s(rows.reduce((x, a) => x.add(a.credit), m(0))),
          },
          `${range}: group ${root.rootType} = its accounts in the TB`
        );
        t.ok(
          balanced(g),
          `${range}: group ${root.rootType}: opening + debits − credits = closing`
        );
      }

      for (const [label, input, filters] of [
        ['party', { party: 'Cedar Customer' }, { party: 'Cedar Customer' }],
        [
          'payments',
          { referenceType: 'Payment' },
          { referenceType: 'Payment' },
        ],
      ] as const) {
        const g = await gl(input);
        const inside = await ledgerSums(filters, from, to);
        const before = await ledgerSums(filters, null, addDay(from, -1));
        t.deepEqual(
          [g.totals, g.openingBalance, g.count],
          [
            { debit: s(inside.debit), credit: s(inside.credit) },
            s(before.net),
            inside.count,
          ],
          `${range}: ${label} = its live ledger rows`
        );
        t.ok(
          balanced(g) && runs(g),
          `${range}: ${label}: opening + debits − credits = closing`
        );
      }
    }

    const one = await read('get_general_ledger', {
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      referenceType: 'SalesInvoice',
      referenceName: docs.si1,
    });
    t.ok(
      one.count >= 2 && one.totals.debit === one.totals.credit,
      `one invoice: ${one.count} lines, debits = credits`
    );
    const cancelled = await read('get_general_ledger', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      referenceName: docs.si3,
    });
    t.equal(cancelled.count, 0, 'the cancelled invoice has no live lines');

    // Pages, put together, are the whole ledger.
    const full = await read('get_general_ledger', {
      fromDate: '2026-04-01',
      toDate: '2026-11-30',
      limit: 5000,
    });
    const pages: Any[] = [];
    let offset: number | null = 0;
    let carried = full.openingBalance;
    let chain = true;
    while (offset !== null) {
      const p: Any = await read('get_general_ledger', {
        fromDate: '2026-04-01',
        toDate: '2026-11-30',
        limit: 4,
        offset,
      });
      chain &&=
        p.broughtForward === carried && p.totals.debit === full.totals.debit;
      carried = p.carriedForward;
      pages.push(...p.lines);
      offset = p.nextOffset;
    }
    t.deepEqual(pages, full.lines, `pages of 4: the same ${full.count} lines`);
    t.ok(chain, 'each page brings forward what the last carried');
    t.equal(
      carried,
      full.closingBalance,
      'the last page carries the closing balance'
    );
  });

  test(`${company.label}: CSV columns`, async (t) => {
    const pl = await read('get_profit_and_loss', {
      fromDate: '2026-10-01',
      toDate: '2026-12-31',
      format: 'csv',
    });
    const plLines = (pl.csv as string).trimEnd().split('\n');
    t.equal(
      plLines[0],
      'section,account,label,parentAccount,level,isGroup,2026-10,2026-11,2026-12,total',
      'P&L header: fixed columns, one per period, total'
    );
    t.equal(
      plLines.length,
      pl.rowCount + 4,
      'header, accounts, three total rows'
    );
    t.equal(
      plLines.at(-1),
      `netProfit,Net Profit,Net Profit,,,,${pl.netProfit.amounts.join(',')},${
        pl.netProfit.total
      }`,
      'the last row is the net profit'
    );
    t.notOk('income' in pl, 'csv replaces the rows');

    const bs = await read('get_balance_sheet', {
      date: '2026-10-31',
      format: 'csv',
    });
    const bsLines = (bs.csv as string).trimEnd().split('\n');
    t.equal(
      bsLines[0],
      BALANCE_SHEET_CSV_COLUMNS.join(','),
      'balance sheet header'
    );
    t.equal(
      bsLines[0],
      'section,account,label,parentAccount,level,isGroup,balance',
      'pinned'
    );
    t.equal(
      bsLines.length,
      bs.rowCount + 7,
      'header, accounts, six total rows'
    );
    t.equal(
      bsLines.at(-1),
      `total,Total Liability and Equity,Total Liability and Equity,,,,${bs.totalLiabilityAndEquity}`,
      'the last row'
    );

    const gl = await read('get_general_ledger', {
      fromDate: '2026-10-01',
      toDate: '2026-10-31',
      limit: 3,
      format: 'csv',
    });
    const glLines = (gl.csv as string).trimEnd().split('\n');
    t.equal(
      glLines[0],
      GENERAL_LEDGER_CSV_COLUMNS.join(','),
      'general ledger header'
    );
    t.equal(
      glLines[0],
      'date,account,label,party,referenceType,referenceName,remark,debit,credit,balance',
      'pinned'
    );
    t.equal(glLines.length, 3 + 3, 'header, opening, 3 lines, carried forward');
    t.equal(
      glLines[1],
      `2026-10-01,Opening Balance,Opening Balance,,,,,,,${gl.openingBalance}`,
      'opening row'
    );
    t.equal(
      glLines.at(-1),
      `2026-10-31,Carried Forward,Carried Forward,,,,,,,${gl.carriedForward}`,
      'carried forward row'
    );
  });

  test(`${company.label}: comparative columns`, async (t) => {
    const fyEnd =
      company.fiscalYearStart === '2026-04-01' ? '2027-03-31' : '2026-12-31';
    const pl = (input: Record<string, unknown>) =>
      read('get_profit_and_loss', input);
    const zeros = (f: Any) =>
      [...f.comparative.amounts, f.comparative.total].every(
        (v: string) => v === '0.00'
      );

    // A comparison period with no data: October 2025, and September 2026.
    for (const [compare, from, to] of [
      ['previousYear', '2025-10-01', '2025-10-31'],
      ['previousPeriod', '2026-09-01', '2026-09-30'],
    ]) {
      const oct = await pl({
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        compare,
      });
      const plain = await pl({ fromDate: '2026-10-01', toDate: '2026-10-31' });
      t.deepEqual(
        [
          oct.comparative.fromDate,
          oct.comparative.toDate,
          oct.comparative.periods.map((p: Any) => p.label),
        ],
        [from, to, [from.slice(0, 7)]],
        `P&L ${compare}: compares ${from}..${to}`
      );
      t.ok(
        zeros(oct.netProfit) &&
          [...oct.income.accounts, ...oct.expense.accounts].every(zeros) &&
          zeros(oct.income.total) &&
          zeros(oct.expense.total),
        `P&L ${compare}: no data there, every comparative figure is 0`
      );
      const strip = (x: Any): Any =>
        Array.isArray(x)
          ? x.map(strip)
          : x && typeof x === 'object'
          ? Object.fromEntries(
              Object.entries(x)
                .filter(([key]) => key !== 'comparative')
                .map(([key, v]) => [key, strip(v)])
            )
          : x;
      t.deepEqual(
        strip(oct),
        strip(plain),
        `P&L ${compare}: the current figures are unchanged`
      );
    }

    // The previous period has data: November against October.
    const nov = await pl({
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      compare: 'previousPeriod',
    });
    const octOnly = await pl({ fromDate: '2026-10-01', toDate: '2026-10-31' });
    const novOnly = await pl({ fromDate: '2026-11-01', toDate: '2026-11-30' });
    t.deepEqual(
      [nov.netProfit.total, nov.netProfit.comparative.total],
      [novOnly.netProfit.total, octOnly.netProfit.total],
      `November ${nov.netProfit.total} against October ${octOnly.netProfit.total}`
    );
    const rows = [...nov.income.accounts, ...nov.expense.accounts];
    const totalOf = (r: Any, name: string) =>
      [...r.income.accounts, ...r.expense.accounts].find(
        (a: Any) => a.account === name
      )?.total ?? '0.00';
    t.ok(
      rows.length >=
        octOnly.income.accounts.length + octOnly.expense.accounts.length &&
        rows.every(
          (a: Any) =>
            a.total === totalOf(novOnly, a.account) &&
            a.comparative.total === totalOf(octOnly, a.account)
        ),
      `each of ${rows.length} accounts: November and October, in one tree`
    );

    // The previous fiscal year, by year: the prior-year sale.
    const fy = await pl({
      fromDate: company.fiscalYearStart,
      toDate: fyEnd,
      periodicity: 'yearly',
      compare: 'previousYear',
    });
    const priorTb = await read('get_trial_balance', {
      fromDate: fy.comparative.fromDate,
      toDate: fy.comparative.toDate,
    });
    t.deepEqual(
      [fy.netProfit.comparative.total, fy.netProfit.comparative.total],
      ['300.00', s(tbNet(priorTb, ['Income', 'Expense']))],
      `the previous fiscal year (${fy.comparative.fromDate}..${fy.comparative.toDate}): 300 = its TB`
    );

    // A part of a month: the same number of days just before.
    const part = await pl({
      fromDate: '2026-10-10',
      toDate: '2026-10-20',
      compare: 'previousPeriod',
    });
    t.deepEqual(
      [part.comparative.fromDate, part.comparative.toDate],
      ['2026-09-29', '2026-10-09'],
      '11 days: the 11 days before'
    );

    // CSV with the comparative columns.
    const csv = await pl({
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      compare: 'previousPeriod',
      format: 'csv',
    });
    const lines = (csv.csv as string).trimEnd().split('\n');
    t.equal(
      lines[0],
      'section,account,label,parentAccount,level,isGroup,2026-11,total,2026-10,comparativeTotal',
      'P&L CSV header with the comparison'
    );
    t.equal(
      lines.at(-1),
      `netProfit,Net Profit,Net Profit,,,,${novOnly.netProfit.total},${novOnly.netProfit.total},${octOnly.netProfit.total},${octOnly.netProfit.total}`,
      'the net profit row, current then comparative'
    );

    // Balance sheet at the previous period's end (the prior fiscal year's).
    const bs = await read('get_balance_sheet', {
      date: '2026-10-31',
      compare: 'previousPeriodEnd',
    });
    const priorEnd =
      company.fiscalYearStart === '2026-04-01' ? '2026-03-31' : '2025-12-31';
    const atPrior = await read('get_balance_sheet', { date: priorEnd });
    const atDate = await read('get_balance_sheet', { date: '2026-10-31' });
    t.deepEqual(
      [bs.comparative.date, bs.comparative.periodStart],
      [priorEnd, atPrior.periodStart],
      `the comparison is at ${priorEnd}, its own period from ${atPrior.periodStart}`
    );
    t.deepEqual(
      [
        bs.comparative.totalAsset,
        bs.comparative.totalLiability,
        bs.comparative.totalEquity,
        bs.comparative.totalLiabilityAndEquity,
        bs.comparative.balanced,
      ],
      [
        atPrior.totalAsset,
        atPrior.totalLiability,
        atPrior.totalEquity,
        atPrior.totalLiabilityAndEquity,
        true,
      ],
      `the comparative totals = the balance sheet at ${priorEnd} (${atPrior.totalAsset}), balanced`
    );
    t.deepEqual(
      bs.equity.comparative,
      {
        accountsTotal: atPrior.equity.accountsTotal,
        profitBroughtForward: atPrior.equity.profitBroughtForward,
        profitForPeriod: atPrior.equity.profitForPeriod,
        total: atPrior.equity.total,
      },
      'the comparative equity, profit split at its own period'
    );
    const balanceIn = (r: Any, name: string) =>
      [...r.asset.accounts, ...r.liability.accounts, ...r.equity.accounts].find(
        (a: Any) => a.account === name
      )?.balance ?? '0.00';
    const bsRows = [
      ...bs.asset.accounts,
      ...bs.liability.accounts,
      ...bs.equity.accounts,
    ];
    t.ok(
      bsRows.length > 3 &&
        bsRows.every(
          (a: Any) =>
            a.balance === balanceIn(atDate, a.account) &&
            a.comparativeBalance === balanceIn(atPrior, a.account)
        ),
      `each of ${bsRows.length} accounts: its balance at both dates`
    );
    t.deepEqual(
      [bs.totalAsset, bs.totalLiabilityAndEquity, bs.balanced],
      [atDate.totalAsset, atDate.totalLiabilityAndEquity, true],
      'the current column is unchanged'
    );

    // No data at the comparison date: a year earlier.
    const empty = await read('get_balance_sheet', {
      date: '2026-10-31',
      compare: 'sameDateLastYear',
    });
    t.deepEqual(
      [
        empty.comparative.date,
        empty.comparative.totalAsset,
        empty.comparative.totalLiabilityAndEquity,
        empty.comparative.balanced,
        empty.asset.total,
      ],
      ['2025-10-31', '0.00', '0.00', true, atDate.asset.total],
      'a year earlier there is nothing: every comparative total 0, balanced'
    );
    t.ok(
      [...empty.asset.accounts, ...empty.liability.accounts].every(
        (a: Any) => a.comparativeBalance === '0.00'
      ),
      'every comparative balance 0'
    );

    const mid = await read('get_balance_sheet', {
      date: '2026-10-31',
      compareDate: '2026-10-16',
    });
    const atMid = await read('get_balance_sheet', { date: '2026-10-16' });
    t.deepEqual(
      [
        mid.comparative.compare,
        mid.comparative.totalAsset,
        mid.comparative.balanced,
      ],
      ['date', atMid.totalAsset, true],
      'a given comparison date, mid-period'
    );

    const bsCsv = await read('get_balance_sheet', {
      date: '2026-10-31',
      compare: 'previousPeriodEnd',
      format: 'csv',
    });
    const bsLines = (bsCsv.csv as string).trimEnd().split('\n');
    t.equal(
      bsLines[0],
      'section,account,label,parentAccount,level,isGroup,balance,comparativeBalance',
      'balance sheet CSV header with the comparison'
    );
    t.equal(
      bsLines.at(-1),
      `total,Total Liability and Equity,Total Liability and Equity,,,,${atDate.totalLiabilityAndEquity},${atPrior.totalLiabilityAndEquity}`,
      'its last row, current then comparative'
    );
    t.equal(bsLines.length, bsCsv.rowCount + 7, 'the same rows');
  });

  test(`${company.label}: refusals`, async (t) => {
    const refused = async (tool: string, input: Record<string, unknown>) => {
      try {
        await read(tool, input);
      } catch (e) {
        if (e instanceof AgentToolError)
          return [e.code, (e.details as Any)?.field];
        throw e;
      }
      return ['accepted'];
    };
    t.deepEqual(
      await refused('get_profit_and_loss', {
        fromDate: '2026-10-31',
        toDate: '2026-10-01',
      }),
      ['VALIDATION_ERROR', 'toDate'],
      'P&L: toDate before fromDate'
    );
    t.deepEqual(
      await refused('get_profit_and_loss', {
        fromDate: '2000-01-01',
        toDate: '2026-12-31',
      }),
      ['VALIDATION_ERROR', 'periodicity'],
      'P&L: more than 120 months'
    );
    t.deepEqual(
      await refused('get_balance_sheet', {
        date: '2026-10-31',
        periodStart: '2026-11-01',
      }),
      ['VALIDATION_ERROR', 'date'],
      'balance sheet: periodStart after date'
    );
    t.deepEqual(
      await refused('get_general_ledger', {
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        account: 'No Such Account',
      }),
      ['NOT_FOUND', 'account'],
      'general ledger: an unknown account'
    );
    t.deepEqual(
      await refused('get_general_ledger', {
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        party: 'Nobody',
      }),
      ['NOT_FOUND', 'party'],
      'general ledger: an unknown party'
    );
    t.deepEqual(
      await refused('get_general_ledger', {
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        referenceType: 'SalesInvoice',
        referenceName: 'SINV-9999',
      }),
      ['NOT_FOUND', 'referenceName'],
      'general ledger: an unknown document'
    );
    t.deepEqual(
      await refused('get_profit_and_loss', {
        fromDate: '2025-01-01',
        toDate: '2026-12-31',
        compare: 'previousYear',
      }),
      ['VALIDATION_ERROR', 'compare'],
      'P&L: previousYear over two years overlaps'
    );
    t.deepEqual(
      await refused('get_balance_sheet', {
        date: '2026-10-31',
        compare: 'sameDateLastYear',
        compareDate: '2026-01-31',
      }),
      ['VALIDATION_ERROR', 'compareDate'],
      'balance sheet: compare and compareDate'
    );
    t.deepEqual(
      await refused('get_balance_sheet', {
        date: '2026-10-31',
        compareDate: '2026-10-31',
      }),
      ['VALIDATION_ERROR', 'compareDate'],
      'balance sheet: a comparison date not before date'
    );
  });

  test(`cleanup: ${company.label}`, async () => {
    await fyo.close();
  });
}

function addDay(date: string, days: number) {
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

test('comparison periods: dates', (t) => {
  t.deepEqual(
    [
      comparisonRange('2026-10-01', '2026-10-31', 'previousYear'),
      comparisonRange('2024-02-01', '2024-02-29', 'previousYear'),
      comparisonRange('2026-01-01', '2026-03-31', 'previousPeriod'),
      comparisonRange('2026-03-01', '2026-03-31', 'previousPeriod'),
      comparisonRange('2026-03-15', '2026-03-28', 'previousPeriod'),
    ],
    [
      { fromDate: '2025-10-01', toDate: '2025-10-31' },
      { fromDate: '2023-02-01', toDate: '2023-02-28' },
      { fromDate: '2025-10-01', toDate: '2025-12-31' },
      { fromDate: '2026-02-01', toDate: '2026-02-28' },
      { fromDate: '2026-03-01', toDate: '2026-03-14' },
    ],
    'a year earlier keeps month ends; a previous period of whole months is whole months'
  );
  t.end();
});
