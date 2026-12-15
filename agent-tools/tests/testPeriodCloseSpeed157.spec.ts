/**
 * ga7 (#157): get_period_close_check reads the ledger once for its seven
 * trial balances (its own and B02/B01's behind statementCompleteness), sums
 * in exact integers, and lists only the approvals that can be open. Its
 * answers must be the same, byte for byte, as before.
 *
 * "Before" is base's get_trial_balance algorithm, copied below verbatim
 * (referenceRun: one pesa sum per line, every bucket, its own ledger read
 * each call), run without a snapshot. On two synthetic companies:
 * - United States: cents that a float sum gets wrong, two customers and a
 *   supplier, payments, a cancelled invoice, an EUR bank account in and out
 *   at two rates, a revaluation, an Opening Entry that starts the books;
 * - Vietnam (TT133): the same kinds in VND, a journal entry through 911 in
 *   a month, the year closed (Closing Entries), and the next year's entries.
 * Each has open drafts, approvals pending, approved and unused, used and
 * rejected, in and out of the periods, and an unreconciled bank line.
 *
 * - get_trial_balance = referenceRun over a grid of periods and flags,
 *   alone and inside one shared snapshot;
 * - get_period_close_check = the same check on referenceRun, every period;
 * - listApprovalRecords({ statuses }) = the whole list filtered, in order;
 * - the snapshot ends with its read: a posting shows in the next check;
 * - one check reads the ledger at most 4 times (2 per closing-entry
 *   choice), not twice per trial balance.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import { Money } from 'pesa';
import { TrialBalance } from 'reports/TrialBalance/TrialBalance';
import {
  bookStartOpeningRowsOn,
  byChartOrder,
  chartOrderIndex,
} from 'reports/statements/ledger';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval, listApprovalRecords } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { addDays, moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';
import { AgentCallStore } from '../store';
import {
  getPeriodCloseCheckTool,
  periodCloseCheck,
} from '../tools/periodClose';
import { getTrialBalance, withLedgerSnapshot } from '../tools/trialBalance';
import { ToolContext } from '../types';
import { VN_SUB_ACCOUNTS } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Bucket = 'opening' | 'period' | 'after';
interface Row {
  account: string;
  party?: string | null;
  accountNumber: string | null;
  rootType: string;
  parentAccount: string | null;
  openingDebit: Money;
  openingCredit: Money;
  debit: Money;
  credit: Money;
  closingDebit: Money;
  closingCredit: Money;
}

const APPROVER_TOKEN = 'test-approver-token-speed157-0123456789';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

/* ------------------------------------------------------------------ */
/* Base's get_trial_balance, verbatim (agent-tools/tools/trialBalance.ts */
/* at 962b70c9), as a plain function.                                   */
/* ------------------------------------------------------------------ */

/** get_trial_balance's input, as its spec parses it. */
interface TbArgs {
  fromDate: string;
  toDate: string;
  includeZeroAccounts?: boolean;
  byParty?: boolean;
  excludeClosingEntries?: boolean;
  bookStartOpening?: boolean;
  closingAccounts?: string[];
}

