/**
 * tools r169 (#114, verifier r83 S4-2; lead brief tools-r169): the
 * e-invoices approved with a symbol today's series checks refuse, listed by
 * get_einvoice_status's `signedSeriesCheck`, read-only.
 *
 * An approval from core r113 on signs the symbol it saw, and the sweep trusts
 * it. Books approved before core r116c's letter checks can hold 1X26TAA;
 * Settings refuse that pair now, so such blocks are written straight to the
 * table, as testEInvoiceIssue does. tools r169b, on core r118's hold: an
 * unsent one is held (not listed), so a refused symbol is signed after its
 * record exists (queued before the hold), or after it was issued. Cases: empty books; a signed 1X26TAA not
 * yet sent (listed, seriesFirst); a good 1C26TAA (not listed); a 1X26TAA
 * issued (listed as issued); a 1X26TAA issued under a passing series
 * (Product/UX Q3: not listed); an older block with no signed symbol, held as
 * no-symbol (not listed); the read writes nothing. Synthetic names only
 * (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  issueName,
  issueOf,
  runWorker,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import { installProvider, uninstallProvider } from '../einvoice/registry';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-signed-series-169';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-ss',
  password: 'fake-signed-series-pass-KLMNOP-0169',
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
const k = (l: string) => `sser-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;
const check = async (input: Record<string, unknown> = {}) =>
  (await run('get_einvoice_status', input)).signedSeriesCheck;

async function post(name: string, action: 'submit' | 'cancel' = 'submit') {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'SalesInvoice',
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
  await run(action === 'cancel' ? 'cancel_document' : 'submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'SalesInvoice',
    name,
  });
}

const PARTY = 'Công ty TNHH Khách Ký Hiệu (synthetic)';
const ITEM = 'Dịch vụ thử ký hiệu (synthetic)';

async function invoice(date: string) {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' }],
  });
  await post(d.name);
  return d.name as string;
}

/**
 * As an approval before core r116c signed it: the block's series X26TAA,
 * with its symbol 1X26TAA (`signed`), or an older block with no symbol.
 */
async function signAs(name: string, series: string, signed: boolean) {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['einvoiceSnapshot'],
    filters: { name },
  })) as { einvoiceSnapshot: string }[];
  const block = JSON.parse(row.einvoiceSnapshot);
  block.template = '1';
  block.series = series;
  if (signed) block.symbol = `1${series}`;
  else delete block.symbol;
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name,
    einvoiceSnapshot: JSON.stringify(block),
  });
}

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}

const n: Record<string, string> = {};

test('setup: a customer with a tax code, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  installProvider(fake);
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
    rate: '1000000',
  });
  t.pass('ready');
});

test('empty books: count 0, no line, no invoices (off and on)', async (t) => {
  const off = await check();
  await setSettings({
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceSeries: 'C26TAA',
    einvoiceProvider: 'fake',
    einvoiceFrom: '2026-05-01',
  });
  const on = await check();
  t.deepEqual(
    [off, on],
    [
      { count: 0, text: null, invoices: [] },
      { count: 0, text: null, invoices: [] },
    ],
    'nothing to list'
  );
});

const setIssue = (invoice: string, values: Record<string, unknown>) =>
  fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: issueName(invoice),
    ...values,
  });

