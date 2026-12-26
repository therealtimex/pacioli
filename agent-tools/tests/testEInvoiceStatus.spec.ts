/**
 * Pacioli #114 round 3 (lead tools-task r132): reading e-invoices.
 * `get_einvoice_status`, `preview_einvoice` and `GET /api/view/einvoices`,
 * against the fake provider. No network.
 *
 * - Off: every invoice is not-issued (einvoicing-off); the list is empty; a
 *   preview is still built (with the stored template and series).
 * - On: a draft, one dated before einvoiceFrom, one with a series already:
 *   not-issued, each with its reason (the sweep's own rule); a posted one:
 *   not-queued-yet, and its preview is byte for byte the request the sweep
 *   then stores (the same SHA-256).
 * - Cancelled (verifier-2 r96 S3 1): posted, then cancelled before the
 *   sweep: not-issued (cancelled), and not in the list as waiting.
 * - tools r138 (task 114p's gap 1): the list holds the posted invoices from
 *   einvoiceFrom that won't be issued (`not-issued`, with the reason: one
 *   posted while off, one with a series already), so `counts['not-issued']`
 *   and `state=not-issued` find them; a draft, a cancelled one and one dated
 *   before the start day stay out.
 * - tools r138 (task 114p's gap 2): a refused record whose invoice is then
 *   cancelled in the books: still `refused` (the record's state), with
 *   `invoiceCancelled: true`, so the page offers no retry (the retry is
 *   refused); every other row says `invoiceCancelled: false`.
 * - After the worker: issued (series, number, codes), refused (the
 *   provider's code); the list by date, filtered by state and dates, with
 *   counts and a limit; the stored request once a record exists.
 * - Read-only: nothing sent, queued or written; no credential in any answer.
 * - The view: the same answer for the owner; a bad state 400.
 * - A preview for a company outside Vietnam is refused (verifier-2 r96
 *   S3 2): BUSINESS_RULE_VIOLATION, EINVOICE_NOT_VIETNAM.
 *
 * Synthetic names only (rule 9).
 */
import test from 'tape';
import { createHash } from 'crypto';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  issueOf,
  retryIssue,
  RetryRefused,
  runWorker,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import { installProvider, uninstallProvider } from '../einvoice/registry';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-einvstatus-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = {
  username: '0109999999-st',
  password: 'fake-status-pass-QRSTUVWXYZ-4567',
};
const fake = new FakeEInvoiceProvider(CREDS);
fake.dedupe = false;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => CREDS,
  timeoutMs: 150,
};

