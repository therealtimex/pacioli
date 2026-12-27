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
import { listApproverActions } from '../selfApproval';
import { makeCredential } from '../../server/credentials';
import { knexOf } from './dbFailures';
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
import { approvedEarlier } from './approvedEarlier';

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
async function je(
  fyo: Fyo,
  day: string,
  rows: [string, number, number][],
  draftOnly = false
): Promise<string> {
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
  // agent r216 (c): an approved draft that isn't a close.
  if (draftOnly) return name;
  await write(fyo, 'submit_document', { schemaName: 'JournalEntry', name });
  return name;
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

/** "A, B and C", as the refusal lists the close's approvals (core2 r170). */
const andList = (xs: string[]) =>
  xs.length < 2
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

/**
 * The drafts' approvals: a single for one draft, a batch for several;
 * with `singles` (agent r215), one single approval per draft.
 */
async function request(
  fyo: Fyo,
  names: string[],
  singles = false
): Promise<Req[]> {
  if (names.length === 1 || singles) {
    const out: Req[] = [];
    for (const name of names) {
      // As before issue 259: the result waits for the entries before it.
      const r = await approvedEarlier(() =>
        write(fyo, 'request_approval', { schemaName: 'JournalEntry', name })
      );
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
    ? approvedEarlier(() =>
        decideApproval(fyo, r.id, decide(d), APPROVER_TOKEN)
      )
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
  stale: () => Promise<unknown>,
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
      : more.vn
      ? // core2 r174 (words-core2-r174): a VN batch names what to reject.
        `Reject batch ${req.id}, and the agent discards ${first[0]}`
      : `is rejected, the agent discards ${first[0]}`;
    const msg = String(e?.message);
    t.deepEqual(
      [
        msg.includes(promise),
        // agent r215 (core2 r167): a VN close's way out names the year's
        // other closing drafts and the year start's too; (agent r216) on
        // singles, r170's unit words name them all instead, r167's gone.
        unit
          ? !msg.includes(` and ${VN_OTHER_CLOSING_DRAFTS}`)
          : msg.includes(` and ${VN_OTHER_CLOSING_DRAFTS}`),
        /and drafts the close again(, then requests a new batch|, for your approval)?\.$/.test(
          msg
        ),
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

const vn3 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn3, __filename, { fiscalYear: 2026 });

test('agent r216 (core2 r170): a VN close as one unit: a cost after the request; the agent reads every approval stale through get_approval, closeApprovals naming the four; can’t discard while they’re pending; the owner rejects as listed, the list shrinking; then all four discarded, drafted fresh, posted', async (t) => {
  opened.push(vn3);
  const code = async (c: string) =>
    (
      (await vn3.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountNumber: c },
      })) as { name: string }[]
    )[0].name;
  const cash = await code('1111');
  const rev = await code('5113-05');
  const cost = await code('632');
  await je(vn3, '2026-03-10', [
    [cash, 10000000, 0],
    [rev, 0, 10000000],
  ]);
  await je(vn3, '2026-05-10', [
    [cost, 4000000, 0],
    [cash, 0, 4000000],
  ]);
  const first = await closeNames(vn3);
  const reqs = await request(vn3, first, true);
  await je(vn3, '2026-12-20', [
    [cost, 300000, 0],
    [cash, 0, 300000],
  ]);
  const shown = async (id: string) =>
    (await invokeAgentTool(vn3, 'get_approval', { id })).result as Any;
  const listed = async (id: string) =>
    ((await shown(id)).closingStale?.closeApprovals ?? []).map(
      (a: Any) => a.id as string
    );

  const views = await Promise.all(reqs.map((r) => shown(r.id)));
  t.deepEqual(
    views.map((v) => [v.status, v.effectiveStatus]),
    reqs.map(() => ['pending', 'stale']),
    'the agent reads all four approvals stale (get_approval)'
  );
  t.deepEqual(
    [views[0].closingStale?.otherEntry, views[1].closingStale?.otherEntry],
    [{ name: first[1], entry: 'expense' }, undefined],
    'revenue → 911, itself current, names the costs entry (otherEntry); the costs entry is stale itself'
  );
  t.deepEqual(
    await listed(reqs[0].id),
    reqs.map((r) => r.id),
    'closeApprovals names the four, in the close’s order'
  );
  const blocked = await refused(
    write(vn3, 'discard_draft', { schemaName: 'JournalEntry', name: first[0] })
  );
  t.deepEqual(
    [blocked?.code, blocked?.details?.draftCode, blocked?.message],
    [
      'CONFLICT',
      'DRAFT_IN_APPROVAL',
      `JournalEntry ${first[0]} is in ${reqs[0].id} (pending), which would post it as it is. Nothing was deleted. A pending one must be rejected first.`,
    ],
    'the agent can’t discard while they’re pending: the owner rejects first (agent r217b, verifier r171 S3-1: pending keeps the old words, no "post it")'
  );

  for (const [i, r] of reqs.entries()) {
    const left = reqs.slice(i).map((x) => x.id);
    t.deepEqual(
      await listed(r.id),
      left,
      `before rejecting ${r.id}: closeApprovals names ${left.length} left`
    );
    if (i === reqs.length - 1) {
      const e = await refused(decideReq(vn3, r, 'approve'));
      t.ok(
        String(e?.message).endsWith(
          `Once ${r.id} is rejected, the agent discards ${VN_CLOSING_DRAFTS} and drafts the close again.`
        ),
        `one left: r170’s way out names it alone (${String(e?.message).slice(
          -120
        )})`
      );
    }
    await decideReq(vn3, r, 'reject');
  }

  const conflict = await refused(closeNames(vn3));
  t.deepEqual(
    [...(conflict?.details?.drafts ?? [])].sort(),
    [...first].sort(),
    'drafting again is refused, naming the four'
  );
  for (const name of conflict.details.drafts as string[])
    await write(vn3, 'discard_draft', { schemaName: 'JournalEntry', name });
  const again = await write(vn3, 'create_draft_closing_entries', {
    toDate: TO,
  });
  const names = (again.drafts as Any[]).map((d) => d.name as string);
  t.deepEqual(
    [names.length, again.profit],
    [4, '5700000.00'],
    'drafted fresh: four drafts, the result with the cost'
  );
  const next = await request(vn3, names, true);
  for (const r of next) await decideReq(vn3, r, 'approve');
  t.equal(await post(vn3, next, names), 4, 'approved one by one and posted');
  t.deepEqual(
    await yearMoves(vn3, ['Income', 'Expense']),
    [],
    'the income and expense accounts are at zero for the year'
  );
  t.end();
});

/** A VN TT133 company's year (revenue 10,000,000, cost 4,000,000): its accounts. */
async function vnBooks(fyo: Fyo) {
  opened.push(fyo);
  const code = async (c: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountNumber: c },
      })) as { name: string }[]
    )[0].name;
  const a = {
    cash: await code('1111'),
    rev: await code('5113-05'),
    cost: await code('632'),
  };
  await je(fyo, '2026-03-10', [
    [a.cash, 10000000, 0],
    [a.rev, 0, 10000000],
  ]);
  await je(fyo, '2026-05-10', [
    [a.cost, 4000000, 0],
    [a.cash, 0, 4000000],
  ]);
  return a;
}

