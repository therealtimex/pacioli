/**
 * Pacioli #114 round 6a-core (lead core-task r99; contract
 * team/tools-dev/contract-114-6a.md §1–§3 and §8's 6a-core row, with
 * core-dev's C1 and C2): a Vietnamese sales credit note against an invoice
 * whose e-invoice Pacioli issued.
 *
 * - **A. The block.** It signs an `adjusting` block whose `original` is the
 *   original's e-invoice as issued: the series, number and tax authority's
 *   code from its record, and the template and date from the original
 *   invoice. Every other credit note has no block, for one of
 *   `adjustingEInvoiceOf`'s reasons, and hashes as before.
 * - **B. The posting content hashes `original`.** A record edited under the
 *   core between approval and posting stales the approval.
 * - **C. The posting refusal.** A credit note whose original's e-invoice
 *   isn't issued yet (no record yet, queued, sending, unknown,
 *   awaiting-code: EINVOICE_PENDING) or was refused
 *   (EINVOICE_ORIGINAL_NOT_ISSUED) isn't posted, by any path: submit_document,
 *   submit_batch, or the core's own submit.
 * - **The credit note's own cancel** is refused while its adjusting record is
 *   issued or pending (round 2's check, which reads records by `invoice`).
 * - **E-invoicing off: an approval byte for byte as before 6a.**
 *
 * Synthetic names only (rule 9).
 */
import { createHash } from 'crypto';
import test from 'tape';
import { closeTestFyo, getTestFyo, TEST_RETURN_REASON } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import * as block from 'models/einvoice/einvoiceBlock';
import { postingContent } from 'models/posting/postingContent';
import {
  approvalContent,
  contentHashOf,
  decideApproval,
  describeApproval,
  getApproval,
} from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// The 6a exports, read loosely so this file fails as a test, not a compile
// error, before they exist.
const B = block as Any;

const TOKEN = 'test-approver-token-einv-adjusting-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ex',
  password: 'fake-pass-einvadjust-0123',
};
const fake = new FakeEInvoiceProvider(CREDS);
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

let seq = 0;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `einvadj-${++seq}`,
      agentId: 'einvadj-agent',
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
const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const SI = 'SalesInvoice';
async function approve(name: string, action?: 'cancel'): Promise<string> {
  const req = await run('request_approval', {
    schemaName: SI,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(fyo, req.approval.id, HUMAN, TOKEN);
  return req.approval.id as string;
}
const submit = (name: string) =>
  run('submit_document', { schemaName: SI, name });
const cancel = (name: string) =>
  run('cancel_document', { schemaName: SI, name });
const load = (name: string) =>
  fyo.doc.getDoc(SI, name, { skipDocumentCache: true });
const isPosted = async (name: string) =>
  Number(await fyo.getValue(SI, name, 'submitted')) === 1;
const stored = async (name: string): Promise<Any> =>
  (
    (await fyo.db.getAllRaw(SI, {
      fields: ['einvoiceSnapshot'],
      filters: { name },
    })) as Any[]
  )[0]?.einvoiceSnapshot ?? null;

const PARTY = 'Công ty Cổ phần Khách Điều Chỉnh';
const ITEM = 'Dịch vụ điều chỉnh mẫu';
const COMPANY = 'Công ty TNHH Mẫu Thử';

async function draft(date: string): Promise<string> {
  const d = await run('create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 2, rate: '1500000', tax: 'VAT-10-OUT' }],
  });
  return d.name as string;
}
async function posted(date: string): Promise<string> {
  const name = await draft(date);
  await approve(name);
  await submit(name);
  return name;
}
async function creditNote(invoice: string, date: string): Promise<string> {
  return (
    await run('create_draft_credit_note', { returnReason: 'Goods returned (test)', invoiceType: SI, invoice, date })
  ).name as string;
}
async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}
async function setIssue(invoice: string, values: Record<string, unknown>) {
  const rec = await issueOf(fyo, invoice);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec!.name,
    ...values,
  });
}
const check = async (name: string) =>
  B.adjustingEInvoiceOf(fyo, await load(name));

const SELLER = {
  name: COMPANY,
  taxId: '0109999999',
  email: 'ketoan@example.vn',
};
const BUYER = { taxId: '0312345678', email: null };

let offOriginal = '';
// Two more posted while off, after the golden record (it names no other).
let offB = '';
let offC = '';

test('setup: a customer with a tax code, a service, a print email', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: PARTY, role: 'Customer' });
  const p = await fyo.doc.getDoc('Party', PARTY, { skipDocumentCache: true });
  await p.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  } as never);
  await run('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  const ps = await fyo.doc.getDoc('PrintSettings', 'PrintSettings', {
    skipDocumentCache: true,
  });
  await ps.setAndSync({ email: 'ketoan@example.vn' } as never);
  t.pass('ready');
});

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

