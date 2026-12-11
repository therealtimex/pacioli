/**
 * core2 r169 piece 4 (#90 P5; Product/UX words-core2-r169 W1): a release's
 * approval page says what the release does. `restrictionRelease` on the
 * approval view, read live: the restriction, amount and date, what's left
 * on that date now and after this release, and the other open release
 * drafts naming it, with moreThanLeftAfter when together they come to more
 * than is left after this one. Other entries carry none.
 *
 * Synthetic company only (rule 9).
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  decideApproval,
  describeApproval,
  getApproval,
  requestApproval,
} from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-releasecard169-0123456';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
async function call(tool: string, input: Record<string, unknown> = {}) {
  return await invokeAgentTool(fyo, tool, input);
}
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await call(tool, input)).result as Any;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `r169p5-${tool}-${++seq}`,
  agentId: 'restrictions-agent',
  reason: 'the stage program',
  ...input,
});
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
/** A refused write: its code, reason, field and words. */
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await call(tool, writeInput(tool, input));
  } catch (e) {
    const err = e as Any;
    return {
      code: err.code,
      reason: err.details?.reason ?? err.details?.coreCode ?? null,
      field: err.details?.field ?? null,
      message: String(err.message),
      left: err.details?.left ?? null,
    };
  }
  return null;
}

async function approve(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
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
  return req.batch.id as string;
}
async function post(names: string[]) {
  const out = await write('submit_batch', { batchId: await approve(names) });
  if (out.posted !== names.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  return out;
}

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
let bank = '';

/** A journal entry draft from [account, debit, credit, restriction?] lines. */
async function je(
  date: string,
  lines: [string, string, string, string?][],
  extra: Record<string, unknown> = {}
) {
  const out = await write('create_draft_journal_entry', {
    date,
    lines: lines.map(([account, debit, credit, donorRestriction]) => ({
      account,
      ...(debit !== '0' ? { debit } : {}),
      ...(credit !== '0' ? { credit } : {}),
      ...(donorRestriction ? { donorRestriction } : {}),
    })),
    ...extra,
  });
  return out.name as string;
}

/** The oracle: what's left of a restriction, from the live ledger rows. */
const STAGE = "Children's stage program (synthetic)";

async function requested(name: string) {
  const { record } = (await requestApproval(fyo, {
    schemaName: ModelNameEnum.JournalEntry,
    name,
    agentId: 'restrictions-agent',
    reason: 'the release (synthetic)',
    key: `r169p5-req-${++seq}`,
  })) as Any;
  return record.id as string;
}
const card = async (id: string) =>
  (
    (await describeApproval(fyo, (await getApproval(fyo, id))!, {
      checkPosting: true,
    })) as Any
  ).restrictionRelease;
const release = async (amount: string, date: string) =>
  (
    await write('create_draft_restriction_release', {
      restriction: STAGE,
      amount,
      date,
    })
  ).journalEntry.name as string;

test('setup: a theatre company (synthetic) on the us-nonprofit chart; a restricted gift of 3,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Players (synthetic)',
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
  await write('create_donor_restriction', {
    name: STAGE,
    purpose: "For the children's stage program",
  });
  await post([
    await je('2026-03-01', [
      [bank, '3000.00', '0'],
      [acc('4110'), '0', '3000.00', STAGE],
    ]),
  ]);
  t.pass('posted');
  t.end();
});

let first = '';
let firstId = '';

test('a release of 1,000 on 2026-08-31: 3,000 left now, 2,000 after; nothing else waiting', async (t) => {
  first = await release('1000.00', '2026-08-31');
  firstId = await requested(first);
  t.deepEqual(await card(firstId), {
    restriction: STAGE,
    amount: '1000.00',
    date: '2026-08-31',
    leftNow: '3000.00',
    leftAfter: '2000.00',
    otherPending: { count: 0, amount: '0.00', moreThanLeftAfter: false },
  });
  t.end();
});

test('another release of 500 waiting: counted on the first card, not more than is left after it; then a third of 1,800: together more than 2,000', async (t) => {
  // core2 r169b: each requested, so waiting for approval.
  await requested(await release('500.00', '2026-09-30'));
  t.deepEqual((await card(firstId)).otherPending, {
    count: 1,
    amount: '500.00',
    moreThanLeftAfter: false,
  });
  await requested(await release('1800.00', '2026-10-31'));
  t.deepEqual(
    (await card(firstId)).otherPending,
    { count: 2, amount: '2300.00', moreThanLeftAfter: true },
    '500 + 1,800 > 2,000: whichever posts last will be refused'
  );
  t.end();
});

