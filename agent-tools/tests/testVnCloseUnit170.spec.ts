/**
 * core2 r170 (Product/UX's S3 on ui r168 + core2 r167b; words-core2-r170):
 * a Vietnamese close is one unit on the Approvals page. Approved one entry
 * at a time, it stalled: the owner rejected the out-of-date entries, the
 * year's other closing approvals stayed pending (the year start's page said
 * "still posts as above"), so the agent couldn't discard the drafts and the
 * redraft was refused (CLOSING_DRAFT_EXISTS). Now, when one draft of the
 * close is out of date, every other pending approval of it reads out of
 * date too (closingStale.otherEntry: the first stale draft in the close's
 * order, with its since and facts), Approve is refused ("can't be approved
 * on its own"), and the way out names every pending approval of the close
 * (closingStale.closeApprovals); an approved one is left unsaid (Q-W2).
 * Posting and a batch still judge each entry alone.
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
import { decideBatch, describeBatch, getBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-vnunit170-0123456789ab';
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
    key: `r170-${++seq}`,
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

/* ------------------------------------------------------------------ */
/* V: TT133, the four entries approved one at a time                   */
/* ------------------------------------------------------------------ */

const v = getTestFyo();
setupVnTestFyo(v, __filename, { fiscalYear: 2026 });
const A: Record<string, string> = {};
let d: Drafted;
const ids: Record<string, string> = {};

test('V (TT133): four single approvals; untouched, all read current; the year start approved', async (t) => {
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
  t.deepEqual(Object.keys(d).sort(), [
    'expense',
    'income',
    'result',
    'yearStart',
  ]);
  for (const p of ['income', 'expense', 'result', 'yearStart'])
    ids[p] = await requested(v, d[p]);
  for (const p of ['income', 'expense', 'result', 'yearStart']) {
    const shown = await view(v, ids[p]);
    t.deepEqual(
      [shown.effectiveStatus, shown.closingStale],
      ['pending', undefined],
      `${p}: current`
    );
  }
  await approvedEarlier(() =>
    decideApproval(v, ids.yearStart, approve, APPROVER_TOKEN)
  );
  t.equal((await getApproval(v, ids.yearStart))?.status, 'approved');
  t.end();
});

