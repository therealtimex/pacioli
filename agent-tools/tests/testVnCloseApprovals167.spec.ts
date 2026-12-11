/**
 * core2 r167 (#117 on the Approvals page; Product/UX words-core2-r167): a
 * Vietnamese stale close reaches core r125's approval check, because core2
 * r166's per-entry check is folded into core r124's assertCloseCurrent,
 * which closeStaleness calls. So:
 * - its approval reads stale with `closingStale { code, since, facts }`,
 *   the facts a vi/pl page words the sentence from (whole đồng as decimal
 *   strings, on the account's usual side);
 * - Approve is refused with nothing approved, the way out discarding the
 *   year's other closing drafts and the year start too (Q2), alone or in
 *   a batch (core-verify r97 S4-2 on core r125c);
 * - posting's refusal carries the same facts.
 * Product/UX's pins: (a), (a′) now '0', (b) moved '0', (c) several, a
 * negative (the unusual side); the result at a profit, a loss and 0. A TT99
 * company too; an untouched close approves as before. A C corporation's
 * closingStale stays { code, since } (testApprovalCloseStale125).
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
import { decideBatch, describeBatch, getBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-vnclose167-0123456789ab';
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

async function requested(fyo: Fyo, doc: Doc) {
  const { record } = (await requestApproval(fyo, {
    schemaName: ModelNameEnum.JournalEntry,
    name: String(doc.name),
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
    key: `r167-${++seq}`,
  })) as Any;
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

const Y = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const since = (what: string) =>
  `since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${what}`;
const WAY_OUT = (names: string, id: string) =>
  `Once ${id} is rejected, the agent discards ${names} and the year's other closing drafts, the year start's too, and drafts the close again.`;
// core2 r170: a single approval's way out names every pending approval of
// the close (here only this one) and discards all its drafts.
const WAY_OUT_ONE = (ids: string) =>
  `Once ${ids} is rejected, the agent discards the year's closing drafts, the year start's too, and drafts the close again.`;
const S911 = { number: '911', name: 'Xác định kết quả kinh doanh' };
const S4212 = {
  number: '4212',
  name: 'Lợi nhuận sau thuế chưa phân phối năm nay',
};
const REV = { number: '5113-05', name: 'Doanh thu dịch vụ (thử nghiệm)' };

/* ------------------------------------------------------------------ */
/* V: TT133                                                            */
/* ------------------------------------------------------------------ */

const v = getTestFyo();
setupVnTestFyo(v, __filename, { fiscalYear: 2026 });
const A: Record<string, string> = {};

test('V (TT133) setup: revenue 1,000,000 and 20,000 (515), cost of sales 400,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [k, code] of [
    ['cash', '1111'],
    ['rev', '5113'],
    ['goods', '5111'],
    ['fin', '515'],
    ['other', '711'],
    ['cogs', '632'],
    ['fincost', '635'],
  ])
    A[k] = await leaf(v, code);
  await je(v, '2026-03-10', [
    [A.cash, 1000000, 0],
    [A.rev, 0, 1000000],
  ]);
  A.finJe = String(
    (
      await je(v, '2026-03-20', [
        [A.cash, 20000, 0],
        [A.fin, 0, 20000],
      ])
    ).name
  );
  await je(v, '2026-04-10', [
    [A.cogs, 400000, 0],
    [A.cash, 0, 400000],
  ]);
  t.end();
});

test('(a) an approval of revenue → 911, a sale posted after: stale, closingStale with facts; Approve refused, the way out discarding the year’s other drafts (Q2); posting’s refusal the same facts', async (t) => {
  const d = await drafted(v);
  const id = await requested(v, d.income);
  const before = await view(v, id);
  t.deepEqual(
    [before.effectiveStatus, before.closingStale],
    ['pending', undefined],
    'current: pending, no closingStale'
  );
  await je(v, '2026-12-20', [
    [A.cash, 50000, 0],
    [A.rev, 0, 50000],
  ]);
  // The entry also moves 515-05's 20,000, unchanged: only 5113-05 is listed.
  const facts = {
    entry: 'income',
    ...Y,
    accounts: [{ ...REV, kind: 'income', now: '1050000', moved: '1000000' }],
  };
  const shown = await view(v, id);
  t.deepEqual(
    [shown.effectiveStatus, shown.closingStale],
    [
      'stale',
      {
        code: 'CLOSING_ENTRY_STALE',
        since: since(
          '5113-05 Doanh thu dịch vụ (thử nghiệm) for the year now comes to 1,050,000, but the entry moves 1,000,000 from it'
        ),
        facts,
        closeApprovals: [{ id, name: String(d.income.name), entry: 'income' }],
      },
    ],
    'stale; since beside the facts (ui-dev); amounts decimal strings, never numbers; core2 r170: closeApprovals, this one alone pending'
  );
  const e = await refused(decideApproval(v, id, approve, APPROVER_TOKEN));
  t.deepEqual(
    [e?.code, e?.message, e?.details?.closingStale?.facts],
    [
      'APPROVAL_STALE',
      `Year-end close ${String(d.income.name)} can't be posted: ${
        shown.closingStale.since
      }. Nothing was approved. ${WAY_OUT_ONE(id)}`,
      facts,
    ],
    'Approve refused; Q2’s sentence, the year start’s too'
  );
  t.equal((await getApproval(v, id))?.status, 'pending', 'nothing approved');
  const posting = await refused(d.income.submit());
  t.deepEqual(
    [posting?.code, posting?.more?.facts, posting?.more?.since],
    ['CLOSING_ENTRY_STALE', facts, shown.closingStale.since],
    'posting’s refusal: the same facts and clause'
  );
  t.deepEqual(
    (await closeStaleness(d.result))?.facts,
    {
      entry: 'result',
      ...Y,
      result: { now: '670000', moved: '620000', from: S911, to: S4212 },
    },
    'the result entry: a profit, now and moved'
  );
  await decideApproval(v, id, reject, APPROVER_TOKEN);
  await discard(v, d);
  t.end();
});

