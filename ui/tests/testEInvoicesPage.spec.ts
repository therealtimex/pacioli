/**
 * Task 114p (#114 round 4, team/task/114p/brief.md): Vietnam's E-invoices
 * page, on the view `GET /api/view/einvoices` (tools r132/r133) and the
 * owner's retry `POST /api/einvoices/:invoice/retry` (tools r131), the
 * server mocked, on synthetic e-invoices only (ui/gallery/sample/
 * einvoices.ts; shared rule 9).
 * 1. every state, reason, Pacioli code and event the server has, with
 *    words in en, vi and pl (the same placeholders);
 * 2. the list: counts by state (each a filter), the state and dates in the
 *    address and sent to the view, From after To said, cut lists said, and
 *    where a missing invoice's reason is;
 * 3. e-invoicing off: one line, and nothing else;
 * 4. one invoice: each state and each reason in words; refused, the
 *    provider's words and what to do; Pacioli's own code in words;
 * 5. the retry: the owner's only (a named approver and a viewer don't see
 *    it), a reason required, sent as the owner's act, refusals said; a
 *    cancelled invoice explains there's nothing to retry;
 * 6. the invoice page: its e-invoice state and a link (Vietnam, sales
 *    invoices, e-invoicing on);
 * 7. Sales → E-invoices for a Vietnamese company only; a viewer reads it.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  EINV_AWAITING,
  EINV_ISSUED,
  EINV_LIST,
  EINV_LIST_OFF,
  EINV_NO_CREDENTIALS,
  EINV_QUEUED,
  EINV_REFUSED,
  EINV_UNKNOWN,
  EINVOICING_OFF,
  notIssued,
  one,
} from '../gallery/sample/einvoices';
import { allNodes, mountPage, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '../..');
const src = path.resolve(__dirname, '../src');
const LIST_PAGE = path.join(src, 'pages/EInvoices.vue');
const ONE_PAGE = path.join(src, 'pages/EInvoice.vue');
const DOC_PAGE = path.join(src, 'pages/DocumentPage.vue');
const TOKEN = 'synthetic-einvoice-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  return shared;
}
/** Signed in as the owner, a named approver or a viewer. */
function as(
  who: 'owner' | 'approver' | 'viewer' = 'owner',
  lang: Lang = 'en',
  country = 'Vietnam'
) {
  const s = ses();
  s.signIn(
    `${TOKEN}-${who}`,
    who === 'owner' ? 'Sample Owner' : 'Sample Person',
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'CRED-0002'
  );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-vn',
      name: 'Sample VN (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    companyView: { companyName: 'Sample VN', currency: 'VND', country },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? e.message : String(e);

/** The view and the retry, mocked: what each was asked. */
let reads: { name: string; query: Record<string, unknown> }[] = [];
let retries: { invoice: string; body: Any }[] = [];
function mocks(
  view: (name: string, query: Record<string, unknown>) => unknown,
  retry: (invoice: string, body: Any) => unknown = () => ({ issue: {} })
) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = view(name, query);
      if (out instanceof Error) throw out;
      return out;
    },
    retryEInvoice: async (_token: string, invoice: string, body: Any) => {
      retries.push({ invoice, body });
      const out = retry(invoice, body);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
}
const reset = () => {
  reads = [];
  retries = [];
};
/** The document view of a sales invoice in this status. */
const docView = (name: string, status = 'Unpaid', schemaName = 'SalesInvoice') => ({
  document: { schemaName, name, status, items: [] },
  approvals: [],
  batches: [],
});

/** A Select's change, as the browser sends it. */
async function choose(n: TestNode, value: string) {
  (n.props.onChange as (e: unknown) => void)({ target: { value } });
  await new Promise((r) => setTimeout(r, 0));
}

