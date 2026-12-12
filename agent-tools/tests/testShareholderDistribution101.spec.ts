/**
 * #101 part 3 (agent r203b): draft_shareholder_distribution.
 *
 * An S corporation with two shareholders (A 60 shares, C 40) and a C
 * corporation:
 * - one entry, Dr Shareholder Distributions (party = the shareholder) / Cr
 *   the bank; the account made on first use; a draft, posted only through
 *   approval;
 * - the checks, listed and never refused: no wages that year, out of
 *   proportion (A alone: 100 % of the distributions against 60 % of the
 *   share-days; then C's brings them in line), the AAA not known yet;
 * - refused: a C corporation, a party holding no shares, an expense account
 *   as the bank, a zero amount.
 * All names and figures are made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  ensureSCorpAccounts,
  SHAREHOLDER_DISTRIBUTIONS,
} from 'models/sCorp/accounts';
import { SHAREHOLDING } from 'models/sCorp/shareholding';
import { ORGANIZATION_TYPE_CHANGE } from 'models/organizationType';
import { approvalHash, loadProjected } from '../approvals';
import {
  distributionChecksOfEntry,
  inWords,
  percentOf,
} from '../tools/shareholderDistribution';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-distribution-101';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const A = 'Shareholder A (synthetic)';
const C = 'Shareholder C (synthetic)';
const X = 'Not a shareholder (synthetic)';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Distribution Draft ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  for (const name of [A, C, X])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  opened.push(fyo);
  return fyo;
}

const holding = (fyo: Fyo, party: string, shares: number, from: string) =>
  fyo.doc
    .getNewDoc(SHAREHOLDING, {
      party,
      shares,
      effectiveFrom: parseCalendarDate(from),
      kind: 'issued',
      changeDate: parseCalendarDate(from),
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    } as DocValueMap)
    .sync();

async function bankOf(fyo: Fyo): Promise<string> {
  const [bank] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return bank.name;
}

const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `dist-101-${++seq}`,
      agentId: 'dist-agent',
      reason: 'issue 101 test',
      ...input,
    })
  ).result as Any;
async function fails(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await write(fyo, 'draft_shareholder_distribution', input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error('draft_shareholder_distribution unexpectedly succeeded');
}

async function approveAndSubmit(fyo: Fyo, name: string) {
  const req = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  const d = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
}

const check = (out: Any, name: string) =>
  (out.checks as Any[]).find((c) => c.check === name);

let s: Fyo;
let bank = '';

test('setup: an S corporation, A 60 shares and C 40 from the year start', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  s = await company('s-corp');
  await holding(s, A, 60, '2026-01-01');
  await holding(s, C, 40, '2026-01-01');
  bank = await bankOf(s);
  t.equal(
    await s.db.exists(ModelNameEnum.Account, SHAREHOLDER_DISTRIBUTIONS),
    false,
    'no Shareholder Distributions account before the first one'
  );
  t.end();
});

test('a distribution to A: one entry, Dr Shareholder Distributions (A) / Cr the bank; a draft; the checks listed', async (t) => {
  const out = await write(s, 'draft_shareholder_distribution', {
    party: A,
    amount: '600.00',
    date: '2026-06-15',
    bankAccount: bank,
  });
  const je = await s.doc.getDoc(ModelNameEnum.JournalEntry, out.name);
  t.deepEqual(
    (je.accounts as Any[]).map((l) => [
      l.account,
      Number(l.debit?.float ?? 0),
      Number(l.credit?.float ?? 0),
      l.party || null,
    ]),
    [
      [SHAREHOLDER_DISTRIBUTIONS, 600, 0, A],
      [bank, 0, 600, null],
    ],
    'one entry: Dr Shareholder Distributions naming A, Cr the bank'
  );
  t.deepEqual(
    [
      je.submitted,
      out.distribution.accountCreated,
      await s.getValue(
        ModelNameEnum.Account,
        SHAREHOLDER_DISTRIBUTIONS,
        'rootType'
      ),
    ],
    [false, true, 'Equity'],
    'a draft, not posted; the account made, an equity account (never an expense)'
  );
  t.deepEqual(
    (out.checks as Any[]).map((c) => [c.check, c.status]),
    [
      ['wages', 'listed'],
      ['proportion', 'listed'],
      ['aaa', 'unknown'],
    ],
    'the three checks: no wages in 2026, out of proportion, the AAA not known yet'
  );
  t.ok(
    /No wages were paid in 2026/.test(check(out, 'wages').words),
    'wages: the words'
  );
  const a = (check(out, 'proportion').details.shareholders as Any[]).find(
    (x) => x.party === A
  );
  t.deepEqual(
    [a.distributionPercent, a.sharePercent],
    ['100.0000', '60.0000'],
    'A: 100 % of the distributions, 60 % of the share-days'
  );
  t.deepEqual(
    [check(out, 'aaa').status, /can't be told/.test(check(out, 'aaa').words)],
    ['unknown', true],
    'aaa: unknown for 2026 (the summary has no 2026 figures yet), in words'
  );
  await approveAndSubmit(s, out.name);
  const rows = (await s.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: { account: SHAREHOLDER_DISTRIBUTIONS, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.party, Number(r.debit)]),
    [[A, 600]],
    'posted through approval: on the ledger with A as party'
  );
  t.end();
});

test("then C's 400: in proportion (60/40), the account found", async (t) => {
  const out = await write(s, 'draft_shareholder_distribution', {
    party: C,
    amount: '400.00',
    date: '2026-07-01',
    bankAccount: bank,
  });
  t.deepEqual(
    [out.distribution.accountCreated, check(out, 'proportion').status],
    [false, 'clear'],
    'A 600 posted + C 400 drafted: 60 % and 40 %, as the share-days'
  );
  t.end();
});

test('refusals: a C corporation, a party with no shares, an expense account, a zero amount', async (t) => {
  const c = await company('c-corp');
  const notS = await fails(c, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: await bankOf(c),
  });
  t.deepEqual(
    [
      notS.code,
      notS.details?.reason,
      await c.db.exists(ModelNameEnum.Account, SHAREHOLDER_DISTRIBUTIONS),
    ],
    ['BUSINESS_RULE_VIOLATION', 'NOT_S_CORPORATION', false],
    'a C corporation: refused, nothing made'
  );
  // r203b2 S3-1 (Product/UX): the type in words, never the stored code;
  // with an election later, the day it starts.
  t.equal(
    String(notS.message),
    "On 2026-06-15 this company was a C corporation. Only an S corporation's distributions are drafted here; a C corporation's dividends are another entry. Nothing was drafted.",
    'C corporation, no election: in words, no raw type code'
  );
  await c.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: parseCalendarDate('2027-01-01'),
      fromType: 'c-corp',
      toType: 's-corp',
      approverId: 'Owner (synthetic)',
      reason: 'S election (synthetic)',
    } as DocValueMap)
    .sync();
  const early = await fails(c, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: await bankOf(c),
  });
  t.deepEqual(
    [String(early.message), early.details?.sCorporationFrom],
    [
      'On 2026-06-15 this company was a C corporation. It is an S corporation from 2027-01-01: date the distribution on or after then. Nothing was drafted.',
      '2027-01-01',
    ],
    'an S election later: the day it starts, and to date it on or after then'
  );
  // task w1212 (k113 follow-up 6): an entry's date is read as its own
  // calendar day, not by toISOString (the day before, east of UTC, where
  // fyo holds the date at local midnight). On the S election's first day
  // the entry carries checks.
  const firstDay = await distributionChecksOfEntry(c, {
    date: parseCalendarDate('2027-01-01'),
    accounts: [
      { account: SHAREHOLDER_DISTRIBUTIONS, party: A, debit: 10, credit: 0 },
    ],
  });
  t.ok(
    Array.isArray(firstDay),
    'an entry on the S election’s first day has its checks, in any time zone'
  );
  const nobody = await fails(s, {
    party: X,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: bank,
  });
  t.deepEqual(
    [nobody.code, nobody.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOT_A_SHAREHOLDER'],
    'a party holding no shares: refused'
  );
  const expense = (
    (await s.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
    })) as Any[]
  )[0].name as string;
  const asExpense = await fails(s, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: expense,
  });
  const issue = (asExpense.details?.issues ?? [])[0];
  t.deepEqual(
    [asExpense.code, issue?.field],
    ['VALIDATION_ERROR', 'bankAccount'],
    'an expense account: refused'
  );
  t.ok(
    /never an expense/.test(String(issue?.message)),
    'in words: never an expense'
  );
  const zero = await fails(s, {
    party: A,
    amount: '0',
    date: '2026-06-15',
    bankAccount: bank,
  });
  t.deepEqual(
    [zero.code, (zero.details?.issues ?? []).map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['amount']],
    'zero: refused'
  );
  t.end();
});

/** A posted journal entry on `fyo`: [account, debit, credit, party?]. */
async function post(
  fyo: Fyo,
  date: string,
  rows: [string, number, number, string?][]
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  await je.submit();
  return je;
}