test('a batch of the four: two closes out of date, each with facts; Approve refused, the way out naming both and the year’s other drafts (core-verify r97 S4-2)', async (t) => {
  const d = await drafted(v);
  const order = ['income', 'expense', 'result', 'yearStart'];
  const out = (await invokeAgentTool(v, 'request_batch_approval', {
    documents: order.map((p) => ({
      schemaName: 'JournalEntry',
      name: String(d[p].name),
    })),
    idempotencyKey: `r167-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
  })) as Any;
  const id = out.result.batch.id as string;
  await je(v, '2026-12-21', [
    [A.cash, 10000, 0],
    [A.rev, 0, 10000],
  ]);
  const shown = (await describeBatch(v, (await getBatch(v, id))!, {
    checkCurrent: true,
  })) as Any;
  t.deepEqual(
    (shown.notCurrent as Any[]).map((n) => [
      n.name,
      n.status,
      n.closingStale?.facts?.entry,
    ]),
    [
      [String(d.income.name), 'close out of date', 'income'],
      [String(d.result.name), 'close out of date', 'result'],
    ],
    'revenue → 911 and the result, each with its facts'
  );
  const e = await refused(decideBatch(v, id, approve, APPROVER_TOKEN));
  t.ok(
    String(e?.message).endsWith(
      `Nothing was approved. ${WAY_OUT(
        `${String(d.income.name)}, ${String(d.result.name)}`,
        `batch ${id}`
      )}`
    ),
    `the batch's way out: ${String(e?.message).slice(-200)}`
  );
  await decideBatch(v, id, reject, APPROVER_TOKEN);
  await discard(v, d);
  t.end();
});

test('the facts: (a′) now 0; (b) not moved, a negative (the unusual side); (c) several; the result at 0 and a loss', async (t) => {
  // (a′): the 515 sale cancelled after drafting.
  let d = await drafted(v);
  await (await v.doc.getDoc(ModelNameEnum.JournalEntry, A.finJe)).cancel();
  t.deepEqual(
    (await closeStaleness(d.income))?.facts?.accounts,
    [
      {
        number: '515-05',
        name: 'Lãi tỷ giá (thử nghiệm)',
        kind: 'income',
        now: '0',
        moved: '20000',
      },
    ],
    '(a′) now 0'
  );
  await discard(v, d);
  // (b) and a negative: a cost account credited after drafting.
  d = await drafted(v);
  await je(v, '2026-12-22', [
    [A.cash, 25000, 0],
    [A.fincost, 0, 25000],
  ]);
  const b = await closeStaleness(d.expense);
  t.deepEqual(
    [b?.facts?.accounts, b?.since],
    [
      [
        {
          number: '635-05',
          name: 'Lỗ tỷ giá (thử nghiệm)',
          kind: 'expense',
          now: '-25000',
          moved: '0',
        },
      ],
      since(
        "635-05 Lỗ tỷ giá (thử nghiệm) now has 25,000 (a credit) for the year, which the entry doesn't move"
      ),
    ],
    '(b) moved 0; now negative: a cost account’s credit'
  );
  await discard(v, d);
  // (c): two revenue accounts the entry lacks.
  d = await drafted(v);
  await je(v, '2026-12-23', [
    [A.cash, 30000, 0],
    [A.goods, 0, 30000],
  ]);
  await je(v, '2026-12-23', [
    [A.cash, 40000, 0],
    [A.other, 0, 40000],
  ]);
  t.deepEqual(
    (await closeStaleness(d.income))?.facts?.accounts,
    [
      {
        number: '5111',
        name: 'Doanh thu bán hàng hóa',
        kind: 'income',
        now: '30000',
        moved: '0',
      },
      {
        number: '711',
        name: 'Thu nhập khác',
        kind: 'income',
        now: '40000',
        moved: '0',
      },
    ],
    '(c) several, in the words’ order'
  );
  await discard(v, d);
  // The result at 0, then a loss.
  d = await drafted(v);
  const profit = (await closeStaleness(d.result)) ?? null;
  t.equal(profit, null, 'drafted now: current');
  // revenue 1,000,000 + 10,000 + 50,000 + 30,000 + 40,000; costs 400,000
  // − 25,000 (credited).
  await je(v, '2026-12-24', [
    [A.cogs, 755000, 0],
    [A.cash, 0, 755000],
  ]);
  t.deepEqual(
    (await closeStaleness(d.result))?.facts?.result,
    { now: '0', moved: '755000', from: S911, to: S4212 },
    'the result now 0'
  );
  await je(v, '2026-12-24', [
    [A.cogs, 100000, 0],
    [A.cash, 0, 100000],
  ]);
  t.deepEqual(
    (await closeStaleness(d.result))?.facts?.result,
    { now: '-100000', moved: '755000', from: S911, to: S4212 },
    'a loss: negative'
  );
  await discard(v, d);
  t.end();
});

test('an untouched Vietnamese close: its approval reads pending, no closingStale, and approves', async (t) => {
  const d = await drafted(v);
  const id = await requested(v, d.income);
  const shown = await view(v, id);
  t.deepEqual(
    [shown.effectiveStatus, shown.closingStale],
    ['pending', undefined]
  );
  await decideApproval(v, id, approve, APPROVER_TOKEN);
  t.equal((await getApproval(v, id))?.status, 'approved');
  t.end();
});

test('core2 r167b: a hand-made entry with revenue and cost lines ("both"): each account’s kind says which side is usual, so a negative is worded right', async (t) => {
  await je(v, '2027-03-10', [
    [A.cash, 100000, 0],
    [A.rev, 0, 100000],
  ]);
  await je(v, '2027-04-10', [
    [A.cogs, 40000, 0],
    [A.cash, 0, 40000],
  ]);
  const hand = v.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Closing Entry',
    date: parseCalendarDate('2027-12-31'),
    accounts: (
      [
        [A.rev, 100000, 0],
        [A.cogs, 0, 40000],
        [await leaf(v, '911'), 0, 60000],
      ] as [string, number, number][]
    ).map(([account, debit, credit]) => ({
      account,
      debit: v.pesa(debit),
      credit: v.pesa(credit),
    })),
  } as DocValueMap);
  await hand.sync();
  await je(v, '2027-12-20', [
    [A.cash, 5000, 0],
    [A.rev, 0, 5000],
  ]);
  // A refund larger than the year's cost: 632 now a credit (the unusual side).
  await je(v, '2027-12-21', [
    [A.cash, 60000, 0],
    [A.cogs, 0, 60000],
  ]);
  const facts = (await closeStaleness(hand))?.facts;
  t.deepEqual(
    [facts?.entry, facts?.accounts],
    [
      'both',
      [
        { ...REV, kind: 'income', now: '105000', moved: '100000' },
        {
          number: '632',
          name: 'Giá vốn hàng bán',
          kind: 'expense',
          now: '-20000',
          moved: '40000',
        },
      ],
    ],
    'kind on every account: 5113-05 income, 632 expense (now -20000: a credit)'
  );
  await hand.delete();
  t.end();
});