const shownIn = async (fyo: Fyo, id: string) =>
  (await invokeAgentTool(fyo, 'get_approval', { id })).result as Any;

const vn4 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn4, __filename, { fiscalYear: 2026 });

test('agent r216 (lead’s A) (a) an approved year start in a stale VN close: the owner rejects the pending three; discard_draft takes all four, the year start’s approval lapsing with posting’s code; drafted fresh, all post. (c) an approved draft that isn’t a close still blocks. (d) the decision is never rewritten (#11)', async (t) => {
  const a = await vnBooks(vn4);
  const first = await closeNames(vn4);
  const reqs = await request(vn4, first, true);
  const ys = reqs[3];
  await decideReq(vn4, ys, 'approve');
  const before = await shownIn(vn4, ys.id);
  const other = await je(
    vn4,
    '2026-12-15',
    [
      [a.cost, 100000, 0],
      [a.cash, 0, 100000],
    ],
    true
  );
  await je(vn4, '2026-12-20', [
    [a.cost, 300000, 0],
    [a.cash, 0, 300000],
  ]);
  t.deepEqual(
    (await shownIn(vn4, reqs[0].id)).closingStale?.closeApprovals?.map(
      (x: Any) => x.id
    ),
    reqs.slice(0, 3).map((r) => r.id),
    'the way out names the three pending; the approved year start is left unsaid (Q-W2)'
  );
  for (const r of reqs.slice(0, 3)) await decideReq(vn4, r, 'reject');
  const actions = (await listApproverActions(vn4, 1000)).length;

  const conflict = await refused(closeNames(vn4));
  const lapsed: Any[] = [];
  for (const name of conflict.details.drafts as string[]) {
    const out = await write(vn4, 'discard_draft', {
      schemaName: 'JournalEntry',
      name,
    });
    lapsed.push(...(out.lapsed ?? []));
  }
  t.deepEqual(
    lapsed,
    [
      {
        id: ys.id,
        kind: 'approval',
        code: 'CLOSING_YEAR_START_STALE',
        closing: true,
      },
    ],
    '(a) all four discarded; the approved year start’s approval lapses with the code posting would give, without a submit tried'
  );
  const after = await shownIn(vn4, ys.id);
  t.deepEqual(
    [
      after.status,
      after.effectiveStatus,
      after.lapsed?.code,
      after.lapsed?.message,
    ],
    [
      'approved',
      'lapsed',
      'CLOSING_YEAR_START_STALE',
      'discarded while posting would refuse it (CLOSING_YEAR_START_STALE)',
    ],
    '(2) get_approval shows it lapsed, with the code; (r216b, verifier r169 S4) the message says no submit was tried'
  );
  t.deepEqual(
    [after.decision, after.submitRefusals],
    [before.decision, []],
    '(d) the decision as it was (approver, selfApproved, signature); no submit was tried'
  );
  t.equal(
    (await listApproverActions(vn4, 1000)).length,
    actions,
    '(d) #11: no approver action recorded (a lapse is not an approval)'
  );

  const blocked = await refused(
    write(vn4, 'discard_draft', { schemaName: 'JournalEntry', name: other })
  );
  t.deepEqual(
    [
      blocked?.code,
      blocked?.details?.draftCode,
      String(blocked?.message).includes('An approved one stops holding it'),
    ],
    ['CONFLICT', 'DRAFT_IN_APPROVAL', true],
    '(c) an approved draft that isn’t a close still blocks, with the ordinary way out (r217)'
  );

  const again = await closeNames(vn4);
  const next = await request(vn4, again, true);
  for (const r of next) await decideReq(vn4, r, 'approve');
  t.equal(await post(vn4, next, again), 4, '(a) drafted fresh; all four post');
  t.deepEqual(
    await yearMoves(vn4, ['Income', 'Expense']),
    [],
    'the income and expense accounts are at zero for the year'
  );
  t.end();
});

