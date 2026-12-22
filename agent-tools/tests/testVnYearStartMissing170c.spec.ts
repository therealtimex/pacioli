/**
 * core2 r170c (core-dev's S4s on core2 r170b; the lead; Product/UX
 * words-core2-r170c): a year start's refused post names a missing earlier
 * year start too, by date, with the tool call and its toDate, so the agent
 * doesn't fix one reason and meet the other on the next try. And a batch
 * holding the year start but not its result reads it out of date, as a
 * single approval does (posting refuses it then); with the result in the
 * batch, the result's own item says so, as before (r167's pins).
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
  planYearStartOnly,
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

const APPROVER_TOKEN = 'test-approver-token-vnmissing170c-0123456';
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
    key: `r170c-${++seq}`,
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

/** A year's activity: a sale and a cost, posted. */
async function year(fyo: Fyo, y: number, sale: number, cost: number) {
  const A = {
    cash: await leaf(fyo, '1111'),
    rev: await leaf(fyo, '5113'),
    cogs: await leaf(fyo, '632'),
  };
  await je(fyo, `${y}-03-10`, [
    [A.cash, sale, 0],
    [A.rev, 0, sale],
  ]);
  await je(fyo, `${y}-04-10`, [
    [A.cogs, cost, 0],
    [A.cash, 0, cost],
  ]);
  return A;
}

const reload = (fyo: Fyo, name: string) =>
  fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
    skipDocumentCache: true,
  } as Any);
async function postAll(fyo: Fyo, d: Drafted) {
  for (const p of ['income', 'expense', 'result', 'yearStart'])
    if (d[p]) await (await reload(fyo, String(d[p].name))).submit();
}

/**
 * Years `from`..2025 closed with their year starts, 2026's activity and
 * close drafted (its year start of 2027-01-01 too), then the year starts
 * `cancel` (latest first) cancelled: missing again.
 */
async function company(fyo: Fyo, from: number, cancel: string[]) {
  const starts: Record<string, string> = {};
  for (let y = from; y <= 2025; y++) {
    await year(fyo, y, 700000, 200000);
    const d = await drafted(fyo, `${y}-12-31`);
    await postAll(fyo, d);
    starts[`${y + 1}-01-01`] = String(d.yearStart.name);
  }
  const A = await year(fyo, 2026, 900000, 100000);
  const d = await drafted(fyo, '2026-12-31');
  for (const date of cancel) await (await reload(fyo, starts[date])).cancel();
  return { A, d };
}

const tool = (toDates: string[]) =>
  `(create_draft_closing_entries with ${toDates
    .map((t) => `toDate ${t}`)
    .join(', then ')} and yearStartOnly)`;

/* X: one missing; W1, then its order followed through to the end */
const x = getTestFyo();
setupVnTestFyo(x, `${__filename}-x.spec.ts`, { fiscalYear: 2025 });
let dx: Drafted;

test('X: 2025 closed, its year start of 2026-01-01 cancelled; 2026’s close drafted', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  dx = (await company(x, 2025, ['2026-01-01'])).d;
  t.deepEqual(Object.keys(dx).sort(), [
    'expense',
    'income',
    'result',
    'yearStart',
  ]);
  t.end();
});

test('W1: the year start of 2027-01-01 before its result, with 2026-01-01 missing: one order sentence', async (t) => {
  const [ys, res] = [String(dx.yearStart.name), String(dx.result.name)];
  const e = await refused((await reload(x, ys)).submit());
  t.deepEqual(
    [e?.code, e?.message, e?.more?.missing],
    [
      'CLOSING_YEAR_START_STALE',
      `Year-end close ${ys} can't be posted yet: it moves the result of ${res}, which isn't posted, and the year start of 2026-01-01 is missing. Draft and post the year start of 2026-01-01 first ${tool(
        ['2025-12-31']
      )}, then post ${res}, then ${ys}. Nothing was posted.`,
      ['2026-01-01'],
    ]
  );
  t.end();
});

test('W1 followed: the year start of 2026-01-01 drafted with that toDate and posted, then the close, then 2027-01-01: everything posts', async (t) => {
  const names = await draftClosingEntries(
    x,
    await planYearStartOnly(x, { toDate: '2025-12-31' })
  );
  await (await reload(x, names[0])).submit();
  await postAll(x, dx);
  t.deepEqual(
    await Promise.all(
      ['income', 'expense', 'result', 'yearStart'].map(async (p) =>
        Number((await reload(x, String(dx[p].name))).submitted)
      )
    ),
    [1, 1, 1, 1]
  );
  t.end();
});

/* Z: one missing; W2, and a batch of the year start alone */
const z = getTestFyo();
setupVnTestFyo(z, `${__filename}-z.spec.ts`, { fiscalYear: 2025 });
let dz: Drafted;

