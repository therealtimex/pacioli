/**
 * get_cash_flow_statement (#28), get_changes_in_equity (#29) and
 * set_statement_classification, on synthetic companies: the United States
 * (Standard chart, USD), India (fiscal year from April; capital is under
 * Liabilities) and Vietnam (TT133, VND). Each books, through the agent tools
 * and approved batches, a prior-year sale and capital, then a year with an
 * owner contribution, a loan and a repayment with interest, a fixed asset,
 * sales and purchases (one of each left open, one sale cancelled), payments
 * both ways, a EUR bank account (two rates, then a year-end revaluation),
 * depreciation as a journal entry and, for the US, a dividend. Then a
 * closing journal entry made by hand at the year end, and a month after it.
 * A fourth company is a sole proprietor with draws, an expense the owner
 * paid, and an account no rule classifies.
 *
 * Cash flow, against the ledger and the other statements:
 * - opening cash + net change = closing cash, and closing (opening) cash =
 *   the balance sheet's cash and bank accounts at the end (the day before);
 * - net profit = get_profit_and_loss;
 * - every balance-sheet account's movement in the period (from the ledger's
 *   live rows) lands in exactly one line or in unclassified, with its
 *   amount; no account of these companies is unclassified (listed if any);
 * - the months add up to the year; a comparative equals its own run;
 * - the same before and after the closing entry.
 * Changes in equity:
 * - each column's opening and closing = the balance sheet's figures for its
 *   accounts at the day before fromDate and at toDate; the profit not yet
 *   closed = its profit brought forward + profit for the period;
 * - profit = get_profit_and_loss before the close, and the year's profit
 *   after it too (the closing entry shows as profit closed);
 * - opening + movements = closing.
 * The CSV columns are pinned.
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
  CASH_FLOW_CSV_COLUMNS,
  CHANGES_IN_EQUITY_CSV_COLUMNS,
} from '../tools/cashFlowEquity';
import { VN_SUB_ACCOUNTS } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-cashflow-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface Accounts {
  receivable: string;
  payable: string;
  income: string;
  expense: string;
  cash: string;
  capital: string;
  retained: string;
  /** TT133's 911: the year closes through it. */
  summary: string | null;
  dividends: string | null;
  loan: string;
  fixedAsset: string;
  accumulated: string;
  depreciation: string;
  interest: string;
  otherIncome: string;
  fees: string;
  gain: string;
  loss: string;
  revaluation: string | null;
  eurBank: string;
}

interface Company {
  label: string;
  fiscalYearStart: string;
  fiscalYearEnd: string;
  tax: string | null;
  /** Company currency per EUR: receipt, fee, year-end revaluation. */
  rates: [string, string, string];
  setup(fyo: Fyo): Promise<Accounts>;
}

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

