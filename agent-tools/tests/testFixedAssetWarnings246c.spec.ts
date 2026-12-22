/**
 * Task fa3 (#246 round 3): the depreciation double-booking warning where a
 * person decides, read live and never signed. Synthetic Vietnamese company
 * (fa3Company.ts); every name and figure is made up (shared rule 9).
 *
 * - F (fail-before, the v0.4.37 bookkeeper check §6): the warning in the
 *   agent's answer is also on request_approval, get_approval, the approval
 *   page (GET and the decide answer, read after the decision), the draft
 *   page, the batch (item and summary) and both batch tools.
 * - L (fa2 verifier follow-up 4): a draft made while a match counted reads
 *   DEPRECIATION_BASIS_CHANGED once the match lapses, never the now false
 *   "books it a second time" (more in testFixedAssetBasis246c).
 * - N: an entry naming no asset posted after the request: the next read
 *   warns; the approval stays pending and current, its hash unchanged.
 * - K: no key at all without something to say.
 * - B: a batch's own unposted drafts naming no asset: the same net rule
 *   (credit − debit, mixed signs), marked unposted; dates after the draft
 *   left out; the summary counts unique documents.
 * - U: unavailable is all or nothing per document, never "no warning";
 *   batch: warned and unavailable documents counted apart.
 * - A: no new access: a viewer can't decide, a cashier reads nothing.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { makeCredential } from 'server/credentials';
import { makeCashier } from 'server/cashiers';
import { runInCompany } from '../companyContext';
import {
  batchFixedAssetWarnings,
  setFixedAssetWarningsFaultForTests,
  withFixedAssetWarnings,
} from '../fixedAssetDraftWarnings';
import { AgentToolError } from '../errors';
import { approvalsPostingGate } from '../postingGate';
import { Any, byHand, codes, fa3Company } from './fa3Company';
import { dayIn } from 'models/fixedAssets/reconciliation';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const agentTokenBefore = process.env.PACIOLI_AGENT_TOOL_TOKEN;
const assetKeys = (o: Any) =>
  Object.keys(o ?? {}).filter((k) => k.startsWith('fixedAssetWarning'));

/* ================================================================== */
/* F: the v0.4.37 §6 reproduction, every surface                       */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let draft = '';
  let approval = '';
  const expected = () => [['UNLINKED_DEPRECIATION', 'TS-W', [march]]];

  test('F: setup; March by hand naming no asset; March drafted again', async (t) => {
    c = await fa3Company(fyo, 'fa3f');
    march = await c.je('2026-03-31', byHand('2000000'), {
      userRemark: 'Khấu hao tháng 3 (ghi tay)',
    });
    const d = await c.depreciation('2026-03');
    draft = d.journalEntry.name;
    t.deepEqual(
      codes(d.fixedAssetWarnings),
      expected(),
      "the agent's answer warns (round 1)"
    );
    const req = await c.requestFull(draft);
    approval = req.approval.id;
    t.deepEqual(
      codes(req.approval.fixedAssetWarnings),
      expected(),
      'request_approval: the same warning'
    );
  });

  test('F: the approval page carries the warning, live and not signed', async (t) => {
    const a = await c.approvalPage(approval);
    t.deepEqual(
      codes(a.fixedAssetWarnings),
      expected(),
      'GET /api/approvals/:id: the same warning'
    );
    const w = a.fixedAssetWarnings?.[0] ?? {};
    t.deepEqual(
      [w.account, w.amount, w.postedAmount, w.inBatchAmount, w.secondTime],
      [c.acc('2141'), '2000000.00', '2000000.00', '0.00', true],
      'the account, the amounts, the claim'
    );
    t.deepEqual(
      w.entries,
      [
        {
          schemaName: 'JournalEntry',
          name: march,
          date: '2026-03-31',
          amount: '2000000.00',
          posted: true,
          inBatch: false,
        },
      ],
      'the entry, posted, exact; no partial without a match'
    );
    t.ok(
      /books it a second time/.test(w.words?.en) &&
        /reject the request; have this draft discarded/.test(w.words?.en) &&
        /lần thứ hai/.test(w.words?.vi),
      "the agent's words: the claim and the way out, reject then discard"
    );
    t.ok(
      !Number.isNaN(Date.parse(a.fixedAssetWarningsCheckedAt)),
      'when it was read'
    );
    t.notOk('fixedAssetWarningsUnavailable' in a, 'read, not unavailable');
    t.deepEqual(
      [a.status, a.current, a.effectiveStatus],
      ['pending', true, 'pending'],
      'still pending and current: the warning is not part of what is signed'
    );
    const agent = await c.read('get_approval', { id: approval });
    t.deepEqual(
      codes(agent.fixedAssetWarnings),
      expected(),
      "the agent's get_approval: the same warning"
    );
  });

  test('F: the draft page carries the warning', async (t) => {
    const p = await c.documentPage(draft);
    t.deepEqual(
      codes(p.document.fixedAssetWarnings),
      expected(),
      'GET /api/view/document/JournalEntry/:name: the same warning'
    );
  });

  test('F: a batch item carries the warning, and the batch counts it', async (t) => {
    const req = await c.write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: draft }],
    });
    t.deepEqual(
      req.batch.fixedAssetWarningsIn,
      { documents: 1, names: [draft] },
      'request_batch_approval: the summary'
    );
    const b = await c.batchPage(req.batch.id);
    t.deepEqual(
      codes(b.items[0].fixedAssetWarnings),
      expected(),
      "the batch page's item: the draft's warning"
    );
    t.deepEqual(
      b.fixedAssetWarningsIn,
      { documents: 1, names: [draft] },
      'the batch: one document warned, named'
    );
    const bare = await c.batchPage(req.batch.id, false);
    t.deepEqual(
      [bare.fixedAssetWarningsIn, 'items' in bare],
      [{ documents: 1, names: [draft] }, false],
      'without items: the summary still'
    );
    const tool = await c.read('get_batch_approval', { id: req.batch.id });
    t.deepEqual(
      [tool.fixedAssetWarningsIn?.documents, 'items' in tool],
      [1, false],
      'get_batch_approval without items: the summary'
    );
    const withItems = await c.read('get_batch_approval', {
      id: req.batch.id,
      includeItems: true,
    });
    t.deepEqual(
      codes(withItems.items[0].fixedAssetWarnings),
      expected(),
      'get_batch_approval with items: the item too'
    );
  });

  test('F: the decide answer reads after the decision: still warned', async (t) => {
    const out = await c.decidePage(approval);
    t.deepEqual(
      [out.approval.status, codes(out.approval.fixedAssetWarnings)],
      ['approved', expected()],
      'approved, the draft still open: the warning is in the answer'
    );
    await c.write('submit_document', {
      schemaName: 'JournalEntry',
      name: draft,
    });
    const a = await c.approvalPage(approval);
    t.deepEqual(
      [a.posted ? 'posted' : 'not', assetKeys(a)],
      ['posted', []],
      'posted: nothing to warn about any more (the register says the rest)'
    );
    const p = await c.documentPage(draft);
    t.deepEqual(assetKeys(p.document), [], 'nor on the posted entry’s page');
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
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let approval = '';

  test('L: setup; March matched by the owner; April drafted', async (t) => {
    c = await fa3Company(fyo, 'fa3l');
    march = await c.je('2026-03-31', byHand('2000000'));
    await c.match('2026-03-31', march, 'TS-W');
    const d = await c.depreciation('2026-04');
    t.deepEqual(
      [d.lines.map((l: Any) => [l.asset, l.amount]), d.fixedAssetWarnings],
      [[['TS-W', '2000000.00']], undefined],
      'April books only April, no warning: March counts through the match'
    );
    approval = await c.request(d.journalEntry.name);
    const a = await c.approvalPage(approval);
    t.deepEqual(assetKeys(a), [], 'no warning before the lapse');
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
      'never the false "books it a second time" for TS-W (cancelled: none)'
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
/* N and K: posted after the request; nothing to say, no key           */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let approval = '';
  let batch = '';
  let hash = '';
  let batchHash = '';

  test('N: setup; March drafted with nothing naming no asset', async (t) => {
    c = await fa3Company(fyo, 'fa3n');
    const d = await c.depreciation('2026-03');
    t.equal(d.fixedAssetWarnings, undefined, 'no warning at drafting');
    const req = await c.requestFull(d.journalEntry.name);
    approval = req.approval.id;
    t.deepEqual(assetKeys(req.approval), [], 'none on request_approval');
    const a = await c.approvalPage(approval);
    hash = a.contentHash;
    t.deepEqual(assetKeys(a), [], 'none on the approval: no key at all');
    const b = await c.write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: d.journalEntry.name }],
    });
    batch = b.batch.id;
    batchHash = b.batch.batchHash;
    const bp = await c.batchPage(batch);
    t.deepEqual(
      [assetKeys(bp), assetKeys(bp.items[0])],
      [[], []],
      'none on the batch or its item'
    );
    t.deepEqual(
      assetKeys((await c.documentPage(d.journalEntry.name)).document),
      [],
      'none on the draft page'
    );
  });

  test('K: a journal entry naming no asset: not read, no key', async (t) => {
    const transfer = await c.draft('2026-03-15', [
      { account: '1111', debit: '1000000' },
      { account: '1121-07', credit: '1000000' },
    ]);
    const id = await c.request(transfer);
    t.deepEqual(assetKeys(await c.approvalPage(id)), [], 'a transfer: no key');
    t.deepEqual(
      assetKeys((await c.documentPage(transfer)).document),
      [],
      'nor on its page'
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
      [a.status, a.current, a.effectiveStatus, a.contentHash],
      ['pending', true, 'pending', hash],
      'still pending and current, the same hash'
    );
    const bp = await c.batchPage(batch);
    t.deepEqual(
      [bp.status, bp.effectiveStatus, bp.batchHash, bp.fixedAssetWarningsIn],
      ['pending', 'pending', batchHash, { documents: 1, names: [a.name] }],
      'the batch: pending, the same batchHash, now warned'
    );
    // Cancelled again: the warning goes.
    await c.cancel(late);
    t.deepEqual(
      assetKeys(await c.approvalPage(approval)),
      [],
      'the entry cancelled: no warning, no key'
    );
  });

  test('N: close', async () => {
    await fyo.close();
  });
}

