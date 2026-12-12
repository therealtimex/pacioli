/**
 * Pacioli (#111 P5, core2 r185): a Vietnamese company's profit remittance
 * (models/regionalModels/vn/profitRemittance.ts), the owner's year filings
 * (agent-tools/annualFiling.ts) and the approval steps
 * (agent-tools/remittance.ts).
 *
 * The clock isn't faked: "not paid yet" is a date after the company's
 * today, "paid" one on or before it, so every date here is from today or
 * from fiscal 2025, which has ended. Synthetic names and figures (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { companyToday } from 'models/companyTimeZone';
import {
  addWorkingDays,
  filingsOf,
  workingDaysBetween,
} from 'models/regionalModels/vn/profitRemittance';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-remittance-111-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2025 });

const who = { agentId: 'remit-agent', reason: 'remittance test' };
let seq = 0;
const k = (label: string) => `remit-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await run(tool, input);
    return null;
  } catch (e) {
    return e as AgentToolError;
  }
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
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
  return (
    await run('submit_batch', {
      idempotencyKey: k('sb'),
      ...who,
      batchId: req.batch.id,
    })
  ).posted as number;
}
async function journal(
  date: string,
  lines: Record<string, string>[],
  more: Record<string, unknown> = {}
) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines,
    ...more,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
const remit = (
  date: string,
  amount: string,
  more: Record<string, unknown> = {}
) =>
  journal(
    date,
    [
      { account: '4212', debit: amount },
      { account: '3388-05', credit: amount },
    ],
    { profitRemittanceYear: '2025', ...more }
  );
const record = (annualFiling: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        annualFiling,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'filed (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const BANK = '1121-02';
let today = '';
/** Not paid yet: a working day well after today. */
let later = '';

test('setup: the approver token; 2025 profit of 400,000,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  today = await companyToday(fyo);
  later = addWorkingDays(today, 30);
  t.equal(
    await post([
      await pair('2025-03-10', BANK, '5113-05', '1000000000'),
      await pair('2025-05-12', '64227', BANK, '600000000'),
    ]),
    2
  );
});

test('working days: Monday to Friday', (t) => {
  // 2026-03-03 is a Tuesday: 4, 5, 6 and 9 March.
  t.equal(workingDaysBetween('2026-03-03', '2026-03-09'), 4);
  t.equal(addWorkingDays('2026-03-03', 7), '2026-03-12', "Product/UX's PU3");
  t.end();
});

test('not paid yet, nothing done: refused at request, every condition named', async (t) => {
  const d = await remit(later, '100000000');
  const e = await refusal('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: d.name,
  });
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION', String(e?.message));
  t.equal(e?.details?.coreCode, 'REMITTANCE_YEAR_NOT_CLOSED');
  t.equal(
    e?.message,
    `name: This remittance can't be posted yet: the 2025 accounts aren't closed. Close 2025 first. This remittance can't be posted yet: the 2025 CIT finalization and the audited financial statements aren't recorded as filed. Record their filing dates first, in the approval page's settings, under Filings. This remittance can't be posted yet: no date is recorded for notifying the tax office. Fill in “Tax office notified on”. No approval was requested.`
  );
  const b = await refusal('request_batch_approval', {
    idempotencyKey: k('rb'),
    ...who,
    documents: [d],
  });
  t.ok(
    /2025 accounts aren't closed/.test(String(b?.message)),
    'the batch request too'
  );
});