const vn5 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn5, __filename, { fiscalYear: 2026 });

test('agent r216 (b): the costs entry approved; a late cost makes it stale, then is cancelled: the close reads current again, and the approval still blocks the discard', async (t) => {
  const a = await vnBooks(vn5);
  const first = await closeNames(vn5);
  const reqs = await request(vn5, first, true);
  await decideReq(vn5, reqs[1], 'approve');
  const late = await je(vn5, '2026-12-20', [
    [a.cost, 300000, 0],
    [a.cash, 0, 300000],
  ]);
  t.equal(
    (await shownIn(vn5, reqs[1].id)).effectiveStatus,
    'stale',
    'the late cost: the approved costs entry reads stale'
  );
  const cancelReq = await write(vn5, 'request_approval', {
    schemaName: 'JournalEntry',
    name: late,
    action: 'cancel',
  });
  await decideApproval(
    vn5,
    cancelReq.approval.id,
    decide('approve'),
    APPROVER_TOKEN
  );
  await write(vn5, 'cancel_document', {
    schemaName: 'JournalEntry',
    name: late,
  });
  t.equal(
    (await shownIn(vn5, reqs[1].id)).effectiveStatus,
    'approved',
    'cancelled: it reads current again'
  );
  const blocked = await refused(
    write(vn5, 'discard_draft', { schemaName: 'JournalEntry', name: first[1] })
  );
  t.deepEqual(
    [
      blocked?.code,
      blocked?.details?.draftCode,
      blocked?.details?.approvals?.map((x: Any) => x.id),
    ],
    ['CONFLICT', 'DRAFT_IN_APPROVAL', [reqs[1].id]],
    '(b) judged at the discard: posting would take it, so its approval still blocks'
  );
  t.end();
});

const vn6 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn6, __filename, { fiscalYear: 2026 });