/** The server's own lists, read from its source (they must agree). */
function serverList(file: string, start: RegExp): string[] {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const m = start.exec(text);
  if (!m) throw new Error(`no ${start} in ${file}`);
  const rest = text.slice(m.index + m[0].length);
  const end = rest.search(/;|\] as const/);
  return [...rest.slice(0, end).matchAll(/'([a-z-]+)'/g)].map((x) => x[1]);
}

test('114p 1: every state, reason, code and event the server has, in words (en, vi, pl)', async (t) => {
  const lib = await import('../src/lib/einvoices');
  t.deepEqual(
    [...lib.EINVOICE_STATES],
    serverList('agent-tools/tools/einvoice.ts', /EINVOICE_STATES = \[/),
    'the states are the tool’s, in its order'
  );
  t.deepEqual(
    [...lib.EINVOICE_REASONS],
    serverList('agent-tools/einvoice/issues.ts', /type NotIssuedReason =/),
    'the reasons are the sweep’s (whyNotIssued)'
  );
  const issues = fs.readFileSync(
    path.join(root, 'agent-tools/einvoice/issues.ts'),
    'utf8'
  );
  t.deepEqual(
    [...issues.matchAll(/'(PACIOLI_[A-Z_]+)'/g)]
      .map((m) => m[1])
      .filter((c, i, all) => all.indexOf(c) === i)
      .sort(),
    [...lib.PACIOLI_CODES].sort(),
    'Pacioli’s own codes (nothing was sent) are the worker’s'
  );
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('einv.') || k === 'nav.einvoices'
  );
  const need = [
    ...lib.EINVOICE_STATES.map((s) => `einv.state.${s}`),
    ...lib.EINVOICE_STATES.map((s) => `einv.stateHelp.${s}`),
    ...lib.EINVOICE_REASONS.map((r) => `einv.reason.${r}`),
    ...lib.PACIOLI_CODES.map((c) => `einv.code.${c}`),
    ...lib.EINVOICE_EVENTS.map((e) => `einv.event.${e}`),
  ];
  t.deepEqual(
    need.filter((k) => !keys.includes(k)),
    [],
    'en: words for every state, what it means, reason, code and event'
  );
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => w[k] === undefined),
      [],
      `${lang}: every word of the page`
    );
    t.deepEqual(
      keys.filter(
        (k) => w[k] && params(w[k]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
  }
});

