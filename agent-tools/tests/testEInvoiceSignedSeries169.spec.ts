/**
 * tools r169 (#114, verifier r83 S4-2; lead brief tools-r169): the
 * e-invoices approved with a symbol today's series checks refuse, listed by
 * get_einvoice_status's `signedSeriesCheck`, read-only.
 *
 * An approval from core r113 on signs the symbol it saw, and the sweep trusts
 * it. Books approved before core r116c's letter checks can hold 1X26TAA;
 * Settings refuse that pair now, so such blocks are written straight to the
 * table, as testEInvoiceIssue does. Cases: empty books; a signed 1X26TAA not
 * yet sent (listed, seriesFirst); a good 1C26TAA (not listed); a 1X26TAA
 * issued (listed as issued); a 1X26TAA issued under a passing series
 * (Product/UX Q3: not listed); an older block with no signed symbol, held as
 * no-symbol (not listed); the read writes nothing. Synthetic names only
 * (rule 9).
 *
 * core r118 (#114 option B, Product/UX words-r118): a signed symbol today's
 * checks refuse is held as no-symbol, never sent, so an unsent one leaves
 * this list and says so in its held reason. The issued cases are issued
 * before their blocks read as signed before core r116c, as such books
 * arise now. A record queued before the hold is tools r169b's.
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

async function post(name: string) {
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
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  await run('submit_document', {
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

test('an issued 1X26TAA is listed as issued; a good 1C26TAA is not listed; one issued under a passing series is not listed', async (t) => {
  n.issued = await invoice('2026-05-02');
  n.good = await invoice('2026-05-03');
  // Product/UX words-r169 Q3: the approval signed 1X26TAA, but the
  // provider issued it under a series that passes: not listed.
  n.issuedOk = await invoice('2026-05-03');
  // core r118: issued before the hold, then read as signed before core
  // r116c; the provider issued the first under the signed series.
  await sweep(fyo);
  await runWorker(fyo, deps);
  await signAs(n.issued, 'X26TAA', true);
  await signAs(n.issuedOk, 'X26TAA', true);
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: issueName(n.issued),
    series: 'X26TAA',
  });
  const c = await check();
  t.deepEqual(
    [c.count, c.invoices.map((i: Any) => [i.invoice, i.state, i.symbol])],
    [1, [[n.issued, 'issued', '1X26TAA']]],
    'only the refused symbol, issued'
  );
  t.equal(
    c.text,
    `${n.issued} was issued with a series that today's checks refuse (1X26TAA); a correction goes through your provider.`
  );
  t.deepEqual(
    [
      (await issueOf(fyo, n.issued))?.series,
      (await issueOf(fyo, n.issuedOk))?.status,
    ],
    ['X26TAA', 'issued'],
    'the provider issued the first under its signed series; the second is issued'
  );
});

test('core r118: a signed 1X26TAA not yet sent is held (no-symbol, the first-letter fault), so not listed', async (t) => {
  n.toSend = await invoice('2026-05-04');
  await signAs(n.toSend, 'X26TAA', true);
  // An older block (no signed symbol) with the same series: held as
  // no-symbol, never sent, so not listed.
  n.held = await invoice('2026-05-05');
  await signAs(n.held, 'X26TAA', false);
  const c = await check();
  t.deepEqual(
    c.invoices.map((i: Any) => i.invoice),
    [n.issued],
    'the held ones and the good one are not listed'
  );
  t.equal(
    c.text,
    `${n.issued} was issued with a series that today's checks refuse (1X26TAA); a correction goes through your provider.`
  );
  const toSend = await run('get_einvoice_status', { invoice: n.toSend });
  t.deepEqual(
    [toSend.reason, toSend.symbolIssues, toSend.heldSymbol],
    ['no-symbol', ['seriesFirst'], '1X26TAA'],
    'the unsent 1X26TAA: held, its fault and the signed symbol'
  );
  const held = await run('get_einvoice_status', { invoice: n.held });
  t.deepEqual(
    [held.reason, held.signedSeriesCheck.count],
    ['no-symbol', 1],
    'the older one says no-symbol; the count is book-wide in the one-invoice form too'
  );
  // Filters don't narrow it.
  t.equal((await check({ from: '2026-06-01' })).count, 1, 'book-wide');
});

test('core r118: the other letter faults (the kind letter, the last two), unsent: held, so not listed', async (t) => {
  n.kind = await invoice('2026-05-06');
  await signAs(n.kind, 'C26ZAA', true);
  n.last = await invoice('2026-05-07');
  await signAs(n.last, 'C26T1A', true);
  const c = await check();
  t.deepEqual(
    c.invoices.map((i: Any) => i.invoice),
    [n.issued],
    'only the issued one'
  );
  const view = async (name: string) => {
    const st = await run('get_einvoice_status', { invoice: name });
    return [st.reason, st.symbolIssues, st.heldSymbol];
  };
  t.deepEqual(
    [await view(n.kind), await view(n.last)],
    [
      ['no-symbol', ['seriesKind'], '1C26ZAA'],
      ['no-symbol', ['seriesLetters'], '1C26T1A'],
    ],
    'each held with its own fault'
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