test('a cost posted after drafting: costs and the result out of date; revenue reads out of date too, naming the costs entry (the first in order), not the result', async (t) => {
  await je(v, '2026-12-20', [
    [A.cogs, 30000, 0],
    [A.cash, 0, 30000],
  ]);
  const own = await closeStaleness(d.expense);
  const pending = ['income', 'expense', 'result'].map((p) => ({
    id: ids[p],
    name: String(d[p].name),
    entry: p,
  }));
  const exp = await view(v, ids.expense);
  t.deepEqual(
    [exp.effectiveStatus, exp.closingStale],
    ['stale', { ...own, closeApprovals: pending }],
    'costs: its own reason; closeApprovals the three pending, the approved year start left unsaid (Q-W2)'
  );
  t.equal(exp.closingStale.otherEntry, undefined, 'its own: no otherEntry');
  const inc = await view(v, ids.income);
  t.deepEqual(
    [inc.effectiveStatus, inc.closingStale],
    [
      'stale',
      {
        ...own,
        otherEntry: { name: String(d.expense.name), entry: 'expense' },
        closeApprovals: pending,
      },
    ],
    'revenue, itself current: the costs entry’s since and facts, otherEntry the costs entry'
  );
  t.equal(
    await closeStaleness(d.income),
    null,
    'posting judges revenue → 911 alone: current'
  );
  // core2 r170b (Product/UX): the year start names the result it moves,
  // though the costs entry is first in order.
  t.deepEqual(
    (await closeStaleness(d.yearStart, { asUnit: true }))?.otherEntry,
    { name: String(d.result.name), entry: 'result' },
    'the year start reads out of date too, naming the result'
  );
  t.equal(
    (await view(v, ids.result)).closingStale.otherEntry,
    undefined,
    'the result: its own reason'
  );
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

test('core-dev’s r170 reading (1): the Approvals lists (single and kind=all) read the close as one unit too, as its page does (core r126: list = page)', async (t) => {
  const pending = ['income', 'expense', 'result'].map((p) => ids[p]);
  for (const q of [{}, { kind: 'all' }] as Record<string, string>[]) {
    const p = await listed(q);
    const rows = (p.approvals ?? p.requests) as Any[];
    const row = (id: string) => rows.find((r) => r.id === id);
    t.deepEqual(
      [
        row(ids.income)?.effectiveStatus,
        row(ids.income)?.closingStale?.otherEntry,
        (row(ids.income)?.closingStale?.closeApprovals ?? []).map(
          (c: Any) => c.id
        ),
        row(ids.expense)?.effectiveStatus,
        row(ids.expense)?.closingStale?.otherEntry,
      ],
      [
        'stale',
        { name: String(d.expense.name), entry: 'expense' },
        pending,
        'stale',
        undefined,
      ],
      `${JSON.stringify(
        q
      )}: revenue out of date naming the costs entry, the three pending; costs its own`
    );
  }
  t.end();
});

test('Approve on revenue refused: "can\'t be approved on its own", the costs entry\'s reason, the way out naming every pending approval; nothing approved', async (t) => {
  const own = (await closeStaleness(d.expense))!;
  const e = await refused(
    decideApproval(v, ids.income, approve, APPROVER_TOKEN)
  );
  t.deepEqual(
    [e?.code, e?.message],
    [
      'APPROVAL_STALE',
      `Year-end close ${String(
        d.income.name
      )} can't be approved on its own. ${String(
        d.expense.name
      )} (costs to 911), from the same close, is out of date: ${
        own.since
      }. ${WAY_OUT(`${ids.income}, ${ids.expense} and ${ids.result}`)}`,
    ]
  );
  t.equal(
    (await getApproval(v, ids.income))?.status,
    'pending',
    'nothing approved'
  );
  const c = await refused(
    decideApproval(v, ids.expense, approve, APPROVER_TOKEN)
  );
  t.equal(
    c?.message,
    `Year-end close ${String(d.expense.name)} can't be posted: ${
      own.since
    }. ${WAY_OUT(`${ids.income}, ${ids.expense} and ${ids.result}`)}`,
    'costs: its own reason, the same way out'
  );
  t.end();
});

test('the owner rejects as the pages say: the way out shrinks to what is still pending; once all are rejected the agent discards and drafts again, and the new close approves', async (t) => {
  await decideApproval(v, ids.expense, reject, APPROVER_TOKEN);
  await decideApproval(v, ids.result, reject, APPROVER_TOKEN);
  const inc = await view(v, ids.income);
  t.deepEqual(
    inc.closingStale.closeApprovals,
    [{ id: ids.income, name: String(d.income.name), entry: 'income' }],
    'only revenue’s still pending'
  );
  const e = await refused(
    decideApproval(v, ids.income, approve, APPROVER_TOKEN)
  );
  t.ok(
    String(e?.message).endsWith(WAY_OUT(ids.income, 'is')),
    String(e?.message).slice(-160)
  );
  await decideApproval(v, ids.income, reject, APPROVER_TOKEN);
  await discard(v, d);
  const again = await drafted(v);
  t.deepEqual(
    Object.keys(again).sort(),
    ['expense', 'income', 'result', 'yearStart'],
    'drafted again: no CLOSING_DRAFT_EXISTS'
  );
  for (const p of ['income', 'expense', 'result', 'yearStart']) {
    const id = await requested(v, again[p]);
    t.equal((await view(v, id)).closingStale, undefined, `${p}: current`);
    await approvedEarlier(() => decideApproval(v, id, approve, APPROVER_TOKEN));
    t.equal((await getApproval(v, id))?.status, 'approved', `${p}: approved`);
  }
  await discard(v, again);
  t.end();
});

/* ------------------------------------------------------------------ */
/* N: TT99                                                             */
/* ------------------------------------------------------------------ */

const n = getTestFyo();

test('N (TT99): a selling cost after drafting: the revenue approval reads out of date, naming the costs entry', async (t) => {
  const options = await resolveSetupWizardOptions(n, {
    companyName: 'Công ty Mẫu TT99 r170 (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, n);
  const cash = await leaf(n, '1111');
  const rev = await leaf(n, '5113');
  const sell = await leaf(n, '641');
  await je(n, '2026-03-01', [
    [cash, 900000, 0],
    [rev, 0, 900000],
  ]);
  await je(n, '2026-04-01', [
    [sell, 300000, 0],
    [cash, 0, 300000],
  ]);
  const dn = await drafted(n);
  const income = await requested(n, dn.income);
  const expense = await requested(n, dn.expense);
  await je(n, '2026-12-20', [
    [sell, 10000, 0],
    [cash, 0, 10000],
  ]);
  const shown = await view(n, income);
  t.deepEqual(
    [
      shown.effectiveStatus,
      shown.closingStale?.otherEntry,
      shown.closingStale?.facts?.entry,
      (shown.closingStale?.closeApprovals ?? []).map((c: Any) => c.id),
    ],
    [
      'stale',
      { name: String(dn.expense.name), entry: 'expense' },
      'expense',
      [income, expense],
    ]
  );
  t.end();
});

test('close N', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await n.close();
  t.end();
});
closeTestFyo(v, __filename);
