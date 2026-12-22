/**
 * Pacioli core r125 (#118; Product/UX's S3 on core r124): the Approvals
 * page knows a year-end close is stale before the owner decides. The
 * approval's view (details only) carries `closingStale {code, since}` when
 * posting would refuse the close (CLOSING_ENTRY_STALE, r124, or the
 * partnership's CLOSING_PARTNER_SPLIT_STALE), and Approve is refused while
 * it is stale (APPROVAL_STALE, nothing approved), as #86 refuses a pricing
 * drift. A close untouched since drafting reads and approves as before.
 *
 * Synthetic names and figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { allowAllPostingGateForTests, getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import {
  decideApproval,
  describeApproval,
  getApproval,
  requestApproval,
} from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { handleApprovalsRequest, shownStatusOf } from '../approverHttp';
import { AgentToolError } from '../errors';
import { approvalsPostingGate } from '../postingGate';
import { invokeAgentTool } from '../invoke';
import { setPartnerShares } from '../partners';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-r125-0123456789ab';
const A = 'Partner A (synthetic)';
const B = 'Partner B (synthetic)';
const approve = {
  decision: 'approve' as const,
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'checked (synthetic)',
};
const reject = { ...approve, decision: 'reject' as const };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;

/** The approvals gate, but for the year's own entries, which `je` posts. */
let booking = false;
const gate = {
  ...approvalsPostingGate,
  check: (...a: Any[]) =>
    (
      (booking ? allowAllPostingGateForTests : approvalsPostingGate) as Any
    ).check(...a),
  confirmed: (...a: Any[]) =>
    booking ? Promise.resolve() : (approvalsPostingGate as Any).confirmed(...a),
} as typeof approvalsPostingGate;

async function company(more: Record<string, unknown>): Promise<Fyo> {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const fyo = getTestFyo({ postingGate: gate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Approval Close Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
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
  booking = true;
  try {
    await doc.submit();
  } finally {
    booking = false;
  }
  return doc;
}

/** The year's close drafted, and its approval requested. */
async function requested(fyo: Fyo) {
  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  const [name] = await draftClosingEntries(fyo, plan);
  const { record } = (await requestApproval(fyo, {
    schemaName: ModelNameEnum.JournalEntry,
    name,
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
    key: `r125-${++seq}`,
  })) as Any;
  return { name, id: record.id as string };
}

const view = async (fyo: Fyo, id: string, checkPosting = true) =>
  (await describeApproval(fyo, (await getApproval(fyo, id))!, {
    checkPosting,
  })) as Any;

async function refused(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e instanceof AgentToolError
      ? { code: e.code, details: e.details, message: e.message }
      : {
          code: (e as Any)?.code ?? String(e),
          message: String((e as Any)?.message),
        };
  }
}

async function cCorp() {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 10000, 0],
    [sales, 0, 10000],
  ]);
  return { f, bank, sales };
}

test('a C corporation close untouched since drafting: no closingStale, Approve works', async (t) => {
  const { f } = await cCorp();
  const { id } = await requested(f);
  const v = await view(f, id);
  t.equal(v.closingStale, undefined, 'no closingStale');
  t.equal(v.effectiveStatus, 'pending', 'pending, not stale');
  t.equal(v.postingChecked, true, 'the posting is checked');
  await decideApproval(f, id, approve, APPROVER_TOKEN);
  t.equal((await getApproval(f, id))?.status, 'approved', 'approved');
  t.end();
});

test('a C corporation close, a sale posted after the request: the view says closingStale (the posting refusal’s clause); Approve refused, nothing approved; Reject, discard, redraft: approves', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { name, id } = await requested(f);
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  const v = await view(f, id);
  t.deepEqual(
    v.closingStale,
    {
      code: 'CLOSING_ENTRY_STALE',
      since: `since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${sales} for the year now comes to 10,350.00, but the close moves 10,000.00 from it`,
    },
    'closingStale: the code and the clause the posting refusal says'
  );
  t.equal(v.effectiveStatus, 'stale', 'it reads stale, as #86’s drift does');
  t.equal(
    (await view(f, id, false)).closingStale,
    undefined,
    'the lists don’t check'
  );
  const e = await refused(decideApproval(f, id, approve, APPROVER_TOKEN));
  t.deepEqual(
    [e?.code, e?.details?.closingStale?.code ?? null],
    ['APPROVAL_STALE', 'CLOSING_ENTRY_STALE'],
    'Approve refused (APPROVAL_STALE), naming the closing code'
  );
  t.equal((await getApproval(f, id))?.status, 'pending', 'nothing approved');
  t.equal(
    e?.message,
    `Year-end close ${name} can't be posted: since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${sales} for the year now comes to 10,350.00, but the close moves 10,000.00 from it. Nothing was approved. Once ${id} is rejected, the agent discards ${name} and drafts the close again.`,
    'the words (Product/UX words-r125 Q3): one sentence for the agent and the page'
  );
  const d = await refused(
    decideApproval(
      f,
      id,
      {
        ...approve,
        approverId: 'Delegate (synthetic)',
        approverKind: 'delegate',
      },
      APPROVER_TOKEN
    )
  );
  t.equal(
    d?.code,
    'APPROVAL_STALE',
    'a Delegate’s Approve is refused too (Q4)'
  );
  t.equal((await getApproval(f, id))?.status, 'pending', 'still pending');
  await decideApproval(f, id, reject, APPROVER_TOKEN);
  await invokeAgentTool(f, 'discard_draft', {
    schemaName: 'JournalEntry',
    name,
    idempotencyKey: `r125-discard-${++seq}`,
    agentId: 'close-agent',
    reason: 'stale close (synthetic)',
  });
  const again = await requested(f);
  t.equal(
    (await view(f, again.id)).closingStale,
    undefined,
    'the redraft is fresh'
  );
  await decideApproval(f, again.id, approve, APPROVER_TOKEN);
  t.equal((await getApproval(f, again.id))?.status, 'approved', 'and approves');
  t.end();
});

