/**
 * Pacioli #114 round 2, item D (agent r183; contract
 * team/core-dev/contract-r96-114-einvoice-block.md, agreed in
 * team/agent-dev/answer-r96-114-einvoice-block.md): what an approver and an
 * agent see of a sales invoice's e-invoice block (content shape 6).
 *
 * - **Other companies, byte for byte.** With e-invoicing off, a Vietnamese
 *   company's approval (hashes, snapshots, every key of the view, the
 *   overview, the posting, the cancel) is as at master 41916a46, before the
 *   block; outside Vietnam, testEInvoiceGolden.spec.ts.
 * - **The block on the page, get_approval and the overview:** `einvoice`
 *   { signed, moved, status } on the approval's view, only for an
 *   e-invoicing invoice; the overview counts them (`einvoice.documents`).
 * - **Master data moved after the request** (no save of the draft needed:
 *   the approval reads it projected for posting): the view names the moved
 *   field (`einvoice.moved`, stale), and APPROVAL_STALE names it at the
 *   decision and at posting. A new request signs the new value.
 * - **The cancel at request time:** an issued (EINVOICE_ISSUED) or maybe
 *   issued (EINVOICE_PENDING) e-invoice: no cancel approval is asked.
 *
 * Synthetic names only (rule 9).
 */
import { createHash } from 'crypto';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import {
  approvalContent,
  contentHashOf,
  decideApproval,
  describeApproval,
  getApproval,
  listApprovalRecords,
} from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-einv-golden-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `golden-${++seq}`,
      agentId: 'golden-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result;
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  return null;
}
const view = async (id: string) => {
  const a = (await getApproval(fyo, id))!;
  const v: Any = await describeApproval(fyo, a);
  return {
    contentHash: a.contentHash,
    snapshot: a.snapshot,
    keys: Object.keys(v).sort(),
    overview: v.overview,
    effectiveStatus: v.effectiveStatus,
    current: v.current,
    posting: v.posting,
  };
};
test('e-invoicing off: the approval as at 41916a46, byte for byte (other companies)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: 'Golden Buyer', role: 'Customer' });
  {
    const p = await fyo.doc.getDoc('Party', 'Golden Buyer', {
      skipDocumentCache: true,
    });
    await p.setAndSync({
      defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
      taxId: '0312345670',
    } as never);
  }
  await run('create_item', {
    name: 'Golden Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  const si = (
    await run('create_draft_sales_invoice', {
      party: 'Golden Buyer',
      date: '2026-05-04',
      items: [
        {
          item: 'Golden Service',
          quantity: 2,
          rate: '1500000',
          tax: 'VAT-10-OUT',
        },
      ],
    })
  ).name as string;
  const out: Record<string, unknown> = { si };
  const ask = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: si,
  });
  out.pending = await view(ask.approval.id);
  await decideApproval(
    fyo,
    ask.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  out.approved = await view(ask.approval.id);
  await run('submit_document', { schemaName: 'SalesInvoice', name: si });
  out.posted = await view(ask.approval.id);
  const doc = await fyo.doc.getDoc('SalesInvoice', si, {
    skipDocumentCache: true,
  });
  out.cancelContentHash = contentHashOf(approvalContent(doc, 'cancel'));
  const c = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: si,
    action: 'cancel',
  });
  out.cancelPending = await view(c.approval.id);
  const record = JSON.stringify(out, null, 1);
  t.notOk(record.includes('einvoice'), 'no `einvoice` anywhere');
  t.equal(
    (out.pending as Any).contentHash,
    '5bfa4286f9369ca30364897e82e9983d8cbbb1388512ff82322b8d83557ade5a',
    'the content hash as at 41916a46'
  );
  t.equal(
    out.cancelContentHash,
    '657129c9ea39083950dbeb3e1f59e03bf3817e2d8a72ccaaafc6561c5d81c4ab',
    'the cancel’s content hash as at 41916a46'
  );
  t.equal(
    createHash('sha256').update(record).digest('hex'),
    '07ea60b8dd0409bd78eb5c96aeba9536db950b464e5cb875cf1406fcdf825392',
    'the whole record as at 41916a46: hashes, snapshots, view keys, overview, posting'
  );
});

/* ------------------------------------------------------------------ */
/* E-invoicing on                                                      */
/* ------------------------------------------------------------------ */

const SI = 'SalesInvoice';
const PARTY = 'Golden Buyer';
const CREDS = {
  username: '0109999998-ex',
  password: 'fake-pass-einvappr-0123',
};
const fake = new FakeEInvoiceProvider(CREDS);
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};
async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}
async function setParty(values: Record<string, unknown>) {
  const p = await fyo.doc.getDoc('Party', PARTY, { skipDocumentCache: true });
  await p.setAndSync(values as never);
}
const draft = async (date: string) =>
  (
    await run('create_draft_sales_invoice', {
      party: PARTY,
      date,
      items: [
        {
          item: 'Golden Service',
          quantity: 1,
          rate: '1000000',
          tax: 'VAT-10-OUT',
        },
      ],
    })
  ).name as string;