/* ------------------------------------------------------------------ */
/* N: TT99                                                             */
/* ------------------------------------------------------------------ */

const n = getTestFyo();

test('N (TT99): a selling cost (641) after drafting: the costs entry’s approval stale with facts; Approve refused with the Vietnamese way out', async (t) => {
  const options = await resolveSetupWizardOptions(n, {
    companyName: 'Công ty Mẫu TT99 r167 (synthetic)',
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
  const d = await drafted(n);
  const id = await requested(n, d.expense);
  await je(n, '2026-12-20', [
    [sell, 10000, 0],
    [cash, 0, 10000],
  ]);
  const shown = await view(n, id);
  const facts = shown.closingStale?.facts;
  t.deepEqual(
    [
      shown.effectiveStatus,
      facts?.entry,
      facts?.accounts?.length,
      String(facts?.accounts?.[0]?.number).startsWith('641'),
      facts?.accounts?.[0]?.kind,
      facts?.accounts?.[0]?.now,
      facts?.accounts?.[0]?.moved,
    ],
    ['stale', 'expense', 1, true, 'expense', '310000', '300000']
  );
  const e = await refused(decideApproval(n, id, approve, APPROVER_TOKEN));
  t.ok(String(e?.message).endsWith(WAY_OUT_ONE(id)), 'the Vietnamese way out');
  t.end();
});

test('close N', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await n.close();
  t.end();
});
closeTestFyo(v, __filename);
