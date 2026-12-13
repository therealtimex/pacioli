/**
 * Pacioli #114 round 2, the server half (lead core-task r96; contract
 * team/core-dev/contract-r96-114-einvoice-block.md, agreed by agent-dev):
 *
 * - **Shape 6.** A Vietnamese sales invoice that Pacioli issues an e-invoice
 *   for carries `einvoice` in its posting content: the template, the series,
 *   the seller's name, tax code and email, the buyer's tax code and email,
 *   and each line's stock unit.
 *   - Its approval signs the block; a change after approval is
 *     APPROVAL_STALE at posting.
 *   - Once posted, the block is fixed.
 *   - Any other invoice has no key, so it hashes as before. That covers
 *     e-invoicing off, before `einvoiceFrom`, a credit note, and a series of
 *     its own.
 *   - Switching e-invoicing on stales an approval that signed no block.
 * - **currentEInvoiceBlock** (agent-dev's ask): the block a save would give
 *   now, with nothing written.
 * - **The cancel.** A sales invoice whose e-invoice is issued
 *   (EINVOICE_ISSUED) or may be (EINVOICE_PENDING: queued, sending,
 *   unknown) isn't cancelled, whatever path asks, and with e-invoicing
 *   since switched off. One refused by the provider is cancelled.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import {
  currentEInvoiceBlock,
  EInvoiceCancelError,
} from 'models/einvoice/einvoiceBlock';
import { postingContent } from 'models/posting/postingContent';
import { getApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { einvoicingOf } from 'models/einvoice/einvoiceBlock';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvblock-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ex',
  password: 'fake-pass-einvblock-0123',
};
const fake = new FakeEInvoiceProvider(CREDS);
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

const who = { agentId: 'einvblock-agent', reason: 'synthetic sale' };
let seq = 0;
const k = (l: string) => `einvb-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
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

async function decide(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

const SI = 'SalesInvoice';
async function approve(name: string, action?: 'cancel'): Promise<string> {
  const req = await run('request_approval', {
    schemaName: SI,
    name,
    ...(action ? { action } : {}),
  });
  await decide(req.approval.id);
  return req.approval.id as string;
}
const submit = (name: string) =>
  run('submit_document', { schemaName: SI, name });
const cancel = (name: string) =>
  run('cancel_document', { schemaName: SI, name });

const PARTY = 'Công ty Cổ phần Khách Khối';
const ITEM = 'Dịch vụ khối mẫu';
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
const load = (name: string) =>
  fyo.doc.getDoc(SI, name, { skipDocumentCache: true });
const contentOf = async (name: string) => postingContent(await load(name));
const stored = async (name: string): Promise<Any> =>
  (
    (await fyo.db.getAllRaw(SI, {
      fields: ['einvoiceSnapshot'],
      filters: { name },
    })) as Any[]
  )[0]?.einvoiceSnapshot ?? null;
async function setIssue(invoice: string, values: Record<string, unknown>) {
  const rec = await issueOf(fyo, invoice);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: rec!.name,
    ...values,
  });
}

const BLOCK = (over: Record<string, Any> = {}) => ({
  kind: 'original',
  template: '1',
  // core r113: the series with the invoice's year, and the symbol signed.
  series: 'C26TAA',
  symbol: '1C26TAA',
  seller: { name: COMPANY, taxId: '0109999999', email: 'ketoan@example.vn' },
  buyer: { taxId: '0312345678', email: null },
  units: ['Unit'],
  ...over,
});

let offPending = '';
let offPosted = '';

test('setup: a customer with a tax code and an address, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: PARTY, role: 'Customer' });
  await setParty({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  });
  await run('set_party_contact', {
    party: PARTY,
    address: {
      addressLine1: 'Số 7 Đường Khối',
      city: 'Phường Mẫu',
      state: 'Hồ Chí Minh',
      postalCode: '700000',
      country: 'Vietnam',
    },
  });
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

test('e-invoicing off: no snapshot, no `einvoice` key, the content as before', async (t) => {
  offPosted = await posted('2026-03-20');
  offPending = await draft('2026-04-03');
  await approve(offPending);
  const c = await contentOf(offPosted);
  t.equal(await stored(offPosted), null, 'no snapshot stored');
  t.notOk('einvoice' in c, 'no `einvoice` key in its content');
  t.equal(await stored(offPending), null, 'the approved draft has none either');
});

test('switching e-invoicing on: a provider and einvoiceFrom', async (t) => {
  await setSettings({ einvoiceProvider: 'fake', einvoiceSeries: '1C26TAA' });
  const d = await draft('2026-04-04');
  t.equal(await stored(d), null, 'a provider alone: still off');
  await setSettings({
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-04-01',
  });
  t.equal(
    await stored(offPosted),
    null,
    'an invoice posted while off keeps no snapshot: its content and approval hash as before'
  );
  t.notOk('einvoice' in (await contentOf(offPosted)), 'still no key');
});

test('an approval that signed no block is stale once e-invoicing is on', async (t) => {
  const e = await refusal(submit(offPending));
  t.equal(e?.code, 'APPROVAL_STALE', `refused at posting: ${e?.message}`);
  t.equal(
    Number(await fyo.getValue(SI, offPending, 'submitted')),
    0,
    'not posted'
  );
  await approve(offPending);
  await submit(offPending);
  t.deepEqual(
    (await contentOf(offPending)).einvoice,
    BLOCK(),
    'approved again with the block: posted'
  );
});

test('the block: what the e-invoice prints from master data, signed by the approval', async (t) => {
  const name = await draft('2026-04-05');
  const c = await contentOf(name);
  t.deepEqual(c.einvoice, BLOCK(), 'the block on a draft from einvoiceFrom');
  t.deepEqual(
    JSON.parse(await stored(name)),
    {
      kind: 'original',
      template: '1',
      series: 'C26TAA',
      symbol: '1C26TAA',
      seller: {
        name: COMPANY,
        taxId: '0109999999',
        email: 'ketoan@example.vn',
      },
      buyer: { taxId: '0312345678', email: null },
    },
    'the stored snapshot: master data only (the units are the lines own)'
  );
  const req = await run('request_approval', { schemaName: SI, name });
  const a = (await getApproval(fyo, req.approval.id as string))!;
  t.deepEqual(a.snapshot.einvoice, BLOCK(), 'the approval signs it');
});

test('which invoices: none before einvoiceFrom, no credit note, none with a series of its own', async (t) => {
  const before = await draft('2026-03-31');
  t.equal(await stored(before), null, 'dated before einvoiceFrom: none');
  const own = await draft('2026-04-06');
  const d = await load(own);
  await d.setAndSync({
    invoiceSeries: '1C26TXX',
    invoiceNumber: '0000042',
  } as never);
  t.equal(
    await stored(own),
    null,
    'a series and number of its own (issued elsewhere): none'
  );
  t.notOk('einvoice' in (await contentOf(own)), 'and no key');
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: offPending,
    date: '2026-04-07',
  });
  t.equal(await stored(cn.name), null, 'a credit note: none (round 6)');
});

test('a change after approval is APPROVAL_STALE at posting; each value of the block', async (t) => {
  const changes: [
    string,
    () => Promise<void>,
    () => Promise<void>,
    Record<string, Any>
  ][] = [
    [
      "the buyer's tax code",
      () => setParty({ taxId: '0312345679' }),
      () => setParty({ taxId: '0312345678' }),
      { buyer: { taxId: '0312345679', email: null } },
    ],
    [
      "the buyer's email",
      () => setParty({ email: 'mua@example.vn' }),
      () => setParty({ email: null }),
      { buyer: { taxId: '0312345678', email: 'mua@example.vn' } },
    ],
    [
      'the series',
      () => setSettings({ einvoiceSeries: '1C26TBB' }),
      () => setSettings({ einvoiceSeries: '1C26TAA' }),
      // core r113: stored as CTBB; the symbol moves with it.
      { series: 'C26TBB', symbol: '1C26TBB' },
    ],
    [
      'the template',
      // Written directly, as before (core r107). core r113: the series is
      // stored yearless (CTAA), so template 2 makes 2C26TAA.
      () =>
        fyo.db.update('AccountingSettings', { einvoiceTemplate: '2' }) as never,
      () =>
        fyo.db.update('AccountingSettings', { einvoiceTemplate: '1' }) as never,
      { template: '2', symbol: '2C26TAA' },
    ],
    [
      "the seller's tax code",
      () => setSettings({ taxId: '0109999998' }),
      () => setSettings({ taxId: '0109999999' }),
      {
        seller: {
          name: COMPANY,
          taxId: '0109999998',
          email: 'ketoan@example.vn',
        },
      },
    ],
  ];
  for (const [what, change, undo, moved] of changes) {
    const name = await draft('2026-04-08');
    await approve(name);
    await change();
    const e = await refusal(submit(name));
    t.equal(e?.code, 'APPROVAL_STALE', `${what} changed after approval: stale`);
    await approve(name);
    await submit(name);
    t.deepEqual(
      (await contentOf(name)).einvoice,
      BLOCK(moved),
      `${what}: posted with the new value`
    );
    await undo();
  }
});

test('posted: the block is fixed', async (t) => {
  const name = await posted('2026-04-09');
  const before = await contentOf(name);
  await setParty({ taxId: '0399999999', email: 'khac@example.vn' });
  await setSettings({ einvoiceSeries: '1C26TCC' });
  const after = await contentOf(name);
  t.deepEqual(
    after,
    before,
    'master data changed after posting: content unchanged'
  );
  t.deepEqual(after.einvoice, BLOCK(), 'as posted');
  await setParty({ taxId: '0312345678', email: null });
  await setSettings({ einvoiceSeries: '1C26TAA' });
});

test("currentEInvoiceBlock: the block a save would give now, nothing written (agent-dev's ask)", async (t) => {
  const name = await draft('2026-04-10');
  const snap = await stored(name);
  await fyo.db.update('Party', { name: PARTY, email: 'moi@example.vn' });
  const doc = await load(name);
  t.deepEqual(
    postingContent(doc).einvoice,
    BLOCK(),
    'the stored block: the draft not saved since'
  );
  t.deepEqual(
    await currentEInvoiceBlock(fyo, doc),
    BLOCK({ buyer: { taxId: '0312345678', email: 'moi@example.vn' } }),
    'the block a save would give now'
  );
  t.equal(await stored(name), snap, 'nothing written');
  await setSettings({ einvoiceFrom: '2026-04-11' });
  t.equal(
    await currentEInvoiceBlock(fyo, await load(name)),
    null,
    'a save now would give none: e-invoicing starts later'
  );
  await setSettings({ einvoiceFrom: '2026-04-01' });
  await fyo.db.update('Party', { name: PARTY, email: null });
  const p = await posted('2026-04-10');
  await setParty({ email: 'sau@example.vn' });
  t.deepEqual(
    await currentEInvoiceBlock(fyo, await load(p)),
    BLOCK(),
    'posted: its stored block'
  );
  await setParty({ email: null });
});

let issued = '';
test('an issued e-invoice: a plain cancel is refused, in words (EINVOICE_ISSUED)', async (t) => {
  issued = await posted('2026-04-12');
  // agent r183 (D): request_approval refuses a cancel once the e-invoice is
  // issued, so the cancel is approved first: the core's refusal is tested.
  await approve(issued, 'cancel');
  // Only this one queued: every invoice before it is issued too, through the fake.
  await sweep(fyo);
  await runWorker(fyo, deps);
  const rec = (await issueOf(fyo, issued))!;
  t.equal(rec.status, 'issued', `issued as ${rec.series} ${rec.number}`);
  const e = await refusal(cancel(issued));
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION', e?.message);
  t.deepEqual(
    [e?.details?.field, e?.details?.reason, e?.details?.einvoice],
    [
      'name',
      'EINVOICE_ISSUED',
      {
        name: rec.name,
        status: 'issued',
        series: rec.series,
        number: rec.number,
      },
    ],
    'details: the field, the reason, the e-invoice'
  );
  t.ok(
    String(e?.message).includes(`series ${rec.series}, number ${rec.number}`) &&
      String(e?.message).includes('adjusting or a replacing e-invoice') &&
      // 6a-core (core r99): how, now that a credit note is issued as one.
      String(e?.message).includes(
        'post a credit note against it, which Pacioli issues as an adjusting e-invoice'
      ) &&
      String(e?.message).includes('Nothing was cancelled.'),
    'the words name the e-invoice and say how it is corrected'
  );
  t.equal(
    Number(await fyo.getValue(SI, issued, 'cancelled')),
    0,
    'still posted'
  );
  t.equal(
    (await issueOf(fyo, issued))!.status,
    'issued',
    'the record unchanged'
  );
});

test('the core refuses it on every path: a direct cancel too', async (t) => {
  const doc = await load(issued);
  const e = await refusal(doc.cancel());
  t.ok(e instanceof EInvoiceCancelError, `the core's error: ${e?.message}`);
  t.equal(e?.code, 'EINVOICE_ISSUED', 'its code');
});

test("awaiting the tax authority's code: issued, refused", async (t) => {
  await setIssue(issued, { status: 'awaiting-code' });
  const e = await refusal(cancel(issued));
  t.equal(e?.details?.reason, 'EINVOICE_ISSUED', e?.message);
  t.ok(String(e?.message).includes("awaits the tax authority's code"), 'said');
  await setIssue(issued, { status: 'issued' });
});

test('e-invoicing switched off since: an issued e-invoice still exists, refused', async (t) => {
  // r184 (verify r138 S4): setAndSync with null leaves einvoiceFrom as it
  // was; an empty provider really switches e-invoicing off.
  await setSettings({ einvoiceProvider: '' });
  t.equal(
    await fyo.getValue('AccountingSettings', 'einvoiceProvider'),
    '',
    'switched off'
  );
  t.equal(
    await einvoicingOf(fyo),
    null,
    'e-invoicing is off (verify r60 S4-2)'
  );
  const e = await refusal(cancel(issued));
  t.equal(e?.details?.reason, 'EINVOICE_ISSUED', e?.message);
  await setSettings({ einvoiceProvider: 'fake' });
});

test('queued, sending or unknown: may be issued, refused (EINVOICE_PENDING)', async (t) => {
  const name = await posted('2026-04-13');
  // agent r183 (D): approved before it is queued (see above).
  await approve(name, 'cancel');
  await sweep(fyo);
  t.equal((await issueOf(fyo, name))!.status, 'queued', 'queued, not sent');
  const words: Record<string, string> = {
    queued: 'is queued to be sent',
    sending: 'is being sent',
    unknown: "isn't known yet",
  };
  for (const status of ['queued', 'sending', 'unknown']) {
    await setIssue(name, { status });
    const e = await refusal(cancel(name));
    t.deepEqual(
      [e?.code, e?.details?.reason, e?.details?.einvoice?.status],
      ['BUSINESS_RULE_VIOLATION', 'EINVOICE_PENDING', status],
      `${status}: ${e?.message}`
    );
    t.ok(String(e?.message).includes(words[status]), `${status}: said`);
  }
  t.equal(Number(await fyo.getValue(SI, name, 'cancelled')), 0, 'still posted');

  // Refused by the provider: nothing was issued, so it is cancelled.
  await setIssue(name, { status: 'refused', errorCode: 'BAD_TAX_ID' });
  await cancel(name);
  t.equal(
    Number(await fyo.getValue(SI, name, 'cancelled')),
    1,
    'refused: cancelled'
  );
});

test('no e-invoice record: cancelled as before (e-invoicing off, or not issued)', async (t) => {
  await approve(offPosted, 'cancel');
  await cancel(offPosted);
  t.equal(
    Number(await fyo.getValue(SI, offPosted, 'cancelled')),
    1,
    'cancelled'
  );
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
