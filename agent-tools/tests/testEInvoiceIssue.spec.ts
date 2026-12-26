/**
 * Pacioli #114 round 1 (lead tools-task r131, plan-114 §2): issuing
 * e-invoices on approval, against the fake provider. No network.
 *
 * - Off unless the company sets `einvoiceFrom` (and a provider): nothing is
 *   queued. On: only posted originals dated from `einvoiceFrom`. Never a
 *   draft, a credit note, a purchase invoice, an invoice with a series
 *   already (imported) or one dated before.
 * - The request is the invoice as posted and printed, stored with its
 *   SHA-256; its clientRef is fixed by the file and the invoice.
 * - §2's table: ok; ok-code-later; refused; timeout-before; timeout-after
 *   (issued, the reply lost: found on the retry, never sent twice);
 *   duplicate; down; concurrent; interrupted (a server stopped mid-send).
 * - Retried only by `retryIssue` (the owner's route), which looks up first.
 * - No credential in any record, event or message.
 * - tools r133 (core-dev's reading of r131; verifier-2 r96b):
 *   - S3-1: an invoice posted while e-invoicing was off, then on: its
 *     approval signed no e-invoice block, so it is never swept;
 *   - S3-2: what is sent is what was signed: a party, the company's tax
 *     code, the series and template edited after posting change nothing;
 *   - S3-3: a cancelled invoice is never retried, and one queued then
 *     cancelled (under the core) is never sent;
 *   - a refusal's words are stored masked, as an error's are.
 * - tools r135 (verifier-2 r97 S4): a refusal's code holding the account is
 *   masked; the seller's name is the signed one after a rename; a code
 *   check's refusal stores no provider words.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  issueOf,
  listIssues,
  maskProviderText,
  retryIssue,
  RetryRefused,
  runWorker,
  safeError,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import { clientRefOf, IssueRequest } from '../einvoice/provider';
import { einvoiceSettings } from '../einvoice/request';
import { symbolIssueSentences } from 'models/einvoice/symbol';
import { credentialEnvNames, credentialsFor } from '../einvoice/registry';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvoice-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ex',
  password: 'fake-provider-pass-QRSTUVWXYZ-0123',
};
const fake = new FakeEInvoiceProvider(CREDS);
// verifier-2 r95: as Viettel says it behaves, one clientRef sent twice is two
// invoices; the fake doesn't save Pacioli from a blind resend.
fake.dedupe = false;
let creds: typeof CREDS | null = CREDS;
let provider: FakeEInvoiceProvider | null = fake;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? provider : null),
  credentials: () => creds,
  timeoutMs: 150,
};

const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
let seq = 0;
const k = (l: string) => `einv-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function post(
  schemaName: string,
  name: string,
  action: 'submit' | 'cancel' = 'submit'
) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
    ...(action === 'cancel' ? { action } : {}),
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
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
  return run(action === 'cancel' ? 'cancel_document' : 'submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName,
    name,
  });
}

const PARTY = 'Công ty Cổ phần Khách Mẫu';
const ITEM = 'Dịch vụ tư vấn mẫu';

async function invoice(
  date: string,
  opts: { post?: boolean; rate?: string } = {}
): Promise<string> {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date,
    items: [
      {
        item: ITEM,
        quantity: 2,
        rate: opts.rate ?? '1500000',
        tax: 'VAT-10-OUT',
      },
    ],
  });
  if (opts.post !== false) await post('SalesInvoice', d.name);
  return d.name;
}

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}

const sweepAndRun = async () => {
  const queued = await sweep(fyo);
  await runWorker(fyo, deps);
  return queued;
};

const sendsOf = (ref: string) => fake.sends.filter((r) => r === ref).length;
const issuedOf = (ref: string) =>
  fake.issued.filter((i) => i.clientRef === ref).length;

test('setup: a customer with a tax code and an address, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: PARTY,
    role: 'Customer',
  });
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  });
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: PARTY,
    address: {
      addressLine1: 'Số 9 Đường Mẫu',
      city: 'Phường Mẫu',
      state: 'Hồ Chí Minh',
      postalCode: '700000',
      country: 'Vietnam',
    },
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  t.pass('ready');
});

test('off until einvoiceFrom is set: a posted invoice is not queued', async (t) => {
  const name = await invoice('2026-03-01');
  t.deepEqual(
    [await einvoiceSettings(fyo), await sweep(fyo), await listIssues(fyo)],
    [null, [], []],
    'no settings, nothing queued'
  );
  // A provider alone isn't enough: einvoiceFrom turns it on.
  await setSettings({ einvoiceProvider: 'fake', einvoiceSeries: '1C26TAA' });
  t.deepEqual(
    [await einvoiceSettings(fyo), await sweep(fyo)],
    [null, []],
    'a provider without einvoiceFrom: still off'
  );
  t.ok(name, name);
});

test('on from einvoiceFrom: only posted originals dated from it', async (t) => {
  await setSettings({
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-04-01',
  });
  const before = await invoice('2026-03-31');
  const draft = await invoice('2026-04-02', { post: false });
  const imported = await invoice('2026-04-03');
  // Issued elsewhere (an e-invoice imported from XML): it has its series.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: imported,
    invoiceSeries: '1C26TXX',
    invoiceNumber: '0000042',
  });
  const posted = await invoice('2026-04-04');
  // A posted credit note. 6a-core (core r99): one against an original still
  // waiting for its e-invoice (`posted`) isn't posted
  // (testEInvoiceAdjustingCore.spec.ts), so it reduces `before`, which Pacioli
  // never issued: it posts with no block.
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: before,
    date: '2026-04-05',
  });
  await post('SalesInvoice', cn.name);
  const s = await einvoiceSettings(fyo);
  t.deepEqual(
    s,
    {
      provider: 'fake',
      environment: 'sandbox',
      template: '1',
      // core r113: stored without its year.
      series: 'CTAA',
      from: '2026-04-01',
    },
    'the settings, read as stored'
  );
  const queued = await sweep(fyo);
  t.deepEqual(queued, [posted], 'only the posted original from 2026-04-01');
  t.deepEqual(await sweep(fyo), [], 'swept again: nothing new');
  const left = [before, draft, imported, cn.name];
  t.deepEqual(
    (await listIssues(fyo))
      .map((r) => r.invoice)
      .filter((n) => left.includes(n)),
    [],
    `left: before einvoiceFrom (${before}), a draft (${draft}), an imported one (${imported}), a posted credit note (${cn.name})`
  );
});

test('the request: the invoice as posted and printed, its SHA-256 stored', async (t) => {
  const rec = (await listIssues(fyo))[0];
  const row = (await fyo.db.get(ModelNameEnum.EInvoiceIssue, rec.name)) as Any;
  const req = JSON.parse(row.request) as IssueRequest;
  const { createHash } = await import('crypto');
  t.deepEqual(
    [
      rec.status,
      rec.kind,
      rec.provider,
      req.clientRef,
      row.requestSha256,
      req.template,
      req.series,
      req.issueDate,
      req.currency,
      [req.seller.name, req.seller.taxId],
      [
        req.buyer.name,
        req.buyer.taxId,
        /Số 9 Đường Mẫu/.test(req.buyer.address ?? ''),
      ],
      req.lines.map((l) => [
        l.name,
        l.quantity,
        l.unitPrice,
        l.amount,
        l.vatRate,
      ]),
      req.vat,
      req.totals,
    ],
    [
      'queued',
      'original',
      'fake',
      clientRefOf(
        String(fyo.singles.SystemSettings?.instanceId),
        rec.invoice,
        'original'
      ),
      createHash('sha256').update(row.request).digest('hex'),
      '1',
      // core r113: the signed series, with the invoice's year.
      'C26TAA',
      '2026-04-04',
      'VND',
      ['Công ty TNHH Mẫu Thử', '0109999999'],
      [PARTY, '0312345678', true],
      [[ITEM, 2, '1500000.00', '3000000.00', 10]],
      [{ rate: 10, amount: '300000.00' }],
      { beforeVat: '3000000.00', vat: '300000.00', total: '3300000.00' },
    ],
    'seller, buyer, lines, VAT and totals as posted; clientRef from the file and the invoice'
  );
  t.ok(
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      req.clientRef
    ),
    `clientRef is a UUID (${req.clientRef})`
  );
});

test('ok: issued, with series, number, lookup code and the authority code', async (t) => {
  await runWorker(fyo, deps);
  const rec = (await listIssues(fyo))[0];
  t.deepEqual(
    [
      rec.status,
      rec.attempts,
      !!rec.series && !!rec.number && !!rec.lookupCode && !!rec.authorityCode,
      rec.series,
      sendsOf(rec.clientRef),
      issuedOf(rec.clientRef),
      rec.events.map((e) => e.event),
    ],
    // core r113: issued under the series with the invoice's year.
    [
      'issued',
      1,
      true,
      'C26TAA',
      1,
      1,
      ['queued', 'looking-up', 'sending', 'issued'],
    ],
    'issued once, its values on the record'
  );
  t.deepEqual(fake.presented.at(-1), CREDS, 'the account reached the provider');
  await runWorker(fyo, deps);
  t.equal(sendsOf(rec.clientRef), 1, 'run again: nothing sent again');
});

test('ok-code-later: awaiting the code, then issued; sent once', async (t) => {
  fake.script('ok-code-later');
  const name = await invoice('2026-04-10');
  await sweepAndRun();
  const a = (await issueOf(fyo, name))!;
  // The worker's own run already checked once; one more check gives it.
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      a.status === 'awaiting-code' || a.status === 'issued',
      b.status,
      !!b.authorityCode,
      sendsOf(b.clientRef),
      issuedOf(b.clientRef),
    ],
    [true, 'issued', true, 1, 1],
    'the code arrives on a check, never by sending again'
  );
});

test('refused: approved, not issued, with the reason; retried only by the owner', async (t) => {
  fake.script('refused:BUYER_TAX_ID');
  const name = await invoice('2026-04-11');
  await sweepAndRun();
  const a = (await issueOf(fyo, name))!;
  await runWorker(fyo, deps);
  const posted = (await fyo.db.get(ModelNameEnum.SalesInvoice, name)) as Any;
  t.deepEqual(
    [
      a.status,
      a.errorCode,
      /BUYER_TAX_ID/.test(a.errorMessage ?? ''),
      sendsOf(a.clientRef),
      issuedOf(a.clientRef),
      !!posted.submitted && !posted.cancelled,
    ],
    ['refused', 'BUYER_TAX_ID', true, 1, 0, true],
    'refused: the invoice stays posted (approved), nothing issued, no send of its own'
  );
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'the provider fixed the series',
  });
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [b.status, b.attempts, sendsOf(b.clientRef), issuedOf(b.clientRef)],
    ['issued', 2, 2, 1],
    'the retry looks up (not found), sends with the same clientRef: issued once'
  );
  t.deepEqual(
    b.events.map((e) => e.event),
    [
      'queued',
      'looking-up',
      'sending',
      'refused',
      'retry',
      'looking-up',
      'sending',
      'issued',
    ],
    'its events'
  );
  t.equal(
    b.events.find((e) => e.event === 'retry')?.detail?.by,
    'Example Owner',
    'who retried, recorded'
  );
});

test('timeout-before: unknown; the retry finds nothing and sends once', async (t) => {
  fake.script('timeout-before');
  const name = await invoice('2026-04-12');
  await sweepAndRun();
  const a = (await issueOf(fyo, name))!;
  await runWorker(fyo, deps);
  t.deepEqual(
    [a.status, /timeout/.test(a.errorMessage ?? ''), sendsOf(a.clientRef)],
    ['unknown', true, 1],
    'unknown, and not sent again on its own'
  );
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'retry',
  });
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [b.status, sendsOf(b.clientRef), issuedOf(b.clientRef)],
    ['issued', 2, 1],
    'looked up (not found), sent with the same clientRef: one invoice'
  );
});

test('timeout-after (#114 Done when): issued but the reply lost: found on the retry, never sent twice', async (t) => {
  fake.script('timeout-after');
  const name = await invoice('2026-04-13');
  await sweepAndRun();
  const a = (await issueOf(fyo, name))!;
  t.deepEqual(
    [a.status, a.number, sendsOf(a.clientRef), issuedOf(a.clientRef)],
    ['unknown', null, 1, 1],
    'the provider issued it; Pacioli heard nothing: unknown'
  );
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'did it go through?',
  });
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  const inv = fake.issued.find((i) => i.clientRef === b.clientRef)!;
  t.deepEqual(
    [
      b.status,
      b.number,
      b.attempts,
      sendsOf(b.clientRef),
      issuedOf(b.clientRef),
      b.events.at(-1)?.detail?.sent,
    ],
    ['issued', inv.number, 1, 1, 1, false],
    'the lookup found it: its number recorded, no second send, one invoice'
  );
});

test('the sweep’s edges: dated einvoiceFrom itself is sent; a series without a number, a till sale are not', async (t) => {
  const onFrom = await invoice('2026-04-01');
  const seriesOnly = await invoice('2026-04-02');
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: seriesOnly,
    invoiceSeries: '1C26TXX',
  });
  const till = await invoice('2026-04-02');
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: till,
    tillSession: (
      await openTillSession(fyo, {
        cashier: 'Thu Ngân Mẫu',
        openingCount: [{ denomination: 500000, count: 1 }],
      })
    ).session,
  });
  t.deepEqual(
    await sweep(fyo),
    [onFrom],
    `sent: ${onFrom} (dated 2026-04-01, einvoiceFrom); left: ${seriesOnly} (a series, no number), ${till} (a till sale)`
  );
  await runWorker(fyo, deps);
  t.equal((await issueOf(fyo, onFrom))!.status, 'issued', 'issued');
});

test('duplicate: the provider already has the clientRef: looked up, never a second invoice', async (t) => {
  const name = await invoice('2026-04-14');
  await sweep(fyo);
  const rec = (await issueOf(fyo, name))!;
  const row = (await fyo.db.get(ModelNameEnum.EInvoiceIssue, rec.name)) as Any;
  // A provider that answers duplicate; issued already under this clientRef
  // (e.g. by a copy of this file), which its lookup doesn't know yet.
  fake.dedupe = true;
  fake.scriptLookup('none');
  try {
    await fake.issue(JSON.parse(row.request), {
      credentials: CREDS,
      environment: 'sandbox',
    });
    await runWorker(fyo, deps);
  } finally {
    // verifier-2 r95 S4: the strict fake again for every case after this.
    fake.dedupe = false;
  }
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [b.status, sendsOf(b.clientRef), issuedOf(b.clientRef)],
    ['issued', 2, 1],
    'the provider answered duplicate; the lookup gave its number: one invoice'
  );
});

test('down: unknown, never refused; a lookup that fails too keeps it unknown', async (t) => {
  fake.script('down');
  const name = await invoice('2026-04-15');
  await sweepAndRun();
  const a = (await issueOf(fyo, name))!;
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'retry',
  });
  fake.scriptLookup('down');
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  const bSends = sendsOf(b.clientRef);
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'retry again',
  });
  await runWorker(fyo, deps);
  const c = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      [a.status, /ECONNREFUSED/.test(a.errorMessage ?? '')],
      [b.status, bSends],
      [c.status, sendsOf(c.clientRef), issuedOf(c.clientRef)],
    ],
    [
      ['unknown', true],
      ['unknown', 1],
      ['issued', 2, 1],
    ],
    'down: unknown (we can’t know it wasn’t issued); the lookup down: still unknown, nothing sent; then found nothing and sent once'
  );
});

test('concurrent: two runs at once send once', async (t) => {
  const name = await invoice('2026-04-16');
  await sweep(fyo);
  const rec = (await issueOf(fyo, name))!;
  await Promise.all([runWorker(fyo, deps), runWorker(fyo, deps)]);
  t.deepEqual(
    [(await issueOf(fyo, name))!.status, sendsOf(rec.clientRef)],
    ['issued', 1],
    'one worker per company file: one send'
  );
});

test('interrupted: a first send cut off by a stop is unknown; the retry looks up, never sends again', async (t) => {
  // verifier-2 r95 S2: the provider issues it; the server stops before its
  // answer is written (the queue refuses the worker's last step).
  const name = await invoice('2026-04-17');
  await sweep(fyo);
  const rec = (await issueOf(fyo, name))!;
  const stopping: WorkerDeps = {
    ...deps,
    enqueue: (fn) =>
      sendsOf(rec.clientRef) > 0
        ? Promise.reject(new Error('the server stopped'))
        : fn(),
  };
  await runWorker(fyo, stopping).catch(() => undefined);
  const left = (await issueOf(fyo, name))!;
  await runWorker(fyo, deps);
  const a = (await issueOf(fyo, name))!;
  await retryIssue(fyo, name, {
    approverId: 'Example Owner',
    approverKind: 'human',
    reason: 'after the restart',
  });
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      [left.status, left.attempts],
      [a.status, a.events.at(-1)?.event],
      [b.status, b.events.slice(-2).map((e) => e.event)],
      [sendsOf(rec.clientRef), issuedOf(rec.clientRef)],
      b.number ===
        fake.issued.find((i) => i.clientRef === rec.clientRef)?.number,
    ],
    [
      ['sending', 1],
      ['unknown', 'interrupted'],
      ['issued', ['looking-up', 'issued']],
      [1, 1],
      true,
    ],
    'the send counted when it started; unknown on the next start; the retry looked it up: one send, one invoice'
  );
});

test('no provider installed, no credentials, wrong credentials: refused here, nothing sent', async (t) => {
  provider = null;
  const n1 = await invoice('2026-04-18');
  await sweepAndRun();
  provider = fake;
  creds = null;
  const n2 = await invoice('2026-04-19');
  await sweepAndRun();
  creds = { username: CREDS.username, password: 'wrong-password-0000' };
  const n3 = await invoice('2026-04-20');
  await sweepAndRun();
  creds = CREDS;
  const [a, b, c] = [
    (await issueOf(fyo, n1))!,
    (await issueOf(fyo, n2))!,
    (await issueOf(fyo, n3))!,
  ];
  t.deepEqual(
    [
      [a.status, a.errorCode, a.attempts],
      [b.status, b.errorCode, b.attempts],
      [c.status, c.errorCode, issuedOf(c.clientRef)],
    ],
    [
      ['refused', 'PACIOLI_NO_PROVIDER', 0],
      ['refused', 'PACIOLI_NO_CREDENTIALS', 0],
      ['refused', 'AUTH', 0],
    ],
    'each says why; none issued'
  );
  t.notOk(
    JSON.stringify([a, b, c]).includes('wrong-password-0000'),
    'the wrong password is in no record'
  );
});

test('the retry: only a refused or unknown record; an unknown invoice is NOT_FOUND', async (t) => {
  const issued = (await listIssues(fyo, { status: 'issued' }))[0];
  const refuse = async (invoice: string) => {
    try {
      await retryIssue(fyo, invoice, {
        approverId: 'Example Owner',
        approverKind: 'human',
        reason: 'x',
      });
      return null;
    } catch (e) {
      return e instanceof RetryRefused ? e.code : String(e);
    }
  };
  t.deepEqual(
    [await refuse(issued.invoice), await refuse('SINV-NOPE')],
    ['CONFLICT', 'NOT_FOUND'],
    'issued: CONFLICT; none: NOT_FOUND'
  );
});

test('r133 S3-1: posted before e-invoicing covered it, then einvoiceFrom moved back: its approval signed none, never swept', async (t) => {
  // core-dev's case: posted while its date was before einvoiceFrom, then
  // einvoiceFrom set to a day on or before it.
  await setSettings({ einvoiceFrom: '2026-05-01' });
  const name = await invoice('2026-04-20');
  await setSettings({ einvoiceFrom: '2026-04-01' });
  const row = (await fyo.db.get(ModelNameEnum.SalesInvoice, name)) as Any;
  const queued = await sweepAndRun();
  t.deepEqual(
    [
      row.einvoiceSnapshot ?? null,
      queued.includes(name),
      await issueOf(fyo, name),
    ],
    [null, false, null],
    'no signed block: not queued, no record (issued in the provider’s software, plan §5 item 6)'
  );
});

test('r133 S3-2: what is sent is what was signed; a party and settings edited after posting change nothing', async (t) => {
  const name = await invoice('2026-04-21');
  const party = await fyo.doc.getDoc('Party', PARTY, {
    skipDocumentCache: true,
  });
  const was = { taxId: party.taxId, email: party.email ?? null };
  await party.setAndSync({ taxId: '0399999999', email: 'moi@example.vn' });
  await setSettings({
    taxId: '0108888888',
    // core r107: a pair Settings accept (the symbol rule), unlike 1C26TZZ beside 2.
    einvoiceSeries: 'C26TZZ',
    einvoiceTemplate: '2',
  });
  await sweep(fyo);
  const rec = (await issueOf(fyo, name))!;
  const row = (await fyo.db.get(ModelNameEnum.EInvoiceIssue, rec.name)) as Any;
  const req = JSON.parse(row.request) as IssueRequest;
  await party.setAndSync({ taxId: was.taxId, email: was.email } as never);
  await setSettings({
    taxId: '0109999999',
    einvoiceSeries: '1C26TAA',
    einvoiceTemplate: '1',
  });
  await runWorker(fyo, deps);
  const sent = fake.issued.find((i) => i.clientRef === rec.clientRef)!;
  t.deepEqual(
    [
      req.template,
      req.series,
      [req.seller.name, req.seller.taxId],
      [req.buyer.name, req.buyer.taxId, req.buyer.email],
      [sent.request.series, sent.request.buyer.taxId],
    ],
    [
      '1',
      // core r113: the signed series, with the invoice's year.
      'C26TAA',
      ['Công ty TNHH Mẫu Thử', '0109999999'],
      [PARTY, '0312345678', was.email],
      ['C26TAA', '0312345678'],
    ],
    'the template, series, seller’s and buyer’s tax codes and the buyer’s email as approved, not as edited since'
  );
});

test('r133 S3-3: a cancelled invoice is never retried; one queued, then cancelled, is never sent', async (t) => {
  fake.script('refused:BUYER_TAX_ID');
  const name = await invoice('2026-04-22');
  await sweepAndRun();
  // Round 2 lets a refused e-invoice's invoice be cancelled: nothing issued.
  await post('SalesInvoice', name, 'cancel');
  let refused: { code: string; message: string } | null = null;
  try {
    await retryIssue(fyo, name, {
      approverId: 'Example Owner',
      approverKind: 'human',
      reason: 'try again',
    });
  } catch (e) {
    if (e instanceof RetryRefused)
      refused = { code: e.code, message: e.message };
  }
  const a = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      refused?.code,
      /cancelled in the books/.test(refused?.message ?? ''),
      a.status,
      a.events.map((e) => e.event),
    ],
    [
      'CONFLICT',
      true,
      'refused',
      ['queued', 'looking-up', 'sending', 'refused'],
    ],
    'cancelled in the books: the retry is refused in words; nothing queued'
  );
  // The core refuses to cancel a queued one (EINVOICE_PENDING); written
  // under it, the worker still reads it before sending.
  const queuedName = await invoice('2026-04-23');
  await sweep(fyo);
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: queuedName,
    cancelled: true,
  });
  await runWorker(fyo, deps);
  // Put back, so the books stay sound for the spec's closing check.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: queuedName,
    cancelled: false,
  });
  const b = (await issueOf(fyo, queuedName))!;
  t.deepEqual(
    [
      b.status,
      b.errorCode,
      b.attempts,
      sendsOf(b.clientRef),
      b.events.map((e) => e.event),
    ],
    ['refused', 'PACIOLI_NOT_POSTED', 0, 0, ['queued', 'not-sent']],
    'queued, then cancelled: not sent, said so'
  );
});

test('r133 (verifier-2 r96b): a refusal’s words are stored masked, as an error’s are', async (t) => {
  fake.script(
    `refused:ACCOUNT_TEMPLATE:account ${CREDS.username} (${CREDS.password}) may not use template 1\nsecond line`
  );
  const name = await invoice('2026-04-24');
  await sweepAndRun();
  const r = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      r.status,
      r.errorCode,
      r.errorMessage,
      maskProviderText('x'.repeat(400), CREDS).length,
    ],
    [
      'refused',
      'ACCOUNT_TEMPLATE',
      'account *** (***) may not use template 1',
      300,
    ],
    'the first line, the account masked, at most 300 characters'
  );
});

test('r135 (verifier-2 r97 S4 1): a refusal whose code holds the account is stored masked too', async (t) => {
  fake.script(`refused:USER_${CREDS.username}:locked`);
  const name = await invoice('2026-04-25');
  await sweepAndRun();
  const r = (await issueOf(fyo, name))!;
  const row = JSON.stringify(
    await fyo.db.get(ModelNameEnum.EInvoiceIssue, r.name)
  );
  t.deepEqual(
    [r.status, r.errorCode, row.includes(CREDS.username)],
    ['refused', 'USER_***', false],
    'the stored code shows *** in place of the account, and the record holds it nowhere'
  );
});

test('r135 (verifier-2 r97 S4 2): the seller’s name is the one signed; renaming the company after posting changes nothing', async (t) => {
  const print = await fyo.doc.getDoc(
    ModelNameEnum.PrintSettings,
    ModelNameEnum.PrintSettings,
    { skipDocumentCache: true }
  );
  const was = (print.companyName as string | null) ?? null;
  const name = await invoice('2026-04-26');
  await print.setAndSync({ companyName: 'Công ty Đổi Tên Sau' } as never);
  await setSettings({ companyName: 'Công ty Đổi Tên Sau' });
  await sweepAndRun();
  const rec = (await issueOf(fyo, name))!;
  const row = (await fyo.db.get(ModelNameEnum.EInvoiceIssue, rec.name)) as Any;
  const req = JSON.parse(row.request) as IssueRequest;
  const sent = fake.issued.find((i) => i.clientRef === rec.clientRef)!;
  await print.setAndSync({ companyName: was } as never);
  await setSettings({ companyName: 'Công ty TNHH Mẫu Thử' });
  t.deepEqual(
    [req.seller.name, sent.request.seller.name],
    ['Công ty TNHH Mẫu Thử', 'Công ty TNHH Mẫu Thử'],
    'stored and sent: the name as approved, not as renamed'
  );
});

test('r135 (verifier-2 r97 S4 3): a code check answering with the account’s words stores none of them', async (t) => {
  fake.script('ok-code-later');
  const name = await invoice('2026-04-27');
  const real = fake.authorityCode.bind(fake);
  let asked = 0;
  fake.authorityCode = async () => {
    asked += 1;
    await Promise.resolve();
    return {
      status: 'refused',
      code: `USER_${CREDS.username}`,
      message: `account ${CREDS.username} (${CREDS.password}) is locked`,
    };
  };
  try {
    await sweepAndRun();
    await runWorker(fyo, deps);
  } finally {
    fake.authorityCode = real;
  }
  const a = (await issueOf(fyo, name))!;
  const row = JSON.stringify(
    await fyo.db.get(ModelNameEnum.EInvoiceIssue, a.name)
  );
  await runWorker(fyo, deps);
  const b = (await issueOf(fyo, name))!;
  t.deepEqual(
    [
      asked > 0,
      a.status,
      [a.errorCode, a.errorMessage],
      [row.includes(CREDS.username), row.includes(CREDS.password)],
      [b.status, !!b.authorityCode],
    ],
    [true, 'awaiting-code', [null, null], [false, false], ['issued', true]],
    'it waits for the next check with no provider words stored; a later check gives the code'
  );
});

test('credentials: in no record or event; errors masked; env names per company', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
    fields: ['*'],
  })) as Any[];
  const all = JSON.stringify(rows);
  t.deepEqual(
    [all.includes(CREDS.password), all.includes(CREDS.username)],
    [false, false],
    'neither the password nor the username in any issue record'
  );
  t.equal(
    safeError(
      new Error(`login ${CREDS.username}:${CREDS.password} failed\nstack…`),
      CREDS
    ),
    'login ***:*** failed',
    'a provider error is masked to its first line'
  );
  t.deepEqual(
    [
      credentialEnvNames('main'),
      credentialEnvNames('acme-2'),
      credentialsFor('main', {
        PACIOLI_EINVOICE_MAIN_USER: 'u',
        PACIOLI_EINVOICE_MAIN_PASSWORD: 'p',
      }),
      credentialsFor('main', { PACIOLI_EINVOICE_MAIN_USER: 'u' }),
    ],
    [
      {
        user: 'PACIOLI_EINVOICE_MAIN_USER',
        password: 'PACIOLI_EINVOICE_MAIN_PASSWORD',
      },
      {
        user: 'PACIOLI_EINVOICE_ACME_2_USER',
        password: 'PACIOLI_EINVOICE_ACME_2_PASSWORD',
      },
      { username: 'u', password: 'p' },
      null,
    ],
    'PACIOLI_EINVOICE_<COMPANY>_USER/_PASSWORD; both needed'
  );
});

/* ---- tools r156 (Product/UX r158 S2; words-r156): no symbol, never sent ---- */