async function genericSetup(
  fyo: Fyo,
  country: string,
  fiscalYearStart: string
): Promise<Accounts> {
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Cash Flow ${country} Co`,
    fiscalYearStart,
  });
  await setupInstance(':memory:', options, fyo);
  const bankParent = (await fyo.getValue(
    'Account',
    'Bank',
    'parentAccount'
  )) as string;
  const india = country === 'India';
  return {
    receivable: 'Debtors',
    payable: 'Creditors',
    income: 'Sales',
    expense: 'Cost of Goods Sold',
    cash: 'Cash',
    capital: india ? 'Shareholders Funds' : 'Capital Stock',
    retained: india ? 'Reserves and Surplus' : 'Retained Earnings',
    summary: null,
    dividends: india ? null : 'Dividends Paid',
    loan: 'Secured Loans',
    fixedAsset: 'Office Equipments',
    accumulated: india
      ? 'Accumulated Depreciations'
      : 'Accumulated Depreciation',
    depreciation: 'Depreciation',
    interest: await newAccount(fyo, 'Interest Expense', 'Indirect Expenses'),
    otherIncome: await newAccount(fyo, 'Sundry Receipts', 'Indirect Income'),
    fees: await newAccount(fyo, 'Bank Fees', 'Indirect Expenses'),
    gain: await newAccount(fyo, 'Exchange Gain', 'Indirect Income'),
    loss: await newAccount(fyo, 'Exchange Loss', 'Indirect Expenses'),
    revaluation: await newAccount(
      fyo,
      'Exchange Revaluation',
      india ? 'Current Liabilities' : 'Equity'
    ),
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
    fiscalYearEnd: '2026-12-31',
    tax: null,
    rates: ['1.08', '1.10', '1.12'],
    setup: (fyo) => genericSetup(fyo, 'United States', '2026-01-01'),
  },
  {
    label: 'India',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
    tax: 'GST-18',
    rates: ['90', '91.5', '92.25'],
    setup: (fyo) => genericSetup(fyo, 'India', '2026-04-01'),
  },
  {
    label: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    tax: null,
    rates: ['27000', '27400', '27750'],
    async setup(fyo) {
      const options = await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty TNHH Lưu Chuyển Thử',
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
        ['635-06', '635', 'Chi phí lãi vay (thử nghiệm)'],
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
        retained: code('4212'),
        summary: code('911'),
        dividends: null,
        loan: code('3411'),
        fixedAsset: code('2111'),
        accumulated: code('2141'),
        depreciation: code('64224'),
        interest: code('635-06'),
        otherIncome: code('5113-05'),
        fees: code('64227'),
        gain: code('515-05'),
        loss: code('635-05'),
        revaluation: null,
        eurBank: code('1122-07'),
      };
    },
  },
];

/* ------------------------------------------------------------------ */

function harness(fyo: Fyo, prefix: string) {
  const who = { agentId: 'cashflow-agent', reason: 'cash flow test' };
  let seq = 0;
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
      ...who,
      ...input,
    });
  const post = async (documents: { schemaName: string; name: string }[]) => {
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
  };
  const je = async (date: string, ref: string, lines: Any[]) => {
    const name = (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
    await post([{ schemaName: 'JournalEntry', name }]);
    return name;
  };
  const m = (v: string | number) => fyo.pesa(String(v));
  const s = (v: Any) => moneyToString(v);

  /** Live ledger rows, as calendar days. */
  async function ledger() {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: [
        'account',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: { reverted: false },
    })) as Any[];
    return rows.map((r) => ({ ...r, day: ledgerDateToISO(r.date)! }));
  }

  /** Each account's credit − debit over from..to, leaving out some entries. */
  async function movements(
    from: string,
    to: string,
    leaveOut: Set<string> = new Set()
  ) {
    const out = new Map<string, Any>();
    for (const r of await ledger()) {
      if (r.day < from || r.day > to) continue;
      if (r.referenceType === 'JournalEntry' && leaveOut.has(r.referenceName))
        continue;
      out.set(
        r.account,
        (out.get(r.account) ?? m(0)).add(r.credit).sub(r.debit)
      );
    }
    return out;
  }

  return { read, write, post, je, m, s, ledger, movements };
}

const dayBefore = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const dayAfter = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/* ------------------------------------------------------------------ */

for (const company of COMPANIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, `cf-${company.label.slice(0, 2)}`);
  const { read, write, post, je, m, s } = h;
  const P = {
    fromDate: company.fiscalYearStart,
    toDate: company.fiscalYearEnd,
  };
  let acc: Accounts;
  const docs: Record<string, string> = {};
  /** The year's figures before the closing entry. */
  let before: { cf: Any; ce: Any; pl: Any };

  const line = (item: string, quantity: number, rate: string) => ({
    item,
    quantity,
    rate,
    tax: company.tax,
  });
  const invoice = async (
    tool: string,
    date: string,
    party: string,
    q: number,
    rate: string
  ) =>
    (
      await write(tool, {
        date,
        party,
        ...(tool === 'create_draft_sales_invoice'
          ? { receivableAccount: acc.receivable }
          : { payableAccount: acc.payable }),
        items: [line('Flow Widget', q, rate)],
      })
    ).name as string;

  /** Cash and bank leaves in a balance sheet, summed. */
  const bsCash = (bs: Any) =>
    (bs.asset.accounts as Any[])
      .filter(
        (a) => !a.isGroup && ['Cash', 'Bank'].includes(a.accountType ?? '')
      )
      .reduce((x, a) => x.add(a.balance), m(0));

  /** Every check on the cash flow statement for a period. */
  async function checkCashFlow(
    t: test.Test,
    from: string,
    to: string,
    leaveOut: Set<string>
  ) {
    const cf = await read('get_cash_flow_statement', {
      fromDate: from,
      toDate: to,
      periodicity: 'yearly',
    });
    const tag = `${from}..${to}`;
    t.ok(cf.reconciles, `${tag}: reconciles`);
    t.equal(
      s(m(cf.openingCash.total).add(cf.netChange.total)),
      cf.closingCash.total,
      `${tag}: opening ${cf.openingCash.total} + change ${cf.netChange.total} = closing ${cf.closingCash.total}`
    );
    const bsEnd = await read('get_balance_sheet', { date: to });
    const bsStart = await read('get_balance_sheet', { date: dayBefore(from) });
    t.equal(
      cf.closingCash.total,
      s(bsCash(bsEnd)),
      `${tag}: closing cash = the balance sheet's cash and bank`
    );
    t.equal(
      cf.openingCash.total,
      s(bsCash(bsStart)),
      `${tag}: opening cash = the balance sheet's cash and bank the day before`
    );
    t.equal(
      s(m(cf.netCashFromActivities.total).add(cf.exchangeEffect.total)),
      cf.netChange.total,
      `${tag}: activities + exchange effect = net change`
    );
    const lineSum = (lines: Any[]) =>
      lines.reduce((x: Any, l: Any) => x.add(l.total), m(0));
    t.equal(
      s(
        m(cf.operating.netProfit.total)
          .add(lineSum(cf.operating.adjustments))
          .add(lineSum(cf.operating.workingCapital))
      ),
      cf.operating.total.total,
      `${tag}: operating = net profit + adjustments + working capital`
    );

    // Every balance-sheet movement lands in exactly one place.
    const placed = new Map<string, Any[]>();
    const put = (where: string, a: Any) =>
      placed.set(a.account, [
        ...(placed.get(a.account) ?? []),
        [where, a.total],
      ]);
    for (const [sec, lines] of [
      [
        'operating',
        [...cf.operating.adjustments, ...cf.operating.workingCapital],
      ],
      ['investing', cf.investing.lines],
      ['financing', cf.financing.lines],
    ] as const) {
      for (const l of lines as Any[]) {
        t.equal(
          s(l.accounts.reduce((x: Any, a: Any) => x.add(a.total), m(0))),
          ['unrealisedExchangeOnCash', 'realisedExchangeOnCash'].includes(
            l.line
          )
            ? '0.00'
            : l.total,
          `${tag}: ${sec}/${l.line} = its accounts`
        );
        for (const a of l.accounts) put(`${sec}/${l.line}`, a);
      }
    }
    for (const a of cf.unclassified.accounts) put('unclassified', a);
    const cashAccounts = new Set(cf.basis.cashAccounts as string[]);
    const roots = new Map(
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name', 'rootType'],
        })) as Any[]
      ).map((a) => [a.name, a.rootType])
    );
    const moved = await h.movements(from, to, leaveOut);
    const missing: string[] = [];
    let checked = 0;
    for (const [account, net] of moved) {
      const root = roots.get(account);
      if (root === 'Income' || root === 'Expense') continue;
      if (cashAccounts.has(account)) {
        t.notOk(placed.has(account), `${tag}: cash ${account} is not a line`);
        continue;
      }
      if (net.isZero()) continue;
      const at = placed.get(account) ?? [];
      if (at.length !== 1) missing.push(`${account} (${at.length})`);
      else if (at[0][1] !== s(net)) {
        missing.push(`${account} ${at[0][1]} ≠ ${s(net)}`);
      }
      checked++;
    }
    t.deepEqual(
      missing,
      [],
      `${tag}: each of ${checked} balance-sheet movements is in exactly one line, with its amount`
    );
    t.deepEqual(
      cf.unclassified.accounts.map((a: Any) => a.account),
      [],
      `${tag}: no movement is unclassified`
    );
    t.equal(
      s([...placed.values()].reduce((x, at) => x.add(at[0][1]), m(0))),
      s(
        [...moved]
          .filter(([a]) => !cashAccounts.has(a))
          .filter(([a]) => !['Income', 'Expense'].includes(roots.get(a)))
          .reduce((x, [, v]) => x.add(v), m(0))
      ),
      `${tag}: the lines add up to the balance-sheet movements`
    );
    return cf;
  }

  /** Every check on the statement of changes in equity for a period. */
  async function checkEquity(t: test.Test, from: string, to: string) {
    const ce = await read('get_changes_in_equity', {
      fromDate: from,
      toDate: to,
    });
    const tag = `${from}..${to}`;
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    const cols = ce.columns.map((c: Any) => c.key) as string[];
    const movementsRows = [
      'profit',
      'contributions',
      'distributions',
      'other',
      'profitClosed',
    ];
    for (const c of [...cols, 'total']) {
      const pick = (r: string) =>
        c === 'total' ? row(r).total : row(r).amounts[c];
      t.equal(
        s(movementsRows.reduce((x, r) => x.add(pick(r)), m(pick('opening')))),
        pick('closing'),
        `${tag}: ${c}: opening + movements = closing`
      );
    }
    const byComponent = new Map<string, string[]>();
    for (const a of ce.basis.accounts as Any[]) {
      byComponent.set(a.component, [
        ...(byComponent.get(a.component) ?? []),
        a.account,
      ]);
    }
    for (const [which, date] of [
      ['opening', dayBefore(from)],
      ['closing', to],
    ] as const) {
      const bs = await read('get_balance_sheet', { date });
      const balance = new Map<string, Any>();
      for (const sec of ['asset', 'liability', 'equity'] as const) {
        for (const a of bs[sec].accounts as Any[]) {
          if (a.isGroup) continue;
          balance.set(
            a.account,
            sec === 'asset' ? m(a.balance).neg() : m(a.balance)
          );
        }
      }
      for (const c of cols) {
        const expected =
          c === 'unclosedProfit'
            ? m(bs.equity.profitBroughtForward).add(bs.equity.profitForPeriod)
            : (byComponent.get(c) ?? []).reduce(
                (x, a) => x.add(balance.get(a) ?? 0),
                m(0)
              );
        t.equal(
          row(which).amounts[c],
          s(expected),
          `${tag}: ${which} ${c} ${
            row(which).amounts[c]
          } = the balance sheet at ${date}`
        );
      }
      if (company.label !== 'India') {
        t.equal(
          row(which).total,
          bs.equity.total,
          `${tag}: ${which} total = the balance sheet's equity at ${date}`
        );
      }
    }
    return ce;
  }

  test(`${company.label}: a year of books`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    acc = await company.setup(fyo);
    await write('update_accounting_settings', {
      exchangeGainAccount: acc.gain,
      exchangeLossAccount: acc.loss,
      ...(acc.revaluation
        ? { exchangeRevaluationAccount: acc.revaluation }
        : {}),
    });
    for (const [name, role] of [
      ['Alder Customer', 'Customer'],
      ['Rowan Customer', 'Customer'],
      ['Hazel Supplier', 'Supplier'],
    ]) {
      await write('create_party', { name, role });
    }
    await write('create_item', {
      name: 'Flow Widget',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: acc.income,
      expenseAccount: acc.expense,
      tax: company.tax,
    });

    // The prior year: a sale and the first capital.
    await je('2025-12-20', 'PRIOR-1', [
      { account: acc.cash, debit: '300' },
      { account: acc.income, credit: '300' },
    ]);
    await je('2025-12-21', 'CAP-1', [
      { account: acc.cash, debit: '10000' },
      { account: acc.capital, credit: '10000' },
    ]);

    // The year.
    docs.contribution = await je('2026-04-15', 'CAP-2', [
      { account: acc.cash, debit: '5000' },
      { account: acc.capital, credit: '5000' },
    ]);
    docs.loan = await je('2026-04-20', 'LOAN-1', [
      { account: acc.cash, debit: '8000' },
      { account: acc.loan, credit: '8000' },
    ]);
    docs.asset = await je('2026-05-02', 'FA-1', [
      { account: acc.fixedAsset, debit: '3600' },
      { account: acc.cash, credit: '3600' },
    ]);
    docs.si1 = await invoice(
      'create_draft_sales_invoice',
      '2026-06-10',
      'Alder Customer',
      2,
      '250.00'
    );
    docs.si2 = await invoice(
      'create_draft_sales_invoice',
      '2026-06-11',
      'Rowan Customer',
      4,
      '125.50'
    );
    docs.si3 = await invoice(
      'create_draft_sales_invoice',
      '2026-06-11',
      'Alder Customer',
      1,
      '999.00'
    );
    docs.pi1 = await invoice(
      'create_draft_purchase_invoice',
      '2026-06-12',
      'Hazel Supplier',
      3,
      '80.00'
    );
    docs.pi2 = await invoice(
      'create_draft_purchase_invoice',
      '2026-06-13',
      'Hazel Supplier',
      1,
      '45.25'
    );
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

    const outstanding = async (schemaName: string, name: string) =>
      s(await fyo.getValue(schemaName, name, 'outstandingAmount'));
    const pay1 = (
      await write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: docs.si1,
        amount: await outstanding('SalesInvoice', docs.si1),
        date: '2026-06-20',
        cashAccount: acc.cash,
        paymentMethod: 'Cash',
      })
    ).payment.name;
    const pay2 = (
      await write('create_draft_payment', {
        invoiceType: 'PurchaseInvoice',
        invoice: docs.pi1,
        amount: await outstanding('PurchaseInvoice', docs.pi1),
        date: '2026-06-22',
        cashAccount: acc.cash,
        paymentMethod: 'Cash',
      })
    ).payment.name;
    await post([
      { schemaName: 'Payment', name: pay1 },
      { schemaName: 'Payment', name: pay2 },
    ]);

    // A EUR bank account: in at one rate, a fee out at another.
    const statement = await write('import_bank_statement', {
      account: acc.eurBank,
      content:
        'date,amount,description,reference\n' +
        '2026-07-12,500.00,EUR receipt,EUR-IN-1\n' +
        '2026-07-28,-20.00,EUR bank fee,EUR-FEE-1\n',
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
      await post([{ schemaName: 'JournalEntry', name: d.draft.name }]);
      if (i === 1) docs.fee = d.draft.name;
    }

    docs.repay = await je('2026-10-01', 'LOAN-2', [
      { account: acc.loan, debit: '1000' },
      { account: acc.interest, debit: '50' },
      { account: acc.cash, credit: '1050' },
    ]);
    if (acc.dividends) {
      docs.dividend = await je('2026-11-30', 'DIV-1', [
        { account: acc.dividends, debit: '700' },
        { account: acc.cash, credit: '700' },
      ]);
    }
    docs.depreciation = await je('2026-12-31', 'DEP-1', [
      { account: acc.depreciation, debit: '600' },
      { account: acc.accumulated, credit: '600' },
    ]);
    const reval = await write('create_draft_revaluation', {
      date: '2026-12-31',
      rates: [{ currency: 'EUR', rate: company.rates[2] }],
    });
    docs.revaluation = reval.journalEntry.name;
    await post([{ schemaName: 'JournalEntry', name: docs.revaluation }]);

    const tb = await read('get_trial_balance', {
      fromDate: '2025-01-01',
      toDate: '2027-12-31',
    });
    t.ok(tb.balanced, 'the trial balance balances');
  });

  test(`${company.label}: cash flow for the year`, async (t) => {
    const cf = await checkCashFlow(t, P.fromDate, P.toDate, new Set());
    const pl = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
    });
    t.equal(
      cf.operating.netProfit.total,
      pl.netProfit.total,
      `net profit ${cf.operating.netProfit.total} = get_profit_and_loss`
    );
    const lineTotal = (lines: Any[], key: string) =>
      lines.find((l) => l.line === key)?.total ?? null;
    t.equal(
      lineTotal(cf.operating.adjustments, 'depreciation'),
      s(m(600)),
      'depreciation is added back'
    );
    t.equal(
      lineTotal(cf.investing.lines, 'fixedAssets'),
      s(m(-3600)),
      'the fixed asset bought'
    );
    t.equal(
      lineTotal(cf.financing.lines, 'borrowings'),
      s(m(7000)),
      'the loan less its repayment'
    );
    t.equal(
      lineTotal(cf.financing.lines, 'ownerContributions'),
      s(m(5000)),
      'the owner contribution'
    );
    if (acc.dividends) {
      t.equal(
        lineTotal(cf.financing.lines, 'distributions'),
        s(m(-700)),
        'the dividend paid'
      );
    }
    // The revaluation's difference on the EUR bank: out of operating, into
    // the exchange effect.
    const reval = await read('get_general_ledger', {
      fromDate: '2026-12-31',
      toDate: '2026-12-31',
      referenceName: docs.revaluation,
      account: acc.eurBank,
    });
    const onCash = m(reval.totals.debit).sub(reval.totals.credit);
    t.notOk(
      onCash.isZero(),
      `the revaluation moves the EUR bank (${s(onCash)})`
    );
    t.equal(
      lineTotal(cf.operating.adjustments, 'unrealisedExchangeOnCash'),
      s(onCash.neg()),
      'and taken out of operating'
    );
    // Lead r98: the fee paid out of the EUR bank at a rate other than its
    // book rate realises a difference on cash itself (EUR 20 at the fee's
    // rate less the book value posted): out of operating, into the exchange
    // effect too (IAS 7 ¶28).
    const fee = await read('get_general_ledger', {
      fromDate: '2026-07-28',
      toDate: '2026-07-28',
      referenceName: docs.fee,
      account: acc.eurBank,
    });
    const feeRealised = m(20)
      .mul(company.rates[1])
      .sub(m(fee.totals.credit).sub(fee.totals.debit));
    t.notOk(
      feeRealised.isZero(),
      `the fee realises a difference on the EUR bank (${s(feeRealised)})`
    );
    t.equal(
      lineTotal(cf.operating.adjustments, 'realisedExchangeOnCash'),
      s(feeRealised.neg()),
      'taken out of operating'
    );
    t.equal(
      cf.exchangeEffect.total,
      s(onCash.add(feeRealised)),
      'the exchange effect is the revaluation and the fee’s realised difference'
    );
    t.deepEqual(
      cf.basis.revaluationEntries,
      [docs.revaluation],
      'the revaluation is named'
    );
    t.deepEqual(cf.basis.closingEntries, [], 'no closing entries yet');
    t.deepEqual(
      cf.basis.unclassified.filter((a: string) =>
        [acc.loan, acc.fixedAsset, acc.accumulated, acc.capital].includes(a)
      ),
      [],
      'the accounts used are classified'
    );
    t.comment(
      `accounts with no classification in this chart (no movement): ${
        (cf.basis.unclassified as string[]).join(', ') || 'none'
      }`
    );
    t.ok(cf.basis.cashAccounts.includes(acc.eurBank), 'the EUR bank is cash');

    // Months add up to the year; quarters too.
    for (const periodicity of ['monthly', 'quarterly'] as const) {
      const by = await read('get_cash_flow_statement', { ...P, periodicity });
      t.ok(by.reconciles, `${periodicity}: reconciles in every period`);
      for (const k of [
        'netChange',
        'exchangeEffect',
        'netCashFromActivities',
      ] as const) {
        t.equal(
          by[k].total,
          cf[k].total,
          `${periodicity}: ${k} total = the year's`
        );
        t.equal(
          s(by[k].amounts.reduce((x: Any, v: string) => x.add(v), m(0))),
          by[k].total,
          `${periodicity}: ${k} periods add up`
        );
      }
      t.equal(
        by.openingCash.amounts[0],
        cf.openingCash.total,
        `${periodicity}: first opening`
      );
      t.equal(
        by.closingCash.amounts[by.closingCash.amounts.length - 1],
        cf.closingCash.total,
        `${periodicity}: last closing`
      );
      for (let i = 1; i < by.periods.length; i++) {
        if (by.openingCash.amounts[i] !== by.closingCash.amounts[i - 1]) {
          t.fail(`${periodicity}: period ${i} opens where ${i - 1} closed`);
        }
      }
    }

    // A comparative equals its own run.
    const cmp = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
      compare: 'previousYear',
    });
    const own = await read('get_cash_flow_statement', {
      fromDate: cmp.comparative.fromDate,
      toDate: cmp.comparative.toDate,
      periodicity: 'yearly',
    });
    for (const k of [
      'netChange',
      'openingCash',
      'closingCash',
      'netCashFromActivities',
    ] as const) {
      t.equal(
        cmp[k].comparative.total,
        own[k].total,
        `previousYear: ${k} = its own run`
      );
      t.equal(
        cmp[k].total,
        cf[k].total,
        `previousYear: current ${k} unchanged`
      );
    }
    t.equal(
      cmp.operating.netProfit.comparative.total,
      own.operating.netProfit.total,
      'previousYear: comparative profit'
    );
    before = { cf, ce: null, pl };
  });

  test(`${company.label}: changes in equity for the year`, async (t) => {
    const ce = await checkEquity(t, P.fromDate, P.toDate);
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.equal(
      row('profit').total,
      before.pl.netProfit.total,
      'profit = get_profit_and_loss'
    );
    t.equal(
      row('profit').amounts.unclosedProfit,
      before.pl.netProfit.total,
      'the profit sits in the profit not yet closed'
    );
    t.equal(
      row('contributions').amounts.capital,
      s(m(5000)),
      'the contribution, in capital'
    );
    t.equal(
      row('distributions').total,
      s(m(acc.dividends ? -700 : 0)),
      'draws and dividends'
    );
    t.equal(row('profitClosed').total, '0.00', 'nothing closed yet');
    t.deepEqual(ce.closingEntries, [], 'no closing entries');
    t.equal(
      row('opening').amounts.unclosedProfit,
      s(m(300)),
      'the prior year sale is profit not yet closed'
    );
    t.ok(
      ce.columns.some((c: Any) => c.key === 'retainedEarnings'),
      'a retained earnings column'
    );
    const capital = ce.basis.accounts.find(
      (a: Any) => a.account === acc.capital
    );
    t.deepEqual(
      [capital.component, capital.movement, capital.source],
      ['capital', 'contributions', 'chart'],
      'capital is classified by the chart'
    );

    const cmp = await read('get_changes_in_equity', {
      ...P,
      compare: 'previousYear',
    });
    const own = await read('get_changes_in_equity', {
      fromDate: cmp.comparative.fromDate,
      toDate: cmp.comparative.toDate,
    });
    t.deepEqual(
      cmp.comparative.rows,
      own.rows,
      'previousYear: the comparative = its own run'
    );
    t.deepEqual(
      cmp.rows,
      ce.rows,
      'previousYear: the current period unchanged'
    );
    before.ce = ce;
  });

  test(`${company.label}: a closing entry made by hand`, async (t) => {
    const tb = await read('get_trial_balance', P);
    /** Lines reversing these accounts' movement, and their net (credit − debit). */
    const reversing = (rootTypes: string[]) => {
      const lines: Any[] = [];
      let net = m(0);
      for (const a of tb.accounts as Any[]) {
        if (!rootTypes.includes(a.rootType)) continue;
        const n = m(a.debit).sub(a.credit);
        if (n.isZero()) continue;
        net = net.sub(n);
        lines.push(
          n.isPositive()
            ? { account: a.account, credit: s(n) }
            : { account: a.account, debit: s(n.neg()) }
        );
      }
      return { lines, net };
    };
    const to = (account: string, amount: Any) =>
      amount.isPositive()
        ? { account, credit: s(amount) }
        : { account, debit: s(amount.neg()) };
    const all = reversing(['Income', 'Expense']);
    const profit = all.net;
    t.equal(
      s(profit),
      before.pl.netProfit.total,
      "the closing moves the year's profit"
    );
    const closing: string[] = [];
    if (acc.summary) {
      // TT133: income to 911, 911 to expenses, then 911's balance to 4212.
      const income = reversing(['Income']);
      const expense = reversing(['Expense']);
      closing.push(
        await je(P.toDate, 'CLOSE-911-IN', [
          ...income.lines,
          to(acc.summary, income.net),
        ]),
        await je(P.toDate, 'CLOSE-911-EX', [
          ...expense.lines,
          to(acc.summary, expense.net),
        ]),
        await je(P.toDate, 'CLOSE-911-4212', [
          to(acc.summary, profit.neg()),
          to(acc.retained, profit),
        ])
      );
    } else {
      closing.push(
        // The textbook close in one entry: revenues, expenses and, for the
        // US, the dividends paid, to retained earnings.
        await je(P.toDate, 'CLOSE-1', [
          ...all.lines,
          ...(acc.dividends ? [{ account: acc.dividends, credit: '700' }] : []),
          to(acc.retained, acc.dividends ? profit.sub(700) : profit),
        ])
      );
    }
    const closingSet = new Set(closing);
    // And a month after it.
    const after = dayAfter(P.toDate);
    docs.afterSale = await je(`${after.slice(0, 8)}10`, 'AFTER-1', [
      { account: acc.cash, debit: '80' },
      { account: acc.otherIncome, credit: '80' },
    ]);

    const pl = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
    });
    // #49: one close rule; the P&L leaves the hand-made close out as the
    // cash flow and the equity statement do (it netted it before #49).
    t.equal(
      pl.netProfit.total,
      before.pl.netProfit.total,
      `the profit and loss leaves the hand-made close out (${pl.netProfit.total})`
    );
    const withClose = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
      includeClosingEntries: true,
    });
    t.equal(
      s(m(withClose.netProfit.total).add(profit)),
      before.pl.netProfit.total,
      'includeClosingEntries: it nets the close'
    );

    // Cash flow: the same as before the close.
    const cf = await checkCashFlow(t, P.fromDate, P.toDate, closingSet);
    for (const k of [
      'netChange',
      'netCashFromActivities',
      'closingCash',
    ] as const) {
      t.equal(
        cf[k].total,
        before.cf[k].total,
        `after the close: ${k} unchanged`
      );
    }
    t.equal(
      cf.operating.netProfit.total,
      before.pl.netProfit.total,
      "after the close: net profit is still the year's"
    );
    t.deepEqual(
      cf.basis.closingEntries.map((e: Any) => [e.name, e.recognisedBy]),
      closing.map((name) => [name, 'accounts']),
      `the closing entries are recognised (${closing.length})`
    );
    if (acc.dividends) {
      t.equal(
        cf.financing.lines.find((l: Any) => l.line === 'distributions')?.total,
        s(m(-700)),
        'a compound close (dividends closed too): the dividend stays in financing'
      );
    }

    // Changes in equity: the profit, then closed into retained earnings.
    const ce = await checkEquity(t, P.fromDate, P.toDate);
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.equal(
      row('profit').total,
      before.pl.netProfit.total,
      "profit = the year's profit"
    );
    t.equal(
      row('distributions').total,
      s(m(acc.dividends ? -700 : 0)),
      'after the close: draws and dividends unchanged'
    );
    t.equal(
      row('profitClosed').amounts.unclosedProfit,
      s(profit.neg()),
      'closed out of the profit not yet closed'
    );
    t.equal(
      row('profitClosed').amounts.retainedEarnings,
      s(profit),
      'into retained earnings'
    );
    t.equal(row('profitClosed').total, '0.00', 'a transfer within equity');
    t.equal(
      row('closing').total,
      before.ce.rows.find((x: Any) => x.row === 'closing').total,
      'total equity unchanged by the close'
    );
    t.equal(
      row('closing').amounts.unclosedProfit,
      s(m(300)),
      'only the prior year stays unclosed'
    );

    // The year up to the day before the close: nothing closed.
    const early = await checkEquity(t, P.fromDate, dayBefore(P.toDate));
    t.equal(
      early.rows.find((x: Any) => x.row === 'profitClosed').total,
      '0.00',
      'before the closing date: nothing closed'
    );

    // The month after: opening retained earnings hold the year's profit.
    const next = {
      fromDate: after,
      toDate: new Date(
        Date.UTC(Number(after.slice(0, 4)), Number(after.slice(5, 7)), 0)
      )
        .toISOString()
        .slice(0, 10),
    };
    const ceNext = await checkEquity(t, next.fromDate, next.toDate);
    const rowN = (r: string) => ceNext.rows.find((x: Any) => x.row === r);
    t.equal(rowN('profit').total, s(m(80)), 'the month after: its profit');
    t.equal(
      rowN('opening').amounts.unclosedProfit,
      s(m(300)),
      'the month after: only the prior year opens unclosed'
    );
    const cfNext = await checkCashFlow(
      t,
      next.fromDate,
      next.toDate,
      new Set()
    );
    t.equal(cfNext.netChange.total, s(m(80)), 'the month after: its cash');
  });

  test(`${company.label}: CSV`, async (t) => {
    const cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
      compare: 'previousPeriod',
      format: 'csv',
    });
    const rows = (cf.csv as string).trimEnd().split('\n');
    t.equal(
      rows[0],
      [
        ...CASH_FLOW_CSV_COLUMNS.slice(0, 4),
        cf.periods[0].label,
        'total',
        cf.comparative.periods[0].label,
        'comparativeTotal',
      ].join(','),
      `cash flow CSV header: ${rows[0]}`
    );
    t.equal(rows.length - 1, cf.rowCount, 'rowCount');
    const last = rows[rows.length - 1].split(',');
    t.deepEqual(
      [last[0], last[1], last[5]],
      ['summary', 'closingCash', cf.closingCash.total],
      'the last row is the closing cash'
    );
    const ce = await read('get_changes_in_equity', {
      ...P,
      compare: 'previousYear',
      format: 'csv',
    });
    const er = (ce.csv as string).trimEnd().split('\n');
    t.equal(
      er[0],
      [
        ...CHANGES_IN_EQUITY_CSV_COLUMNS.slice(0, 3),
        ...ce.columns.map((c: Any) => c.key),
        'total',
      ].join(','),
      `changes in equity CSV header: ${er[0]}`
    );
    t.equal(er.length - 1, 14, 'seven rows for each period');
    t.deepEqual(
      er.slice(1).map((r) => r.split(',').slice(0, 2).join(':')),
      ['current', 'comparative'].flatMap((p) =>
        [
          'opening',
          'profit',
          'contributions',
          'distributions',
          'other',
          'profitClosed',
          'closing',
        ].map((r) => `${p}:${r}`)
      ),
      'the rows in order'
    );
  });

  test(`cleanup: ${company.label}`, async () => {
    await fyo.close();
  });
}

