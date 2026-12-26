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
  EINV_OTHER,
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
/** ui r158: the owner's closing words on a symbol warning: check, then a link. */
const ownerCheck = () =>
  `${en()['einv.symbolCheckOwner']} ${en()['einv.symbolCheckOwnerLink']}`;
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
    // The invoice page's PrintButton: never the real download, so a later
    // spec's mock of it isn't bound to this one's (ui-spec order leak).
    'lib/download': { downloadBytes() {}, downloadText() {} },
  };
}
const reset = () => {
  reads = [];
  retries = [];
};
/** The document view of a sales invoice in this status. */
const docView = (
  name: string,
  status = 'Unpaid',
  schemaName = 'SalesInvoice'
) => ({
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
        {
          state: 'refused',
          from: '2026-10-01',
          to: '2026-10-31',
          limit: '200',
        },
      ],
      [
        'einvoices',
        { state: null, from: '2026-10-01', to: '2026-10-31', limit: '1' },
      ],
    ],
    'the address’s state and dates go to the view (v2: and the counts over every state, read once for these dates)'
  );
  t.deepEqual(
    page.byTest('einvoice-count').map((n) => [n.props['data-state'], flat(n)]),
    [
      ['issued', 'Issued 1'],
      ['awaiting-code', "Issued, awaiting the tax authority's code 1"],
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
  t.equal(
    refusedCount.props['aria-current'],
    'true',
    'the filtered state is current'
  );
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
    page
      .text('einvoices-settings')
      .startsWith(
        'Issued through fake, template 1, series CTSA (invoices dated in 2026 print 1C26TSA), for sales invoices dated from 2026-10-01.'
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
    [
      '',
      'issued',
      'awaiting-code',
      'queued',
      'sending',
      'refused',
      'unknown',
      'held',
      'not-queued-yet',
    ],
    'the state filter: all, or any state the list holds (v2: not "not issued", which it never holds)'
  );
  await choose(sel, 'issued');
  await page.push(page.route().fullPath);
  t.equal(
    page.route().query.state,
    'issued',
    'choosing a state puts it in the address'
  );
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
    t.equal(
      page.text('einvoices-off'),
      words(lang)['einv.off'],
      `${lang}: the line`
    );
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
  t.equal(
    en()['einv.off'],
    "Pacioli doesn't issue e-invoices for this company yet: keep issuing them in your provider's software.",
    'en (v2, Product/UX S3 2): what to do meanwhile; no agent to ask'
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
  opts: {
    status?: string;
    lang?: Lang;
    retry?: (i: string, b: Any) => unknown;
    /** v2: the state read back after a retry (default queued). */
    afterRetry?: string;
  } = {}
) {
  as(who, opts.lang ?? 'en');
  reset();
  // ui r146: cancelled in the books is the view's invoiceCancelled.
  if (opts.status === 'Cancelled') entry = { ...entry, invoiceCancelled: true };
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
        if (!(out instanceof Error))
          current = { ...entry, state: opts.afterRetry ?? 'queued' };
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
    [['einvoices', { invoice: 'SINV-1001' }]],
    'reads the invoice’s e-invoice, which says whether it’s cancelled (ui r146: not the invoice too)'
  );
  t.equal(issued.text('einvoice-state'), 'Issued', 'issued: in words');
  t.equal(
    issued.text('einvoice-help'),
    en()['einv.stateHelp.issued'],
    'and what it means'
  );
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
    issued.one('einvoice-invoice-link')!.props.href ===
      '/doc/SalesInvoice/SINV-1001',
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
    ["Issued, awaiting the tax authority's code", 'Not back yet'],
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
  t.equal(
    refused.text('einvoice-todo'),
    en()['einv.refusedTodoReader'],
    'and what to do: for a viewer, what the owner can do (v2)'
  );
  refused.unmount();

  const own = await detailOf(EINV_NO_CREDENTIALS);
  t.deepEqual(
    [own.text('einvoice-own-code'), own.one('einvoice-provider-words')],
    [
      en()
        ['einv.code.PACIOLI_NO_CREDENTIALS'].replace(
          '{user}',
          'PACIOLI_EINVOICE_SAMPLE_VN_USER'
        )
        .replace('{password}', 'PACIOLI_EINVOICE_SAMPLE_VN_PASSWORD'),
      null,
    ],
    'Pacioli’s own code (nothing sent): in words, not as the provider’s; this company’s two secrets named (ui r146)'
  );
  own.unmount();

  const unknown = await detailOf(EINV_UNKNOWN);
  t.deepEqual(
    [
      unknown.text('einvoice-unknown-cause'),
      unknown.text('einvoice-unknown-detail'),
      unknown.text('einvoice-unknown-todo'),
    ],
    [
      "The provider didn't answer in time.",
      'timeout: no answer from the provider within 90 s',
      en()['einv.unknownTodo'],
    ],
    'not known: why in words, the server’s text under them, and that trying again looks it up first'
  );
  unknown.unmount();

  const lib = await import('../src/lib/einvoices');
  for (const reason of lib.EINVOICE_REASONS.filter(
    (r) => r !== 'einvoicing-off'
  )) {
    const p = await detailOf(notIssued(reason, 'the tool’s words'), 'owner', {
      lang: 'vi',
    });
    t.deepEqual(
      [p.text('einvoice-state'), p.text('einvoice-reason')],
      [
        words('vi')[
          reason === 'draft' ? 'einv.state.notYet' : 'einv.state.not-issued'
        ],
        // ui r158b: no-symbol with no issue codes reads as its own words
        // alone (no Settings step, no stale sentence; testUiR158 10 builds
        // the rest from symbolIssues).
        words('vi')[`einv.reason.${reason}`],
      ],
      `not issued (${reason}): the reason in the session’s words (vi)`
    );
    p.unmount();
  }
  // ui r158b (Product/UX words-r158b S4-2): the owner's "in Settings" in
  // the way out is a link to the e-invoice card; a named approver reads the
  // same words without it; seriesYear has no Settings step, so no link.
  // ui r158c (Product/UX r158b S3): the Settings step only while Settings'
  // pair as it is now makes no symbol.
  const NO_SYMBOL_NOW = {
    ...EINV_LIST.einvoicing,
    series: null,
    symbol: null,
    symbolYear: null,
    symbolIssues: [],
  };
  const held = (symbolIssues: string[], o: Record<string, unknown> = {}) => ({
    ...notIssued('no-symbol', 'the tool’s words'),
    einvoicing: NO_SYMBOL_NOW,
    symbolIssues,
    ...o,
  });
  const linkSeen: unknown[] = [];
  for (const [e, who] of [
    [held(['seriesMissing']), 'owner'],
    [held(['seriesMissing']), 'approver'],
    [
      held(['seriesYear'], {
        heldSeries: 'C25TAA',
        heldSeriesYear: 2025,
        nextSymbol: '1C26TAA',
      }),
      'owner',
    ],
    [held(['seriesMissing'], { einvoicing: EINV_LIST.einvoicing }), 'owner'],
  ] as const) {
    const p = await detailOf(e, who);
    const link = p.one('einvoice-reason-settings');
    linkSeen.push([
      link ? textOf(link).trim() : null,
      link
        ? String(
            [link, ...allNodes(link)].find((x) => x.props.href)?.props.href ??
              ''
          )
        : null,
      p.text('einvoice-reason').replace(/\s+/g, ' ').trim(),
    ]);
    p.unmount();
  }
  const lib158 = await import('../src/lib/einvoices');
  const enT = (k: string, q?: Record<string, string>) =>
    (en()[k] ?? k).replace(/\{(\w+)\}/g, (x, n: string) =>
      q && n in q ? q[n] : x
    );
  t.deepEqual(
    linkSeen,
    [
      [
        `${en()['einv.noSymbol.inSettings']};`,
        '/settings?focus=einvoice',
        lib158.noSymbolWords(held(['seriesMissing']) as Any, enT),
      ],
      [null, null, lib158.noSymbolWords(held(['seriesMissing']) as Any, enT)],
      [
        null,
        null,
        lib158.noSymbolWords(
          held(['seriesYear'], {
            heldSeries: 'C25TAA',
            heldSeriesYear: 2025,
            nextSymbol: '1C26TAA',
          }) as Any,
          enT
        ),
      ],
      [
        null,
        null,
        lib158.noSymbolWords(
          held(['seriesMissing'], { einvoicing: EINV_LIST.einvoicing }) as Any,
          enT
        ),
      ],
    ],
    'no series, the owner: “in Settings” links to the card, the words read the same; an approver: no link; seriesYear: no Settings step, no link; Settings already makes a symbol: no Settings step, no link (ui r158c)'
  );
  const odd = await detailOf(
    notIssued('a-new-reason', 'The tool’s own words.')
  );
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
    [
      retries.length,
      flat(page.root).includes(en()['einv.retry.reasonRequired']),
    ],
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
    [en()['einv.retry.done.queued'], 'Queued'],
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
  (r2.props.onInput as (e: unknown) => void)({
    target: { value: 'try again' },
  });
  await refusedRetry.click('einvoice-retry-send');
  t.equal(
    refusedRetry.text('einvoice-retry-error'),
    'SINV-1007’s e-invoice is queued: only a refused or unknown one is retried.',
    'not known: retried too; the server’s refusal said'
  );
  refusedRetry.unmount();

  const cancelled = await detailOf(EINV_REFUSED, 'owner', {
    status: 'Cancelled',
  });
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
    reads.some(
      (r) => r.name === 'einvoices' && r.query.invoice === 'SINV-1005'
    ),
    'read with ?invoice='
  );
  refused.unmount();

  const issued = await docPage('SalesInvoice', 'SINV-1001', one(EINV_ISSUED));
  t.equal(
    issued.text('doc-einvoice-number'),
    'C26TSA 0000123',
    'issued: series and number'
  );
  issued.unmount();

  const notSigned = await docPage(
    'SalesInvoice',
    'SINV-0990',
    one(notIssued('not-signed'))
  );
  t.deepEqual(
    [
      notSigned.text('doc-einvoice-state'),
      notSigned.text('doc-einvoice-reason'),
    ],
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

  const purchase = await docPage(
    'PurchaseInvoice',
    'PINV-1001',
    one(EINV_ISSUED)
  );
  t.deepEqual(
    [purchase.one('doc-einvoice'), reads.some((r) => r.name === 'einvoices')],
    [null, false],
    'a purchase invoice: no card, not read'
  );
  purchase.unmount();

  const us = await docPage(
    'SalesInvoice',
    'SINV-1001',
    one(EINV_ISSUED),
    'United States'
  );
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
    [
      await navFor('Vietnam'),
      await navFor('United States'),
      await navFor('Poland'),
    ],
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

test('114p v2 8: Product/UX’s, ui-dev’s and the verifier’s notes on v1', async (t) => {
  const lib = await import('../src/lib/einvoices');
  // S3 9: the counts stay over every state while one is filtered.
  as('owner');
  reset();
  const byState = (q: Record<string, unknown>) => {
    const rows = (EINV_LIST.invoices ?? []).filter(
      (r) => !q.state || r.state === q.state
    );
    const counts = Object.fromEntries(
      lib.EINVOICE_STATES.map((s) => [
        s,
        rows.filter((r) => r.state === s).length,
      ])
    );
    return {
      einvoices: { ...EINV_LIST, counts, total: rows.length, invoices: rows },
    };
  };
  const page = await mountPage(LIST_PAGE, {
    route: '/einvoices?state=refused',
    mocks: mocks((_n, q) => byState(q)),
  });
  t.deepEqual(
    page.byTest('einvoice-count').map((n) => n.props['data-state']),
    [
      'issued',
      'awaiting-code',
      'queued',
      'sending',
      'refused',
      'unknown',
      'not-queued-yet',
    ],
    'S3 9: on Refused, every state’s count is still there'
  );
  t.deepEqual(
    page.byTest('einvoice-row').map((r) => r.props['data-state']),
    ['refused', 'refused'],
    'and the rows are the refused ones'
  );
  const before = reads.length;
  await page.push('/einvoices?state=unknown');
  t.deepEqual(
    [
      reads.length - before,
      reads.at(-1)?.query.state,
      page.byTest('einvoice-count').length,
    ],
    [1, 'unknown', 7],
    'another state, same dates: one read (the counts kept)'
  );
  page.unmount();
  reset();
  const empty = await mountPage(LIST_PAGE, {
    route: '/einvoices?from=2027-01-01',
    mocks: mocks(() => ({
      einvoices: { ...EINV_LIST, counts: {}, total: 0, invoices: [] },
    })),
  });
  t.equal(
    empty.text('einvoice-empty'),
    'No e-invoice for these dates.',
    'S3 9: nothing for these dates says so'
  );
  empty.unmount();
  t.ok(
    /a cancelled invoice/.test(en()['einv.missing']) &&
      /approved before e-invoicing covered it/.test(en()['einv.missing']),
    'S4 10: the missing line names cancelled and not-signed invoices too'
  );

  // S3 5: Pacioli's own code: not sent, no provider to-do.
  const own = await detailOf(EINV_NO_CREDENTIALS);
  t.deepEqual(
    [own.text('einvoice-help'), own.one('einvoice-todo')],
    [en()['einv.stateHelp.notSent'], null],
    'S3 5: "not sent to the provider", without the provider’s to-do'
  );
  t.ok(
    /PACIOLI_EINVOICE_SAMPLE_VN_USER and PACIOLI_EINVOICE_SAMPLE_VN_PASSWORD/.test(
      own.text('einvoice-own-code')
    ),
    'S3 5: the two secrets named (ui r146: this company’s, sample-vn)'
  );
  own.unmount();

  // S3 7: the owner's to-do, and the settings case.
  const ownerRefused = await detailOf(EINV_REFUSED, 'owner');
  t.ok(
    ownerRefused.text('einvoice-todo') === en()['einv.refusedTodo'] &&
      /settings \(the series or the template\), correct them, then cancel/.test(
        en()['einv.refusedTodo']
      ),
    'S3 7: the owner’s to-do covers the account, the settings and the invoice'
  );
  ownerRefused.unmount();
  const readerUnknown = await detailOf(EINV_UNKNOWN, 'approver');
  t.equal(
    readerUnknown.text('einvoice-unknown-todo'),
    en()['einv.unknownTodoReader'],
    'S3 7 / S4 3: a named approver reads what the owner can do'
  );
  readerUnknown.unmount();

  // S3 4 and the verifier's note 1: cancelled: one message, no to-do.
  for (const entry of [EINV_REFUSED, EINV_UNKNOWN]) {
    const c = await detailOf(entry, 'owner', { status: 'Cancelled' });
    t.deepEqual(
      [
        c.one('einvoice-help'),
        c.one('einvoice-todo'),
        c.one('einvoice-unknown-todo'),
        c.text('einvoice-cancelled'),
        !!(c.one('einvoice-provider-words') || c.one('einvoice-unknown-cause')),
      ],
      [null, null, null, en()['einv.cancelledNoRetry'], true],
      `S3 4 (${entry.state}): cancelled replaces the help and the to-do; the provider’s words stay`
    );
    c.unmount();
  }

  // S3 6 and the verifier's note 2: why not known, in words.
  t.deepEqual(
    [
      'timeout: no answer in 300 ms',
      'ECONNREFUSED: connect ECONNREFUSED (fake provider down)',
      'the server stopped while sending: whether it was issued is checked with the provider on a retry',
      'the provider said it has this invoice but its lookup found none',
      'the provider answered neither issued nor refused',
      'something new',
      null,
    ].map((m) => lib.unknownCauseKey(m)),
    [
      'einv.unknownCause.timeout',
      'einv.unknownCause.unreachable',
      'einv.unknownCause.interrupted',
      'einv.unknownCause.lookupNone',
      'einv.unknownCause.oddAnswer',
      'einv.unknownCause.unclear',
      'einv.unknownCause.unclear',
    ],
    'S3 6: each worker message by its cause'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      lib.UNKNOWN_CAUSES.filter((c) => !words(lang)[`einv.unknownCause.${c}`]),
      [],
      `${lang}: words for every cause`
    );

  // S3 3: what trying again did, at the top.
  for (const [after, key] of [
    ['issued', 'einv.retry.done.issued'],
    ['unknown', 'einv.retry.done.unknown'],
    ['refused', 'einv.retry.done.refused'],
  ] as const) {
    const p = await detailOf(EINV_UNKNOWN, 'owner', { afterRetry: after });
    (p.one('einvoice-retry-reason')!.props.onInput as (e: unknown) => void)({
      target: { value: 'again' },
    });
    await p.click('einvoice-retry-send');
    t.deepEqual(
      [
        p.text('einvoice-retried'),
        p.before('einvoice-retried', 'einvoice-state'),
      ],
      [en()[key], true],
      `S3 3: read back ${after}: said so, above the state`
    );
    p.unmount();
  }

  // S3 8: a draft is "Not issued yet", without the not-issued help.
  const draft = await detailOf(notIssued('draft'));
  t.deepEqual(
    [draft.text('einvoice-state'), draft.one('einvoice-help')],
    ['Not issued yet', null],
    'S3 8: a draft: "Not issued yet", no "doesn’t issue" line'
  );
  draft.unmount();

  // S3 10: the read log in words.
  const cred = await import('../src/lib/credentials');
  const tr = (k: string, p: Record<string, string | number> = {}) =>
    en()[k].replace(/\{(\w+)\}/g, (_m, x) => String(p[x]));
  t.deepEqual(
    [
      cred.readText(tr, {
        route: 'einvoices',
        path: '/api/view/einvoices',
        query: { invoice: 'SINV-1004' },
      } as Any),
      cred.readText(tr, {
        route: 'einvoices',
        path: '/api/view/einvoices',
        query: { from: '2026-10-01', to: '2026-10-31', limit: '200' },
      } as Any),
    ],
    ['E-invoice, SINV-1004', 'E-invoices, 2026-10-01 – 2026-10-31'],
    'S3 10: one invoice by its name; the list with its dates'
  );
});

test('114p v2 9: the invoice page’s card: a line when refused or not known, "See why" for a draft, and a company view that comes late', async (t) => {
  const docPage = async (name: string, entry: Any) =>
    mountPage(DOC_PAGE, {
      route: `/doc/SalesInvoice/${name}`,
      props: { schemaName: 'SalesInvoice', name },
      mocks: mocks((view) =>
        view === 'einvoices' ? { einvoices: entry } : docView(name)
      ),
    });
  as('owner');
  reset();
  const refused = await docPage('SINV-1005', one(EINV_REFUSED));
  t.equal(
    refused.text('doc-einvoice-line'),
    en()['einv.card.refused'],
    'S4 7: refused says so'
  );
  refused.unmount();
  const unknown = await docPage('SINV-1007', one(EINV_UNKNOWN));
  t.equal(
    unknown.text('doc-einvoice-line'),
    en()['einv.card.unknown'],
    'S4 7: not known says so'
  );
  unknown.unmount();
  const draft = await docPage('SINV-0990', one(notIssued('draft')));
  t.deepEqual(
    [draft.text('doc-einvoice-state'), draft.text('doc-einvoice-link')],
    ['Not issued yet', 'See why'],
    'S3 8 / S4 7: a draft: not issued yet, "See why"'
  );
  draft.unmount();

  // ui-dev S3-1: a reload: the company view arrives after the page.
  as('owner');
  const s = ses();
  const view = s.session.companyView;
  s.session.companyView = null;
  reset();
  const late = await docPage('SINV-1005', one(EINV_REFUSED));
  t.deepEqual(
    [late.one('doc-einvoice'), reads.some((r) => r.name === 'einvoices')],
    [null, false],
    'no company view yet: no card, nothing read'
  );
  s.session.companyView = view;
  await new Promise((r) => setTimeout(r, 0));
  await late.push(late.route().fullPath);
  t.deepEqual(
    [
      late.text('doc-einvoice-state'),
      reads.filter((r) => r.name === 'einvoices').length,
    ],
    ['Refused', 1],
    'ui-dev S3-1: once it says Vietnam, the card is read and shown'
  );
  late.unmount();
});

test('tools r148, ui r158b (issue 114, core r113b): the settings line says the stored series and the server’s symbol with its year; the browser works none out', async (t) => {
  as('owner');
  reset();
  const page = await mountPage(LIST_PAGE, {
    route: '/einvoices?from=2026-10-01&to=2026-10-31',
    mocks: mocks(() => ({ einvoices: EINV_LIST })),
  });
  t.ok(
    page
      .text('einvoices-settings')
      .startsWith(
        'Issued through fake, template 1, series CTSA (invoices dated in 2026 print 1C26TSA), for sales invoices'
      ),
    'the series as stored, the symbol and year as the server says'
  );
  page.unmount();
  t.end();
});
test('tools r149, ui r158b (Product/UX r148 S3-2, S4): a template and series that break Circular 91/2026 Art. 4 are warned of from the server’s symbolIssues; a fault the page doesn’t know reads as the server’s words; the provider by its name', async (t) => {
  const { SYMBOL_ISSUES } = await import('../src/lib/einvoices');
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      // ui r160b: the series' letters read as Settings' sentences.
      SYMBOL_ISSUES.filter(
        (i) => !i.startsWith('series') || i === 'seriesLength'
      )
        .map((i) => `einv.symbolIssue.${i}`)
        .concat(
          'einvSettings.series.first',
          'einvSettings.series.kind',
          'einvSettings.series.letters',
          'einvSettings.series.firstIs',
          'einvSettings.series.cite',
          'einv.settingsNoSymbol',
          'einv.symbolCheck',
          'einv.symbolIssue.both',
          'einv.symbolFault.templateMissing',
          'einv.symbolFault.template'
        )
        .filter((k) => !words(lang)[k]),
      [],
      `${lang}: words for each issue and the line without a symbol`
    );
  const mount = async (einvoicing: Record<string, unknown>) => {
    as('owner');
    reset();
    return mountPage(LIST_PAGE, {
      route: '/einvoices?from=2026-10-01&to=2026-10-31',
      mocks: mocks(() => ({
        einvoices: {
          ...EINV_LIST,
          einvoicing: { ...EINV_LIST.einvoicing, ...einvoicing },
        },
      })),
    });
  };
  const seen: unknown[] = [];
  const NO = { symbol: null, symbolYear: null };
  for (const e of [
    { template: '2', series: '1CTSA', ...NO, symbolIssues: ['templateDigit'] },
    { template: '1', series: 'CABTSA', ...NO, symbolIssues: ['seriesLength'] },
    {
      template: '1',
      series: 'CTSA',
      symbol: '1C26TSA',
      symbolYear: 2026,
      symbolIssues: [],
    },
    {
      template: null,
      series: 'CTSAX',
      ...NO,
      symbolIssues: ['templateMissing', 'seriesLength'],
    },
    {
      template: '1',
      series: 'CTSA',
      ...NO,
      symbolIssues: ['somethingNew'],
      symbolIssueText: 'Server words for a new fault.',
    },
    // ui r160b (core r116c): the series' letters, the series quoted.
    {
      template: '1',
      series: 'XT1A',
      ...NO,
      symbolIssues: ['seriesFirst', 'seriesLetters'],
      symbolIssueText: 'Server words.',
    },
  ]) {
    const page = await mount(e);
    seen.push([
      page.text('einvoices-settings').split(' for sales')[0],
      page.one('einvoices-symbol-issue')
        ? page.text('einvoices-symbol-issue')
        : null,
    ]);
    page.unmount();
  }
  t.deepEqual(
    seen,
    [
      [
        'Issued through fake, template 2, series 1CTSA,',
        `${en()['einv.symbolIssue.templateDigit']} ${ownerCheck()}`,
      ],
      [
        'Issued through fake, template 1, series CABTSA,',
        `${en()['einv.symbolIssue.seriesLength']} ${ownerCheck()}`,
      ],
      [
        'Issued through fake, template 1, series CTSA (invoices dated in 2026 print 1C26TSA),',
        null,
      ],
      // tools r150 (Product/UX r149 S4-1, S4-2): none set, and two faults.
      [
        'Issued through fake, template —, series CTSAX,',
        // tools r151 (Product/UX r150 S4): one sentence, the reason once.
        `${en()['einv.symbolIssue.both'].replace(
          '{template}',
          en()['einv.symbolFault.templateMissing']
        )} ${ownerCheck()}`,
      ],
      [
        'Issued through fake, template 1, series CTSA,',
        `Server words for a new fault. ${ownerCheck()}`,
      ],
      [
        'Issued through fake, template 1, series XT1A,',
        `${en()['einvSettings.series.first']} “XT1A” starts with X. ${
          en()['einvSettings.series.letters']
        } “XT1A” ends in 1A ${
          en()['einvSettings.series.cite']
        }. ${ownerCheck()}`,
      ],
    ],
    'a joined digit, a series of no known shape: no symbol, a warning naming why, then whom to check with; a good pair: the server’s symbol, no warning; no template and a bad series: both, the template first; a fault the page doesn’t know: the server’s words'
  );
  t.ok(
    (String((seen[3] as string[])[1]).match(/so Pacioli can’t say/g) ?? [])
      .length === 1 &&
      /^No template \(mẫu số\) is set/.test(
        String(seen[3] && (seen[3] as string[])[1])
      ) &&
      /Set them in Settings\.$/.test(String((seen[3] as string[])[1])),
    'the words: none set (not "isn’t one digit"); where the pair is set, last'
  );
  // ui r158 (Product/UX r158 S4-2): the owner is sent to Settings by a
  // link; a named approver reads where the owner sets the pair.
  const owner = await mount({
    template: '2',
    series: '1CTSA',
    symbol: null,
    symbolIssues: ['templateDigit'],
  });
  const link = owner.one('einvoices-symbol-settings');
  t.deepEqual(
    [
      link ? textOf(link).trim() : null,
      String(
        link
          ? [link, ...allNodes(link)].find((x) => x.props.href)?.props.href ??
              ''
          : ''
      ),
    ],
    [en()['einv.symbolCheckOwnerLink'], '/settings?focus=einvoice'],
    'the owner: a link to the e-invoice card in Settings (Product/UX r158 S3-2)'
  );
  owner.unmount();
  as('approver');
  reset();
  const approver = await mountPage(LIST_PAGE, {
    route: '/einvoices?from=2026-10-01&to=2026-10-31',
    mocks: mocks(() => ({
      einvoices: {
        ...EINV_LIST,
        einvoicing: {
          ...EINV_LIST.einvoicing,
          template: '2',
          series: '1CTSA',
          symbol: null,
          symbolIssues: ['templateDigit'],
        },
      },
    })),
  });
  t.deepEqual(
    [
      approver.text('einvoices-symbol-issue'),
      !!approver.one('einvoices-symbol-settings'),
    ],
    [
      `${en()['einv.symbolIssue.templateDigit']} ${en()['einv.symbolCheck']}`,
      false,
    ],
    'a named approver: where the owner sets them, no link'
  );
  approver.unmount();
  const named = await mount({ providerName: 'Viettel S-Invoice' });
  t.ok(
    named
      .text('einvoices-settings')
      .startsWith('Issued through Viettel S-Invoice, template 1'),
    'the provider by its name when the server gives one (else its id, above)'
  );
  named.unmount();
  t.end();
});

test('ui r165 (Product/UX r164 S3): a held invoice whose words carry a way out has no general “not issued” help before them; plain no-symbol and other reasons keep it', async (t) => {
  const lib = await import('../src/lib/einvoices');
  const other = lib.EINVOICE_REASONS.find(
    (r) => !['draft', 'no-symbol', 'einvoicing-off'].includes(r)
  )!;
  const help = async (e: Any) => {
    const p = await detailOf(e, 'owner');
    const h = p.byTest('einvoice-help').length ? p.text('einvoice-help') : null;
    const reason = p.text('einvoice-reason');
    p.unmount();
    return [h, reason.length > 0];
  };
  const NOW = {
    ...EINV_LIST.einvoicing,
    series: null,
    symbol: null,
    symbolYear: null,
    symbolIssues: [],
  };
  t.deepEqual(
    [
      await help({
        ...notIssued('no-symbol', 'the tool’s words'),
        einvoicing: NOW,
        symbolIssues: ['seriesMissing'],
      }),
      await help({
        ...notIssued('no-symbol', 'the tool’s words'),
        einvoicing: NOW,
        symbolIssues: ['seriesFirst'],
        heldSymbol: '1X26TAA',
      }),
      await help(notIssued('no-symbol', 'the tool’s words')),
      await help(notIssued(other, 'the tool’s words')),
    ],
    [
      [null, true],
      [null, true],
      [en()['einv.stateHelp.not-issued'], true],
      [en()['einv.stateHelp.not-issued'], true],
    ],
    `held with a way out: the reason alone; plain no-symbol and ${other}: the help as before`
  );
  t.end();
});

test('another sale’s e-invoice under the number: both sides, no "Try again", and the others say what they wait for', async (t) => {
  const open = async (entry: Any, stopped: Any, lang: Lang = 'en') => {
    as('owner', lang);
    reset();
    return mountPage(ONE_PAGE, {
      route: `/einvoices/${entry.invoice}`,
      props: { invoice: entry.invoice },
      mocks: mocks(() => ({ einvoices: { ...one(entry), stopped } })),
    });
  };
  const stopped = { invoices: ['SINV-1007'] };
  const page = await open(EINV_OTHER, stopped);
  const text = page.text('einvoice-other');
  for (const k of ['why', 'stop', 'todo'])
    t.ok(text.includes(en()[`einv.other.${k}`]), k);
  t.ok(text.includes('C26TAA 0000007'));
  t.deepEqual(
    page.byTest('einvoice-other-row').map((row) =>
      allNodes(row)
        .filter((n) => n.tag === 'th' || n.tag === 'td')
        .map(flat)
    ),
    [
      ["Buyer's tax code Differs", '0100000009', '0100000008-001'],
      [
        'Customer Differs',
        'Sample Builders JSC (sample)',
        'Sample Trading Ltd (sample)',
      ],
      ['Date Differs', '2026-10-09', '2026-10-07'],
      ['Currency', 'VND', 'VND'],
      ['Total Differs', '4,400,000', '11,000,000'],
      ['VAT Differs', '400,000', '1,000,000'],
      [
        'Lines Differs',
        'Sample advice × 2: 4,000,000',
        'Sample advice × 1: 4,000,000 Sample goods × 3: 6,000,000',
      ],
    ]
  );
  for (const gone of ['einvoice-retry', 'einvoice-unknown', 'einvoice-help'])
    t.notOk(page.one(gone), `${gone} would say something else`);
  t.notOk(page.one('einvoice-waits'));
  page.unmount();

  const little = await open(
    {
      ...EINV_OTHER,
      otherInvoice: { ...EINV_OTHER.otherInvoice!, rows: [], tooLittle: true },
    },
    stopped
  );
  t.ok(little.text('einvoice-other').includes('It tells too little'));
  t.notOk(little.one('einvoice-other-rows'));
  little.unmount();

  const waits = await open(EINV_QUEUED, stopped);
  t.ok(waits.text('einvoice-waits').startsWith(en()['einv.other.waits']));
  t.equal(waits.one('einvoice-waits-link')?.props.href, '/einvoices/SINV-1007');
  t.notOk(waits.one('einvoice-help'), 'not "within a minute"');
  waits.unmount();
  const free = await open(EINV_QUEUED, null);
  t.notOk(free.one('einvoice-waits'));
  t.equal(free.text('einvoice-help'), en()['einv.stateHelp.queued']);
  const silent = await open(
    {
      ...EINV_QUEUED,
      issue: { ...EINV_QUEUED.issue!, errorCode: 'PACIOLI_NO_ANSWER' },
    },
    null
  );
  t.equal(
    silent.text('einvoice-help'),
    en()['einv.code.PACIOLI_NO_ANSWER'],
    'not "within a minute"'
  );
  silent.unmount();
  free.unmount();

  as('viewer');
  reset();
  const list = await mountPage(LIST_PAGE, {
    route: '/einvoices',
    mocks: mocks(() => ({ einvoices: { ...EINV_LIST, stopped } })),
  });
  t.equal(
    list.one('einvoices-stopped-link')?.props.href,
    '/einvoices/SINV-1007'
  );
  list.unmount();

  as('owner');
  reset();
  const doc = await mountPage(DOC_PAGE, {
    route: '/doc/SalesInvoice/SINV-1007',
    props: { schemaName: 'SalesInvoice', name: 'SINV-1007' },
    mocks: mocks((view) =>
      view === 'einvoices'
        ? { einvoices: one(EINV_OTHER) }
        : docView('SINV-1007', 'Unpaid', 'SalesInvoice')
    ),
  });
  t.equal(doc.text('doc-einvoice-line'), en()['einv.card.otherInvoice']);
  doc.unmount();
});

test('114p: leave the session as found (a later spec reads the country)', (t) => {
  const s = ses();
  s.signOut();
  Object.assign(s.session, { company: null, companyView: null, lang: 'en' });
  t.equal(s.session.companyView, null, 'no company view left behind');
  t.end();
});
