/**
 * core2 r166 (#117; core r124's CLOSING_ENTRY_STALE, per entry;
 * Product/UX words-core2-r166, their S3): a Vietnamese year-end close
 * (TT133, TT99) is several entries, revenue → 911, costs → 911, the result
 * 911 → 4212, and the year start 4212 → 4211 (its own check). Each is
 * refused at posting when what it moves has changed since drafting, and
 * stays a draft.
 *
 * The S2 found with it (pre-existing): a close redrafted after part of it
 * posted moves the year's whole result to 4212, what 911 already holds
 * included; a result cancelled alone and redrafted moves it once.
 *
 * - A (TT133): the words.
 * - B (TT133), D (TT99): the lead's path: revenue → 911 posts, costs → 911
 *   is refused and redrafted, 4212 ends with the whole result; then the
 *   result cancelled alone and redrafted: 911 never doubles.
 * - G (TT133, approvals): a batch of the four; the approval used by none,
 *   lapsing on discard; a cost after drafting posts entry 1 and stops at 2.
 *
 * Synthetic companies only (rule 9).
 */
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-vnclose166-0123456789ab';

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

type Row = [string, number, number];

/** A posted journal entry; [account, debit, credit]. */
async function je(fyo: Fyo, day: string, rows: Row[]): Promise<Doc> {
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

type Drafted = { docs: Record<string, Doc>; profit: number; order: string[] };

/** The year's close, drafted: each draft by its purpose. */
async function drafted(fyo: Fyo, toDate: string): Promise<Drafted> {
  const plan = await planYearEndClosing(fyo, { toDate });
  const names = await draftClosingEntries(fyo, plan);
  const docs: Record<string, Doc> = {};
  for (const [i, d] of plan.drafts.entries())
    docs[d.purpose ?? 'all'] = await fyo.doc.getDoc(
      ModelNameEnum.JournalEntry,
      names[i]
    );
  return {
    docs,
    profit: plan.profit.float,
    order: plan.drafts.map((d) => d.purpose ?? 'all'),
  };
}

/** The refusal ("CODE: message"), or null when it posted. */
async function submit(doc: Doc): Promise<string | null> {
  try {
    await doc.submit();
    return null;
  } catch (e) {
    const err = e as Any;
    return `${String(err.code ?? err.name)}: ${String(err.message)}`;
  }
}

/** The refusal itself, or null when it posted. */
async function refusal(doc: Doc): Promise<Any> {
  try {
    await doc.submit();
    return null;
  } catch (e) {
    return e;
  }
}

const isPosted = async (fyo: Fyo, name: string) =>
  Boolean(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['submitted'],
        filters: { name },
      })) as Any[]
    )[0]?.submitted
  );

/** Discards every closing draft left (the year start's too). */
async function discard(fyo: Fyo, d: Drafted) {
  for (const doc of Object.values(d.docs))
    if (!(await isPosted(fyo, String(doc.name)))) await doc.delete();
}

/** Posts the drafts in order: [purpose, posted]. */
async function postAll(d: Drafted): Promise<[string, boolean][]> {
  const out: [string, boolean][] = [];
  for (const purpose of d.order)
    out.push([purpose, (await submit(d.docs[purpose])) === null]);
  return out;
}

/** An account's movement (debit − credit, in đồng) from..to, live rows. */
async function moved(fyo: Fyo, account: string, from: string, to: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false } as never,
  })) as Any[];
  return rows
    .filter((r) => {
      const day = String(r.date).slice(0, 10);
      return day >= from && day <= to;
    })
    .reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0);
}

const ENDING =
  "Discard it and the year's other closing drafts, the year start's too, and draft the close again: it then closes the accounts as they are now, and goes for approval. This entry wasn't posted.";
const opening = (entry: string, year = '2026-01-01 – 2026-12-31') =>
  `This closing entry (${entry}) can't be posted: since it was drafted, entries in the year ${year} were posted or cancelled, and`;