const ask = async (name: string, action?: 'cancel') =>
  (
    await run('request_approval', {
      schemaName: SI,
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;
const decide = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
const viewOf = async (id: string): Promise<Any> =>
  describeApproval(fyo, (await getApproval(fyo, id))!);
test('switch e-invoicing on (a fake provider, einvoiceFrom 2026-06-01)', async (t) => {
  await setSettings({
    einvoiceProvider: 'fake',
    einvoiceSeries: '1C26TAA',
    taxId: '0109999998',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-06-01',
  });
  t.pass('on');
});

let n1 = '';
let a1 = '';
test('the block on the view, get_approval and the overview', async (t) => {
  n1 = await draft('2026-06-02');
  a1 = await ask(n1);
  const v = await viewOf(a1);
  t.deepEqual(
    v.einvoice.signed,
    {
      kind: 'original',
      template: '1',
      // core r113: the series with the invoice's year, and the symbol signed.
      series: 'C26TAA',
      symbol: '1C26TAA',
      seller: {
        name: 'Công ty TNHH Mẫu Thử',
        taxId: '0109999998',
        email: 'test@testmyfantasy.com',
      },
      buyer: { taxId: '0312345670', email: null },
      units: ['Unit'],
    },
    'einvoice.signed: the block as signed'
  );
  t.deepEqual(
    [v.einvoice.moved, v.einvoice.status, v.effectiveStatus],
    [[], null, 'pending'],
    'nothing moved, no e-invoice record yet, pending'
  );
  t.deepEqual(v.overview.einvoice, { documents: 1 }, 'the overview counts it');
  t.deepEqual(
    ((await invokeAgentTool(fyo, 'get_approval', { id: a1 })).result as Any)
      .einvoice,
    v.einvoice,
    'get_approval: the same'
  );
  t.deepEqual(
    v.snapshot.einvoice ?? v.snapshot.document?.einvoice,
    v.einvoice.signed,
    'the snapshot keeps the key `einvoice`'
  );
});

let a1b = '';
test('master data moved after the request: the view names it, the decision is APPROVAL_STALE naming it; a new request signs it', async (t) => {
  await setParty({ email: 'mua@example.vn' });
  const v = await viewOf(a1);
  t.deepEqual(
    [v.effectiveStatus, v.current, v.einvoice.moved],
    ['stale', false, ['einvoice.buyer.email']],
    'no save of the draft: the view reads stale and names the field'
  );
  const e = await refusal(decide(a1));
  t.deepEqual(
    [e?.code, e?.details?.einvoiceMoved],
    ['APPROVAL_STALE', ['einvoice.buyer.email']],
    `refused: ${e?.message}`
  );
  t.ok(
    String(e?.message).includes(
      'What its e-invoice prints moved: einvoice.buyer.email (the buyer’s email).'
    ) && String(e?.message).includes('Nothing was approved'),
    'the words name it'
  );
  t.equal((await getApproval(fyo, a1))!.status, 'pending', 'still pending');

  a1b = await ask(n1);
  const w = await viewOf(a1b);
  t.deepEqual(
    [w.einvoice.signed.buyer.email, w.einvoice.moved, w.effectiveStatus],
    ['mua@example.vn', [], 'pending'],
    'a new request signs the new email'
  );
  await decide(a1b);
  t.equal((await getApproval(fyo, a1b))!.status, 'approved', 'and is approved');
});

test('APPROVAL_STALE at posting names the moved field', async (t) => {
  await setSettings({ einvoiceSeries: '1C26TBB' });
  const g = await refusal(run('submit_document', { schemaName: SI, name: n1 }));
  t.deepEqual(
    [g?.code, g?.details?.einvoiceMoved],
    // core r113: the symbol moves with the series.
    ['APPROVAL_STALE', ['einvoice.series', 'einvoice.symbol']],
    `the gate: ${g?.message}`
  );
  t.ok(
    String(g?.message).includes(
      'einvoice.series (the e-invoice series (ký hiệu))'
    ),
    'its words name it'
  );
  t.equal(Number(await fyo.getValue(SI, n1, 'submitted')), 0, 'not posted');
  await setSettings({ einvoiceSeries: '1C26TAA' });
  await run('submit_document', { schemaName: SI, name: n1 });
  t.equal(Number(await fyo.getValue(SI, n1, 'submitted')), 1, 'back: posted');
});

test('the cancel at request time: issued or maybe issued is refused; refused by the provider is asked', async (t) => {
  await sweep(fyo);
  await runWorker(fyo, deps);
  const rec = (await issueOf(fyo, n1))!;
  t.equal(rec.status, 'issued', 'n1 issued through the fake');
  t.deepEqual(
    (await viewOf(a1b)).einvoice.status,
    {
      record: rec.name,
      status: 'issued',
      series: rec.series,
      number: rec.number,
    },
    'the view: the e-invoice’s status (unsigned)'
  );
  const before = (
    await listApprovalRecords(fyo, {
      schemaName: SI,
      name: n1,
      action: 'cancel',
    })
  ).length;
  const e = await refusal(ask(n1, 'cancel'));
  t.deepEqual(
    [
      e?.code,
      e?.details?.field,
      e?.details?.reason,
      e?.details?.einvoice?.status,
    ],
    ['BUSINESS_RULE_VIOLATION', 'name', 'EINVOICE_ISSUED', 'issued'],
    `issued: ${e?.message}`
  );
  for (const status of ['queued', 'sending', 'unknown']) {
    await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
      name: rec.name,
      status,
    });
    const p = await refusal(ask(n1, 'cancel'));
    t.deepEqual(
      [p?.code, p?.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'EINVOICE_PENDING'],
      `${status}: refused`
    );
  }
  t.equal(
    (
      await listApprovalRecords(fyo, {
        schemaName: SI,
        name: n1,
        action: 'cancel',
      })
    ).length,
    before,
    'no cancel approval was made'
  );
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec.name,
    status: 'refused',
  });
  const ok = await ask(n1, 'cancel');
  t.ok(ok, 'refused by the provider: the cancel is asked');
  t.equal(
    contentHashOf(
      approvalContent(
        await fyo.doc.getDoc(SI, n1, { skipDocumentCache: true }),
        'cancel'
      )
    ),
    (await getApproval(fyo, ok))!.contentHash,
    'it signs the cancel as usual'
  );
});

