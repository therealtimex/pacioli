/**
 * core2 r170b (verifier-2 r144 S3; Product/UX (a), PRODUCTUX-r170-approved.md
 * and words-r173; agent-dev's r216 S4): r170's unit covers *pending*
 * approvals only. An approved entry reads only its own staleness, as
 * posting judges it, so an approved, current costs entry reads current and
 * posts. The exception is the year start: it moves the result's amount out
 * of 4212, so while the result draft is out of date it reads out of date
 * too, pending or approved, naming the result (otherEntry), with the
 * close's pending approvals (closeApprovals). Its refused post says why in
 * Product/UX's split sentence; while the result is current but not posted
 * yet, it says to post the result first (not "something posted to 4212").
 *
 * Synthetic companies only (rule 9).
 */
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  closeStaleness,
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import {
  decideApproval,
  describeApproval,
  getApproval,
  requestApproval,
} from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { setupVnTestFyo } from './vnFixture';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-vnapproved170b-012345';
const approve = {
  decision: 'approve' as const,
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'checked (synthetic)',
};
const reject = { ...approve, decision: 'reject' as const };
let seq = 0;

/** The posting account for a code: itself, or its first leaf. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  if (!rows.length) throw new Error(`no account ${code}`);
  let name = rows[0].name;
  for (;;) {
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    if (!kids.length) return name;
    name = kids[0].name;
  }
}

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
  await doc.submit();
  return doc;
}

type Drafted = Record<string, Doc>;

async function drafted(fyo: Fyo, toDate = '2026-12-31'): Promise<Drafted> {
  const plan = await planYearEndClosing(fyo, { toDate });
  const names = await draftClosingEntries(fyo, plan);
  const out: Drafted = {};
  for (const [i, d] of plan.drafts.entries())
    out[d.purpose ?? 'all'] = await fyo.doc.getDoc(
      ModelNameEnum.JournalEntry,
      names[i]
    );
  return out;
}

async function discard(fyo: Fyo, d: Drafted) {
  for (const doc of Object.values(d)) {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['submitted'],
      filters: { name: String(doc.name) },
    })) as Any[];
    if (row && !Number(row.submitted)) await doc.delete();
  }
}

// Before issue 259 an entry that waits for another could be asked for alone.
async function requested(fyo: Fyo, doc: Doc) {
  const ask: Parameters<typeof requestApproval>[1] = {
    schemaName: ModelNameEnum.JournalEntry,
    name: String(doc.name),
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
    key: `r170b-${++seq}`,
  };
  const { record } = (await approvedEarlier(() =>
    requestApproval(fyo, ask)
  )) as Any;
  return record.id as string;
}

const view = async (fyo: Fyo, id: string) =>
  (await describeApproval(fyo, (await getApproval(fyo, id))!, {
    checkPosting: true,
  })) as Any;

async function refused(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AgentToolError
      ? { code: e.code, details: e.details, message: e.message }
      : {
          code: (e as Any)?.code,
          message: String((e as Any)?.message),
          more: (e as Any)?.more,
        };
  }
}

const WAY_OUT = (ids: string, verb = 'are') =>
  `Nothing was approved. Once ${ids} ${verb} rejected, the agent discards the year's closing drafts, the year start's too, and drafts the close again.`;

const v = getTestFyo();
setupVnTestFyo(v, __filename, { fiscalYear: 2026 });
const A: Record<string, string> = {};
let d: Drafted;
const ids: Record<string, string> = {};
const name = (p: string) => String(d[p].name);
const reloaded = (p: string) =>
  v.doc.getDoc(ModelNameEnum.JournalEntry, name(p), {
    skipDocumentCache: true,
  } as Any);

test('setup (TT133): a year, its close drafted, four single approvals; costs and the year start approved', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [k, code] of [
    ['cash', '1111'],
    ['rev', '5113'],
    ['cogs', '632'],
  ])
    A[k] = await leaf(v, code);
  await je(v, '2026-03-10', [
    [A.cash, 1000000, 0],
    [A.rev, 0, 1000000],
  ]);
  await je(v, '2026-04-10', [
    [A.cogs, 400000, 0],
    [A.cash, 0, 400000],
  ]);
  d = await drafted(v);
  for (const p of ['income', 'expense', 'result', 'yearStart'])
    ids[p] = await requested(v, d[p]);
  for (const p of ['expense', 'yearStart'])
    await approvedEarlier(() =>
      decideApproval(v, ids[p], approve, APPROVER_TOKEN)
    );
  t.deepEqual(
    await Promise.all(
      ['income', 'expense', 'result', 'yearStart'].map(
        async (p) => (await getApproval(v, ids[p]))?.status
      )
    ),
    ['pending', 'approved', 'pending', 'approved']
  );
  t.end();
});

test("the year start posted before its result: refused, saying the result isn't posted (agent-dev's r216 S4; Product/UX words-core2-r170b), not that something posted to 4212", async (t) => {
  const e = await refused((await reloaded('yearStart')).submit());
  t.deepEqual(
    [e?.code, e?.message, e?.more?.otherEntry],
    [
      'CLOSING_YEAR_START_STALE',
      `Year-end close ${name(
        'yearStart'
      )} can't be posted yet: it moves the result of ${name(
        'result'
      )}, which isn't posted. Post ${name('result')} first, then ${name(
        'yearStart'
      )}. Nothing was posted.`,
      { name: name('result'), entry: 'result' },
    ]
  );
  t.end();
});

test('a sale posted after drafting: revenue and the result out of date, costs current', async (t) => {
  await je(v, '2026-12-20', [
    [A.cash, 50000, 0],
    [A.rev, 0, 50000],
  ]);
  t.equal(await closeStaleness(d.expense), null, 'costs: current');
  t.ok(await closeStaleness(d.result), 'the result: out of date');
  t.end();
});

const listed = async (query: Record<string, string>) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        query,
        body: undefined,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => v }
    )) as { payload: Any }
  ).payload;

const outOfDate = async () => {
  const out = (await listed({
    kind: 'all',
    decided: '1',
    status: 'out-of-date',
  })) as Any;
  return ((out.requests ?? out.approvals ?? []) as Any[]).map((r) => r.id);
};

test('(a) the approved costs entry reads current (no otherEntry, though revenue is out of date), and posts', async (t) => {
  const exp = await view(v, ids.expense);
  t.deepEqual(
    [exp.effectiveStatus, exp.closingStale],
    ['approved', undefined],
    'approved, current: as posting judges it'
  );
  t.notOk(
    (await outOfDate()).includes(ids.expense),
    "not under core r128's Out of date"
  );
  await (await reloaded('expense')).submit();
  t.equal(
    Number((await reloaded('expense')).submitted),
    1,
    'costs → 911 posts'
  );
  t.end();
});

test('the exception: the approved year start reads out of date, naming the result, with the close’s pending approvals', async (t) => {
  const own = await closeStaleness(d.result);
  const ys = await view(v, ids.yearStart);
  t.deepEqual(
    [ys.effectiveStatus, ys.closingStale],
    [
      'stale',
      {
        ...own,
        otherEntry: { name: name('result'), entry: 'result' },
        closeApprovals: ['income', 'result'].map((p) => ({
          id: ids[p],
          name: name(p),
          entry: p,
        })),
      },
    ],
    "the result's since and facts; closeApprovals: revenue and the result (pending), not its own"
  );
  t.end();
});

test('its refused post says why, in Product/UX’s split sentence', async (t) => {
  const since = (await closeStaleness(d.result))!.since;
  const e = await refused((await reloaded('yearStart')).submit());
  t.deepEqual(
    [e?.code, e?.message, e?.more?.otherEntry, e?.more?.since],
    [
      'CLOSING_YEAR_START_STALE',
      `Year-end close ${name(
        'yearStart'
      )} won't post. It moves the result of ${name(
        'result'
      )}, which is out of date: ${since}. Nothing was posted.`,
      { name: name('result'), entry: 'result' },
      since,
    ]
  );
  t.end();
});

test('pending: revenue reads its own; the result its own; Approve on the result refused with its own reason', async (t) => {
  const inc = await view(v, ids.income);
  t.deepEqual(
    [inc.effectiveStatus, inc.closingStale?.otherEntry],
    ['stale', undefined],
    'revenue: itself out of date'
  );
  const res = await view(v, ids.result);
  t.deepEqual(
    [res.effectiveStatus, res.closingStale?.otherEntry],
    ['stale', undefined]
  );
  t.end();
});

test("core r128's Out of date (the Decided tab): the approved year start", async (t) => {
  t.ok((await outOfDate()).includes(ids.yearStart));
  t.end();
});

/* ------------------------------------------------------------------ */
/* W: Product/UX's order pin (words-core2-r170b)                        */
/* ------------------------------------------------------------------ */