const stale = (entry: string, what: string, year?: string) =>
  `CLOSING_ENTRY_STALE: ${opening(entry, year)} ${what}. ${ENDING}`;
const S911 = '911 Xác định kết quả kinh doanh';
const S4212 = '4212 Lợi nhuận sau thuế chưa phân phối năm nay';
const REV = '5113-05 Doanh thu dịch vụ (thử nghiệm)';

/* ------------------------------------------------------------------ */
/* A: TT133, the words                                                 */
/* ------------------------------------------------------------------ */

const a = getTestFyo();
setupVnTestFyo(a, __filename, { fiscalYear: 2026 });
const A: Record<string, string> = {};

test('A (TT133) setup: 2026 sales 10,000,000 and 300,000, cost of sales 4,000,000', async (t) => {
  for (const [k, code] of [
    ['cash', '1111'],
    ['rev', '5113'],
    ['goods', '5111'],
    ['fin', '515'],
    ['other', '711'],
    ['cogs', '632'],
    ['fincost', '635'],
    ['s911', '911'],
    ['r4212', '4212'],
  ])
    A[k] = await leaf(a, code);
  await je(a, '2026-03-10', [
    [A.cash, 10000000, 0],
    [A.rev, 0, 10000000],
  ]);
  A.small = String(
    (
      await je(a, '2026-04-10', [
        [A.cash, 300000, 0],
        [A.rev, 0, 300000],
      ])
    ).name
  );
  await je(a, '2026-05-10', [
    [A.cogs, 4000000, 0],
    [A.cash, 0, 4000000],
  ]);
  t.deepEqual(
    [A.rev, A.fincost, A.s911],
    [
      '5113-05 - Doanh thu dịch vụ (thử nghiệm)',
      '635-05 - Lỗ tỷ giá (thử nghiệm)',
      '911 - Xác định kết quả kinh doanh',
    ],
    'the keys are "code - name"; the words say "code name"'
  );
  t.end();
});

test('(a) more revenue after drafting: revenue → 911 refused and a draft; (d) the result refused (a profit); costs → 911, untouched, posts', async (t) => {
  const d = await drafted(a, '2026-12-31');
  t.deepEqual(d.order, ['income', 'expense', 'result', 'yearStart']);
  await je(a, '2026-12-20', [
    [A.cash, 350000, 0],
    [A.rev, 0, 350000],
  ]);
  t.equal(
    await submit(d.docs.income),
    stale(
      'revenue to 911',
      `${REV} for the year now comes to 10,650,000, but the entry moves 10,300,000 from it`
    )
  );
  const err = await refusal(d.docs.result);
  const since = `since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and the year's result now comes to a profit of 6,650,000, but the entry moves a profit of 6,300,000 from ${S911} to ${S4212}`;
  t.deepEqual(
    [
      `${String(err?.code)}: ${String(err?.message)}`,
      err?.more?.since,
      err?.more?.entry,
      err?.more?.accounts,
    ],
    [
      stale(
        'the result, 911 to 4212',
        `the year's result now comes to a profit of 6,650,000, but the entry moves a profit of 6,300,000 from ${S911} to ${S4212}`
      ),
      since,
      'result',
      [A.s911],
    ],
    '(d); details: since (the words’ own clause, as core r125 reads it), entry, accounts'
  );
  t.deepEqual(
    [
      await isPosted(a, String(d.docs.income.name)),
      await isPosted(a, String(d.docs.result.name)),
    ],
    [false, false],
    'both stay drafts'
  );
  t.equal(
    await submit(d.docs.expense),
    null,
    'costs → 911, untouched, posts: each entry by its own lines'
  );
  await discard(a, d);
  t.end();
});

