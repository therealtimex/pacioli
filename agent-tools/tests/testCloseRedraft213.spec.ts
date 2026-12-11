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
 * and a Vietnamese TT133 company (the three entries and the year start).
 * agent r215 (core2 r167 in): the VN close's Approve is refused too, as a
 * batch and with each entry on its own approval; its way out names the
 * year's other drafts and the year start. Until core2 r170, the owner
 * rejects each of the close's single approvals.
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
import {
  VN_CLOSING_DRAFTS,
  VN_OTHER_CLOSING_DRAFTS,
} from 'models/closing/yearEnd';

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

type Req = { kind: 'single' | 'batch'; id: string };

/**
 * The drafts' approvals: a single for one draft, a batch for several;
 * with `singles` (agent r215), one single approval per draft.
 */
/** "A, B and C", as the refusal lists the close's approvals (core2 r170). */
const andList = (xs: string[]) =>
  xs.length < 2
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

async function request(
  fyo: Fyo,
  names: string[],
  singles = false
): Promise<Req[]> {
  if (names.length === 1 || singles) {
    const out: Req[] = [];
    for (const name of names) {
      const r = await write(fyo, 'request_approval', {
        schemaName: 'JournalEntry',
        name,
      });
      out.push({ kind: 'single', id: r.approval.id as string });
    }
    return out;
  }
  const out = await write(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  return [{ kind: 'batch', id: out.batch.id as string }];
}

const decideReq = (fyo: Fyo, r: Req, d: 'approve' | 'reject') =>
  r.kind === 'single'
    ? decideApproval(fyo, r.id, decide(d), APPROVER_TOKEN)
    : decideBatch(fyo, r.id, decide(d), APPROVER_TOKEN);

const statusOf = async (fyo: Fyo, r: Req) =>
  r.kind === 'single'
    ? (await getApproval(fyo, r.id))?.status
    : (await getBatch(fyo, r.id))?.status;

/** Posts the approved drafts through the agent's tools; how many posted. */
async function post(fyo: Fyo, reqs: Req[], names: string[]) {
  if (reqs[0].kind === 'batch')
    return (await write(fyo, 'submit_batch', { batchId: reqs[0].id })).posted;
  for (const name of names)
    await write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
  return names.length;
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
  profitNow: string,
  more: { singles?: boolean; vn?: boolean } = {}
) {
  const first = await closeNames(fyo);
  const reqs = await request(fyo, first, more.singles);
  // The first draft's approval (revenue → 911 for a VN close): out of date.
  const req = reqs[0];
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
    // core2 r170: a VN close's single approvals are one unit; the way out
    // names every pending approval of the close and the year's closing
    // drafts, the year start's too. A batch keeps r167's words.
    const unit = req.kind === 'single' && more.vn;
    const promise = unit
      ? `${andList(
          reqs.map((r) => r.id)
        )} are rejected, the agent discards ${VN_CLOSING_DRAFTS}`
      : `is rejected, the agent discards ${first[0]}`;
    const msg = String(e?.message);
    t.deepEqual(
      [
        msg.includes(promise),
        // agent r215 (core2 r167): a VN close's way out names the year's
        // other closing drafts and the year start's too.
        unit || msg.includes(` and ${VN_OTHER_CLOSING_DRAFTS}`),
        /and drafts the close again(, then requests a new batch)?\.$/.test(msg),
      ],
      [true, Boolean(more.vn), true],
      `${label}: the refusal makes the promise${
        more.vn ? ', the year’s other drafts and the year start included' : ''
      }`
    );
  }
  // The owner rejects; with singles, each of the close's approvals (core2
  // r170's way out names them).
  for (const r of reqs) await decideReq(fyo, r, 'reject');
  t.deepEqual(
    await Promise.all(reqs.map((r) => statusOf(fyo, r))),
    reqs.map(() => 'rejected'),
    `${label}: the owner rejects`
  );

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

  const next = await request(fyo, names, more.singles);
  for (const r of next) await decideReq(fyo, r, 'approve');
  t.deepEqual(
    await Promise.all(next.map((r) => statusOf(fyo, r))),
    next.map(() => 'approved'),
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

/** A VN TT133 company's year: revenue 10,000,000, cost of sales 4,000,000. */
async function vnYear(t: test.Test, vn: Fyo, label: string, singles: boolean) {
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
  // agent r215 (core2 r167 in): Approve is refused for a VN close too.
  await keepsThePromise(
    t,
    vn,
    label,
    () =>
      je(vn, '2026-12-20', [
        [cash, 500000, 0],
        [rev, 0, 500000],
      ]),
    'CLOSING_ENTRY_STALE',
    '6500000.00',
    { singles, vn: true }
  );
}

const vn = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });

test('a VN TT133 company: the three entries and the year start, a batch; a sale after the request; Approve refused, rejected, all four discarded, drafted fresh, posted', async (t) => {
  await vnYear(t, vn, 'VN TT133, a batch', false);
  t.end();
});

const vn2 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn2, __filename, { fiscalYear: 2026 });

test('agent r215: a VN TT133 company, each entry on its own approval: revenue → 911’s Approve refused; the owner rejects the four; all four discarded, drafted fresh, posted', async (t) => {
  await vnYear(t, vn2, 'VN TT133, singles', true);
  t.end();
});

test('cleanup: testCloseRedraft213', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
});