const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
let seq = 0;
const k = (l: string) => `einvst-${l}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await invokeAgentTool(fyo, tool, input);
    return null;
  } catch (e) {
    const err = e as Any;
    return { code: err.code, reason: err.details?.reason ?? null };
  }
};
const status = (input: Record<string, unknown> = {}) =>
  run('get_einvoice_status', input);
const preview = (invoice: string) => run('preview_einvoice', { invoice });
const view = (query: Record<string, string>) =>
  handleViewRequest(
    {
      method: 'GET',
      route: 'einvoices',
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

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

const PARTY = 'Công ty Cổ phần Khách Trạng Thái';
const ITEM = 'Dịch vụ kiểm tra mẫu';

async function invoice(date: string, opts: { post?: boolean } = {}) {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 1, rate: '2500000', tax: 'VAT-10-OUT' }],
  });
  if (opts.post !== false) await post(d.name);
  return d.name as string;
}

async function setSettings(values: Record<string, unknown>) {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync(values as never);
}

const issueRows = async () =>
  (await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, { fields: ['*'] }))
    .length;

const n: Record<string, string> = {};
// core r113b: the year of the company's today (its symbol's year).
let TODAY_YEAR = 0;

test('setup: a customer with a tax code, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const { companyToday } = await import('models/companyTimeZone');
  TODAY_YEAR = Number((await companyToday(fyo)).slice(0, 4));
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
    rate: '2500000',
  });
  t.pass('ready');
});

test('off: not-issued (einvoicing-off), an empty list; a preview is still built', async (t) => {
  n.off = await invoice('2026-05-02');
  await setSettings({ einvoiceTemplate: '1', einvoiceSeries: '1C26TBB' });
  const one = await status({ invoice: n.off });
  const list = await status();
  const p = await preview(n.off);
  t.deepEqual(
    [
      one.einvoicing,
      [one.state, one.reason, one.issue],
      [list.total, list.invoices],
      [p.source, p.wouldIssue, p.reason, p.request.template, p.request.series],
    ],
    [
      { on: false },
      ['not-issued', 'einvoicing-off', null],
      [0, []],
      // core r113: stored as CTBB; the preview's series takes the
      // invoice's year (einvoiceSymbolFor).
      ['built', false, 'einvoicing-off', '1', 'C26TBB'],
    ],
    'off: says so; the preview uses the stored template and series'
  );
});

test('on: each invoice not to issue says why; a posted one waits for the sweep', async (t) => {
  await setSettings({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceFrom: '2026-05-01',
  });
  n.before = await invoice('2026-04-30');
  n.draft = await invoice('2026-05-03', { post: false });
  n.series = await invoice('2026-05-04');
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.series,
    invoiceSeries: '1C26TXX',
  });
  n.posted = await invoice('2026-05-05');
  const rows: Any[] = [];
  for (const x of [n.before, n.draft, n.series, n.off, n.posted])
    rows.push(await status({ invoice: x }));
  t.deepEqual(
    rows.map((r) => [r.invoice, r.state, r.reason, !!r.reasonText]),
    [
      [n.before, 'not-issued', 'before-einvoice-from', true],
      [n.draft, 'not-issued', 'draft', true],
      [n.series, 'not-issued', 'has-series', true],
      [n.off, 'not-issued', 'not-signed', true],
      [n.posted, 'not-queued-yet', null, false],
    ],
    'before the start day, a draft, a series already, posted while off (its approval signed no e-invoice): not issued, with the reason; posted: not queued yet'
  );
  t.deepEqual(
    rows[0].einvoicing,
    {
      on: true,
      provider: 'fake',
      // tools r149 (Product/UX r148 S4): its name, not only its id.
      providerName: 'Fake provider (tests)',
      providerInstalled: true,
      environment: 'sandbox',
      template: '1',
      // core r113: stored without its year (typed 1C26TBB). r113b: the
      // symbol for the company's today, and its year.
      series: 'CTBB',
      symbol: `1C${String(TODAY_YEAR % 100).padStart(2, '0')}TBB`,
      symbolYear: TODAY_YEAR,
      symbolIssue: null,
      symbolIssues: [],
      from: '2026-05-01',
    },
    'the settings as shown (never the account)'
  );
  const list = await status();
  const notIssued = await status({ state: 'not-issued' });
  t.deepEqual(
    [
      list.total,
      list.invoices.map((e: Any) => [e.invoice, e.state, e.reason]),
      [list.counts['not-queued-yet'], list.counts['not-issued']],
      notIssued.invoices.map((e: Any) => [e.invoice, !!e.reasonText]),
    ],
    [
      3,
      [
        [n.off, 'not-issued', 'not-signed'],
        [n.series, 'not-issued', 'has-series'],
        [n.posted, 'not-queued-yet', null],
      ],
      [1, 2],
      [
        [n.off, true],
        [n.series, true],
      ],
    ],
    'the list: the posted one waiting; posted ones not to issue, with why (tools r138: the one posted while off, core-dev S3-1, and one with a series); never a draft or one before the start day'
  );
});

test('cancelled: posted, then cancelled before the sweep: not-issued (cancelled), not in the list', async (t) => {
  n.cancelled = await invoice('2026-05-02');
  await post(n.cancelled, 'cancel');
  const s = await status({ invoice: n.cancelled });
  const p = await preview(n.cancelled);
  const list = await status();
  t.deepEqual(
    [
      [s.state, s.reason, !!s.reasonText],
      [p.wouldIssue, p.reason],
      list.invoices.map((e: Any) => e.invoice),
    ],
    [
      ['not-issued', 'cancelled', true],
      [false, 'cancelled'],
      [n.off, n.series, n.posted],
    ],
    'not issued, reason cancelled; the preview would not issue it; the list never holds it'
  );
});

test('preview: a draft and a posted one; the posted one is exactly what the sweep stores', async (t) => {
  const d = await preview(n.draft);
  const p = await preview(n.posted);
  const before = [await issueRows(), fake.sends.length];
  t.deepEqual(
    [
      [d.source, d.wouldIssue, d.reason],
      d.request.lines.map((l: Any) => [l.quantity, l.amount, l.vatRate]),
      d.request.totals,
      [p.source, p.wouldIssue, p.reason],
      [p.request.buyer.taxId, p.request.seller.taxId, p.request.issueDate],
      /^Preview: nothing was sent or queued/.test(p.preview),
    ],
    [
      ['built', false, 'draft'],
      [[1, '2500000.00', 10]],
      { beforeVat: '2500000.00', vat: '250000.00', total: '2750000.00' },
      ['built', true, null],
      ['0312345678', '0109999999', '2026-05-05'],
      true,
    ],
    'a draft: its lines, VAT and totals, reason draft; posted: it would be issued'
  );
  await sweep(fyo);
  const row = (await fyo.db.get(
    ModelNameEnum.EInvoiceIssue,
    `EINV-${n.posted}-original`
  )) as Any;
  t.deepEqual(
    [
      p.requestSha256,
      createHash('sha256').update(JSON.stringify(p.request)).digest('hex'),
    ],
    [row.requestSha256, row.requestSha256],
    'the preview built before the sweep is the request the sweep stored (same SHA-256)'
  );
  t.deepEqual(before, [0, 0], 'previews wrote and sent nothing');
  const again = await preview(n.posted);
  t.deepEqual(
    [again.source, again.wouldIssue, again.reason, again.requestSha256],
    ['stored', false, null, row.requestSha256],
    'once a record exists: the stored request'
  );
  // The customer's tax code changes after the record: the stored request
  // keeps the one it was built with; a draft's preview has the new one.
  const party = await fyo.doc.getDoc('Party', PARTY, {
    skipDocumentCache: true,
  });
  await party.setAndSync({ taxId: '0399999999' });
  const storedNow = await preview(n.posted);
  const draftNow = await preview(n.draft);
  await party.setAndSync({ taxId: '0312345678' });
  t.deepEqual(
    [
      storedNow.request.buyer.taxId,
      storedNow.requestSha256,
      draftNow.request.buyer.taxId,
    ],
    ['0312345678', row.requestSha256, '0399999999'],
    'stored: the request as kept, not built again; a draft: built now'
  );
});

test('after the worker: issued and refused; the list filtered, counted and limited', async (t) => {
  await runWorker(fyo, deps);
  // verifier-2 r96b S3: the provider's words name the account; the
  // read-only test below finds it in no answer (stored masked).
  fake.script(
    `refused:BUYER_TAXCODE:the buyer's tax code isn't registered (account ${CREDS.username})`
  );
  n.refused = await invoice('2026-05-06');
  await sweep(fyo);
  await runWorker(fyo, deps);
  const issued = await status({ invoice: n.posted });
  const refused = await status({ invoice: n.refused });
  const rec = (await issueOf(fyo, n.posted))!;
  t.deepEqual(
    [
      issued.state,
      [issued.issue.series, issued.issue.number, issued.issue.lookupCode],
      !!issued.issue.authorityCode,
      issued.issue.events.map((e: Any) => e.event),
    ],
    [
      'issued',
      [rec.series, rec.number, rec.lookupCode],
      true,
      ['queued', 'looking-up', 'sending', 'issued'],
    ],
    'issued: series, number, lookup code, the authority code, the events'
  );
  t.deepEqual(
    [refused.state, refused.issue.errorCode, refused.reason],
    ['refused', 'BUYER_TAXCODE', null],
    'refused: the provider’s code'
  );
  const all = await status();
  const onlyRefused = await status({ state: 'refused' });
  const may5 = await status({ from: '2026-05-05', to: '2026-05-05' });
  const one = await status({ limit: 1 });
  t.deepEqual(
    [
      all.invoices.map((e: Any) => [e.invoice, e.state]),
      [all.counts.issued, all.counts.refused, all.counts['not-queued-yet']],
      onlyRefused.invoices.map((e: Any) => e.invoice),
      may5.invoices.map((e: Any) => e.invoice),
      [one.total, one.truncated, one.invoices.length],
    ],
    [
      [
        [n.off, 'not-issued'],
        [n.series, 'not-issued'],
        [n.posted, 'issued'],
        [n.refused, 'refused'],
      ],
      [1, 1, 0],
      [n.refused],
      [n.posted],
      [4, true, 1],
    ],
    'by date; counts; by state; by dates; a limit says it was cut'
  );
});

test('read-only: nothing sent or written by the tools; no credential in any answer', async (t) => {
  const before = [await issueRows(), fake.sends.length];
  const answers = [
    await status(),
    await status({ invoice: n.refused }),
    await preview(n.refused),
    await preview(n.draft),
    (await view({})).payload,
  ];
  t.deepEqual(
    [await issueRows(), fake.sends.length],
    before,
    'nothing queued, nothing sent'
  );
  const text = JSON.stringify(answers);
  t.deepEqual(
    [text.includes(CREDS.password), text.includes(CREDS.username)],
    [false, false],
    'neither the password nor the username'
  );
});

test('refusals: an unknown invoice; a bad state', async (t) => {
  t.deepEqual(
    [
      await refusal('get_einvoice_status', { invoice: 'SINV-NOPE' }),
      await refusal('preview_einvoice', { invoice: 'SINV-NOPE' }),
      (await refusal('get_einvoice_status', { state: 'lost' }))?.code,
    ],
    [
      { code: 'NOT_FOUND', reason: null },
      { code: 'NOT_FOUND', reason: null },
      'VALIDATION_ERROR',
    ],
    'NOT_FOUND; VALIDATION_ERROR'
  );
  const acc = fyo.singles.AccountingSettings as Any;
  const country = acc.country;
  acc.country = 'United States';
  let outside;
  try {
    outside = await refusal('preview_einvoice', { invoice: n.posted });
  } finally {
    acc.country = country;
  }
  t.deepEqual(
    outside,
    { code: 'BUSINESS_RULE_VIOLATION', reason: 'EINVOICE_NOT_VIETNAM' },
    'a preview for a company outside Vietnam: EINVOICE_NOT_VIETNAM'
  );
});

test('tools r138 gap 2: a refused e-invoice whose invoice is cancelled says so', async (t) => {
  const before = await status({ invoice: n.refused });
  await post(n.refused, 'cancel');
  const after = await status({ invoice: n.refused });
  const listed = (await status()).invoices.find(
    (e: Any) => e.invoice === n.refused
  );
  const retry = await retryIssue(fyo, n.refused, {
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'try again',
  }).then(
    () => null,
    (e: RetryRefused) => e.code
  );
  t.deepEqual(
    [
      [before.state, before.invoiceCancelled],
      [after.state, after.invoiceCancelled, after.issue.status],
      [listed?.state, listed?.invoiceCancelled],
      (await status({ invoice: n.posted })).invoiceCancelled,
    ],
    [
      ['refused', false],
      ['refused', true, 'refused'],
      ['refused', true],
      false,
    ],
    'the record stays refused; the row says its invoice is cancelled; others say false'
  );
  t.equal(retry, 'CONFLICT', 'the owner’s retry is refused: CONFLICT');
});

test('the view: the tool’s answer for the owner; a bad query 400', async (t) => {
  const all = await view({});
  const one = await view({ invoice: n.posted });
  const filtered = await view({ state: 'refused', limit: '5' });
  const bad = await view({ state: 'lost' });
  const backwards = await view({ from: '2026-05-06', to: '2026-05-01' });
  t.deepEqual(
    [
      [all.status, all.payload.einvoices],
      [one.status, one.payload.einvoices.state],
      [
        filtered.status,
        filtered.payload.einvoices.invoices.map((e: Any) => e.invoice),
      ],
      [bad.status, backwards.status],
    ],
    [
      [200, await status()],
      [200, 'issued'],
      [200, [n.refused]],
      [400, 400],
    ],
    'GET /api/view/einvoices: { einvoices } as get_einvoice_status returns it'
  );
});

test('tools r148 (issue 114, from core r102): the symbol as printed, Circular 91/2026: the template once', async (t) => {
  const { einvoiceSymbol } = await import('../einvoice/request');
  t.deepEqual(
    [
      einvoiceSymbol('1', 'C26TBB'),
      einvoiceSymbol('1', '1C26TBB'),
      einvoiceSymbol('2', '1C26TBB'),
      einvoiceSymbol(null, '1C26TBB'),
      einvoiceSymbol('1', null),
    ],
    ['1C26TBB', '1C26TBB', null, null, null],
    'six characters: the template in front; seven that begin with it: as stored; r149: another first digit, no template, or no series: none'
  );
  t.end();
});

test('tools r149 (Product/UX r148 S3-2): a pair that breaks Circular 91/2026 has no symbol and says why; what is sent is the stored pair', async (t) => {
  const {
    einvoiceSymbolOf,
    SYMBOL_ISSUE_TEXT,
    SYMBOL_CHECK_TEXT,
    symbolIssueText,
  } = await import('../einvoice/request');
  t.deepEqual(
    [
      symbolIssueText([]),
      symbolIssueText(['templateDigit']),
      symbolIssueText(['template', 'seriesLength']),
    ],
    [
      null,
      `${SYMBOL_ISSUE_TEXT.templateDigit} ${SYMBOL_CHECK_TEXT}`,
      `The template (mẫu số) isn’t one digit from 1 to 9 and the series (ký hiệu) isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA) (Circular 91/2026 Art. 4 and Appendix I). ${SYMBOL_CHECK_TEXT}`,
    ],
    'tools r151: none; one fault as before; a wrong template and a short series in one sentence'
  );
  // tools r150 (verifier-2 r149 S3-1): the table the page's symbolOf runs too.
  const { SYMBOL_CASES } = await import('./einvoiceSymbolCases');
  t.deepEqual(
    SYMBOL_CASES.map(([tp, sr]) => {
      const r = einvoiceSymbolOf(tp, sr);
      return [tp, sr, r.symbol, r.issues, r.issue];
    }),
    SYMBOL_CASES.map(([tp, sr, y, i]) => [tp, sr, y, i, i[0] ?? null]),
    'the symbol, or every reason there is none (the first as issue), for each pair of the shared table'
  );
  // core r107: Settings now refuse this pair at save, so it is written as
  // a pair stored before the rule would be (core r113: the series too, as
  // Settings now store it yearless).
  await fyo.db.update('AccountingSettings', {
    einvoiceTemplate: '2',
    einvoiceSeries: '1C26TBB',
  });
  try {
    const one = await status({ invoice: n.draft });
    const p = await preview(n.draft);
    t.deepEqual(
      [
        one.einvoicing.symbol,
        one.einvoicing.symbolIssue,
        one.einvoicing.symbolIssueText,
        p.request.template,
        p.request.series,
      ],
      [
        null,
        'templateDigit',
        `${SYMBOL_ISSUE_TEXT.templateDigit} ${SYMBOL_CHECK_TEXT}`,
        '2',
        '1C26TBB',
      ],
      'template 2 beside series 1C26TBB: no symbol, the reason in words; the request still sends the stored pair (the provider decides)'
    );
    // tools r150 (Product/UX r149 S4-1, S4-2): a blank template, and a series
    // of seven letters: both named, then whom to check with.
    // (a single's field set to null keeps its value: a blank one is unset)
    // core r107: Settings now refuse this pair at save, so it is stored as
    // a file written before that rule would hold it.
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: ' ',
      einvoiceSeries: 'C26TBBX',
    });
    const two = (await status({ invoice: n.draft })).einvoicing;
    t.deepEqual(
      [two.symbol, two.symbolIssue, two.symbolIssues, two.symbolIssueText],
      [
        null,
        'templateMissing',
        ['templateMissing', 'seriesLength'],
        // tools r151 (Product/UX r150 S4): both faults in one sentence,
        // the rule cited once.
        `No template (mẫu số) is set and the series (ký hiệu) isn’t four characters without the year (such as CTAA), nor six with the year’s two digits after the first letter (such as C26TAA) (Circular 91/2026 Art. 4 and Appendix I: a one-digit template, then the series with each invoice’s year). ${SYMBOL_CHECK_TEXT}`,
      ],
      'no template and a seven-letter series: both faults, in order, then whom to check with and where the pair is set'
    );
    t.equal(
      (two.symbolIssueText.match(/Circular 91\/2026/g) ?? []).length,
      1,
      'the rule is cited once'
    );
    t.ok(
      /No template \(mẫu số\) is set/.test(two.symbolIssueText) &&
        // core r113 item 3: who sets the pair (was "no owner page or agent
        // tool changes them yet", wrong since agent r205).
        /The owner sets them in Settings/.test(two.symbolIssueText),
      'the words: none set (not "isn’t one digit"), and where the pair is set'
    );
  } finally {
    await setSettings({ einvoiceTemplate: '1', einvoiceSeries: '1C26TBB' });
  }
  const { providerName, PROVIDER_NAMES } = await import('../einvoice/registry');
  installProvider({
    ...fake,
    id: 'viettel',
    name: 'Viettel (adapter)',
  } as never);
  const own = providerName('viettel');
  uninstallProvider('viettel');
  t.deepEqual(
    [
      own,
      providerName('fake'),
      providerName('viettel'),
      providerName('Viettel'),
      providerName('acme-einvoice'),
      PROVIDER_NAMES.vnpt,
      // tools r150 (verifier-2 r149 S4-1): spaces around a known id.
      providerName(' viettel '),
    ],
    [
      'Viettel (adapter)',
      'Fake provider (tests)',
      'Viettel S-Invoice',
      'Viettel S-Invoice',
      'acme-einvoice',
      'VNPT Invoice',
      'Viettel S-Invoice',
    ],
    'a provider’s name: its adapter’s, a known one by id (any case, spaces around it), else the id'
  );
  t.end();
});

test('core r107 (#114, tools r149): Settings refuse a template/series pair that breaks Circular 91/2026 at save, in words; the old way (1C26TBB beside 1) still saves; a stored pair never blocks other settings', async (t) => {
  const pair = async () => {
    const rows = (await fyo.db.getSingleValues(
      { fieldname: 'einvoiceTemplate', parent: 'AccountingSettings' },
      { fieldname: 'einvoiceSeries', parent: 'AccountingSettings' }
    )) as { fieldname: string; value: unknown }[];
    const v = (f: string) => rows.find((r) => r.fieldname === f)?.value ?? null;
    return [v('einvoiceTemplate'), v('einvoiceSeries')];
  };
  const refusal = async (values: Record<string, unknown>) => {
    try {
      await setSettings(values);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  // core r113: Settings store the series yearless now; the pair as stored
  // before r113 is written directly, so each refusal leaves it as it was.
  await fyo.db.update('AccountingSettings', {
    einvoiceTemplate: '1',
    einvoiceSeries: '1C26TBB',
  });
  t.deepEqual(await pair(), ['1', '1C26TBB'], 'stored the old way, beside 1');

  const cases: [string, Record<string, unknown>, RegExp][] = [
    [
      'a two-digit template',
      { einvoiceTemplate: '12' },
      /template \(mẫu số\) must be one digit from 1 to 9.*\(Circular 91\/2026 Art\. 4\)/,
    ],
    ['template 0', { einvoiceTemplate: '0' }, /one digit from 1 to 9/],
    [
      'no template beside a series (on)',
      { einvoiceTemplate: null },
      /No e-invoice template \(mẫu số\) is set: while e-invoicing is on, it must be one digit from 1 to 9/,
    ],
    [
      'template 2 beside a series that starts with 1',
      { einvoiceTemplate: '2' },
      /series starts with 1 but the template is 2/,
    ],
    [
      'a five-character series',
      { einvoiceSeries: 'C26TB' },
      /series \(ký hiệu\) is four characters without the year, such as CTAA/,
    ],
    [
      'a series of seven characters not led by the template',
      { einvoiceSeries: 'C26TBBX' },
      /four characters without the year/,
    ],
  ];
  for (const [what, values, words] of cases) {
    const message = await refusal(values);
    t.ok(
      message !== null && words.test(message),
      `${what}: refused in words (${message})`
    );
    t.deepEqual(await pair(), ['1', '1C26TBB'], `${what}: nothing stored`);
  }

  t.equal(
    await refusal({ einvoiceTemplate: '2', einvoiceSeries: 'C26TBB' }),
    null,
    'template 2 with the six-character series C26TBB: saved'
  );
  // core r113: stored without its year.
  t.deepEqual(await pair(), ['2', 'CTBB'], 'stored');
  t.equal(
    await refusal({ einvoiceTemplate: '1', einvoiceSeries: '1C26TBB' }),
    null,
    'back the old way (1C26TBB beside 1): saved, still readable'
  );
  const one = await status({ invoice: n.draft });
  // core r113: stored as CTBB; r113b: the read's symbol is for the
  // company's today, and the draft's request (dated 2026-05-03) prints 1
  // and C26TBB.
  t.equal(
    one.einvoicing.symbol,
    `1C${String(TODAY_YEAR % 100).padStart(2, '0')}TBB`,
    'stored yearless: the symbol for today'
  );
  t.deepEqual(
    [
      (await preview(n.draft)).request.template,
      (await preview(n.draft)).request.series,
    ],
    ['1', 'C26TBB'],
    'its symbol as printed on a 2026 invoice: 1C26TBB'
  );

  // A pair stored before this rule (written as an older version would):
  // another setting still saves; only touching the pair asks to fix it.
  await fyo.db.update('AccountingSettings', {
    einvoiceTemplate: '2',
    einvoiceSeries: '1C26TBB',
  });
  try {
    t.equal(
      await refusal({ taxId: '0109999998' }),
      null,
      'a stored pair that breaks the rule: the tax code still saves'
    );
    t.ok(
      /series starts with 1 but the template is 2/.test(
        (await refusal({ einvoiceSeries: '1C26TBC' })) ?? ''
      ),
      'touching the pair while it still breaks the rule: refused'
    );
    t.equal(await refusal({ einvoiceTemplate: '1' }), null, 'fixing it: saved');
  } finally {
    await fyo.db.update('AccountingSettings', {
      einvoiceTemplate: '1',
      einvoiceSeries: '1C26TBB',
    });
    await setSettings({ taxId: '0109999999' });
  }
  t.deepEqual(await pair(), ['1', '1C26TBB'], 'put back');

  // Off (no provider yet, as settings are filled in): a series whose
  // template isn't set yet still saves; turning e-invoicing on then asks
  // for it. (A null save leaves a single's stored value, so the half-set
  // state is written directly.)
  const provider = (
    (await fyo.db.getSingleValues({
      fieldname: 'einvoiceProvider',
      parent: 'AccountingSettings',
    })) as { value: unknown }[]
  )[0].value as string;
  await fyo.db.update('AccountingSettings', {
    einvoiceProvider: '',
    einvoiceTemplate: '',
  });
  try {
    t.equal(
      await refusal({ einvoiceSeries: 'C26TBC' }),
      null,
      'off: a series with no template yet saves'
    );
    t.ok(
      /No e-invoice template \(mẫu số\) is set: while e-invoicing is on/.test(
        (await refusal({ einvoiceProvider: provider })) ?? ''
      ),
      'turning it on (the provider) with no template: refused, in its own words'
    );
    t.ok(
      /series \(ký hiệu\) is four characters without the year/.test(
        (await refusal({ einvoiceSeries: 'C26TB' })) ?? ''
      ),
      'off, no template yet: a five-character series is still refused'
    );
  } finally {
    await fyo.db.update('AccountingSettings', {
      einvoiceProvider: provider,
      einvoiceTemplate: '1',
      einvoiceSeries: '1C26TBB',
    });
  }
  t.deepEqual(await pair(), ['1', '1C26TBB'], 'put back, on');
  t.end();
});

test('core r108 (Product/UX r107 S4-1): each Settings refusal of the pair carries its issue as a code, so a page can word it (details.coreCode for the agent)', async (t) => {
  const { toAgentToolError } = await import('../errors');
  const refused = async (values: Record<string, unknown>) => {
    try {
      await setSettings(values);
      return null;
    } catch (e) {
      return e;
    }
  };
  const codes: [string, Record<string, unknown>, string][] = [
    [
      'a two-digit template',
      { einvoiceTemplate: '12' },
      'EINVOICE_TEMPLATE_INVALID',
    ],
    [
      'no template while on',
      { einvoiceTemplate: null },
      'EINVOICE_TEMPLATE_MISSING',
    ],
    [
      'template 2 beside 1C26TBB',
      { einvoiceTemplate: '2' },
      'EINVOICE_TEMPLATE_DIGIT',
    ],
    [
      'a five-character series',
      { einvoiceSeries: 'C26TB' },
      'EINVOICE_SERIES_LENGTH',
    ],
  ];
  for (const [what, values, code] of codes) {
    const e = await refused(values);
    t.equal((e as { code?: unknown } | null)?.code, code, `${what}: ${code}`);
    const tool = toAgentToolError(e);
    t.deepEqual(
      [tool.code, (tool.details as { coreCode?: unknown }).coreCode],
      ['BUSINESS_RULE_VIOLATION', code],
      `${what}: the agent gets it as details.coreCode`
    );
  }

  // Product/UX r107 recheck S4: two faults at once are both named, and
  // `issues` lists both codes, so one save shows the owner both.
  const both: [string, Record<string, unknown>, string[], RegExp[]][] = [
    [
      'no template and a five-character series (on)',
      { einvoiceTemplate: null, einvoiceSeries: 'C26TB' },
      ['EINVOICE_TEMPLATE_MISSING', 'EINVOICE_SERIES_LENGTH'],
      [
        /No e-invoice template \(mẫu số\) is set/,
        /is four characters without the year/,
      ],
    ],
    [
      'template 12 and a five-character series',
      { einvoiceTemplate: '12', einvoiceSeries: 'C26TB' },
      ['EINVOICE_TEMPLATE_INVALID', 'EINVOICE_SERIES_LENGTH'],
      [/must be one digit from 1 to 9/, /is four characters without the year/],
    ],
  ];
  for (const [what, values, codes, words] of both) {
    const e = (await refused(values)) as {
      code?: unknown;
      issues?: unknown;
      message?: string;
    } | null;
    t.deepEqual(
      [e?.code, e?.issues],
      [codes[0], codes],
      `${what}: code the first, issues both`
    );
    t.ok(
      words.every((w) => w.test(e?.message ?? '')),
      `${what}: both in words (${e?.message})`
    );
  }
  const one = (await refused({ einvoiceSeries: 'C26TB' })) as {
    issues?: unknown;
  } | null;
  t.deepEqual(
    one?.issues,
    ['EINVOICE_SERIES_LENGTH'],
    'one fault: issues has it alone'
  );
  t.end();
});

test('core r109 (core-verify r69 S4-1): "on" is a provider and a start day: with no start day a series without a template saves; adding the start day turns it on and asks for the template', async (t) => {
  const refusal = async (values: Record<string, unknown>) => {
    try {
      await setSettings(values);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  // The provider stays; only the start day is taken away (written
  // directly: a null save leaves a single's stored value, and a date
  // single can't be stored empty, so its row goes).
  await fyo.db.delete('AccountingSettings', 'einvoiceFrom');
  await fyo.db.update('AccountingSettings', { einvoiceTemplate: '' });
  try {
    t.equal(
      await refusal({ einvoiceSeries: 'C26TBC' }),
      null,
      'a provider but no start day (off): a series with no template yet saves'
    );
    t.ok(
      /No e-invoice template \(mẫu số\) is set: while e-invoicing is on/.test(
        (await refusal({ einvoiceFrom: '2026-05-01' })) ?? ''
      ),
      'adding the start day turns it on: refused for the missing template'
    );
  } finally {
    await fyo.db.update('AccountingSettings', {
      einvoiceFrom: '2026-05-01',
      einvoiceTemplate: '1',
      einvoiceSeries: '1C26TBB',
    });
  }
  t.end();
});

test('core r113 (words-r113 item 3, Product/UX Q3): the provider sentence says who sets the pair, with no tool name', async (t) => {
  const { SYMBOL_CHECK_TEXT } = await import('models/einvoice/symbol');
  t.equal(
    SYMBOL_CHECK_TEXT,
    'Check the template and series with your provider before invoices are approved. The owner sets them in Settings; while e-invoicing is off, the agent can set them too.'
  );
  t.end();
});

test('teardown', async (t) => {
  uninstallProvider('fake');
  t.pass('done');
});

closeTestFyo(fyo, __filename);