test('114p 2: the list: counts by state, filters in the address, cut lists, where a missing invoice is', async (t) => {
  as('owner');
  reset();
  const page = await mountPage(LIST_PAGE, {
    route: '/einvoices?state=refused&from=2026-10-01&to=2026-10-31',
    mocks: mocks(() => ({ einvoices: EINV_LIST })),
  });
  t.deepEqual(
    reads.map((r) => [r.name, r.query]),
    [
      [
        'einvoices',
        { state: 'refused', from: '2026-10-01', to: '2026-10-31', limit: '200' },
      ],
    ],
    'the address’s state and dates go to the view'
  );
  t.deepEqual(
    page.byTest('einvoice-count').map((n) => [n.props['data-state'], flat(n)]),
    [
      ['issued', 'Issued 1'],
      ['awaiting-code', 'Issued, awaiting the tax code 1'],
      ['queued', 'Queued 1'],
      ['sending', 'Sending 1'],
      ['refused', 'Refused 2'],
      ['unknown', 'Not known 1'],
      ['not-queued-yet', 'Next in line 1'],
    ],
    'a count per state with any, in words, in the states’ order (none of 0)'
  );
  const refusedCount = page
    .byTest('einvoice-count')
    .find((n) => n.props['data-state'] === 'refused')!;
  t.equal(refusedCount.props['aria-current'], 'true', 'the filtered state is current');
  t.equal(
    refusedCount.props.href,
    '/einvoices?from=2026-10-01&to=2026-10-31&state=refused',
    'each count filters, keeping the dates'
  );
  t.equal(
    page.one('einvoice-count-all')!.props.href,
    '/einvoices?from=2026-10-01&to=2026-10-31',
    'All drops the state only'
  );
  t.deepEqual(
    page
      .byTest('einvoice-row')
      .map((r) => [r.props['data-state'], flat(r).slice(0, 9)]),
    (EINV_LIST.invoices ?? []).map((e) => [e.state, e.invoice]),
    'one row per invoice, as the view orders them'
  );
  const issuedRow = page.byTest('einvoice-row')[0];
  t.ok(
    flat(issuedRow).includes('C26TSA 0000123') &&
      allNodes(issuedRow).some(
        (n) => n.tag === 'a' && n.props.href === '/einvoices/SINV-1001'
      ),
    'issued: its series and number; the invoice opens its e-invoice'
  );
  t.equal(
    page.text('einvoice-missing'),
    en()['einv.missing'],
    'one line says where a missing invoice’s reason is'
  );
  t.notOk(page.one('einvoice-truncated'), 'not cut: nothing said');
  t.ok(
    page.text('einvoices-settings').startsWith(
      'Issued through fake, series 1 C26TSA, for sales invoices dated from 2026-10-01.'
    ) && page.text('einvoices-settings').includes(en()['einv.sandbox']),
    'the provider, the series, the start day; the test account said'
  );

  // The state select and the dates move the address (and so the read).
  const sel = allNodes(page.root).find(
    (n) => n.tag === 'select' && n.props.id === 'einvoices-state'
  )!;
  t.deepEqual(
    allNodes(sel)
      .filter((n) => n.tag === 'option')
      .map((n) => n.props.value),
    ['', 'issued', 'awaiting-code', 'queued', 'sending', 'refused', 'unknown', 'not-queued-yet', 'not-issued'],
    'the state filter: all, or any state'
  );
  await choose(sel, 'issued');
  await page.push(page.route().fullPath);
  t.equal(page.route().query.state, 'issued', 'choosing a state puts it in the address');
  t.equal(reads.at(-1)?.query.state, 'issued', 'and reads it');
  page.unmount();

  // From after To: said on the field, not sent.
  reset();
  const odd = await mountPage(LIST_PAGE, {
    route: '/einvoices?from=2026-11-01&to=2026-10-01',
    mocks: mocks(() => ({ einvoices: EINV_LIST })),
  });
  t.ok(
    flat(odd.root).includes(en()['einv.fromAfterTo']) &&
      reads[0]?.query.to === null,
    'From after To: said, and To not sent'
  );
  odd.unmount();

  // A cut list says so.
  reset();
  const cut = await mountPage(LIST_PAGE, {
    route: '/einvoices',
    mocks: mocks(() => ({
      einvoices: { ...EINV_LIST, total: 412, truncated: true },
    })),
  });
  t.equal(
    cut.text('einvoice-truncated'),
    'The first 8 of 412 are shown. Narrow the dates to see the rest.',
    'cut: how many of how many, and what to do'
  );
  cut.unmount();
});

test('114p 3: e-invoicing off: one line saying so and how it’s turned on, nothing else', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    as('owner', lang);
    reset();
    const page = await mountPage(LIST_PAGE, {
      route: '/einvoices',
      mocks: mocks(() => ({ einvoices: EINV_LIST_OFF })),
    });
    t.equal(page.text('einvoices-off'), words(lang)['einv.off'], `${lang}: the line`);
    t.deepEqual(
      [
        page.one('einvoice-list'),
        page.one('einvoices-state'),
        page.one('einvoices-settings'),
      ],
      [null, null, null],
      `${lang}: no list, filters or settings`
    );
    page.unmount();
  }
  t.ok(
    /turns on once the company's accounting settings name its e-invoice provider and the day e-invoicing starts/.test(
      en()['einv.off']
    ),
    'en: how it’s turned on'
  );
  as('owner');
  reset();
  const detail = await mountPage(ONE_PAGE, {
    route: '/einvoices/SINV-1001',
    props: { invoice: 'SINV-1001' },
    mocks: mocks((name) =>
      name === 'einvoices'
        ? {
            einvoices: {
              einvoicing: EINVOICING_OFF,
              ...notIssued('einvoicing-off'),
            },
          }
        : docView('SINV-1001')
    ),
  });
  t.ok(
    detail.one('einvoices-off') && !detail.one('einvoice-detail'),
    'one invoice’s page too: the line, no detail'
  );
  detail.unmount();
});