/** Agent-dev fa3 R1: what settles posted entries and a batch's own drafts. */
/** Task ac1: the entries naming no asset are checked before rejecting. */
const firstEn = (asset: string) =>
  `First check what the entries naming no asset are for (of one matched in part, what is not matched): if none of them is ${asset}'s depreciation, this warning is no reason to reject the request. If any of them is:`;
const firstVi = (asset: string) =>
  `Trước hết hãy kiểm tra các bút toán không ghi tên tài sản là của khoản nào (bút toán đã đối chiếu một phần thì xét phần chưa đối chiếu): nếu không có bút toán nào là khấu hao của ${asset} thì cảnh báo này không phải là lý do để từ chối yêu cầu. Nếu có:`;
const IN_BATCH_EN =
  "have each draft of this batch that names no asset corrected to name the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several), or taken out of the batch (posted on its own, then matched on the Fixed asset register page), since a draft can't be matched";
const IN_BATCH_VI =
  'cho sửa từng bản nháp trong lô này không ghi tên tài sản để ghi tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản), hoặc đưa bản nháp đó ra khỏi lô (ghi sổ riêng, rồi đối chiếu trên trang Sổ tài sản cố định), vì bản nháp không thể đối chiếu';
const POSTED_EN =
  'have the owner or a named approver match what is the asset’s on the Fixed asset register page, or an accountant cancel such an entry and book it again naming the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several) if its period is still open and nothing filed relies on it';
const POSTED_VI =
  'chủ doanh nghiệp hoặc người duyệt được chỉ định đối chiếu phần thuộc tài sản trên trang Sổ tài sản cố định, hoặc kế toán hủy bút toán đó và ghi lại có tên tài sản mà khoản khấu hao đó thuộc về trên cả hai dòng (chi phí khấu hao và hao mòn lũy kế; tách theo từng tài sản nếu thuộc nhiều tài sản) nếu kỳ của nó chưa khóa và chưa có báo cáo đã nộp nào dựa trên nó';
const tail = (words: string, from: string) =>
  words.includes(from)
    ? words.slice(words.indexOf(from))
    : `(no "${from}") ${words}`;