test('the filings: recorded by the owner, in words; refusals save nothing', async (t) => {
  const future = await record({
    year: '2025',
    filing: 'citFinalization',
    filedOn: addWorkingDays(today, 2),
  });
  t.equal(future.status, 400);
  t.ok(
    /is after today, so it can't be recorded as filed yet\. Nothing was saved\./.test(
      future.payload.error?.message ?? JSON.stringify(future.payload)
    ),
    JSON.stringify(future.payload)
  );
  const early = await record({
    year: '2025',
    filing: 'citFinalization',
    filedOn: '2025-12-31',
  });
  t.equal(early.status, 400, 'on the year end itself');
  t.ok(
    JSON.stringify(early.payload).includes(
      '2025 ends on 2025-12-31, so its filing must be dated 2026-01-01 or later. Nothing was saved.'
    ),
    JSON.stringify(early.payload)
  );
  const notEnded = await record({
    year: String(Number(today.slice(0, 4)) + 1),
    filing: 'citFinalization',
    filedOn: today,
  });
  t.equal(notEnded.status, 400, 'a year that has not ended');

  const cit = await record({
    year: '2025',
    filing: 'citFinalization',
    filedOn: '2026-03-20',
  });
  t.equal(cit.status, 200);
  t.ok(
    /^Recorded: the 2025 CIT finalization, filed on 2026-03-20\. Recorded as /.test(
      cit.payload.annualFilingRequest.words
    ),
    cit.payload.annualFilingRequest.words
  );
  const same = await record({
    year: '2025',
    filing: 'citFinalization',
    filedOn: '2026-03-20',
  });
  t.equal(
    same.payload.annualFilingRequest.words,
    'Nothing changed: the 2025 CIT finalization is already recorded as filed on 2026-03-20.'
  );
  const audited = await record({
    year: '2025',
    filing: 'auditedStatements',
    filedOn: '2026-03-24',
  });
  t.equal(audited.status, 200);
  const corrected = await record({
    year: '2025',
    filing: 'auditedStatements',
    filedOn: '2026-03-25',
  });
  t.ok(
    /^Corrected: the 2025 audited financial statements are now recorded as filed on 2026-03-25 \(it was 2026-03-24\)\./.test(
      corrected.payload.annualFilingRequest.words
    ),
    corrected.payload.annualFilingRequest.words
  );
  const f = await filingsOf(fyo, '2025');
  t.deepEqual(
    [f.citFinalization?.filedOn, f.auditedStatements?.filedOn],
    ['2026-03-20', '2026-03-25'],
    'the latest record wins'
  );
  t.deepEqual(
    Object.keys(corrected.payload.settings.annualFilings),
    ['2025'],
    'settings show them'
  );
});

test('2025 closed', async (t) => {
  const drafts = (
    await run('create_draft_closing_entries', {
      idempotencyKey: k('close'),
      ...who,
      toDate: '2025-12-31',
    })
  ).drafts as Any[];
  t.ok(drafts.length > 0);
  t.equal(
    await post(
      drafts.map((d) => ({ schemaName: 'JournalEntry', name: d.name }))
    ),
    drafts.length
  );
});

test('not paid yet: losses and a late notice, with the earliest day', async (t) => {
  const n3 = (() => {
    // three working days before `later`
    let d = later;
    for (let i = 0; i < 3; i++) {
      const x = new Date(`${d}T00:00:00Z`);
      do x.setUTCDate(x.getUTCDate() - 1);
      while (x.getUTCDay() === 0 || x.getUTCDay() === 6);
      d = x.toISOString().slice(0, 10);
    }
    return d;
  })();
  const d = await remit(later, '500000000', { remittanceNoticeDate: n3 });
  const e = await refusal('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: d.name,
  });
  t.deepEqual(e?.details?.reasons, [
    'REMITTANCE_LEAVES_LOSSES',
    'REMITTANCE_NOTICE_TOO_LATE',
  ]);
  t.equal(
    e?.message,
    `name: This remittance can't be posted: it would leave accumulated losses of 100,000,000.00. Remit 400,000,000.00 or less. This remittance can't be posted: the tax office was notified on ${n3}, 3 working days before the payment on ${later}, and at least 7 are needed. Pay on ${addWorkingDays(
      n3,
      7
    )} or later. This count takes Monday to Friday as working days and doesn't skip public holidays, so allow for them. No approval was requested.`
  );
});

test('not paid yet, every condition met: requested, approved, posted', async (t) => {
  const d = await remit(later, '100000000', { remittanceNoticeDate: today });
  t.equal(await post([d]), 1);
});

