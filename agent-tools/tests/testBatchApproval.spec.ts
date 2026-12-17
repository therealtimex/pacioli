/**
 * Batch approval (Spike 04 / WP2.1): one approver decision covers many
 * drafts; the posting gate allows each draft only through its own,
 * unconsumed item of an approved, verified batch.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { PostingRequest } from 'models/posting/gate';
import { contentHashOf, decideApproval, postingContent } from '../approvals';
import * as approvalsModule from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import {
  batchHashOf,
  getBatchItems,
  ledgerEffectOf,
  STOCK_NOT_ITEMISED,
  summarizeBatch,
} from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-batch-0123456789';
const AGENT_TOKEN = 'test-agent-token-batch-0123456789ab';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'batch-agent', reason: 'batch test' };
let seq = 0;
const k = (label: string) => `batch-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

function decide(
  id: string,
  decision: 'approve' | 'reject',
  authorization = `Bearer ${APPROVER_TOKEN}`
) {
  return handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision,
        approverId: 'human-1',
        approverKind: 'human',
        reason: `${decision} in test`,
      },
      headers: { authorization },
    },
    { getFyo: () => fyo }
  );
}

let expense = '';
async function draftJE(date: string, amount: string, remark: string) {
  if (!expense) {
    const leaf = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[];
    expense = leaf[0].name;
  }
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts: [
      { account: expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  return je.name as string;
}

const ledgerCount = () => fyo.db.count('AccountingLedgerEntry');
const refs = (names: string[]) =>
  names.map((name) => ({ schemaName: 'JournalEntry', name }));

test('batch: request, summary, approve on the approver surface only, submit_batch', async (t) => {
  const names = [
    await draftJE('2026-01-03', '100.50', 'fee a'),
    await draftJE('2026-01-01', '200.25', 'fee b'),
    await draftJE('2026-01-31', '0.25', 'fee c'),
  ];
  const ledgerBefore = await ledgerCount();

  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs(names),
  });
  const batch = req.batch;
  t.match(batch.id, /^APB-\d{4}$/, 'batch id');
  t.equal(batch.status, 'pending');
  t.equal(batch.documents, 3);
  t.equal(req.alreadyRequested, false);
  t.deepEqual(batch.summary.bySchema, { JournalEntry: 3 }, 'counts by type');
  t.deepEqual(
    batch.summary.dateRange,
    { from: '2026-01-01', to: '2026-01-31' },
    'date range'
  );
  t.deepEqual(
    batch.summary.accounts,
    [
      { account: 'Cash', debit: '0.00', credit: '301.00' },
      { account: expense, debit: '301.00', credit: '0.00' },
    ].sort((a, b) => a.account.localeCompare(b.account)),
    'debit and credit per account'
  );
  t.deepEqual(batch.summary.totals, { debit: '301.00', credit: '301.00' });
  const items = await getBatchItems(fyo, batch.id);
  t.equal(
    batch.batchHash,
    batchHashOf(items),
    'batch hash = hash of the ordered items'
  );
  t.deepEqual(
    items.map((i) => i.name),
    names,
    'items keep the requested order'
  );

  const again = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs(names),
  });
  t.equal(again.batch.id, batch.id, 'the same drafts again → the open batch');
  t.equal(again.alreadyRequested, true);

  // Pending: the gate refuses and names the batch.
  const pending = await fails('submit_document', {
    idempotencyKey: k('sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: names[0],
  });
  t.equal(pending.code, 'APPROVAL_PENDING');
  t.ok(pending.message.includes(batch.id), 'refusal names the pending batch');
  const early = await fails('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: batch.id,
  });
  t.equal(
    early.code,
    'APPROVAL_PENDING',
    'submit_batch refuses a pending batch'
  );

  // Only the approver decides.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  t.equal(
    (await decide(batch.id, 'approve', `Bearer ${AGENT_TOKEN}`)).status,
    403,
    'agent token → 403'
  );
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.equal(
    (await decide(batch.id, 'approve', 'Bearer wrong-token-wrong-token-wrong'))
      .status,
    401,
    'wrong token → 401'
  );
  t.equal(
    (await fyo.db.get('AgentApprovalBatch', batch.id)).status,
    'pending',
    'refused calls decided nothing'
  );
  t.equal(await ledgerCount(), ledgerBefore, 'nothing posted');

  const shown = await handleApprovalsRequest(
    {
      method: 'GET',
      id: batch.id,
      query: { items: '1' },
      body: null,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const shownBatch = (shown.payload as any).batch;
  t.equal(
    shownBatch.batchHash,
    batch.batchHash,
    'approver sees the batch hash'
  );
  t.equal(shownBatch.items.length, 3, 'and every document');
  t.deepEqual(shownBatch.notCurrent, [], 'all drafts current');

  const ok = await decide(batch.id, 'approve');
  t.equal(ok.status, 200);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t.equal(
    (ok.payload as any).batch.decision.signatureValid,
    true,
    'decision signed'
  );
  t.equal(
    (await decide(batch.id, 'approve')).status,
    200,
    'same decision again is a no-op'
  );
  t.equal(
    (await decide(batch.id, 'reject')).status,
    409,
    'a decision cannot be flipped'
  );

  // Post in two calls: limit, then the rest.
  const first = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: batch.id,
    limit: 1,
  });
  t.equal(first.posted, 1);
  t.equal(first.remaining, 2);
  t.equal(first.complete, false);
  t.equal(first.documents[0].name, names[0], 'posted in the requested order');
  const rest = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: batch.id,
  });
  t.equal(rest.posted, 2);
  t.equal(rest.alreadyPosted, 1, 'the first call’s document is skipped');
  t.equal(rest.complete, true);
  t.equal(rest.stoppedAt, null);
  t.equal(
    await ledgerCount(),
    ledgerBefore + 6,
    'three entries, two rows each'
  );
  const done = await run('get_batch_approval', { id: batch.id });
  t.equal(done.effectiveStatus, 'posted');
  t.equal(done.posted, 3);

  const replay = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: batch.id,
  });
  t.equal(replay.posted, 0, 're-running posts nothing');
  t.equal(replay.alreadyPosted, 3);
  t.equal(await ledgerCount(), ledgerBefore + 6, 'ledger unchanged');

  // A consumed item allows nothing more: ask the gate directly.
  const je = await fyo.doc.getDoc('JournalEntry', names[0], {
    skipDocumentCache: true,
  });
  const content = postingContent(je);
  const decision = await approvalsPostingGate.check(
    {
      action: 'submit',
      schemaName: 'JournalEntry',
      name: names[0],
      doc: je,
      content,
      contentHash: contentHashOf(content),
      derivedFrom: null,
    } as unknown as PostingRequest,
    fyo
  );
  t.equal(decision.allow, false, 'a consumed batch item is not reused');
});

test('batch: an edited draft makes approval stale; submit_batch stops at it', async (t) => {
  const a = await draftJE('2026-02-01', '10.00', 'a');
  const b = await draftJE('2026-02-02', '20.00', 'b');
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([a, b]),
  });

  // Edited before the decision: approving is refused, nothing approved.
  const doc = await fyo.doc.getDoc('JournalEntry', b, {
    skipDocumentCache: true,
  });
  await doc.set('userRemark', 'b edited');
  await doc.sync();
  const stale = await decide(req.batch.id, 'approve');
  t.equal(stale.status, 409);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t.equal((stale.payload as any).code, 'APPROVAL_STALE');
  t.equal(
    (await fyo.db.get('AgentApprovalBatch', req.batch.id)).status,
    'pending',
    'not approved'
  );

  // A new batch for the current content; then edit after approval.
  const req2 = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([a, b]),
  });
  t.notEqual(req2.batch.id, req.batch.id, 'changed content → a new batch');
  t.equal((await decide(req2.batch.id, 'approve')).status, 200);
  const doc2 = await fyo.doc.getDoc('JournalEntry', b, {
    skipDocumentCache: true,
  });
  await doc2.set('userRemark', 'b edited again');
  await doc2.sync();

  const ledgerBefore = await ledgerCount();
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req2.batch.id,
  });
  t.equal(out.posted, 1, 'the unchanged draft posts');
  t.equal(out.complete, false);
  t.equal(out.stoppedAt.name, b, 'stops at the edited draft');
  t.equal(
    out.stoppedAt.code,
    'APPROVAL_STALE',
    'refused as stale, naming the batch'
  );
  t.ok(out.stoppedAt.error.includes(req2.batch.id));
  t.equal(
    await ledgerCount(),
    ledgerBefore + 2,
    'only the unchanged draft posted'
  );
  t.equal(
    (await fyo.db.get('JournalEntry', b, ['submitted'])).submitted,
    false,
    'edited draft stays a draft'
  );
});

test('batch list: a pending batch says whether its drafts are current, as the detail does', async (t) => {
  const get = async (query: Record<string, string>, id?: string) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (
      await handleApprovalsRequest(
        {
          method: 'GET',
          ...(id ? { id } : {}),
          query,
          body: null,
          headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
        },
        { getFyo: () => fyo }
      )
    ).payload as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const listed = async (id: string): Promise<any> =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (await get({ kind: 'batch' })).batches.find((b: any) => b.id === id);
  const both = async (id: string) => {
    const l = await listed(id);
    const d = (await get({}, id)).batch;
    return {
      list: [l.effectiveStatus, l.notCurrent],
      detail: [d.effectiveStatus, d.notCurrent],
    };
  };
  const edit = async (name: string, remark: string) => {
    const doc = await fyo.doc.getDoc('JournalEntry', name, {
      skipDocumentCache: true,
    });
    await doc.set('userRemark', remark);
    await doc.sync();
  };

  const a = await draftJE('2026-04-01', '11.00', 'list a');
  const b = await draftJE('2026-04-02', '22.00', 'list b');
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([a, b]),
  });
  const id = req.batch.id as string;
  t.ok(
    (await getBatchItems(fyo, id)).every((i) =>
      /^[0-9a-f]{64}$/.test(i.sourceHash ?? '')
    ),
    'each item stores the hash of its draft rows'
  );
  const current = ['pending', []];
  t.deepEqual(
    await both(id),
    { list: current, detail: current },
    'just requested: current'
  );

  // The list re-projects only a draft whose saved rows changed (verifier
  // r10 note 2): count re-projections of this batch's drafts during a list.
  const projected = async () => {
    const original = approvalsModule.loadProjected;
    let n = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (approvalsModule as any).loadProjected = (
      ...args: Parameters<typeof original>
    ) => {
      if (args[2] === a || args[2] === b) n++;
      return original(...args);
    };
    try {
      await listed(id);
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (approvalsModule as any).loadProjected = original;
    }
    return n;
  };
  t.equal(
    await projected(),
    0,
    'unchanged: the list re-projects neither draft'
  );

  await edit(b, 'list b edited');
  t.equal(
    await projected(),
    1,
    'one draft edited: the list re-projects it only'
  );
  const changed = [
    'stale',
    [{ schemaName: 'JournalEntry', name: b, status: 'changed' }],
  ];
  t.deepEqual(
    await both(id),
    { list: changed, detail: changed },
    'a draft edited: stale in the list too'
  );

  await edit(b, 'list b');
  t.deepEqual(
    await both(id),
    { list: current, detail: current },
    'the edit undone: current again'
  );

  const same = await fyo.doc.getDoc('JournalEntry', a, {
    skipDocumentCache: true,
  });
  await same.sync();
  t.deepEqual(
    await both(id),
    { list: current, detail: current },
    'a save that changes nothing: current'
  );

  // An item from before the row hash: the list checks it in full.
  const [first] = await getBatchItems(fyo, id);
  await fyo.db.update('AgentApprovalBatchItem', {
    name: first.id,
    sourceHash: null,
  });
  await edit(a, 'list a edited');
  const older = [
    'stale',
    [{ schemaName: 'JournalEntry', name: a, status: 'changed' }],
  ];
  t.deepEqual(
    await both(id),
    { list: older, detail: older },
    'an older item, edited: stale'
  );
  await edit(a, 'list a');

  await fyo.db.delete('JournalEntry', b);
  const gone = [
    'stale',
    [{ schemaName: 'JournalEntry', name: b, status: 'missing' }],
  ];
  t.deepEqual(
    await both(id),
    { list: gone, detail: gone },
    'a draft deleted: stale, missing'
  );

  // Decided batches carry no check, in the list as in the detail.
  const c = await draftJE('2026-04-03', '33.00', 'list c');
  const decided = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([c]),
  });
  await decide(decided.batch.id, 'reject');
  const r = await listed(decided.batch.id);
  t.deepEqual(
    [r.effectiveStatus, 'notCurrent' in r],
    ['rejected', false],
    'a rejected batch: no check'
  );
});

test('batch: rows written outside the approver surface do not verify', async (t) => {
  const a = await draftJE('2026-03-01', '5.00', 'forge a');
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([a]),
  });

  // Forged decision: status approved without a signature.
  await fyo.db.update('AgentApprovalBatch', {
    name: req.batch.id,
    status: 'approved',
    decidedAt: new Date().toISOString(),
  });
  const forged = await fails('submit_document', {
    idempotencyKey: k('sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: a,
  });
  t.equal(forged.code, 'APPROVAL_INVALID', 'unsigned "approved" batch refused');

  // A properly approved batch, then a document slipped in as an extra item.
  const b = await draftJE('2026-03-02', '6.00', 'forge b');
  const c = await draftJE('2026-03-03', '7.00', 'forge c');
  const req2 = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([b]),
  });
  t.equal((await decide(req2.batch.id, 'approve')).status, 200);
  const cdoc = await fyo.doc.getDoc('JournalEntry', c, {
    skipDocumentCache: true,
  });
  const content = postingContent(cdoc);
  await fyo.db.insert('AgentApprovalBatchItem', {
    name: `${req2.batch.id}-00002`,
    batch: req2.batch.id,
    position: 2,
    referenceType: 'JournalEntry',
    referenceName: c,
    contentHash: contentHashOf(content),
    snapshot: JSON.stringify(content),
    created: new Date().toISOString(),
    modified: new Date().toISOString(),
    createdBy: 'forger',
    modifiedBy: 'forger',
  });
  const slipped = await fails('submit_document', {
    idempotencyKey: k('sub'),
    ...who,
    schemaName: 'JournalEntry',
    name: c,
  });
  t.equal(
    slipped.code,
    'APPROVAL_INVALID',
    'an item added after the decision breaks the batch'
  );
  const blocked = await fails('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req2.batch.id,
  });
  t.equal(blocked.code, 'APPROVAL_INVALID', 'and the whole batch is refused');
  t.ok(
    /more than the 1 it was requested with/.test(blocked.message) &&
      !/interrupted/.test(blocked.message),
    `an extra item is reported as tampering, not as an interrupted request: ${blocked.message}`
  );
  t.equal(
    (await fyo.db.get('JournalEntry', b, ['submitted'])).submitted,
    false,
    'nothing posted from it'
  );
});

test('batch: validation', async (t) => {
  const a = await draftJE('2026-04-01', '1.00', 'v');
  const dup = await fails('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs([a, a]),
  });
  t.equal(dup.code, 'VALIDATION_ERROR', 'a document listed twice');
  const missing = await fails('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: refs(['JV-9999']),
  });
  t.equal(missing.code, 'NOT_FOUND');
  const empty = await fails('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [],
  });
  t.equal(empty.code, 'VALIDATION_ERROR');
});

test('batch: summary from snapshots (pure)', (t) => {
  const inv = {
    schemaName: 'SalesInvoice',
    date: '2026-05-01',
    account: 'Debtors',
    grandTotal: '110.00',
    items: [{ account: 'Sales', amount: '100.00' }],
    taxes: [{ account: 'Output VAT', amount: '10.00' }],
  };
  t.deepEqual(
    ledgerEffectOf(inv).lines.map(([a, v]) => [a, String(v)]),
    [
      ['Debtors', String(110n * 10n ** 12n)],
      ['Sales', String(-100n * 10n ** 12n)],
      ['Output VAT', String(-10n * 10n ** 12n)],
    ]
  );
  const ret = {
    ...inv,
    grandTotal: '-110.00',
    items: [{ account: 'Sales', amount: '-100.00' }],
    taxes: [{ account: 'Output VAT', amount: '-10.00' }],
  };
  const sum = summarizeBatch(
    [inv, ret].map((snapshot, i) => ({
      id: `APB-0001-0000${i + 1}`,
      batch: 'APB-0001',
      position: i + 1,
      schemaName: 'SalesInvoice',
      name: `S${i}`,
      contentHash: '',
      snapshot,
      sourceHash: null,
      consumedAt: null,
      consumedBy: null,
      consumedByKey: null,
    }))
  );
  t.deepEqual(
    sum.accounts.find((a) => a.account === 'Debtors'),
    { account: 'Debtors', debit: '110.00', credit: '110.00' },
    'a return lands on the other side'
  );
  t.equal(sum.totals.debit, sum.totals.credit, 'balanced');
  t.end();
});

// #18 (agent-dev's review of 4a066538): stock content from before it signed
// `posting` (core-dev-2 r20) names items and locations, not accounts. The
// summary shows no account lines for it, says why (partial), and neither
// claims nor denies that the batch balances. Snapshots shaped as the core's
// stock content without `posting` (models/posting/postingContent.ts).
test('batch: stock content without posting is not itemised; balanced is neither claimed nor denied', (t) => {
  const stock = [
    {
      schemaName: 'PurchaseReceipt',
      name: 'PREC-1001',
      party: 'Stock Supplier',
      date: '2026-03-02',
      items: [
        {
          item: 'Valve',
          location: 'Main Store',
          quantity: '10',
          rate: '30.00',
          amount: '300.00',
        },
      ],
      grandTotal: '300.00',
    },
    {
      schemaName: 'StockMovement',
      name: 'SMOV-1001',
      movementType: 'MaterialReceipt',
      date: '2026-03-03',
      items: [
        {
          item: 'Valve',
          fromLocation: null,
          toLocation: 'Back Store',
          quantity: '3',
          rate: '30.00',
          amount: '90.00',
        },
      ],
      amount: '90.00',
    },
    {
      schemaName: 'Shipment',
      name: 'SHPM-1001',
      party: 'Stock Customer',
      date: '2026-03-04',
      items: [
        {
          item: 'Valve',
          location: 'Main Store',
          quantity: '4',
          rate: '40.00',
          amount: '160.00',
        },
      ],
      grandTotal: '160.00',
    },
  ];
  const asItems = (snapshots: Record<string, unknown>[]) =>
    snapshots.map((snapshot, i) => ({
      id: `APB-0009-0000${i + 1}`,
      batch: 'APB-0009',
      position: i + 1,
      schemaName: String(snapshot.schemaName),
      name: String(snapshot.name),
      contentHash: '',
      snapshot,
      sourceHash: null,
      consumedAt: null,
      consumedBy: null,
      consumedByKey: null,
    }));
  for (const s of stock) {
    const effect = ledgerEffectOf(s);
    t.deepEqual(
      [effect.lines, effect.partial, effect.itemised],
      [[], STOCK_NOT_ITEMISED, false],
      `${String(s.schemaName)}: no account lines, partial, not itemised`
    );
  }
  const sum = summarizeBatch(asItems(stock));
  t.deepEqual(
    [sum.accounts, sum.totals, sum.balanced, sum.bySchema],
    [
      [],
      { debit: '0.00', credit: '0.00' },
      null,
      { PurchaseReceipt: 1, StockMovement: 1, Shipment: 1 },
    ],
    'three stock documents: no "undefined" account, no totals, balanced null'
  );
  t.deepEqual(
    sum.partial.map((p) => [
      p.schemaName,
      p.name,
      p.note === STOCK_NOT_ITEMISED,
    ]),
    [
      ['PurchaseReceipt', 'PREC-1001', true],
      ['StockMovement', 'SMOV-1001', true],
      ['Shipment', 'SHPM-1001', true],
    ],
    'each says why it is not itemised'
  );
  t.deepEqual(
    sum.dateRange,
    { from: '2026-03-02', to: '2026-03-04' },
    'the date range still counts them'
  );

  const invoice = {
    schemaName: 'SalesInvoice',
    name: 'SINV-1001',
    date: '2026-03-05',
    account: 'Debtors',
    grandTotal: '110.00',
    items: [{ account: 'Sales', amount: '100.00' }],
    taxes: [{ account: 'Output VAT', amount: '10.00' }],
  };
  const mixed = summarizeBatch(asItems([invoice, stock[2]]));
  t.deepEqual(
    [
      mixed.accounts.map((a) => a.account),
      mixed.totals,
      mixed.balanced,
      mixed.partial.length,
    ],
    [
      ['Debtors', 'Output VAT', 'Sales'],
      { debit: '110.00', credit: '110.00' },
      null,
      1,
    ],
    "an invoice and a shipment: the invoice's lines only, balanced null, one partial"
  );
  t.equal(
    summarizeBatch(asItems([invoice])).balanced,
    true,
    'an invoice alone: balanced true, as before'
  );
  t.end();
});

// #18 (lead's agent-task team-b43e2214): stock content signs `posting`, the
// accounts and amounts it will post, so the summary itemises stock again and
// `balanced` is true or false.
test('batch: stock content with posting is itemised like a journal entry', (t) => {
  const asItems = (snapshots: Record<string, unknown>[]) =>
    snapshots.map((snapshot, i) => ({
      id: `APB-0010-0000${i + 1}`,
      batch: 'APB-0010',
      position: i + 1,
      schemaName: String(snapshot.schemaName),
      name: String(snapshot.name),
      contentHash: '',
      snapshot,
      sourceHash: null,
      consumedAt: null,
      consumedBy: null,
      consumedByKey: null,
    }));
  const receipt = {
    schemaName: 'PurchaseReceipt',
    name: 'PREC-2001',
    party: 'Stock Supplier',
    date: '2026-03-02',
    items: [
      {
        item: 'Valve',
        location: 'Main Store',
        quantity: '10',
        rate: '30.00',
        amount: '300.00',
      },
    ],
    grandTotal: '300.00',
    posting: [
      { account: 'Stock In Hand', debit: '300.00', credit: '0.00' },
      {
        account: 'Stock Received But Not Billed',
        debit: '0.00',
        credit: '300.00',
      },
    ],
  };
  const shipment = {
    schemaName: 'Shipment',
    name: 'SHPM-2001',
    party: 'Stock Customer',
    date: '2026-03-04',
    items: [
      {
        item: 'Valve',
        location: 'Main Store',
        quantity: '4',
        rate: '40.00',
        amount: '160.00',
      },
    ],
    grandTotal: '160.00',
    posting: [
      { account: 'Cost of Goods Sold', debit: '120.00', credit: '0.00' },
      { account: 'Stock In Hand', debit: '0.00', credit: '120.00' },
    ],
  };
  const transfer = {
    schemaName: 'StockMovement',
    name: 'SMOV-2001',
    movementType: 'MaterialTransfer',
    date: '2026-03-05',
    items: [],
    amount: '0.00',
    posting: [],
  };
  const invoice = {
    schemaName: 'SalesInvoice',
    name: 'SINV-2001',
    date: '2026-03-04',
    account: 'Debtors',
    grandTotal: '160.00',
    items: [{ account: 'Sales', amount: '160.00' }],
    taxes: [],
  };
  t.deepEqual(
    ledgerEffectOf(shipment).lines.map(([a, v]) => [a, String(v)]),
    [
      ['Cost of Goods Sold', String(120n * 10n ** 12n)],
      ['Stock In Hand', String(-120n * 10n ** 12n)],
    ],
    "a shipment's posting lines, signed"
  );
  t.deepEqual(
    [ledgerEffectOf(transfer).lines, ledgerEffectOf(transfer).itemised],
    [[], true],
    'a transfer posts nothing, and says so: itemised, no lines'
  );
  const sum = summarizeBatch(asItems([receipt, shipment, transfer, invoice]));
  t.deepEqual(
    [sum.accounts, sum.totals, sum.balanced, sum.partial],
    [
      [
        { account: 'Cost of Goods Sold', debit: '120.00', credit: '0.00' },
        { account: 'Debtors', debit: '160.00', credit: '0.00' },
        { account: 'Sales', debit: '0.00', credit: '160.00' },
        { account: 'Stock In Hand', debit: '300.00', credit: '120.00' },
        {
          account: 'Stock Received But Not Billed',
          debit: '0.00',
          credit: '300.00',
        },
      ],
      { debit: '580.00', credit: '580.00' },
      true,
      [],
    ],
    'a receipt, a shipment, a transfer and an invoice: every line, balanced true'
  );
  const lopsided = {
    ...shipment,
    name: 'SHPM-2002',
    posting: [
      { account: 'Cost of Goods Sold', debit: '120.00', credit: '0.00' },
    ],
  };
  t.equal(
    summarizeBatch(asItems([lopsided])).balanced,
    false,
    'a posting that does not balance: balanced false'
  );
  const old = { ...shipment, name: 'SHPM-2003' } as Record<string, unknown>;
  delete old.posting;
  t.equal(
    summarizeBatch(asItems([receipt, old])).balanced,
    null,
    'with content from before posting was signed: null, as before'
  );
  t.end();
});

// Spike 06 core-task r2: the core re-checks a payment's references at
// submit. Two payments drafted for one invoice in one batch are refused at
// the request (task lp1). When an invoice is paid outside the batch after its
// approval, its payment in the batch is refused by the core, so submit_batch
// stops at it as documented: what came before stays posted,
// nothing after it posts, the refused draft stays a draft and its item is not
// consumed, and calling again stops at the same draft.
test('batch: a payment whose invoice was paid after the approval stops it', async (t) => {
  await fyo.doc
    .getNewDoc('Party', { name: 'Batch Customer', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Batch Service',
      rate: fyo.pesa(500),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
    })
    .sync();
  const draftInvoice = async () => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Batch Customer',
      account: 'Debtors',
      date: '2026-03-02',
      items: [{ item: 'Batch Service', rate: fyo.pesa(500), quantity: 1 }],
    });
    await doc.sync();
    return doc;
  };
  const postOne = async (schemaName: string, name: string) => {
    const one = await run('request_approval', {
      idempotencyKey: k('one'),
      ...who,
      schemaName,
      name,
    });
    await decideApproval(
      fyo,
      one.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await run('submit_document', {
      idempotencyKey: k('post'),
      ...who,
      schemaName,
      name,
    });
  };
  const inv = await draftInvoice();
  const other = await draftInvoice();
  await postOne('SalesInvoice', other.name!);
  const draftPayment = async (invoice: string) => {
    const p = fyo.doc.getNewDoc('Payment', {
      party: 'Batch Customer',
      paymentType: 'Receive',
      date: '2026-03-03',
      account: 'Debtors',
      paymentAccount: 'Cash',
      paymentMethod: 'Cash',
      amount: fyo.pesa(500),
      for: [
        {
          referenceType: 'SalesInvoice',
          referenceName: invoice,
          amount: fyo.pesa(500),
        },
      ],
    });
    await p.sync();
    return p.name as string;
  };
  const p1 = await draftPayment(inv.name!);
  const twice = await draftPayment(inv.name!);
  const p2 = await draftPayment(other.name!);
  const outside = await draftPayment(other.name!);
  const je = await draftJE('2026-03-04', '5.00', 'after the payments');

  const refused = await fails('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [
      { schemaName: 'SalesInvoice', name: inv.name },
      { schemaName: 'Payment', name: p1 },
      { schemaName: 'Payment', name: twice },
    ],
  });
  t.ok(
    String(refused.message).includes(twice),
    `paid twice in one batch: ${String(refused.message)}`
  );

  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [
      { schemaName: 'SalesInvoice', name: inv.name },
      { schemaName: 'Payment', name: p1 },
      { schemaName: 'Payment', name: p2 },
      { schemaName: 'JournalEntry', name: je },
    ],
  });
  t.equal((await decide(req.batch.id, 'approve')).status, 200, 'approved');
  await postOne('Payment', outside);

  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(out.posted, 2, 'the invoice and the first payment post');
  t.equal(out.complete, false);
  t.equal(out.stoppedAt.name, p2, 'stops at the second payment');
  t.equal(
    out.stoppedAt.details.coreCode,
    'PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING',
    `refused by the core: ${String(out.stoppedAt.code)}`
  );
  const state = async (schemaName: string, name: string) =>
    (await fyo.db.get(schemaName, name, ['submitted'])).submitted;
  t.deepEqual(
    [
      await state('SalesInvoice', inv.name!),
      await state('Payment', p1),
      await state('Payment', p2),
      await state('JournalEntry', je),
    ],
    [true, true, false, false],
    'before it posted; it and what follows are drafts'
  );
  const [paid] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['outstandingAmount'],
    filters: { name: other.name! },
  })) as { outstandingAmount: string }[];
  t.ok(
    fyo.pesa(paid.outstandingAmount).isZero(),
    'the invoice is paid once, not negative'
  );
  const items = await getBatchItems(fyo, req.batch.id);
  t.deepEqual(
    items.map((i) => !!i.consumedAt),
    [true, true, false, false],
    'the refused payment did not use its item'
  );

  const again = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.deepEqual(
    [again.posted, again.stoppedAt.name],
    [0, p2],
    'calling again stops at the same payment'
  );
});

closeTestFyo(fyo, __filename);