// r184 (verify r138 S3-1): the batch paths name the moved block too.
test('a batch: decideBatch and submit_batch name the moved e-invoice block', async (t) => {
  const n = await draft('2026-06-04');
  const batchOf = async () =>
    (
      await run('request_batch_approval', {
        documents: [{ schemaName: SI, name: n }],
      })
    ).batch.id as string;
  const approveBatch = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
  const b1 = await batchOf();
  await setParty({ email: 'mua2@example.vn' });
  const e = await refusal(approveBatch(b1));
  t.deepEqual(
    [e?.code, e?.details?.notCurrent?.[0]?.einvoiceMoved],
    ['APPROVAL_STALE', ['einvoice.buyer.email']],
    `decideBatch: ${e?.message}`
  );
  t.ok(
    String(e?.message).includes(
      `${SI} ${n}: changed (what its e-invoice prints moved: einvoice.buyer.email (the buyer’s email))`
    ),
    'its words name it'
  );

  // b1 rejected: the gate names a document's first stale batch, whichever
  // is submitted (as before r184).
  await decideBatch(
    fyo,
    b1,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'stale',
    },
    TOKEN
  );
  const b2 = await batchOf();
  await approveBatch(b2);
  await setSettings({ einvoiceSeries: '1C26TCC' });
  const out = await run('submit_batch', { batchId: b2 });
  const st = out.stoppedAt;
  t.deepEqual(
    [st?.code, st?.details?.einvoiceMoved],
    // core r113: the symbol moves with the series.
    ['APPROVAL_STALE', ['einvoice.series', 'einvoice.symbol']],
    `submit_batch: ${st?.error}`
  );
  t.ok(
    String(st?.error).includes(
      'What its e-invoice prints moved since: einvoice.series'
    ) && !String(st?.error).includes('Likely cause'),
    'the cause is the moved block, not the batch order'
  );
  t.equal(Number(await fyo.getValue(SI, n, 'submitted')), 0, 'not posted');
  await setSettings({ einvoiceSeries: '1C26TAA' });
  await run('submit_batch', { batchId: b2 });
  t.equal(Number(await fyo.getValue(SI, n, 'submitted')), 1, 'back: posted');
});

// agent r185 (verify r139 S4): with an older batch still pending, the gate's
// words under submit_batch name the batch being submitted, and only what
// moved since it was signed.
test('submit_batch names the batch being submitted, not an older pending one', async (t) => {
  const n = await draft('2026-06-05');
  const batchOf = async () =>
    (
      await run('request_batch_approval', {
        documents: [{ schemaName: SI, name: n }],
      })
    ).batch.id as string;
  const b1 = await batchOf(); // left pending, never decided
  await setParty({ email: 'mua3@example.vn' }); // b1 is stale from here
  const b2 = await batchOf();
  await decideBatch(
    fyo,
    b2,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await setSettings({ einvoiceSeries: '1C26TDD' });
  const out = await run('submit_batch', { batchId: b2 });
  const st = out.stoppedAt;
  t.deepEqual(
    [st?.code, st?.details?.einvoiceMoved],
    // core r113: the symbol moves with the series.
    ['APPROVAL_STALE', ['einvoice.series', 'einvoice.symbol']],
    `only what moved since b2 was signed: ${st?.error}`
  );
  t.ok(
    String(st?.error).includes(b2) && !String(st?.error).includes(b1),
    `it names ${b2}, the batch submitted, not the older ${b1}`
  );
  t.equal(Number(await fyo.getValue(SI, n, 'submitted')), 0, 'not posted');
  await setSettings({ einvoiceSeries: '1C26TAA' });
  await run('submit_batch', { batchId: b2 });
  t.equal(Number(await fyo.getValue(SI, n, 'submitted')), 1, 'back: posted');
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