test('issued under a refused series: listed as issued, awaiting-code too (verifier-2 r169 S4 T2); issued under a passing series though 1X26TAA was signed: not listed; a good 1C26TAA: not listed', async (t) => {
  // As books from before core r116c: approved and issued under 1X26TAA.
  n.issued = await invoice('2026-05-02');
  n.good = await invoice('2026-05-03');
  n.issuedOk = await invoice('2026-05-03');
  n.awaiting = await invoice('2026-05-03');
  await sweep(fyo);
  await runWorker(fyo, deps);
  await signAs(n.issued, 'X26TAA', true);
  await setIssue(n.issued, { series: 'X26TAA' });
  // Product/UX words-r169 Q3: signed 1X26TAA, issued under C26TAA.
  await signAs(n.issuedOk, 'X26TAA', true);
  await setIssue(n.awaiting, { status: 'awaiting-code', series: 'C26ZAA' });
  const c = await check();
  t.deepEqual(
    [
      c.count,
      c.invoices.map((i: Any) => [i.invoice, i.state, i.symbol, i.codes]),
    ],
    [
      2,
      [
        [n.issued, 'issued', '1X26TAA', ['EINVOICE_SERIES_FIRST']],
        [n.awaiting, 'awaiting-code', '1C26ZAA', ['EINVOICE_SERIES_KIND']],
      ],
    ],
    'judged by the provider’s series'
  );
  t.deepEqual(
    [
      (await issueOf(fyo, n.issuedOk))?.status,
      (await issueOf(fyo, n.good))?.status,
    ],
    ['issued', 'issued']
  );
  t.equal(
    c.text,
    `${n.issued} (1X26TAA) and ${n.awaiting} (1C26ZAA) were issued with series that today's checks refuse; corrections go through your provider.`
  );
  // The worker asks for an awaiting code: set it back, issued under a
  // passing series, so the later steps don't turn on it.
  await setIssue(n.awaiting, { status: 'issued', series: 'C26TAA' });
  t.equal(
    (await check()).count,
    1,
    'the awaiting one, issued under C26TAA: off'
  );
});

test('core r118: an unsent signed 1X26TAA is held, so not listed; a record queued before the hold is listed, then refused at send (PACIOLI_SERIES_REFUSED) and still listed', async (t) => {
  // Queued before r118: the record exists, then the books hold 1X26TAA.
  n.toSend = await invoice('2026-05-04');
  await sweep(fyo);
  await signAs(n.toSend, 'X26TAA', true);
  // After r118: approved with 1X26TAA and never queued: held.
  n.held = await invoice('2026-05-05');
  await signAs(n.held, 'X26TAA', true);
  // An older block (no signed symbol): held as before.
  n.heldOld = await invoice('2026-05-05');
  await signAs(n.heldOld, 'X26TAA', false);
  await sweep(fyo);
  const queued = await check();
  const one = queued.invoices.find((i: Any) => i.invoice === n.toSend);
  t.deepEqual(
    one,
    {
      invoice: n.toSend,
      kind: 'original',
      date: '2026-05-04',
      state: 'queued',
      symbol: '1X26TAA',
      issues: ['seriesFirst'],
      codes: ['EINVOICE_SERIES_FIRST'],
      faultText:
        'The series (ký hiệu) starts with C or K: C for invoices with the tax authority’s code, K without. “X26TAA” starts with X (Circular 91/2026 Art. 4 and Appendix I).',
    },
    'the invoice, its date, the signed symbol, the fault'
  );
  t.deepEqual(
    queued.invoices.map((i: Any) => i.invoice),
    [n.issued, n.toSend],
    'the held ones are not listed; by date'
  );
  const words = `${n.toSend} (1X26TAA) was queued with a series that today's checks refuse, so it won't be sent. Cancel it and draft it again under the series in Settings. ${n.issued} was already issued with 1X26TAA; a correction goes through your provider.`;
  t.equal(queued.text, words, 'Product/UX words-r118: one action');
  const held = await run('get_einvoice_status', { invoice: n.held });
  t.deepEqual(
    [
      held.reason,
      held.heldSymbol,
      held.signedSeriesCheck.count,
      await issueOf(fyo, n.held),
    ],
    ['no-symbol', '1X26TAA', 2, null],
    'the held one says no-symbol, never queued; the count is book-wide in the one-invoice form too'
  );
  await runWorker(fyo, deps);
  const refused = await issueOf(fyo, n.toSend);
  const after = await check();
  t.deepEqual(
    [
      refused?.status,
      refused?.errorCode,
      after.invoices.find((i: Any) => i.invoice === n.toSend)?.state,
      after.text,
    ],
    ['refused', 'PACIOLI_SERIES_REFUSED', 'refused', words],
    'refused at send, listed with the same words'
  );
  t.equal(
    (await check({ from: '2026-06-01' })).count,
    2,
    'filters don’t narrow it'
  );
});