test('approved, then a sale posted: the approved approval’s view says closingStale too', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { id } = await requested(f);
  await decideApproval(f, id, approve, APPROVER_TOKEN);
  await je(f, '2026-12-21', [
    [bank, 20, 0],
    [sales, 0, 20],
  ]);
  t.equal(
    (await view(f, id)).closingStale?.code,
    'CLOSING_ENTRY_STALE',
    'approved and stale: closingStale'
  );
  t.equal((await view(f, id)).effectiveStatus, 'stale', 'and reads stale');
  t.end();
});

test('a partnership whose split changed after the request: closingStale is the split’s (its check runs first); Approve refused', async (t) => {
  const f = await company({ organizationType: 'partnership' });
  for (const name of [A, B])
    await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await setPartnerShares(f, {
    date: '2026-01-01',
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as Any);
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 1000, 0],
    [sales, 0, 1000],
  ]);
  const { id } = await requested(f);
  await je(f, '2026-10-01', [
    [bank, 100, 0],
    [sales, 0, 100],
  ]);
  const v = await view(f, id);
  t.deepEqual(
    [v.closingStale?.code, v.closingStale?.since],
    [
      'CLOSING_PARTNER_SPLIT_STALE',
      "since it was drafted, the year's entries have changed (the year's profit is now 1,100.00, not 1,000.00)",
    ],
    'the split’s code and clause'
  );
  const e = await refused(decideApproval(f, id, approve, APPROVER_TOKEN));
  t.equal(e?.code, 'APPROVAL_STALE', 'Approve refused');
  t.end();
});

/** The year's close drafted, and sent in a batch approval. */
async function batched(fyo: Fyo) {
  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  const names = await draftClosingEntries(fyo, plan);
  const out = (await invokeAgentTool(fyo, 'request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    idempotencyKey: `r125b-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
  })) as Any;
  return { names, id: out.result.batch.id as string };
}

const batchView = async (fyo: Fyo, id: string, checkCurrent: Any = true) =>
  (await describeBatch(fyo, (await getBatch(fyo, id))!, {
    checkCurrent,
  })) as Any;

test('r125b, a batch: a close untouched since drafting reads pending and approves', async (t) => {
  const { f } = await cCorp();
  const { id } = await batched(f);
  const v = await batchView(f, id);
  t.deepEqual(
    [v.effectiveStatus, v.notCurrent ?? []],
    ['pending', []],
    'pending, nothing out of date'
  );
  await decideBatch(f, id, approve, APPROVER_TOKEN);
  t.equal((await getBatch(f, id))?.status, 'approved', 'approved');
  t.end();
});

test('r125b, a batch: a sale posted after the request: the close item is out of date with closingStale (detail and quick list), the batch reads stale; Approve (owner or Delegate) refused, nothing approved', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { names, id } = await batched(f);
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  const since = `since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${sales} for the year now comes to 10,350.00, but the close moves 10,000.00 from it`;
  const item = {
    schemaName: 'JournalEntry',
    name: names[0],
    status: 'close out of date',
    closingStale: { code: 'CLOSING_ENTRY_STALE', since },
  };
  for (const check of [true, 'quick']) {
    const v = await batchView(f, id, check);
    t.deepEqual(
      [v.effectiveStatus, v.notCurrent],
      ['stale', [item]],
      `checkCurrent ${String(check)}: stale, the close item with closingStale`
    );
  }
  const e = await refused(decideBatch(f, id, approve, APPROVER_TOKEN));
  t.deepEqual(
    [e?.code, e?.details?.notCurrent],
    ['APPROVAL_STALE', [item]],
    'Approve refused (APPROVAL_STALE), the item named'
  );
  t.equal(
    e?.message,
    `Approval batch ${id} can't be approved. Year-end close ${names[0]} can't be posted: ${since}. Nothing was approved. Once batch ${id} is rejected, the agent discards ${names[0]} and drafts the close again.`,
    'the words (r125c, Product/UX’s S3 on r125): the close in its own sentence, as W3'
  );
  const d = await refused(
    decideBatch(
      f,
      id,
      {
        ...approve,
        approverId: 'Delegate (synthetic)',
        approverKind: 'delegate',
      },
      APPROVER_TOKEN
    )
  );
  t.equal(d?.code, 'APPROVAL_STALE', 'a Delegate’s Approve is refused too');
  t.equal((await getBatch(f, id))?.status, 'pending', 'nothing approved');
  t.end();
});