/* ================================================================== */
/* B: a batch's own drafts naming no asset                             */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let dep = '';
  let manual = '';
  const x: Record<string, string> = {};
  let batch: Any;

  test('B: setup; a posted March naming no asset; April drafted; four drafts naming no asset', async () => {
    c = await fa3Company(fyo, 'fa3b');
    march = await c.je('2026-03-31', byHand('2000000'));
    dep = (await c.depreciation('2026-04')).journalEntry.name;
    // X1: a plain one. X2: mixed lines on 2141, net 500,000. X3: a debit
    // on 2141 (a reversal, net −300,000). X5: after April's date.
    x.one = await c.draft('2026-04-10', byHand('1000000'));
    x.two = await c.draft('2026-04-12', [
      { account: '2141', credit: '700000' },
      { account: '2141', debit: '200000' },
      { account: '6422', debit: '500000' },
    ]);
    x.three = await c.draft('2026-04-14', [
      { account: '2141', debit: '300000' },
      { account: '6422', credit: '300000' },
    ]);
    x.five = await c.draft('2026-05-05', byHand('900000'));
    // A manual depreciation naming TS-W, in the same batch.
    manual = await c.draft('2026-04-20', byHand('300000', 'TS-W'));
    batch = await c.write('request_batch_approval', {
      documents: [dep, x.one, x.two, x.three, x.five, manual].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
  });

  test('B: the depreciation item lists the batch’s own drafts, net and unposted', async (t) => {
    const b = await c.batchPage(batch.batch.id);
    const item = b.items.find((i: Any) => i.name === dep);
    const un = item.fixedAssetWarnings.find(
      (w: Any) => w.code === 'UNLINKED_DEPRECIATION'
    );
    t.deepEqual(
      un.entries.map((e: Any) => [e.name, e.amount, e.posted, e.inBatch]),
      [
        [march, '2000000.00', true, false],
        [x.one, '1000000.00', false, true],
        [x.two, '500000.00', false, true],
        [x.three, '-300000.00', false, true],
      ],
      'posted March, then X1, X2 net, X3 negative; not X5 (after 30 April)'
    );
    t.deepEqual(
      [un.amount, un.postedAmount, un.inBatchAmount],
      ['3200000.00', '2000000.00', '1200000.00'],
      'posted and in-batch amounts apart, exact'
    );
    t.ok(
      /Drafts in this batch, not posted yet/.test(un.words.en) &&
        /chưa ghi sổ/.test(un.words.vi),
      'the words never call the batch’s drafts posted'
    );
    const basis = item.fixedAssetWarnings.find(
      (w: Any) => w.code === 'DEPRECIATION_BASIS_CHANGED'
    );
    t.deepEqual(
      [basis?.drafted, basis?.bookedOrDrafted, basis?.due, un.secondTime],
      ['4000000.00', '300000.00', '3700000.00', false],
      'the manual draft naming TS-W counts as drafted: April’s basis changed'
    );
    t.deepEqual(
      [tail(un.words.en, 'To settle it:'), tail(un.words.vi, 'Cách xử lý:')],
      [
        `To settle it: reject the request; have this draft discarded (while it is open, it blocks matching); then for the posted entries, ${POSTED_EN}; and ${IN_BATCH_EN}; then draft the month again, and request the batch again.`,
        `Cách xử lý: từ chối yêu cầu; cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu); sau đó với các bút toán đã ghi sổ, ${POSTED_VI}; và ${IN_BATCH_VI}; rồi lập lại khấu hao tháng, và yêu cầu duyệt lại lô.`,
      ],
      'mixed: the posted entries matched or cancelled, the batch drafts corrected or taken out, each named (agent-dev fa3 R1), en and vi word for word'
    );
    t.deepEqual(
      [
        basis.unnamedAlso,
        tail(basis.words.en, "Don't approve it as it is"),
        tail(basis.words.vi, 'Đừng duyệt bản nháp như hiện tại'),
      ],
      [
        true,
        `Don't approve it as it is: reject the request, have this draft discarded, settle the entries naming no asset on ${basis.account} as the UNLINKED_DEPRECIATION warning says, then draft the month again; the new draft is checked again.`,
        `Đừng duyệt bản nháp như hiện tại: hãy từ chối yêu cầu, cho hủy bản nháp này, xử lý các bút toán không ghi tên tài sản trên ${basis.account} như cảnh báo UNLINKED_DEPRECIATION hướng dẫn, rồi lập lại khấu hao tháng; bản nháp mới sẽ được kiểm tra lại.`,
      ],
      'the basis words settle the unnamed entries as that warning says (agent-dev fa3 S4-2), en and vi word for word'
    );
  });

  test('B: the manual draft is warned too; the summary counts documents', async (t) => {
    const b = await c.batchPage(batch.batch.id);
    const item = b.items.find((i: Any) => i.name === manual);
    t.deepEqual(
      codes(item.fixedAssetWarnings),
      [['UNLINKED_DEPRECIATION', 'TS-W', [march, x.one, x.two, x.three]]],
      'the manual depreciation (expense debited): its own warning'
    );
    t.deepEqual(
      b.fixedAssetWarningsIn,
      { documents: 2, names: [dep, manual] },
      'two documents, each once, in batch order'
    );
    t.notOk('fixedAssetWarningsUnavailableIn' in b, 'nothing unavailable');
    for (const n of [x.one, x.two, x.three, x.five])
      t.deepEqual(
        assetKeys(b.items.find((i: Any) => i.name === n)),
        [],
        `${n}: names no asset, so it books nothing for one: no key`
      );
  });

  test('B: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* U: unavailable; A: no new access                                    */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let dep = '';
  let manual = '';
  let approval = '';
  let batch = '';
  let postedHand = '';

  test('U: setup; two assets; March by hand; March drafted; a manual entry', async () => {
    c = await fa3Company(fyo, 'fa3u');
    await c.write('create_fixed_asset', {
      code: 'TS-V',
      name: 'Máy Mẫu V',
      inServiceDate: '2026-03-01',
      cost: '60000000',
      usefulLifeMonths: 60,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
    });
    postedHand = await c.je('2026-03-31', byHand('2000000'));
    dep = (await c.depreciation('2026-03')).journalEntry.name;
    manual = await c.draft('2026-03-20', byHand('100000', 'TS-V'));
    approval = await c.request(dep);
    batch = (
      await c.write('request_batch_approval', {
        documents: [dep, manual].map((name) => ({
          schemaName: 'JournalEntry',
          name,
        })),
      })
    ).batch.id;
  });

  test('U: one asset failing makes the whole document unavailable', async (t) => {
    setFixedAssetWarningsFaultForTests((where, key) => {
      if (where === 'asset' && key === 'TS-V') throw new Error('disk gone');
    });
    try {
      const a = await c.approvalPage(approval);
      t.deepEqual(
        [a.fixedAssetWarningsUnavailable, 'fixedAssetWarnings' in a],
        [{ code: 'READ_FAILED' }, false],
        "unavailable, a safe code; TS-W's warning isn't shown alone"
      );
      t.equal(a.status, 'pending', 'the approval still reads');
    } finally {
      setFixedAssetWarningsFaultForTests(null);
    }
    t.deepEqual(
      (await c.approvalPage(approval)).fixedAssetWarnings?.map((w: Any) => [
        w.asset,
        w.code,
      ]),
      [
        ['TS-V', 'DEPRECIATION_BASIS_CHANGED'],
        ['TS-V', 'UNLINKED_DEPRECIATION'],
        ['TS-W', 'UNLINKED_DEPRECIATION'],
      ],
      "read again: both assets, in order; TS-V's manual draft changed its basis"
    );
  });

  test('U: a posted entry never reads the match book: a failing read leaves it unwarned (verifier fa3 interim 2, C)', async (t) => {
    const where: string[] = [];
    setFixedAssetWarningsFaultForTests((w) => {
      where.push(w);
      if (w === 'scope') throw new Error('match book gone');
    });
    try {
      const read = (name: string) =>
        withFixedAssetWarnings(fyo, { schemaName: 'JournalEntry', name });
      t.deepEqual(
        await read(postedHand),
        {},
        'posted: no warning, no "unavailable"'
      );
      t.deepEqual(
        where,
        ['draft'],
        'posted: only its own rows read; the scope is never built'
      );
      const d = await read(dep);
      t.deepEqual(
        [d.fixedAssetWarningsUnavailable, 'fixedAssetWarnings' in d],
        [{ code: 'READ_FAILED' }, false],
        'an open draft: the same failure is unavailable'
      );
    } finally {
      setFixedAssetWarningsFaultForTests(null);
    }
  });

  test('U: a tool error keeps its code', async (t) => {
    setFixedAssetWarningsFaultForTests((where) => {
      if (where === 'document') throw new AgentToolError('NOT_FOUND', 'gone');
    });
    try {
      const a = await c.read('get_approval', { id: approval });
      t.deepEqual(
        a.fixedAssetWarningsUnavailable,
        { code: 'NOT_FOUND' },
        'the code, no message'
      );
    } finally {
      setFixedAssetWarningsFaultForTests(null);
    }
  });

  test('U: a batch counts warned and unavailable documents apart', async (t) => {
    setFixedAssetWarningsFaultForTests((where, key) => {
      if (where === 'document' && key === manual) throw new Error('x');
    });
    try {
      const b = await c.batchPage(batch);
      t.deepEqual(
        [b.fixedAssetWarningsIn, b.fixedAssetWarningsUnavailableIn],
        [
          { documents: 1, names: [dep] },
          { documents: 1, names: [manual] },
        ],
        'one warned, one not checked'
      );
      t.deepEqual(
        assetKeys(b.items.find((i: Any) => i.name === manual)).sort(),
        ['fixedAssetWarningsCheckedAt', 'fixedAssetWarningsUnavailable'],
        'the item: unavailable only'
      );
    } finally {
      setFixedAssetWarningsFaultForTests(null);
    }
    setFixedAssetWarningsFaultForTests((where) => {
      if (where === 'document') throw new Error('x');
    });
    try {
      const b = await c.batchPage(batch);
      t.deepEqual(
        [b.fixedAssetWarningsIn, b.fixedAssetWarningsUnavailableIn],
        [undefined, { documents: 2, names: [dep, manual] }],
        'all unavailable: none counted as warned or as free'
      );
    } finally {
      setFixedAssetWarningsFaultForTests(null);
    }
  });

  test('A: a viewer can’t decide; a cashier reads nothing', async (t) => {
    const act = {
      approverId: 'Lan Chủ',
      approverKind: 'human',
      reason: 'sign-ins for the test',
    } as Any;
    const { viewer, cashier } = await runInCompany(c.company, async () => ({
      viewer: (
        await makeCredential(
          fyo,
          { kind: 'viewer', fullName: 'Người Xem Mẫu' },
          act
        )
      ).token,
      cashier: (await makeCashier(fyo, 'Thu Ngân Mẫu', act)).token,
    }));
    const answer = async (token: string, req: Any, h: 'approvals' | 'view') => {
      try {
        const r = await c.http(h, req, token);
        return `answered ${r.status}`;
      } catch (err) {
        return String((err as Any).code ?? err);
      }
    };
    const decide = {
      method: 'POST',
      id: approval,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'Người Xem Mẫu',
        approverKind: 'human',
        reason: 'thử duyệt',
      },
    };
    t.notEqual(
      await answer(viewer, decide, 'approvals'),
      'answered 200',
      'a viewer is refused Approve'
    );
    t.notEqual(
      await answer(cashier, { method: 'GET', id: approval }, 'approvals'),
      'answered 200',
      'a cashier is refused the approval'
    );
    t.notEqual(
      await answer(
        cashier,
        {
          method: 'GET',
          route: 'document',
          query: {},
          params: { schemaName: 'JournalEntry', name: dep },
        },
        'view'
      ),
      'answered 200',
      'a cashier is refused the draft page'
    );
    t.equal(
      (await c.approvalPage(approval)).status,
      'pending',
      'nothing decided'
    );
  });

  test('U: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* P: the boundaries the mutants found unpinned (DONE v1 prep).        */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let dep = '';
  let posted = '';
  let uneven = '';

  test('P: setup; two assets; March by hand, posted; March drafted', async () => {
    c = await fa3Company(fyo, 'fa3p');
    await c.write('create_fixed_asset', {
      code: 'TS-V',
      name: 'Máy Mẫu V',
      inServiceDate: '2026-03-01',
      cost: '60000000',
      usefulLifeMonths: 60,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
    });
    posted = await c.je('2026-03-31', byHand('2000000'));
    dep = (await c.depreciation('2026-03')).journalEntry.name;
    // A Depreciation Entry whose two sides differ per asset (the entry
    // balances overall). The tools refuse it (checkAssetLines), so it is
    // written as an edit outside them would. Not the system shape: no
    // schedule conclusion (lead's amendment E).
    uneven = await c.draft(
      '2026-04-30',
      [
        { account: '6422', debit: '100000', fixedAsset: 'TS-W' },
        { account: '2141', credit: '100000', fixedAsset: 'TS-W' },
        { account: '6422', debit: '50000', fixedAsset: 'TS-V' },
        { account: '2141', credit: '50000', fixedAsset: 'TS-V' },
      ],
      { entryType: 'Depreciation Entry' }
    );
    const rows = (await c
      .knex('JournalEntryAccount')
      .where({ parent: uneven })
      .select('name', 'account', 'fixedAsset', 'credit')) as Any[];
    const acc = (asset: string) =>
      rows.find(
        (r) => r.fixedAsset === asset && String(r.account).startsWith('2141')
      );
    const shape = String(acc('TS-W').credit).includes('.') ? '.00' : '';
    await c
      .knex('JournalEntryAccount')
      .where({ name: acc('TS-W').name })
      .update({ credit: `60000${shape}` });
    await c
      .knex('JournalEntryAccount')
      .where({ name: acc('TS-V').name })
      .update({ credit: `90000${shape}` });
  });

  test('P: sides that differ per asset: no basis conclusion, the entries still named', async (t) => {
    const r = await withFixedAssetWarnings(fyo, {
      schemaName: 'JournalEntry',
      name: uneven,
    });
    const ws = (r.fixedAssetWarnings ?? []) as Any[];
    t.deepEqual(
      ws.filter((w) => w.code === 'DEPRECIATION_BASIS_CHANGED'),
      [],
      'no DEPRECIATION_BASIS_CHANGED for a shape drafting never makes'
    );
    t.deepEqual(
      codes(ws).map(([code, asset]) => [code, asset]),
      [
        ['UNLINKED_DEPRECIATION', 'TS-V'],
        ['UNLINKED_DEPRECIATION', 'TS-W'],
      ],
      'both assets book depreciation: the entry naming no asset listed for each'
    );
    t.ok(
      ws.every((w) => w.secondTime === true),
      'no basis read: "a second time" holds'
    );
  });

  test('P: a batch draft already posted is listed once, as posted, never as in the batch', async (t) => {
    // The items as describeBatch passes them: not consumed by the batch,
    // though one of them was posted outside it.
    const out = await batchFixedAssetWarnings(fyo, [
      { id: 'p-1', schemaName: 'JournalEntry', name: dep },
      { id: 'p-2', schemaName: 'JournalEntry', name: posted },
    ]);
    // The entries naming no asset only (any basis read is pinned in Q).
    const ws = (
      (out.byItem.get('p-1')?.fixedAssetWarnings ?? []) as Any[]
    ).filter((w) => w.code === 'UNLINKED_DEPRECIATION');
    // March was drafted for both assets on 2141: one warning per asset.
    t.deepEqual(
      ws.map((w) => [
        w.asset,
        w.entries.map((e: Any) => [e.name, e.posted, e.inBatch]),
        w.inBatchAmount,
      ]),
      [
        ['TS-V', [[posted, true, false]], '0.00'],
        ['TS-W', [[posted, true, false]], '0.00'],
      ],
      'each asset: once, posted, not in the batch; nothing counted in it'
    );
    t.notOk(out.byItem.get('p-2'), 'the posted one carries nothing');
    t.deepEqual(
      out.summary.fixedAssetWarningsIn,
      { documents: 1, names: [dep] },
      'the summary counts the draft only'
    );
  });

  test('P: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* Q: months drafted ahead (lead answer, option A): only what is dated  */
/* on or before a draft's date counts against its schedule.             */
/**
 * Lead LEAD-WORDS-1: a warning's own agent words carry amendment F's whole
 * way out. With later drafts only: reject (not a discard), discard this
 * draft and the later ones, match or correct, draft again in date order.
 * Task fa5 (#250): only when an open later draft blocks a match.
 */
const fullDraftsWayOut = (t: Any, w: Any, what: string) => {
  const en = w.words.en as string;
  const vi = w.words.vi as string;
  // A basis warning settles nothing itself: it points to its
  // UNLINKED_DEPRECIATION companion when there is one (agent-dev fa3 S4-2).
  const basis = w.code === 'DEPRECIATION_BASIS_CHANGED';
  const needEn = [
    "reject the request (rejecting doesn't discard the draft)",
    'have this draft discarded (while it is open, it blocks matching), and those later drafts too',
    ...(basis
      ? w.unnamedAlso
        ? [
            `then settle the entries naming no asset on ${w.account} as the UNLINKED_DEPRECIATION warning says; then draft the months again`,
          ]
        : ['and those later drafts too; then draft the months again']
      : [
          'match what is the asset’s on the Fixed asset register page',
          'or an accountant cancel such an entry and book it again naming the asset',
        ]),
    'then draft the months again in date order, this one first',
    'Discarding only this draft is not enough',
  ];
  const needVi = [
    'từ chối yêu cầu (từ chối không hủy bản nháp)',
    'cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu) và cả các bản nháp ghi ngày sau đó',
    basis
      ? w.unnamedAlso
        ? 'như cảnh báo UNLINKED_DEPRECIATION hướng dẫn'
        : 'các bản nháp ghi ngày sau đó; rồi lập lại'
      : 'trên trang Sổ tài sản cố định',
    'lập lại khấu hao từng tháng theo thứ tự ngày, bắt đầu từ tháng này',
    'Chỉ hủy bản nháp này là chưa đủ',
  ];
  if (basis && !w.unnamedAlso)
    t.notOk(
      en.includes('such an entry') || vi.includes('bút toán đó'),
      `${what}: no "such an entry" with nothing to refer to (en, vi)`
    );
  t.deepEqual(
    [
      needEn.filter((x) => !en.includes(x)),
      needVi.filter((x) => !vi.includes(x)),
    ],
    [[], []],
    `${what}: the whole way out with later drafts (en, vi)`
  );
};
/**
 * Task fa5 (#250): later depreciation that blocks no match (posted, or with
 * nothing to settle): named, taken into account when the month is drafted
 * again, and nothing else has to be discarded or decided first.
 */
const countedWayOut = (t: Any, w: Any, what: string) => {
  const en = w.words.en as string;
  const vi = w.words.vi as string;
  const needEn = [
    `Depreciation for ${w.asset} is also booked or drafted after this draft's date (`,
    'the month drafted again takes it into account.',
    'then draft the month again',
  ];
  const needVi = [
    `Khấu hao của ${w.asset} cũng đã được ghi sổ hoặc lập nháp sau ngày của bản nháp này (`,
    'khi lập lại khấu hao tháng, các bút toán đó sẽ được tính đến.',
    'rồi lập lại khấu hao tháng',
  ];
  t.deepEqual(
    [
      needEn.filter((x) => !en.includes(x)),
      needVi.filter((x) => !vi.includes(x)),
      [
        'those later drafts too',
        'accountant to decide',
        'may not be enough',
      ].filter((x) => en.includes(x)),
      ['cả các bản nháp ghi ngày sau đó', 'kế toán quyết định'].filter((x) =>
        vi.includes(x)
      ),
    ],
    [[], [], [], []],
    `${what}: named and counted, only this draft discarded (en, vi)`
  );
};
const laterOf = (w: Any) => [
  w.laterDrafts.map((e: Any) => [e.schemaName, e.name, e.date, e.amount]),
  w.laterPosted.map((e: Any) => [e.schemaName, e.name, e.date, e.amount]),
];
const basisRead = async (fyo: Any, name: string) =>
  (
    ((
      await withFixedAssetWarnings(fyo, {
        schemaName: 'JournalEntry',
        name,
      })
    ).fixedAssetWarnings ?? []) as Any[]
  ).filter((w) => w.code === 'DEPRECIATION_BASIS_CHANGED');
const facts = (ws: Any[]) =>
  ws.map((w) => [w.asset, w.drafted, w.schedule, w.bookedOrDrafted, w.due]);
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let april = '';
  let may = '';
  let firstApril = '';
  const basisOf = async (name: string) => facts(await basisRead(fyo, name));

  test('Q: setup; March, April and May drafted in turn, all waiting', async () => {
    c = await fa3Company(fyo, 'fa3q');
    march = (await c.depreciation('2026-03')).journalEntry.name;
    april = (await c.depreciation('2026-04')).journalEntry.name;
    may = (await c.depreciation('2026-05')).journalEntry.name;
  });

  test('Q: months drafted ahead never read as a change to an earlier one', async (t) => {
    t.deepEqual(await basisOf(march), [], 'March: no basis change');
    t.deepEqual(await basisOf(april), [], 'April: none');
    t.deepEqual(await basisOf(may), [], 'May: none');
    t.deepEqual(
      await withFixedAssetWarnings(fyo, {
        schemaName: 'JournalEntry',
        name: march,
      }),
      {},
      'March: nothing to say at all'
    );
  });

  test('Q: an entry naming the asset dated 1 April moves April and May, and March, as it leaves less room (task fa5)', async (t) => {
    firstApril = await c.je('2026-04-01', byHand('500000', 'TS-W'));
    t.deepEqual(
      (await basisRead(fyo, march)).map((w) => [...facts([w])[0], w.heldLater]),
      [['TS-W', '2000000.00', '2000000.00', '0.00', '1500000.00', '500000.00']],
      'March: 2,000,000 due, of which the months after it, now 500,000 too many, hold 500,000'
    );
    t.deepEqual(
      await basisOf(april),
      [['TS-W', '2000000.00', '4000000.00', '2500000.00', '1500000.00']],
      'April: 4,000,000 less 2,500,000 to 30 April (March 2,000,000 drafted, 500,000 on 1 April)'
    );
    t.deepEqual(
      await basisOf(may),
      [['TS-W', '2000000.00', '6000000.00', '4500000.00', '1500000.00']],
      'May: 6,000,000 less 4,500,000 to 31 May (March, April drafted, 500,000)'
    );
  });

  test('Q: one dated 31 March, the draft date itself, moves March too, worded to that date', async (t) => {
    await c.je('2026-03-31', byHand('300000', 'TS-W'));
    const [w] = await basisRead(fyo, march);
    t.deepEqual(
      laterOf(w),
      [
        [
          ['JournalEntry', april, '2026-04-30', '2000000.00'],
          ['JournalEntry', may, '2026-05-31', '2000000.00'],
        ],
        [['JournalEntry', firstApril, '2026-04-01', '500000.00']],
      ],
      'later: April and May drafted, 1 April posted; 31 March is not later'
    );
    t.deepEqual(
      facts([w]),
      [['TS-W', '2000000.00', '2000000.00', '300000.00', '1200000.00']],
      'March: 2,000,000 less 300,000 on 31 March, less 500,000 held later'
    );
    t.ok(
      w.words.en.includes(
        `it needs 1,200,000: 1,700,000 is due to ${dayIn(
          '2026-03-31',
          'en'
        )}, and depreciation dated later (named below) already holds 500,000 of it`
      ),
      `en carries the date: ${w.words.en}`
    );
    t.ok(
      w.words.vi.includes(
        `chỉ cần ghi 1.200.000: đến ngày ${dayIn(
          '2026-03-31',
          'vi'
        )} còn 1.700.000, và khấu hao ghi ngày sau (nêu bên dưới) đã gồm 500.000 trong số đó`
      ),
      `vi carries the date: ${w.words.vi}`
    );
    t.deepEqual(
      await basisOf(april),
      [['TS-W', '2000000.00', '4000000.00', '2800000.00', '1200000.00']],
      'April: less both'
    );
  });

  test('Q: close', async () => {
    await fyo.close();
  });
}

/* S: a cancellation dated before the draft still warns; a later draft   */
/* moves with it (depreciation is cumulative).                           */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let byHandMarch = '';
  let march = '';
  let april = '';

  test('S: setup; 500,000 by hand on 20 March, then March and April drafted', async () => {
    c = await fa3Company(fyo, 'fa3s');
    byHandMarch = await c.je('2026-03-20', byHand('500000', 'TS-W'));
    march = (await c.depreciation('2026-03')).journalEntry.name;
    april = (await c.depreciation('2026-04')).journalEntry.name;
  });

  test('S: no basis change while it stands', async (t) => {
    t.deepEqual(facts(await basisRead(fyo, march)), [], 'March');
    t.deepEqual(facts(await basisRead(fyo, april)), [], 'April');
  });

  test('S: cancelled, March needs 2,000,000 against 1,500,000 drafted; April moves too', async (t) => {
    await c.cancel(byHandMarch);
    t.deepEqual(
      facts(await basisRead(fyo, march)),
      [['TS-W', '1500000.00', '2000000.00', '0.00', '2000000.00']],
      'March: nothing left booked to 31 March'
    );
    t.deepEqual(
      facts(await basisRead(fyo, april)),
      [['TS-W', '2000000.00', '4000000.00', '1500000.00', '2500000.00']],
      'April: 4,000,000 less March drafted 1,500,000'
    );
  });

  test('S: close', async () => {
    await fyo.close();
  });
}

/* R: a match on an entry dated on the draft date counts; one dated     */
/* after it does not.                                                   */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';

  test('R: setup; 500,000 on 31 March and 2,000,000 on 30 April, both matched to TS-W; March drafted by hand for 1,500,000, system-shaped', async () => {
    c = await fa3Company(fyo, 'fa3r');
    const onDate = await c.je('2026-03-31', byHand('500000'));
    await c.match('2026-03-31', onDate, 'TS-W');
    const after = await c.je('2026-04-30', byHand('2000000'));
    await c.match('2026-04-30', after, 'TS-W');
    march = await c.draft('2026-03-31', byHand('1500000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
  });

  test('R: March counts the 31 March match only: no basis change', async (t) => {
    t.deepEqual(
      facts(await basisRead(fyo, march)),
      [],
      '2,000,000 by schedule less 500,000 matched on 31 March = 1,500,000 drafted'
    );
  });

  test('R: close', async () => {
    await fyo.close();
  });
}

/* R2: a match on the draft's own date is booked to it, never later;   */
/* one dated after it is later posted (verifier interim 1, finding 1). */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let onDate = '';
  let after = '';
  let march = '';

  test('R2: setup; 500,000 on 31 March and 1,000,000 on 30 April, both naming no asset and matched to TS-W; then March as an older version drafted it', async (t) => {
    c = await fa3Company(fyo, 'fa3r2');
    onDate = await c.je('2026-03-31', byHand('500000'));
    await c.match('2026-03-31', onDate, 'TS-W');
    after = await c.je('2026-04-30', byHand('1000000'));
    await c.match('2026-04-30', after, 'TS-W');
    const fresh = (await c.depreciation('2026-03')).journalEntry.name;
    t.deepEqual(
      await warningsOf(fyo, fresh),
      [],
      'drafted now (1,500,000): nothing to say (task fa5)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: fresh });
    march = await c.draft('2026-03-31', byHand('500000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
  });

  test('R2: only the 30 April match is later posted; the 31 March one is booked to the draft', async (t) => {
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [w.code, w.drafted, w.due, laterWithMatch(w)]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          '500000.00',
          '1500000.00',
          [[after, '2026-04-30', '1000000.00', true]],
        ],
      ],
      `${onDate} on the draft's date counts to it; ${after} is later`
    );
  });

  test('R2: close', async () => {
    await fyo.close();
  });
}

/* T: the date-bounded sum nets credits on the expense account, and    */
/* counts an opening dated before the draft.                            */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;

  test('T1: an entry naming the asset and its reversal, both in March: March drafted after reads no change', async (t) => {
    c = await fa3Company(fyo, 'fa3t');
    await c.je('2026-03-10', byHand('500000', 'TS-W'));
    await c.je('2026-03-12', [
      { account: '2141', debit: '500000', fixedAsset: 'TS-W' },
      { account: '6422', credit: '500000', fixedAsset: 'TS-W' },
    ]);
    const { journalEntry } = await c.depreciation('2026-03');
    t.deepEqual(
      facts(await basisRead(fyo, journalEntry.name)),
      [],
      'net 0 booked to 31 March: 2,000,000 drafted is what the schedule needs'
    );
  });

  test('T1: close', async () => {
    await fyo.close();
  });
}
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;

  test('T2: an opening as at 28 February: March drafted after reads no change', async (t) => {
    c = await fa3Company(fyo, 'fa3u');
    await c.setAsset('TS-W', {
      inServiceDate: '2025-01-01',
      openingDate: '2026-02-28',
      openingAccumulatedDepreciation: '10000000',
      remainingLifeMonths: 55,
    });
    const { journalEntry } = await c.depreciation('2026-03');
    const drafted = (await basisRead(fyo, journalEntry.name)).map(
      (w) => w.drafted
    );
    t.deepEqual(drafted, [], 'the 10,000,000 opening counts against March');
    const lines = (await c
      .knex('JournalEntryAccount')
      .where({ parent: journalEntry.name, fixedAsset: 'TS-W' })
      .select('debit')) as Any[];
    t.deepEqual(
      lines
        .map((l) => fyo.pesa(l.debit ?? 0).round(2))
        .filter((v) => v !== '0.00'),
      ['2000000.00'],
      'the draft books 2,000,000: 110,000,000 over 55 months'
    );
  });

  test('T2: close', async () => {
    await fyo.close();
  });
}