const ON = {
  einvoiceProvider: 'fake',
  einvoiceFrom: '2026-04-01',
  einvoiceTemplate: '1',
  einvoiceSeries: 'C26TAA',
};
const statusOf = (invoice: string) =>
  run('get_einvoice_status', { invoice }) as Promise<Any>;
// tools r156c: core r113's yearless form (Product/UX r156 S3).
const SYMBOL_RULE =
  'Circular 91/2026 Art. 4: a one-digit template, then the series with each invoice’s year, such as 1 and CTAA: 1C27TAA in 2027';
const STALE =
  'Invoices approved but not posted yet go stale when the template or series changes, and need approving again.';
const REDO =
  "then this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval";

/**
 * Posts an invoice under `pair`, sweeps and runs: what the fake got.
 * `direct`: the pair written straight to the table, as books saved before
 * the Settings check hold it (core r107 refuses a pair that breaks the symbol rule,
 * core r113 e-invoicing on without a series).
 */
/**
 * agent r207b: request_approval now refuses a block with no symbol
 * (EINVOICE_NO_SYMBOL), so a posted invoice signed with such a pair is a
 * book approved before it. As signedBeforeR113 below: posted under a good
 * pair, then its signed block rewritten to `pair`, with no symbol.
 */
async function signedWithPair(name: string, pair: Record<string, unknown>) {
  const raw = (await fyo.getValue(
    'SalesInvoice',
    name,
    'einvoiceSnapshot'
  )) as string;
  const block = JSON.parse(raw) as Record<string, unknown>;
  const v = (x: unknown) => (typeof x === 'string' ? x.trim() || null : null);
  if ('einvoiceTemplate' in pair) block.template = v(pair.einvoiceTemplate);
  if ('einvoiceSeries' in pair) block.series = v(pair.einvoiceSeries);
  block.symbol = null;
  await fyo.db.update('SalesInvoice', {
    name,
    einvoiceSnapshot: JSON.stringify(block),
  } as never);
}