test('(a′) a decrease: a sale cancelled after drafting', async (t) => {
  const d = await drafted(a, '2026-12-31');
  t.deepEqual(
    [d.order, d.profit],
    [['income', 'result', 'yearStart'], 6650000],
    'costs closed already; the result counts what 911 holds (S2)'
  );
  await (await a.doc.getDoc(ModelNameEnum.JournalEntry, A.small)).cancel();
  t.equal(
    await submit(d.docs.income),
    stale(
      'revenue to 911',
      `${REV} for the year now comes to 10,350,000, but the entry moves 10,650,000 from it`
    )
  );
  await discard(a, d);
  t.end();
});

test('(b) a cost account the entry has no line for; (c) several, "1 more account"; an account now at 0', async (t) => {
  await je(a, '2026-06-10', [
    [A.cogs, 100000, 0],
    [A.cash, 0, 100000],
  ]);
  let d = await drafted(a, '2026-12-31');
  await je(a, '2026-12-21', [
    [A.fincost, 25000, 0],
    [A.cash, 0, 25000],
  ]);
  t.equal(
    await submit(d.docs.expense),
    stale(
      'costs to 911',
      "635-05 Lỗ tỷ giá (thử nghiệm) now has 25,000 for the year, which the entry doesn't move"
    ),
    '(b) on a cost account'
  );
  await discard(a, d);
  d = await drafted(a, '2026-12-31');
  const fin = await je(a, '2026-12-22', [
    [A.cash, 20000, 0],
    [A.fin, 0, 20000],
  ]);
  await je(a, '2026-12-22', [
    [A.cash, 30000, 0],
    [A.goods, 0, 30000],
  ]);
  await je(a, '2026-12-22', [
    [A.cash, 40000, 0],
    [A.other, 0, 40000],
  ]);
  t.equal(
    await submit(d.docs.income),
    stale(
      'revenue to 911',
      "the year's figures for 5111 Doanh thu bán hàng hóa, 515-05 Lãi tỷ giá (thử nghiệm) and 1 more account aren't what the entry moves"
    ),
    '(c): "1 more account", singular'
  );
  await je(a, '2026-12-22', [
    [A.cash, 10000, 0],
    [A.rev, 0, 10000],
  ]);
  t.equal(
    await submit(d.docs.income),
    stale(
      'revenue to 911',
      "the year's figures for 5111 Doanh thu bán hàng hóa, 5113-05 Doanh thu dịch vụ (thử nghiệm) and 2 more accounts aren't what the entry moves"
    ),
    '(c): "2 more accounts"'
  );
  await discard(a, d);
  d = await drafted(a, '2026-12-31');
  await fin.cancel();
  t.equal(
    await submit(d.docs.income),
    stale(
      'revenue to 911',
      '515-05 Lãi tỷ giá (thử nghiệm) for the year now comes to 0, but the entry moves 20,000 from it'
    ),
    'an account now at 0'
  );
  await discard(a, d);
  t.end();
});

test('(d) the result: now 0; now a loss; a loss moved, now a profit; then drafted again, all four post', async (t) => {
  let d = await drafted(a, '2026-12-31');
  // 10,430,000 revenue − 4,125,000 costs.
  t.equal(d.profit, 6305000);
  await je(a, '2026-12-23', [
    [A.cogs, 6305000, 0],
    [A.cash, 0, 6305000],
  ]);
  t.equal(
    await submit(d.docs.result),
    stale(
      'the result, 911 to 4212',
      `the year's result now comes to 0, but the entry moves a profit of 6,305,000 from ${S911} to ${S4212}`
    )
  );
  await je(a, '2026-12-24', [
    [A.cogs, 1000000, 0],
    [A.cash, 0, 1000000],
  ]);
  t.equal(
    await submit(d.docs.result),
    stale(
      'the result, 911 to 4212',
      `the year's result now comes to a loss of 1,000,000, but the entry moves a profit of 6,305,000 from ${S911} to ${S4212}`
    )
  );
  await discard(a, d);
  d = await drafted(a, '2026-12-31');
  t.equal(d.profit, -1000000, 'a loss drafted');
  await je(a, '2026-12-27', [
    [A.cash, 2000000, 0],
    [A.rev, 0, 2000000],
  ]);
  t.equal(
    await submit(d.docs.result),
    stale(
      'the result, 911 to 4212',
      `the year's result now comes to a profit of 1,000,000, but the entry moves a loss of 1,000,000 from ${S911} to ${S4212}`
    )
  );
  await discard(a, d);
  d = await drafted(a, '2026-12-31');
  t.deepEqual(
    await postAll(d),
    d.order.map((p) => [p, true]),
    'drafted again: every entry posts'
  );
  t.deepEqual(
    [
      await moved(a, A.s911, '2026-01-01', '2026-12-31'),
      await moved(a, A.rev, '2026-01-01', '2026-12-31'),
      await moved(a, A.cogs, '2026-01-01', '2026-12-31'),
      await moved(a, A.r4212, '2026-01-01', '2026-12-31'),
    ],
    [0, 0, 0, -1000000],
    '911 and the accounts at zero for the year; 4212 credited the profit'
  );
  t.end();
});