test("e-invoicing off: a credit note's approval byte for byte as before 6a", async (t) => {
  offOriginal = await posted('2026-03-20');
  const cn = await creditNote(offOriginal, '2026-03-25');
  // task rsn: a new note now states its reason, which is signed (so the
  // record below would move). Cleared here, the note is one stored before
  // the reason was asked for: its approval stays byte for byte as before.
  await fyo.db.update(SI, { name: cn, returnReason: null });
  fyo.doc.removeFromCache(SI, cn);
  const out: Record<string, unknown> = { cn };
  const ask = await run('request_approval', { schemaName: SI, name: cn });
  out.pending = await view(ask.approval.id);
  await decideApproval(fyo, ask.approval.id, HUMAN, TOKEN);
  out.approved = await view(ask.approval.id);
  await submit(cn);
  out.posted = await view(ask.approval.id);
  out.content = postingContent(await load(cn));
  out.cancelContentHash = contentHashOf(
    approvalContent(await load(cn), 'cancel')
  );
  const record = JSON.stringify(out, null, 1);
  t.notOk(record.includes('einvoice'), 'no `einvoice` anywhere');
  t.equal(await stored(cn), null, 'no snapshot stored');
  // Written at master 86696cad, before 6a-core.
  t.equal(
    createHash('sha256').update(record).digest('hex'),
    '01d145fcc94cb0122cb502776cde4222b7b0c1e3038bb748b2046b74b04889a6',
    'the whole record as at 86696cad: hashes, snapshots, view keys, overview, posting, content'
  );
  offB = await posted('2026-03-21');
  offC = await posted('2026-03-22');
});

test('switching e-invoicing on: a provider and einvoiceFrom', async (t) => {
  await setSettings({
    einvoiceProvider: 'fake',
    einvoiceSeries: '1C26TAA',
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-04-01',
  });
  t.ok(await block.einvoicingOf(fyo), 'on');
});

test('A: no block, and why: each of the reasons before the original', async (t) => {
  t.equal(typeof B.adjustingEInvoiceOf, 'function', 'adjustingEInvoiceOf');
  if (typeof B.adjustingEInvoiceOf !== 'function') return;
  const inv = await draft('2026-04-02');
  t.deepEqual(
    await check(inv),
    { issues: false, reason: 'not-a-credit-note' },
    'an invoice: not a credit note'
  );
  t.equal(
    block.issuesEInvoice(await load(inv), await block.einvoicingOf(fyo)),
    true,
    'issuesEInvoice: still the originals rule, sync'
  );
  const before = await creditNote(offB, '2026-03-28');
  t.deepEqual(
    await check(before),
    { issues: false, reason: 'before-einvoicing' },
    'dated before einvoiceFrom'
  );
  const till = fyo.doc.getNewDoc(SI, {
    party: PARTY,
    date: '2026-04-02',
    returnAgainst: offB,
    returnReason: TEST_RETURN_REASON,
    tillSession: 'TILL-SYNTH-1',
  });
  t.deepEqual(
    await B.adjustingEInvoiceOf(fyo, till),
    { issues: false, reason: 'till-sale' },
    'a till sale'
  );
  const own = fyo.doc.getNewDoc(SI, {
    party: PARTY,
    date: '2026-04-02',
    returnAgainst: offB,
    returnReason: TEST_RETURN_REASON,
    invoiceSeries: '1C26TXX',
    invoiceNumber: '0000042',
  });
  t.deepEqual(
    await B.adjustingEInvoiceOf(fyo, own),
    { issues: false, reason: 'issued-elsewhere' },
    'a series and number of its own'
  );
});

let notHere = '';
test('A: an original Pacioli never issued (posted while off): no block, posted as before', async (t) => {
  notHere = await creditNote(offC, '2026-04-03');
  t.deepEqual(
    await check(notHere),
    { issues: false, reason: 'original-not-issued-here' },
    'original-not-issued-here'
  );
  t.equal(await stored(notHere), null, 'no snapshot');
  await approve(notHere);
  await submit(notHere);
  t.ok(await isPosted(notHere), 'C allows it: posted');
  t.notOk(
    'einvoice' in postingContent(await load(notHere)),
    'no `einvoice` key: it hashes as before'
  );
});

