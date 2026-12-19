/**
 * Issue 237 round 2: manual journal entries (spec 04 §4.3, §4.6, §4.7,
 * §4.10; worked example 6.2; acceptance checks 4, 5 and 12).
 *
 * - Company S (Singapore, SGD, calendar year): a year of monthly sales
 *   invoices and supported month-end accruals by `books-agent`, a director's
 *   loan (JV-0205), then December's three manual entries: JV-0310 (three
 *   markers), JV-0311 (supported, no finding) and JV-0312 (all eight
 *   markers, a UI draft by the owner, self-approved, posted 13 days late).
 *   The December population by origin class; the draft tool's warning;
 *   JV-0310 cancelled and replaced by JV-0315 (supported by its file, not
 *   by its link alone); JV-0320 in January sees the pair as known.
 * - Company H (Singapore, books from 2026-12-01): a manual entry on
 *   2026-12-31 can't be judged for pairs (30 days of history).
 *
 * The file runs on its own clock (tests/pinClock.ts): each document is
 * posted on its own day, as the worked example's history says, so
 * POSTED_LATE reads real approval times. The clock and env the file loaded
 * with are put back at teardown.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { resolveSetupWizardOptions } from 'server/core';
import { UI_DRAFT_TOOLS, uiDraftInput } from 'server/routes/uiDrafts';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { MARKERS } from '../controls/journal';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setSourcesDir } from '../sources/store';

// The history starts in January 2026; each posting moves the clock on to
// its own day (at()).
pinClock('2026-01-02T09:00:00+08:00');
const LOADED = {
  Date: globalThis.Date,
  env: Object.fromEntries(
    ['PACIOLI_TEST_NOW', 'PACIOLI_TEST_CLOCK_OFFSET', 'NODE_OPTIONS'].map(
      (k) => [k, process.env[k]]
    )
  ),
};
const at = (day: string) => pinClock(`${day}T15:00:00+08:00`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Fyo = ReturnType<typeof getTestFyo>;
const APPROVER_TOKEN = 'test-approver-token-237-journal-entries';
const OWNER = 'Sam Owner';
const AGENT = 'books-agent';
const JE = 'JournalEntry';
const sources = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-237je-'));

const S = getTestFyo({ postingGate: approvalsPostingGate });
const H = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `t237je-${tool}-${++seq}`,
    agentId: AGENT,
    reason: '237 r2 test',
    ...input,
  });
const log = (fyo: Fyo, fromDate: string, toDate: string, extra = {}) =>
  read(fyo, 'get_control_findings', { fromDate, toDate, ...extra });

const approver = (
  fyo: Fyo,
  method: string,
  route: { id?: string; action?: string },
  body: unknown = undefined
) =>
  handleApprovalsRequest(
    {
      method,
      ...route,
      body,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

async function pdf(text: string): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]).drawText(text);
  return Buffer.from(await doc.save()).toString('base64');
}
const sha256 = (base64: string) =>
  createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');
const attach = async (fyo: Fyo, name: string, label: string) =>
  write(fyo, 'attach_source', {
    schemaName: JE,
    name,
    fileName: `${label}.pdf`,
    mediaType: 'application/pdf',
    contentBase64: await pdf(`Synthetic ${label}`),
  });

type Line = [account: string, debit: string, credit: string];
const lines = (ls: Line[]) =>
  ls.map(([account, debit, credit]) => ({
    account,
    ...(debit ? { debit } : {}),
    ...(credit ? { credit } : {}),
  }));
const draftJe = (
  fyo: Fyo,
  date: string,
  ls: Line[],
  userRemark?: string,
  extra: Record<string, unknown> = {}
) =>
  write(fyo, 'create_draft_journal_entry', {
    date,
    entryType: 'Journal Entry',
    lines: lines(ls),
    ...(userRemark !== undefined ? { userRemark } : {}),
    ...extra,
  });

/** The owner approves (not self: the agent drafted it); posted on `day`. */
async function post(
  fyo: Fyo,
  schemaName: string,
  name: string,
  day: string,
  action?: string
) {
  at(day);
  const req = await write(fyo, 'request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: OWNER,
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  return action === 'cancel'
    ? write(fyo, 'cancel_document', { schemaName, name })
    : write(fyo, 'submit_document', { schemaName, name });
}

/** The owner drafts it in the UI, asks, approves it (self) and posts it. */
async function ownerEntry(
  fyo: Fyo,
  date: string,
  ls: Line[],
  userRemark: string | undefined,
  postedOn: string,
  file?: string
) {
  at(date);
  const { input } = uiDraftInput({
    date,
    entryType: 'Journal Entry',
    lines: lines(ls),
    ...(userRemark !== undefined ? { userRemark } : {}),
    draftedBy: OWNER,
    idempotencyKey: `t237je-ui-${++seq}`,
  });
  const drafted = (
    await invokeAgentTool(fyo, UI_DRAFT_TOOLS['journal-entry'], input)
  ).result as Any;
  if (file) await attach(fyo, drafted.name, file);
  at(postedOn);
  const asked = await approver(
    fyo,
    'POST',
    { action: 'request' },
    { draftedBy: OWNER, reason: 'my entry', schemaName: JE, name: drafted.name }
  );
  const id = asked.payload.approval.id;
  const decided = await approver(
    fyo,
    'POST',
    { id, action: 'decide' },
    {
      decision: 'approve',
      approverId: OWNER,
      approverKind: 'human',
      reason: 'my own entry, checked',
    }
  );
  const posted = await approver(
    fyo,
    'POST',
    { id, action: 'post' },
    { postedBy: OWNER }
  );
  return {
    name: drafted.name as string,
    drafted,
    selfApproved: decided.payload.approval?.selfApproved,
    status: [asked.status, decided.status, posted.status],
  };
}

async function company(fyo: Fyo, name: string) {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: name,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const [account, parentAccount] of [
    ['Consulting Fees', 'Expenses-Operating'],
    ['Accrued Liabilities', 'Accruals'],
    ["Director's Loan", 'Loans-Current'],
  ])
    await write(fyo, 'create_account', {
      name: account,
      parentAccount,
      isGroup: false,
    });
  await write(fyo, 'create_party', { name: 'S Customer', role: 'Customer' });
  await write(fyo, 'create_item', {
    name: 'S Advisory',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Cost of Sales',
    tax: null,
  });
}