test('a gift posted after: left now and after read it live; one after its date is not counted; an entry that is no release has no card facts', async (t) => {
  await post([
    await je('2026-06-01', [
      [bank, '400.00', '0'],
      [acc('4110'), '0', '400.00', STAGE],
    ]),
  ]);
  const c = await card(firstId);
  t.deepEqual(
    [c.leftNow, c.leftAfter, c.otherPending.moreThanLeftAfter],
    ['3400.00', '2400.00', false]
  );
  // A gift dated after the release isn't left on its date (C3).
  await post([
    await je('2026-09-15', [
      [bank, '700.00', '0'],
      [acc('4110'), '0', '700.00', STAGE],
    ]),
  ]);
  t.deepEqual(
    [(await card(firstId)).leftNow, (await card(firstId)).leftAfter],
    ['3400.00', '2400.00'],
    'a gift after the release date: not counted on it'
  );
  // A refund debits the gift's income line naming it, not 4800 (C4).
  const refund = await je('2026-07-01', [
    [acc('4110'), '50.00', '0', STAGE],
    [bank, '0', '50.00'],
  ]);
  t.equal(await card(await requested(refund)), undefined, 'a refund: none');
  t.end();
});

/* core2 r169b: verifier-2's S4-1 and S4-2 on r169, on a second restriction */
const VAN = 'Touring van (synthetic)';
let vanId = '';
let van500 = '';
let van500Id = '';
const releaseOf = async (restriction: string, amount: string, date: string) =>
  (
    await write('create_draft_restriction_release', {
      restriction,
      amount,
      date,
    })
  ).journalEntry.name as string;

test("S4-1: a release posted before isn't waiting: it is already in left now, so the card counts only the drafts", async (t) => {
  await write('create_donor_restriction', {
    name: VAN,
    purpose: 'For the touring van',
  });
  await post([
    await je('2026-03-01', [
      [bank, '1000.00', '0'],
      [acc('4110'), '0', '1000.00', VAN],
    ]),
  ]);
  await post([await releaseOf(VAN, '300.00', '2026-04-01')]);
  vanId = await requested(await releaseOf(VAN, '200.00', '2026-05-01'));
  van500 = await releaseOf(VAN, '500.00', '2026-06-01');
  van500Id = await requested(van500);
  const c = await card(vanId);
  t.deepEqual(
    [c.leftNow, c.leftAfter, c.otherPending.count, c.otherPending.amount],
    ['700.00', '500.00', 1, '500.00'],
    'left now 1,000 − 300 posted; one other waiting (500), not two'
  );
  t.end();
});

test('S4-2: the others together equal to left after is not more than it; one cent more is', async (t) => {
  const c = await card(vanId);
  t.deepEqual(
    [c.leftAfter, c.otherPending.amount, c.otherPending.moreThanLeftAfter],
    ['500.00', '500.00', false],
    '500 waiting = 500 left after: not more than'
  );
  await requested(await releaseOf(VAN, '0.01', '2026-07-01'));
  t.deepEqual(
    (await card(vanId)).otherPending,
    { count: 2, amount: '500.01', moreThanLeftAfter: true },
    '500.01 > 500: whichever posts last will be refused'
  );
  t.end();
});

const decide = (id: string, decision: 'approve' | 'reject') =>
  decideApproval(
    fyo,
    id,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: decision === 'reject' ? 'not this one' : 'checked',
    },
    APPROVER_TOKEN
  );

test("core2 r169b (verifier-2's S3 via ui r145): only releases waiting for approval are counted: a rejected one isn't, nor a draft never asked for; an approved one not yet posted is, alone or in a batch", async (t) => {
  // Waiting now: the 500 (06-01) and the 0.01 (07-01), both pending.
  t.deepEqual((await card(vanId)).otherPending.count, 2, 'both pending');
  await decide(van500Id, 'reject');
  t.deepEqual(
    (await card(vanId)).otherPending,
    { count: 1, amount: '0.01', moreThanLeftAfter: false },
    'the 500 rejected: no longer waiting, not counted'
  );
  await releaseOf(VAN, '400.00', '2026-08-01');
  t.equal(
    (await card(vanId)).otherPending.count,
    1,
    'a draft never asked for: not counted'
  );
  const approved = await releaseOf(VAN, '100.00', '2026-08-02');
  await decide(await requested(approved), 'approve');
  const inBatch = await releaseOf(VAN, '50.00', '2026-08-03');
  await approve([inBatch]);
  t.deepEqual(
    (await card(vanId)).otherPending,
    { count: 3, amount: '150.01', moreThanLeftAfter: false },
    'approved and not yet posted, alone (100) and in a batch (50): counted'
  );
  t.end();
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
closeTestFyo(fyo, __filename);