test('the other letter faults, several queued: the kind letter and the last two', async (t) => {
  n.kind = await invoice('2026-05-06');
  n.last = await invoice('2026-05-07');
  await sweep(fyo);
  await signAs(n.kind, 'C26ZAA', true);
  await signAs(n.last, 'C26T1A', true);
  const c = await check();
  t.deepEqual(
    c.invoices
      .filter((i: Any) => [n.kind, n.last].includes(i.invoice))
      .map((i: Any) => [i.symbol, i.state, i.codes]),
    [
      ['1C26ZAA', 'queued', ['EINVOICE_SERIES_KIND']],
      ['1C26T1A', 'queued', ['EINVOICE_SERIES_LETTERS']],
    ]
  );
  t.equal(
    c.text,
    `${n.toSend} (1X26TAA), ${n.kind} (1C26ZAA) and ${n.last} (1C26T1A) were queued with series that today's checks refuse, so they won't be sent. Cancel each and draft it again under the series in Settings. ${n.issued} was already issued with 1X26TAA; a correction goes through your provider.`,
    'several: named, one action'
  );
});

test('verifier-2 r169 S4 T1: a record not issued whose invoice is cancelled in the books leaves the list', async (t) => {
  await runWorker(fyo, deps);
  await post(n.kind, 'cancel');
  const c = await check();
  t.deepEqual(
    [
      (await issueOf(fyo, n.kind))?.status,
      c.invoices.map((i: Any) => i.invoice),
    ],
    ['refused', [n.issued, n.toSend, n.last]],
    'refused, cancelled: nothing left to do, not listed'
  );
});

test('tools r171 (verifier-2 r169b S4-1; core r118): a signed C26ZAA and C26T1A never queued are held, named, and not listed', async (t) => {
  n.heldKind = await invoice('2026-05-08');
  await signAs(n.heldKind, 'C26ZAA', true);
  n.heldLast = await invoice('2026-05-09');
  await signAs(n.heldLast, 'C26T1A', true);
  await sweep(fyo);
  const rows = [];
  for (const name of [n.heldKind, n.heldLast]) {
    const st = await run('get_einvoice_status', { invoice: name });
    rows.push([
      st.reason,
      st.symbolIssues,
      st.heldSymbol,
      await issueOf(fyo, name),
    ]);
  }
  const listed = (await check()).invoices.map((i: Any) => i.invoice);
  t.deepEqual(
    [rows, [n.heldKind, n.heldLast].filter((x) => listed.includes(x))],
    [
      [
        ['no-symbol', ['seriesKind'], '1C26ZAA', null],
        ['no-symbol', ['seriesLetters'], '1C26T1A', null],
      ],
      [],
    ],
    'held (no record), their faults and signed symbols; not listed'
  );
});

test('the read writes nothing', async (t) => {
  const dump = async () =>
    JSON.stringify(
      await Promise.all(
        [
          ModelNameEnum.SalesInvoice,
          ModelNameEnum.EInvoiceIssue,
          ModelNameEnum.AccountingLedgerEntry,
        ].map((m) => fyo.db.getAllRaw(m, { fields: ['*'], orderBy: 'name' }))
      )
    );
  const before = await dump();
  await check();
  await run('get_einvoice_status', { invoice: n.toSend });
  t.equal(await dump(), before, 'the same rows, byte for byte');
});

test('teardown', async (t) => {
  uninstallProvider('fake');
  t.pass('done');
});

closeTestFyo(fyo, __filename);