async function heldUnder(pair: Record<string, unknown>, direct = false) {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  if (!direct) await setSettings(pair);
  const name = await invoice('2026-06-12');
  if (direct) {
    await fyo.db.update('AccountingSettings', pair as never);
    await signedWithPair(name, pair);
  }
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  return {
    name,
    queued: queued.includes(name),
    sent: fake.sends.length - sends,
    record: await issueOf(fyo, name),
    st: await statusOf(name),
  };
}

test('r156: template 1 and no series, approved and posted: never queued or sent; not-issued, no-symbol, in words', async (t) => {
  const h = await heldUnder({ einvoiceSeries: '' }, true);
  t.deepEqual(
    [h.queued, h.sent, h.record],
    [false, 0, null],
    'not queued, nothing sent, no record'
  );
  t.deepEqual(
    [h.st.state, h.st.reason, h.st.symbolIssues],
    ['not-issued', 'no-symbol', ['seriesMissing']]
  );
  t.equal(
    h.st.reasonText,
    `Not issued: when this invoice was approved, no series (ký hiệu) was set, so it has no symbol (${SYMBOL_RULE}). Setting the series now doesn't change this invoice: it was approved without one. To issue it: the owner sets the series in Settings; ${REDO}. ${STALE}`,
    'the fault, that setting it now changes nothing, the steps in order, the stale note'
  );
  const list = await run('get_einvoice_status', { state: 'not-issued' });
  t.ok(
    list.invoices.some(
      (e: Any) => e.invoice === h.name && e.reason === 'no-symbol'
    ),
    'listed as an e-invoice question, with its reason'
  );
  const preview = await run('preview_einvoice', { invoice: h.name });
  t.deepEqual(
    [preview.wouldIssue, preview.reason],
    [false, 'no-symbol'],
    'the preview says the same'
  );

  // Product/UX case 4: the series set afterwards changes nothing.
  await setSettings({ einvoiceSeries: 'C26TAA' });
  const queued = await sweepAndRun();
  const after = await statusOf(h.name);
  t.deepEqual(
    // verifier-2 r156c S2-1: Settings' symbol is for today (core r113),
    // 1C27TAA from 2027-01-01: pin that Settings now make one, not its year.
    [
      queued.includes(h.name),
      after.reason,
      typeof after.einvoicing.symbol === 'string',
    ],
    [false, 'no-symbol', true],
    'still held after the series is set: what was approved is what is sent'
  );

  // The way out: cancel (nothing issued, so allowed), draft a new one.
  await post('SalesInvoice', h.name, 'cancel');
  const again = await invoice('2026-06-12');
  const sends = fake.sends.length;
  await sweepAndRun();
  const rec = await issueOf(fyo, again);
  t.deepEqual(
    [rec?.status, rec?.series, fake.sends.length - sends],
    ['issued', 'C26TAA', 1],
    'cancelled; the new one is issued (template 1, series C26TAA: 1C26TAA), sent once'
  );
  const left = await run('get_einvoice_status', {});
  t.notOk(
    left.invoices.some((e: Any) => e.invoice === h.name),
    'the cancelled one leaves the list'
  );
  t.end();
});