const monthEnd = (m: number) =>
  new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10);
const doc = {} as Record<string, string>;
const reqDraftAnswer = {} as Record<string, Any>;

test('setup S: a year of invoices and supported accruals, a director’s loan', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  setSourcesDir(sources);
  await company(S, 'Straits Advisory Pte Ltd');
  for (let m = 1; m <= 11; m++) {
    const mm = String(m).padStart(2, '0');
    at(`2026-${mm}-15`);
    const inv = await write(S, 'create_draft_sales_invoice', {
      party: 'S Customer',
      date: `2026-${mm}-15`,
      items: [{ item: 'S Advisory', quantity: 1, rate: '9000.00', tax: null }],
    });
    await post(S, 'SalesInvoice', inv.name, `2026-${mm}-15`);
    const end = monthEnd(m);
    at(end);
    const acc = await draftJe(
      S,
      end,
      [
        ['Consulting Fees', '4800.00', ''],
        ['Accrued Liabilities', '', '4800.00'],
      ],
      `Consulting accrual ${mm}/2026 per supplier invoice`
    );
    await attach(S, acc.name, `consulting-invoice-2026-${mm}`);
    await post(S, JE, acc.name, end);
    if (m === 6) {
      const loan = await draftJe(
        S,
        '2026-06-30',
        [
          ['Bank', '15000.00', ''],
          ["Director's Loan", '', '15000.00'],
        ],
        "director's loan advanced to the company, per loan agreement"
      );
      await attach(S, loan.name, 'loan-agreement');
      await post(S, JE, loan.name, '2026-06-30');
      doc.jv0205 = loan.name;
    }
  }
  t.pass('S has eleven months of history');
});