test('agent r216b (verifier r169 S3-1): an approved batch of the four; a late sale; discarded in the close’s order: revenue → 911 lapses the batch once (closing), the rest go freely; drafted fresh, posted', async (t) => {
  const a = await vnBooks(vn6);
  const first = await closeNames(vn6);
  const [batch] = await request(vn6, first);
  await decideReq(vn6, batch, 'approve');
  await je(vn6, '2026-12-20', [
    [a.cash, 500000, 0],
    [a.rev, 0, 500000],
  ]);
  const lapsed: Any[] = [];
  for (const name of first) {
    const out = await write(vn6, 'discard_draft', {
      schemaName: 'JournalEntry',
      name,
    });
    lapsed.push(...(out.lapsed ?? []));
  }
  t.deepEqual(
    lapsed,
    [
      {
        id: batch.id,
        kind: 'batch',
        code: 'CLOSING_ENTRY_STALE',
        closing: true,
      },
    ],
    'the batch lapses once, at revenue → 911, with posting’s code; the other three are free'
  );
  const shown = (
    await invokeAgentTool(vn6, 'get_batch_approval', { id: batch.id })
  ).result as Any;
  t.deepEqual(
    [shown.status, shown.effectiveStatus, shown.lapsed?.message],
    [
      'approved',
      'lapsed',
      'discarded while posting would refuse it (CLOSING_ENTRY_STALE)',
    ],
    'get_batch_approval: approved, lapsed, no submit tried'
  );
  const again = await closeNames(vn6);
  const [next] = await request(vn6, again);
  await decideReq(vn6, next, 'approve');
  t.equal(await post(vn6, [next], again), 4, 'drafted fresh; the batch posts');
  t.deepEqual(
    await yearMoves(vn6, ['Income', 'Expense']),
    [],
    'the income and expense accounts are at zero for the year'
  );
  t.end();
});

const vn7 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn7, __filename, { fiscalYear: 2026 });

test('agent r217 (Product/UX words-r217 Q1), case 1: an approved batch and a late cost: revenue → 911 still posts, so its discard is refused with the way out (discard one of the others first); followed, the batch lapses and all four go; drafted fresh, posted', async (t) => {
  const a = await vnBooks(vn7);
  const first = await closeNames(vn7);
  const [batch] = await request(vn7, first);
  await decideReq(vn7, batch, 'approve');
  await je(vn7, '2026-12-20', [
    [a.cost, 300000, 0],
    [a.cash, 0, 300000],
  ]);
  const e = await refused(
    write(vn7, 'discard_draft', { schemaName: 'JournalEntry', name: first[0] })
  );
  const stale = first.slice(1);
  t.deepEqual(
    [e?.details?.draftCode, e?.details?.discardFirst, e?.message],
    [
      'DRAFT_IN_APPROVAL',
      stale,
      `JournalEntry ${first[0]} is in ${batch.id} (approved). ${stale[0]}, ${stale[1]} and ${stale[2]}, in the same batch, can't be posted now, so discard one of them first; that lapses ${batch.id}, and then the rest can be discarded. Nothing was deleted.`,
    ],
    'the costs entry, the result and the year start can’t post now: the way out, in order (Q1)'
  );
  const lapsed: Any[] = [];
  for (const name of [...e.details.discardFirst, first[0]]) {
    const out = await write(vn7, 'discard_draft', {
      schemaName: 'JournalEntry',
      name,
    });
    lapsed.push(...(out.lapsed ?? []));
  }
  t.deepEqual(
    lapsed.map((l) => [l.id, l.closing]),
    [[batch.id, true]],
    'followed: the first discard lapses the batch; the rest, revenue → 911 included, go'
  );
  const again = await closeNames(vn7);
  const [next] = await request(vn7, again);
  await decideReq(vn7, next, 'approve');
  t.equal(await post(vn7, [next], again), 4, 'drafted fresh; the batch posts');
  t.deepEqual(
    await yearMoves(vn7, ['Income', 'Expense']),
    [],
    'the year at zero'
  );
  t.end();
});

const vn8 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn8, __filename, { fiscalYear: 2026 });