test('verifier r149 S3-1: the proportion counts this fiscal year only, live rows only, net of a return', async (t) => {
  // An S corporation like the first, ungated so the fixture posts
  // directly: A 600 posted; for C, 500 posted, 100 of it returned (a credit
  // naming C), 3,000 posted and cancelled, and 5,000 in the next fiscal
  // year. Only 400 counts.
  const j = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(j, {
      companyName: 'Distribution J (synthetic)',
      bankName: 'Synthetic Bank',
      country: 'United States',
      organizationType: 's-corp',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as NewCompanyOptions),
    j
  );
  opened.push(j);
  for (const name of [A, C])
    await j.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await holding(j, A, 60, '2026-01-01');
  await holding(j, C, 40, '2026-01-01');
  await ensureSCorpAccounts(j);
  const jBank = await bankOf(j);
  await post(j, '2026-06-15', [
    [SHAREHOLDER_DISTRIBUTIONS, 600, 0, A],
    [jBank, 0, 600],
  ]);
  await post(j, '2026-08-01', [
    [SHAREHOLDER_DISTRIBUTIONS, 500, 0, C],
    [jBank, 0, 500],
  ]);
  await post(j, '2026-08-02', [
    [jBank, 100, 0],
    [SHAREHOLDER_DISTRIBUTIONS, 0, 100, C],
  ]);
  const cancelled = await post(j, '2026-08-03', [
    [SHAREHOLDER_DISTRIBUTIONS, 3000, 0, C],
    [jBank, 0, 3000],
  ]);
  await cancelled.cancel();
  await post(j, '2027-01-05', [
    [SHAREHOLDER_DISTRIBUTIONS, 5000, 0, C],
    [jBank, 0, 5000],
  ]);
  const out = await write(j, 'draft_shareholder_distribution', {
    party: C,
    amount: '200.00',
    date: '2026-09-01',
    bankAccount: jBank,
  });
  const p = check(out, 'proportion');
  t.deepEqual(
    (p.details.shareholders as Any[]).map((x) => [
      x.party,
      x.distributions,
      x.distributionPercent,
      x.sharePercent,
      x.difference,
    ]),
    [
      [A, '600.00', '50.0000', '60.0000', '-10.0000'],
      [C, '600.00', '50.0000', '40.0000', '10.0000'],
    ],
    'C: 500 − 100 + this 200 = 600 (the cancelled and the next year’s left out); 50/50 against 60/40'
  );
  t.deepEqual(
    [p.status, p.details.year],
    ['listed', '2026-01-01'],
    'listed, for the fiscal year starting 2026-01-01'
  );
  t.ok(
    String(p.words).startsWith(
      `After this one, the fiscal year's distributions (2026-01-01 to 2026-12-31) are 50.00% to ${A}, 50.00% to ${C}; their shares are 60.00%, 40.00% of the share-days.`
    ),
    `the words: ${p.words}`
  );
  t.end();
});