test('paid already (on or before today), before its conditions: it posts, with the warning', async (t) => {
  // Paid 2026-03-16, before the CIT finalization was filed (03-20) and with
  // no notice: the lead's policy, 12-12.
  const d = await remit('2026-03-16', '50000000');
  const req = await run('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: d.name,
  });
  const shown = await run('get_approval', { id: req.approval.id });
  t.deepEqual(shown.remittancePaidEarly?.reasons, [
    'REMITTANCE_NOT_FILED',
    'REMITTANCE_NOT_FILED',
    'REMITTANCE_NO_NOTICE',
  ]);
  t.equal(
    shown.remittancePaidEarly?.sentence,
    "This remittance is dated 2026-03-16, before its conditions were met: the 2025 CIT finalization is recorded as filed on 2026-03-20, after it; the 2025 audited financial statements are recorded as filed on 2026-03-25, after it; no date is recorded for notifying the tax office. Pacioli takes the date as the day it was paid, so approving posts it as paid; talk to your accountant about what to do. If a recorded date is wrong, correct it first. If it hasn't been paid yet, reject it, and pay once the conditions are met."
  );
  t.equal(
    shown.remittanceNote,
    "2025's profit was already remitted on " +
      later +
      '. Circular 186 allows one remittance a year; check with your accountant before a second.',
    'the once-a-year note (the earlier one is posted)'
  );
  t.equal(shown.remittancePaidEarly?.payOn, undefined, 'no notice: no day');
  t.equal(await post([d]), 1, 'approved and posted');

  // Notified Friday 2026-03-20, dated Monday 03-23 (1 working day), the
  // audited statements filed 03-25: the earliest day is the later of 03-25
  // and 7 working days after the notice (03-31).
  const d2 = await remit('2026-03-23', '10000000', {
    remittanceNoticeDate: '2026-03-20',
  });
  const req2 = await run('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: d2.name,
  });
  const shown2 = await run('get_approval', { id: req2.approval.id });
  t.equal(shown2.remittancePaidEarly?.payOn, '2026-03-31');
  t.ok(
    String(shown2.remittancePaidEarly?.sentence).endsWith(
      "the tax office was notified on 2026-03-20, 1 working day before it, and at least 7 are needed. Pacioli takes the date as the day it was paid, so approving posts it as paid; talk to your accountant about what to do. If a recorded date is wrong, correct it first. If it hasn't been paid yet, reject it, and pay on 2026-03-31 or later."
    ),
    shown2.remittancePaidEarly?.sentence
  );
});

test('the data mistakes are refused whatever the date', async (t) => {
  const y = await journal(
    '2026-04-01',
    [
      { account: '4212', debit: '1000000' },
      { account: '3388-05', credit: '1000000' },
    ],
    { profitRemittanceYear: '2031' }
  );
  const e = await refusal('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: y.name,
  });
  t.equal(
    e?.message,
    "name: 2031 hadn't ended by the remittance on 2026-04-01: a year's profit is remitted after the year ends. Give the year a closed fiscal year ends in, such as 2025. No approval was requested."
  );
  const n = await journal(
    '2026-04-01',
    [
      { account: BANK, debit: '1000000' },
      { account: '3388-05', credit: '1000000' },
    ],
    { profitRemittanceYear: '2025' }
  );
  const e2 = await refusal('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: n.name,
  });
  t.equal(e2?.details?.coreCode, 'REMITTANCE_NOT_FROM_RETAINED');
  const solo = await refusal('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-04-01',
    lines: [
      { account: '4212', debit: '1' },
      { account: '3388-05', credit: '1' },
    ],
    remittanceNoticeDate: '2026-03-01',
  });
  t.equal(solo?.details?.field, 'remittanceNoticeDate');
});

test('r185b (verifier-2 r185 S3-1, S4-1): settings GET shows the filings; the year’s last day and a same-day filing', async (t) => {
  const got = (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'settings',
      query: {},
      body: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [
      got.payload.settings?.annualFilings?.['2025']?.citFinalization?.filedOn,
      got.payload.settings?.annualFilings?.['2025']?.auditedStatements?.filedOn,
    ],
    ['2026-03-20', '2026-03-25'],
    'GET, as the page reads it'
  );

  const onEnd = await remit('2025-12-31', '1000000');
  const e = await refusal('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: onEnd.name,
  });
  t.equal(
    e?.details?.coreCode,
    'REMITTANCE_YEAR_INVALID',
    'on the year’s last day'
  );

  // Paid on 2026-03-25, the day the audited statements were filed: filed.
  const same = await remit('2026-03-25', '1000000');
  const req = await run('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    schemaName: 'JournalEntry',
    name: same.name,
  });
  const shown = await run('get_approval', { id: req.approval.id });
  t.deepEqual(
    shown.remittancePaidEarly?.reasons,
    ['REMITTANCE_NO_NOTICE'],
    'a filing on the remittance’s day counts as filed'
  );
});

test('the core refuses at submit, before the posting gate', async (t) => {
  const d = await remit(later, '100000000');
  const doc = await fyo.doc.getDoc('JournalEntry', d.name);
  try {
    await doc.submit();
    t.fail('submitted');
  } catch (e) {
    t.equal((e as Error).name, 'RemittanceError', (e as Error).message);
    t.ok(
      /no date is recorded for notifying the tax office/.test(
        (e as Error).message
      )
    );
  }
  t.notOk(
    (await fyo.doc.getDoc('JournalEntry', d.name)).submitted,
    'still a draft'
  );
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
