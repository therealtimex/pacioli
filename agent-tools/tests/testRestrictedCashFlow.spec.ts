/**
 * #90 follow-up 4 (lead core2-task r117): on the cash flow, cash received
 * with a donor restriction for long-lived assets is financing (ASC
 * 958-230-45-14 c, ASC 230-10-45-14 c), not operating.
 *
 * A restriction is marked so by `longLivedAssets` (create / update
 * donor restriction; an old file opens with it unset). Per journal entry,
 * the cash it received for such a restriction (its restricted income, the
 * release account 4800 left out, no more than the cash the entry took in)
 * is taken out of operating by an adjustment and shown in financing: the
 * totals and the change in cash are unchanged. A pledge (no cash in the
 * entry) stays where it was: its later collection is a receivable's.
 *
 * The oracle recomputes the figure from the ledger rows. Synthetic company
 * only (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { check, coverage, shapeOfExport } from './typeShape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-restricted-cash-flow-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `rcf-${tool}-${++seq}`,
    agentId: 'restricted-cash-flow-agent',
    reason: 'restricted cash flow test',
    ...input,
  });

const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let bank = '';
const ROOF = 'Roof campaign (sample)';
const SPRING = 'Spring season (sample)';
const DONOR = 'Roof Donor (sample)';

type Line = {
  account: string;
  debit?: string;
  credit?: string;
  donorRestriction?: string;
  party?: string;
  foreignDebit?: string;
  foreignCredit?: string;
  exchangeRate?: string;
};
async function post(date: string, lines: Line[]) {
  const je = await write('create_draft_journal_entry', { date, lines });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je.name }],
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
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out));
  return je.name as string;
}
async function cashFlow(input: Record<string, unknown> = {}) {
  return (await read('get_cash_flow_statement', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    periodicity: 'none',
    ...input,
  })) as Any;
}
const lineOf = (lines: Any[], key: string) =>
  lines.find((l) => l.line === key) ?? null;
const figures = (l: Any) =>
  l && {
    total: l.total,
    accounts: (l.accounts as Any[])
      .map((a) => [a.account, a.total])
      .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
  };

/**
 * The oracle, from the ledger rows alone: per journal entry, the income
 * rows (not 4800) naming a flagged restriction against the cash the entry
 * took in (its cash debits) for a gift, or paid out (its cash credits) for
 * a refund, the smaller (verifier-2 r117: not the entry's net cash).
 */
async function oracleFinancing(flagged: string[]) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceName', 'account', 'debit', 'credit', 'donorRestriction'],
    filters: { referenceType: 'JournalEntry', reverted: false },
  })) as Any[];
  const c = (v: unknown) => Math.round(Number(v ?? 0) * 100);
  const income = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Income' },
      })) as Any[]
    ).map((r) => r.name)
  );
  const byEntry = new Map<
    string,
    { restricted: number; cashIn: number; cashOut: number }
  >();
  for (const r of rows) {
    const e = byEntry.get(r.referenceName) ?? {
      restricted: 0,
      cashIn: 0,
      cashOut: 0,
    };
    if (r.account === bank) {
      e.cashIn += c(r.debit);
      e.cashOut += c(r.credit);
    }
    if (
      income.has(r.account) &&
      r.account !== acc('4800') &&
      flagged.includes(r.donorRestriction)
    )
      e.restricted += c(r.credit) - c(r.debit);
    byEntry.set(r.referenceName, e);
  }
  let total = 0;
  for (const { restricted, cashIn, cashOut } of byEntry.values())
    total +=
      restricted > 0
        ? Math.min(restricted, cashIn)
        : -Math.min(-restricted, cashOut);
  return (total / 100).toFixed(2);
}

test('setup: Cedar Hall Theatre (sample) on the us-nonprofit chart', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Cedar Hall Theatre (sample)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (r.accountType === 'Bank' && !Number(r.isGroup)) bank = r.name;
  }
  await fyo.doc.getNewDoc('Party', { name: DONOR, role: 'Customer' }).sync();
  t.ok(
    bank && acc('1150') && acc('1510') && acc('4110') && acc('4120'),
    'bank, 1150, 1510, 4110, 4120'
  );
  t.end();
});