test('r203b2 S4: percentages rounded half up, not truncated', (t) => {
  t.deepEqual(
    [
      percentOf(6000n, 7000n),
      percentOf(1000n, 7000n),
      percentOf(11000n, 41000n),
      percentOf(1n, 3n),
      percentOf(2n, 3n),
    ],
    ['85.7143', '14.2857', '26.8293', '33.3333', '66.6667'],
    '6,000 / 7,000 is 85.7143 (85.71428…); the two add to 100'
  );
  t.end();
});

test('verifier r149 S4: a foreign bank account is refused in words, with one to use', async (t) => {
  const parent = (await s.getValue('Account', bank, 'parentAccount')) as string;
  await s.doc
    .getNewDoc('Account', {
      name: 'Euro Bank (synthetic)',
      parentAccount: parent,
      rootType: 'Asset',
      accountType: 'Bank',
      currency: 'EUR',
      isGroup: false,
    } as DocValueMap)
    .sync();
  const eur = await fails(s, {
    party: A,
    amount: '10.00',
    date: '2026-06-15',
    bankAccount: 'Euro Bank (synthetic)',
  });
  const issue = (eur.details?.issues ?? [])[0];
  t.deepEqual(
    [eur.code, issue?.field],
    ['VALIDATION_ERROR', 'bankAccount'],
    'refused on bankAccount'
  );
  // agent r209 (R159d): the one suggested is in the company currency,
  // never the foreign account refused.
  t.equal(
    issue?.message,
    `"Euro Bank (synthetic)" is in EUR; a distribution is drafted in the company currency. Use a Bank or Cash account, such as ${bank}.`,
    'the words, suggesting a company-currency bank'
  );
  t.end();
});