async function referenceRun(ctx: ToolContext, args: TbArgs) {
  const { fyo } = ctx;
  if (args.toDate < args.fromDate) {
    throw fieldError(
      'toDate',
      `must be on or after fromDate (${args.fromDate})`
    );
  }
  // verifier-2 s08 r7 note 1: not silently ignored.
  if (args.closingAccounts?.length && !args.excludeClosingEntries) {
    throw fieldError(
      'closingAccounts',
      'applies only with excludeClosingEntries: true (it names the accounts whose journal entries are closes to leave out)'
    );
  }

  const report = new TrialBalance(fyo);
  report.fromDate = args.fromDate;
  // The report's period range is [fromDate, toDate); make toDate inclusive.
  report.toDate = addDays(args.toDate, 1);
  report.excludeClosingEntries = !!args.excludeClosingEntries;
  await report._setDateRanges();
  await report._setRawData();
  const accountMap = await report._setAndReturnAccountMap(true);
  const ranges = report._dateRanges!;

  const filters = await report._getQueryFilters();
  const exact = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name', 'debit', 'credit'],
    filters,
  });
  const amounts = new Map<number, { debit: Money; credit: Money }>();
  for (const e of exact) {
    amounts.set(Number(e.name), {
      debit: fyo.pesa(e.debit as string).abs(),
      credit: fyo.pesa(e.credit as string).abs(),
    });
  }

  // Journal entries through a closing account (e.g. 911), left out with
  // excludeClosingEntries: the report leaves out those typed "Closing
  // Entry" and the closes its rule recognises (#49: dated on a period's
  // last day), so this adds a close dated within a month.
  const skipped = new Set<string>();
  if (args.excludeClosingEntries && args.closingAccounts?.length) {
    const takes = (
      c: string,
      a: { name: string; accountNumber?: string | null }
    ) => a.name === c || (!!a.accountNumber && a.accountNumber.startsWith(c));
    const accounts = Object.values(accountMap);
    args.closingAccounts.forEach((c, i) => {
      if (!accounts.some((a) => takes(c, a))) {
        throw fieldError(
          `closingAccounts[${i}]`,
          `"${c}" is neither an account name nor the start of an account code in this chart`
        );
      }
    });
    const closing = new Set(
      accounts
        .filter((a) => args.closingAccounts!.some((c) => takes(c, a)))
        .map((a) => a.name)
    );
    for (const e of report._rawData) {
      if (e.referenceType === 'JournalEntry' && closing.has(e.account)) {
        skipped.add(e.referenceName);
      }
    }
  }

  // core2 r132 item 1 (bookkeeper, v0.4.9 check): an Opening Entry that
  // starts the books on fromDate is the period's opening, as B01, F01 and
  // the TT133 trial balance read it (core2 r125/r127; #85, lead r112).
  const openers =
    args.bookStartOpening ?? true
      ? new Set(
          (await bookStartOpeningRowsOn(fyo, args.fromDate)).map(
            (r) => r.referenceName
          )
        )
      : new Set<string>();

  const zero = () => fyo.pesa(0);
  const sums = new Map<
    string,
    Record<Bucket, { debit: Money; credit: Money }>
  >();
  for (const entry of report._rawData) {
    if (
      entry.referenceType === 'JournalEntry' &&
      skipped.has(entry.referenceName)
    ) {
      continue;
    }
    const range = report._getRangeMapKey(entry);
    let bucket: Bucket =
      range === ranges[0]
        ? 'opening'
        : range === ranges[1]
        ? 'period'
        : 'after';
    if (
      bucket === 'period' &&
      entry.referenceType === 'JournalEntry' &&
      openers.has(entry.referenceName)
    ) {
      bucket = 'opening';
    }
    const exactAmounts = amounts.get(Number(entry.name));
    if (!exactAmounts) {
      throw new Error(
        `ledger entry ${String(entry.name)} vanished during trial balance`
      );
    }

    const key = args.byParty
      ? `${entry.account}\u0000${entry.party ?? ''}`
      : entry.account;
    if (!sums.has(key)) {
      sums.set(key, {
        opening: { debit: zero(), credit: zero() },
        period: { debit: zero(), credit: zero() },
        after: { debit: zero(), credit: zero() },
      });
    }

    const b = sums.get(key)![bucket];
    b.debit = b.debit.add(exactAmounts.debit);
    b.credit = b.credit.add(exactAmounts.credit);
  }

  const rows: Row[] = [];
  const keys = [...sums.keys()];
  if (args.includeZeroAccounts) {
    const present = new Set(keys.map((k) => k.split('\u0000')[0]));
    for (const a of Object.values(accountMap)) {
      if (!a.isGroup && !present.has(a.name)) {
        keys.push(args.byParty ? `${a.name}\u0000` : a.name);
      }
    }
  }

  for (const key of keys) {
    const [account, party] = key.split('\u0000');
    const info = accountMap[account];
    const sum = sums.get(key);
    const openingNet = sum ? sum.opening.debit.sub(sum.opening.credit) : zero();
    const debit = sum?.period.debit ?? zero();
    const credit = sum?.period.credit ?? zero();
    const closingNet = openingNet.add(debit).sub(credit);
    if (
      !args.includeZeroAccounts &&
      openingNet.isZero() &&
      debit.isZero() &&
      credit.isZero()
    ) {
      continue; // only activity after toDate: not part of this period
    }

    rows.push({
      account,
      ...(args.byParty ? { party: party || null } : {}),
      accountNumber: info?.accountNumber ?? null,
      rootType: info?.rootType ?? 'Unknown',
      parentAccount: info?.parentAccount ?? null,
      openingDebit: openingNet.isPositive() ? openingNet : zero(),
      openingCredit: openingNet.isNegative() ? openingNet.neg() : zero(),
      debit,
      credit,
      closingDebit: closingNet.isPositive() ? closingNet : zero(),
      closingCredit: closingNet.isNegative() ? closingNet.neg() : zero(),
    });
  }

  const rootOrder = report.rootTypes as string[];
  // #89 S4-2 (lead core2-task r117): within a root type, the chart's
  // order (as the balance sheet and P&L list accounts), not by name: a
  // Standard company's unnumbered chart reads as its statements do.
  const order = byChartOrder(await chartOrderIndex(fyo));
  rows.sort((a, b) => {
    const r = rootOrder.indexOf(a.rootType) - rootOrder.indexOf(b.rootType);
    const byAccount = order(a.account, b.account);
    return r !== 0
      ? r
      : byAccount !== 0
      ? byAccount
      : String(a.party ?? '').localeCompare(String(b.party ?? ''));
  });

  const columns = [
    'openingDebit',
    'openingCredit',
    'debit',
    'credit',
    'closingDebit',
    'closingCredit',
  ] as const;

  const total = (subset: Row[]) =>
    Object.fromEntries(
      columns.map((c) => [c, subset.reduce((acc, r) => acc.add(r[c]), zero())])
    ) as Record<typeof columns[number], Money>;

  const toStrings = (t: Record<string, Money>) =>
    Object.fromEntries(
      Object.entries(t).map(([k, v]) => [k, moneyToString(v)])
    );

  const totals = total(rows);
  const rootTypeTotals = Object.fromEntries(
    rootOrder
      .filter((rt) => rows.some((r) => r.rootType === rt))
      .map((rt) => [
        rt,
        toStrings(total(rows.filter((r) => r.rootType === rt))),
      ])
  );

  // #48: each row shows the account's label (else its name), the key kept.
  const labels = await accountLabels(fyo);
  return {
    fromDate: args.fromDate,
    toDate: args.toDate,
    currency: companyCurrency(fyo),
    source:
      'reports/TrialBalance (entry selection, date buckets, account map); exact pesa sums',
    accounts: rows.map((r) => ({
      account: r.account,
      label: labelOf(labels, r.account),
      ...(args.byParty ? { party: r.party ?? null } : {}),
      accountNumber: r.accountNumber,
      rootType: r.rootType,
      parentAccount: r.parentAccount,
      ...toStrings({
        openingDebit: r.openingDebit,
        openingCredit: r.openingCredit,
        debit: r.debit,
        credit: r.credit,
        closingDebit: r.closingDebit,
        closingCredit: r.closingCredit,
      }),
    })),
    rootTypeTotals,
    totals: toStrings(totals),
    balanced:
      totals.debit.eq(totals.credit) &&
      totals.openingDebit.eq(totals.openingCredit) &&
      totals.closingDebit.eq(totals.closingCredit),
  };
}