test('December: JV-0311 (supported), JV-0310 (the draft warns), JV-0312 (the owner, late, self-approved)', async (t) => {
  at('2026-12-29');
  const jv311 = await draftJe(
    S,
    '2026-12-29',
    [
      ['Bank', '2350.75', ''],
      ['Other Income', '', '2350.75'],
    ],
    'interest per bank advice Dec'
  );
  reqDraftAnswer.jv311 = jv311;
  await attach(S, jv311.name, 'bank-advice-dec');
  await post(S, JE, jv311.name, '2026-12-29');
  doc.jv0311 = jv311.name;

  at('2026-12-31');
  const jv310 = await draftJe(
    S,
    '2026-12-31',
    [
      ['Consulting Fees', '5000.00', ''],
      ['Accrued Liabilities', '', '5000.00'],
    ],
    'accrual'
  );
  doc.jv0310 = jv310.name;
  t.deepEqual(
    jv310.controlFindings?.map((f: Any) => [f.rule, f.markers]),
    [
      [
        'UNSUPPORTED_MANUAL_JE',
        ['PERIOD_END', 'ROUND_AMOUNT', 'LITTLE_DESCRIPTION'],
      ],
    ],
    'the draft answer warns, read as if posted: attach its source first'
  );
  t.deepEqual(
    jv311.controlFindings?.map((f: Any) => [f.rule, f.markers]),
    [['UNSUPPORTED_MANUAL_JE', ['PERIOD_END', 'SELDOM_USED_ACCOUNT']]],
    'JV-0311’s draft answer, before its file: unsupported; 29 Dec is in the last 3 days; Bank (1 earlier document) and Other Income seldom used; 2,350.75 not round; no pair (a cash side)'
  );
  await post(S, JE, jv310.name, '2026-12-31');

  const jv312 = await ownerEntry(
    S,
    '2026-12-30',
    [
      ["Director's Loan", '20000.00', ''],
      ['Sales Income', '', '20000.00'],
    ],
    undefined,
    '2027-01-12'
  );
  t.deepEqual(jv312.status, [201, 200, 200], 'asked, approved, posted');
  t.equal(jv312.selfApproved, true, 'self-approved');
  doc.jv0312 = jv312.name;
  t.end();
});