/* ---- Y: a 2025 S corporation, for wages (payroll codes) and the AAA ---- */
const B = 'Shareholder B (synthetic)';
let y: Fyo;
let yBank = '';

async function settings(fyo: Fyo, body: Any) {
  return (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'figures (synthetic)',
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
}

test('Y setup: 2025, A 60 / B 10 / C 30; A paid wages as E001, C stated as E009 with none, B no code; opening AAA 1,000; sales 50,000', async (t) => {
  // Ungated: the setup posts directly; the distributions are drafted and
  // approved through the tools all the same.
  y = getTestFyo();
  const options = await resolveSetupWizardOptions(y, {
    companyName: 'Distribution Y (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 's-corp',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, y);
  opened.push(y);
  for (const name of [A, B, C])
    await y.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await holding(y, A, 60, '2025-01-01');
  await holding(y, B, 10, '2025-01-01');
  await holding(y, C, 30, '2025-01-01');
  yBank = await bankOf(y);
  const mapping = await write(y, 'set_payroll_mapping', {
    name: 'P',
    preset: 'us-payroll',
    states: ['CA'],
    localities: [],
    expenseAccount: 'Salary',
    bankAccount: yBank,
    keepEmployeeTotals: true,
  });
  const header = mapping.mapping.sheetHeader as string[];
  const row: Record<string, string> = {
    code: 'E001',
    gross_pay: '5000',
    fit_withheld: '500',
    ss_employee: '310',
    medicare_employee: '72.50',
    state_withheld_CA: '200',
    net_pay: '3917.50',
    fit_wages: '5000',
    ss_wages: '5000',
    medicare_wages: '5000',
    futa_wages: '5000',
    suta_wages_CA: '5000',
  };
  const run = await write(y, 'import_payroll_run', {
    mapping: 'P',
    period: '2025-03',
    content: [
      header.join(','),
      header.map((h) => row[h] ?? '0').join(','),
    ].join('\n'),
    paymentDate: '2025-03-28',
  });
  await (await y.doc.getDoc('JournalEntry', run.journalEntry.name)).submit();
  await post(y, '2025-05-01', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  for (const [party, payrollCode] of [
    [A, 'E001'],
    [C, 'E009'],
  ])
    t.equal(
      (await settings(y, { shareholderPayrollCode: { party, payrollCode } }))
        .status,
      200,
      `${party}: payroll code ${payrollCode}`
    );
  t.equal(
    (
      await settings(y, {
        sCorpOpeningAAA: { fiscalYear: '2025', amount: '1000' },
      })
    ).status,
    200,
    'opening AAA 1,000 stated'
  );
  t.end();
});

test('Y, S3-3: wages read by the stated payroll code; the AAA from the 1120-S summary', async (t) => {
  const a = await write(y, 'draft_shareholder_distribution', {
    party: A,
    amount: '600.00',
    date: '2025-06-15',
    bankAccount: yBank,
  });
  const wa = check(a, 'wages');
  t.deepEqual(
    [wa.status, wa.details.shareholders, wa.details.noPayroll],
    ['clear', [{ party: A, payrollCode: 'E001', wages: '5000.00' }], false],
    'A (E001): 5,000 of wages in 2025: clear'
  );
  const aa = check(a, 'aaa');
  const cents = (v: string) => Math.round(Number(v) * 100);
  t.deepEqual(
    [
      aa.status,
      aa.details.year,
      cents(aa.details.aaa) - cents(aa.details.after),
      aa.details.beyond,
      aa.details.opening,
    ],
    ['clear', '2025-01-01', 60000, '0.00', { amount: '1000.00', by: 'stated' }],
    'the AAA: 600 less after this one; not beyond; the stated opening'
  );
  t.ok(
    Number(aa.details.aaa) > 40000,
    `the year so far is in it (opening 1,000 + sales 50,000 − payroll): ${aa.details.aaa}`
  );
  // agent r207 (Product/UX r206 S4): amounts in the words as printed;
  // details stay plain.
  t.ok(
    String(wa.words).includes('was paid 5,000.00 in wages in 2025'),
    `wages words: ${wa.words}`
  );
  t.ok(
    String(aa.words).includes(
      `is ${inWords(
        aa.details.aaa
      )} before this one (the year so far) and ${inWords(
        aa.details.after
      )} after it`
    ) && /\d,\d{3}\.\d\d before/.test(String(aa.words)),
    `AAA words: ${aa.words}`
  );

  const c = await write(y, 'draft_shareholder_distribution', {
    party: C,
    amount: '100000.00',
    date: '2025-06-15',
    bankAccount: yBank,
  });
  const wc = check(c, 'wages');
  t.deepEqual(
    [wc.status, wc.details.shareholders],
    ['listed', [{ party: C, payrollCode: 'E009', wages: '0.00' }]],
    'C (E009): no wages in 2025: listed'
  );
  t.ok(
    String(wc.words).includes(
      '(payroll code E009) was paid no wages in 2025 (W-2 box 1)'
    ),
    'in the 1120-S check’s words'
  );
  const ac = check(c, 'aaa');
  t.deepEqual(
    [ac.status, ac.details.after, cents(ac.details.beyond)],
    ['listed', '0.00', 10000000 - cents(ac.details.aaa)],
    'C’s 100,000 (A’s 600 is a draft, not counted): beyond the AAA by 100,000 less the AAA; after, 0'
  );
  t.ok(
    String(ac.words).includes(
      `this one goes ${inWords(ac.details.beyond)} beyond it`
    ) && /goes \d{2},\d{3}\.\d\d beyond/.test(String(ac.words)),
    `AAA beyond, words: ${ac.words}`
  );

  const b = await write(y, 'draft_shareholder_distribution', {
    party: B,
    amount: '50.00',
    date: '2025-06-15',
    bankAccount: yBank,
  });
  const wb = check(b, 'wages');
  t.deepEqual(
    [wb.status, wb.details.shareholders, wb.details.toState],
    [
      'unknown',
      [{ party: B, payrollCode: null, wages: null }],
      { setting: 'shareholderPayrollCode', party: B },
    ],
    'B: no payroll code stated: unknown, and the setting named'
  );
  t.ok(
    String(wb.words).startsWith(`No payroll code is stated for ${B}`),
    'in words'
  );
  t.end();
});

test('S3-2: the checks ride with the approval, outside its hash, snapshot and signature', async (t) => {
  const out = await write(s, 'draft_shareholder_distribution', {
    party: A,
    amount: '700.00',
    date: '2026-07-01',
    bankAccount: bank,
  });
  const req = await write(s, 'request_approval', {
    schemaName: 'JournalEntry',
    name: out.name,
  });
  const get = async () =>
    (
      (await handleApprovalsRequest(
        { method: 'GET', id: req.approval.id, body: {}, headers: auth },
        { getFyo: () => s }
      )) as { status: number; payload: Any }
    ).payload.approval as Any;
  const view = await get();
  t.deepEqual(
    view.distributionChecks,
    out.checks,
    'the approval carries the draft’s checks, as at the request'
  );
  const row = (await s.db.get('AgentApproval', req.approval.id)) as Any;
  const doc = await loadProjected(s, 'JournalEntry', out.name);
  t.equal(
    row.contentHash,
    approvalHash(doc, 'submit'),
    'contentHash is the document’s own: the checks are not in it'
  );
  t.notOk(
    /distributionChecks|"checks"|proportion/.test(String(row.snapshot)) ||
      /proportion/.test(String(row.posting)),
    'nor in the snapshot or the posting'
  );
  const d = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: auth,
    },
    { getFyo: () => s }
  )) as { status: number; payload: Any };
  t.equal(d.status, 200, 'approved');
  // Changing the shown checks changes nothing that is signed.
  await s.db.update('AgentApproval', {
    name: req.approval.id,
    distributionChecks: JSON.stringify([]),
  });
  const after = await get();
  t.deepEqual(
    [after.effectiveStatus, after.snapshotValid],
    ['approved', true],
    'the signature and snapshot still hold with the checks changed: they are display only'
  );
  await write(s, 'submit_document', {
    schemaName: 'JournalEntry',
    name: out.name,
  });
  t.equal(
    (await s.doc.getDoc('JournalEntry', out.name)).submitted,
    true,
    'and it posts'
  );

  const plain = await write(s, 'create_draft_journal_entry', {
    date: '2026-07-02',
    lines: [
      { account: 'Cash', debit: '10.00' },
      { account: 'Sales', credit: '10.00' },
    ],
  });
  const plainReq = await write(s, 'request_approval', {
    schemaName: 'JournalEntry',
    name: plain.name,
  });
  const plainView = (
    (await handleApprovalsRequest(
      { method: 'GET', id: plainReq.approval.id, body: {}, headers: auth },
      { getFyo: () => s }
    )) as { payload: Any }
  ).payload.approval;
  t.equal(
    'distributionChecks' in plainView,
    false,
    'any other approval has no distributionChecks'
  );
  t.end();
});

test('verifier r151 S3-1 P4: with earlier distributions past the AAA, this one is beyond it by its own amount at most', async (t) => {
  // Y is ungated: a 1,000,000 distribution to C, posted, takes the AAA to 0.
  await post(y, '2025-08-01', [
    [SHAREHOLDER_DISTRIBUTIONS, 1000000, 0, C],
    [yBank, 0, 1000000],
  ]);
  const out = await write(y, 'draft_shareholder_distribution', {
    party: A,
    amount: '50.00',
    date: '2025-08-15',
    bankAccount: yBank,
  });
  const aaa = check(out, 'aaa');
  t.deepEqual(
    [aaa.status, aaa.details.aaa, aaa.details.after, aaa.details.beyond],
    ['listed', '0.00', '0.00', '50.00'],
    'beyond is this one’s 50, not the year’s whole excess'
  );
  t.end();
});

test('verifier r151 S3-1 P3/P7, S4-1: a return, an entry with two distribution lines and a cancel request carry no checks', async (t) => {
  const viewOf = async (id: string) =>
    (
      (await handleApprovalsRequest(
        { method: 'GET', id, body: {}, headers: auth },
        { getFyo: () => s }
      )) as { payload: Any }
    ).payload.approval as Any;
  const ask = async (name: string, action?: string) =>
    (
      await write(s, 'request_approval', {
        schemaName: 'JournalEntry',
        name,
        ...(action ? { action } : {}),
      })
    ).approval.id as string;

  const ret = await write(s, 'create_draft_journal_entry', {
    date: '2026-07-10',
    lines: [
      { account: bank, debit: '25.00' },
      { account: SHAREHOLDER_DISTRIBUTIONS, credit: '25.00', party: A },
    ],
  });
  t.equal(
    'distributionChecks' in (await viewOf(await ask(ret.name))),
    false,
    'P3: a return (a credit naming A): no checks'
  );
  const two = await write(s, 'create_draft_journal_entry', {
    date: '2026-07-11',
    lines: [
      { account: SHAREHOLDER_DISTRIBUTIONS, debit: '60.00', party: A },
      { account: SHAREHOLDER_DISTRIBUTIONS, debit: '40.00', party: C },
      { account: bank, credit: '100.00' },
    ],
  });
  t.equal(
    'distributionChecks' in (await viewOf(await ask(two.name))),
    false,
    'P7: two distribution lines in one entry: no checks (they would be one line’s)'
  );
  const one = await write(s, 'draft_shareholder_distribution', {
    party: A,
    amount: '10.00',
    date: '2026-07-12',
    bankAccount: bank,
  });
  const submitId = await ask(one.name);
  t.equal(
    Array.isArray((await viewOf(submitId)).distributionChecks),
    true,
    'its submit request carries them'
  );
  await approveAndSubmit(s, one.name);
  t.equal(
    'distributionChecks' in (await viewOf(await ask(one.name, 'cancel'))),
    false,
    'S4-1: a cancel request for it carries none'
  );
  t.end();
});

test('agent r208 (Product/UX r156 S3-3): party names for the owner, on GET settings only when asked', async (t) => {
  const answer = async (query: Record<string, string>) =>
    (await handleApprovalsRequest(
      { method: 'GET', action: 'settings', query, body: {}, headers: auth },
      { getFyo: () => s }
    )) as { status: number; payload: Any };
  const get = async (query: Record<string, string>) =>
    (await answer(query)).payload;
  // verifier r158 S4-3: the settings answer itself, not only no list.
  const plain = await answer({});
  t.deepEqual(
    [plain.status, plain.payload.success, plain.payload.parties],
    [200, true, undefined],
    'not asked: 200, the settings, no list'
  );
  t.deepEqual(
    (await get({ parties: 'SHAREHOLDER' })).parties,
    { names: [X, A, C], truncated: false },
    'matched anywhere, any case, sorted; names only'
  );
  const bulkParty = (i: number) =>
    s.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: `Bulk Party ${String(i).padStart(2, '0')} (synthetic)`,
        role: 'Both',
      })
      .sync();
  // verifier r158 S4-4: exactly 50 is all of them, not truncated.
  for (let i = 1; i <= 50; i++) await bulkParty(i);
  const fifty = (await get({ parties: 'bulk' })).parties;
  t.deepEqual(
    [fifty.names.length, fifty.truncated],
    [50, false],
    'exactly 50 match: all 50, not truncated'
  );
  await bulkParty(51);
  const bulk = (await get({ parties: 'bulk' })).parties;
  t.deepEqual(
    [bulk.names.length, bulk.names[0], bulk.names[49], bulk.truncated],
    [50, 'Bulk Party 01 (synthetic)', 'Bulk Party 50 (synthetic)', true],
    'at most 50; truncated says more match'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