test('a restriction for long-lived assets: longLivedAssets on create, update and list (default false)', async (t) => {
  // Made without it (as before r117), then marked: the gifts below post
  // either way, so the cash flow's pins stand on their own.
  await write('create_donor_restriction', {
    name: ROOF,
    purpose: 'A new roof for the hall',
  });
  const spring = await write('create_donor_restriction', {
    name: SPRING,
    purpose: 'The spring season',
  });
  t.equal(spring.restriction.longLivedAssets, false, 'not said: false');
  let marked: Any = null;
  try {
    marked = await write('update_donor_restriction', {
      name: ROOF,
      longLivedAssets: true,
    });
  } catch (e) {
    marked = { error: String(e) };
  }
  t.deepEqual(
    [marked.changed, marked.restriction?.longLivedAssets],
    [true, true],
    'update_donor_restriction marks the roof campaign (recorded)'
  );
  let organ: Any = null;
  try {
    organ = await write('create_donor_restriction', {
      name: 'Organ fund (sample)',
      purpose: 'A pipe organ',
      longLivedAssets: true,
    });
  } catch (e) {
    organ = { error: String(e) };
  }
  t.equal(organ.restriction?.longLivedAssets, true, 'or on create');
  const list = await read('list_donor_restrictions', { status: 'all' });
  t.deepEqual(
    (list.restrictions as Any[]).map((r) => [r.name, r.longLivedAssets]).sort(),
    [
      ['Organ fund (sample)', true],
      [ROOF, true],
      [SPRING, false],
    ],
    'list_donor_restrictions gives it'
  );
  const errs: string[] = [];
  check(
    list,
    shapeOfExport('agent-tools/viewTypes.ts', 'DonorRestrictionsAnswer'),
    'DonorRestrictionsAnswer',
    errs,
    coverage()
  );
  t.deepEqual(errs, [], 'the view type has it');
  t.end();
});