test('check 4: December’s findings, markers, order and population (6.2)', async (t) => {
  at('2027-01-12');
  const dec = await log(S, '2026-12-01', '2026-12-31', {
    rules: ['UNSUPPORTED_MANUAL_JE', 'UNUSUAL_PAIR'],
  });
  t.deepEqual(
    dec.findings.map((f: Any) => [f.rule, f.subject[0].name, f.markers]),
    [
      ['UNSUPPORTED_MANUAL_JE', doc.jv0312, [...MARKERS]],
      [
        'UNSUPPORTED_MANUAL_JE',
        doc.jv0310,
        ['PERIOD_END', 'ROUND_AMOUNT', 'LITTLE_DESCRIPTION'],
      ],
      ['UNUSUAL_PAIR', doc.jv0312, undefined],
    ],
    'JV-0312 with all eight first, then JV-0310 with three; JV-0312’s new pair; JV-0311 none'
  );
  const [f312, f310, pair] = dec.findings;
  t.deepEqual(
    f312.facts.seldomUsedAccounts,
    ["Director's Loan"],
    'only Director’s loan is seldom used (1 earlier document); Sales has 11'
  );
  t.deepEqual(
    [
      f312.facts.origin,
      f312.facts.drafter,
      f312.facts.drafterKind,
      f312.facts.approver,
      f312.facts.postedOn,
    ],
    ['manual', `human:${OWNER}`, 'person', OWNER, '2027-01-12'],
    'JV-0312: drafted in the UI by the owner, approved by the owner, posted 12 January'
  );
  t.deepEqual(
    [f310.facts.drafter, f310.facts.drafterKind, f310.facts.postedOn],
    [AGENT, 'agent', '2026-12-31'],
    'JV-0310: the agent’s, posted on its date'
  );
  t.deepEqual(
    pair.facts.pairs.map((p: Any) => [p.debit, p.credit]),
    [["Director's Loan", 'Sales Income']],
    'check 5: the new pair Dr Director’s loan / Cr Sales'
  );
  t.ok(
    f312.reason.en.includes('approved by the person who drafted it') &&
      f312.reason.vi.length > 0,
    `the owner's sentence (en, vi): ${f312.reason.en}`
  );
  t.deepEqual(
    dec.population.journalEntries,
    {
      total: 3,
      classes: [
        { class: 'manual', by: 'agent', count: 2 },
        { class: 'manual', by: 'person', count: 1 },
        { class: 'unknown', count: 0 },
      ],
      manualOrUnknown: { examined: 3, supported: 1, openingEntries: 0 },
    },
    'the population of 6.2: 3 entries, 2 by the agent, 1 by a person, 1 supported'
  );
  t.equal(
    dec.population.journalEntries.classes.reduce(
      (n: number, c: Any) => n + c.count,
      0
    ),
    dec.population.journalEntries.total,
    'check 12: the classes sum to the period’s entries'
  );
  t.deepEqual(
    [dec.counts.UNSUPPORTED_MANUAL_JE, dec.counts.UNUSUAL_PAIR],
    [
      { open: 2, dismissed: 0, resolved: 0 },
      { open: 1, dismissed: 0, resolved: 0 },
    ],
    '3 open'
  );
  t.deepEqual(dec.cannotCheck, {}, 'nothing December can’t check');
  t.end();
});

test('check 7 (round 3): JV-0312 dismissed by the owner who drafted and approved it: samePersonAs [approver, drafter]', async (t) => {
  at('2027-01-12');
  const dec = await log(S, '2026-12-01', '2026-12-31', {
    rules: ['UNSUPPORTED_MANUAL_JE'],
  });
  const f = dec.findings.find((x: Any) => x.subject[0].name === doc.jv0312);
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'control-finding-answer',
      body: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        fingerprint: f.fingerprint,
        answer: 'dismissed',
        category: 'correctAsBooked',
        note: 'the director lent the sales cash back, as agreed',
        approverId: OWNER,
        approverKind: 'human',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => S }
  )) as Any;
  t.deepEqual(
    [r.status, r.payload.answer?.samePerson, r.payload.answer?.samePersonAs],
    [200, true, ['approver', 'drafter']],
    'the owner drafted it on the page and approved it'
  );
  // Taken back, so the checks below read December as before.
  const back = (await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'control-finding-answer',
      body: {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        fingerprint: f.fingerprint,
        answer: 'undone',
        note: 'reopened for the year-end review',
        approverId: OWNER,
        approverKind: 'human',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => S }
  )) as Any;
  t.equal(back.status, 200, 'and taken back');
  t.end();
});