/** One invoice's page, for this entry, signed in as `who`. */
async function detailOf(
  entry: Any,
  who: 'owner' | 'approver' | 'viewer' = 'owner',
  opts: { status?: string; lang?: Lang; retry?: (i: string, b: Any) => unknown } = {}
) {
  as(who, opts.lang ?? 'en');
  reset();
  let current = entry;
  const page = await mountPage(ONE_PAGE, {
    route: `/einvoices/${entry.invoice}`,
    props: { invoice: entry.invoice },
    mocks: mocks(
      (name, query) =>
        name === 'einvoices'
          ? { einvoices: one(current), query }
          : docView(entry.invoice, opts.status ?? 'Unpaid'),
      (i, b) => {
        const out = opts.retry ? opts.retry(i, b) : { issue: {} };
        if (!(out instanceof Error)) current = { ...entry, state: 'queued' };
        return out;
      }
    ),
  });
  return page;
}

test('114p 4: one invoice: each state and reason in words; refused, the provider’s words and what to do', async (t) => {
  const issued = await detailOf(EINV_ISSUED);
  t.deepEqual(
    reads.map((r) => [r.name, r.query]),
    [
      ['einvoices', { invoice: 'SINV-1001' }],
      ['document/SalesInvoice/SINV-1001', {}],
    ],
    'reads the invoice’s e-invoice and the invoice (cancelled or not)'
  );
  t.equal(issued.text('einvoice-state'), 'Issued', 'issued: in words');
  t.equal(issued.text('einvoice-help'), en()['einv.stateHelp.issued'], 'and what it means');
  t.deepEqual(
    [
      issued.text('einvoice-number'),
      issued.text('einvoice-lookup'),
      issued.text('einvoice-authority'),
    ],
    ['0000123', 'SAMPLE-LOOKUP-7Q2K', 'M1-26-SAMPLE-00123'],
    'its number, lookup code and the tax authority’s code'
  );
  t.ok(
    issued.one('einvoice-invoice-link')!.props.href === '/doc/SalesInvoice/SINV-1001',
    'a link to the invoice'
  );
  const events = issued.byTest('einvoice-event').map((n) => flat(n));
  t.deepEqual(
    [
      events.length,
      ['Queued', 'Sent to the provider', 'Issued'].every((w, i) =>
        events[i].endsWith(` ${w}`)
      ),
      events[0].startsWith('2026-10-05 09:00 (Ho Chi Minh)'),
    ],
    [3, true, true],
    `its events, when and in words (${events.join(' | ')})`
  );
  t.notOk(issued.one('einvoice-retry'), 'issued: no retry');
  issued.unmount();

  const awaiting = await detailOf(EINV_AWAITING);
  t.deepEqual(
    [awaiting.text('einvoice-state'), awaiting.text('einvoice-authority')],
    ['Issued, awaiting the tax code', 'Not back yet'],
    'awaiting the code: said, the code "Not back yet"'
  );
  awaiting.unmount();

  const queued = await detailOf(EINV_QUEUED);
  t.deepEqual(
    [queued.text('einvoice-state'), queued.text('einvoice-help')],
    ['Queued', en()['einv.stateHelp.queued']],
    'queued: said, and when it goes'
  );
  queued.unmount();

  const refused = await detailOf(EINV_REFUSED, 'viewer');
  t.ok(
    refused.text('einvoice-provider-words') ===
      'BUYER_TAX_CODE_INVALID: Mã số thuế người mua không hợp lệ (buyer tax code 0100000000 is not valid). Account *** used.',
    'refused: the provider’s code and (masked) words, as stored'
  );
  t.equal(refused.text('einvoice-todo'), en()['einv.refusedTodo'], 'and what to do');
  refused.unmount();

  const own = await detailOf(EINV_NO_CREDENTIALS);
  t.deepEqual(
    [own.text('einvoice-own-code'), own.one('einvoice-provider-words')],
    [en()['einv.code.PACIOLI_NO_CREDENTIALS'], null],
    'Pacioli’s own code (nothing sent): in words, not as the provider’s'
  );
  own.unmount();

  const unknown = await detailOf(EINV_UNKNOWN);
  t.ok(
    unknown.text('einvoice-unknown').includes(
      'Why: timeout: no answer from the provider within 90 s'
    ) && unknown.text('einvoice-unknown').includes(en()['einv.unknownTodo']),
    'not known: why, and that a retry looks it up first'
  );
  unknown.unmount();

  const lib = await import('../src/lib/einvoices');
  for (const reason of lib.EINVOICE_REASONS.filter((r) => r !== 'einvoicing-off')) {
    const p = await detailOf(notIssued(reason, 'the tool’s words'), 'owner', {
      lang: 'vi',
    });
    t.deepEqual(
      [p.text('einvoice-state'), p.text('einvoice-reason')],
      [words('vi')['einv.state.not-issued'], words('vi')[`einv.reason.${reason}`]],
      `not issued (${reason}): the reason in the session’s words (vi)`
    );
    p.unmount();
  }
  const odd = await detailOf(notIssued('a-new-reason', 'The tool’s own words.'));
  t.equal(
    odd.text('einvoice-reason'),
    'The tool’s own words.',
    'a reason the page doesn’t know: the tool’s reasonText'
  );
  odd.unmount();
});