/* ------------------------------------------------------------------ */

interface Accounts {
  receivable: string;
  payable: string;
  income: string;
  expense: string;
  cash: string;
  capital: string;
  eurBank: string;
  fees: string;
  otherIncome: string;
  gain: string;
  loss: string;
  /** Where a revaluation posts, if the chart doesn't say. */
  revaluation: string | null;
  /** TT133's 911, else null. */
  summary: string | null;
  /** An account closingAccounts can name in this chart. */
  closingAccount: string;
}

interface Company {
  label: string;
  /** Amounts as this company writes them (USD with cents, VND whole). */
  amounts: string[];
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

const COMPANIES: Company[] = [
  {
    label: 'United States',
    // A float sum of these drifts in the 11th decimal (Money.store).
    amounts: [
      '1234567.89',
      '0.10',
      '0.20',
      '98765.43',
      '3.33',
      '0.07',
      '45678.91',
      '0.01',
      '7777777.77',
      '12.34',
    ],
    rates: ['1.08', '1.10', '1.12'],
    async setup(fyo) {
      const options = await resolveSetupWizardOptions(fyo, {
        country: 'United States',
        companyName: 'Speed Check US Co',
        fiscalYearStart: '2026-01-01',
      });
      await setupInstance(':memory:', options, fyo);
      const bankParent = (await fyo.getValue(
        'Account',
        'Bank',
        'parentAccount'
      )) as string;
      return {
        receivable: 'Debtors',
        payable: 'Creditors',
        income: 'Sales',
        expense: 'Cost of Goods Sold',
        cash: 'Cash',
        capital: 'Capital Stock',
        eurBank: await newAccount(fyo, 'EUR Bank', bankParent, {
          accountType: 'Bank',
          currency: 'EUR',
        }),
        fees: await newAccount(fyo, 'Bank Fees', 'Indirect Expenses'),
        otherIncome: await newAccount(
          fyo,
          'Sundry Receipts',
          'Indirect Income'
        ),
        gain: await newAccount(fyo, 'Exchange Gain', 'Indirect Income'),
        loss: await newAccount(fyo, 'Exchange Loss', 'Indirect Expenses'),
        revaluation: await newAccount(fyo, 'Exchange Revaluation', 'Equity'),
        summary: null,
        closingAccount: 'Bank Fees',
      };
    },
  },
  {
    label: 'Vietnam',
    amounts: [
      '1234567',
      '10500',
      '20300',
      '98765430',
      '3330',
      '700',
      '45678910',
      '100',
      '777777777',
      '1234',
    ],
    rates: ['27000', '27400', '27750'],
    async setup(fyo) {
      const options = await resolveSetupWizardOptions(fyo, {
        country: 'Vietnam',
        companyName: 'Công ty TNHH Kiểm Tra Tốc Độ (thử)',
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
        ['1122-07', '1122', 'Ngân hàng D (EUR, thử)'],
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
        eurBank: code('1122-07'),
        fees: code('64227'),
        otherIncome: code('5113-05'),
        gain: code('515-05'),
        loss: code('635-05'),
        revaluation: null,
        summary: code('911'),
        closingAccount: '911',
      };
    },
  },
];

function harness(fyo: Fyo, prefix: string) {
  const who = { agentId: 'speed-157-agent', reason: 'period close speed test' };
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
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== documents.length) {
      throw new Error(
        `posted ${String(out.posted)} of ${documents.length}: ${JSON.stringify(
          out
        ).slice(0, 600)}`
      );
    }
  };
  const draftJe = async (
    date: string,
    ref: string,
    lines: Any[],
    extra: Record<string, unknown> = {}
  ) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
        ...extra,
      })
    ).name as string;
  const je = async (date: string, ref: string, lines: Any[]) => {
    const name = await draftJe(date, ref, lines);
    await post([{ schemaName: 'JournalEntry', name }]);
    return name;
  };
  return { read, write, post, draftJe, je };
}