test('a hand-made closing entry with revenue and cost lines: checked on both, entry "both" (core-dev r166 Q2, S4)', async (t) => {
  await je(a, '2027-03-10', [
    [A.cash, 100000, 0],
    [A.rev, 0, 100000],
  ]);
  await je(a, '2027-04-10', [
    [A.cogs, 40000, 0],
    [A.cash, 0, 40000],
  ]);
  const hand = a.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Closing Entry',
    date: parseCalendarDate('2027-12-31'),
    accounts: [
      [A.rev, 100000, 0],
      [A.cogs, 0, 40000],
      [A.s911, 0, 60000],
    ].map(([account, debit, credit]) => ({
      account,
      debit: a.pesa(debit),
      credit: a.pesa(credit),
    })),
  } as DocValueMap);
  await hand.sync();
  await je(a, '2027-12-20', [
    [A.cogs, 5000, 0],
    [A.cash, 0, 5000],
  ]);
  const err = await refusal(hand);
  t.deepEqual(
    [String(err?.message), err?.more?.entry],
    [
      stale(
        'revenue and costs to 911',
        '632 Giá vốn hàng bán for the year now comes to 45,000, but the entry moves 40,000 from it',
        '2027-01-01 – 2027-12-31'
      ).replace('CLOSING_ENTRY_STALE: ', ''),
      'both',
    ]
  );
  await hand.delete();
  t.end();
});

/* ------------------------------------------------------------------ */
/* B (TT133), D (TT99): the lead's path, and a re-close                */
/* ------------------------------------------------------------------ */