test('r125c, a batch with a stale close and a document that changed: the close in its own sentence, the other in "N of M … no longer match"', async (t) => {
  const { f, bank, sales } = await cCorp();
  const equity = await accountOf(f, { rootType: 'Equity' });
  const other = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-12-30'),
    userRemark: 'owner contribution (synthetic)',
    accounts: [
      { account: bank, debit: f.pesa(50), credit: f.pesa(0) },
      { account: equity, debit: f.pesa(0), credit: f.pesa(50) },
    ],
  } as DocValueMap);
  await other.sync();
  const plan = await planYearEndClosing(f, { toDate: '2026-12-31' });
  const [close] = await draftClosingEntries(f, plan);
  const out = (await invokeAgentTool(f, 'request_batch_approval', {
    documents: [close, other.name as string].map((name) => ({
      schemaName: 'JournalEntry',
      name,
    })),
    idempotencyKey: `r125c-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
  })) as Any;
  const id = out.result.batch.id as string;
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  await other.set('userRemark', 'owner contribution, edited (synthetic)');
  await other.sync();
  const e = await refused(decideBatch(f, id, approve, APPROVER_TOKEN));
  t.equal(
    e?.message,
    `Approval batch ${id} can't be approved. Year-end close ${close} can't be posted: since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${sales} for the year now comes to 10,350.00, but the close moves 10,000.00 from it. 1 of 2 documents no longer match what was requested (JournalEntry ${String(
      other.name
    )}: changed). Nothing was approved. Once batch ${id} is rejected, the agent discards ${close} and drafts the close again, then requests a new batch.`,
    'each kind said in its own way'
  );
  t.end();
});

const listed = async (fyo: Fyo, query: Record<string, string>) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        query,
        body: undefined,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as { payload: Any }
  ).payload;

test('core r126: the Approvals lists (single and kind=all) carry closingStale for a single stale close and read it stale; a fresh close lists pending, without it', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { id } = await requested(f);
  const rowOf = async (query: Record<string, string>) => {
    const p = await listed(f, query);
    return ((p.approvals ?? p.requests) as Any[]).find((r) => r.id === id);
  };
  for (const q of [{}, { kind: 'all' }] as Record<string, string>[]) {
    const r = await rowOf(q);
    t.deepEqual(
      [r?.effectiveStatus, r?.closingStale],
      ['pending', undefined],
      `fresh, ${JSON.stringify(q)}: pending, no closingStale`
    );
  }
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  for (const q of [{}, { kind: 'all' }] as Record<string, string>[]) {
    const r = await rowOf(q);
    t.deepEqual(
      [r?.effectiveStatus, r?.closingStale?.code, r?.closingStale?.since],
      [
        'stale',
        'CLOSING_ENTRY_STALE',
        `since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${sales} for the year now comes to 10,350.00, but the close moves 10,000.00 from it`,
      ],
      `stale, ${JSON.stringify(q)}: stale, with closingStale (the page's own)`
    );
  }
  t.end();
});

/** core r128: the ids the Approvals list (kind=all) gives for a query. */
const idsListed = async (fyo: Fyo, query: Record<string, string>) => {
  const p = await listed(fyo, { kind: 'all', ...query });
  return ((p.requests ?? p.approvals ?? []) as Any[]).map((r) => r.id);
};

test('core r128 (Product/UX S4 on ui r167): an approved close stale only through its close is found under the Decided filter "out-of-date", not "stale" (Changed since request) nor "approved"; its view still reads stale', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { id } = await requested(f);
  await decideApproval(f, id, approve, APPROVER_TOKEN);
  await je(f, '2026-12-21', [
    [bank, 20, 0],
    [sales, 0, 20],
  ]);
  const under = async (status: string) =>
    (await idsListed(f, { decided: '1', status })).includes(id);
  t.deepEqual(
    [await under('out-of-date'), await under('stale'), await under('approved')],
    [true, false, false],
    'out-of-date only'
  );
  t.ok((await idsListed(f, { decided: '1' })).includes(id), 'and under All');
  t.equal(
    (await view(f, id)).effectiveStatus,
    'stale',
    'effectiveStatus unchanged (the agent’s word stays stale)'
  );
  t.end();
});