let o1 = '';
let cn1 = '';
test('C1: an original posted, waiting for the sweep (no record yet): pending, refused', async (t) => {
  o1 = await posted('2026-04-06');
  t.equal(
    JSON.parse(await stored(o1)).kind,
    'original',
    'the original signed its block'
  );
  t.equal(await issueOf(fyo, o1), null, 'no record yet');
  cn1 = await creditNote(o1, '2026-04-08');
  t.deepEqual(
    await check(cn1),
    { issues: false, reason: 'original-pending' },
    'original-pending, no record'
  );
  t.equal(await stored(cn1), null, 'no snapshot: the formula returns null');
  // 6a-agent (agent r188, contract §7 D): refused at the request, so no
  // approval is asked for a posting that can't happen; the core's own
  // submit refuses it too.
  const e = await refusal(approve(cn1));
  t.deepEqual(
    [
      e?.code,
      e?.details?.field,
      e?.details?.reason,
      e?.details?.einvoice,
      e?.details?.invoice,
    ],
    ['BUSINESS_RULE_VIOLATION', 'returnAgainst', 'EINVOICE_PENDING', null, o1],
    `request_approval refused: ${e?.message}`
  );
  const core = await refusal((await load(cn1)).submit());
  t.deepEqual(
    [core?.constructor?.name, core?.code, core?.invoice, core?.einvoice],
    ['EInvoiceAdjustError', 'EINVOICE_PENDING', o1, null],
    `the core's submit refused: ${core?.message}`
  );
  t.ok(
    String(e?.message).includes(`Credit note ${cn1}`) &&
      String(e?.message).includes(o1) &&
      String(e?.message).includes("isn't sent to the provider yet") &&
      String(e?.message).includes('Nothing was posted.'),
    'the words name both documents and the wait'
  );
  t.notOk(await isPosted(cn1), 'not posted');
});

test('C: queued, sending, unknown, awaiting-code: pending; refused: not issued', async (t) => {
  await sweep(fyo);
  const rec = (await issueOf(fyo, o1))!;
  t.equal(rec.status, 'queued', 'the sweep queued the original');
  const words: Record<string, string> = {
    queued: 'is queued to be sent',
    sending: 'is being sent',
    unknown: "isn't known yet",
    'awaiting-code': "waiting for the tax authority's code",
  };
  for (const status of ['queued', 'sending', 'unknown', 'awaiting-code']) {
    // Awaiting the code, an e-invoice has its series and number already.
    await setIssue(
      o1,
      status === 'awaiting-code'
        ? { status, series: '1C26TAA', number: '0000001' }
        : { status }
    );
    t.deepEqual(
      await check(cn1),
      {
        issues: false,
        reason: 'original-pending',
        record: { name: rec.name, status },
      },
      `${status}: original-pending, with the record`
    );
    const e = await refusal(submit(cn1));
    t.deepEqual(
      [
        e?.details?.reason,
        e?.details?.einvoice?.status,
        e?.details?.einvoice?.name,
      ],
      ['EINVOICE_PENDING', status, rec.name],
      `${status}: ${e?.message}`
    );
    t.ok(String(e?.message).includes(words[status]), `${status}: said`);
  }
  await setIssue(o1, {
    status: 'refused',
    errorCode: 'BAD_TAX_ID',
    series: null,
    number: null,
  });
  t.deepEqual(
    (await check(cn1)).reason,
    'original-refused',
    'refused: original-refused'
  );
  const e = await refusal(submit(cn1));
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.einvoice?.status],
    ['BUSINESS_RULE_VIOLATION', 'EINVOICE_ORIGINAL_NOT_ISSUED', 'refused'],
    `refused: ${e?.message}`
  );
  t.ok(
    String(e?.message).includes('refused the e-invoice of') &&
      String(e?.message).includes('nothing to adjust'),
    'refused: said'
  );
  t.notOk(await isPosted(cn1), 'still not posted');
});

test("C: every path: the core's own submit and submit_batch", async (t) => {
  await setIssue(o1, { status: 'queued', errorCode: null });
  const doc = await load(cn1);
  const e = await refusal(doc.submit());
  t.equal(
    e?.constructor?.name,
    'EInvoiceAdjustError',
    `the core's error: ${e?.message}`
  );
  t.deepEqual(
    [e?.code, e?.invoice, e?.einvoice?.status],
    ['EINVOICE_PENDING', o1, 'queued'],
    'its code, the original, the record'
  );
  t.notOk(await isPosted(cn1), 'not posted');

  // 6a-agent (agent r188): the batch refuses the item at the request.
  const b = await refusal(
    run('request_batch_approval', {
      documents: [{ schemaName: SI, name: cn1 }],
    })
  );
  t.deepEqual(
    [
      b?.code,
      b?.details?.issues?.[0]?.field,
      b?.details?.issues?.[0]?.coreCode,
    ],
    ['BUSINESS_RULE_VIOLATION', 'documents[0].name', 'EINVOICE_PENDING'],
    `request_batch_approval refuses it: ${b?.message}`
  );
  t.notOk(await isPosted(cn1), 'not posted');
});