async function leadPath(
  t: test.Test,
  fyo: Fyo,
  costCode: string,
  costWords: string
) {
  const acc: Record<string, string> = {};
  for (const [k, code] of [
    ['cash', '1111'],
    ['rev', '5113'],
    ['cogs', '632'],
    ['cost', costCode],
    ['s911', '911'],
    ['r4212', '4212'],
    ['r4211', '4211'],
  ])
    acc[k] = await leaf(fyo, code);
  await je(fyo, '2026-03-01', [
    [acc.cash, 2000000, 0],
    [acc.rev, 0, 2000000],
  ]);
  await je(fyo, '2026-04-01', [
    [acc.cogs, 500000, 0],
    [acc.cash, 0, 500000],
  ]);
  await je(fyo, '2026-05-01', [
    [acc.cost, 200000, 0],
    [acc.cash, 0, 200000],
  ]);
  const d = await drafted(fyo, '2026-12-31');
  await je(fyo, '2026-12-20', [
    [acc.cogs, 100000, 0],
    [acc.cash, 0, 100000],
  ]);
  const why = await submit(d.docs.expense);
  t.equal(
    why,
    stale(
      'costs to 911',
      '632 Giá vốn hàng bán for the year now comes to 600,000, but the entry moves 500,000 from it'
    ),
    'costs → 911 refused: "This entry wasn\'t posted." (Product/UX S3)'
  );
  t.deepEqual(
    [
      await submit(d.docs.income),
      await isPosted(fyo, String(d.docs.expense.name)),
      (await submit(d.docs.result))?.slice(0, 19),
    ],
    [null, false, 'CLOSING_ENTRY_STALE'],
    'revenue → 911 posts; costs → 911 a draft; the result refused'
  );
  await discard(fyo, d);
  const again = await drafted(fyo, '2026-12-31');
  t.deepEqual(
    [again.order, again.profit],
    [['expense', 'result', 'yearStart'], 1200000],
    'drafted again: costs → 911 and the whole result (2,000,000 − 600,000 − 200,000), 911’s revenue included (S2)'
  );
  t.deepEqual(
    await postAll(again),
    again.order.map((p) => [p, true])
  );
  const year = (account: string) =>
    moved(fyo, account, '2026-01-01', '2026-12-31');
  t.deepEqual(
    [
      await year(acc.s911),
      await year(acc.rev),
      await year(acc.cogs),
      await year(acc.cost),
      await year(acc.r4212),
      await moved(fyo, acc.r4211, '2027-01-01', '2027-01-01'),
    ],
    [0, 0, 0, 0, -1200000, -1200000],
    `911 at zero; 4212 has the whole result; the year start moved it to 4211 (${costWords})`
  );
  // A re-close: the year start, then the result, cancelled; drafted again.
  await again.docs.yearStart.cancel();
  await again.docs.result.cancel();
  const reclose = await drafted(fyo, '2026-12-31');
  t.deepEqual(
    [reclose.order, reclose.profit],
    [['result', 'yearStart'], 1200000],
    'only 911 holds the year: the result alone (and the year start)'
  );
  t.deepEqual(
    await postAll(reclose),
    reclose.order.map((p) => [p, true])
  );
  t.deepEqual(
    [
      await year(acc.s911),
      await year(acc.r4212),
      await moved(fyo, acc.r4211, '2027-01-01', '2027-01-01'),
    ],
    [0, -1200000, -1200000],
    're-closed: 911 never doubles; 4212 and 4211 moved once'
  );
}

const b = getTestFyo();
setupVnTestFyo(b, __filename, { fiscalYear: 2026 });

test('B (TT133): revenue → 911 posted, costs → 911 refused and redrafted, 4212 ends with the whole result; a re-close moves it once', async (t) => {
  await leadPath(t, b, '6422', 'TT133, 6422');
  t.end();
});

const d99 = getTestFyo();

test('D (TT99): the same, with 641 (selling costs, Circular 99 only)', async (t) => {
  const options = await resolveSetupWizardOptions(d99, {
    companyName: 'Công ty Mẫu TT99 r166 (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, d99);
  await leadPath(t, d99, '641', 'TT99, 641');
  t.end();
});

/* ------------------------------------------------------------------ */
/* G: approvals                                                        */
/* ------------------------------------------------------------------ */

const g = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(g, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(g, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `g166-${tool}-${++seq}`,
    agentId: 'vnclose-agent',
    reason: 'vn close stale test',
    ...input,
  });
const batchOf = async (names: string[]) => {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    g,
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
};
const gje = async (date: string, lines: Any[]) =>
  (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: `G-${++seq}`,
      userRemark: 'synthetic',
      lines,
    })
  ).name as string;
const gpost = async (names: string[]) => {
  const out = await write('submit_batch', { batchId: await batchOf(names) });
  if (out.posted !== names.length) throw new Error(JSON.stringify(out));
};
const closeNames = async (toDate: string) =>
  (
    (await write('create_draft_closing_entries', { toDate })).drafts as Any[]
  ).map((x) => x.name as string);