test('check 4: JV-0310 cancelled, JV-0315 replaces it: resolved, naming JV-0315; a link alone supports nothing', async (t) => {
  await post(S, JE, doc.jv0310, '2027-01-13', 'cancel');
  at('2027-01-13');
  const jv315 = await draftJe(
    S,
    '2026-12-31',
    [
      ['Consulting Fees', '5000.00', ''],
      ['Accrued Liabilities', '', '5000.00'],
    ],
    'December consulting accrual per invoice',
    { links: [{ schemaName: JE, name: doc.jv0310 }] }
  );
  t.deepEqual(
    jv315.controlFindings?.map((f: Any) => f.rule),
    ['UNSUPPORTED_MANUAL_JE'],
    'with only its link to JV-0310 (another journal entry): still unsupported'
  );
  await attach(S, jv315.name, 'consulting-invoice-2026-12');
  await post(S, JE, jv315.name, '2027-01-13');
  doc.jv0315 = jv315.name;
  const dec = await log(S, '2026-12-01', '2026-12-31', {
    rules: ['UNSUPPORTED_MANUAL_JE'],
    status: 'all',
  });
  const f310 = dec.findings.find((f: Any) => f.subject[0].name === doc.jv0310);
  t.deepEqual(
    [f310?.status, f310?.resolvedBy],
    ['resolved', [{ schemaName: JE, name: doc.jv0315 }]],
    'JV-0310’s finding is resolved, naming JV-0315'
  );
  t.notOk(
    dec.findings.some((f: Any) => f.subject[0].name === doc.jv0315),
    'JV-0315 is supported (its file)'
  );
  t.deepEqual(
    [
      dec.population.journalEntries.total,
      dec.population.journalEntries.manualOrUnknown,
    ],
    [3, { examined: 3, supported: 2, openingEntries: 0 }],
    'December now: JV-0311, JV-0312, JV-0315; JV-0310 cancelled, so not counted'
  );
  t.end();
});

test('check 5: JV-0320 a week later uses the pair JV-0312 made: no unusual pair', async (t) => {
  const jv320 = await ownerEntry(
    S,
    '2027-01-06',
    [
      ["Director's Loan", '3000.00', ''],
      ['Sales Income', '', '3000.00'],
    ],
    'director collected a customer receipt',
    '2027-01-14',
    'customer-receipt-note'
  );
  t.deepEqual(jv320.status, [201, 200, 200], 'posted');
  const jan = await log(S, '2027-01-01', '2027-01-31', { status: 'all' });
  t.deepEqual(
    jan.findings.filter((f: Any) => f.subject[0].name === jv320.name),
    [],
    'no finding: supported, and the pair was seen on 2026-12-30'
  );
  t.end();
});

test('check 5: company H, books from 2026-12-01: a pair can’t be judged on 30 days', async (t) => {
  await company(H, 'Harbour Studio Pte Ltd');
  at('2026-12-01');
  const inv = await write(H, 'create_draft_sales_invoice', {
    party: 'S Customer',
    date: '2026-12-01',
    items: [{ item: 'S Advisory', quantity: 1, rate: '1200.00', tax: null }],
  });
  await post(H, 'SalesInvoice', inv.name, '2026-12-01');
  // Posted 14 days on, but within its own month: not late.
  at('2026-12-02');
  const early = await draftJe(
    H,
    '2026-12-02',
    [
      ['General Expenses', '310.40', ''],
      ['Accrued Liabilities', '', '310.40'],
    ],
    'cleaning accrued for early December'
  );
  await post(H, JE, early.name, '2026-12-16');
  doc.h1202 = early.name;
  at('2026-12-31');
  const e = await draftJe(
    H,
    '2026-12-31',
    [
      ['General Expenses', '800.00', ''],
      ['Accrued Liabilities', '', '800.00'],
    ],
    'office costs accrued for December'
  );
  await post(H, JE, e.name, '2026-12-31');
  const dec = await log(H, '2026-12-01', '2026-12-31');
  t.deepEqual(
    dec.cannotCheck.UNUSUAL_PAIR,
    [{ reason: 'tooLittleHistory', count: 2 }],
    'cannotCheck: too little history (2 Dec and 31 Dec)'
  );
  t.notOk(
    dec.findings.some((f: Any) => f.rule === 'UNUSUAL_PAIR'),
    'and no pair finding'
  );
  t.end();
});