test('r156: neither template nor series: held, naming both', async (t) => {
  const h = await heldUnder(
    { einvoiceTemplate: ' ', einvoiceSeries: '' },
    true
  );
  t.deepEqual(
    [h.queued, h.sent, h.st.reason, h.st.symbolIssues],
    [false, 0, 'no-symbol', ['templateMissing', 'seriesMissing']]
  );
  t.equal(
    h.st.reasonText,
    `Not issued: when this invoice was approved, no template (mẫu số) or series (ký hiệu) was set, so it has no symbol (${SYMBOL_RULE}). Setting them now doesn't change this invoice: it was approved without them. To issue it: the owner sets both in Settings; ${REDO}. ${STALE}`
  );
  t.end();
});

test('r156: a series and no template, signed before Settings refused it: held, naming the template', async (t) => {
  const h = await heldUnder(
    { einvoiceTemplate: ' ', einvoiceSeries: 'C26TAA' },
    true
  );
  t.deepEqual(
    [h.queued, h.sent, h.st.reason, h.st.symbolIssues],
    [false, 0, 'no-symbol', ['templateMissing']]
  );
  t.match(
    h.st.reasonText,
    /^Not issued: when this invoice was approved, no template \(mẫu số\) was set, so it has no symbol .* Setting the template now doesn't change this invoice: it was approved without one\. To issue it: the owner sets the template in Settings; then this invoice is cancelled/
  );
  t.end();
});