/** A new tool context, as invoke.ts makes one per call. */
const ctxOf = (fyo: Fyo): ToolContext => ({
  fyo,
  store: new AgentCallStore(fyo),
});

/** The check as before: base's trial balance, no snapshot. */
async function checkBefore(fyo: Fyo, args: Any) {
  const run = getTrialBalance.run;
  getTrialBalance.run = (c: Any, a: Any) => referenceRun(c, a);
  try {
    return await periodCloseCheck(ctxOf(fyo), args);
  } finally {
    getTrialBalance.run = run;
  }
}

const PERIODS: [string, string][] = [
  ['2026-01-01', '2026-01-31'],
  ['2026-02-15', '2026-02-15'],
  ['2026-03-01', '2026-03-31'],
  ['2026-01-01', '2026-03-31'],
  ['2026-04-01', '2026-04-30'],
  ['2026-01-01', '2026-12-31'],
  ['2026-12-01', '2026-12-31'],
  ['2027-01-01', '2027-01-31'],
  ['2025-12-01', '2025-12-31'],
];

for (const company of COMPANIES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const h = harness(fyo, `s157-${company.label.slice(0, 2)}`);
  const { read, write, post, draftJe, je } = h;
  const a = company.amounts;
  let acc: Accounts;
  const FLAGS = (): Partial<TbArgs>[] => [
    {},
    { bookStartOpening: false },
    { excludeClosingEntries: true },
    { excludeClosingEntries: true, closingAccounts: [acc.closingAccount] },
    { byParty: true },
    { includeZeroAccounts: true },
    { byParty: true, includeZeroAccounts: true, bookStartOpening: false },
  ];

  test(`${company.label}: a year of synthetic books`, async (t) => {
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

    // The books start on 1 January with an Opening Entry.
    const ob = await draftJe(
      '2026-01-01',
      'OB-1',
      [
        { account: acc.cash, debit: a[8] },
        { account: acc.capital, credit: a[8] },
      ],
      { entryType: 'Opening Entry' }
    );
    await post([{ schemaName: 'JournalEntry', name: ob }]);

    // January to April: journal entries in awkward amounts.
    let i = 0;
    for (const month of ['01', '02', '03', '04']) {
      for (const day of ['05', '15', '28']) {
        const x = a[i++ % a.length];
        const y = a[i++ % a.length];
        await je(`2026-${month}-${day}`, `J-${month}-${day}`, [
          { account: acc.cash, debit: x },
          { account: acc.income, credit: x },
        ]);
        await je(`2026-${month}-${day}`, `K-${month}-${day}`, [
          { account: acc.expense, debit: y },
          { account: acc.cash, credit: y },
        ]);
      }
    }

    // Invoices with parties, a payment each side, one invoice cancelled.
    const invoice = async (
      tool: string,
      date: string,
      party: string,
      rate: string
    ) =>
      (
        await write(tool, {
          date,
          party,
          ...(tool === 'create_draft_sales_invoice'
            ? { receivableAccount: acc.receivable }
            : { payableAccount: acc.payable }),
          items: [{ item: 'Speed Widget', quantity: 3, rate, tax: null }],
        })
      ).name as string;
    for (const [name, role] of [
      ['Alder Customer', 'Customer'],
      ['Rowan Customer', 'Customer'],
      ['Hazel Supplier', 'Supplier'],
    ]) {
      await write('create_party', { name, role });
    }
    await write('create_item', {
      name: 'Speed Widget',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: acc.income,
      expenseAccount: acc.expense,
      tax: null,
    });
    const si1 = await invoice(
      'create_draft_sales_invoice',
      '2026-03-10',
      'Alder Customer',
      a[0]
    );
    const si2 = await invoice(
      'create_draft_sales_invoice',
      '2026-03-11',
      'Rowan Customer',
      a[3]
    );
    const si3 = await invoice(
      'create_draft_sales_invoice',
      '2026-03-12',
      'Alder Customer',
      a[6]
    );
    const pi1 = await invoice(
      'create_draft_purchase_invoice',
      '2026-03-13',
      'Hazel Supplier',
      a[9]
    );
    await post(
      [
        ['SalesInvoice', si1],
        ['SalesInvoice', si2],
        ['SalesInvoice', si3],
        ['PurchaseInvoice', pi1],
      ].map(([schemaName, name]) => ({ schemaName, name }))
    );
    const cancel = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: si3,
      action: 'cancel',
    });
    await decideApproval(fyo, cancel.approval.id, approve, APPROVER_TOKEN);
    await write('cancel_document', { schemaName: 'SalesInvoice', name: si3 });
    const outstanding = async (schemaName: string, name: string) =>
      moneyToString(await fyo.getValue(schemaName, name, 'outstandingAmount'));
    const pays = [];
    for (const [type, name, date] of [
      ['SalesInvoice', si1, '2026-03-20'],
      ['PurchaseInvoice', pi1, '2026-03-22'],
    ]) {
      pays.push(
        (
          await write('create_draft_payment', {
            invoiceType: type,
            invoice: name,
            amount: await outstanding(type, name),
            date,
            cashAccount: acc.cash,
            paymentMethod: 'Cash',
          })
        ).payment.name as string
      );
    }
    await post(pays.map((name) => ({ schemaName: 'Payment', name })));

    // An EUR bank account: in and a fee out at two rates; one line left
    // unreconciled; a revaluation at the end of March.
    const statement = await write('import_bank_statement', {
      account: acc.eurBank,
      content:
        'date,amount,description,reference\n' +
        '2026-03-12,500.37,EUR receipt,EUR-IN-1\n' +
        '2026-03-28,-20.11,EUR bank fee,EUR-FEE-1\n' +
        '2026-03-30,-7.45,EUR card fee,EUR-FEE-2\n',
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
    for (const [k, counter] of [
      [0, acc.otherIncome],
      [1, acc.fees],
    ] as const) {
      const d = await write('create_draft_from_bank_line', {
        line: lines[k].name,
        type: 'JournalEntry',
        account: counter,
        exchangeRate: company.rates[k],
      });
      await post([{ schemaName: 'JournalEntry', name: d.draft.name }]);
    }
    const reval = await write('create_draft_revaluation', {
      date: '2026-03-31',
      rates: [{ currency: 'EUR', rate: company.rates[2] }],
    });
    await post([{ schemaName: 'JournalEntry', name: reval.journalEntry.name }]);

    // Vietnam: a journal entry through 911 inside a month, and the year
    // closed; then January 2027.
    if (acc.summary) {
      await je('2026-04-20', 'THROUGH-911', [
        { account: acc.income, debit: a[1] },
        { account: acc.summary, credit: a[1] },
      ]);
      await je('2026-04-21', 'THROUGH-911-B', [
        { account: acc.summary, debit: a[1] },
        { account: acc.income, credit: a[1] },
      ]);
      const close = await write('create_draft_closing_entries', {
        toDate: '2026-12-31',
      });
      await post(
        (close.drafts as Any[]).map((d) => ({
          schemaName: 'JournalEntry',
          name: d.name as string,
        }))
      );
      await je('2027-01-10', 'NEXT-YEAR', [
        { account: acc.cash, debit: a[2] },
        { account: acc.income, credit: a[2] },
      ]);
    }

    // What stays open: a draft, approvals pending, approved and unused,
    // and rejected, in March and in April.
    const mk = (date: string, ref: string) =>
      draftJe(date, ref, [
        { account: acc.expense, debit: a[5] },
        { account: acc.cash, credit: a[5] },
      ]);
    await mk('2026-03-25', 'OPEN-DRAFT');
    const ask = async (name: string) =>
      (
        await write('request_approval', {
          schemaName: 'JournalEntry',
          name,
        })
      ).approval.id as string;
    await ask(await mk('2026-03-26', 'PENDING-MAR'));
    await ask(await mk('2026-04-26', 'PENDING-APR'));
    const unused = await ask(await mk('2026-03-27', 'APPROVED-UNUSED'));
    await decideApproval(fyo, unused, approve, APPROVER_TOKEN);
    const rejected = await ask(await mk('2026-03-29', 'REJECTED'));
    await decideApproval(
      fyo,
      rejected,
      { ...approve, decision: 'reject' as const, reason: 'not ours' },
      APPROVER_TOKEN
    );

    const tb = await read('get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2027-12-31',
    });
    t.ok(tb.balanced, 'the books balance');
  });

  test(`${company.label}: get_trial_balance is base's, byte for byte, alone and in a shared snapshot`, async (t) => {
    const cases: [string, TbArgs][] = [];
    for (const [fromDate, toDate] of PERIODS)
      for (const f of FLAGS())
        cases.push([
          `${fromDate}..${toDate} ${JSON.stringify(f)}`,
          { fromDate, toDate, ...f },
        ]);
    const before: string[] = [];
    for (const [, args] of cases)
      before.push(JSON.stringify(await referenceRun(ctxOf(fyo), args)));
    let alone = 0;
    for (let k = 0; k < cases.length; k++) {
      const now = JSON.stringify(
        await getTrialBalance.run(ctxOf(fyo), cases[k][1])
      );
      if (now === before[k]) alone++;
      else t.equal(now, before[k], `alone: ${cases[k][0]}`);
    }
    const ctx = ctxOf(fyo);
    let shared = 0;
    await withLedgerSnapshot(ctx, async () => {
      for (let k = 0; k < cases.length; k++) {
        const now = JSON.stringify(await getTrialBalance.run(ctx, cases[k][1]));
        if (now === before[k]) shared++;
        else t.equal(now, before[k], `in a snapshot: ${cases[k][0]}`);
      }
    });
    t.deepEqual(
      [alone, shared],
      [cases.length, cases.length],
      `all ${cases.length} cases equal base's, alone and sharing one read`
    );
    const year = JSON.parse(
      before[
        cases.findIndex(
          ([, x]) =>
            x.fromDate === '2026-01-01' &&
            x.toDate === '2026-12-31' &&
            Object.keys(x).length === 2
        )
      ]
    );
    t.ok(
      year.accounts.length > 5 && year.totals.debit !== '0.00',
      `the year has figures to compare (${year.accounts.length} accounts)`
    );
  });

  test(`${company.label}: get_period_close_check is base's, byte for byte, every period`, async (t) => {
    let same = 0;
    for (const [fromDate, toDate] of PERIODS) {
      const args = { fromDate, toDate };
      const before = JSON.stringify(await checkBefore(fyo, args));
      const now = JSON.stringify(await read('get_period_close_check', args));
      if (now === before) same++;
      else t.equal(now, before, `${fromDate}..${toDate}`);
    }
    t.equal(same, PERIODS.length, `all ${PERIODS.length} periods equal`);
    const march = await read('get_period_close_check', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    t.deepEqual(
      [
        march.ready,
        march.drafts.count,
        march.openApprovals.count,
        march.unreconciledBankLines.count,
        march.trialBalance.balanced,
        !!march.statementCompleteness,
      ],
      [false, 4, 2, 3, true, company.label === 'Vietnam'],
      'March: 4 drafts (the open one and the three asked about), 2 open approvals (pending, approved and unused; not the rejected one), 3 bank lines'
    );
  });

  test(`${company.label}: listApprovalRecords by statuses is the whole list filtered, in order`, async (t) => {
    const all = await listApprovalRecords(fyo);
    const some = await listApprovalRecords(fyo, {
      statuses: ['pending', 'approved'],
    });
    t.deepEqual(
      some.map((r) => r.id),
      all
        .filter((r) => r.status === 'pending' || r.status === 'approved')
        .map((r) => r.id),
      `${some.length} of ${all.length}, the same records in the same order`
    );
    t.ok(
      all.some((r) => r.status === 'rejected'),
      'the list has a rejected one to leave out'
    );
    // Task w1215b (ga7 FU 3): an empty list is none, read without a query.
    const db = fyo.db as Any;
    const getAllRaw = db.getAllRaw;
    let queried = 0;
    db.getAllRaw = function (...a: unknown[]) {
      queried++;
      return getAllRaw.apply(this, a);
    };
    try {
      t.deepEqual(
        [await listApprovalRecords(fyo, { statuses: [] }), queried],
        [[], 0],
        'no statuses: no records, and nothing asked of the database'
      );
    } finally {
      db.getAllRaw = getAllRaw;
    }
  });

  test(`${company.label}: one check reads the exact amounts at most twice (base: once per trial balance), and its snapshot ends with it`, async (t) => {
    const db = fyo.db as Any;
    const getAllRaw = db.getAllRaw;
    /** The trial balance's own exact-amount query, counted. */
    const counted = async (fn: () => Promise<Any>) => {
      let n = 0;
      db.getAllRaw = function (
        schemaName: string,
        options: Any,
        ...rest: Any[]
      ) {
        if (
          schemaName === 'AccountingLedgerEntry' &&
          JSON.stringify(options?.fields) === '["name","debit","credit"]'
        )
          n++;
        return getAllRaw.call(this, schemaName, options, ...rest);
      };
      try {
        return { out: await fn(), n };
      } finally {
        db.getAllRaw = getAllRaw;
      }
    };
    const args = { fromDate: '2026-03-01', toDate: '2026-03-31' };
    const base = await counted(() => checkBefore(fyo, args));
    const now = await counted(() => read('get_period_close_check', args));
    const vn = company.label === 'Vietnam';
    t.deepEqual(
      [base.n, now.n],
      [vn ? 7 : 1, vn ? 2 : 1],
      `exact-amount reads: base ${base.n}, now ${now.n} (with and without closing entries)`
    );
    t.equal(
      JSON.stringify(now.out),
      JSON.stringify(base.out),
      'the same answer'
    );

    await je('2026-03-30', 'AFTER-CHECK', [
      { account: acc.cash, debit: a[7] },
      { account: acc.income, credit: a[7] },
    ]);
    const second = await read('get_period_close_check', args);
    t.notEqual(
      second.trialBalance.totals.debit,
      now.out.trialBalance.totals.debit,
      'a posting after a check shows in the next one'
    );
    t.equal(
      JSON.stringify(second),
      JSON.stringify(await checkBefore(fyo, args)),
      "and it is still base's answer"
    );
  });

  test(`${company.label}: close`, async () => {
    await fyo.close();
  });
}

test('the environment as it was', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.pass('PACIOLI_APPROVER_TOKEN removed');
  t.end();
});
