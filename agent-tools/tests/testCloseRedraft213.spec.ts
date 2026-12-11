/**
 * agent r213 (#118, #117): the promise the stale-close refusals make,
 * "Once APR-… is rejected, the agent discards JV-… and drafts the close
 * again", kept end to end through the agent's own tools:
 * create_draft_closing_entries → request approval → the year changes →
 * Approve refused (APPROVAL_STALE, closingStale) → the owner rejects →
 * drafting again is refused while any closing draft is left (CONFLICT,
 * CLOSING_DRAFT_EXISTS, naming them all, a VN year start's too) →
 * discard_draft each → create_draft_closing_entries drafts fresh (the
 * year as it is now, new numbers) → approved → posted, the income and
 * expense accounts at zero for the year.
 *
 * A C corporation, a partnership (the split's CLOSING_PARTNER_SPLIT_STALE)
 * and a Vietnamese TT133 company (the three entries and the year start, a
 * batch; the owner rejects it: Approve isn't refused there until core2
 * r167, so it isn't asked here).
 *
 * Synthetic names and figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch, getBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPartnerShares } from '../partners';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-r213-0123456789abcd';
const TO = '2026-12-31';
const decide = (decision: 'approve' | 'reject') => ({
  decision,
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'checked (synthetic)',
});
const opened: Fyo[] = [];
let seq = 0;

async function company(more: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Close Redraft Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: TO,
    ...more,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function accountOf(fyo: Fyo, filters: Record<string, unknown>) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters } as never,
    orderBy: 'name',
  })) as { name: string }[];
  return row.name;
}

/** A write tool's result; the agent's own call. */
const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `r213-${tool}-${++seq}`,
      agentId: 'close-agent',
      reason: 'the year-end close (synthetic)',
      ...input,
    })
  ).result as Any;

/** A posted journal entry; [account, debit, credit]. */
async function je(fyo: Fyo, day: string, rows: [string, number, number][]) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: rows.map(([account, debit, credit]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    })),
  } as DocValueMap);
  await doc.sync();
  // Through the gate as the agent posts it: approved, then submitted.
  const name = String(doc.name);
  const { approval } = await write(fyo, 'request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(fyo, approval.id, decide('approve'), APPROVER_TOKEN);
  await write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
}

async function refused(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AgentToolError
      ? { code: e.code, details: e.details, message: e.message }
      : { code: (e as Any)?.code ?? String(e), message: String(e) };
  }
}

const closeNames = async (fyo: Fyo) =>
  (
    (await write(fyo, 'create_draft_closing_entries', { toDate: TO }))
      .drafts as Any[]
  ).map((d) => d.name as string);

/** The draft's approval: a single for one draft, a batch for several. */
async function request(fyo: Fyo, names: string[]) {
  if (names.length === 1) {
    const out = await write(fyo, 'request_approval', {
      schemaName: 'JournalEntry',
      name: names[0],
    });
    return { kind: 'single' as const, id: out.approval.id as string };
  }
  const out = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  return { kind: 'batch' as const, id: out.batch.id as string };
}

type Req = Awaited<ReturnType<typeof request>>;

const decideReq = (fyo: Fyo, r: Req, d: 'approve' | 'reject') =>
  r.kind === 'single'
    ? decideApproval(fyo, r.id, decide(d), APPROVER_TOKEN)
    : decideBatch(fyo, r.id, decide(d), APPROVER_TOKEN);

const statusOf = async (fyo: Fyo, r: Req) =>
  r.kind === 'single'
    ? (await getApproval(fyo, r.id))?.status
    : (await getBatch(fyo, r.id))?.status;

/** Posts the approved drafts through the agent's tools; how many posted. */
async function post(fyo: Fyo, r: Req, names: string[]) {
  if (r.kind === 'batch')
    return (await write(fyo, 'submit_batch', { batchId: r.id })).posted;
  await write(fyo, 'submit_document', {
    schemaName: 'JournalEntry',
    name: names[0],
  });
  return 1;
}

/** Each account's movement (debit − credit) in the year, live rows. */
async function yearMoves(fyo: Fyo, rootTypes: string[]) {
  const accounts = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: ['in', rootTypes] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'date'],
    filters: { reverted: false } as never,
  })) as Any[];
  const out = new Map<string, number>();
  for (const r of rows) {
    const day = String(r.date).slice(0, 10);
    if (!accounts.has(r.account) || day < '2026-01-01' || day > TO) continue;
    out.set(
      r.account,
      (out.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
    );
  }
  return [...out].filter(([, v]) => Math.abs(v) > 1e-6);
}

/**
 * The promise end to end. `stale` posts what changes the year after the
 * request; `approveRefused` says whether Approve is refused before the
 * owner rejects (the closingStale code), or isn't asked.
 */