test('Z: as X; then a sale after drafting, so the result is out of date', async (t) => {
  const { A, d } = await company(z, 2025, ['2026-01-01']);
  dz = d;
  await je(z, '2026-12-20', [
    [A.cash, 50000, 0],
    [A.rev, 0, 50000],
  ]);
  t.ok(await closeStaleness(dz.result), 'the result: out of date');
  t.end();
});

test('W2: the split sentence, then the missing year start by date, with the tool, before the one of 2027-01-01', async (t) => {
  const [ys, res] = [String(dz.yearStart.name), String(dz.result.name)];
  const since = (await closeStaleness(dz.result))!.since;
  const e = await refused((await reload(z, ys)).submit());
  t.deepEqual(
    [e?.code, e?.message, e?.more?.missing],
    [
      'CLOSING_YEAR_START_STALE',
      `Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${since}. The year start of 2026-01-01 is missing too: draft and post it ${tool(
        ['2025-12-31']
      )} before the one of 2027-01-01. Nothing was posted.`,
      ['2026-01-01'],
    ]
  );
  t.end();
});

test('the batch parity: a batch holding the year start but not its result reads it out of date, naming the result', async (t) => {
  const out = (await invokeAgentTool(z, 'request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: String(dz.yearStart.name) },
    ],
    idempotencyKey: `r170c-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year start (synthetic)',
  })) as Any;
  const id = out.result.batch.id as string;
  const shown = (await describeBatch(z, (await getBatch(z, id))!, {
    checkCurrent: true,
  })) as Any;
  t.deepEqual(
    ((shown.notCurrent ?? []) as Any[]).map((n) => [
      n.name,
      n.status,
      n.closingStale?.otherEntry,
    ]),
    [
      [
        String(dz.yearStart.name),
        'close out of date',
        { name: String(dz.result.name), entry: 'result' },
      ],
    ]
  );
  t.end();
});

/** core2 r171b: a draft journal entry, not a close, for a batch. */
async function draftJe(fyo: Fyo, amount: number) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2027-01-05'),
    accounts: [
      { account: await leaf(fyo, '1111'), debit: fyo.pesa(amount) },
      { account: await leaf(fyo, '5113'), credit: fyo.pesa(amount) },
    ],
  } as DocValueMap);
  await doc.sync();
  return doc;
}

const yearStartBatch = async (with_: Doc[] = []) => {
  const out = (await invokeAgentTool(z, 'request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: String(dz.yearStart.name) },
      ...with_.map((d) => ({
        schemaName: 'JournalEntry',
        name: String(d.name),
      })),
    ],
    idempotencyKey: `r171-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year start (synthetic)',
  })) as Any;
  const id = out.result.batch.id as string;
  const shown = (await describeBatch(z, (await getBatch(z, id))!, {
    checkCurrent: true,
  })) as Any;
  const stale = (shown.notCurrent as Any[])[0].closingStale;
  const e = (await decideBatch(z, id, approve, APPROVER_TOKEN).then(
    () => null,
    (x: unknown) => x
  )) as AgentToolError | null;
  return { id, stale, e };
};

test('r171 (core-dev S4 on r170c; Product/UX words-core2-r171): approving that batch is refused, the year start moving an out-of-date result, and the way out rejects the batch', async (t) => {
  const { id, stale, e } = await yearStartBatch();
  const [ys, res] = [String(dz.yearStart.name), String(dz.result.name)];
  t.deepEqual(stale.closeApprovals, [], 'no other pending approval');
  t.equal(e?.code, 'APPROVAL_STALE');
  t.equal(
    e?.message,
    `Approval batch ${id} can't be approved. Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${stale.since}. Nothing was approved. Reject batch ${id}, and the agent discards the year's closing drafts, ${ys} too, and drafts the close again, for your approval.`
  );
  await decideBatch(z, id, reject, APPROVER_TOKEN);
  t.end();
});

test("r171: with the result's own approval pending, the way out names it too", async (t) => {
  const apr = await requested(z, dz.result);
  const { id, stale, e } = await yearStartBatch();
  const [ys, res] = [String(dz.yearStart.name), String(dz.result.name)];
  t.deepEqual(stale.closeApprovals, [{ id: apr, name: res, entry: 'result' }]);
  t.equal(
    e?.message,
    `Approval batch ${id} can't be approved. Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${stale.since}. Nothing was approved. Reject batch ${id} and ${apr}, and the agent discards the year's closing drafts, ${ys} too, and drafts the close again, for your approval.`
  );
  await decideBatch(z, id, reject, APPROVER_TOKEN);
  await decideApproval(z, apr, reject, APPROVER_TOKEN);
  t.end();
});