test('r156: a pair that breaks the symbol rule, signed before core r107 (template 2, series 1C26TAA): held, naming the fault', async (t) => {
  const h = await heldUnder(
    { einvoiceTemplate: '2', einvoiceSeries: '1C26TAA' },
    true
  );
  t.deepEqual(
    [h.queued, h.sent, h.st.reason, h.st.symbolIssues],
    [false, 0, 'no-symbol', ['templateDigit']]
  );
  t.equal(
    h.st.reasonText,
    `Not issued: when this invoice was approved, the template was 2 and the series 1C26TAA, which make no symbol. The series starts with a digit other than the template’s (Circular 91/2026 Art. 4: a one-digit template, then the series), so one of the two is wrong. Changing them now doesn't change this invoice: it was approved with them. To issue it: the owner corrects them in Settings; ${REDO}. ${STALE}`
  );
  t.end();
});

test('r156: a credit note approved with no series: held; its invoice’s e-invoice stays issued; credit-note words', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const original = await invoice('2026-06-15');
  await sweepAndRun();
  t.equal(
    (await issueOf(fyo, original))?.status,
    'issued',
    'the invoice is issued'
  );
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: original,
    date: '2026-06-16',
  });
  await post('SalesInvoice', cn.name);
  // agent r207b: approved before request_approval refused it.
  await fyo.db.update('AccountingSettings', { einvoiceSeries: '' } as never);
  await signedWithPair(cn.name, { einvoiceSeries: '' });
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  const st = await statusOf(cn.name);
  t.deepEqual(
    [
      queued.includes(cn.name),
      fake.sends.length - sends,
      st.kind,
      st.reason,
      st.symbolIssues,
    ],
    [false, 0, 'adjusting', 'no-symbol', ['seriesMissing']],
    'never sent'
  );
  t.match(
    st.reasonText,
    /^Not issued: when this credit note was approved, no series \(ký hiệu\) was set.* Setting the series now doesn't change this credit note: it was approved without one\. To issue it: the owner sets the series in Settings; then this credit note is cancelled \(nothing was issued; its invoice's e-invoice stays issued\) and a new credit note is drafted against the invoice, both for the owner's approval\./
  );
  t.equal(
    (await issueOf(fyo, original))?.status,
    'issued',
    'the invoice’s e-invoice is untouched'
  );
  await setSettings(ON);
  t.end();
});