test('2026: gifts, a pledge, a refund, the roof bought and released; furniture bought and released in one entry', async (t) => {
  await post('2026-03-01', [
    { account: bank, debit: '10000.00' },
    { account: acc('4110'), credit: '10000.00', donorRestriction: ROOF },
  ]);
  await post('2026-03-05', [
    { account: bank, debit: '2000.00' },
    { account: acc('4110'), credit: '2000.00', donorRestriction: SPRING },
  ]);
  // One entry: 3,000 for the roof (on 4120) and 2,000 unrestricted.
  await post('2026-03-10', [
    { account: bank, debit: '5000.00' },
    { account: acc('4120'), credit: '3000.00', donorRestriction: ROOF },
    { account: acc('4110'), credit: '2000.00' },
  ]);
  // A pledge: no cash yet.
  await post('2026-03-15', [
    { account: acc('1150'), debit: '4000.00', party: DONOR },
    { account: acc('4110'), credit: '4000.00', donorRestriction: ROOF },
  ]);
  // A refund to a roof donor.
  await post('2026-04-01', [
    { account: acc('4110'), debit: '1000.00', donorRestriction: ROOF },
    { account: bank, credit: '1000.00' },
  ]);
  // The roof, bought; then released from the restriction.
  await post('2026-06-01', [
    { account: acc('1510'), debit: '8000.00' },
    { account: bank, credit: '8000.00' },
  ]);
  const r = await write('create_draft_restriction_release', {
    restriction: ROOF,
    amount: '8000.00',
    date: '2026-06-01',
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: r.journalEntry.name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  t.equal(
    (await write('submit_batch', { batchId: req.batch.id })).posted,
    1,
    'all posted'
  );
  // Bought and released in one entry: its 4800 line names the roof, and
  // the entry pays cash out. No contribution here: nothing moves.
  await post('2026-07-01', [
    { account: acc('1510'), debit: '1000.00' },
    { account: bank, credit: '1000.00' },
    { account: acc('4800'), debit: '1000.00', donorRestriction: ROOF },
    { account: acc('4800'), credit: '1000.00' },
  ]);
  t.end();
});

test("the cash flow: the roof gifts' cash in financing, out of operating; the totals unchanged", async (t) => {
  const cf = await cashFlow();
  const adj = lineOf(
    cf.operating.adjustments,
    'restrictedLongLivedContributions'
  );
  const fin = lineOf(cf.financing.lines, 'restrictedLongLivedReceipts');
  t.deepEqual(
    {
      netProfit: cf.operating.netProfit.total,
      adjustment: figures(adj),
      operating: cf.operating.total.total,
      investing: cf.investing.total.total,
      financing: figures(fin),
      financingTotal: cf.financing.total.total,
      netChange: cf.netChange.total,
    },
    {
      netProfit: '20000.00',
      adjustment: {
        total: '-12000.00',
        accounts: [
          [acc('4110'), '-9000.00'],
          [acc('4120'), '-3000.00'],
        ],
      },
      operating: '4000.00',
      investing: '-9000.00',
      financing: {
        total: '12000.00',
        accounts: [
          [acc('4110'), '9000.00'],
          [acc('4120'), '3000.00'],
        ],
      },
      financingTotal: '12000.00',
      netChange: '7000.00',
    },
    '10,000 + 3,000 − 1,000 received for the roof: financing 12,000, operating 4,000; the pledge (no cash), the spring season and the release paid in one entry stay where they were'
  );
  t.equal(
    fin?.total,
    await oracleFinancing([ROOF]),
    'the oracle, from the ledger rows, agrees'
  );
  t.deepEqual(
    [adj?.label, fin?.label],
    [
      'Contributions restricted to long-lived assets',
      'Collections of contributions restricted to long-lived assets',
    ],
    "the lines' words"
  );
  t.equal(
    cf.closingCash.total,
    '7000.00',
    'closing cash 7,000: the change in cash, as the bank account says'
  );
  t.end();
});

test('monthly: each in its month; flagging the spring season moves its gift too', async (t) => {
  const m = await cashFlow({ periodicity: 'monthly', toDate: '2026-04-30' });
  t.deepEqual(
    lineOf(m.financing.lines, 'restrictedLongLivedReceipts')?.amounts,
    ['0.00', '0.00', '13000.00', '-1000.00'],
    'March 13,000; April the refund, −1,000'
  );
  const changed = await write('update_donor_restriction', {
    name: SPRING,
    longLivedAssets: true,
  });
  t.deepEqual(
    [changed.changed, changed.restriction.longLivedAssets],
    [true, true],
    'update_donor_restriction marks it, recorded'
  );
  const after = await cashFlow();
  t.deepEqual(
    [
      lineOf(after.financing.lines, 'restrictedLongLivedReceipts')?.total,
      await oracleFinancing([ROOF, SPRING]),
      after.netChange.total,
    ],
    ['14000.00', '14000.00', '7000.00'],
    'its 2,000 moves too; the change in cash the same'
  );
  await write('update_donor_restriction', {
    name: SPRING,
    longLivedAssets: false,
  });
  t.end();
});

test('verifier-2 r117: a gift in an entry that also pays cash out moves in full; a refund in an entry that also takes cash in moves back in full', async (t) => {
  // A gift for the roof and a salary paid, one entry, one bank: 500 net.
  await post('2027-03-01', [
    { account: bank, debit: '2000.00' },
    { account: acc('4110'), credit: '2000.00', donorRestriction: ROOF },
    { account: acc('5100'), debit: '1500.00' },
    { account: bank, credit: '1500.00' },
  ]);
  // An unrestricted gift and a roof refund, one entry: 400 net in.
  await post('2027-05-01', [
    { account: bank, debit: '1000.00' },
    { account: acc('4110'), credit: '1000.00' },
    { account: acc('4110'), debit: '600.00', donorRestriction: ROOF },
    { account: bank, credit: '600.00' },
  ]);
  const cf = await cashFlow({ fromDate: '2027-01-01', toDate: '2027-12-31' });
  t.deepEqual(
    {
      netProfit: cf.operating.netProfit.total,
      adjustment: figures(
        lineOf(cf.operating.adjustments, 'restrictedLongLivedContributions')
      ),
      operating: cf.operating.total.total,
      financing: figures(
        lineOf(cf.financing.lines, 'restrictedLongLivedReceipts')
      ),
      netChange: cf.netChange.total,
    },
    {
      netProfit: '900.00',
      adjustment: { total: '-1400.00', accounts: [[acc('4110'), '-1400.00']] },
      operating: '-500.00',
      financing: { total: '1400.00', accounts: [[acc('4110'), '1400.00']] },
      netChange: '900.00',
    },
    "2027: the roof's 2,000 received in financing though the entry's net cash is 500, the 1,500 salary in operating; the 600 refunded out of financing though the entry took 400 in net"
  );
  const m = await cashFlow({
    fromDate: '2027-01-01',
    toDate: '2027-05-31',
    periodicity: 'monthly',
  });
  t.deepEqual(
    lineOf(m.financing.lines, 'restrictedLongLivedReceipts')?.amounts,
    ['0.00', '0.00', '2000.00', '0.00', '-600.00'],
    'by month: March 2,000, May −600'
  );
  // Note 1: the list's currency is the company's (SystemSettings).
  t.equal(
    (await read('list_donor_restrictions', { status: 'all' })).currency,
    'USD',
    "list_donor_restrictions answers the company's currency, USD"
  );
  t.end();
});

test('lead r118 (#78 with r117): a EUR loan repaid at a loss and at a gain in the entries that take roof gifts; a roof refund paid from a EUR bank', async (t) => {
  // Accounts for the year (made up): a EUR loan (27: borrowings), a EUR
  // bank, an exchange gain on income (so the generated gain is an income
  // row, with no restriction) and the chart's 6960 for a loss.
  const make = async (
    name: string,
    parentAccount: string,
    extra: Record<string, unknown>
  ) => {
    const rootType = await fyo.getValue('Account', parentAccount, 'rootType');
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType,
        isGroup: false,
        ...extra,
      })
      .sync();
  };
  const LOAN = 'EUR Loan (sample)';
  const EUR_BANK = 'EUR Bank (sample)';
  const GAIN = 'Exchange gain (sample)';
  await make(LOAN, 'Liabilities', { accountNumber: '2710', currency: 'EUR' });
  await make(EUR_BANK, acc('1020'), { accountType: 'Bank', currency: 'EUR' });
  await make(GAIN, acc('4900'), { accountNumber: '4940' });
  await write('update_accounting_settings', {
    exchangeGainAccount: GAIN,
    exchangeLossAccount: acc('6960'),
  });

  await post('2028-01-10', [
    { account: bank, debit: '5500.00' },
    { account: LOAN, foreignCredit: '5000', exchangeRate: '1.10' },
  ]);
  await post('2028-01-20', [
    { account: EUR_BANK, foreignDebit: '2000', exchangeRate: '1.10' },
    { account: bank, credit: '2200.00' },
  ]);
  // One entry: a 3,000 roof gift, and EUR 2,000 of the loan (book 2,200)
  // repaid at 1.15: 2,300 paid, a 100 loss.
  await post('2028-03-01', [
    { account: bank, debit: '3000.00' },
    { account: acc('4110'), credit: '3000.00', donorRestriction: ROOF },
    { account: LOAN, foreignDebit: '2000', exchangeRate: '1.15' },
    { account: bank, credit: '2300.00' },
  ]);
  // One entry: a 1,000 roof gift, and EUR 1,000 (book 1,100) repaid at
  // 1.05: 1,050 paid, a 50 gain (an income row, not the roof's).
  await post('2028-05-01', [
    { account: bank, debit: '1000.00' },
    { account: acc('4110'), credit: '1000.00', donorRestriction: ROOF },
    { account: LOAN, foreignDebit: '1000', exchangeRate: '1.05' },
    { account: bank, credit: '1050.00' },
  ]);
  // A roof refund of EUR 1,000 paid from the EUR bank at 1.15: 1,150
  // paid; the bank posts its book 1,100 and its own 50 gain (r98).
  await post('2028-07-01', [
    { account: acc('4110'), debit: '1150.00', donorRestriction: ROOF },
    { account: EUR_BANK, foreignCredit: '1000', exchangeRate: '1.15' },
  ]);

  const year = { fromDate: '2028-01-01', toDate: '2028-12-31' };
  const cf = await cashFlow(year);
  const adj = (key: string) => figures(lineOf(cf.operating.adjustments, key));
  t.deepEqual(
    {
      netProfit: cf.operating.netProfit.total,
      realised: adj('realisedExchange'),
      onCash: adj('realisedExchangeOnCash'),
      longLivedAdj: adj('restrictedLongLivedContributions'),
      operating: cf.operating.total.total,
      borrowings: figures(lineOf(cf.financing.lines, 'borrowings')),
      longLived: figures(
        lineOf(cf.financing.lines, 'restrictedLongLivedReceipts')
      ),
      financing: cf.financing.total.total,
      exchangeEffect: cf.exchangeEffect.total,
      netChange: cf.netChange.total,
    },
    {
      netProfit: '2850.00',
      realised: { total: '50.00', accounts: [[LOAN, '50.00']] },
      onCash: { total: '-50.00', accounts: [] },
      longLivedAdj: {
        total: '-2850.00',
        accounts: [[acc('4110'), '-2850.00']],
      },
      operating: '0.00',
      borrowings: { total: '2150.00', accounts: [[LOAN, '2150.00']] },
      longLived: { total: '2850.00', accounts: [[acc('4110'), '2850.00']] },
      financing: '5000.00',
      exchangeEffect: '50.00',
      netChange: '5050.00',
    },
    '2028: the loan at the 2,300 and 1,050 paid, its 100 loss and 50 gain out of operating; the roof gifts 4,000 in full, the refund at the 1,150 paid (not the EUR bank’s book 1,100); operating 0'
  );
  const m = await cashFlow({ ...year, periodicity: 'monthly' });
  t.deepEqual(
    {
      borrowings: lineOf(m.financing.lines, 'borrowings')?.amounts.slice(0, 7),
      longLived: lineOf(
        m.financing.lines,
        'restrictedLongLivedReceipts'
      )?.amounts.slice(0, 7),
      operating: m.operating.total.amounts.slice(0, 7),
    },
    {
      borrowings: [
        '5500.00',
        '0.00',
        '-2300.00',
        '0.00',
        '-1050.00',
        '0.00',
        '0.00',
      ],
      longLived: [
        '0.00',
        '0.00',
        '3000.00',
        '0.00',
        '1000.00',
        '0.00',
        '-1150.00',
      ],
      operating: ['0.00', '0.00', '0.00', '0.00', '0.00', '0.00', '0.00'],
    },
    'by month: March and May each both moves, July the refund at the cash paid'
  );
  for (const periodicity of ['yearly', 'quarterly', 'monthly']) {
    const p = await cashFlow({ ...year, periodicity });
    const sum = (a: string[]) =>
      (a.reduce((x, v) => x + Math.round(Number(v) * 100), 0) / 100).toFixed(2);
    t.deepEqual(
      [
        sum(lineOf(p.financing.lines, 'borrowings').amounts),
        sum(lineOf(p.financing.lines, 'restrictedLongLivedReceipts').amounts),
        sum(p.operating.total.amounts),
        sum(p.netChange.amounts),
      ],
      ['2150.00', '2850.00', '0.00', '5050.00'],
      `${periodicity}: the periods add up to the year`
    );
  }
  t.end();
});