/* V: later-dated depreciation decides the way out (lead addendum 1 to  */
/* the basis-dates answer).                                              */
const warningsOf = async (fyo: Any, name: string) =>
  ((await withFixedAssetWarnings(fyo, { schemaName: 'JournalEntry', name }))
    .fixedAssetWarnings ?? []) as Any[];
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let april = '';
  let may = '';

  test('V1: setup; 2,000,000 naming no asset on 31 March, then March, April and May drafted', async () => {
    c = await fa3Company(fyo, 'fa3v');
    await c.je('2026-03-31', byHand('2000000'));
    march = (await c.depreciation('2026-03')).journalEntry.name;
    april = (await c.depreciation('2026-04')).journalEntry.name;
    may = (await c.depreciation('2026-05')).journalEntry.name;
  });

  test('V1: later drafts are listed exactly, and the way out discards them too, in date order', async (t) => {
    const [w, ...rest] = await warningsOf(fyo, march);
    t.deepEqual(
      [w.code, ...laterOf(w), rest.length],
      [
        'UNLINKED_DEPRECIATION',
        [
          ['JournalEntry', april, '2026-04-30', '2000000.00'],
          ['JournalEntry', may, '2026-05-31', '2000000.00'],
        ],
        [],
        0,
      ],
      'March: April and May are later drafts'
    );
    t.ok(
      w.words.en.includes(april) &&
        w.words.en.includes(may) &&
        w.words.en.includes('in date order, this one first') &&
        w.words.en.includes('Discarding only this draft is not enough') &&
        !w.words.en.includes('then draft the month again.'),
      `en: discard the later drafts too, in date order: ${w.words.en}`
    );
    t.ok(
      w.words.vi.includes('theo thứ tự ngày') &&
        w.words.vi.includes('Chỉ hủy bản nháp này là chưa đủ'),
      `vi says the same: ${w.words.vi}`
    );
    const [last] = await warningsOf(fyo, may);
    t.deepEqual(laterOf(last), [[], []], 'May: nothing later');
    t.ok(
      last.words.en.endsWith('then draft the month again.'),
      'May: the plain way out'
    );
    fullDraftsWayOut(t, w, 'V1 March, unlinked, later drafts');
  });

  test('V1: April discarded: the later drafts of March change', async (t) => {
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: april });
    const [w] = await warningsOf(fyo, march);
    t.deepEqual(
      laterOf(w),
      [[['JournalEntry', may, '2026-05-31', '2000000.00']], []],
      'only May left'
    );
  });

  test('V1: May posted: it moves to laterPosted; the month drafted again counts it (task fa5)', async (t) => {
    await c.post(may);
    const [w] = await warningsOf(fyo, march);
    t.deepEqual(
      laterOf(w),
      [[], [['JournalEntry', may, '2026-05-31', '2000000.00']]],
      'May is later posted depreciation'
    );
    countedWayOut(t, w, 'V1 March, unlinked, May posted');
  });

  test('V1: close', async () => {
    await fyo.close();
  });
}
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let aprilByHand = '';
  let may = '';

  test('V2: setup; March drafted, April booked by hand naming TS-W, May drafted, then 300,000 on 15 March', async () => {
    c = await fa3Company(fyo, 'fa3w');
    march = (await c.depreciation('2026-03')).journalEntry.name;
    aprilByHand = await c.je('2026-04-30', byHand('2000000', 'TS-W'));
    may = (await c.depreciation('2026-05')).journalEntry.name;
    await c.je('2026-03-15', byHand('300000', 'TS-W'));
  });

  test('V2: the basis change carries both, and the words name both', async (t) => {
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [w.code, w.due, ...laterOf(w)]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          '1700000.00',
          [['JournalEntry', may, '2026-05-31', '2000000.00']],
          [['JournalEntry', aprilByHand, '2026-04-30', '2000000.00']],
        ],
      ],
      'later posted April by hand, later draft May'
    );
    const en = ws[0].words.en as string;
    t.ok(
      en.includes(aprilByHand) && en.includes(`; not posted yet: ${may} (`),
      `en: ${en}`
    );
    countedWayOut(t, ws[0], 'V2 April posted, May drafted, nothing to settle');
  });

  test('V2: a later reversal is listed with its net, a credit', async (t) => {
    const reversal = await c.je('2026-05-10', [
      { account: '2141', debit: '2000000', fixedAsset: 'TS-W' },
      { account: '6422', credit: '2000000', fixedAsset: 'TS-W' },
    ]);
    const [w] = await warningsOf(fyo, march);
    t.deepEqual(
      laterOf(w)[1],
      [
        ['JournalEntry', aprilByHand, '2026-04-30', '2000000.00'],
        ['JournalEntry', reversal, '2026-05-10', '-2000000.00'],
      ],
      'posted later: April by hand, and its reversal netting −2,000,000'
    );
  });

  test('V2: close', async () => {
    await fyo.close();
  });
}