test('r156 (Product/UX case 6): approved, not posted; the series then changed: the approval is stale', async (t) => {
  // agent r207b: a request with no series is refused (EINVOICE_NO_SYMBOL,
  // testEInvoiceNoSymbol207), so this one is approved with a series that
  // is then cleared, the other way round: what was signed moved all the same.
  await setSettings(ON);
  const name = await invoice('2026-06-18', { post: false });
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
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
  t.equal(out.status, 200, 'approved');
  await fyo.db.update('AccountingSettings', { einvoiceSeries: '' } as never);
  const code = await invokeAgentTool(fyo, 'submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  }).then(
    () => 'posted',
    (e: Any) => String(e?.code)
  );
  t.deepEqual(
    [code, Number(await fyo.getValue('SalesInvoice', name, 'submitted'))],
    ['APPROVAL_STALE', 0],
    'not posted: it needs approving again, as the words say'
  );
  t.end();
});

/* ---- tools r156c (core r113, core's Product/UX S4-3; words-r156c): a series signed for another year ---- */

/**
 * Rewrites a posted invoice's signed block as one approved before core r113:
 * no `symbol` key, the series as stored then (with its year).
 */
async function signedBeforeR113(name: string, series: string) {
  const raw = (await fyo.getValue(
    'SalesInvoice',
    name,
    'einvoiceSnapshot'
  )) as string;
  const block = JSON.parse(raw) as Record<string, unknown>;
  delete block.symbol;
  block.series = series;
  await fyo.db.update('SalesInvoice', {
    name,
    einvoiceSnapshot: JSON.stringify(block),
  } as never);
}

/** Posts an invoice dated `date`, signs it as before r113, sweeps, runs. */
async function oldBlock(date: string, series: string) {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const name = await invoice(date, { post: false });
  await post('SalesInvoice', name);
  await signedBeforeR113(name, series);
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  return {
    name,
    queued: queued.includes(name),
    sent: fake.sends.length - sends,
    record: await issueOf(fyo, name),
    st: await statusOf(name),
  };
}

test('r156c: the hold reads the signed symbol: a block from r113 on carries it, null when none', async (t) => {
  await setSettings(ON);
  const held = await invoice('2026-06-20', { post: false });
  await post('SalesInvoice', held);
  // agent r207b: signed with no series before request_approval refused it.
  await signedWithPair(held, { einvoiceSeries: '' });
  const ok = await invoice('2026-06-20', { post: false });
  await post('SalesInvoice', ok);
  // agent r207b: the stored row (the held one's block was rewritten).
  const symbolOf = async (n: string) =>
    (
      JSON.parse(
        (
          (await fyo.db.getAllRaw('SalesInvoice', {
            fields: ['einvoiceSnapshot'],
            filters: { name: n },
          })) as { einvoiceSnapshot: string }[]
        )[0].einvoiceSnapshot
      ) as Any
    ).symbol;
  t.deepEqual(
    [await symbolOf(held), await symbolOf(ok)],
    [null, '1C26TAA'],
    'signed: null with no series, 1C26TAA with one'
  );
  const queued = await sweepAndRun();
  t.deepEqual(
    [queued.includes(held), queued.includes(ok)],
    [false, true],
    'the one with no symbol is held, the other sent'
  );
  t.end();
});

test('r156c: approved before r113 with C25TAA, dated 2026: held, seriesYear, no Settings step', async (t) => {
  const h = await oldBlock('2026-06-12', 'C25TAA');
  t.deepEqual(
    [h.queued, h.sent, h.record, h.st.state, h.st.reason, h.st.symbolIssues],
    [false, 0, null, 'not-issued', 'no-symbol', ['seriesYear']],
    'never queued or sent'
  );
  t.deepEqual(
    [h.st.heldTemplate, h.st.heldSeries, h.st.heldSeriesYear, h.st.nextSymbol],
    ['1', 'C25TAA', 2025, '1C26TAA'],
    'the page’s facts: the signed pair, the year it names, the symbol a new one gets'
  );
  t.equal(
    h.st.reasonText,
    `Not issued: when this invoice was approved, its series was C25TAA, which names 2025, but the invoice is dated in 2026, so it has no symbol for its own year (${SYMBOL_RULE}). Nothing in Settings needs changing: the series is now kept without its year. To issue it: this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval; the new one's symbol comes from Settings: 1C26TAA for a date in 2026.`
  );
  t.notOk(
    h.st.reasonText.includes('stale'),
    'no stale sentence: nothing in Settings changes'
  );

  // The way out: cancel, a new one under 1C26TAA, sent once.
  await post('SalesInvoice', h.name, 'cancel');
  const again = await invoice('2026-06-12');
  const sends = fake.sends.length;
  await sweepAndRun();
  const rec = await issueOf(fyo, again);
  t.deepEqual(
    [rec?.status, rec?.series, fake.sends.length - sends],
    ['issued', 'C26TAA', 1],
    'the new one is issued under its own year, sent once'
  );
  t.end();
});