test('the edges, in H: the last 3 days, 10 days late, 10 characters, a round 1,000; a missing file', async (t) => {
  const entry = async (date: string, amount: string, remark: string) =>
    (
      await draftJe(
        H,
        date,
        [
          ['General Expenses', amount, ''],
          ['Accrued Liabilities', '', amount],
        ],
        remark
      )
    ).name as string;
  at('2026-12-31');
  const b28 = await entry('2026-12-28', '1000.00', 'accrued 12');
  const b22 = await entry('2026-12-22', '999.50', 'accrued 9');
  const b21 = await entry('2026-12-21', '999.50', 'accrued December 21');
  const kept = await entry(
    '2026-12-15',
    '450.25',
    'cleaning per invoice 15/12'
  );
  const bytes = await pdf('Synthetic cleaning invoice');
  await write(H, 'attach_source', {
    schemaName: JE,
    name: kept,
    fileName: 'cleaning.pdf',
    mediaType: 'application/pdf',
    contentBase64: bytes,
  });
  for (const name of [b28, b22, b21, kept])
    await post(H, JE, name, '2027-01-01');
  // The file listed on the entry, gone from the data folder.
  fs.rmSync(path.join(sources, sha256(bytes)));
  const dec = await log(H, '2026-12-01', '2026-12-31', {
    rules: ['UNSUPPORTED_MANUAL_JE'],
  });
  const of = (name: string) =>
    dec.findings.find((f: Any) => f.subject[0].name === name);
  const late = (name: string) =>
    of(name)?.markers.filter((m: string) =>
      [
        'PERIOD_END',
        'POSTED_LATE',
        'ROUND_AMOUNT',
        'LITTLE_DESCRIPTION',
      ].includes(m)
    );
  t.deepEqual(
    late(b28),
    ['ROUND_AMOUNT'],
    '28 Dec: not in the last 3 days; posted 4 days on; 1,000 is round; 10 characters is enough'
  );
  t.deepEqual(
    late(b22),
    ['LITTLE_DESCRIPTION'],
    '22 Dec posted 1 Jan: exactly 10 days, not late; 9 characters is little; 999.50 not round'
  );
  t.deepEqual(late(b21), ['POSTED_LATE'], '21 Dec posted 1 Jan: 11 days, late');
  t.deepEqual(
    late(doc.h1202),
    [],
    '2 Dec posted 16 Dec: 14 days on, but within December: not late'
  );
  t.deepEqual(
    [of(b21)?.facts.seldomUsedAccounts, of(b22)?.facts.seldomUsedAccounts],
    [['Accrued Liabilities', 'General Expenses'], undefined],
    'before 21 Dec each account has exactly 2 documents (2 and 15 Dec): seldom; before 22 Dec, 3: not'
  );
  t.deepEqual(
    [of(kept)?.facts.sourceFilesMissing, of(kept)?.rule],
    [1, 'UNSUPPORTED_MANUAL_JE'],
    'a source file listed but not kept supports nothing, and is counted'
  );
  t.end();
});

