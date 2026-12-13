/**
 * agent r207b (#114; tools-dev's probe S2; Product/UX words-r207):
 * request_approval refuses a sales invoice (or a credit note's adjusting
 * e-invoice) whose e-invoice block, as it would be signed now, makes no
 * symbol: EINVOICE_NO_SYMBOL, in words naming the invoice and where the
 * owner fixes it; nothing is sent for approval.
 *
 * Product/UX's cases: no series; no template or series; a pair breaking
 * the symbol rule; the series set after the draft's last save (asked again without
 * a save: no refusal); a draft saved with a series, then the series
 * cleared (refused); a series stored with its year (before core r113): no
 * refusal; a credit note with no series; e-invoicing off, or dated before
 * the start: no refusal. Books saved before Settings' checks hold such
 * pairs, so they are written straight to the table, as testEInvoiceIssue
 * does. All names and figures are made up (rule 9).
 */
import test from 'tape';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { handleApprovalsRequest } from '../approverHttp';
import { listApprovalRecords } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { issueOf, runWorker, sweep, WorkerDeps } from '../einvoice/issues';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvoice-nosymbol-207';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ex',
  password: 'fake-provider-pass-ABCDEFGHIJ-0207',
};
const fake = new FakeEInvoiceProvider(CREDS);
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
let seq = 0;
const k = (l: string) => `nosym-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;
const ask = (name: string) =>
  run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
async function refused(name: string): Promise<Any> {
  try {
    await ask(name);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  return null;
}
async function post(name: string) {
  const req = await ask(name);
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
  return run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
}

const PARTY = 'Công ty Khách Mẫu Ký Hiệu';
const ITEM = 'Dịch vụ mẫu ký hiệu';
const ON = {
  einvoiceProvider: 'fake',
  einvoiceFrom: '2026-04-01',
  einvoiceTemplate: '1',
  einvoiceSeries: 'CTAA',
};

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}
/** As books saved before Settings' checks hold it: straight to the table. */
const direct = (pair: Record<string, unknown>) =>
  fyo.db.update('AccountingSettings', pair as never);
async function draft(date: string): Promise<string> {
  return (
    await run('create_draft_sales_invoice', {
      idempotencyKey: k('si'),
      ...who,
      party: PARTY,
      date,
      items: [{ item: ITEM, quantity: 1, rate: '1500000', tax: 'VAT-10-OUT' }],
    })
  ).name as string;
}
const requests = async (name: string) =>
  (await listApprovalRecords(fyo, {} as never)).filter(
    (a: Any) => a.name === name
  ).length;

test('setup: a customer with a tax code, a service; e-invoicing on (template 1, series CTAA)', async (t) => {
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
  await setSettings({ taxId: '0109999999', ...ON });
  t.pass('ready');
});

test('no series: refused in words, naming the invoice; nothing sent for approval', async (t) => {
  await direct({ einvoiceSeries: '' });
  const si = await draft('2026-06-10');
  const e = await refused(si);
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.field, e?.details?.symbolIssues],
    [
      'BUSINESS_RULE_VIOLATION',
      'EINVOICE_NO_SYMBOL',
      'name',
      ['seriesMissing'],
    ],
    'EINVOICE_NO_SYMBOL, seriesMissing'
  );
  t.equal(
    String(e?.message),
    `Sales invoice ${si} would be issued as an e-invoice, but no series (ký hiệu) is set, so it has no symbol (Circular 91/2026 Art. 4: a one-digit template, then the series with the invoice’s year). It can’t be issued as it stands, so an approval now would do nothing: the owner sets the series in Settings, under E-invoices (Vietnam); then ask for approval again. Nothing was sent for approval.`,
    'the words'
  );
  t.equal(await requests(si), 0, 'no approval record');

  // Product/UX: the series set after the draft's last save; asked again
  // without saving the draft: the block as it would be signed now.
  await setSettings({ einvoiceSeries: 'CTAA' });
  const ok = await ask(si);
  t.equal(ok.approval.status, 'pending', 'asked again, no save: requested');
  t.end();
});

test('a draft saved with a series, then the series cleared: refused', async (t) => {
  const si = await draft('2026-06-11');
  await direct({ einvoiceSeries: '' });
  const e = await refused(si);
  t.deepEqual(
    [e?.details?.reason, e?.details?.symbolIssues],
    ['EINVOICE_NO_SYMBOL', ['seriesMissing']],
    'what would be signed now has no series'
  );
  await setSettings({ einvoiceSeries: 'CTAA' });
  t.end();
});

test('no template or series; a pair breaking the symbol rule: refused, each in its words', async (t) => {
  await direct({ einvoiceTemplate: '', einvoiceSeries: '' });
  const a = await draft('2026-06-12');
  const ea = await refused(a);
  t.deepEqual(
    ea?.details?.symbolIssues,
    ['templateMissing', 'seriesMissing'],
    'neither set'
  );
  t.ok(
    String(ea?.message).includes(
      'but no template (mẫu số) or series (ký hiệu) is set'
    ) && String(ea?.message).includes('the owner sets both in Settings'),
    `in words: ${ea?.message}`
  );
  await direct({ einvoiceTemplate: '0', einvoiceSeries: 'CTAA' });
  const b = await draft('2026-06-13');
  const eb = await refused(b);
  t.deepEqual(
    [eb?.details?.symbolIssues, eb?.details?.template, eb?.details?.series],
    [['template'], '0', 'CTAA'],
    'template 0: refused'
  );
  t.ok(
    String(eb?.message).includes(
      `Sales invoice ${b} would be issued as an e-invoice, but its template 0 and series CTAA don’t make a symbol: the template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4)`
    ) && String(eb?.message).includes('the owner corrects them in Settings'),
    `in words: ${eb?.message}`
  );
  await setSettings(ON);
  t.end();
});

test('core r116c (Product/UX’s ruling): books holding a series whose first letter isn’t C or K (XTAA, saved before the check): approval refused, in the same sentence', async (t) => {
  await direct({ einvoiceSeries: 'XTAA' });
  const si = await draft('2026-06-15');
  const e = await refused(si);
  t.deepEqual(
    [e?.details?.reason, e?.details?.symbolIssues, e?.details?.series],
    ['EINVOICE_NO_SYMBOL', ['seriesFirst'], 'XTAA'],
    'EINVOICE_NO_SYMBOL, seriesFirst'
  );
  t.equal(
    String(e?.message),
    `Sales invoice ${si} would be issued as an e-invoice, but its template 1 and series XTAA don’t make a symbol: the series (ký hiệu) starts with C or K: C for invoices with the tax authority’s code, K without. “XTAA” starts with X (Circular 91/2026 Art. 4 and Appendix I). It can’t be issued as it stands, so an approval now would do nothing: the owner corrects them in Settings, under E-invoices (Vietnam); then ask for approval again. Nothing was sent for approval.`,
    'the words'
  );
  t.equal(await requests(si), 0, 'no approval record');
  await setSettings(ON);
  t.end();
});

test('not refused: a series stored with its year (before core r113); e-invoicing off; dated before the start', async (t) => {
  await direct({ einvoiceSeries: 'C25TAA' });
  const y = await draft('2026-06-14');
  t.equal(
    (await ask(y)).approval.status,
    'pending',
    'C25TAA (stored with last year) reads as CTAA: 1C26TAA, the invoice’s own year'
  );
  const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['einvoiceSnapshot'],
    filters: { name: y },
  })) as { einvoiceSnapshot: string }[];
  const snap = JSON.parse(row.einvoiceSnapshot);
  t.deepEqual(
    [snap.series, snap.symbol],
    ['C26TAA', '1C26TAA'],
    'what is signed: the series with the invoice’s year, and its symbol'
  );
  await setSettings(ON);
  const before = await draft('2026-03-20');
  await direct({ einvoiceSeries: '' });
  t.equal(
    (await ask(before)).approval.status,
    'pending',
    'dated before einvoiceFrom: not issued, so not refused'
  );
  await direct({ einvoiceProvider: '' });
  const off = await draft('2026-06-15');
  t.equal(
    (await ask(off)).approval.status,
    'pending',
    'e-invoicing off: not refused'
  );
  await setSettings(ON);
  t.end();
});

test('a till sale (Product/UX words-r207 gap): never reaches this check; refused first as a till document', async (t) => {
  const si = await draft('2026-06-17');
  await fyo.db.update('SalesInvoice', {
    name: si,
    tillSession: (
      await openTillSession(fyo, {
        cashier: 'Thu Ngân Ký Hiệu',
        openingCount: [{ denomination: 500000, count: 1 }],
      })
    ).session,
  } as never);
  await direct({ einvoiceSeries: '' });
  const e = await refused(si);
  t.deepEqual(
    [e?.code, e?.details?.reason],
    ['VALIDATION_ERROR', 'TILL_SESSION_DOCUMENTS'],
    "approved with its session's batch, not alone: no EINVOICE_NO_SYMBOL"
  );
  await setSettings(ON);
  t.end();
});

test("a credit note's adjusting e-invoice with no series: refused, as a credit note", async (t) => {
  const si = await draft('2026-06-16');
  await post(si);
  await sweep(fyo);
  await runWorker(fyo, deps);
  t.equal((await issueOf(fyo, si))?.status, 'issued', 'the original issued');
  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: si,
    date: '2026-06-20',
    lines: [{ item: ITEM, quantity: 1 }],
  });
  await direct({ einvoiceSeries: '' });
  const e = await refused(cn.name);
  t.deepEqual(
    [e?.details?.reason, e?.details?.symbolIssues],
    ['EINVOICE_NO_SYMBOL', ['seriesMissing']],
    'refused'
  );
  t.ok(
    String(e?.message).startsWith(
      `Credit note ${cn.name}’s adjusting e-invoice would be issued, but no series (ký hiệu) is set`
    ),
    `in words: ${e?.message}`
  );
  await setSettings(ON);
  t.end();
});

closeTestFyo(fyo, __filename);
