/**
 * Task fa3 (#246 round 3): the depreciation double-booking warning where a
 * person decides, read live and never signed. Synthetic Vietnamese company
 * (TT133, VND); every name and figure is made up (shared rule 9).
 *
 * - F (fail-before, the v0.4.37 bookkeeper check §6): a depreciation draft
 *   on an account holding a posted entry naming no asset warns in the
 *   agent's answer, and the approval (GET and the agent's get_approval),
 *   its batch item and its draft page carry the same warning.
 * - L (fa2 verifier follow-up 4): a draft made while a match counted reads
 *   DEPRECIATION_BASIS_CHANGED once the match lapses, never the now false
 *   "books it a second time".
 * - N: an entry naming no asset posted after the request: the warning
 *   appears on the next read; the approval stays pending and current.
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideFixedAssetMatch } from '../fixedAssetMatches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-fa3-warn-246c-0123';
const OWNER = {
  approverId: 'Lan Chủ',
  approverKind: 'human' as const,
  credential: 'owner',
};
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const agentTokenBefore = process.env.PACIOLI_AGENT_TOOL_TOKEN;

async function company(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'fa3-agent', reason: 'depreciation warning test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  const request = async (name: string, action?: 'cancel') =>
    (
      await write('request_approval', {
        schemaName: 'JournalEntry',
        name,
        ...(action ? { action } : {}),
      })
    ).approval.id as string;
  const approve = async (name: string, action?: 'cancel') =>
    decideApproval(
      fyo,
      await request(name, action),
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  const post = async (name: string) => {
    await approve(name);
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const cancel = async (name: string) => {
    await approve(name, 'cancel');
    return write('cancel_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[], extra: Any = {}) => {
    const d = await write('create_draft_journal_entry', {
      date,
      lines,
      ...extra,
    });
    await post(d.name);
    return d.name as string;
  };
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Công ty Thử ${prefix}`,
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-07',
    name: `NH thử ${prefix}`,
  });
  code.set('1121-07', bank.name);
  const acc = (c: string) => code.get(c)!;
  const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
  /** The approval page's read (GET /api/approvals/:id). */
  const approvalPage = async (id: string) =>
    (
      (await handleApprovalsRequest(
        { method: 'GET', id, headers: auth } as Any,
        { getFyo: () => fyo }
      )) as Any
    ).payload.approval;
  /** The draft page's read (GET /api/view/document/JournalEntry/:name). */
  const documentPage = async (name: string) =>
    (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'document' as Any,
          query: {},
          params: { schemaName: 'JournalEntry', name },
          headers: auth,
        },
        { getFyo: () => fyo }
      )) as Any
    ).payload;
  /** The batch page's read (GET /api/approvals/:id?items=1). */
  const batchPage = async (id: string, items = true) =>
    (
      (await handleApprovalsRequest(
        {
          method: 'GET',
          id,
          query: items ? { items: '1' } : {},
          body: null,
          headers: auth,
        } as Any,
        { getFyo: () => fyo }
      )) as Any
    ).payload.batch;
  const entryOf = async (asOf: string, entry: string) =>
    (await read('get_fixed_asset_match_candidates', { asOf })).accounts
      .find((a: Any) => a.account === acc('2141'))
      ?.entries.find((e: Any) => e.entry === entry);
  const match = async (asOf: string, entry: string, asset: string) => {
    const e = await entryOf(asOf, entry);
    return decideFixedAssetMatch(fyo, {
      ...OWNER,
      answer: 'matched',
      entry,
      account: acc('2141'),
      fingerprint: e.content.fingerprint,
      entryAmount: e.remaining,
      allocations: [{ asset, amount: e.remaining }],
      note: 'bảng khấu hao mẫu, dòng 3',
    });
  };
  // Capital in, then the machine bought on 1 March.
  await je('2026-01-02', [
    { account: '1121-07', debit: '500000000' },
    { account: '4111', credit: '500000000' },
  ]);
  await je('2026-03-01', [
    { account: '2111', debit: '120000000' },
    { account: '1121-07', credit: '120000000' },
  ]);
  await write('create_fixed_asset', {
    code: 'TS-W',
    name: 'Máy Mẫu W',
    inServiceDate: '2026-03-01',
    cost: '120000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
  return {
    read,
    write,
    request,
    post,
    cancel,
    je,
    acc,
    approvalPage,
    documentPage,
    batchPage,
    match,
  };
}

/** March's depreciation booked by hand, naming no asset. */
const byHand = (amount: string) => [
  { account: '6422', debit: amount },
  { account: '2141', credit: amount },
];

const codes = (ws: Any[] | undefined) =>
  (ws ?? []).map((w: Any) => [
    w.code,
    w.asset,
    (w.entries ?? []).map((e: Any) => e.name),
  ]);

/* ================================================================== */
/* F: the v0.4.37 §6 reproduction                                      */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';
  let draft = '';
  let approval = '';

  test('F: setup; March by hand naming no asset; March drafted again', async (t) => {
    c = await company(fyo, 'fa3f');
    march = await c.je('2026-03-31', byHand('2000000'), {
      userRemark: 'Khấu hao tháng 3 (ghi tay)',
    });
    const d = await c.write('create_draft_depreciation', { month: '2026-03' });
    draft = d.journalEntry.name;
    t.deepEqual(
      codes(d.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march]]],
      "the agent's answer warns (round 1)"
    );
    approval = await c.request(draft);
  });

  test('F: the approval page carries the warning, live and not signed', async (t) => {
    const a = await c.approvalPage(approval);
    t.deepEqual(
      codes(a.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march]]],
      'GET /api/approvals/:id: the same warning'
    );
    t.deepEqual(
      [a.status, a.current, a.effectiveStatus],
      ['pending', true, 'pending'],
      'still pending and current: the warning is not part of what is signed'
    );
    const agent = await c.read('get_approval', { id: approval });
    t.deepEqual(
      codes(agent.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march]]],
      "the agent's get_approval: the same warning"
    );
  });

  test('F: the draft page carries the warning', async (t) => {
    const p = await c.documentPage(draft);
    t.deepEqual(
      codes(p.document.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march]]],
      'GET /api/view/document/JournalEntry/:name: the same warning'
    );
  });

  test('F: a batch item carries the warning, and the batch counts it', async (t) => {
    const req = await c.write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: draft }],
    });
    const b = await c.batchPage(req.batch.id);
    t.deepEqual(
      codes(b.items[0].fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march]]],
      "the batch item: the draft's warning"
    );
    t.deepEqual(
      b.fixedAssetWarningsIn,
      { documents: 1, names: [draft] },
      'the batch: one document warned, named'
    );
  });

  test('F: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* L: fa2 verifier follow-up 4, a match lapses under a pending draft   */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let march = '';
  let april = '';
  let approval = '';

  test('L: setup; March matched by the owner; April drafted', async (t) => {
    c = await company(fyo, 'fa3l');
    march = await c.je('2026-03-31', byHand('2000000'));
    await c.match('2026-03-31', march, 'TS-W');
    const d = await c.write('create_draft_depreciation', { month: '2026-04' });
    april = d.journalEntry.name;
    t.deepEqual(
      [d.lines.map((l: Any) => [l.asset, l.amount]), d.fixedAssetWarnings],
      [[['TS-W', '2000000.00']], undefined],
      'April books only April, no warning: March counts through the match'
    );
    approval = await c.request(april);
    const a = await c.approvalPage(approval);
    t.notOk('fixedAssetWarnings' in a, 'no warning before the lapse');
  });

  test('L: March cancelled, the match lapses; April reads its basis changed', async (t) => {
    await c.cancel(march);
    const a = await c.approvalPage(approval);
    const ws = a.fixedAssetWarnings ?? [];
    t.deepEqual(
      ws.map((w: Any) => [w.code, w.asset, w.drafted, w.due, w.date]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          'TS-W',
          '2000000.00',
          '4000000.00',
          '2026-04-30',
        ],
      ],
      'April books 2,000,000; the schedule needs 4,000,000 to 30 April now'
    );
    t.notOk(
      ws.some((w: Any) => w.code === 'UNLINKED_DEPRECIATION'),
      'never the false "books it a second time" for TS-W'
    );
    t.deepEqual(
      [a.status, a.current],
      ['pending', true],
      'still pending and current: a warning, never stale'
    );
  });

  test('L: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* N: an entry naming no asset posted after the request                */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof company>>;
  let approval = '';

  test('N: setup; March drafted with nothing naming no asset', async (t) => {
    c = await company(fyo, 'fa3n');
    const d = await c.write('create_draft_depreciation', { month: '2026-03' });
    t.equal(d.fixedAssetWarnings, undefined, 'no warning at drafting');
    approval = await c.request(d.journalEntry.name);
    const a = await c.approvalPage(approval);
    t.notOk('fixedAssetWarnings' in a, 'none on the approval');
    t.notOk(
      'fixedAssetWarningsUnavailable' in a,
      'and nothing unavailable either'
    );
  });

  test('N: a hand-booked entry posts after the request: the next read warns', async (t) => {
    const late = await c.je('2026-03-20', byHand('1500000'));
    const a = await c.approvalPage(approval);
    t.deepEqual(
      codes(a.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [late]]],
      'the entry posted after the request is listed'
    );
    t.deepEqual(
      [a.status, a.current, a.effectiveStatus],
      ['pending', true, 'pending'],
      'still pending and current'
    );
  });

  test('N: close', async () => {
    await fyo.close();
  });
}

test('restore the tokens', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  if (agentTokenBefore === undefined)
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = agentTokenBefore;
  t.end();
});