test('114p 5: the retry: the owner’s only, with a reason; a cancelled invoice has nothing to retry', async (t) => {
  for (const who of ['approver', 'viewer'] as const) {
    const p = await detailOf(EINV_REFUSED, who);
    t.notOk(p.one('einvoice-retry'), `${who}: no retry`);
    p.unmount();
  }
  const page = await detailOf(EINV_REFUSED, 'owner');
  t.ok(page.one('einvoice-retry'), 'the owner: the retry');
  await page.click('einvoice-retry-send');
  t.deepEqual(
    [retries.length, flat(page.root).includes(en()['einv.retry.reasonRequired'])],
    [0, true],
    'no reason: not sent, and said'
  );
  const reason = page.one('einvoice-retry-reason')!;
  (reason.props.onInput as (e: unknown) => void)({
    target: { value: '  account fixed  ' },
  });
  await page.click('einvoice-retry-send');
  t.deepEqual(
    retries,
    [
      {
        invoice: 'SINV-1005',
        body: {
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'account fixed',
        },
      },
    ],
    'sent as the owner’s act, with the reason (trimmed)'
  );
  t.deepEqual(
    [page.text('einvoice-retried'), page.text('einvoice-state')],
    [en()['einv.retry.done'], 'Queued'],
    'queued again: said, and read again'
  );
  page.unmount();

  const refusedRetry = await detailOf(EINV_UNKNOWN, 'owner', {
    retry: () =>
      new ApiError(
        409,
        'CONFLICT',
        'SINV-1007’s e-invoice is queued: only a refused or unknown one is retried.'
      ),
  });
  const r2 = refusedRetry.one('einvoice-retry-reason')!;
  (r2.props.onInput as (e: unknown) => void)({ target: { value: 'try again' } });
  await refusedRetry.click('einvoice-retry-send');
  t.equal(
    refusedRetry.text('einvoice-retry-error'),
    'SINV-1007’s e-invoice is queued: only a refused or unknown one is retried.',
    'not known: retried too; the server’s refusal said'
  );
  refusedRetry.unmount();

  const cancelled = await detailOf(EINV_REFUSED, 'owner', { status: 'Cancelled' });
  t.deepEqual(
    [cancelled.one('einvoice-retry'), cancelled.text('einvoice-cancelled')],
    [null, en()['einv.cancelledNoRetry']],
    'cancelled in the books: no retry, and why'
  );
  cancelled.unmount();
});