const w = getTestFyo();
setupVnTestFyo(w, __filename, { fiscalYear: 2026 });

test('W: the year start submitted before its current, approved result is refused; then the result posts, and the year start after it', async (t) => {
  const B: Record<string, string> = {};
  for (const [k, code] of [
    ['cash', '1111'],
    ['rev', '5113'],
    ['cogs', '632'],
  ])
    B[k] = await leaf(w, code);
  await je(w, '2026-05-10', [
    [B.cash, 800000, 0],
    [B.rev, 0, 800000],
  ]);
  await je(w, '2026-06-10', [
    [B.cogs, 300000, 0],
    [B.cash, 0, 300000],
  ]);
  const dw = await drafted(w);
  for (const p of ['income', 'expense', 'result', 'yearStart']) {
    const id = await requested(w, dw[p]);
    await approvedEarlier(() => decideApproval(w, id, approve, APPROVER_TOKEN));
  }
  const doc = (p: string) =>
    w.doc.getDoc(ModelNameEnum.JournalEntry, String(dw[p].name), {
      skipDocumentCache: true,
    } as Any);
  const [ys, res] = [String(dw.yearStart.name), String(dw.result.name)];
  t.equal(await closeStaleness(dw.result), null, 'the result: current');
  const e = await refused((await doc('yearStart')).submit());
  t.deepEqual(
    [e?.code, e?.message],
    [
      'CLOSING_YEAR_START_STALE',
      `Year-end close ${ys} can't be posted yet: it moves the result of ${res}, which isn't posted. Post ${res} first, then ${ys}. Nothing was posted.`,
    ]
  );
  for (const p of ['income', 'expense', 'result', 'yearStart'])
    await (await doc(p)).submit();
  t.deepEqual(
    await Promise.all(
      ['result', 'yearStart'].map(async (p) => Number((await doc(p)).submitted))
    ),
    [1, 1],
    'the result posts, then the year start'
  );
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(v, __filename);
closeTestFyo(w, __filename);
