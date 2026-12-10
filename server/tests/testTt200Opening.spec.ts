/**
 * #110-4 (agent r186): create_draft_opening_from_tt200, a Circular 200
 * trial balance at 2025-12-31 opened on a Circular 99 company's chart.
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from 'agent-tools/batches';
import { AgentToolError } from 'agent-tools/errors';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-tt200-open-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

const opened: Fyo[] = [];
/** A date as its local calendar day (a posting date is a local midnight). */
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
let tt99: Fyo;
let tt133: Fyo;
const who = { agentId: 'tt200-open-agent', reason: 'TT200 to TT99 test' };
let seq = 0;
const k = (label: string) => `tt200-open-${label}-${++seq}`;
const CUSTOMER = 'Khách hàng Mẫu (synthetic)';
const SUPPLIER = 'Nhà cung cấp Mẫu (synthetic)';

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Công ty Mẫu ${organizationType}`,
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}
async function run(
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function refusal(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await run(fyo, 'create_draft_opening_from_tt200', {
      idempotencyKey: k('open'),
      ...who,
      ...input,
    });
    return null;
  } catch (e) {
    return e as AgentToolError;
  }
}
const open = (fyo: Fyo, input: Record<string, unknown>, key = k('open')) =>
  run(fyo, 'create_draft_opening_from_tt200', {
    idempotencyKey: key,
    ...who,
    ...input,
  });

/** A TT200 trial balance at 2025-12-31: 590,000,000 each side. */
const BALANCES = [
  { account: '1111', debit: '50000000' },
  { account: '1121', debit: '300000000' },
  { account: '131', debit: '120000000', party: CUSTOMER },
  { account: '1388', debit: '80000000' },
  { account: '2413', debit: '40000000' },
  { account: '331', credit: '90000000', party: SUPPLIER },
  { account: '3388', credit: '60000000' },
  { account: '4111', credit: '300000000' },
  { account: '441', credit: '50000000' },
  { account: '412', credit: '10000000' },
  { account: '4211', credit: '80000000' },
];
const ANSWERS = {
  bccCapital: [{ from: '1388', amount: '30000000' }],
  upgradeWork: '25000000',
  dividendsPayable: [{ from: '3388', amount: '20000000' }],
  currencyChange412: '4000000',
};
const MAP = [{ from: '4111', to: '41111' }];
const INPUT = {
  date: '2026-01-01',
  balances: BALANCES,
  answers: ANSWERS,
  accountMap: MAP,
};

test('setup: a tt99 company and a tt133 one, with a customer and a supplier', async (t) => {
  tt99 = await company('tt99');
  tt133 = await company('tt133');
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await run(tt99, 'create_party', {
      idempotencyKey: k('party'),
      ...who,
      name,
      role,
    });
  t.ok(tt99 && tt133, 'set up');
});

test('refused: not a tt99 company; before 2026; debits ≠ credits', async (t) => {
  const e133 = await refusal(tt133, {
    ...INPUT,
    balances: BALANCES.filter((b) => !b.party),
  });
  t.equal(e133?.details?.reason, 'TT99_ONLY', `tt133: ${e133?.message}`);
  const early = await refusal(tt99, { ...INPUT, date: '2025-12-31' });
  t.equal(
    early?.details?.reason,
    'TT99_NOT_IN_FORCE',
    'a date before 2026-01-01'
  );
  const off = await refusal(tt99, {
    ...INPUT,
    balances: [
      ...BALANCES.slice(0, -1),
      { account: '4211', credit: '79999999' },
    ],
  });
  t.deepEqual(
    [off?.code, off?.details?.field, off?.details?.difference],
    ['VALIDATION_ERROR', 'balances', '1.00'],
    'debits ≠ credits: refused with the difference'
  );
});

test('not ready: removed accounts, questions, unmapped codes and P&L balances, all in one refusal', async (t) => {
  const e = await refusal(tt99, {
    date: '2026-01-01',
    balances: [
      ...BALANCES,
      { account: '161', debit: '7000000' },
      { account: '611', debit: '3000000' },
      { account: '6422', debit: '1000000' },
      { account: '466', credit: '11000000' },
    ],
  });
  t.equal(e?.details?.reason, 'TT200_OPENING_NOT_READY', e?.message);
  t.deepEqual(
    (e?.details?.removed as Any[]).map((x) => [x.account, x.balance, x.side]),
    [
      ['161', '7000000.00', 'debit'],
      ['611', '3000000.00', 'debit'],
    ],
    'removed: 161 and 611, with their balances'
  );
  t.deepEqual(
    (e?.details?.questions as Any[]).map((q) => q.field),
    [
      'answers.bccCapital',
      'answers.upgradeWork',
      'answers.dividendsPayable',
      'answers.currencyChange412',
    ],
    'the four facts asked, never guessed'
  );
  t.ok(
    (e?.details?.questions as Any[]).every((q) =>
      /Art\. (29|30\(3\))/.test(q.cite)
    ),
    'each with its article'
  );
  t.deepEqual(
    (e?.details?.unmapped as Any[]).map((x) => [x.account, x.reason]),
    [['4111', 'group']],
    '4111 is a group on Circular 99: unmapped'
  );
  t.deepEqual(
    (e?.details?.notClosed as Any[]).map((x) => x.account),
    ['6422'],
    'an expense balance: close 2025 first'
  );
  t.ok(
    /161/.test(e!.message) && /accountMap/.test(e!.message),
    'the words name them'
  );
});

test('answers that don’t fit are refused on their field', async (t) => {
  const big = await refusal(tt99, {
    ...INPUT,
    answers: { ...ANSWERS, bccCapital: [{ from: '1388', amount: '80000001' }] },
  });
  t.equal(
    big?.details?.field,
    'answers.bccCapital[0]',
    `more than 1388: ${big?.message}`
  );
  const wrong = await refusal(tt99, {
    ...INPUT,
    answers: { ...ANSWERS, dividendsPayable: [{ from: '331', amount: '1' }] },
  });
  t.equal(
    wrong?.details?.field,
    'answers.dividendsPayable[0]',
    'not a 338 balance'
  );
  const stray = await refusal(tt99, {
    ...INPUT,
    accountMap: [...MAP, { from: '1122', to: '1122' }],
  });
  t.equal(
    stray?.details?.field,
    'accountMap[1].from',
    'a map for a code with no balance'
  );
});

// verify2 r119 S3-1: last year's profit (TT200 4212) opens on 4211.
test('4212 opens on 4211 (Appendix II: profit to the end of last year); accountMap overrides', async (t) => {
  const withProfit = [
    ...BALANCES,
    { account: '1112', debit: '15000000' },
    { account: '4212', credit: '15000000' },
  ];
  const dry = await open(tt99, {
    ...INPUT,
    balances: withProfit,
    dryRun: true,
  });
  const line = (r: Any, code: string) =>
    (r.lines as Any[]).find((l) => l.account === code);
  t.deepEqual(
    [line(dry, '4211')?.credit, line(dry, '4212')],
    ['99000000.00', undefined],
    '4211: 80,000,000 + 15,000,000 + the 412 currency 4,000,000; nothing on 4212'
  );
  t.ok(
    (dry.moves as Any[]).some(
      (m) => m.from === '4212' && m.to === '4211' && /Appendix II/.test(m.rule)
    ),
    'a move with its rule'
  );
  const kept = await open(tt99, {
    ...INPUT,
    balances: withProfit,
    accountMap: [...MAP, { from: '4212', to: '4212' }],
    dryRun: true,
  });
  t.equal(line(kept, '4212')?.credit, '15000000.00', 'mapped: kept on 4212');
});

test('the draft: Art. 29 and 30(3) moves, the rest by code, totals equal; dry run first', async (t) => {
  const dry = await open(tt99, { ...INPUT, dryRun: true });
  t.deepEqual(
    [dry.created, dry.document],
    [false, null],
    'dry run: nothing created'
  );
  const r = await open(tt99, INPUT);
  t.equal(r.created, true, 'created');
  t.equal(r.drafts.length, 1, 'one draft');
  t.deepEqual(r.lines, dry.lines, 'the same lines as the dry run');
  const by = Object.fromEntries(
    (r.lines as Any[]).map((l) => [
      `${l.account}${l.party ? `/${l.party}` : ''}`,
      l.debit !== '0.00' ? `D${l.debit}` : `C${l.credit}`,
    ])
  );
  t.deepEqual(
    by,
    {
      '1111': 'D50000000.00',
      '1121': 'D300000000.00',
      [`131/${CUSTOMER}`]: 'D120000000.00',
      '1388': 'D50000000.00',
      '2281': 'D30000000.00',
      '2413': 'D15000000.00',
      '2414': 'D25000000.00',
      [`331/${SUPPLIER}`]: 'C90000000.00',
      '3388': 'C40000000.00',
      '332': 'C20000000.00',
      '41111': 'C300000000.00',
      '4118': 'C50000000.00',
      '412': 'C6000000.00',
      '4211': 'C84000000.00',
    },
    'every line: the moves, the map and the rest by code'
  );
  t.equal(r.debitTotal, '590000000.00', 'totals equal: 590,000,000');
  t.deepEqual(
    (r.moves as Any[]).map((m) => [m.from, m.to, m.amount, m.side]),
    [
      ['1388', '2281', '30000000.00', 'debit'],
      ['2413', '2414', '25000000.00', 'debit'],
      ['3388', '332', '20000000.00', 'credit'],
      ['412', '4211', '4000000.00', 'credit'],
      ['441', '4118', '50000000.00', 'credit'],
    ],
    'moves, each with its rule'
  );
  t.ok(
    (r.moves as Any[]).every((m) => /^Art\. (29|30\(3\))/.test(m.rule)),
    'rules cite the article'
  );
  const je = await tt99.doc.getDoc('JournalEntry', r.document);
  t.deepEqual(
    [je.entryType, je.submitted, localDay(je.date as Date)],
    ['Opening Entry', false, '2026-01-01'],
    'a draft Opening Entry on 2026-01-01'
  );

  const again = await open(tt99, INPUT);
  t.deepEqual(
    [again.created, again.existing, again.document],
    [false, true, r.document],
    'the same input again: the same draft'
  );
  const other = await refusal(tt99, {
    ...INPUT,
    answers: { ...ANSWERS, currencyChange412: '0' },
  });
  t.equal(
    other?.code,
    'CONFLICT',
    'a different opening for the date: CONFLICT'
  );
  // agent r194 (verifier-2 r126 S3 1): a later day while one is live.
  const later = await refusal(tt99, { ...INPUT, date: '2026-01-02' });
  t.equal(
    later?.code,
    'CONFLICT',
    'an opening on a later day while one is live: CONFLICT'
  );
  // verifier-2 r127 S3-1 (agent r195): an EARLIER day than a live one is
  // refused too, named with its date (another tt99 company, its opening on
  // 2026-01-05, since nothing here may be before 2026-01-01).
  const t2 = await company('tt99');
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await run(t2, 'create_party', {
      idempotencyKey: k('party'),
      ...who,
      name,
      role,
    });
  const jan5 = await open(t2, { ...INPUT, date: '2026-01-05' });
  const earlier = await refusal(t2, INPUT);
  t.deepEqual(
    [
      earlier?.code,
      String(earlier?.message).includes(jan5.document),
      /2026-01-05/.test(String(earlier?.message)),
    ],
    ['CONFLICT', true, true],
    'an opening on an earlier day while one is live: CONFLICT, naming it and its date'
  );

  // Through the gate like any other draft.
  const req = await run(tt99, 'request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name: r.document }],
  });
  await decideBatch(
    tt99,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run(tt99, 'submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(out.posted, 1, 'approved and posted');
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