test('r156c (Product/UX): a later year (C27TAA on 2026-12-31) and the seven-character form (1C25TAA on 2026): held', async (t) => {
  const later = await oldBlock('2026-12-31', 'C27TAA');
  t.deepEqual(
    [later.queued, later.sent, later.st.symbolIssues, later.st.heldSeriesYear],
    [false, 0, ['seriesYear'], 2027]
  );
  t.match(
    later.st.reasonText,
    /its series was C27TAA, which names 2027, but the invoice is dated in 2026,/
  );
  const seven = await oldBlock('2026-06-12', '1C25TAA');
  t.deepEqual(
    [seven.queued, seven.sent, seven.st.symbolIssues, seven.st.heldSeriesYear],
    [false, 0, ['seriesYear'], 2025]
  );
  t.end();
});

test('r156c: approved before r113 with C26TAA, dated 2026: its year is right, sent as signed', async (t) => {
  const h = await oldBlock('2026-06-12', 'C26TAA');
  t.deepEqual(
    [h.queued, h.sent, h.record?.status, h.record?.series],
    [true, 1, 'issued', 'C26TAA'],
    'sent once, as signed'
  );
  t.end();
});

test('r156c (Product/UX): a credit note signed before r113 for another year: held, credit-note words', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const original = await invoice('2026-06-15');
  await sweepAndRun();
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: original,
    date: '2026-06-16',
  });
  await post('SalesInvoice', cn.name);
  await signedBeforeR113(cn.name, 'C25TAA');
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  const st = await statusOf(cn.name);
  t.deepEqual(
    [
      queued.includes(cn.name),
      fake.sends.length - sends,
      st.kind,
      st.symbolIssues,
    ],
    [false, 0, 'adjusting', ['seriesYear']],
    'never sent'
  );
  t.equal(
    st.reasonText,
    `Not issued: when this credit note was approved, its series was C25TAA, which names 2025, but the credit note is dated in 2026, so it has no symbol for its own year (${SYMBOL_RULE}). Nothing in Settings needs changing: the series is now kept without its year. To issue it: this credit note is cancelled (nothing was issued; its invoice's e-invoice stays issued) and a new credit note is drafted against the invoice, both for the owner's approval; the new credit note's symbol comes from Settings: 1C26TAA for a date in 2026.`
  );
  t.equal(
    (await issueOf(fyo, original))?.status,
    'issued',
    'the invoice’s e-invoice is untouched'
  );
  t.end();
});

test('r156c (Product/UX): seriesYear after a Settings change: the new one’s symbol is Settings’ as they are now', async (t) => {
  const h = await oldBlock('2026-06-12', 'C25TAA');
  await setSettings({ einvoiceTemplate: '2', einvoiceSeries: 'CTAB' });
  const st = await statusOf(h.name);
  t.deepEqual(
    [st.symbolIssues, st.heldTemplate, st.heldSeries, st.nextSymbol],
    [['seriesYear'], '1', 'C25TAA', '2C26TAB'],
    'held under what was signed; the new one under Settings now'
  );
  t.match(
    st.reasonText,
    /the new one's symbol comes from Settings: 2C26TAB for a date in 2026\.$/
  );
  await setSettings(ON);
  t.end();
});

/* ---- core r118 (#114 option B; words-r118, Product/UX's S4s): a signed symbol whose series today's checks refuse ---- */

/**
 * Rewrites a posted invoice's signed block as one approved between core
 * r113 and r116c: the symbol signed (1X26TAA), the series as Settings held
 * it then (XTAA), which core r116c's first-letter check now refuses.
 */
async function signedRefused(
  name: string,
  symbol = '1X26TAA',
  series = 'XTAA'
) {
  const raw = (await fyo.getValue(
    'SalesInvoice',
    name,
    'einvoiceSnapshot'
  )) as string;
  const block = JSON.parse(raw) as Record<string, unknown>;
  block.symbol = symbol;
  block.series = series;
  await fyo.db.update('SalesInvoice', {
    name,
    einvoiceSnapshot: JSON.stringify(block),
  } as never);
}

const X_FAULT = symbolIssueSentences(['seriesFirst'], 'X26TAA');

test('core r118: a signed 1X26TAA (approved before r116c) is held while e-invoicing is on: never queued or sent; a good signed one is sent', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const held = await invoice('2026-06-12', { post: false });
  await post('SalesInvoice', held);
  await signedRefused(held);
  const good = await invoice('2026-06-12', { post: false });
  await post('SalesInvoice', good);
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  t.deepEqual(
    [queued.includes(held), queued.includes(good), fake.sends.length - sends],
    [false, true, 1],
    'the refused one held, the good one (1C26TAA) sent once'
  );
  t.equal((await issueOf(fyo, good))?.status, 'issued', 'the good one issued');
  t.equal(await issueOf(fyo, held), null, 'no record for the held one');
  const st = await statusOf(held);
  t.deepEqual(
    [st.state, st.reason, st.symbolIssues, st.heldSymbol, st.heldSeries],
    ['not-issued', 'no-symbol', ['seriesFirst'], '1X26TAA', 'XTAA'],
    'not issued, no-symbol, the fault and the signed symbol'
  );
  t.equal(
    st.reasonText,
    `Not issued: this invoice was approved with the symbol 1X26TAA, and today's checks refuse its series. ${X_FAULT} It won't be sent with that symbol. To issue it: this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval; the new one's symbol comes from Settings: 1C26TAA.`,
    'the held reason (Product/UX: the series as in the symbol; no stale sentence)'
  );

  // A second sweep: still held.
  t.notOk((await sweepAndRun()).includes(held), 'a later sweep holds it too');

  // The way out: cancel, a new one under 1C26TAA, sent once.
  await post('SalesInvoice', held, 'cancel');
  const again = await invoice('2026-06-12');
  const before = fake.sends.length;
  await sweepAndRun();
  const rec = await issueOf(fyo, again);
  t.deepEqual(
    [rec?.status, rec?.series, fake.sends.length - before],
    ['issued', 'C26TAA', 1],
    'the way out: the new one is issued under C26TAA, sent once'
  );
  t.end();
});