test('core r128: a close whose year moved and whose draft was edited too stays "stale" (Changed since request), not "out-of-date"', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { name, id } = await requested(f);
  await decideApproval(f, id, approve, APPROVER_TOKEN);
  await je(f, '2026-12-21', [
    [bank, 20, 0],
    [sales, 0, 20],
  ]);
  const doc = await f.doc.getDoc(ModelNameEnum.JournalEntry, name);
  await doc.set('userRemark', 'the close, edited (synthetic)');
  await doc.sync();
  const v = await view(f, id);
  t.deepEqual(
    [v.current, v.closingStale?.code],
    [false, undefined],
    'changed: the close check isn’t run on a draft that no longer matches (core r125), so it reads changed'
  );
  const under = async (status: string) =>
    (await idsListed(f, { decided: '1', status })).includes(id);
  t.deepEqual(
    [await under('stale'), await under('out-of-date')],
    [true, false],
    'Changed since request, not Out of date'
  );
  t.end();
});

test('core r128: the same word for a waiting batch: stale only through its close reads "out-of-date"; with a changed document too, "stale"', async (t) => {
  const { f, bank, sales } = await cCorp();
  const { id } = await batched(f);
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  t.deepEqual(
    [
      (await idsListed(f, { status: 'out-of-date' })).includes(id),
      (await idsListed(f, { status: 'stale' })).includes(id),
    ],
    [true, false],
    'the close alone: out-of-date'
  );
  const g = await cCorp();
  const equity = await accountOf(g.f, { rootType: 'Equity' });
  const other = g.f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-12-30'),
    userRemark: 'owner contribution (synthetic)',
    accounts: [
      { account: g.bank, debit: g.f.pesa(50), credit: g.f.pesa(0) },
      { account: equity, debit: g.f.pesa(0), credit: g.f.pesa(50) },
    ],
  } as DocValueMap);
  await other.sync();
  const plan = await planYearEndClosing(g.f, { toDate: '2026-12-31' });
  const [close] = await draftClosingEntries(g.f, plan);
  const out = (await invokeAgentTool(g.f, 'request_batch_approval', {
    documents: [close, other.name as string].map((name) => ({
      schemaName: 'JournalEntry',
      name,
    })),
    idempotencyKey: `r128-batch-${++seq}`,
    agentId: 'close-agent',
    reason: 'the year-end close (synthetic)',
  })) as Any;
  const both = out.result.batch.id as string;
  await je(g.f, '2026-12-20', [
    [g.bank, 350, 0],
    [g.sales, 0, 350],
  ]);
  await other.set('userRemark', 'owner contribution, edited (synthetic)');
  await other.sync();
  t.deepEqual(
    [
      (await idsListed(g.f, { status: 'stale' })).includes(both),
      (await idsListed(g.f, { status: 'out-of-date' })).includes(both),
    ],
    [true, false],
    'a close and a changed document: stale'
  );
  t.end();
});

test('core r128: shownStatusOf, the rule: stale only through a close is out-of-date; anything else stale stays stale; a newer request still reads asked-again', (t) => {
  const close: Any = {
    status: 'approved',
    effectiveStatus: 'stale',
    current: true,
    closingStale: { code: 'CLOSING_ENTRY_STALE', since: 'x' },
  };
  t.equal(shownStatusOf(close), 'out-of-date', 'a close alone');
  t.equal(shownStatusOf({ ...close, current: false }), 'stale', 'changed too');
  t.equal(
    shownStatusOf({ ...close, postsDifferently: true }),
    'stale',
    'posts differently too'
  );
  t.equal(
    shownStatusOf({ ...close, pricingDrift: ['a price'] }),
    'stale',
    'a price drifted too'
  );
  t.equal(
    shownStatusOf({ ...close, closingStale: undefined }),
    'stale',
    'no close'
  );
  t.equal(
    shownStatusOf({ ...close, askedAgainAs: 'APR-0002' }),
    'asked-again',
    'asked again over it'
  );
  t.equal(
    shownStatusOf(<Any>{
      status: 'pending',
      effectiveStatus: 'stale',
      notCurrent: [{ status: 'close out of date' }],
    }),
    'out-of-date',
    'a batch whose only stale items are closes'
  );
  t.equal(
    shownStatusOf(<Any>{
      status: 'pending',
      effectiveStatus: 'stale',
      notCurrent: [{ status: 'close out of date' }, { status: 'changed' }],
    }),
    'stale',
    'a batch with a changed document too'
  );
  t.end();
});

test('cleanup: testApprovalCloseStale125', async () => {
  for (const fyo of opened) await fyo.close();
});