async function keepsThePromise(
  t: test.Test,
  fyo: Fyo,
  label: string,
  stale: () => Promise<void>,
  approveRefused: string | null,
  profitNow: string
) {
  const first = await closeNames(fyo);
  const req = await request(fyo, first);
  await stale();

  if (approveRefused) {
    const e = await refused(decideReq(fyo, req, 'approve'));
    const code =
      req.kind === 'single'
        ? e?.details?.closingStale?.code
        : e?.details?.notCurrent?.[0]?.closingStale?.code;
    t.deepEqual(
      [e?.code, code, await statusOf(fyo, req)],
      ['APPROVAL_STALE', approveRefused, 'pending'],
      `${label}: Approve refused (APPROVAL_STALE, ${approveRefused}), nothing approved`
    );
    t.ok(
      String(e?.message).includes(
        `is rejected, the agent discards ${first[0]} and drafts the close again`
      ),
      `${label}: the refusal makes the promise`
    );
  }
  await decideReq(fyo, req, 'reject');
  t.equal(await statusOf(fyo, req), 'rejected', `${label}: the owner rejects`);

  const conflict = await refused(closeNames(fyo));
  t.deepEqual(
    [
      conflict?.code,
      conflict?.details?.closingCode,
      [...(conflict?.details?.drafts ?? [])].sort(),
    ],
    ['CONFLICT', 'CLOSING_DRAFT_EXISTS', [...first].sort()],
    `${label}: drafting again before the discard is refused, naming every closing draft left (nothing doubles)`
  );

  for (const name of conflict.details.drafts as string[]) {
    const gone = await write(fyo, 'discard_draft', {
      schemaName: 'JournalEntry',
      name,
    });
    t.equal(gone.discarded?.name, name, `${label}: ${name} discarded`);
  }

  const again = await write(fyo, 'create_draft_closing_entries', {
    toDate: TO,
  });
  const names = (again.drafts as Any[]).map((d) => d.name as string);
  t.deepEqual(
    [names.length, names.some((n) => first.includes(n)), again.profit],
    [first.length, false, profitNow],
    `${label}: drafted fresh: as many drafts, new numbers, the year's result as it is now`
  );

  const next = await request(fyo, names);
  await decideReq(fyo, next, 'approve');
  t.equal(
    await statusOf(fyo, next),
    'approved',
    `${label}: the redraft approves`
  );
  t.equal(await post(fyo, next, names), names.length, `${label}: and posts`);
  t.deepEqual(
    await yearMoves(fyo, ['Income', 'Expense']),
    [],
    `${label}: the income and expense accounts are at zero for the year`
  );
}

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

test('a C corporation: a sale after the request; Approve refused, rejected, discarded, drafted fresh, posted', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 10000, 0],
    [sales, 0, 10000],
  ]);
  await keepsThePromise(
    t,
    f,
    'C corporation',
    () =>
      je(f, '2026-12-20', [
        [bank, 350, 0],
        [sales, 0, 350],
      ]),
    'CLOSING_ENTRY_STALE',
    '10350.00'
  );
  t.end();
});

test('a partnership: a sale after the request moves the split; Approve refused, rejected, discarded, drafted fresh, posted', async (t) => {
  const f = await company({ organizationType: 'partnership' });
  const A = 'Partner A (synthetic)';
  const B = 'Partner B (synthetic)';
  for (const name of [A, B])
    await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await setPartnerShares(f, {
    date: '2026-01-01',
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'the partnership agreement (synthetic)',
  } as Any);
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 1000, 0],
    [sales, 0, 1000],
  ]);
  await keepsThePromise(
    t,
    f,
    'partnership',
    () =>
      je(f, '2026-10-01', [
        [bank, 100, 0],
        [sales, 0, 100],
      ]),
    'CLOSING_PARTNER_SPLIT_STALE',
    '1100.00'
  );
  t.end();
});

const vn = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });

test('a VN TT133 company: the three entries and the year start, a batch; a sale after the request; rejected, all four discarded, drafted fresh, posted', async (t) => {
  opened.push(vn);
  const code = async (c: string) =>
    (
      (await vn.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountNumber: c },
      })) as { name: string }[]
    )[0].name;
  const cash = await code('1111');
  const rev = await code('5113-05');
  const cost = await code('632');
  await je(vn, '2026-03-10', [
    [cash, 10000000, 0],
    [rev, 0, 10000000],
  ]);
  await je(vn, '2026-05-10', [
    [cost, 4000000, 0],
    [cash, 0, 4000000],
  ]);
  await keepsThePromise(
    t,
    vn,
    'VN TT133',
    () =>
      je(vn, '2026-12-20', [
        [cash, 500000, 0],
        [rev, 0, 500000],
      ]),
    null,
    '6500000.00'
  );
  t.end();
});

test('cleanup: testCloseRedraft213', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
});