test('agent r217 (Q2), case 2: revenue → 911 approved on its own, a late cost: its discard is refused, saying to post it and draft again; followed: it posts, the rest are discarded, the close drafts only what’s left, posted', async (t) => {
  const a = await vnBooks(vn8);
  const first = await closeNames(vn8);
  const reqs = await request(vn8, first, true);
  const { credential } = await makeCredential(
    vn8,
    { kind: 'approver', fullName: 'Vy (synthetic)' },
    { approverId: 'Owner', approverKind: 'human', reason: 'synthetic' }
  );
  await approvedEarlier(() =>
    decideApproval(
      vn8,
      reqs[0].id,
      { ...decide('approve'), approverId: credential.fullName },
      APPROVER_TOKEN,
      credential.id
    )
  );
  await je(vn8, '2026-12-20', [
    [a.cost, 300000, 0],
    [a.cash, 0, 300000],
  ]);
  for (const r of reqs.slice(1)) await decideReq(vn8, r, 'reject');
  // Issue 408: while the owner's key hasn't signed that sign-in, it isn't
  // told to post what can't post.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const knex = (await knexOf(vn8)) as any;
  const [good] = (await knex('ApproverCredential').where({
    name: credential.id,
  })) as Record<string, unknown>[];
  const setRow = (to: Record<string, unknown>) =>
    knex('ApproverCredential').where({ name: credential.id }).update(to);
  await setRow({ keyId: null, signature: null });
  const unsigned = await refused(
    write(vn8, 'discard_draft', { schemaName: 'JournalEntry', name: first[0] })
  );
  t.match(
    String(unsigned?.message),
    /so nothing posts under it, but the draft/
  );
  t.doesNotMatch(String(unsigned?.message), /still posts as approved|Post it/);
  await setRow(good);
  const e = await refused(
    write(vn8, 'discard_draft', { schemaName: 'JournalEntry', name: first[0] })
  );
  t.deepEqual(
    [e?.details?.draftCode, e?.details?.discardFirst, e?.message],
    [
      'DRAFT_IN_APPROVAL',
      undefined,
      `JournalEntry ${first[0]} is in ${reqs[0].id} (approved) and still posts as approved. Post it (submit_document), then draft the close again; that drafts only what's left. Nothing was deleted.`,
    ],
    'the way out: post it, then draft again (Q2)'
  );
  await write(vn8, 'submit_document', {
    schemaName: 'JournalEntry',
    name: first[0],
  });
  for (const name of first.slice(1))
    await write(vn8, 'discard_draft', { schemaName: 'JournalEntry', name });
  const again = await closeNames(vn8);
  t.equal(
    again.length,
    3,
    'drafted again: only what’s left (no revenue entry)'
  );
  const next = await request(vn8, again, true);
  for (const r of next) await decideReq(vn8, r, 'approve');
  t.equal(await post(vn8, next, again), 3, 'and posts');
  t.deepEqual(
    await yearMoves(vn8, ['Income', 'Expense']),
    [],
    'the year at zero'
  );
  t.end();
});

const vn9 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn9, __filename, { fiscalYear: 2026 });

test('agent r217: the way out lists only the batch’s drafts posting would refuse now: an ordinary draft in the same batch, which would post, isn’t named', async (t) => {
  const a = await vnBooks(vn9);
  const first = await closeNames(vn9);
  const ordinary = await je(
    vn9,
    '2026-12-15',
    [
      [a.cost, 100000, 0],
      [a.cash, 0, 100000],
    ],
    true
  );
  const [batch] = await request(vn9, [...first, ordinary]);
  await decideReq(vn9, batch, 'approve');
  await je(vn9, '2026-12-20', [
    [a.cost, 300000, 0],
    [a.cash, 0, 300000],
  ]);
  const e = await refused(
    write(vn9, 'discard_draft', { schemaName: 'JournalEntry', name: first[0] })
  );
  t.deepEqual(
    e?.details?.discardFirst,
    first.slice(1),
    'the three that can’t post now; not the ordinary draft'
  );
  t.end();
});

test('agent r217b (verifier r171 S4): a C corporation’s close approved and current: its discard keeps the old words (case 2 is a Vietnamese close’s)', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 1000, 0],
    [sales, 0, 1000],
  ]);
  const [close] = await closeNames(f);
  const [req] = await request(f, [close]);
  await decideReq(f, req, 'approve');
  const e = await refused(
    write(f, 'discard_draft', { schemaName: 'JournalEntry', name: close })
  );
  t.ok(
    e?.message.startsWith(
      `JournalEntry ${close} is in ${req.id} (approved), which would post it as it is. Nothing was deleted. An approved one stops holding it once the draft is rejected`
    ),
    e?.message
  );
  t.end();
});

const vn383 = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn383, `${__filename} 383`, { fiscalYear: 2026 });

test('383: a close approved, then one entry of it rejected: every entry can go, with no way out to follow', async (t) => {
  await vnBooks(vn383);
  const first = await closeNames(vn383);
  const [batch] = await request(vn383, first);
  await decideReq(vn383, batch, 'approve');
  const held = await refused(
    write(vn383, 'discard_draft', {
      schemaName: 'JournalEntry',
      name: first[0],
    })
  );
  t.equal(held?.details?.draftCode, 'DRAFT_IN_APPROVAL', 'held till then');
  await new Promise((done) => setTimeout(done, 5));
  const [no] = await request(vn383, [first[0]]);
  await decideReq(vn383, no, 'reject');
  for (const name of [...first].reverse()) {
    const out = await write(vn383, 'discard_draft', {
      schemaName: 'JournalEntry',
      name,
    });
    t.deepEqual(out.lapsed ?? [], [], `${name} is discarded`);
  }
  t.end();
});

test('cleanup: testCloseRedraft213', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
});