test('the CSV columns are pinned', (t) => {
  t.deepEqual(
    [...CASH_FLOW_CSV_COLUMNS],
    [
      'section',
      'line',
      'label',
      'account',
      '<one column per period, headed by its label>',
      'total',
      '<with compare: one column per comparative period, headed by its label>',
      '<with compare: comparativeTotal>',
    ],
    'cash flow'
  );
  t.deepEqual(
    [...CHANGES_IN_EQUITY_CSV_COLUMNS],
    [
      'period',
      'row',
      'label',
      '<one column per component, headed by its key>',
      'total',
    ],
    'changes in equity'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* A sole proprietor: draws, an expense the owner paid, an account no   */
/* rule classifies, and set_statement_classification.                   */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cf-sole');
  const { read, write, je, m, s } = h;
  const P = { fromDate: '2026-01-01', toDate: '2026-12-31' };

  test('sole proprietor: books', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Willow Sole Trader',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await newAccount(fyo, 'Owner Capital', 'Equity');
    await newAccount(fyo, 'Owner Drawings', 'Equity');
    await newAccount(fyo, 'Suspense', 'Application of Funds (Assets)');

    const ce0 = await read('get_changes_in_equity', P);
    const drawings0 = ce0.basis.accounts.find(
      (a: Any) => a.account === 'Owner Drawings'
    );
    t.deepEqual(
      [drawings0.component, drawings0.movement, drawings0.source],
      ['otherEquity', 'other', 'equityRoot'],
      'a new equity account: other equity, until classified (draws are never guessed)'
    );

    const cap = await write('set_statement_classification', {
      statement: 'equity',
      account: 'Owner Capital',
      component: 'capital',
      movement: 'contributions',
    });
    t.ok(cap.changed, 'owner capital classified');
    t.ok(cap.auditRecord, 'with an audit record');
    const draws = await write('set_statement_classification', {
      statement: 'equity',
      account: 'Owner Drawings',
      component: 'capital',
      movement: 'distributions',
    });
    t.deepEqual(
      [
        draws.effective.equity.component,
        draws.effective.equity.movement,
        draws.effective.equity.source,
      ],
      ['capital', 'distributions', 'company'],
      'owner drawings: capital, distributions, by the company'
    );
    t.deepEqual(
      [
        draws.effective.cashFlow.section,
        draws.effective.cashFlow.line,
        draws.effective.cashFlow.source,
      ],
      ['financing', 'distributions', 'equity'],
      'and in the cash flow, draws paid'
    );
    const again = await write('set_statement_classification', {
      statement: 'equity',
      account: 'Owner Drawings',
      component: 'capital',
      movement: 'distributions',
    });
    t.deepEqual(
      [again.changed, again.auditRecord],
      [false, null],
      'the same again: unchanged'
    );

    await je('2026-01-05', 'OWN-1', [
      { account: 'Cash', debit: '2000' },
      { account: 'Owner Capital', credit: '2000' },
    ]);
    await je('2026-02-10', 'SALE-1', [
      { account: 'Cash', debit: '900' },
      { account: 'Sales', credit: '900' },
    ]);
    await je('2026-03-01', 'DRAW-1', [
      { account: 'Owner Drawings', debit: '300' },
      { account: 'Cash', credit: '300' },
    ]);
    // The owner pays the rent personally: an expense and a contribution,
    // not a closing entry.
    await je('2026-03-15', 'RENT-1', [
      { account: 'Office Rent', debit: '100' },
      { account: 'Owner Capital', credit: '100' },
    ]);
    await je('2026-04-01', 'SUSP-1', [
      { account: 'Suspense', debit: '50' },
      { account: 'Cash', credit: '50' },
    ]);
  });

  test('sole proprietor: draws and contributions', async (t) => {
    const ce = await read('get_changes_in_equity', P);
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.deepEqual(
      ce.columns.map((c: Any) => c.key),
      ['capital', 'otherEquity', 'retainedEarnings', 'unclosedProfit'],
      'the columns'
    );
    t.equal(
      row('contributions').amounts.capital,
      s(m(2100)),
      'contributions, the rent included'
    );
    t.equal(row('distributions').amounts.capital, s(m(-300)), 'the draw');
    t.equal(row('profit').total, s(m(800)), 'the profit: sale less rent');
    t.deepEqual(ce.closingEntries, [], 'the rent is not a closing entry');
    t.equal(row('closing').amounts.capital, s(m(1800)), 'closing capital');
    const bs = await read('get_balance_sheet', { date: P.toDate });
    t.equal(
      row('closing').total,
      bs.equity.total,
      "closing = the balance sheet's equity"
    );

    const cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
    });
    const fin = (k: string) =>
      cf.financing.lines.find((l: Any) => l.line === k)?.total;
    t.equal(
      fin('ownerContributions'),
      s(m(2100)),
      'contributions in financing'
    );
    t.equal(fin('distributions'), s(m(-300)), 'draws in financing');
    t.ok(cf.reconciles, 'reconciles with an unclassified movement');
    t.deepEqual(
      cf.unclassified.accounts.map((a: Any) => [a.account, a.total]),
      [['Suspense', s(m(-50))]],
      'the account no rule classifies is listed as unclassified, with its movement'
    );
    t.ok(cf.basis.unclassified.includes('Suspense'), 'and in the basis');
    t.equal(cf.netChange.total, s(m(2550)), 'net change');
  });

  test('sole proprietor: set_statement_classification', async (t) => {
    const set = await write('set_statement_classification', {
      statement: 'cashFlow',
      account: 'Suspense',
      section: 'operating',
      line: 'otherReceivables',
    });
    t.deepEqual(
      [
        set.effective.cashFlow.section,
        set.effective.cashFlow.line,
        set.effective.cashFlow.source,
      ],
      ['operating', 'otherReceivables', 'company'],
      'classified by the company'
    );
    let cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
    });
    t.deepEqual(cf.unclassified.accounts, [], 'nothing unclassified');
    const other = cf.operating.workingCapital.find(
      (l: Any) => l.line === 'otherReceivables'
    );
    t.deepEqual(
      other.accounts.map((a: Any) => [a.account, a.total]),
      [['Suspense', s(m(-50))]],
      'its movement on the line'
    );
    t.deepEqual(
      cf.basis.settings.map((x: Any) => [x.account, x.section, x.line]),
      [['Suspense', 'operating', 'otherReceivables']],
      'the setting is shown with the report'
    );

    // A group setting covers what is under it; an own line name.
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: 'Application of Funds (Assets)',
      section: 'investing',
      line: 'Long-term deposits',
    });
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: 'Suspense',
      clear: true,
    });
    cf = await read('get_cash_flow_statement', { ...P, periodicity: 'yearly' });
    const own = cf.investing.lines.find(
      (l: Any) => l.line === 'Long-term deposits'
    );
    t.deepEqual(
      [own?.label, own?.accounts.map((a: Any) => a.account)],
      ['Long-term deposits', ['Suspense']],
      'cleared: the group setting applies, under its own line name'
    );
    t.ok(
      cf.basis.cashAccounts.includes('Cash'),
      'the account type still wins below the group (Cash stays cash)'
    );
    t.ok(cf.reconciles, 'still reconciles');
    await write('set_statement_classification', {
      statement: 'cashFlow',
      account: 'Application of Funds (Assets)',
      clear: true,
    });
    const history = await fyo.db.getAllRaw('AuditRecord', {
      fields: ['kind', 'source', 'targetName'],
      filters: { source: 'set_statement_classification' },
    });
    t.equal(history.length, 6, 'every change left an audit record');

    // Refusals.
    for (const [input, field, code] of [
      [
        {
          statement: 'cashFlow',
          account: 'Sales',
          section: 'operating',
          line: 'x',
        },
        'account',
        'VALIDATION_ERROR',
      ],
      [
        { statement: 'cashFlow', account: 'Suspense', section: 'operating' },
        'line',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'cashFlow',
          account: 'Suspense',
          section: 'investing',
          line: 'borrowings',
        },
        'line',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'cashFlow',
          account: 'Suspense',
          section: 'cash',
          line: 'x',
        },
        'line',
        'VALIDATION_ERROR',
      ],
      [
        { statement: 'cashFlow', account: 'Suspense' },
        'section',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'cashFlow',
          account: 'Suspense',
          section: 'cash',
          component: 'capital',
        },
        'component',
        'VALIDATION_ERROR',
      ],
      [
        { statement: 'equity', account: 'Owner Capital', component: 'capital' },
        'movement',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'equity',
          account: 'Owner Capital',
          clear: true,
          movement: 'other',
        },
        'movement',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'equity',
          account: 'No Such Account',
          component: 'capital',
          movement: 'other',
        },
        'account',
        'NOT_FOUND',
      ],
      [
        {
          statement: 'equity',
          account: 'Cash',
          component: 'capital',
          movement: 'other',
        },
        'account',
        'VALIDATION_ERROR',
      ],
      [
        {
          statement: 'equity',
          account: 'Debtors',
          component: 'retainedEarnings',
          movement: 'other',
        },
        'account',
        'VALIDATION_ERROR',
      ],
    ] as const) {
      try {
        await write('set_statement_classification', input);
        t.fail(`${JSON.stringify(input)}: refused`);
      } catch (err) {
        t.deepEqual(
          [
            (err as AgentToolError).code,
            (err as AgentToolError).details?.field,
          ],
          [code, field],
          `${JSON.stringify(input)}: ${code} on ${field}`
        );
      }
    }
  });

  // Issue #49: the year closed straight into the owner's capital, the draws
  // closed with it; no retained-earnings account.
  test('sole proprietor: a close into capital (#49)', async (t) => {
    const before = await read('get_changes_in_equity', P);
    const pl = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
    });
    const close = await je(P.toDate, 'CLOSE-CAP', [
      { account: 'Sales', debit: '900' },
      { account: 'Office Rent', credit: '100' },
      { account: 'Owner Drawings', credit: '300' },
      { account: 'Owner Capital', credit: '500' },
    ]);
    const ce = await read('get_changes_in_equity', P);
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.deepEqual(
      ce.closingEntries.map((e: Any) => [e.name, e.recognisedBy]),
      [[close, 'accounts']],
      'the close into capital is recognised'
    );
    t.equal(
      row('profit').total,
      pl.netProfit.total,
      "profit: the year's (800)"
    );
    t.equal(
      row('contributions').amounts.capital,
      s(m(2100)),
      'contributions: unchanged by the close'
    );
    t.equal(
      row('distributions').amounts.capital,
      s(m(-300)),
      'the draw: unchanged'
    );
    t.deepEqual(
      [
        row('profitClosed').amounts.capital,
        row('profitClosed').amounts.unclosedProfit,
      ],
      [s(m(800)), s(m(-800))],
      'profit closed into capital (net of the draws closed into it: +800 −300 +300)'
    );
    t.equal(
      row('closing').total,
      before.rows.find((x: Any) => x.row === 'closing').total,
      'total equity unchanged'
    );
    const bs = await read('get_balance_sheet', { date: P.toDate });
    t.equal(
      row('closing').total,
      bs.equity.total,
      "closing = the balance sheet's equity"
    );
    const cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
    });
    t.equal(
      cf.operating.netProfit.total,
      s(m(800)),
      "cash flow: the year's profit"
    );
    const fin = (k: string) =>
      cf.financing.lines.find((l: Any) => l.line === k)?.total;
    t.deepEqual(
      [fin('ownerContributions'), fin('distributions')],
      [s(m(2100)), s(m(-300))],
      'financing: contributions and the draw, not the close'
    );
    const after = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
    });
    t.deepEqual(
      [
        after.netProfit.total,
        cf.operating.netProfit.total,
        row('profit').total,
      ],
      [s(m(800)), s(m(800)), s(m(800))],
      'one close rule (#49): the P&L, the cash flow and the equity statement agree after the close into capital'
    );
  });

  test('cleanup: sole proprietor', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Corrections are not closes (verifier-2 r1): an IAS 8 prior-period     */
/* correction to retained earnings, an expense reclassified as a         */
/* dividend, TT133's Nợ 4211 / Có 642; and a close after them still is.  */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cf-corr');
  const { read, je, m, s } = h;
  const P = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const names: Record<string, string> = {};

  test('corrections (US): books', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Birch Corrections Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await je('2025-06-01', 'PRIOR-1', [
      { account: 'Cash', debit: '1000' },
      { account: 'Sales', credit: '1000' },
    ]);
    await je('2026-02-01', 'RENT-1', [
      { account: 'Office Rent', debit: '300' },
      { account: 'Cash', credit: '300' },
    ]);
    // Last year's rent, found in this year's books.
    await je('2026-03-01', 'RENT-OLD', [
      { account: 'Office Rent', debit: '120' },
      { account: 'Cash', credit: '120' },
    ]);
    // A dividend booked to rent by mistake.
    await je('2026-04-01', 'FEE-X', [
      { account: 'Office Rent', debit: '40' },
      { account: 'Cash', credit: '40' },
    ]);
    await je('2026-05-01', 'SALE-1', [
      { account: 'Cash', debit: '900' },
      { account: 'Sales', credit: '900' },
    ]);
    names.ppa = await je('2026-09-15', 'PPA-1', [
      { account: 'Retained Earnings', debit: '120' },
      { account: 'Office Rent', credit: '120' },
    ]);
    names.reclass = await je('2026-11-20', 'RECLASS-1', [
      { account: 'Dividends Paid', debit: '40' },
      { account: 'Office Rent', credit: '40' },
    ]);
    t.pass('booked');
  });

  test('corrections (US): neither is a close', async (t) => {
    const pl = await read('get_profit_and_loss', {
      ...P,
      periodicity: 'yearly',
    });
    t.equal(pl.netProfit.total, s(m(600)), 'the P&L: 900 − 300');
    const cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
    });
    const ce = await read('get_changes_in_equity', P);
    t.deepEqual(cf.basis.closingEntries, [], 'cash flow: no closing entry');
    t.deepEqual(ce.closingEntries, [], 'equity: no closing entry');
    t.equal(
      cf.operating.netProfit.total,
      pl.netProfit.total,
      'cash flow net profit = the P&L'
    );
    t.ok(cf.reconciles, 'reconciles');
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.equal(row('profit').total, pl.netProfit.total, 'equity profit = the P&L');
    t.equal(row('profitClosed').total, '0.00', 'nothing closed');
    t.equal(
      row('other').amounts.retainedEarnings,
      s(m(-120)),
      'the prior-period correction is an other movement of retained earnings'
    );
    t.equal(
      row('distributions').amounts.retainedEarnings,
      s(m(-40)),
      'the reclassified 40 is a dividend'
    );
    t.equal(
      cf.financing.lines.find((l: Any) => l.line === 'distributions')?.total,
      s(m(-40)),
      'and in financing'
    );
  });

  test('corrections (US): a close after them is one', async (t) => {
    const tb = await read('get_trial_balance', P);
    const lines: Any[] = [];
    let profit = m(0);
    for (const a of tb.accounts as Any[]) {
      if (!['Income', 'Expense'].includes(a.rootType)) continue;
      const n = m(a.debit).sub(a.credit);
      if (n.isZero()) continue;
      profit = profit.sub(n);
      lines.push(
        n.isPositive()
          ? { account: a.account, credit: s(n) }
          : { account: a.account, debit: s(n.neg()) }
      );
    }
    lines.push({ account: 'Retained Earnings', credit: s(profit) });
    const close = await je(P.toDate, 'CLOSE-1', lines);
    const cf = await read('get_cash_flow_statement', {
      ...P,
      periodicity: 'yearly',
    });
    const ce = await read('get_changes_in_equity', P);
    t.deepEqual(
      cf.basis.closingEntries.map((e: Any) => e.name),
      [close],
      'only the close is a closing entry'
    );
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.equal(row('profit').total, s(m(600)), "profit: still the year's");
    t.deepEqual(
      [
        row('profitClosed').amounts.unclosedProfit,
        row('profitClosed').amounts.retainedEarnings,
      ],
      [s(m(-600)), s(m(600))],
      'closed into retained earnings'
    );
    t.equal(
      cf.operating.netProfit.total,
      s(m(600)),
      "cash flow: the year's profit"
    );
  });

  test('cleanup: corrections (US)', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Corrections early in a year (verifier-2 r6, #49): the corrected row   */
/* is the account's only one, so the account is at zero for the year     */
/* after the correction. Dated within the month, it is not a close; the  */
/* P&L (which uses the same rule since #49) counts it.                   */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cf-early');
  const { read, je, m, s } = h;
  const JAN = { fromDate: '2026-01-01', toDate: '2026-01-31' };
  const statements = async () => {
    const pl = await read('get_profit_and_loss', {
      ...JAN,
      periodicity: 'monthly',
    });
    const cf = await read('get_cash_flow_statement', {
      ...JAN,
      periodicity: 'monthly',
    });
    const ce = await read('get_changes_in_equity', JAN);
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    return { pl, cf, ce, row };
  };

  test('early corrections (US): books', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Alder Early Corrections Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await newAccount(fyo, 'Interest Income', 'Indirect Income');
    await je('2026-01-03', 'SALE-1', [
      { account: 'Cash', debit: '700' },
      { account: 'Sales', credit: '700' },
    ]);
    t.pass('booked');
  });

  test('early corrections (US): an IAS 8 correction on 10 January is not a close', async (t) => {
    // Last year's rent, found and booked in January, then corrected to
    // opening retained earnings: Office Rent's only rows this year.
    await je('2026-01-05', 'RENT-OLD', [
      { account: 'Office Rent', debit: '120' },
      { account: 'Cash', credit: '120' },
    ]);
    const ppa = await je('2026-01-10', 'PPA-1', [
      { account: 'Retained Earnings', debit: '120' },
      { account: 'Office Rent', credit: '120' },
    ]);
    const { pl, cf, ce, row } = await statements();
    t.deepEqual(
      [cf.basis.closingEntries, ce.closingEntries],
      [[], []],
      `${ppa} is not a closing entry`
    );
    t.deepEqual(
      [pl.netProfit.total, cf.operating.netProfit.total, row('profit').total],
      [s(m(700)), s(m(700)), s(m(700))],
      'P&L, cash flow and equity: 700, the rows’ own sum'
    );
    t.equal(
      row('other').amounts.retainedEarnings,
      s(m(-120)),
      'the correction is an other movement of retained earnings'
    );
  });

  test('early corrections (US): income corrected into capital on 12 January is not a close', async (t) => {
    // An owner's contribution booked as income, then corrected.
    await je('2026-01-05', 'INT-X', [
      { account: 'Cash', debit: '200' },
      { account: 'Interest Income', credit: '200' },
    ]);
    const fix = await je('2026-01-12', 'FIX-CAP', [
      { account: 'Interest Income', debit: '200' },
      { account: 'Capital Stock', credit: '200' },
    ]);
    const { pl, cf, ce, row } = await statements();
    t.deepEqual(
      [cf.basis.closingEntries, ce.closingEntries],
      [[], []],
      `${fix} is not a closing entry`
    );
    t.deepEqual(
      [pl.netProfit.total, cf.operating.netProfit.total, row('profit').total],
      [s(m(700)), s(m(700)), s(m(700))],
      'P&L, cash flow and equity: still 700 (Interest Income nets to 0)'
    );
    t.equal(row('profitClosed').total, '0.00', 'nothing closed');
    t.ok(cf.reconciles, 'the cash flow reconciles');
  });

  test('early corrections (US): a close on 31 January is one', async (t) => {
    const close = await je('2026-01-31', 'CLOSE-JAN', [
      { account: 'Sales', debit: '700' },
      { account: 'Retained Earnings', credit: '700' },
    ]);
    const { pl, cf, ce, row } = await statements();
    t.deepEqual(
      [
        cf.basis.closingEntries.map((e: Any) => [e.name, e.recognisedBy]),
        ce.closingEntries.map((e: Any) => e.name),
      ],
      [[[close, 'accounts']], [close]],
      'the month-end close is recognised'
    );
    t.deepEqual(
      [pl.netProfit.total, cf.operating.netProfit.total, row('profit').total],
      [s(m(700)), s(m(700)), s(m(700))],
      'all three: January’s profit, the close left out'
    );
    t.equal(
      row('profitClosed').amounts.retainedEarnings,
      s(m(700)),
      'closed into retained earnings'
    );
  });

  test('cleanup: early corrections (US)', async () => {
    await fyo.close();
  });
}

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, 'cf-vn911');
  const { read, je, m, s } = h;
  const jan = { fromDate: '2026-01-01', toDate: '2026-01-31' };
  const feb = { fromDate: '2026-02-01', toDate: '2026-02-28' };
  const closes: string[] = [];
  let correction = '';

  test('corrections (Vietnam): January closed through 911, then Nợ 4211 / Có 642', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const acc = await COMPANIES.find((c) => c.label === 'Vietnam')!.setup(fyo);
    const [r4211] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '4211' },
    })) as Any[];
    await je('2026-01-10', 'SALE-J', [
      { account: acc.cash, debit: '100000000' },
      { account: acc.income, credit: '100000000' },
    ]);
    await je('2026-01-20', 'EXP-J', [
      { account: acc.fees, debit: '30000000' },
      { account: acc.cash, credit: '30000000' },
    ]);
    closes.push(
      await je('2026-01-31', 'KC-511', [
        { account: acc.income, debit: '100000000' },
        { account: acc.summary, credit: '100000000' },
      ]),
      await je('2026-01-31', 'KC-642', [
        { account: acc.summary, debit: '30000000' },
        { account: acc.fees, credit: '30000000' },
      ]),
      await je('2026-01-31', 'KC-4212', [
        { account: acc.summary, debit: '70000000' },
        { account: acc.retained, credit: '70000000' },
      ])
    );
    await je('2026-02-05', 'SALE-F', [
      { account: acc.cash, debit: '60000000' },
      { account: acc.income, credit: '60000000' },
    ]);
    await je('2026-02-10', 'EXP-F', [
      { account: acc.fees, debit: '25000000' },
      { account: acc.cash, credit: '25000000' },
    ]);
    correction = await je('2026-02-20', 'DCHT-1', [
      { account: r4211.name, debit: '5000000' },
      { account: acc.fees, credit: '5000000' },
    ]);
    t.ok(correction, 'booked');
  });

  test('corrections (Vietnam): the closes are, the correction is not', async (t) => {
    const cfJan = await read('get_cash_flow_statement', {
      ...jan,
      periodicity: 'yearly',
    });
    t.deepEqual(
      cfJan.basis.closingEntries.map((e: Any) => e.name).sort(),
      [...closes].sort(),
      "January: 911's three entries are closes"
    );
    const ceJan = await read('get_changes_in_equity', jan);
    t.equal(
      ceJan.rows.find((x: Any) => x.row === 'profit').total,
      s(m(70000000)),
      "January: the month's profit"
    );

    const pl = await read('get_profit_and_loss', {
      ...feb,
      periodicity: 'yearly',
    });
    t.equal(
      pl.netProfit.total,
      s(m(40000000)),
      'February P&L: 60M − (25M − 5M)'
    );
    const cf = await read('get_cash_flow_statement', {
      ...feb,
      periodicity: 'yearly',
    });
    const ce = await read('get_changes_in_equity', feb);
    t.deepEqual(cf.basis.closingEntries, [], 'February: no closing entry');
    t.deepEqual(ce.closingEntries, [], 'February: none in equity either');
    t.equal(
      cf.operating.netProfit.total,
      pl.netProfit.total,
      'cash flow net profit = the P&L'
    );
    const row = (r: string) => ce.rows.find((x: Any) => x.row === r);
    t.equal(row('profit').total, pl.netProfit.total, 'equity profit = the P&L');
    t.equal(row('profitClosed').total, '0.00', 'nothing closed');
    t.equal(
      row('other').amounts.retainedEarnings,
      s(m(-5000000)),
      'the correction is an other movement of retained earnings'
    );
    t.ok(cf.reconciles, 'reconciles');
  });

  test('cleanup: corrections (Vietnam)', async () => {
    await fyo.close();
  });
}