test('spec 04 check 4 (H) and 7.16: opening entries are left out; an entry written outside the tools with nothing attached is a finding', async (t) => {
  at('2027-01-02');
  const openings: string[] = [];
  for (const [account, amount] of [
    ['Bank', '50000.00'],
    ['Equipment-Office', '12000.00'],
  ]) {
    const opening = await write(H, 'create_draft_journal_entry', {
      date: '2026-12-01',
      entryType: 'Opening Entry',
      lines: lines([
        [account, amount, ''],
        ['Share Capital', '', amount],
      ]),
      // The second brings in other balances beside the first.
      ...(openings.length ? { besideOpening: [...openings] } : {}),
    });
    t.notOk(
      (opening.controlFindings ?? []).some(
        (f: Any) => f.rule === 'UNSUPPORTED_MANUAL_JE'
      ),
      `${account}: its draft answer has no manual-entry finding`
    );
    await post(H, JE, opening.name, '2027-01-02');
    openings.push(opening.name);
  }
  // Written outside the tools: no tool call names it, so origin unknown.
  const outside = H.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: '2026-12-10',
    userRemark: 'office costs moved between accounts',
    accounts: [
      {
        account: 'General Expenses',
        debit: H.pesa('75.00'),
        credit: H.pesa(0),
      },
      {
        account: 'Accrued Liabilities',
        debit: H.pesa(0),
        credit: H.pesa('75.00'),
      },
    ],
  });
  await outside.sync();
  await post(H, JE, outside.name as string, '2027-01-02');
  const dec = await log(H, '2026-12-01', '2026-12-31', {
    rules: ['UNSUPPORTED_MANUAL_JE'],
  });
  const of = (name: string) =>
    dec.findings.filter((f: Any) => f.subject[0].name === name);
  t.deepEqual(
    openings.map((n) => of(n)),
    [[], []],
    'neither opening entry is a finding'
  );
  t.deepEqual(
    of(outside.name as string).map((f: Any) => [f.rule, f.facts.origin]),
    [['UNSUPPORTED_MANUAL_JE', 'unknown']],
    'the entry written outside the tools: a finding, origin unknown'
  );
  t.equal(
    dec.population.journalEntries.manualOrUnknown.openingEntries,
    2,
    'the population says two opening entries were left out'
  );
  t.ok(
    dec.population.journalEntries.classes.find(
      (c: Any) => c.class === 'manual' && c.by === 'agent'
    ).count >= 2,
    'and still counts them, as manual by the agent'
  );
  t.end();
});

test('read-only and repeatable: the same books give the same log', async (t) => {
  const a = await log(S, '2026-12-01', '2026-12-31', { status: 'all' });
  const b = await log(S, '2026-12-01', '2026-12-31', { status: 'all' });
  t.deepEqual(a, b, 'byte for byte');
  t.end();
});

test('spec 04 check 13: POSTED_LATE by the company’s day, whatever the process time zone (Singapore midnight)', async (t) => {
  // Both entries dated 20 November; their approvals are consumed ten
  // minutes apart around midnight in Singapore (UTC+8): 30 November 23:50
  // (10 days on, not late) and 1 December 00:10 (11 days, late). In Ho Chi
  // Minh City (UTC+7) and Los Angeles both are 30 November, so only the
  // company's day tells them apart.
  const names: string[] = [];
  for (const [remark, postedAt] of [
    ['accrued fees for November', '2026-11-30T23:50:00+08:00'],
    ['accrued rent for November', '2026-12-01T00:10:00+08:00'],
  ]) {
    at('2026-11-20');
    const je = await draftJe(
      H,
      '2026-11-20',
      [
        ['General Expenses', '777.70', ''],
        ['Accrued Liabilities', '', '777.70'],
      ],
      remark
    );
    const req = await write(H, 'request_approval', {
      schemaName: JE,
      name: je.name,
    });
    await decideApproval(
      H,
      req.approval.id,
      {
        decision: 'approve',
        approverId: OWNER,
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    pinClock(postedAt);
    await write(H, 'submit_document', { schemaName: JE, name: je.name });
    names.push(je.name as string);
  }
  at('2026-12-02');
  const nov = await log(H, '2026-11-01', '2026-11-30', {
    rules: ['UNSUPPORTED_MANUAL_JE'],
  });
  t.deepEqual(
    names.map((name) =>
      nov.findings
        .find((f: Any) => f.subject[0].name === name)
        ?.markers.includes('POSTED_LATE')
    ),
    [false, true],
    `${
      process.env.TZ ?? 'local'
    }: 23:50 on the 30th is on time, 00:10 on the 1st late`
  );
  t.end();
});

test('teardown', async (t) => {
  setSourcesDir(null);
  fs.rmSync(sources, { recursive: true, force: true });
  await S.close();
  await H.close();
  globalThis.Date = LOADED.Date;
  for (const [k, v] of Object.entries(LOADED.env))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