test('G (approvals): a sale after drafting: the batch of four posts none; the approval approved and unused, lapsing on discard', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await gpost([
    await gje('2026-03-01', [
      { account: '1111', debit: '1000000' },
      { account: '5113-05', credit: '1000000' },
    ]),
    await gje('2026-04-01', [
      { account: '64227', debit: '400000' },
      { account: '1111', credit: '400000' },
    ]),
  ]);
  const names = await closeNames('2026-12-31');
  // core2 r167: approved while current (since core r125b a stale close's
  // batch can't be approved: testVnCloseApprovals167), then the sale.
  const batchId = await batchOf(names);
  await gpost([
    await gje('2026-12-20', [
      { account: '1111', debit: '50000' },
      { account: '5113-05', credit: '50000' },
    ]),
  ]);
  const out = await write('submit_batch', { batchId });
  t.deepEqual(
    [out.posted, out.stoppedAt?.name, out.stoppedAt?.code],
    [0, names[0], 'BUSINESS_RULE_VIOLATION'],
    'stopped at revenue → 911: nothing posted'
  );
  t.ok(
    String(out.stoppedAt?.error).includes(
      'This closing entry (revenue to 911)'
    ),
    'the words reach the batch'
  );
  t.deepEqual(
    [
      out.stoppedAt?.details?.entry,
      String(out.stoppedAt?.details?.since).startsWith(
        'since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and '
      ),
      String(out.stoppedAt?.error).includes(
        `can't be posted: ${String(out.stoppedAt?.details?.since)}. `
      ),
    ],
    ['income', true, true],
    'details.since and entry reach the batch’s stop'
  );
  const shown = await read('get_batch_approval', { id: batchId });
  t.deepEqual(
    [shown.status, shown.effectiveStatus, shown.submitRefusals.length],
    ['approved', 'approved', 1],
    'approved, used by none, the refusal recorded'
  );
  const gone = await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: names[0],
  });
  t.deepEqual(
    gone.lapsed,
    [{ id: batchId, kind: 'batch', code: 'BUSINESS_RULE_VIOLATION' }],
    'discarded: the batch lapses'
  );
  for (const name of names.slice(1))
    await write('discard_draft', { schemaName: 'JournalEntry', name });
  const redrafted = await closeNames('2026-12-31');
  await gpost(redrafted);
  t.equal(redrafted.length, 4, 'drafted again: the four post');
  t.end();
});

test('G (approvals): a cost after drafting: revenue → 911 posts, the batch stops at costs → 911; drafted again, 4212 ends with the whole result', async (t) => {
  await gpost([
    await gje('2027-03-01', [
      { account: '1111', debit: '3000000' },
      { account: '5113-05', credit: '3000000' },
    ]),
    await gje('2027-04-01', [
      { account: '64227', debit: '1000000' },
      { account: '1111', credit: '1000000' },
    ]),
  ]);
  const names = await closeNames('2027-12-31');
  const batchId = await batchOf(names);
  await gpost([
    await gje('2027-12-20', [
      { account: '64227', debit: '200000' },
      { account: '1111', credit: '200000' },
    ]),
  ]);
  const out = await write('submit_batch', { batchId });
  t.deepEqual(
    [out.posted, out.stoppedAt?.name],
    [1, names[1]],
    'entry 1 posted; stopped at entry 2'
  );
  t.ok(
    String(out.stoppedAt?.error).endsWith("This entry wasn't posted."),
    'its words say this entry, not "nothing", wasn’t posted (Product/UX S3)'
  );
  for (const name of names.slice(1))
    await write('discard_draft', { schemaName: 'JournalEntry', name });
  const again = await closeNames('2027-12-31');
  await gpost(again);
  const r4212 = await leaf(g, '4212');
  const s911 = await leaf(g, '911');
  t.deepEqual(
    [
      again.length,
      await moved(g, s911, '2027-01-01', '2027-12-31'),
      await moved(g, r4212, '2027-12-31', '2027-12-31'),
    ],
    [3, 0, -1800000],
    'costs → 911, the result and the year start; 911 at zero; the close credits 4212 the whole 1,800,000 (2026’s year start, on 2027-01-01, aside)'
  );
  t.end();
});

test('close D', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await d99.close();
  t.end();
});
for (const f of [a, b, g]) closeTestFyo(f, __filename);