test("lead r119 (verifier-2 r118 shape C): a roof refund paid from the EUR bank below its book rate and partly off a pledge moves the cash paid at the day's rate", async (t) => {
  const EUR_BANK = 'EUR Bank (sample)';
  // A 2,000 roof pledge.
  await post('2029-02-01', [
    { account: acc('1150'), debit: '2000.00', party: DONOR },
    { account: acc('4110'), credit: '2000.00', donorRestriction: ROOF },
  ]);
  // A 1,420 roof refund: EUR 1,000 from the EUR bank at 1.00 (1,000 paid;
  // the bank's book 1,100, so its own 100 loss) and 420 off the pledge.
  await post('2029-03-01', [
    { account: acc('4110'), debit: '1420.00', donorRestriction: ROOF },
    { account: EUR_BANK, foreignCredit: '1000', exchangeRate: '1.00' },
    { account: acc('1150'), credit: '420.00', party: DONOR },
  ]);
  const year = { fromDate: '2029-01-01', toDate: '2029-12-31' };
  const cf = await cashFlow(year);
  const adj = (key: string) =>
    lineOf(cf.operating.adjustments, key)?.total ?? null;
  t.deepEqual(
    {
      netProfit: cf.operating.netProfit.total,
      onCash: adj('realisedExchangeOnCash'),
      longLivedAdj: adj('restrictedLongLivedContributions'),
      operating: cf.operating.total.total,
      longLived: lineOf(cf.financing.lines, 'restrictedLongLivedReceipts')
        ?.total,
      exchangeEffect: cf.exchangeEffect.total,
      netChange: cf.netChange.total,
    },
    {
      netProfit: '480.00',
      onCash: '100.00',
      longLivedAdj: '1000.00',
      operating: '0.00',
      longLived: '-1000.00',
      exchangeEffect: '-100.00',
      netChange: '-1100.00',
    },
    "2029: the refund's cash at the 1,000 paid (not the bank's book 1,100, nor 1,200 with its loss read as a gain); the pledge's 420 no cash; operating 0"
  );
  const m = await cashFlow({ ...year, periodicity: 'monthly' });
  t.deepEqual(
    {
      longLived: lineOf(
        m.financing.lines,
        'restrictedLongLivedReceipts'
      )?.amounts.slice(0, 3),
      operating: m.operating.total.amounts.slice(0, 3),
    },
    {
      longLived: ['0.00', '0.00', '-1000.00'],
      operating: ['0.00', '0.00', '0.00'],
    },
    'by month: the pledge moves nothing; March −1,000; operating 0'
  );
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