let rec1: Any;
const ADJ = (over: Record<string, Any> = {}) => ({
  kind: 'adjusting',
  template: '1',
  // core r113: the series with the credit note's own year; the symbol signed.
  series: 'C26TAA',
  symbol: '1C26TAA',
  seller: SELLER,
  buyer: BUYER,
  units: ['Unit'],
  original: {
    invoice: o1,
    template: '1',
    series: rec1.series,
    number: rec1.number,
    date: '2026-04-06',
    authorityCode: rec1.authorityCode,
  },
  ...over,
});

test('A: the original issued: the adjusting block, and currentEInvoiceBlock for a credit note', async (t) => {
  await runWorker(fyo, deps);
  rec1 = (await issueOf(fyo, o1))!;
  t.equal(rec1.status, 'issued', `issued as ${rec1.series} ${rec1.number}`);
  t.ok(rec1.authorityCode, 'with its code');
  const check1 = await check(cn1);
  t.deepEqual(
    check1,
    { issues: true, original: ADJ().original },
    'issues: true, the original as issued'
  );
  t.equal(await stored(cn1), null, 'the draft still stores no snapshot');
  t.deepEqual(
    await block.currentEInvoiceBlock(fyo, await load(cn1)),
    ADJ(),
    'currentEInvoiceBlock: the block a save would give now'
  );
  t.equal(await stored(cn1), null, 'nothing written');
});

test('A/B: the approval that signed no block is stale; saved and approved again, it posts with `original`', async (t) => {
  // 6a-agent (agent r188): no approval can be asked while the original is
  // pending (the request refuses it). An approval that signed no block is
  // still reachable: asked while e-invoicing is off, then switched on.
  let offApproval = '';
  await setSettings({ einvoiceProvider: '' });
  try {
    offApproval = await approve(cn1);
  } finally {
    await setSettings({ einvoiceProvider: 'fake' });
  }
  t.equal(
    (await getApproval(fyo, offApproval))!.snapshot.einvoice,
    undefined,
    'asked while off: the approval signs no block'
  );
  t.ok(await block.einvoicingOf(fyo), 'switched back on');
  const e = await refusal(submit(cn1));
  t.equal(
    e?.code,
    'APPROVAL_STALE',
    `on again, the block exists: refused at posting: ${e?.message}`
  );
  t.notOk(await isPosted(cn1), 'not posted');
  const d = await load(cn1);
  await d.sync();
  t.deepEqual(
    JSON.parse(await stored(cn1)),
    {
      kind: 'adjusting',
      template: '1',
      // core r113: the series with the invoice's year, and the symbol signed.
      series: 'C26TAA',
      symbol: '1C26TAA',
      seller: SELLER,
      buyer: BUYER,
      original: ADJ().original,
    },
    'saved: the snapshot, with `original` last'
  );
  const id = await approve(cn1);
  t.deepEqual(
    (await getApproval(fyo, id))!.snapshot.einvoice,
    ADJ(),
    'the approval signs the adjusting block'
  );
  await submit(cn1);
  t.ok(await isPosted(cn1), 'posted');
  t.deepEqual(
    postingContent(await load(cn1)).einvoice,
    ADJ(),
    'its content: the adjusting block'
  );
  t.deepEqual(
    block.einvoiceBlockOf(await load(o1))?.kind,
    'original',
    'the original keeps its own block'
  );
});

test('B: the content hashes `original`: the record edited under the core between approval and posting stales it', async (t) => {
  const o2 = await posted('2026-04-10');
  await sweep(fyo);
  await runWorker(fyo, deps);
  const rec2 = (await issueOf(fyo, o2))!;
  t.equal(rec2.status, 'issued', 'the second original issued');
  const cn2 = await creditNote(o2, '2026-04-12');
  t.equal(
    JSON.parse(await stored(cn2)).original.number,
    rec2.number,
    'saved with the block'
  );
  const before = contentHashOf(approvalContent(await load(cn2), 'submit'));
  await approve(cn2);
  await setIssue(o2, { number: '0000999' });
  const e = await refusal(submit(cn2));
  t.equal(e?.code, 'APPROVAL_STALE', `stale: ${e?.message}`);
  t.notOk(await isPosted(cn2), 'not posted');
  await approve(cn2);
  await submit(cn2);
  t.equal(
    (postingContent(await load(cn2)) as Any).einvoice.original.number,
    '0000999',
    'approved again: posted with the moved number'
  );
  t.notEqual(
    contentHashOf(approvalContent(await load(cn2), 'submit')),
    before,
    'the hash moved with it'
  );
  await setIssue(o2, { number: '0000123' });
  t.equal(
    (postingContent(await load(cn2)) as Any).einvoice.original.number,
    '0000999',
    'posted: the block is fixed'
  );
});