/* V3: the unlinked and basis warnings of one asset carry the same later */
/* facts and the same way out (lead addendum 2; task fa5).               */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let march = '';
  let april = '';

  test('V3: setup; 2,000,000 naming no asset on 31 March, March and April drafted, then 300,000 naming TS-W on 15 March', async () => {
    c = await fa3Company(fyo, 'fa3x');
    await c.je('2026-03-31', byHand('2000000'));
    march = (await c.depreciation('2026-03')).journalEntry.name;
    april = (await c.depreciation('2026-04')).journalEntry.name;
    await c.je('2026-03-15', byHand('300000', 'TS-W'));
  });

  test('V3: both warnings name April as a later draft; both say discard it too, in date order', async (t) => {
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [w.code, ...laterOf(w)]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          [['JournalEntry', april, '2026-04-30', '2000000.00']],
          [],
        ],
        [
          'UNLINKED_DEPRECIATION',
          [['JournalEntry', april, '2026-04-30', '2000000.00']],
          [],
        ],
      ],
      'the same facts on both'
    );
    for (const w of ws)
      t.ok(
        w.words.en.includes('in date order, this one first') &&
          !w.words.en.includes('then draft the month again'),
        `${w.code}: no simple redraft: ${w.words.en}`
      );
    for (const w of ws) fullDraftsWayOut(t, w, `V3 ${w.code}, later draft`);
    const u = ws.find((w) => w.code === 'UNLINKED_DEPRECIATION');
    t.ok(
      u.secondTime === false &&
        u.words.en.includes(
          'or the draft counted depreciation for it dated after the draft (named below), as older versions of Pacioli did'
        ) &&
        !u.words.en.includes(
          'changed since this draft was worked out (DEPRECIATION_BASIS_CHANGED), so'
        ) &&
        u.words.vi.includes('ghi ngày sau bản nháp (nêu bên dưới)'),
      `UNLINKED, basis changed, a later draft: the cause names later depreciation, never "changed" alone: ${u.words.en}`
    );
  });

  test('V3: April posted: both carry it as posted, and count it (task fa5)', async (t) => {
    await c.post(april);
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [w.code, ...laterOf(w)]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          [],
          [['JournalEntry', april, '2026-04-30', '2000000.00']],
        ],
        [
          'UNLINKED_DEPRECIATION',
          [],
          [['JournalEntry', april, '2026-04-30', '2000000.00']],
        ],
      ],
      'posted on both'
    );
    for (const w of ws) countedWayOut(t, w, `V3 ${w.code}, later posted`);
  });

  test('V3: close', async () => {
    await fyo.close();
  });
}