test('core r118 (Product/UX S4-3): Settings still give the refused series: the held reason says to correct it first', async (t) => {
  await setSettings(ON);
  const held = await invoice('2026-06-13', { post: false });
  await post('SalesInvoice', held);
  await signedRefused(held);
  // Saved before core r116c: the save check refuses XTAA now.
  await fyo.db.update('AccountingSettings', {
    einvoiceSeries: 'XTAA',
  } as never);
  const st = await statusOf(held);
  t.equal(
    st.reasonText,
    `Not issued: this invoice was approved with the symbol 1X26TAA, and today's checks refuse its series. ${X_FAULT} It won't be sent with that symbol. To issue it: the owner corrects the series in Settings first (it is still XTAA there); then this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval.`
  );
  // The series passes, the template doesn't (books saved before core
  // r107): nothing about the series in Settings, and no next symbol.
  await fyo.db.update('AccountingSettings', {
    einvoiceTemplate: 'A',
    einvoiceSeries: 'CTAA',
  } as never);
  t.equal(
    (await statusOf(held)).reasonText,
    `Not issued: this invoice was approved with the symbol 1X26TAA, and today's checks refuse its series. ${X_FAULT} It won't be sent with that symbol. To issue it: this invoice is cancelled (nothing was issued) and a new one is drafted in its place, both for the owner's approval.`,
    'a template fault in Settings: not "still" the series'
  );
  await setSettings(ON);
  t.end();
});

test('core r118 (Product/UX S4-3): a credit note signed with 1X26TAA: held, with its own way out; its invoice untouched', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const original = await invoice('2026-06-15');
  await sweepAndRun();
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: original,
    date: '2026-06-16',
  });
  await post('SalesInvoice', cn.name);
  await signedRefused(cn.name);
  const sends = fake.sends.length;
  const queued = await sweepAndRun();
  const st = await statusOf(cn.name);
  t.deepEqual(
    [queued.includes(cn.name), fake.sends.length - sends, st.kind, st.reason],
    [false, 0, 'adjusting', 'no-symbol'],
    'never sent'
  );
  t.equal(
    st.reasonText,
    `Not issued: this credit note was approved with the symbol 1X26TAA, and today's checks refuse its series. ${X_FAULT} It won't be sent with that symbol. To issue it: this credit note is cancelled (nothing was issued; its invoice's e-invoice stays issued) and a new credit note is drafted against the invoice, both for the owner's approval; the new credit note's symbol comes from Settings: 1C26TAA.`
  );
  t.equal(
    (await issueOf(fyo, original))?.status,
    'issued',
    'the invoice’s e-invoice is untouched'
  );
  t.end();
});

test('core r118: a record queued before the hold, never sent: refused at send (PACIOLI_SERIES_REFUSED), and again on retry; Settings variant', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const name = await invoice('2026-06-14', { post: false });
  await post('SalesInvoice', name);
  // Queued under the old rule (the sweep trusted the signed symbol), then
  // the block reads as approved before r116c.
  t.ok((await sweep(fyo)).includes(name), 'queued');
  await signedRefused(name);
  const sends = fake.sends.length;
  await runWorker(fyo, deps);
  const rec = await issueOf(fyo, name);
  t.deepEqual(
    [rec?.status, rec?.errorCode, fake.sends.length - sends],
    ['refused', 'PACIOLI_SERIES_REFUSED', 0],
    'refused here; nothing sent'
  );
  t.equal(
    rec?.errorMessage,
    `Sales Invoice ${name} was approved with the symbol 1X26TAA, whose series today's checks refuse: nothing was sent. Cancel it and draft it again under the series in Settings.`
  );

  await fyo.db.update('AccountingSettings', {
    einvoiceSeries: 'XTAA',
  } as never);
  await retryIssue(fyo, name, {
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'synthetic retry',
  });
  await runWorker(fyo, deps);
  const again = await issueOf(fyo, name);
  t.deepEqual(
    [again?.status, again?.errorCode, fake.sends.length - sends],
    ['refused', 'PACIOLI_SERIES_REFUSED', 0],
    'a retry: refused the same; still nothing sent'
  );
  t.equal(
    again?.errorMessage,
    `Sales Invoice ${name} was approved with the symbol 1X26TAA, whose series today's checks refuse: nothing was sent. The owner corrects the series in Settings first (it is still XTAA there); then cancel it and draft it again.`,
    'Settings still give XTAA: correct it first'
  );
  await setSettings(ON);
  t.end();
});

test('core r118: a record sent once (no reply) is looked up first: found, it is issued; found nowhere, it is refused, not sent again', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const who2 = {
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'synthetic retry',
  };
  const once = async (script: 'timeout-before' | 'timeout-after') => {
    const name = await invoice('2026-06-18', { post: false });
    await post('SalesInvoice', name);
    fake.script(script);
    await sweepAndRun();
    t.equal(
      (await issueOf(fyo, name))?.status,
      'unknown',
      `${script}: unknown`
    );
    await signedRefused(name);
    const sends = fake.sends.length;
    await retryIssue(fyo, name, who2);
    await runWorker(fyo, deps);
    return { rec: await issueOf(fyo, name), sends: fake.sends.length - sends };
  };
  const lost = await once('timeout-after');
  t.deepEqual(
    [lost.rec?.status, lost.rec?.errorCode ?? null, lost.sends],
    ['issued', null, 0],
    'issued at the provider before the hold: the lookup finds it; issued, nothing sent again'
  );
  const none = await once('timeout-before');
  t.deepEqual(
    [none.rec?.status, none.rec?.errorCode, none.sends],
    ['refused', 'PACIOLI_SERIES_REFUSED', 0],
    'the provider has none: refused, not sent again'
  );
  // core r119 (core-verify r86 S4-2, mutant R86c): the audit says it was
  // refused after the lookup found nothing.
  const last = (none.rec?.events ?? [])[(none.rec?.events ?? []).length - 1];
  t.deepEqual(
    [last?.event, last?.detail],
    ['not-sent', { code: 'PACIOLI_SERIES_REFUSED', afterLookup: 'not-found' }],
    'the last event: not-sent, after a lookup that found nothing'
  );
  t.end();
});

/* ---- core r119 (#114, core-verify r86 S3-1): a series signed in lower case is sent in capitals ---- */

test('core r119: a block signed before core r116 with a lower-case series (c26taa; its symbol 1c26taa or 1C26TAA) is sent and issued in capitals', async (t) => {
  creds = CREDS;
  provider = fake;
  await setSettings(ON);
  const sentAs = async (symbol: string) => {
    const name = await invoice('2026-06-19', { post: false });
    await post('SalesInvoice', name);
    const raw = (await fyo.getValue(
      'SalesInvoice',
      name,
      'einvoiceSnapshot'
    )) as string;
    const block = JSON.parse(raw) as Record<string, unknown>;
    block.series = 'c26taa';
    block.symbol = symbol;
    await fyo.db.update('SalesInvoice', {
      name,
      einvoiceSnapshot: JSON.stringify(block),
    } as never);
    const queued = await sweepAndRun();
    const rec = await issueOf(fyo, name);
    const request = JSON.parse(
      String(
        (
          (await fyo.db.getAllRaw('EInvoiceIssue', {
            fields: ['request'],
            filters: { invoice: name },
          })) as { request: string }[]
        )[0]?.request ?? '{}'
      )
    ) as { series?: string };
    return [queued.includes(name), request.series, rec?.status, rec?.series];
  };
  t.deepEqual(
    await sentAs('1c26taa'),
    [true, 'C26TAA', 'issued', 'C26TAA'],
    'signed 1c26taa: sent and issued as C26TAA'
  );
  t.deepEqual(
    await sentAs('1C26TAA'),
    [true, 'C26TAA', 'issued', 'C26TAA'],
    'signed 1C26TAA with the series c26taa: the same'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