test('A: outside Vietnam, or e-invoicing off: no block', async (t) => {
  const cn = await creditNote(o1, '2026-04-14').catch(() => null);
  // o1 is fully returned by cn1: build the doc in memory instead.
  const doc =
    cn !== null
      ? await load(cn)
      : fyo.doc.getNewDoc(SI, {
          party: PARTY,
          date: '2026-04-14',
          returnAgainst: o1,
          returnReason: TEST_RETURN_REASON,
        });
  t.equal(
    (await B.adjustingEInvoiceOf(fyo, doc)).issues,
    true,
    'on, in Vietnam: it would issue'
  );
  const settings = fyo.singles.AccountingSettings as Any;
  const country = settings.country;
  settings.country = 'United States';
  t.deepEqual(
    await B.adjustingEInvoiceOf(fyo, doc),
    { issues: false, reason: 'einvoicing-off' },
    'outside Vietnam: einvoicing-off'
  );
  t.equal(await block.currentEInvoiceBlock(fyo, doc), null, 'and no block');
  settings.country = country;
  await setSettings({ einvoiceProvider: '' });
  t.deepEqual(
    await B.adjustingEInvoiceOf(fyo, doc),
    { issues: false, reason: 'einvoicing-off' },
    'e-invoicing switched off: einvoicing-off'
  );
  await setSettings({ einvoiceProvider: 'fake' });
});

test("the credit note's own cancel: refused while its adjusting record is pending or issued", async (t) => {
  // 6a-tools' sweep issued cn1's adjusting e-invoice with the others.
  await sweep(fyo);
  await runWorker(fyo, deps);
  const rec = (await issueOf(fyo, cn1))!;
  t.deepEqual(
    [rec.name, rec.kind, rec.status],
    [`EINV-${cn1}-adjusting`, 'adjusting', 'issued'],
    'the adjusting record: its invoice is the credit note'
  );
  const e = await refusal((await load(cn1)).cancel());
  t.deepEqual(
    [e?.constructor?.name, e?.code, e?.einvoice?.name],
    ['EInvoiceCancelError', 'EINVOICE_ISSUED', rec.name],
    `issued: the core refuses it: ${e?.message}`
  );
  t.ok(
    String(e?.message).includes("the credit note's adjusting e-invoice") &&
      !String(e?.message).includes('post a credit note against it'),
    "the words: a credit note's own e-invoice is an adjusting one"
  );
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec.name,
    status: 'queued',
  });
  const e2 = await refusal((await load(cn1)).cancel());
  t.deepEqual(
    [e2?.code, e2?.einvoice?.status],
    ['EINVOICE_PENDING', 'queued'],
    `queued: ${e2?.message}`
  );
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec.name,
    status: 'issued',
  });
  t.equal(Number(await fyo.getValue(SI, cn1, 'cancelled')), 0, 'still posted');
});

test('C: allowed for an original (not a credit note) and for an issued original', async (t) => {
  t.equal(
    typeof B.assertAdjustableEInvoice,
    'function',
    'assertAdjustableEInvoice'
  );
  if (typeof B.assertAdjustableEInvoice !== 'function') return;
  await B.assertAdjustableEInvoice(await load(o1));
  await B.assertAdjustableEInvoice(await load(notHere));
  t.pass('no refusal for an original, or a credit note it allows');
});

test('the start day (verify2 r63 S4-1): an original and its credit note both dated einvoiceFrom', async (t) => {
  const o = await posted('2026-04-01');
  await sweep(fyo);
  await runWorker(fyo, deps);
  const rec = (await issueOf(fyo, o))!;
  t.equal(
    rec.status,
    'issued',
    `the original issued as ${rec.series} ${rec.number}`
  );
  const cn = await creditNote(o, '2026-04-01');
  const got = await check(cn);
  t.deepEqual(
    [got.issues, got.reason ?? null, got.original?.invoice, got.original?.date],
    [true, null, o, '2026-04-01'],
    'on einvoiceFrom itself: issues, against the original of that day (not before-einvoicing)'
  );
  await run('discard_draft', { schemaName: SI, name: cn });
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