/* X: a later valid match is later posted depreciation, and a fresh   */
/* draft with later entries never says only "changed" (verifier        */
/* interim 1, findings 1 and 2).                                       */
const laterWithMatch = (w: Any) =>
  w.laterPosted.map((e: Any) => [e.name, e.date, e.amount, e.match ?? false]);
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let apr = '';
  let march = '';

  test('X1: setup; 1,000,000 naming no asset on 30 April matched to TS-W, then March as an older version drafted it', async (t) => {
    c = await fa3Company(fyo, 'fa3x1');
    apr = await c.je('2026-04-30', byHand('1000000'));
    await c.match('2026-04-30', apr, 'TS-W');
    const fresh = (await c.depreciation('2026-03')).journalEntry.name;
    t.deepEqual(
      await warningsOf(fyo, fresh),
      [],
      'drafted now (2,000,000): nothing to say (task fa5)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: fresh });
    march = await c.draft('2026-03-31', byHand('1000000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
  });

  test('X1: the later match is in laterPosted; the cause names later depreciation', async (t) => {
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [
        w.code,
        w.drafted,
        w.due,
        laterOf(w)[0],
        laterWithMatch(w),
      ]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          '1000000.00',
          '2000000.00',
          [],
          [[apr, '2026-04-30', '1000000.00', true]],
        ],
      ],
      'basis only; the 30 April match is later posted, marked match'
    );
    const en = ws[0].words.en as string;
    t.ok(en.includes('matched to it'), `en: named as matched: ${en}`);
    t.ok(
      en.includes('or the draft counted depreciation for it dated after') &&
        !en.includes('or the draft was changed.'),
      'en: the cause names later depreciation, never "changed" alone'
    );
    t.ok((ws[0].words.vi as string).includes('ghi ngày sau'), 'vi: the same');
    countedWayOut(t, ws[0], 'X1 basis, a later match');
  });

  test('X1: close', async () => {
    await fyo.close();
  });
}
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let apr = '';
  let draft = '';

  test('X2: setup; 500,000 naming no asset on 20 March; 1,000,000 on 30 April matched to TS-W; a manual depreciation draft on 30 March', async () => {
    c = await fa3Company(fyo, 'fa3x2');
    await c.je('2026-03-20', byHand('500000'));
    apr = await c.je('2026-04-30', byHand('1000000'));
    await c.match('2026-04-30', apr, 'TS-W');
    draft = await c.draft('2026-03-30', byHand('1000000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
  });

  test('X2: unlinked only: the later match is in laterPosted, named and counted', async (t) => {
    const ws = await warningsOf(fyo, draft);
    t.deepEqual(
      ws.map((w) => [w.code, w.secondTime, laterWithMatch(w)]),
      [
        [
          'UNLINKED_DEPRECIATION',
          true,
          [[apr, '2026-04-30', '1000000.00', true]],
        ],
      ],
      'no basis conclusion (not a month end); the later match listed'
    );
    countedWayOut(t, ws[0], 'X2 unlinked, a later match');
  });

  test('X2: close', async () => {
    await fyo.close();
  });
}
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let apr = '';
  let march = '';

  test('X3: setup; 500,000 naming TS-W posted on 30 April, then March as an older version drafted it', async (t) => {
    c = await fa3Company(fyo, 'fa3x3');
    apr = await c.je('2026-04-30', byHand('500000', 'TS-W'));
    const fresh = (await c.depreciation('2026-03')).journalEntry.name;
    t.deepEqual(
      await warningsOf(fyo, fresh),
      [],
      'drafted now (2,000,000): nothing to say (task fa5)'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: fresh });
    march = await c.draft('2026-03-31', byHand('1500000', 'TS-W'), {
      entryType: 'Depreciation Entry',
    });
  });

  test('X3: an older draft: the cause names later depreciation, and secondTime false says so too', async (t) => {
    const ws = await warningsOf(fyo, march);
    t.deepEqual(
      ws.map((w) => [w.code, w.drafted, w.due, laterWithMatch(w)]),
      [
        [
          'DEPRECIATION_BASIS_CHANGED',
          '1500000.00',
          '2000000.00',
          [[apr, '2026-04-30', '500000.00', false]],
        ],
      ],
      'later posted, not a match'
    );
    const en = ws[0].words.en as string;
    t.ok(
      en.includes(
        'Either what is booked or drafted for it, to 2026-03-31 or later, or its schedule, changed'
      ) &&
        en.includes('or the draft counted depreciation for it dated after') &&
        !en.includes('or the draft was changed.'),
      `en: ${en}`
    );
  });

  test('X3: close', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
/* W: a batch's own drafts are corrected or taken out, never matched    */
/* (agent-dev fa3 reading v2, R1; lead LEAD-ANSWER-v3)                  */
/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let april = '';
  let x = '';
  let may = '';
  let batch: Any;
  const unlinkedOfItem = async () => {
    const b = await c.batchPage(batch.batch.id);
    const item = b.items.find((i: Any) => i.name === april);
    return {
      codes: (item.fixedAssetWarnings ?? []).map((w: Any) => w.code),
      un: (item.fixedAssetWarnings ?? []).find(
        (w: Any) => w.code === 'UNLINKED_DEPRECIATION'
      ),
    };
  };

  test('W: setup; April drafted, and a draft naming no asset, requested together', async () => {
    c = await fa3Company(fyo, 'fa3w');
    april = (await c.depreciation('2026-04')).journalEntry.name;
    x = await c.draft('2026-04-10', byHand('1000000'));
    batch = await c.write('request_batch_approval', {
      documents: [april, x].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
  });

  test('W: in-batch only, nothing later: corrected or taken out, the batch requested again; no match step', async (t) => {
    const { codes: cs, un } = await unlinkedOfItem();
    t.deepEqual(cs, ['UNLINKED_DEPRECIATION'], 'only the unlinked warning');
    t.deepEqual(
      un.entries.map((e: Any) => [e.name, e.posted, e.inBatch]),
      [[x, false, true]],
      'one draft of the batch, nothing posted'
    );
    t.deepEqual(
      [tail(un.words.en, 'First check'), tail(un.words.vi, 'Trước hết')],
      [
        `${firstEn(
          'TS-W'
        )} reject the request; have this draft discarded (while it is open, it blocks matching); then ${IN_BATCH_EN}; then draft the month again, and request the batch again.`,
        `${firstVi(
          'TS-W'
        )} từ chối yêu cầu; cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu); sau đó ${IN_BATCH_VI}; rồi lập lại khấu hao tháng, và yêu cầu duyệt lại lô.`,
      ],
      'en and vi, word for word'
    );
    t.notOk(
      un.words.en.includes(POSTED_EN) || un.words.vi.includes(POSTED_VI),
      'no match or accountant-cancel step for a draft'
    );
  });

  test('W: in-batch with a later draft: the same, in date order', async (t) => {
    may = (await c.depreciation('2026-05')).journalEntry.name;
    const { un } = await unlinkedOfItem();
    t.deepEqual(
      laterOf(un)[0].map((e: Any) => e[1]),
      [may],
      'May is a later draft'
    );
    t.deepEqual(
      [tail(un.words.en, 'First check'), tail(un.words.vi, 'Trước hết')],
      [
        `${firstEn(
          'TS-W'
        )} reject the request (rejecting doesn't discard the draft); have this draft discarded (while it is open, it blocks matching), and those later drafts too; then ${IN_BATCH_EN}; then draft the months again in date order, this one first, and request the batch again. Discarding only this draft is not enough.`,
        `${firstVi(
          'TS-W'
        )} từ chối yêu cầu (từ chối không hủy bản nháp); cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu) và cả các bản nháp ghi ngày sau đó; sau đó ${IN_BATCH_VI}; rồi lập lại khấu hao từng tháng theo thứ tự ngày, bắt đầu từ tháng này, và yêu cầu duyệt lại lô. Chỉ hủy bản nháp này là chưa đủ.`,
      ],
      'en and vi, word for word'
    );
  });

  test('W: in-batch with later posted: counted, and the batch drafts corrected or taken out (task fa5)', async (t) => {
    await c.post(may);
    const { un } = await unlinkedOfItem();
    t.deepEqual(
      laterOf(un)[1].map((e: Any) => e[1]),
      [may],
      'May is later posted'
    );
    t.deepEqual(
      [tail(un.words.en, 'First check'), tail(un.words.vi, 'Trước hết')],
      [
        `${firstEn(
          'TS-W'
        )} reject the request; have this draft discarded (while it is open, it blocks matching); then ${IN_BATCH_EN}; then draft the month again, and request the batch again.`,
        `${firstVi(
          'TS-W'
        )} từ chối yêu cầu; cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu); sau đó ${IN_BATCH_VI}; rồi lập lại khấu hao tháng, và yêu cầu duyệt lại lô.`,
      ],
      'en and vi, word for word'
    );
    countedWayOut(t, un, 'W in-batch, May posted');
    t.notOk(un.words.en.includes(POSTED_EN), 'no match step for a draft');
  });

  test('W: close', async () => {
    await fyo.close();
  });
}
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  let april = '';
  let may = '';

  test('W2: setup; April drafted, then a draft naming TS-W on 15 April', async () => {
    c = await fa3Company(fyo, 'fa3w2');
    april = (await c.depreciation('2026-04')).journalEntry.name;
    await c.draft('2026-04-15', byHand('300000', 'TS-W'));
  });

  test('W2: basis only, nothing later: reject, discard, draft again; nothing to settle', async (t) => {
    const ws = await warningsOf(fyo, april);
    t.deepEqual(
      ws.map((w) => [w.code, w.unnamedAlso]),
      [['DEPRECIATION_BASIS_CHANGED', false]],
      'the basis warning alone'
    );
    t.deepEqual(
      [
        tail(ws[0].words.en, "Don't approve it as it is"),
        tail(ws[0].words.vi, 'Đừng duyệt bản nháp như hiện tại'),
      ],
      [
        "Don't approve it as it is: reject the request, have this draft discarded, then draft the month again; the new draft is checked again.",
        'Đừng duyệt bản nháp như hiện tại: hãy từ chối yêu cầu, cho hủy bản nháp này, rồi lập lại khấu hao tháng; bản nháp mới sẽ được kiểm tra lại.',
      ],
      'en and vi, word for word'
    );
  });

  test('W2: basis only with a later draft: only this draft is discarded (task fa5)', async (t) => {
    may = (await c.depreciation('2026-05')).journalEntry.name;
    const ws = await warningsOf(fyo, april);
    const b = ws.find((w) => w.code === 'DEPRECIATION_BASIS_CHANGED');
    t.deepEqual(
      [b?.unnamedAlso, laterOf(b)[0].map((e: Any) => e[1])],
      [false, [may]],
      'no entries naming no asset; May later'
    );
    t.deepEqual(
      [
        tail(b.words.en, 'Depreciation for TS-W is also'),
        tail(b.words.vi, 'Khấu hao của TS-W cũng'),
      ],
      [
        `Depreciation for TS-W is also booked or drafted after this draft's date (not posted yet: ${may} (2026-05-31, 1,700,000)); the month drafted again takes it into account. Don't approve it as it is: reject the request, have this draft discarded, then draft the month again; the new draft is checked again.`,
        `Khấu hao của TS-W cũng đã được ghi sổ hoặc lập nháp sau ngày của bản nháp này (chưa ghi sổ: ${may} (31/05/2026, 1.700.000)); khi lập lại khấu hao tháng, các bút toán đó sẽ được tính đến. Đừng duyệt bản nháp như hiện tại: hãy từ chối yêu cầu, cho hủy bản nháp này, rồi lập lại khấu hao tháng; bản nháp mới sẽ được kiểm tra lại.`,
      ],
      'en and vi, word for word'
    );
    countedWayOut(t, b, 'W2 basis only, later draft');
  });

  test('W2: close', async () => {
    await fyo.close();
  });
}

{
  // Lead LEAD-ANSWER-v3b: the words' correction names the asset on both
  // lines; followed as said, the month drafted again books nothing twice.
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  const tsw = (out: Any) =>
    (out.lines as Any[]).find((l) => l.asset === 'TS-W' || l.name === 'TS-W');

  test('W3: a batch draft corrected on both lines as the words say, April drafted again: nothing booked twice', async (t) => {
    c = await fa3Company(fyo, 'fa3w3');
    const first = await c.depreciation('2026-04');
    const april = first.journalEntry.name;
    const a1 = tsw(first);
    const x = await c.draft('2026-04-10', byHand('1000000'));
    const batch = await c.write('request_batch_approval', {
      documents: [april, x].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
    const b1 = await c.batchPage(batch.batch.id);
    const un = b1.items
      .find((i: Any) => i.name === april)
      .fixedAssetWarnings.find((w: Any) => w.code === 'UNLINKED_DEPRECIATION');
    t.ok(
      un.words.en.includes(
        'corrected to name the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several)'
      ),
      'the words say both lines'
    );
    // As the words say: this draft discarded; the batch's draft corrected to
    // name TS-W on both lines (drafted again so, there is no update tool for
    // a journal entry); the month drafted again; the batch requested again.
    const rejected = await c.decidePage(batch.batch.id, 'reject');
    t.equal(
      (rejected.batch ?? rejected.record ?? rejected).status,
      'rejected',
      'the batch rejected'
    );
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: april });
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: x });
    const x2 = await c.draft('2026-04-10', byHand('1000000', 'TS-W'));
    const again = await c.depreciation('2026-04');
    const a2 = tsw(again);
    const p = (v: string) => fyo.pesa(v);
    t.ok(
      a2.scheduledToDate === a1.scheduledToDate &&
        p(a2.bookedBefore).eq(p(a1.bookedBefore).add('1000000')) &&
        p(a2.amount).eq(p(a1.amount).sub('1000000')),
      `April drafted again counts the corrected draft: 1,000,000 less (${JSON.stringify(
        [a1, a2]
      )})`
    );
    t.ok(
      p(a2.bookedBefore).add(p(a2.amount)).eq(p(a2.scheduledToDate)),
      'booked and drafted to 30 April is exactly the schedule: nothing twice'
    );
    const batch2 = await c.write('request_batch_approval', {
      documents: [again.journalEntry.name, x2].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
    const b2 = await c.batchPage(batch2.batch.id);
    t.deepEqual(
      b2.items.map((i: Any) => i.fixedAssetWarnings ?? []),
      [[], []],
      'the batch requested again: no warning'
    );
  });

  test('W3: close', async () => {
    await fyo.close();
  });
}

{
  // Verifier fa3 interim 4, I2 (lead LEAD-ANSWER-v3b): two assets on one
  // account; each warning says to name the asset the draft is depreciation
  // for, never its own. Followed so, each month is booked once.
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let c: Awaited<ReturnType<typeof fa3Company>>;
  const line = (out: Any, code: string) =>
    ((out?.lines ?? []) as Any[]).find(
      (l) => l.asset === code || l.name === code
    );

  test('W4: two assets, one batch draft naming none (TS-V’s March): both warnings say whose, followed so nothing is booked twice', async (t) => {
    c = await fa3Company(fyo, 'fa3w4');
    await c.write('create_fixed_asset', {
      code: 'TS-V',
      name: 'Máy Mẫu V',
      inServiceDate: '2026-03-01',
      cost: '60000000',
      usefulLifeMonths: 60,
      assetAccount: '2111',
      accumulatedDepreciationAccount: '2141',
      depreciationExpenseAccount: '6422',
    });
    const first = await c.depreciation('2026-03');
    const march = first.journalEntry.name;
    const v1 = line(first, 'TS-V');
    const w1 = line(first, 'TS-W');
    t.deepEqual(
      [w1.amount, v1.amount],
      ['2000000.00', '1000000.00'],
      'March: TS-W 2,000,000, TS-V 1,000,000'
    );
    const x = await c.draft('2026-03-20', byHand('1000000'));
    const batch = await c.write('request_batch_approval', {
      documents: [march, x].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
    const b1 = await c.batchPage(batch.batch.id);
    const uns = b1.items
      .find((i: Any) => i.name === march)
      .fixedAssetWarnings.filter(
        (w: Any) => w.code === 'UNLINKED_DEPRECIATION'
      );
    t.deepEqual(
      uns.map((w: Any) => w.asset).sort(),
      ['TS-V', 'TS-W'],
      'one warning per asset, each listing the same draft'
    );
    for (const w of uns)
      t.deepEqual(
        [tail(w.words.en, 'First check'), tail(w.words.vi, 'Trước hết')],
        [
          `${firstEn(
            w.asset
          )} reject the request; have this draft discarded (while it is open, it blocks matching); then ${IN_BATCH_EN}; then draft the month again, and request the batch again.`,
          `${firstVi(
            w.asset
          )} từ chối yêu cầu; cho hủy bản nháp này (khi bản nháp còn mở, không thể đối chiếu); sau đó ${IN_BATCH_VI}; rồi lập lại khấu hao tháng, và yêu cầu duyệt lại lô.`,
        ],
        `${w.asset}: the asset the draft is depreciation for, never "${w.asset}" by default, en and vi word for word`
      );
    // Followed: the batch rejected, March discarded, the draft corrected to
    // name TS-V (whose March it is) on both lines, March drafted again.
    await c.decidePage(batch.batch.id, 'reject');
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: march });
    await c.write('discard_draft', { schemaName: 'JournalEntry', name: x });
    const x2 = await c.draft('2026-03-20', byHand('1000000', 'TS-V'));
    const again = await c.depreciation('2026-03');
    const p = (v: string) => fyo.pesa(v);
    const w2 = line(again, 'TS-W');
    const v2 = line(again, 'TS-V');
    t.ok(
      w2 &&
        p(w2.bookedBefore).isZero() &&
        p(w2.amount).eq(p(w1.scheduledToDate)) &&
        (!v2 || (p(v2.bookedBefore).eq(p('1000000')) && p(v2.amount).isZero())),
      `TS-W drafted in full, TS-V nothing more: ${JSON.stringify([w2, v2])}`
    );
    const batch2 = await c.write('request_batch_approval', {
      documents: [again.journalEntry.name, x2].map((name) => ({
        schemaName: 'JournalEntry',
        name,
      })),
    });
    const b2 = await c.batchPage(batch2.batch.id);
    t.deepEqual(
      b2.items.map((i: Any) => i.fixedAssetWarnings ?? []),
      [[], []],
      'the batch requested again: no warning; each month booked once'
    );
  });

  test('W4: close', async () => {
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