test("r173 (verifier-2's S4-1 on r171): the close's single approvals are named oldest first by request, not by entry", async (t) => {
  // Asked out of entry order (income before expense), apart in time, so
  // oldest first differs from entry order and from newest first. (The
  // result's same content was rejected above, so it isn't asked again.)
  const gap = () => new Promise((r) => setTimeout(r, 15));
  const asked: { id: string; name: string; entry: string }[] = [];
  for (const entry of ['expense', 'income']) {
    asked.push({
      id: await requested(z, dz[entry]),
      name: String(dz[entry].name),
      entry,
    });
    await gap();
  }
  const { id, stale, e } = await yearStartBatch();
  t.deepEqual(stale.closeApprovals, asked, 'expense, then income');
  t.ok(
    e?.message.includes(
      `Reject batch ${id}, ${asked[0].id} and ${asked[1].id}, `
    ),
    e?.message
  );
  await decideBatch(z, id, reject, APPROVER_TOKEN);
  for (const a of asked) await decideApproval(z, a.id, reject, APPROVER_TOKEN);
  t.end();
});

test("r171b (Product/UX words-core2-r171b): the batch's other documents are rejected with it, and the agent asks for them again", async (t) => {
  const [ys, res] = [String(dz.yearStart.name), String(dz.result.name)];
  const two = [await draftJe(z, 100000), await draftJe(z, 200000)];
  const b2 = await yearStartBatch(two);
  t.equal(
    b2.e?.message,
    `Approval batch ${b2.id} can't be approved. Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${b2.stale.since}. Nothing was approved. Reject batch ${b2.id}, and the agent discards the year's closing drafts, ${ys} too, and drafts the close again. Rejecting the batch also rejects its 2 other documents; the agent asks for them again with the new close, in a new batch for your approval.`,
    'two other documents'
  );
  await decideBatch(z, b2.id, reject, APPROVER_TOKEN);
  const b1 = await yearStartBatch([two[0]]);
  t.equal(
    b1.e?.message,
    `Approval batch ${b1.id} can't be approved. Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${b1.stale.since}. Nothing was approved. Reject batch ${b1.id}, and the agent discards the year's closing drafts, ${ys} too, and drafts the close again. Rejecting the batch also rejects its other document; the agent asks for it again with the new close, in a new batch for your approval.`,
    'one other document'
  );
  await decideBatch(z, b1.id, reject, APPROVER_TOKEN);
  for (const d of two) await d.delete();
  t.end();
});

/* Y: two missing, oldest first */
const y = getTestFyo();
setupVnTestFyo(y, `${__filename}-y.spec.ts`, { fiscalYear: 2024 });
let dy: Drafted;
let ay: Record<string, string>;

test('Y: 2024 and 2025 closed, both year starts cancelled (latest first); 2026’s close drafted', async (t) => {
  const { A, d } = await company(y, 2024, ['2026-01-01', '2025-01-01']);
  [dy, ay] = [d, A];
  t.ok(dy.yearStart, 'the year start of 2027-01-01 drafted');
  t.end();
});

test('W1 with two missing: both by date, oldest first, each with its toDate', async (t) => {
  const [ys, res] = [String(dy.yearStart.name), String(dy.result.name)];
  const e = await refused((await reload(y, ys)).submit());
  t.deepEqual(
    [e?.message, e?.more?.missing],
    [
      `Year-end close ${ys} can't be posted yet: it moves the result of ${res}, which isn't posted, and the year starts of 2025-01-01 and 2026-01-01 are missing. Draft and post the year starts of 2025-01-01 and 2026-01-01 first, oldest first ${tool(
        ['2024-12-31', '2025-12-31']
      )}, then post ${res}, then ${ys}. Nothing was posted.`,
      ['2025-01-01', '2026-01-01'],
    ]
  );
  t.end();
});

test('W2 with two missing', async (t) => {
  await je(y, '2026-12-20', [
    [ay.cash, 50000, 0],
    [ay.rev, 0, 50000],
  ]);
  const [ys, res] = [String(dy.yearStart.name), String(dy.result.name)];
  const since = (await closeStaleness(dy.result))!.since;
  const e = await refused((await reload(y, ys)).submit());
  t.equal(
    e?.message,
    `Year-end close ${ys} won't post. It moves the result of ${res}, which is out of date: ${since}. The year starts of 2025-01-01 and 2026-01-01 are missing too: draft and post them, oldest first ${tool(
      ['2024-12-31', '2025-12-31']
    )}, before the one of 2027-01-01. Nothing was posted.`
  );
  t.end();
});

test('planYearStartOnly’s own refusal carries the same bracket (core-dev’s note)', async (t) => {
  const e = await refused(planYearStartOnly(y, { toDate: '2025-12-31' }));
  t.ok(
    String(e?.message).endsWith(
      `Draft and post it first, oldest first ${tool(['2024-12-31'])}.`
    ),
    String(e?.message)
  );
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(x, `${__filename}-x.spec.ts`);
closeTestFyo(z, `${__filename}-z.spec.ts`);
closeTestFyo(y, `${__filename}-y.spec.ts`);