test('114p 6: the invoice page: its e-invoice state and a link to it', async (t) => {
  const docPage = async (
    schemaName: string,
    name: string,
    entry: Any,
    country = 'Vietnam'
  ) => {
    as('owner', 'en', country);
    reset();
    const p = await mountPage(DOC_PAGE, {
      route: `/doc/${schemaName}/${name}`,
      props: { schemaName, name },
      mocks: mocks((view) =>
        view === 'einvoices'
          ? { einvoices: entry }
          : docView(name, 'Unpaid', schemaName)
      ),
    });
    return p;
  };
  const refused = await docPage('SalesInvoice', 'SINV-1005', one(EINV_REFUSED));
  t.deepEqual(
    [
      refused.text('doc-einvoice-state'),
      refused.one('doc-einvoice-link')?.props.href,
    ],
    ['Refused', '/einvoices/SINV-1005'],
    'a Vietnamese sales invoice: its e-invoice state, and a link to it'
  );
  t.ok(
    reads.some((r) => r.name === 'einvoices' && r.query.invoice === 'SINV-1005'),
    'read with ?invoice='
  );
  refused.unmount();

  const issued = await docPage('SalesInvoice', 'SINV-1001', one(EINV_ISSUED));
  t.equal(issued.text('doc-einvoice-number'), 'C26TSA 0000123', 'issued: series and number');
  issued.unmount();

  const notSigned = await docPage(
    'SalesInvoice',
    'SINV-0990',
    one(notIssued('not-signed'))
  );
  t.deepEqual(
    [notSigned.text('doc-einvoice-state'), notSigned.text('doc-einvoice-reason')],
    ['Not issued', en()['einv.reason.not-signed']],
    'not issued: why'
  );
  notSigned.unmount();

  const off = await docPage('SalesInvoice', 'SINV-0990', {
    einvoicing: EINVOICING_OFF,
    ...notIssued('einvoicing-off'),
  });
  t.notOk(off.one('doc-einvoice'), 'e-invoicing off: no card');
  off.unmount();

  const purchase = await docPage('PurchaseInvoice', 'PINV-1001', one(EINV_ISSUED));
  t.deepEqual(
    [purchase.one('doc-einvoice'), reads.some((r) => r.name === 'einvoices')],
    [null, false],
    'a purchase invoice: no card, not read'
  );
  purchase.unmount();

  const us = await docPage('SalesInvoice', 'SINV-1001', one(EINV_ISSUED), 'United States');
  t.deepEqual(
    [us.one('doc-einvoice'), reads.some((r) => r.name === 'einvoices')],
    [null, false],
    'another country: no card, not read'
  );
  us.unmount();
});

test('114p 7: Sales → E-invoices, for a Vietnamese company only; a viewer reads it', async (t) => {
  const navFor = async (country: string) => {
    as('owner', 'en', country);
    const n = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/quotes',
      mocks: mocks(() => ({})),
    });
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/einvoices'
    );
    n.unmount();
    return link ? flat(link) : null;
  };
  t.deepEqual(
    [await navFor('Vietnam'), await navFor('United States'), await navFor('Poland')],
    ['E-invoices', null, null],
    'in Sales for a Vietnamese company only'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [
      cred.viewerMayOpen('einvoices'),
      cred.viewerMayOpen('einvoice'),
      nav.ROUTE_TITLES.einvoices,
      nav.ROUTE_TITLES.einvoice,
    ],
    [true, true, 'einv.title', 'einv.title'],
    'a viewer opens both; the tab says their title'
  );
});
