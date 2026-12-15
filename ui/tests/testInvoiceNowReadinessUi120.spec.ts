/**
 * Issue 120, InvoiceNow slice 1 (its screen): the InvoiceNow readiness on
 * the GST F5 page (components/GstF5Sheet.vue, components/InvoiceNowReadiness.vue,
 * lib/gstF5.ts), from the view's `invoiceNow` beside the return, on
 * synthetic samples only (ui/gallery/sample/gstF5.ts). The lane's brief
 * and Product/UX's sketch:
 * - the status line in the InvoiceNow note, muted and not announced, the
 *   first state that applies (the company's details and documents, the
 *   company only, documents only, uncoded only, ready with what Pacioli
 *   can't record yet, nothing in scope), each with its link;
 * - "InvoiceNow data" after "To look at", only when not ready: the
 *   company's lacks and their way out, then the groups (correction, the
 *   customer to check, details to add) by the rules, each lack worded from
 *   its code (never the check's English), the owner's or a viewer's ways
 *   out, ten rows then Show all, the "more aren't listed" line, the
 *   closing counts;
 * - not printed, not in the CSV, not counted in "To look at";
 * - nothing without invoiceNow (a period before 1 November 2025, a company
 *   without a GST registration number), and the page passes it through;
 * - the words in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES, pack } from '../src/locales';
import type {
  GstF5InvoiceNow,
  GstF5InvoiceNowDocument,
  GstF5InvoiceNowLack,
  GstF5Return,
} from '../src/lib/gstF5';
import { amt } from '../src/lib/format';
import { gstF5Kept } from '../src/lib/gstF5';
import {
  GST_F5_BEFORE_INVOICENOW,
  IN_ALIGNED,
  IN_ALL_REVERSED,
  GST_F5_CLAIMABLE,
  GST_F5_QUARTER,
  GST_F5_UNREGISTERED,
  IN_COMPANY_ONLY,
  IN_CUSTOMERS_CREDITED,
  IN_CUSTOMERS_CREDITED_CONFIRM,
  IN_DOCUMENTS_ONLY,
  IN_MANY,
  IN_NONE,
  IN_NOT_READY,
  IN_NOTES_MARKED,
  IN_OLDER_CONFIRM,
  IN_OLDER_MANY,
  IN_OLDER_MANY_CUSTOMERS,
  IN_OLDER_MIXED,
  IN_READ_FROM,
  IN_READY,
  IN_READY_REVERSED,
  IN_REVERSED_LEAVING,
  IN_REVERSED_LONG,
  IN_REVERSED_MANY,
  IN_REVERSED_ONE,
  IN_REVERSED_PARTIAL,
  IN_REVERSED_PURCHASE,
  IN_REVERSED_TWO_NOTES,
  IN_REVERSED_UNLISTED,
  IN_STORED,
  IN_UNCODED_ONLY,
  inDoc,
  inLack,
} from '../gallery/sample/gstF5';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/GstF5Return.vue');
const SHEET = path.join(src, 'components/GstF5Sheet.vue');
const SECTION = path.join(src, 'components/InvoiceNowReadiness.vue');
const LIB = path.join(src, 'lib/gstF5.ts');
const LANGS3 = ['en', 'vi', 'pl'] as const;

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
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
    before.lang = shared.session.lang;
  }
  return shared;
}
function signedIn(role: 'owner' | 'viewer', lang: Lang = 'en') {
  const s = ses();
  if (role === 'owner')
    s.signIn('synthetic-owner-key', 'Sample Owner', 'approver', null, 'owner');
  else
    s.signIn(
      'synthetic-viewer-key',
      'Sample Viewer',
      'viewer',
      null,
      'APC-0001'
    );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-sg',
      name: 'Sample SG (sample)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
    },
    companyView: {
      companyName: 'Sample SG',
      currency: 'SGD',
      currencyDecimals: 2,
      country: 'Singapore',
      fiscalYearStart: '2026-02-01',
      fiscalYearEnd: '2027-01-31',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fill = (s: string, p: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m));
const of = (n: TestNode | null | undefined, test: string) =>
  n ? allNodes(n).filter((x) => x.props['data-test'] === test) : [];
const classes = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '').split(/\s+/);

/** The text the print sheet puts on paper: without what it hides. */
const onPaper = (n: TestNode | null | undefined): string =>
  !n
    ? ''
    : n.kind === 'text'
    ? n.text
    : classes(n).includes('gst-f5-no-print')
    ? ''
    : n.children
        .map((c) => onPaper(c))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

const mocks = (answer: () => unknown = () => ({})) => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: { view: async () => answer() },
    token: () => 'synthetic-owner-key',
    handleError: (e: unknown) => String(e),
  },
  // The real focusAfter, on every mount: the harness keeps one stand-in
  // object per mocked module for the whole process, and an import made
  // while a page is mounted gets it (sfc.ts installPageMocks). Without
  // this, a sheet first compiled after testDonors in the same shard binds
  // testDonors' focusAfter, which never calls the element's focus.
  'lib/focusHeading': { ...focusHeading },
});

async function sheet(
  invoiceNow: GstF5InvoiceNow | null,
  o: { ret?: GstF5Return; role?: 'owner' | 'viewer'; lang?: Lang } = {}
) {
  signedIn(o.role ?? 'owner', o.lang ?? 'en');
  return mountPage(SHEET, {
    props: { ret: o.ret ?? GST_F5_QUARTER, invoiceNow },
    mocks: mocks(),
  });
}
type Page = Awaited<ReturnType<typeof sheet>>;

/** #120 sweep-3a2 (the verifier's S4-5): no later test inherits a kept place. */
function forgetKept() {
  gstF5Kept.key = '';
  gstF5Kept.y = 0;
  for (const k of Object.keys(gstF5Kept.open))
    gstF5Kept.open[k as keyof typeof gstF5Kept.open] = false;
}
/** A group's block, its heading, way-out line and rows. */
function group(p: Page, g: string) {
  const block = p
    .byTest('invoice-now-group')
    .find((n) => n.props['data-group'] === g);
  return {
    block,
    title: flat(of(block, 'invoice-now-group-title')[0]),
    way: flat(of(block, 'invoice-now-group-way')[0]),
    rows: of(block, 'invoice-now-row').map((r) => ({
      name: flat(of(r, 'invoice-now-document')[0]),
      href: of(r, 'invoice-now-document')[0]?.props.href,
      date: flat(of(r, 'invoice-now-date')[0]),
      party: flat(of(r, 'invoice-now-party')[0]),
      partyTag: of(r, 'invoice-now-party')[0]?.tag,
      lacks: of(r, 'invoice-now-lack').map(flat),
      note: flat(of(r, 'invoice-now-note')[0]),
    })),
  };
}

/** A fake document for the scroll and focus of a link (no DOM in Node). */
async function followed(click: () => unknown, id: string) {
  const g = globalThis as Any;
  const was = g.document;
  const calls: string[] = [];
  const attrs: Record<string, string> = {};
  const fake = {
    tagName: 'H2',
    hasAttribute: (k: string) => k in attrs,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
    focus: () => void calls.push('focus'),
    scrollIntoView: (o: Any) => void calls.push(`scroll ${o?.block}`),
  };
  g.document = {
    ...(was ?? {}),
    getElementById: (x: string) => (x === id ? fake : null),
    querySelector: (sel: string) => (sel === `#${id}` ? fake : null),
  };
  try {
    await click();
    await new Promise((r) => setTimeout(r, 5));
  } finally {
    g.document = was;
  }
  return { calls, tabindex: attrs.tabindex };
}

test('issue 120 InvoiceNow 1: the state, the first that applies (pure)', async (t) => {
  const g = await import('../src/lib/gstF5');
  const st = (r: GstF5InvoiceNow) => g.invoiceNowStatus(r);
  t.deepEqual(
    [
      st(IN_NOT_READY),
      st(IN_COMPANY_ONLY),
      st(IN_DOCUMENTS_ONLY),
      st(IN_UNCODED_ONLY),
      st(IN_READY),
      st(IN_NONE),
    ],
    [
      {
        state: 'companyAndDocuments',
        n: 6,
        total: 14,
        uncoded: 1,
        reversed: 0,
      },
      { state: 'company', n: 0, total: 9, uncoded: 0, reversed: 0 },
      { state: 'documents', n: 3, total: 14, uncoded: 1, reversed: 0 },
      { state: 'uncoded', n: 0, total: 5, uncoded: 1, reversed: 0 },
      { state: 'ready', n: 0, total: 14, uncoded: 0, reversed: 0 },
      { state: 'none', n: 0, total: 0, uncoded: 0, reversed: 0 },
    ],
    'each sample its state; n is withLacks (not those waiting only on the company), total inScope'
  );
  t.equal(
    st({
      ...IN_COMPANY_ONLY,
      counts: {
        ...IN_COMPANY_ONLY.counts,
        inScope: 0,
        waitingOnCompany: 0,
        uncoded: 3,
      },
    }).state,
    'company',
    'the company lacking comes before the uncoded'
  );
  t.equal(
    st({
      ...IN_DOCUMENTS_ONLY,
      counts: { ...IN_DOCUMENTS_ONLY.counts, uncoded: 4 },
    }).state,
    'documents',
    'documents with lacks come before the uncoded'
  );
  t.deepEqual(
    [...g.INVOICENOW_NOT_READY],
    ['companyAndDocuments', 'company', 'documents'],
    'the three not-ready states have the section'
  );
  t.end();
});

test('issue 120 InvoiceNow 2: the groups: correction, the customer to check (S2-2), details; a mixed sale in correction; uncoded not a row; by date (pure)', async (t) => {
  const g = await import('../src/lib/gstF5');
  const sale = (lacks: Any[], more: Partial<GstF5InvoiceNowDocument> = {}) =>
    inDoc(
      'SalesInvoice',
      'S',
      '2026-03-01',
      'Sample Customer (sample)',
      lacks,
      more
    );
  const purchase = (
    lacks: Any[],
    more: Partial<GstF5InvoiceNowDocument> = {}
  ) =>
    inDoc(
      'PurchaseInvoice',
      'P',
      '2026-03-01',
      'Sample Supplier (sample)',
      lacks,
      more
    );
  const fixed = (code: string) => inLack(code, { fixed: true });
  const cases: [string, GstF5InvoiceNowDocument, string | null][] = [
    [
      'a sale, its customer’s postal code missing as posted',
      sale([fixed('PARTY_NO_POSTAL_CODE')]),
      'customer',
    ],
    [
      'a sale, its customer’s whole address and street missing as posted',
      sale([fixed('PARTY_NO_ADDRESS')]),
      'customer',
    ],
    [
      'a credit note, its customer’s country missing as posted',
      sale([fixed('PARTY_NO_COUNTRY')], { isReturn: true }),
      'customer',
    ],
    [
      'a sale, the customer’s address as posted and a line with no item name',
      sale([
        fixed('PARTY_NO_ADDRESS_LINE'),
        inLack('LINE_NO_ITEM_NAME', { lines: [2] }),
      ]),
      'correction',
    ],
    [
      'a sale, the customer’s address as posted and the company’s as posted',
      sale([fixed('COMPANY_NO_POSTAL_CODE'), fixed('PARTY_NO_POSTAL_CODE')]),
      'correction',
    ],
    [
      'a sale with no rate',
      sale([inLack('DOCUMENT_NO_EXCHANGE_RATE')]),
      'correction',
    ],
    [
      'a sale naming no customer',
      sale([inLack('PARTY_NO_NAME')]),
      'correction',
    ],
    [
      'a sale, its customer’s address read now',
      sale([inLack('PARTY_NO_POSTAL_CODE')]),
      'details',
    ],
    [
      'a purchase, its supplier’s address missing as posted',
      purchase([fixed('PARTY_NO_COUNTRY')]),
      'correction',
    ],
    [
      'a purchase, its supplier with no GST number',
      purchase([inLack('SUPPLIER_NO_GST_NUMBER')]),
      'details',
    ],
    [
      'a purchase, no GST number and the supplier’s address read now',
      purchase([inLack('SUPPLIER_NO_GST_NUMBER'), inLack('PARTY_NO_ADDRESS')]),
      'details',
    ],
    [
      'a purchase, no GST number and a negative line',
      purchase([
        inLack('SUPPLIER_NO_GST_NUMBER'),
        inLack('LINE_NEGATIVE_ON_INVOICE', { lines: [1] }),
      ]),
      'correction',
    ],
    [
      'a code new to the page',
      purchase([inLack('SOMETHING_NEW')]),
      'correction',
    ],
    [
      'uncoded',
      purchase([inLack('LINE_NO_GST_CODE', { lines: [1] })], {
        scope: 'uncoded',
      }),
      null,
    ],
    ['nothing lacking', sale([]), null],
  ];
  for (const [label, d, want] of cases)
    t.equal(g.invoiceNowGroup(d), want, `${label}: ${want ?? 'not a row'}`);
  const groups = g.invoiceNowGroups(IN_NOT_READY);
  t.deepEqual(
    {
      correction: groups.correction.map((d) => d.name),
      customer: groups.customer.map((d) => d.name),
      details: groups.details.map((d) => d.name),
    },
    {
      correction: ['SINV-2026-0036', 'PINV-2026-0019', 'SINV-2026-0040'],
      customer: ['SINV-2026-0034'],
      details: ['PINV-2026-0011', 'PINV-2026-0012'],
    },
    'the not-ready sample: each in its group, by date; the uncoded purchase is not a row'
  );
  const shuffled = g.invoiceNowGroups({
    ...IN_NOT_READY,
    documents: [...IN_NOT_READY.documents].reverse(),
  });
  t.deepEqual(
    shuffled.correction.map((d) => d.date),
    ['2026-03-18', '2026-04-02', '2026-04-15'],
    'by date within a group, whatever the order given'
  );
  t.deepEqual(
    [
      g.onlySupplierGst(groups.details),
      g.onlySupplierGst(g.invoiceNowGroups(IN_DOCUMENTS_ONLY).details),
    ],
    [true, false],
    'the details named as suppliers’ GST numbers only when they all are'
  );
  t.end();
});

test('issue 120 InvoiceNow 3: every lack worded from its code (S2-1) in en, vi and pl; an unknown code’s generic line', async (t) => {
  const g = await import('../src/lib/gstF5');
  const CODES = [
    'COMPANY_NO_UEN',
    'COMPANY_NO_ADDRESS',
    'COMPANY_NO_ADDRESS_LINE',
    'COMPANY_NO_POSTAL_CODE',
    'COMPANY_NO_COUNTRY',
    'PARTY_NO_NAME',
    'PARTY_NO_ADDRESS',
    'PARTY_NO_ADDRESS_LINE',
    'PARTY_NO_POSTAL_CODE',
    'PARTY_NO_COUNTRY',
    'SUPPLIER_NO_GST_NUMBER',
    'DOCUMENT_NO_EXCHANGE_RATE',
    'LINE_NO_GST_CODE',
    'LINE_NOT_SG_GST_CODE',
    'LINE_NO_ITEM_NAME',
    'LINE_NEGATIVE_ON_INVOICE',
    // Issue 120 in1c.
    'COMPANY_NO_PEPPOL_ID',
    'PARTY_NO_LEGAL_ID',
    'PARTY_LEGAL_ID_NOT_CONFIRMED',
    'DOCUMENT_NO_UUID',
    'LINE_NO_UNIT_CODE',
  ];
  const unknown = 'gstF5.invoiceNowData.lack.unknown';
  const missing: string[] = [];
  for (const code of CODES)
    for (const side of ['sales', 'purchase'] as const)
      for (const fixed of [false, true]) {
        const { key, plural } = g.invoiceNowLackKey(
          inLack(code, { fixed, lines: code.startsWith('LINE') ? [2] : [] }),
          side
        );
        if (key === unknown) missing.push(`${code} ${side} ${fixed}`);
        for (const lang of LANGS3) {
          const w = words(lang);
          const has = plural
            ? Object.keys(w).some((k) => k.startsWith(`${key}.`))
            : key in w;
          if (!has) missing.push(`${lang} ${key}`);
        }
      }
  t.deepEqual(
    missing,
    [],
    'each code has its own words, in every language, either side, fixed or not'
  );
  t.deepEqual(
    [
      g.invoiceNowLackKey(inLack('SOMETHING_NEW'), 'sales').key,
      g.invoiceNowLackKey(inLack('LINE_NO_GST_CODE', { lines: [] }), 'sales')
        .key,
      g.invoiceNowLackKey(inLack('PARTY_NO_ADDRESS'), null).key,
    ],
    [unknown, unknown, unknown],
    'an unknown code, a line lack naming no line, a party lack with no side: the generic line'
  );
  t.equal(
    en()[unknown],
    'Something InvoiceNow needs is missing.',
    'the generic line'
  );

  // As the section says them, owner, en.
  const docs = [
    inDoc(
      'SalesInvoice',
      'SINV-2026-0201',
      '2026-02-02',
      'Sample Customer (sample)',
      [
        inLack('PARTY_NO_NAME'),
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
        inLack('PARTY_NO_POSTAL_CODE', { fixed: true }),
        inLack('COMPANY_NO_ADDRESS_LINE', { fixed: true }),
        inLack('DOCUMENT_NO_EXCHANGE_RATE'),
        inLack('LINE_NO_GST_CODE', { lines: [2, 4] }),
        inLack('LINE_NOT_SG_GST_CODE', { lines: [3] }),
        inLack('LINE_NO_ITEM_NAME', { lines: [1, 5, 6] }),
        inLack('LINE_NEGATIVE_ON_INVOICE', { lines: [7] }),
        inLack('SOMETHING_NEW'),
      ]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0202',
      '2026-02-03',
      'Sample Supplier (sample)',
      [
        inLack('SUPPLIER_NO_GST_NUMBER'),
        inLack('PARTY_NO_ADDRESS'),
        inLack('PARTY_NO_COUNTRY'),
      ]
    ),
  ];
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    companyLacks: [
      { code: 'COMPANY_NO_UEN' },
      { code: 'COMPANY_NO_ADDRESS' },
      { code: 'COMPANY_NO_COUNTRY' },
      { code: 'SOMETHING_NEW' },
    ],
    documents: docs,
    documentsListed: 2,
    documentsToList: 2,
  };
  const p = await sheet(data);
  t.deepEqual(
    p
      .byTest('invoice-now-company-lack')
      .map((n) => flat(of(n, 'invoice-now-lack')[0])),
    [
      'Your company has no UEN.',
      'Your company has no address.',
      'Your company’s address has no country.',
      'Something InvoiceNow needs is missing.',
    ],
    'the company as it stands: the present tense; an unknown code generic'
  );
  t.deepEqual(
    group(p, 'correction').rows[0].lacks,
    [
      'It names no customer.',
      'The customer had no address when it was posted.',
      'The customer’s address had no postal code when it was posted.',
      'Your company’s address had no street line when it was posted.',
      'It is in another currency with no exchange rate, so its totals in SGD can’t be worked out.',
      'Lines 2 and 4 have no GST code.',
      'Line 3 has a tax template that isn’t an IRAS GST code.',
      'Lines 1, 5, and 6 have no item name.',
      'Line 7 has a negative price or quantity, which an invoice can’t carry.',
      'Something InvoiceNow needs is missing.',
    ],
    'a sale’s lacks, each on its line: fixed in the past tense, the lines named and joined with the locale’s “and”'
  );
  t.deepEqual(
    group(p, 'details').rows[0].lacks,
    [
      'The supplier has no GST registration number.',
      'The supplier has no address.',
      'The supplier’s address has no country.',
    ],
    'a purchase’s: the supplier, in the present tense (read now)'
  );
  p.unmount();
  const pl = await sheet(data, { lang: 'pl' });
  t.deepEqual(
    group(pl, 'correction').rows[0].lacks.slice(5, 8),
    [
      'Wiersze 2 i 4 nie mają kodu GST.',
      'Wiersz 3 ma szablon podatkowy, który nie jest kodem GST IRAS.',
      'Wiersze 1, 5 i 6 nie mają nazwy pozycji.',
    ],
    'pl: the lines joined with “i”, its plural forms'
  );
  pl.unmount();
  const vi = await sheet(data, { lang: 'vi' });
  t.deepEqual(
    [
      group(vi, 'correction').rows[0].lacks[5],
      group(vi, 'correction').rows[0].lacks[8],
      group(vi, 'details').way,
    ],
    [
      'Dòng 2 và 4 chưa có mã GST.',
      'Dòng 7 có đơn giá hoặc số lượng âm; hóa đơn không được có dòng âm.',
      'Hãy nhờ agent bổ sung thông tin còn thiếu. Các chứng từ này sẽ được cập nhật ngay.',
    ],
    'vi: joined with “và”; a negative line; the details picked up'
  );
  vi.unmount();
  t.end();
});

test('issue 120 InvoiceNow 4: the status line, each state’s words and link; in the note, muted, not announced, not on paper', async (t) => {
  const S = 'gstF5.invoiceNow.status';
  const w = en();
  const cases: [string, GstF5InvoiceNow, string, string][] = [
    [
      'the company’s details and documents',
      IN_NOT_READY,
      'Not ready: your company’s details and 6 of 14 invoices and purchases lack data InvoiceNow needs.',
      'See what’s missing',
    ],
    [
      'the company only',
      IN_COMPANY_ONLY,
      w[`${S}.company`],
      'See what’s missing',
    ],
    [
      'documents only, the uncoded one beside (it fits)',
      IN_DOCUMENTS_ONLY,
      'Not ready: 3 of 14 invoices and purchases lack data InvoiceNow needs. 1 other has lines with no GST code.',
      'See them',
    ],
    [
      'one document only',
      {
        ...IN_DOCUMENTS_ONLY,
        counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 1, uncoded: 0 },
      },
      'Not ready: 1 of 14 invoices and purchases lacks data InvoiceNow needs.',
      'See it',
    ],
    [
      'uncoded only',
      IN_UNCODED_ONLY,
      '1 invoice or purchase has lines with no GST code, so whether it’s in InvoiceNow’s scope isn’t known yet.',
      'See the lines',
    ],
    [
      'ready: the agent can make sales files, Pacioli sends none (Issue 120 L28)',
      IN_READY,
      'The 14 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
      '',
    ],
    [
      'nothing in scope',
      IN_NONE,
      'No posted invoices or purchases in this period are in InvoiceNow’s scope.',
      '',
    ],
  ];
  t.equal(
    cases[0][2],
    'Not ready: your company’s details and 6 of 14 invoices and purchases lack data InvoiceNow needs.',
    'the company and documents: n counts the documents with lacks of their own, not those waiting only on the company'
  );
  for (const [label, data, line, link] of cases) {
    const p = await sheet(data, {
      ret: data === IN_UNCODED_ONLY ? GST_F5_QUARTER : GST_F5_CLAIMABLE,
    });
    const status = p.one('gst-f5-invoice-now-status');
    t.deepEqual(
      [flat(status), p.text('gst-f5-to-invoice-now')],
      [link ? `${line} ${link}` : line, link],
      `${label}: “${line}”${link ? `, “${link}”` : ', no link'}`
    );
    const note = p.one('gst-f5-invoice-now')!;
    t.ok(
      allNodes(note).includes(status!) &&
        classes(status).includes('mt-2') &&
        classes(status).includes('block') &&
        classes(status).includes('text-text-muted') &&
        note.props['data-level'] === 'note' &&
        !allNodes(note).some(
          (n) =>
            n.props.role !== undefined || n.props['aria-live'] !== undefined
        ),
      `${label}: a second paragraph of the note, muted, not announced (no role, no live region)`
    );
    t.equal(onPaper(note), '', `${label}: not on paper`);
    p.unmount();
  }
  // The uncoded count beside a long line: not in it (the section says it).
  const long = await sheet(IN_NOT_READY);
  t.notOk(
    /GST code/.test(long.text('gst-f5-invoice-now-status')),
    'the company and documents: the uncoded sentence would pass 3 lines, so the section carries it'
  );
  t.ok(long.one('invoice-now-uncoded'), '…and the section says it');
  long.unmount();
  const g = await import('../src/lib/gstF5');
  t.deepEqual(
    [
      g.fitsInvoiceNowStatus(['x'.repeat(g.INVOICENOW_STATUS_MAX_CHARS)]),
      g.fitsInvoiceNowStatus(['x'.repeat(g.INVOICENOW_STATUS_MAX_CHARS + 1)]),
    ],
    [true, false],
    `the 3 lines as a length: ${g.INVOICENOW_STATUS_MAX_CHARS} characters with the link`
  );
  // Issue 120 L28: the agent makes the sales' files (prepare-only);
  // Pacioli sends none. Each form no longer than the words sweep 5's
  // 390 px line count was measured with (no browser here: its length).
  const READY_CLAUSE: Record<typeof LANGS3[number], string> = {
    en: 'The agent can make sales files; Pacioli sends none.',
    vi: 'Agent tạo được tệp bán hàng; Pacioli không gửi.',
    pl: 'Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
  };
  const READY_MAX: Record<string, number> = {
    'en.one': 137,
    'en.other': 141,
    'vi.other': 131,
    'pl.one': 151,
    'pl.few': 151,
    'pl.many': 148,
    'pl.other': 149,
  };
  const readyForms = LANGS3.flatMap((lang) =>
    Object.entries(words(lang))
      .filter(([k]) => k.startsWith(`${S}.ready.`))
      .map(([k, v]) => [`${lang}.${k.slice(`${S}.ready.`.length)}`, lang, v])
  ) as [string, typeof LANGS3[number], string][];
  t.deepEqual(
    readyForms.map(([form, lang, v]) => [
      form,
      v.endsWith(` ${READY_CLAUSE[lang]}`),
      v.length <= READY_MAX[form],
    ]),
    Object.keys(READY_MAX).map((form) => [form, true, true]),
    'ready never stands alone: its clause, in every form of en, vi and pl (Product/UX Q5); L28: the agent makes the sales files, Pacioli sends none (owner and viewer alike); no longer than before'
  );
  // Issue 120 in1c: Pacioli records the UEN, the Peppol ID, the UUID and
  // unit codes now, so no language says it can't record them yet.
  for (const lang of LANGS3) {
    const m = words(lang);
    const said = Object.entries(m)
      .filter(
        ([k]) =>
          k.startsWith(`${S}.ready.`) ||
          k === 'gstF5.invoiceNowData.lead' ||
          k.startsWith('gstF5.invoiceNowData.customer.way')
      )
      .map(([, v]) => v)
      .join(' | ');
    t.notOk(
      /record everything|can’t yet record|chưa ghi nhận|nie zapisuje jeszcze/.test(
        said
      ),
      `${lang}: the “can’t record yet” clauses are gone`
    );
  }
  t.end();
});

test('issue 120 InvoiceNow 5: the links: “See what’s missing” and “See them” scroll to “InvoiceNow data” and focus it; “See the lines” to the uncoded lines', async (t) => {
  for (const data of [IN_NOT_READY, IN_COMPANY_ONLY, IN_DOCUMENTS_ONLY]) {
    const p = await sheet(data);
    const h2 = allNodes(p.root).find(
      (n) => n.tag === 'h2' && n.props.id === 'gst-f5-invoice-now-data'
    );
    t.deepEqual(
      [flat(h2), h2?.props.tabindex],
      ['InvoiceNow data', '-1'],
      'the h2 is the focus target (tabindex -1)'
    );
    const r = await followed(
      () => (p.one('gst-f5-to-invoice-now')!.props.onClick as () => unknown)(),
      'gst-f5-invoice-now-data'
    );
    t.deepEqual(
      r.calls,
      ['scroll start', 'focus'],
      `${p.text('gst-f5-to-invoice-now')}: scrolled to and focused`
    );
    t.ok(
      p.before('gst-f5-issues', 'gst-f5-invoice-now-data') ||
        !p.one('gst-f5-issues'),
      'the section comes after “To look at”'
    );
    p.unmount();
  }
  const u = await sheet(IN_UNCODED_ONLY);
  const r = await followed(
    () => (u.one('gst-f5-to-invoice-now')!.props.onClick as () => unknown)(),
    'gst-f5-uncoded'
  );
  t.deepEqual(
    r.calls,
    ['scroll start', 'focus'],
    'uncoded only: to the page’s own uncoded lines'
  );
  t.equal(u.one('gst-f5-invoice-now-data'), null, 'uncoded only: no section');
  u.unmount();
  const n = await sheet(IN_NOT_READY);
  const c = await followed(
    () => (n.one('invoice-now-to-uncoded')!.props.onClick as () => unknown)(),
    'gst-f5-uncoded'
  );
  t.deepEqual(
    c.calls,
    ['scroll start', 'focus'],
    'the section’s “See the lines”: to the uncoded lines too'
  );
  n.unmount();
  const noLines = await sheet(IN_UNCODED_ONLY, { ret: GST_F5_CLAIMABLE });
  t.deepEqual(
    [
      noLines.one('gst-f5-to-invoice-now'),
      noLines.text('gst-f5-invoice-now-status').length > 0,
    ],
    [null, true],
    'a page listing no uncoded lines: the line, with no link to nowhere'
  );
  noLines.unmount();
  t.end();
});

test('issue 120 InvoiceNow 6: the section: only when not ready, after “To look at”; the company, the three groups and their rows, the closing lines (owner, en)', async (t) => {
  for (const data of [IN_UNCODED_ONLY, IN_READY, IN_NONE]) {
    const p = await sheet(data);
    t.equal(
      p.one('gst-f5-invoice-now-data'),
      null,
      'not shown when not “not ready”'
    );
    p.unmount();
  }
  const p = await sheet(IN_NOT_READY);
  const w = en();
  t.ok(
    p.before('gst-f5-issues', 'gst-f5-invoice-now-data'),
    'after “To look at”'
  );
  t.equal(
    p.text('invoice-now-lead'),
    w['gstF5.invoiceNowData.lead'],
    'the lead'
  );
  t.deepEqual(
    LANGS3.map((lang) => words(lang)['gstF5.invoiceNowData.lead']),
    [
      'This section only checks the data. The agent can make InvoiceNow files for some sales; Pacioli sends nothing.',
      'Phần này chỉ kiểm tra dữ liệu. Agent có thể tạo tệp InvoiceNow cho một số chứng từ bán hàng; Pacioli không gửi gì.',
      'Ta sekcja tylko sprawdza dane. Agent może tworzyć pliki InvoiceNow dla części sprzedaży; Pacioli niczego nie wysyła.',
    ],
    'its words, in en, vi and pl (L28)'
  );
  const company = p.one('invoice-now-company')!;
  t.deepEqual(
    [
      flat(allNodes(company).find((n) => n.tag === 'h3')),
      allNodes(company).some((n) => n.tag === 'ul'),
      p.byTest('invoice-now-company-lack').map(flat),
      p.one('invoice-now-settings')?.props.href,
      p.text('invoice-now-waiting'),
    ],
    [
      'Your company',
      true,
      [
        'Your company has no UEN. Add it in Settings',
        'Your company’s address has no postal code. Ask your agent to add it.',
      ],
      '/settings?focus=uen',
      '8 invoices and purchases wait only on these.',
    ],
    'your company: each lack and its way out (the UEN at its Settings field, sweep-3b; the address through the agent), then those waiting only on it'
  );
  const correction = group(p, 'correction');
  t.deepEqual(
    [correction.title, correction.way],
    [
      'Need a correction (3)',
      'Posted without it, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    ],
    'need a correction: its count, the owner’s way out'
  );
  t.deepEqual(
    correction.rows,
    [
      {
        name: 'SINV-2026-0036',
        href: '/doc/SalesInvoice/SINV-2026-0036',
        date: '2026-03-18',
        party: 'Tan Bakery (sample)',
        partyTag: 'span',
        lacks: [
          'The customer’s address had no street line when it was posted.',
          'Line 2 has no item name.',
        ],
        note: '',
      },
      {
        name: 'PINV-2026-0019',
        href: '/doc/PurchaseInvoice/PINV-2026-0019',
        date: '2026-04-02',
        party: 'Sample Kopi Supplies LLP',
        partyTag: 'span',
        lacks: ['The supplier’s address had no country when it was posted.'],
        note: '',
      },
      {
        name: 'SINV-2026-0040',
        href: '/doc/SalesInvoice/SINV-2026-0040',
        date: '2026-04-15',
        party: 'Tan Bakery (sample)',
        partyTag: 'span',
        lacks: ['Lines 1 and 3 have no GST code.'],
        note: 'Ask your accountant how to correct this note.',
      },
    ],
    'its rows by date: the name linked to its page, the date, the party not linked, each lack on its line; a mixed sale here, not with the customers; the credit note’s own line'
  );
  const customer = group(p, 'customer');
  t.deepEqual(
    [
      customer.title,
      customer.way,
      customer.rows.map((r) => [r.name, r.lacks, r.note]),
    ],
    [
      'Check the customer (1)',
      'If the customer is a business, correct each one as above. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
      [
        [
          'SINV-2026-0034',
          ['The customer’s address had no postal code when it was posted.'],
          '',
        ],
      ],
    ],
    'check the customer (S2-2): a sale lacking only its customer’s address as posted'
  );
  const details = group(p, 'details');
  t.deepEqual(
    [details.title, details.way, details.rows.map((r) => [r.name, r.lacks])],
    [
      'Need details added (2)',
      'Ask your agent to add each supplier’s GST registration number. These documents pick them up at once.',
      [
        ['PINV-2026-0011', ['The supplier has no GST registration number.']],
        ['PINV-2026-0012', ['The supplier has no GST registration number.']],
      ],
    ],
    'need details added: only suppliers’ GST numbers, so named; not in correction'
  );
  t.deepEqual(
    p.byTest('invoice-now-group').map((n) => n.props['data-group']),
    ['correction', 'customer', 'details'],
    'the groups in order'
  );
  t.ok(
    p
      .byTest('invoice-now-group')
      .every(
        (n) =>
          allNodes(n).some((x) => x.tag === 'h3') &&
          allNodes(n).some((x) => x.tag === 'ul')
      ),
    'each group an h3 with its count and a list (ul)'
  );
  t.notOk(
    p.byTest('invoice-now-document').some((n) => flat(n) === 'PINV-2026-0017'),
    'the uncoded purchase is not a row'
  );
  t.deepEqual(
    [
      p.text('invoice-now-uncoded'),
      p.text('invoice-now-out-of-scope'),
      p.text('invoice-now-not-checked'),
      classes(p.one('invoice-now-closing')).includes('text-text-muted'),
      p.one('invoice-now-not-listed'),
    ],
    [
      '1 invoice or purchase has lines with no GST code, so whether it’s in InvoiceNow’s scope isn’t known yet. See the lines',
      'Not in InvoiceNow’s scope: 2 (reverse charge 1, exempt purchase 1).',
      'Not checked: 1 draft, 1 cancelled.',
      true,
      null,
    ],
    'the closing lines, muted; nothing more to list'
  );
  p.unmount();

  // Documents only: the details named generally; no company block.
  const d = await sheet(IN_DOCUMENTS_ONLY);
  t.deepEqual(
    [
      d.one('invoice-now-company'),
      group(d, 'details').way,
      group(d, 'details').rows.map((r) => r.lacks),
      group(d, 'correction').rows.map((r) => r.lacks),
      d.text('invoice-now-out-of-scope'),
      d.one('invoice-now-not-checked'),
    ],
    [
      null,
      'Ask your agent to add the missing details. These documents pick them up at once.',
      [
        ['The supplier has no address.'],
        ['The supplier has no GST registration number.'],
      ],
      [
        [
          'It is in another currency with no exchange rate, so its totals in SGD can’t be worked out.',
        ],
      ],
      'Not in InvoiceNow’s scope: 1 (supplier not registered for GST 1).',
      null,
    ],
    'documents only: no company block; the details generally; each part of the closing only when there is one'
  );
  d.unmount();
  // A customer group without a correction group above it: its own way.
  const alone: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    documents: [IN_NOT_READY.documents[3]],
  };
  const a = await sheet(alone);
  t.equal(
    group(a, 'customer').way,
    'If the customer is a business, ask your agent to correct each one with a credit note and a new invoice, which you approve. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'the customer group alone: its own way out (no “as above” with nothing above)'
  );
  a.unmount();
  const reasons = await sheet({
    ...IN_NONE,
    companyLacks: [{ code: 'COMPANY_NO_UEN' }],
    counts: {
      ...IN_NONE.counts,
      outOfScope: 9,
      outOfScopeByReason: [
        { reason: 'OUT_OF_SCOPE_SUPPLY', documents: 1 },
        { reason: 'REVERSE_CHARGE', documents: 1 },
        { reason: 'EXEMPT_PURCHASE', documents: 1 },
        { reason: 'OUT_OF_SCOPE_PURCHASE', documents: 1 },
        { reason: 'NON_REGISTERED_SUPPLIER', documents: 1 },
        { reason: 'BLOCKED_INPUT_TAX', documents: 1 },
        { reason: 'IMPORT_PERMIT', documents: 2 },
        { reason: 'SOMETHING_NEW', documents: 1 },
      ],
      notCounted: { drafts: 2, cancelled: 0 },
    },
  });
  t.deepEqual(
    [
      reasons.text('invoice-now-out-of-scope'),
      reasons.text('invoice-now-not-checked'),
    ],
    [
      'Not in InvoiceNow’s scope: 9 (out-of-scope supply 1, reverse charge 1, exempt purchase 1, out-of-scope purchase 1, supplier not registered for GST 1, blocked input tax 1, import permit 2, other 1).',
      'Not checked: 2 drafts.',
    ],
    'every reason in words, a new one as “other”, never its code; the drafts alone'
  );
  reasons.unmount();
  t.end();
});

test('issue 120 InvoiceNow 7: a viewer: the same, the ways out in a viewer’s words, no Settings link', async (t) => {
  const v = await sheet(IN_NOT_READY, { role: 'viewer' });
  t.deepEqual(
    [
      v.byTest('invoice-now-company-lack').map(flat),
      v.one('invoice-now-settings'),
      group(v, 'correction').way,
      group(v, 'customer').way,
      group(v, 'details').way,
      group(v, 'correction').rows.map((r) => r.name),
      v.text('gst-f5-invoice-now-status'),
    ],
    [
      [
        'Your company has no UEN. The owner adds it.',
        'Your company’s address has no postal code. The owner asks the agent to add it.',
      ],
      null,
      'Posted without it, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
      'If the customer is a business, each one is corrected as above. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
      'The owner asks the agent to add each supplier’s GST registration number.',
      ['SINV-2026-0036', 'PINV-2026-0019', 'SINV-2026-0040'],
      'Not ready: your company’s details and 6 of 14 invoices and purchases lack data InvoiceNow needs. See what’s missing',
    ],
    'a viewer: the owner adds the UEN (no link), asks the agent for the address; the owner approves; the customer’s corrected as above (not the owner’s “correct each one”); the owner asks the agent for the suppliers’ GST numbers; the rows and the status line the same'
  );
  t.notOk(
    /\byou approve\b|Ask your agent|Your agent|correct each one as above/.test(
      flat(v.one('gst-f5-invoice-now-data'))
    ),
    'no step only the owner takes'
  );
  v.unmount();
  const va = await sheet(
    { ...IN_DOCUMENTS_ONLY, documents: [IN_NOT_READY.documents[3]] },
    { role: 'viewer' }
  );
  t.equal(
    group(va, 'customer').way,
    'If the customer is a business, the agent can correct each one with a credit note and a new invoice, which the owner approves. A sale to a private person needs no correction for now: InvoiceNow asks less of a private person.',
    'a viewer, the customer group alone: which the owner approves'
  );
  va.unmount();
  // vi and pl: the viewer's own words under a correction group (S4-1).
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    // One at a time: the session is shared, and a sheet follows it.
    const o = await sheet(IN_NOT_READY, { lang });
    const ownerWay = group(o, 'customer').way;
    o.unmount();
    const vw = await sheet(IN_NOT_READY, { lang, role: 'viewer' });
    const viewerWay = group(vw, 'customer').way;
    vw.unmount();
    t.deepEqual(
      [ownerWay, viewerWay],
      [
        w['gstF5.invoiceNowData.customer.way'],
        w['gstF5.invoiceNowData.customer.wayViewer'],
      ],
      `${lang}: the owner corrects as above; a viewer reads its own words`
    );
    t.notEqual(
      w['gstF5.invoiceNowData.customer.way'],
      w['gstF5.invoiceNowData.customer.wayViewer'],
      `${lang}: and they differ`
    );
  }
  t.end();
});

test('issue 120 InvoiceNow 8: ten rows, then “Show all” (aria-expanded, the same button: focus stays); the “more aren’t listed” line', async (t) => {
  const p = await sheet(IN_MANY);
  const details = () => group(p, 'details');
  const button = () => of(details().block, 'invoice-now-show-all')[0] ?? null;
  const ul = allNodes(details().block!).find((n) => n.tag === 'ul');
  const before = button();
  t.deepEqual(
    [
      details().title,
      details().rows.length,
      flat(before),
      before?.props['aria-expanded'],
      before?.props['aria-controls'],
      ul?.props.id,
    ],
    [
      'Need details added (183)',
      10,
      'Show all 183',
      false,
      'gst-f5-invoice-now-details',
      'gst-f5-invoice-now-details',
    ],
    'ten of 183, then “Show all 183”, controlling its list'
  );
  await (before!.props.onClick as () => unknown)();
  await settle();
  t.deepEqual(
    [
      details().rows.length,
      flat(button()),
      button()?.props['aria-expanded'],
      button() === before,
    ],
    [183, 'Show the first 10 only', true, true],
    'all 183 shown; the same button, expanded (focus stays on it)'
  );
  await (button()!.props.onClick as () => unknown)();
  await settle();
  t.deepEqual(
    [details().rows.length, button()?.props['aria-expanded']],
    [10, false],
    'and back to ten'
  );
  t.deepEqual(
    [
      group(p, 'correction').rows.length,
      flat(of(group(p, 'correction').block, 'invoice-now-show-all')[0]),
      group(p, 'customer').rows.length,
      of(group(p, 'customer').block, 'invoice-now-show-all').length,
    ],
    [10, 'Show all 14', 1, 0],
    'each group its own: 10 of 14 with its button; one customer’s 3 sales, one row, with none'
  );
  t.equal(
    p.text('invoice-now-not-listed'),
    '30 more aren’t listed here. Your agent can list them.',
    'more to list than the view listed: the line'
  );
  p.unmount();
  const one = await sheet({ ...IN_MANY, documentsToList: 201 });
  t.equal(
    one.text('invoice-now-not-listed'),
    '1 more isn’t listed here. Your agent can list it.',
    'one more'
  );
  one.unmount();

  // A viewer: "The agent can list them." (S4-2), one or many, in each
  // language.
  const viewerLines: string[] = [];
  for (const lang of LANGS3)
    for (const toList of [201, 230]) {
      const v = await sheet(
        { ...IN_MANY, documentsToList: toList },
        { role: 'viewer', lang }
      );
      viewerLines.push(v.text('invoice-now-not-listed'));
      v.unmount();
    }
  t.deepEqual(
    viewerLines,
    [
      '1 more isn’t listed here. The agent can list it.',
      '30 more aren’t listed here. The agent can list them.',
      'Còn 1 chứng từ chưa được liệt kê ở đây. Agent có thể liệt kê.',
      'Còn 30 chứng từ chưa được liệt kê ở đây. Agent có thể liệt kê.',
      'Jeszcze 1 dokument nie jest tu wymieniony. Agent może go wymienić.',
      'Jeszcze 30 dokumentów nie jest tu wymienionych. Agent może je wymienić.',
    ],
    'a viewer: the agent can list them, not “your agent”'
  );

  // The boundary: a group of exactly ten has no button; eleven has one.
  const purchases = (k: number) =>
    Array.from({ length: k }, (_, i) =>
      inDoc(
        'PurchaseInvoice',
        `PINV-2026-${String(300 + i).padStart(4, '0')}`,
        '2026-03-02',
        'Harbour Supplies (sample)',
        [inLack('SUPPLIER_NO_GST_NUMBER')]
      )
    );
  const sized: [number, number, string | null][] = [];
  for (const k of [10, 11]) {
    const b = await sheet({
      ...IN_DOCUMENTS_ONLY,
      counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: k, uncoded: 0 },
      documents: purchases(k),
      documentsListed: k,
      documentsToList: k,
    });
    const show = of(group(b, 'details').block, 'invoice-now-show-all')[0];
    sized.push([k, group(b, 'details').rows.length, show ? flat(show) : null]);
    b.unmount();
  }
  t.deepEqual(
    sized,
    [
      [10, 10, null],
      [11, 10, 'Show all 11'],
    ],
    'ten rows: all shown, no button; eleven: ten shown, then “Show all 11”'
  );
  t.end();
});

test('issue 120 InvoiceNow 9: the check’s English never shows; nothing printed; not counted in “To look at”; not in the CSV', async (t) => {
  const SHOULD_NOT = 'SHOULD NOT SHOW';
  const withText: GstF5InvoiceNow = {
    ...IN_NOT_READY,
    companyLacks: IN_NOT_READY.companyLacks.map((l) => ({
      ...l,
      text: SHOULD_NOT,
    })) as Any,
    documents: IN_NOT_READY.documents.map((d) => ({
      ...d,
      lacks: d.lacks.map((l) => ({ ...l, text: SHOULD_NOT })),
    })) as Any,
  };
  for (const role of ['owner', 'viewer'] as const)
    for (const lang of LANGS3) {
      const p = await sheet(withText, { role, lang });
      t.notOk(
        flat(p.root).includes(SHOULD_NOT),
        `${role}, ${lang}: a lack’s text never renders`
      );
      p.unmount();
    }
  t.notOk(
    /\.text\b/.test(
      fs.readFileSync(SECTION, 'utf8').replace(/inLine\.text/g, '')
    ),
    'the section reads no lack’s text'
  );

  const p = await sheet(IN_NOT_READY);
  const section = p.one('gst-f5-invoice-now-data')!;
  t.deepEqual(
    [
      classes(section).includes('gst-f5-no-print'),
      onPaper(section),
      onPaper(p.one('gst-f5-invoice-now')),
    ],
    [true, '', ''],
    'the section and the status line: not on paper (the sheet’s gst-f5-no-print)'
  );
  t.ok(
    /body\.gst-f5-printing \.gst-f5-sheet \.gst-f5-no-print \{\s*display: none;/.test(
      fs.readFileSync(SHEET, 'utf8')
    ),
    'the print sheet hides what is marked'
  );
  t.equal(
    p.text('gst-f5-issues-warning'),
    '2 things to look at before you file See them',
    '“To look at” counts as without it'
  );
  p.unmount();
  const without = await sheet(null);
  t.equal(
    without.text('gst-f5-issues-warning'),
    '2 things to look at before you file See them',
    '(the same without invoiceNow)'
  );
  without.unmount();
  const page = fs.readFileSync(PAGE, 'utf8');
  const csv = page.slice(
    page.indexOf('function csv('),
    page.indexOf('/** The browser')
  );
  t.ok(
    csv.includes('gstF5Csv(r,') && !/invoiceNow/i.test(csv),
    'the CSV is the return’s alone'
  );
  t.end();
});

test('issue 120 InvoiceNow 10: nothing new without invoiceNow (a period before 1 November 2025, a company without a GST number); the page passes it through', async (t) => {
  for (const [label, ret] of [
    ['a period ending before 1 November 2025', GST_F5_BEFORE_INVOICENOW],
    ['the default sample', GST_F5_QUARTER],
  ] as const) {
    const p = await sheet(null, { ret });
    t.deepEqual(
      [
        !!p.one('gst-f5-invoice-now'),
        p.one('gst-f5-invoice-now-status'),
        p.one('gst-f5-invoice-now-data'),
      ],
      [true, null, null],
      `${label}: the note as today, no status line, no section`
    );
    p.unmount();
  }
  const u = await sheet(null, { ret: GST_F5_UNREGISTERED });
  t.deepEqual(
    [
      u.one('gst-f5-invoice-now'),
      u.one('gst-f5-invoice-now-status'),
      u.one('gst-f5-invoice-now-data'),
    ],
    [null, null, null],
    'not registered: today’s page, nothing new'
  );
  u.unmount();
  for (const [label, answer, shown] of [
    [
      'with invoiceNow',
      { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_NOT_READY },
      true,
    ],
    ['without', { gstF5Return: GST_F5_QUARTER }, false],
  ] as const) {
    signedIn('owner');
    const page = await mountPage(PAGE, {
      route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
      mocks: mocks(() => answer),
    });
    await settle(4);
    t.deepEqual(
      [
        !!page.one('gst-f5-invoice-now-status'),
        !!page.one('gst-f5-invoice-now-data'),
      ],
      [shown, shown],
      `the page, ${label}: ${
        shown ? 'the status line and the section' : 'neither'
      }`
    );
    page.unmount();
  }
  t.end();
});

test('issue 120 InvoiceNow 11: the words in vi and pl, owner and viewer; every new key in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) =>
      k.startsWith('gstF5.invoiceNowData.') ||
      k.startsWith('gstF5.invoiceNow.status.')
  );
  // A plural family: en has its .one.
  const family = (k: string) => {
    const fam = k.replace(/\.(zero|one|two|few|many|other)$/, '');
    return fam !== k && `${fam}.one` in en() ? fam : k;
  };
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(',');
  const problems: string[] = [];
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    const forms = new Intl.PluralRules(lang).resolvedOptions()
      .pluralCategories as string[];
    for (const k of keys) {
      const fam = family(k);
      if (fam !== k) {
        for (const f of forms)
          if (!(`${fam}.${f}` in w)) problems.push(`${lang} ${fam}.${f}`);
          else if (ph(w[`${fam}.${f}`]) !== ph(en()[`${fam}.other`]))
            problems.push(`${lang} placeholders ${fam}.${f}`);
      } else if (!(k in w)) problems.push(`${lang} ${k}`);
      else if (ph(w[k]) !== ph(en()[k]))
        problems.push(`${lang} placeholders ${k}`);
    }
  }
  t.deepEqual(
    problems,
    [],
    `${keys.length} new English keys: each in vi and pl, its plural forms, the same placeholders`
  );
  t.notOk(
    keys.some((k) =>
      /#\d/.test(en()[k] + (words('vi')[k] ?? '') + (words('pl')[k] ?? ''))
    ) ||
      [SHEET, SECTION, LIB].some((f) => /#\d/.test(fs.readFileSync(f, 'utf8'))),
    'no “#” before a number in the words or the sources (the theme check reads it as a colour)'
  );
  t.notOk(
    keys.some((k) =>
      /\b(check_invoicenow|set_party|set_company|tool|[A-Z]+_[A-Z_]+)\b/.test(
        en()[k]
      )
    ),
    'no tool, no code in the words'
  );

  const vi = await sheet(IN_NOT_READY, { lang: 'vi' });
  t.deepEqual(
    [
      vi.text('gst-f5-invoice-now-status'),
      group(vi, 'correction').title,
      group(vi, 'details').way,
      vi.byTest('invoice-now-company-lack').map(flat)[0],
    ],
    [
      'Chưa sẵn sàng: thông tin công ty bạn và 6 trên 14 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần. Xem còn thiếu gì',
      'Cần điều chỉnh (3)',
      'Hãy nhờ agent thêm số đăng ký GST của từng nhà cung cấp. Các chứng từ này sẽ được cập nhật ngay.',
      'Công ty của bạn chưa có UEN. Thêm trong Cài đặt',
    ],
    'vi, owner'
  );
  vi.unmount();
  const pl = await sheet(IN_NOT_READY, { lang: 'pl', role: 'viewer' });
  t.deepEqual(
    [
      pl.text('gst-f5-invoice-now-status'),
      group(pl, 'customer').title,
      group(pl, 'details').way,
      pl.byTest('invoice-now-company-lack').map(flat)[0],
      pl.text('invoice-now-not-checked'),
    ],
    [
      'Niegotowe: w danych Twojej firmy oraz w 6 z 14 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow. Zobacz, czego brakuje',
      'Sprawdź klienta (1)',
      'Właściciel prosi agenta o dodanie numeru rejestracji GST każdego dostawcy.',
      'Twoja firma nie ma numeru UEN. Uzupełnia to właściciel.',
      'Niesprawdzone: 1 szkic, 1 anulowana.',
    ],
    'pl, a viewer'
  );
  pl.unmount();
  t.end();
});

test('issue 120 InvoiceNow 13: a viewer reads who acts: the owner adds the UEN, asks the agent for the address and the details (en, vi, pl); the groups 24 px apart, the rows 12 px', async (t) => {
  // The company: no UEN, an address with no country; the details: a
  // supplier with no address (general) and one with no GST number.
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    companyLacks: [{ code: 'COMPANY_NO_UEN' }, { code: 'COMPANY_NO_COUNTRY' }],
  };
  const gstOnly: GstF5InvoiceNow = {
    ...IN_NOT_READY,
    documents: IN_NOT_READY.documents.filter(
      (d) => d.party === 'Harbour Supplies (sample)' && d.scope === 'in'
    ),
  };
  const seen: Record<string, string[]> = {};
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      const p = await sheet(data, { lang, role });
      const ways = p.byTest('invoice-now-way').map(flat);
      const details = group(p, 'details').way;
      p.unmount();
      const q = await sheet(gstOnly, { lang, role });
      seen[`${lang} ${role}`] = [...ways, details, group(q, 'details').way];
      q.unmount();
    }
  t.deepEqual(
    seen,
    {
      'en owner': [
        'Ask your agent to add it.',
        'Ask your agent to add the missing details. These documents pick them up at once.',
        'Ask your agent to add each supplier’s GST registration number. These documents pick them up at once.',
      ],
      'en viewer': [
        'The owner adds it.',
        'The owner asks the agent to add it.',
        'The owner asks the agent to add them.',
        'The owner asks the agent to add each supplier’s GST registration number.',
      ],
      'vi owner': [
        'Hãy nhờ agent thêm vào.',
        'Hãy nhờ agent bổ sung thông tin còn thiếu. Các chứng từ này sẽ được cập nhật ngay.',
        'Hãy nhờ agent thêm số đăng ký GST của từng nhà cung cấp. Các chứng từ này sẽ được cập nhật ngay.',
      ],
      'vi viewer': [
        'Chủ sở hữu thêm thông tin này.',
        'Chủ sở hữu nhờ agent thêm vào.',
        'Chủ sở hữu nhờ agent bổ sung các thông tin này.',
        'Chủ sở hữu nhờ agent thêm số đăng ký GST của từng nhà cung cấp.',
      ],
      'pl owner': [
        'Poproś agenta o uzupełnienie.',
        'Poproś agenta o uzupełnienie brakujących danych. Te dokumenty od razu je uwzględnią.',
        'Poproś agenta o dodanie numeru rejestracji GST każdego dostawcy. Te dokumenty od razu go uwzględnią.',
      ],
      'pl viewer': [
        'Uzupełnia to właściciel.',
        'Właściciel prosi agenta o uzupełnienie.',
        'Właściciel prosi agenta o ich uzupełnienie.',
        'Właściciel prosi agenta o dodanie numeru rejestracji GST każdego dostawcy.',
      ],
    },
    'the owner: the UEN in Settings (its link, not a way line), the rest through the agent; a viewer: the owner adds the UEN, the owner asks the agent for the address and the details (general, or suppliers’ GST numbers)'
  );

  // Spacing (Product/UX S4-1): the section's children 12 px apart; the
  // groups in their own block, 24 px apart and 24 px below the block above
  // (12 px of the section's and its own pt-3); the rows 12 px apart.
  const p = await sheet(IN_NOT_READY);
  const section = p.one('gst-f5-invoice-now-data')!;
  const block = p.one('invoice-now-groups');
  const groups = p.byTest('invoice-now-group');
  t.deepEqual(
    [
      classes(section).includes('space-y-3'),
      block?.parent === section,
      ['space-y-6', 'pt-3'].every((c) => classes(block).includes(c)),
      groups.length,
      groups.every((g) => g.parent === block),
      groups.map((g) =>
        classes(allNodes(g).find((n) => n.tag === 'ul')).includes('space-y-3')
      ),
      groups.every((g) => !classes(g).some((c) => /^(m|p)[ytb]?-/.test(c))),
    ],
    [true, true, true, 3, true, [true, true, true], true],
    'the groups in a space-y-6 pt-3 block of their own, a direct child of the section (space-y-3); each group’s rows space-y-3; no margin of their own that the section would override'
  );
  p.unmount();
  const c = await sheet(IN_COMPANY_ONLY);
  t.equal(
    c.one('invoice-now-groups'),
    null,
    'no group: no empty block (no stray 24 px)'
  );
  c.unmount();
  t.end();
});

test('issue 120 InvoiceNow 12: a credit note in “Check the customer” keeps its accountant line; the ready line’s clause in vi and pl; “{n} of {total}” follows the total (S4-4)', async (t) => {
  // A credit note whose customer had no postal code when it was posted.
  const note = inDoc(
    'SalesInvoice',
    'SINV-2026-0050',
    '2026-03-20',
    'Sample Lantern Trading Pte. Ltd.',
    [inLack('PARTY_NO_POSTAL_CODE', { fixed: true })],
    { isReturn: true }
  );
  const c = await sheet({
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 2, uncoded: 0 },
    documents: [IN_NOT_READY.documents[3], note],
    documentsListed: 2,
    documentsToList: 2,
  });
  // Sweep-3a2 (Product/UX S4-3): the same customer's sale and credit note
  // are one row; the credit note is marked, its accountant line once.
  const customerRows = of(group(c, 'customer').block, 'invoice-now-row');
  t.deepEqual(
    [
      group(c, 'customer').rows.map((r) => [r.name, r.note]),
      customerRows.map((r) => of(r, 'invoice-now-document').map(flat)),
      customerRows.map((r) => flat(of(r, 'invoice-now-type')[0])),
    ],
    [
      [['SINV-2026-0034', 'Ask your accountant how to correct this note.']],
      [['SINV-2026-0034', 'SINV-2026-0050']],
      ['(credit note)'],
    ],
    'the customer group: one row for the customer’s sale and credit note, the note marked, its accountant line'
  );
  c.unmount();

  // The ready line never without "can't record yet", in every language.
  const ready: string[] = [];
  for (const lang of LANGS3)
    for (const total of [1, 14]) {
      const p = await sheet(
        {
          ...IN_READY,
          counts: { ...IN_READY.counts, inScope: total, ready: total },
        },
        { lang, ret: GST_F5_CLAIMABLE }
      );
      ready.push(p.text('gst-f5-invoice-now-status'));
      p.unmount();
    }
  t.deepEqual(
    ready,
    [
      'The 1 invoice or purchase in InvoiceNow’s scope has the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
      'The 14 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
      '1 hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra. Agent tạo được tệp bán hàng; Pacioli không gửi.',
      '14 hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra. Agent tạo được tệp bán hàng; Pacioli không gửi.',
      '1 faktura sprzedaży lub zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
      '14 faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
    ],
    'ready, one or many: the clause in en, vi and pl'
  );

  // "6 of 14", "1 of 1", "3 of 22": the noun by the total, the verb by n.
  const said: string[] = [];
  for (const lang of LANGS3)
    for (const [base, n, total] of [
      [IN_DOCUMENTS_ONLY, 6, 14],
      [IN_DOCUMENTS_ONLY, 1, 1],
      [IN_DOCUMENTS_ONLY, 3, 22],
      [IN_DOCUMENTS_ONLY, 1, 14],
      [IN_NOT_READY, 6, 14],
      [IN_NOT_READY, 1, 1],
      [IN_NOT_READY, 3, 22],
    ] as const) {
      const p = await sheet(
        {
          ...base,
          counts: { ...base.counts, inScope: total, withLacks: n, uncoded: 0 },
        },
        { lang, ret: GST_F5_CLAIMABLE }
      );
      const line = p.text('gst-f5-invoice-now-status');
      said.push(
        line
          .slice(0, line.length - p.text('gst-f5-to-invoice-now').length)
          .trim()
      );
      p.unmount();
    }
  t.deepEqual(
    said,
    [
      'Not ready: 6 of 14 invoices and purchases lack data InvoiceNow needs.',
      'Not ready: 1 of 1 invoice or purchase lacks data InvoiceNow needs.',
      'Not ready: 3 of 22 invoices and purchases lack data InvoiceNow needs.',
      'Not ready: 1 of 14 invoices and purchases lacks data InvoiceNow needs.',
      'Not ready: your company’s details and 6 of 14 invoices and purchases lack data InvoiceNow needs.',
      'Not ready: your company’s details and 1 of 1 invoice or purchase lack data InvoiceNow needs.',
      'Not ready: your company’s details and 3 of 22 invoices and purchases lack data InvoiceNow needs.',
      'Chưa sẵn sàng: 6 trên 14 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: 1 trên 1 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: 3 trên 22 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: 1 trên 14 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: thông tin công ty bạn và 6 trên 14 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: thông tin công ty bạn và 1 trên 1 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Chưa sẵn sàng: thông tin công ty bạn và 3 trên 22 hóa đơn bán và mua còn thiếu dữ liệu InvoiceNow cần.',
      'Niegotowe: w 6 z 14 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w 1 z 1 faktury sprzedaży lub zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w 3 z 22 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w 1 z 14 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w danych Twojej firmy oraz w 6 z 14 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w danych Twojej firmy oraz w 1 z 1 faktury sprzedaży lub zakupu brakuje informacji wymaganych przez InvoiceNow.',
      'Niegotowe: w danych Twojej firmy oraz w 3 z 22 faktur sprzedaży i zakupu brakuje informacji wymaganych przez InvoiceNow.',
    ],
    'en: “1 of 1 invoice or purchase lacks”, “1 of 14 … lacks”; pl: “z 1 faktury” but “z 14 faktur”, “z 22 faktur”'
  );
  t.end();
});

test('issue 120 sweep-3a2 (Product/UX S4-2): Back from a document to the same period goes back to the place, “Show all” still open; a fresh visit or another period starts at the top', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const scrolled: number[][] = [];
  const listeners = new Set<() => void>();
  g.window = {
    ...(savedWindow ?? {}),
    history: { state: {} },
    scrollY: 0,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.add(h);
    },
    removeEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.delete(h);
    },
  };
  /** The reader scrolls: the window's y, then its scroll listeners. */
  const scrollTo = (y: number) => {
    g.window.scrollY = y;
    for (const h of [...listeners]) h();
  };
  const Q1 = '/gst-f5-return?from=2026-02-01&to=2026-04-30';
  const Q2 = '/gst-f5-return?from=2026-05-01&to=2026-07-31';
  const answer = { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_MANY };
  const visit = async (route: string) => {
    signedIn('owner');
    const page = await mountPage(PAGE, { route, mocks: mocks(() => answer) });
    await settle(4);
    return page;
  };
  const details = (p: Page) => group(p, 'details');
  const showAll = (p: Page) =>
    of(details(p).block, 'invoice-now-show-all')[0] ?? null;
  try {
    const first = await visit(Q1);
    try {
      t.deepEqual(
        [details(first).rows.length, scrolled],
        [10, []],
        'a fresh visit: ten rows, at the top'
      );
      await (showAll(first)!.props.onClick as () => unknown)();
      await settle();
      t.equal(details(first).rows.length, 183, 'Show all: 183 rows');
      scrollTo(3322);
    } finally {
      // To a document: the place is kept as the page goes.
      first.unmount();
    }
    g.window.history.state = { forward: '/sinv/SINV-1002' };
    const back = await visit(Q1);
    try {
      t.deepEqual(
        [
          scrolled.at(-1),
          details(back).rows.length,
          showAll(back)?.props['aria-expanded'],
        ],
        [[0, 3322], 183, true],
        'Back to the same period: the place once the view has loaded, the group still open'
      );
    } finally {
      back.unmount();
    }
    g.window.history.state = {};
    scrolled.length = 0;
    const fresh = await visit(Q1);
    try {
      t.deepEqual(
        [scrolled, details(fresh).rows.length],
        [[], 10],
        'a visit that isn’t Back: at the top, the group closed'
      );
      await (showAll(fresh)!.props.onClick as () => unknown)();
      await settle();
    } finally {
      fresh.unmount();
    }
    g.window.history.state = { forward: '/sinv/SINV-1002' };
    const other = await visit(Q2);
    try {
      t.deepEqual(
        [scrolled, details(other).rows.length],
        [[], 10],
        'Back to another period: at the top, the group closed'
      );
    } finally {
      other.unmount();
    }
  } finally {
    g.window = savedWindow;
    forgetKept();
  }
  t.end();
});

test('issue 120 sweep-3a2 fix-up (the verifier’s S3-4): a period chosen on the page is the one kept; leaving for a document keeps the period shown, not the next route’s; the scroll listener goes with the page', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const scrolled: number[][] = [];
  const listeners = new Set<() => void>();
  g.window = {
    ...(savedWindow ?? {}),
    history: { state: {} },
    scrollY: 0,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.add(h);
    },
    removeEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.delete(h);
    },
  };
  /** The reader scrolls: the window's y, then its scroll listeners. */
  const scrollTo = (y: number) => {
    g.window.scrollY = y;
    for (const h of [...listeners]) h();
  };
  const Q1 = '/gst-f5-return?from=2026-02-01&to=2026-04-30';
  const Q2 = '/gst-f5-return?from=2026-05-01&to=2026-07-31';
  const DOC = '/doc/SalesInvoice/SINV-1002';
  const answer = { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_MANY };
  const visit = async (route: string) => {
    signedIn('owner');
    const page = await mountPage(PAGE, { route, mocks: mocks(() => answer) });
    await settle(4);
    return page;
  };
  const details = (p: Page) => group(p, 'details');
  const showAll = (p: Page) =>
    of(details(p).block, 'invoice-now-show-all')[0] ?? null;
  const openAll = async (p: Page) => {
    await (showAll(p)!.props.onClick as () => unknown)();
    await settle();
  };
  const placeOf = (p: Page) => [
    scrolled.at(-1) ?? null,
    details(p).rows.length,
    showAll(p)?.props['aria-expanded'],
  ];
  try {
    // M8: another period chosen on the page (the address changes, as the
    // period select's replace does), then a document, then Back.
    const first = await visit(Q1);
    try {
      await openAll(first);
      await first.push(Q2);
      await settle(4);
      t.equal(
        details(first).rows.length,
        10,
        'another period chosen on the page: the group closed'
      );
      await openAll(first);
      scrollTo(2100);
    } finally {
      first.unmount();
    }
    g.window.history.state = { forward: DOC };
    const back = await visit(Q2);
    try {
      t.deepEqual(
        placeOf(back),
        [[0, 2100], 183, true],
        'Back to the period chosen on the page: its place, its group still open'
      );
    } finally {
      back.unmount();
    }
    // M9: on the way to a document the address is the document's before the
    // page goes, so its period isn't the one shown.
    g.window.history.state = {};
    scrolled.length = 0;
    const leaving = await visit(Q1);
    try {
      await openAll(leaving);
      scrollTo(1500);
      t.equal(gstF5Kept.y, 1500, 'while the page is up, a scroll is kept');
      await leaving.push(DOC);
      await settle(4);
    } finally {
      leaving.unmount();
    }
    // M11: the scroll listener went with the page.
    t.equal(listeners.size, 0, 'no scroll listener once the page has gone');
    scrollTo(4444);
    t.equal(
      gstF5Kept.y,
      1500,
      'a scroll on the next page doesn’t move the kept place'
    );
    g.window.history.state = { forward: DOC };
    const back2 = await visit(Q1);
    try {
      t.deepEqual(
        placeOf(back2),
        [[0, 1500], 183, true],
        'Back from the document: the period that was shown, its place, its group still open'
      );
    } finally {
      back2.unmount();
    }
  } finally {
    g.window = savedWindow;
    forgetKept();
  }
  t.end();
});

test('issue 120 sweep-3a2 delta (the verifier’s S3-A): a section with no page above it starts closed whatever the page’s kept groups say, and its Show all leaves them alone', async (t) => {
  // As an earlier spec file could leave them: every group kept open.
  for (const k of Object.keys(gstF5Kept.open))
    gstF5Kept.open[k as keyof typeof gstF5Kept.open] = true;
  const details = (p: Page) => group(p, 'details');
  const showAll = (p: Page) =>
    of(details(p).block, 'invoice-now-show-all')[0] ?? null;
  try {
    const p = await sheet(IN_MANY);
    try {
      t.deepEqual(
        [details(p).rows.length, showAll(p)?.props['aria-expanded']],
        [10, false],
        'kept open by the page: the section on its own starts closed'
      );
    } finally {
      p.unmount();
    }
    const q = await sheet(IN_MANY);
    try {
      await (showAll(q)!.props.onClick as () => unknown)();
      await settle();
      t.deepEqual(
        [details(q).rows.length, { ...gstF5Kept.open }],
        [
          183,
          { correction: true, customer: true, details: true, confirm: true },
        ],
        'its own Show all opens its own group and leaves the page’s kept ones as they were'
      );
    } finally {
      q.unmount();
    }
  } finally {
    forgetKept(); // tidiness only: no test depends on it
  }
  t.end();
});

test('issue 120 sweep-3a2 delta (the verifier’s S4-D): a page gone before its view has loaded neither scrolls nor listens when the load ends', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const scrolled: number[][] = [];
  const listeners = new Set<() => void>();
  g.window = {
    ...(savedWindow ?? {}),
    history: { state: {} },
    scrollY: 0,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.add(h);
    },
    removeEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.delete(h);
    },
  };
  const scrollTo = (y: number) => {
    g.window.scrollY = y;
    for (const h of [...listeners]) h();
  };
  const Q1 = '/gst-f5-return?from=2026-02-01&to=2026-04-30';
  const DOC = '/doc/SalesInvoice/SINV-1002';
  const answer = { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_MANY };
  try {
    signedIn('owner');
    const first = await mountPage(PAGE, {
      route: Q1,
      mocks: mocks(() => answer),
    });
    await settle(4);
    scrollTo(2500);
    first.unmount();
    // Back, and gone again before the view has answered.
    g.window.history.state = { forward: DOC };
    let release: () => void = () => undefined;
    const gate = new Promise((r) => (release = () => r(answer)));
    signedIn('owner');
    const slow = await mountPage(PAGE, { route: Q1, mocks: mocks(() => gate) });
    slow.unmount();
    release();
    await settle(4);
    const keptY = gstF5Kept.y;
    scrollTo(999);
    t.deepEqual(
      [scrolled, listeners.size, gstF5Kept.y === keptY],
      [[], 0, true],
      'the load ends after the page has gone: no scroll to the old place, no listener left, the kept place unmoved by the next page'
    );
    // A fresh visit, gone before its view has answered.
    g.window.history.state = {};
    let release2: () => void = () => undefined;
    const gate2 = new Promise((r) => (release2 = () => r(answer)));
    signedIn('owner');
    const fresh = await mountPage(PAGE, {
      route: Q1,
      mocks: mocks(() => gate2),
    });
    fresh.unmount();
    release2();
    await settle(4);
    t.deepEqual(
      [scrolled, listeners.size],
      [[], 0],
      'a fresh visit gone during the load: no listener left either'
    );
  } finally {
    g.window = savedWindow;
    forgetKept();
  }
  t.end();
});

test('issue 120 sweep-3a2 delta (the verifier’s S4-E, mutation I): a fresh visit left without scrolling, then Back: the top, not an older visit’s place', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const scrolled: number[][] = [];
  const listeners = new Set<() => void>();
  g.window = {
    ...(savedWindow ?? {}),
    history: { state: {} },
    scrollY: 0,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.add(h);
    },
    removeEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.delete(h);
    },
  };
  const scrollTo = (y: number) => {
    g.window.scrollY = y;
    for (const h of [...listeners]) h();
  };
  const Q1 = '/gst-f5-return?from=2026-02-01&to=2026-04-30';
  const DOC = '/doc/SalesInvoice/SINV-1002';
  const answer = { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_MANY };
  const visit = async () => {
    signedIn('owner');
    const page = await mountPage(PAGE, {
      route: Q1,
      mocks: mocks(() => answer),
    });
    await settle(4);
    return page;
  };
  try {
    // An earlier visit, scrolled down.
    const earlier = await visit();
    scrollTo(2700);
    earlier.unmount();
    // A fresh visit (not Back) to the same period, left without a scroll.
    g.window.scrollY = 0;
    const fresh = await visit();
    fresh.unmount();
    g.window.history.state = { forward: DOC };
    const back = await visit();
    try {
      t.deepEqual(
        scrolled,
        [],
        'Back to the fresh visit: at the top, not the earlier visit’s 2700'
      );
    } finally {
      back.unmount();
    }
  } finally {
    g.window = savedWindow;
    forgetKept();
  }
  t.end();
});

test('issue 120 sweep-3a2 fix-up (Product/UX S4-1): the place kept is the scroll listener’s last, not scrollY re-read as the page goes (the browser may have clamped it to the next page’s layout); a place restored is kept again', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const scrolled: number[][] = [];
  const listeners = new Set<() => void>();
  g.window = {
    ...(savedWindow ?? {}),
    history: { state: {} },
    scrollY: 0,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.add(h);
    },
    removeEventListener: (e: string, h: () => void) => {
      if (e === 'scroll') listeners.delete(h);
    },
  };
  const scrollTo = (y: number) => {
    g.window.scrollY = y;
    for (const h of [...listeners]) h();
  };
  const Q1 = '/gst-f5-return?from=2026-02-01&to=2026-04-30';
  const DOC = '/doc/SalesInvoice/SINV-1002';
  const answer = { gstF5Return: GST_F5_QUARTER, invoiceNow: IN_MANY };
  const visit = async (route: string) => {
    signedIn('owner');
    const page = await mountPage(PAGE, { route, mocks: mocks(() => answer) });
    await settle(4);
    return page;
  };
  try {
    const first = await visit(Q1);
    try {
      scrollTo(4100);
      await first.push(DOC);
      // The next page's layout, wider: the browser clamps scrollY, with no
      // scroll event before the page goes.
      g.window.scrollY = 3948;
    } finally {
      first.unmount();
    }
    g.window.history.state = { forward: DOC };
    const back = await visit(Q1);
    try {
      t.deepEqual(
        scrolled.at(-1),
        [0, 4100],
        'Back: the listener’s place, 4100, not the clamped 3948'
      );
    } finally {
      // To the document again without scrolling: the restored place stays.
      back.unmount();
    }
    const again = await visit(Q1);
    try {
      t.deepEqual(
        scrolled.slice(-2),
        [
          [0, 4100],
          [0, 4100],
        ],
        'Back again, with no scroll in between: the same place'
      );
    } finally {
      again.unmount();
    }
  } finally {
    g.window = savedWindow;
    forgetKept();
  }
  t.end();
});

test('issue 120 sweep-3a2 (Product/UX S4-3): “Check the customer”, one row per customer: its sales linked inline by date, a credit note marked, the reason once; the title still counts the documents; en, vi and pl', async (t) => {
  const A = 'Sample Retail Buyer A';
  const B = 'Sample Retail Buyer B';
  const posted = () => [inLack('PARTY_NO_ADDRESS', { fixed: true })];
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 4, uncoded: 0 },
    documents: [
      inDoc('SalesInvoice', 'SINV-1002', '2026-02-03', A, posted()),
      inDoc('SalesInvoice', 'SINV-1004', '2026-02-05', B, posted()),
      inDoc('SalesInvoice', 'SINV-1006', '2026-02-10', A, posted()),
      inDoc('SalesInvoice', 'SINV-1014', '2026-03-02', A, posted(), {
        isReturn: true,
      }),
    ],
    documentsListed: 4,
    documentsToList: 4,
  };
  const seen: Any[] = [];
  const lines: string[] = [];
  for (const lang of LANGS3) {
    const p = await sheet(data, { lang });
    const c = group(p, 'customer');
    const rows = of(c.block, 'invoice-now-row');
    seen.push([
      c.title,
      rows.map((r) => [
        flat(of(r, 'invoice-now-party')[0]),
        of(r, 'invoice-now-document').map((d) => d.props.href),
        flat(of(r, 'invoice-now-type')[0]),
        of(r, 'invoice-now-lack').map(flat),
        flat(of(r, 'invoice-now-note')[0]),
      ]),
    ]);
    lines.push(flat(allNodes(rows[0]).find((n) => n.tag === 'p')));
    p.unmount();
  }
  const doc = (n: string) => `/doc/SalesInvoice/${n}`;
  t.deepEqual(
    seen,
    LANGS3.map((lang) => {
      const w = words(lang);
      const note = w['docType.SalesInvoice.return'];
      return [
        fill(w['gstF5.invoiceNowData.customer.title'], { count: 4 }),
        [
          [
            `${A}:`,
            [doc('SINV-1002'), doc('SINV-1006'), doc('SINV-1014')],
            `(${note.charAt(0).toLowerCase()}${note.slice(1)})`,
            [w['gstF5.invoiceNowData.lack.partyNoAddress.customerFixed']],
            w['gstF5.invoiceNowData.correction.note'],
          ],
          [
            `${B}:`,
            [doc('SINV-1004')],
            '',
            [w['gstF5.invoiceNowData.lack.partyNoAddress.customerFixed']],
            '',
          ],
        ],
      ];
    }),
    'two customers, three sales and one: two rows, four links, each its own document; the credit note marked; the reason once; the title counts the four documents'
  );
  t.deepEqual(
    lines,
    [
      'Sample Retail Buyer A: SINV-1002, SINV-1006, SINV-1014 (credit note)',
      'Sample Retail Buyer A: SINV-1002, SINV-1006, SINV-1014 (chứng từ hàng bán trả lại)',
      'Sample Retail Buyer A: SINV-1002, SINV-1006, SINV-1014 (faktura korygująca sprzedaży)',
    ],
    'the row as read, in en, vi and pl'
  );
  const many = await sheet(IN_MANY);
  t.deepEqual(
    [
      group(many, 'customer').title,
      group(many, 'customer').rows.length,
      of(group(many, 'customer').block, 'invoice-now-document').length,
      of(group(many, 'customer').block, 'invoice-now-show-all').length,
    ],
    ['Check the customer (3)', 1, 3, 0],
    'one customer’s three sales: one row, three links'
  );
  many.unmount();
  // "Show all" counts customer rows: twelve sales from eleven customers,
  // then eleven sales from two.
  const sales = (n: number, customers: number): GstF5InvoiceNow => ({
    ...data,
    counts: { ...data.counts, withLacks: n },
    documents: Array.from({ length: n }, (_, i) =>
      inDoc(
        'SalesInvoice',
        `SINV-${2000 + i}`,
        `2026-02-${String(1 + i).padStart(2, '0')}`,
        `Sample Retail Buyer ${100 + (i % customers)}`,
        posted()
      )
    ),
    documentsListed: n,
    documentsToList: n,
  });
  const eleven = await sheet(sales(12, 11));
  const button = () =>
    of(group(eleven, 'customer').block, 'invoice-now-show-all')[0] ?? null;
  const before = [
    group(eleven, 'customer').title,
    group(eleven, 'customer').rows.length,
    flat(button()),
  ];
  await (button()!.props.onClick as () => unknown)();
  await settle();
  t.deepEqual(
    [...before, group(eleven, 'customer').rows.length],
    ['Check the customer (12)', 10, 'Show all 11 customers', 11],
    'eleven customers: ten rows, “Show all 11 customers”, then all eleven'
  );
  eleven.unmount();
  forgetKept();
  const two = await sheet(sales(11, 2));
  t.deepEqual(
    [
      group(two, 'customer').rows.length,
      of(group(two, 'customer').block, 'invoice-now-show-all').length,
    ],
    [2, 0],
    'eleven sales from two customers: two rows, no “Show all”'
  );
  two.unmount();
  t.end();
});

test('issue 120 sweep-3a2 fix-up (the verifier’s S4-1): a customer row whose credit note isn’t its last document still has the accountant’s line; a row with none has none', async (t) => {
  const A = 'Sample Retail Buyer A';
  const B = 'Sample Retail Buyer B';
  const posted = () => [inLack('PARTY_NO_ADDRESS', { fixed: true })];
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 4, uncoded: 0 },
    documents: [
      inDoc('SalesInvoice', 'SINV-1002', '2026-02-03', A, posted()),
      inDoc('SalesInvoice', 'SINV-1003', '2026-02-04', A, posted(), {
        isReturn: true,
      }),
      inDoc('SalesInvoice', 'SINV-1004', '2026-02-05', B, posted()),
      inDoc('SalesInvoice', 'SINV-1006', '2026-02-10', A, posted()),
    ],
    documentsListed: 4,
    documentsToList: 4,
  };
  const p = await sheet(data);
  try {
    t.deepEqual(
      of(group(p, 'customer').block, 'invoice-now-row').map((r) => [
        flat(of(r, 'invoice-now-party')[0]),
        of(r, 'invoice-now-document').map(flat),
        of(r, 'invoice-now-note').map(flat),
      ]),
      [
        [
          `${A}:`,
          ['SINV-1002', 'SINV-1003', 'SINV-1006'],
          [words('en')['gstF5.invoiceNowData.correction.note']],
        ],
        [`${B}:`, ['SINV-1004'], []],
      ],
      'the credit note second of three: the row has the accountant’s line; the row without one has none'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('issue 120 sweep-3a2 fix-up (the lead): a customer row with two credit notes asks the accountant about these notes; a row with one, about this note; en, vi and pl', async (t) => {
  const A = 'Sample Retail Buyer A';
  const B = 'Sample Retail Buyer B';
  const posted = () => [inLack('PARTY_NO_ADDRESS', { fixed: true })];
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 4, uncoded: 0 },
    documents: [
      inDoc('SalesInvoice', 'SINV-1002', '2026-02-03', A, posted(), {
        isReturn: true,
      }),
      inDoc('SalesInvoice', 'SINV-1004', '2026-02-05', B, posted(), {
        isReturn: true,
      }),
      inDoc('SalesInvoice', 'SINV-1006', '2026-02-10', A, posted()),
      inDoc('SalesInvoice', 'SINV-1014', '2026-03-02', A, posted(), {
        isReturn: true,
      }),
    ],
    documentsListed: 4,
    documentsToList: 4,
  };
  const seen: string[][][] = [];
  for (const lang of LANGS3) {
    const p = await sheet(data, { lang });
    try {
      seen.push(
        of(group(p, 'customer').block, 'invoice-now-row').map((r) =>
          of(r, 'invoice-now-note').map(flat)
        )
      );
    } finally {
      p.unmount();
    }
  }
  t.deepEqual(
    seen,
    LANGS3.map((lang) => [
      [words(lang)['gstF5.invoiceNowData.customer.notes']],
      [words(lang)['gstF5.invoiceNowData.correction.note']],
    ]),
    'two credit notes on a row: these notes; one: this note'
  );
  t.deepEqual(
    LANGS3.map((lang) => words(lang)['gstF5.invoiceNowData.customer.notes']),
    [
      'Ask your accountant how to correct these notes.',
      'Hãy hỏi kế toán cách điều chỉnh các chứng từ này.',
      'Zapytaj księgowego, jak skorygować te dokumenty korygujące.',
    ],
    'the words as given'
  );
  t.end();
});

/**
 * An element's inline style declarations whose property matches `key` (and
 * whose value matches `value`), as "style <property>: <value>". The test
 * renderer keeps props.style as Vue gives it: a static style="…" or a bound
 * :style object as an object (kebab or camel keys), a bound :style string
 * as that string.
 */
const styleOf = (x: TestNode, key: RegExp, value = /(?:)/): string[] => {
  const s = x.props.style;
  const pairs: [string, string][] =
    typeof s === 'string'
      ? s
          .split(';')
          .map((d) => d.trim())
          .filter((d) => d)
          .map((d) => {
            const at = d.indexOf(':');
            return at < 0
              ? [d, '']
              : [d.slice(0, at).trim(), d.slice(at + 1).trim()];
          })
      : s && typeof s === 'object'
      ? Object.entries(s as Record<string, unknown>)
          .filter(([, v]) => v != null && v !== '')
          .map(([k, v]) => [k, String(v)])
      : [];
  return pairs
    .filter(([k, v]) => key.test(k) && value.test(v))
    .map(([k, v]) => `style ${k}: ${v}`);
};
/**
 * Issue 120 (Product/UX S3; the verifier's S4): what would keep an element
 * from wrapping: a nowrap class (whitespace- or text-), truncate (nowrap
 * too), a whitespace-pre* class, or an inline white-space, text-wrap or
 * text-wrap-mode style (string, camel or kebab keys). Issue 120 (L43, the
 * L40 verifier's S4-2): also what would split its words anywhere,
 * `break-all` or an inline word-break: break-all.
 */
const wrapStops = (x: TestNode): string[] => [
  ...classes(x).filter((c) =>
    /nowrap|(^|[:!])(truncate$|whitespace-pre|break-all$)/.test(c)
  ),
  ...styleOf(x, /^(white-?space|text-?wrap(-?mode)?)$/i),
  ...styleOf(x, /^word-?break$/i, /^break-all$/i),
];
/**
 * Issue 120 L40: an inline-block (or another atomic inline box:
 * inline-flex, inline-grid, inline-table), by class or inline display
 * style. On a customer row's line it would open a break before the comma
 * after its item; the mark keeps with its document by a plain space, never
 * by a box.
 */
const boxStops = (x: TestNode): string[] => [
  ...classes(x).filter((c) =>
    /(^|[:!])inline-(block|flex|grid|table)$/.test(c)
  ),
  ...styleOf(x, /^display$/i, /inline-(block|flex|grid|table)/i),
];

test('issue 120 sweep-3a2 fix-up (Product/UX S3-1), Product/UX S3 (pl at 320) and L40: in a customer row each document is one inline piece, its name whole, a plain space before its mark’s “(”, the comma outside, so a line breaks only after a comma, before the “(” or among the mark’s own words; nothing from the li to the mark is an inline-block; en, vi and pl', async (t) => {
  const A = 'Sample Retail Buyer A';
  const posted = () => [inLack('PARTY_NO_ADDRESS', { fixed: true })];
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 3, uncoded: 0 },
    documents: [
      inDoc('SalesInvoice', 'SINV-1002', '2026-02-03', A, posted()),
      inDoc('SalesInvoice', 'SINV-1006', '2026-02-10', A, posted(), {
        isReturn: true,
      }),
      inDoc('SalesInvoice', 'SINV-1014', '2026-03-02', A, posted()),
    ],
    documentsListed: 3,
    documentsToList: 3,
  };
  const seen: Any[] = [];
  // On the path below, whatever keeps an element from wrapping (wrapStops)
  // and any inline-block (boxStops, issue 120 L40).
  const stops = (x: TestNode): string[] => [...wrapStops(x), ...boxStops(x)];
  // The two helpers read each form they refuse: classes with a variant,
  // a style string, camel and kebab keys; an empty value sets nothing.
  const fake = (props: Record<string, unknown>): TestNode => ({
    kind: 'element',
    tag: 'span',
    text: '',
    props,
    children: [],
    parent: null,
  });
  t.deepEqual(
    [
      { class: 'link whitespace-nowrap' },
      { class: 'text-nowrap sm:truncate' },
      { class: 'md:whitespace-pre-line' },
      { style: 'color: red; white-space: nowrap' },
      { style: 'text-wrap: nowrap' },
      { style: 'text-wrap-mode:nowrap' },
      { style: { whiteSpace: 'nowrap' } },
      { style: { textWrap: 'nowrap' } },
      { style: { textWrapMode: 'nowrap' } },
      { style: { 'text-wrap': 'nowrap' } },
      { style: { 'text-wrap-mode': 'nowrap' } },
      { style: { textWrap: '', whiteSpace: null } },
      { class: 'inline-block max-w-full' },
      { class: 'sm:inline-flex' },
      { style: 'display: inline-block' },
      { style: { display: 'inline-grid' } },
      { class: 'flex-wrap wrap-anywhere', style: { display: 'inline' } },
      { class: 'break-all' },
      { class: 'md:break-all' },
      { style: 'word-break: break-all' },
      { style: { wordBreak: 'break-all' } },
      { style: { 'word-break': 'break-all' } },
      { class: 'break-words', style: { wordBreak: 'normal' } },
    ].map((props) => stops(fake(props))),
    [
      ['whitespace-nowrap'],
      ['text-nowrap', 'sm:truncate'],
      ['md:whitespace-pre-line'],
      ['style white-space: nowrap'],
      ['style text-wrap: nowrap'],
      ['style text-wrap-mode: nowrap'],
      ['style whiteSpace: nowrap'],
      ['style textWrap: nowrap'],
      ['style textWrapMode: nowrap'],
      ['style text-wrap: nowrap'],
      ['style text-wrap-mode: nowrap'],
      [],
      ['inline-block'],
      ['sm:inline-flex'],
      ['style display: inline-block'],
      ['style display: inline-grid'],
      [],
      ['break-all'],
      ['md:break-all'],
      ['style word-break: break-all'],
      ['style wordBreak: break-all'],
      ['style word-break: break-all'],
      [],
    ],
    'the path’s check refuses nowrap, truncate and whitespace-pre* classes, inline white-space, text-wrap and text-wrap-mode styles (string, camel or kebab), an inline-block by class or display style, and (L43) break-all by class or word-break style; a wrapping class, plain inline display, break-words or word-break: normal passes'
  );
  // L43: the section has no style block of its own, so no rule there can
  // keep its lines from wrapping or split their words; the path's classes
  // and inline styles, checked here, are all there is.
  t.notOk(
    /<style[\s>]/.test(fs.readFileSync(SECTION, 'utf8')),
    'InvoiceNowReadiness.vue has no style block'
  );
  const label = (x: TestNode) => String(x.props['data-test'] ?? x.tag);
  const walked: Any[] = [];
  const stopped: Any[] = [];
  for (const lang of LANGS3) {
    const p = await sheet(data, { lang });
    try {
      const row = of(group(p, 'customer').block, 'invoice-now-row')[0];
      const items = of(row, 'invoice-now-item');
      // An item's path: up from it to the row's <li> (the li, its p, any
      // element between), then the item's own elements (it, the name's
      // link, the mark).
      const path = (n: TestNode) => {
        const up: TestNode[] = [];
        for (let x = n.parent; x; x = x.parent) {
          up.unshift(x);
          if (x === row) break;
        }
        return [...up, ...allNodes(n)].filter((x) => x.kind === 'element');
      };
      seen.push([
        items.map((n) => [
          n.tag,
          // The piece may wrap (only inside its mark): not nowrap, and
          // inline, so no break opens before the comma after it.
          classes(n).includes('whitespace-nowrap'),
          classes(n).includes('inline-block'),
          of(n, 'invoice-now-document').map((a) => [
            flat(a),
            classes(a).includes('whitespace-nowrap'),
          ]),
          of(n, 'invoice-now-type').length,
          flat(n),
          // Issue 120 L40: the text as rendered, a plain space (U+0020,
          // not U+00A0) between the name and "(", so a narrow line breaks
          // before the "(" and the mark reads as one piece; the space in
          // the mark's own span.
          textOf(n),
          textOf(n).includes('\u00a0'),
          of(n, 'invoice-now-type').map(textOf),
        ]),
        flat(items[0]?.parent),
      ]);
      walked.push(items.map((n) => path(n).map(label)));
      stopped.push(
        items.map((n) =>
          path(n).flatMap((x) => stops(x).map((s) => `${label(x)}: ${s}`))
        )
      );
    } finally {
      p.unmount();
    }
  }
  // Product/UX S3 (pl at 320): the mark may wrap among its own words, or
  // "CN-2026-0012 (faktura korygująca sprzedaży)" is wider than a 320 px
  // page's line again and the page scrolls sideways. So from the row's
  // <li> down to the mark only the name's link is nowrap (the name stays
  // whole), and nothing on that path, the link included, truncates, has a
  // whitespace-pre* class or text-nowrap, or sets white-space, text-wrap or
  // text-wrap-mode inline (the verifier's S4). Issue 120 L40: nor is
  // anything there an inline-block, by class or display style: on the item
  // it would open a break before the comma after it, and the mark keeps
  // with its name by its plain space, not by a box.
  t.deepEqual(
    walked,
    LANGS3.map(() => [
      ['invoice-now-row', 'p', 'invoice-now-item', 'invoice-now-document'],
      [
        'invoice-now-row',
        'p',
        'invoice-now-item',
        'invoice-now-document',
        'invoice-now-type',
      ],
      ['invoice-now-row', 'p', 'invoice-now-item', 'invoice-now-document'],
    ]),
    'the pin below reads each item’s whole path: the row’s li, its p, the item, the name’s link, the mark'
  );
  t.deepEqual(
    stopped,
    LANGS3.map(() => [
      ['invoice-now-document: whitespace-nowrap'],
      ['invoice-now-document: whitespace-nowrap'],
      ['invoice-now-document: whitespace-nowrap'],
    ]),
    'from the row’s li down to the mark only the name’s link is nowrap; no element there (the link included) has truncate, a whitespace-pre* class, text-nowrap, an inline white-space, text-wrap or text-wrap-mode style, or an inline-block (class or display style)'
  );
  t.deepEqual(
    seen,
    LANGS3.map((lang) => {
      const w = words(lang)['docType.SalesInvoice.return'];
      const mark = `SINV-1006 (${
        w.charAt(0).toLocaleLowerCase(lang) + w.slice(1)
      })`;
      return [
        [
          [
            'span',
            false,
            false,
            [['SINV-1002', true]],
            0,
            'SINV-1002',
            'SINV-1002',
            false,
            [],
          ],
          [
            'span',
            false,
            false,
            [['SINV-1006', true]],
            1,
            mark,
            mark,
            false,
            [mark.slice('SINV-1006'.length)],
          ],
          [
            'span',
            false,
            false,
            [['SINV-1014', true]],
            0,
            'SINV-1014',
            'SINV-1014',
            false,
            [],
          ],
        ],
        `${A}: SINV-1002, ${mark}, SINV-1014`,
      ];
    }),
    'each document in an inline span (not nowrap, not inline-block) with its mark, no comma inside; its name in a nowrap link; a plain space (U+0020, never U+00A0) before “(”, in the mark’s own span; the words as before; the commas between the spans'
  );
  t.end();
});

test('issue 120 sweep-3a2 fix-up (Product/UX S3-2): “Check the customer”’s button names its customers, both ways; its title still counts the documents; another group’s button as before; en, vi and pl', async (t) => {
  const posted = () => [inLack('PARTY_NO_ADDRESS', { fixed: true })];
  // Twelve sales from eleven customers, and eleven purchases to correct.
  const data: GstF5InvoiceNow = {
    ...IN_DOCUMENTS_ONLY,
    counts: { ...IN_DOCUMENTS_ONLY.counts, withLacks: 23, uncoded: 0 },
    documents: [
      ...Array.from({ length: 12 }, (_, i) =>
        inDoc(
          'SalesInvoice',
          `SINV-${2000 + i}`,
          `2026-02-${String(1 + i).padStart(2, '0')}`,
          `Sample Retail Buyer ${100 + (i % 11)}`,
          posted()
        )
      ),
      ...Array.from({ length: 11 }, (_, i) =>
        inDoc(
          'PurchaseInvoice',
          `PINV-${3000 + i}`,
          '2026-03-02',
          'Harbour Supplies (sample)',
          [inLack('SUPPLIER_NO_GST_NUMBER')]
        )
      ),
    ],
    documentsListed: 23,
    documentsToList: 23,
  };
  const seen: Any[] = [];
  forgetKept();
  for (const lang of LANGS3) {
    const p = await sheet(data, { lang });
    try {
      const button = (g: string) =>
        of(group(p, g).block, 'invoice-now-show-all')[0] ?? null;
      const shut = [
        group(p, 'customer').title,
        flat(button('customer')),
        flat(button('details')),
      ];
      await (button('customer')!.props.onClick as () => unknown)();
      await (button('details')!.props.onClick as () => unknown)();
      await settle();
      seen.push([
        ...shut,
        flat(button('customer')),
        flat(button('details')),
        group(p, 'customer').rows.length,
      ]);
    } finally {
      p.unmount();
      forgetKept();
    }
  }
  t.deepEqual(
    seen,
    LANGS3.map((lang) => {
      const w = words(lang);
      const D = 'gstF5.invoiceNowData';
      return [
        fill(w[`${D}.customer.title`], { count: 12 }),
        fill(w[`${D}.customer.showAll`], { count: 11 }),
        fill(w[`${D}.showAll`], { count: 11 }),
        fill(w[`${D}.customer.showFirst`], { count: 10 }),
        fill(w[`${D}.showFirst`], { count: 10 }),
        11,
      ];
    }),
    'the customer group’s button: all eleven customers, then the first ten customers; the other group’s as before'
  );
  t.deepEqual(
    LANGS3.map((lang) => [
      words(lang)['gstF5.invoiceNowData.customer.showAll'],
      words(lang)['gstF5.invoiceNowData.customer.showFirst'],
    ]),
    [
      ['Show all {count} customers', 'Show the first {count} customers only'],
      ['Hiện tất cả {count} khách hàng', 'Chỉ hiện {count} khách hàng đầu'],
      [
        'Pokaż wszystkich klientów ({count})',
        'Pokaż tylko pierwszych {count} klientów',
      ],
    ],
    'the words as given'
  );
  t.end();
});

test('issue 120 in1c: in2a’s stored fields on the screen: each code’s group and words in en, vi and pl; the owner confirms an older document’s UEN, a viewer reads that the owner does', async (t) => {
  const g = await import('../src/lib/gstF5');
  const sale = (lacks: Any[], more: Partial<GstF5InvoiceNowDocument> = {}) =>
    inDoc('SalesInvoice', 'S', '2026-03-01', 'Sample Customer', lacks, more);
  const purchase = (lacks: Any[]) =>
    inDoc('PurchaseInvoice', 'P', '2026-03-01', 'Sample Supplier', lacks);
  const fixed = (code: string) => inLack(code, { fixed: true });
  const confirm = () => inLack('PARTY_LEGAL_ID_NOT_CONFIRMED');
  const unit = () => inLack('LINE_NO_UNIT_CODE', { lines: [2] });
  t.deepEqual(
    [
      sale([fixed('PARTY_NO_LEGAL_ID')]),
      sale([fixed('PARTY_NO_LEGAL_ID'), fixed('PARTY_NO_POSTAL_CODE')]),
      sale([fixed('PARTY_NO_LEGAL_ID')], { isReturn: true }),
      sale([
        fixed('PARTY_NO_LEGAL_ID'),
        inLack('LINE_NO_GST_CODE', { lines: [1] }),
      ]),
      purchase([fixed('PARTY_NO_LEGAL_ID')]),
      sale([confirm()]),
      purchase([confirm()]),
      sale([confirm(), fixed('PARTY_NO_ADDRESS')]),
      sale([confirm(), inLack('LINE_NO_ITEM_NAME', { lines: [1] })]),
      purchase([unit()]),
      sale([unit(), inLack('SUPPLIER_NO_GST_NUMBER')]),
      sale([fixed('DOCUMENT_NO_UUID')]),
      purchase([fixed('DOCUMENT_NO_UUID'), unit()]),
    ].map((d) => g.invoiceNowGroup(d)),
    [
      'customer',
      'customer',
      'customer',
      'correction',
      'correction',
      'confirm',
      'confirm',
      'customer',
      'correction',
      'details',
      'details',
      'correction',
      'correction',
    ],
    'posted without a UEN: a sale with the customers to check (alone or with its posted address), with anything else to correct, and a purchase to correct; an older document’s UEN alone: to confirm (Product/UX’s as-built S3-1); a unit code: details; no UUID: to correct'
  );

  // The words, as the section says them, owner, en.
  const p = await sheet(IN_STORED);
  t.deepEqual(
    p.byTest('invoice-now-company-lack').map(flat),
    [
      'Your company has no Peppol ID. It’s the ID your InvoiceNow Access Point registers for your company: usually 0195:SGUEN and your UEN. Ask your agent to add it.',
    ],
    'Your company: no Peppol ID, what it is, the agent adds it'
  );
  const rows = (gr: string) => group(p, gr).rows.map((r) => [r.name, r.lacks]);
  t.deepEqual(
    [
      rows('correction'),
      group(p, 'customer').block ? true : false,
      rows('details'),
      p.byTest('invoice-now-group').map((b) => b.props['data-group']),
    ],
    [
      [
        ['PINV-2026-0412', ['The supplier had no UEN when it was posted.']],
        [
          'SINV-2026-0413',
          [
            'It has no document UUID, which every posted invoice should have. Report this as a fault in Pacioli.',
          ],
        ],
      ],
      true,
      [['PINV-2026-0416', ['Line 2 is in a unit with no UN/ECE unit code.']]],
      ['correction', 'customer', 'details', 'confirm'],
    ],
    'to correct: the supplier’s UEN, the UUID (report it); details: the unit code; the older sale’s UEN in the last group'
  );
  const customer = of(group(p, 'customer').block, 'invoice-now-row');
  t.deepEqual(
    customer.map((r) => [
      flat(of(r, 'invoice-now-party')[0]),
      of(r, 'invoice-now-lack').map(flat),
      flat(of(r, 'invoice-now-confirm')[0]),
    ]),
    [
      [
        'Sample Design Studio Pte. Ltd.:',
        ['The customer had no UEN when it was posted.'],
        '',
      ],
      [
        'Sample Walk-in Buyer:',
        [
          'The customer had no address when it was posted.',
          'The customer’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
        ],
        'You confirm it from the original invoice; your agent can’t. Confirm the UEN',
      ],
    ],
    'check the customer: posted without the UEN; an older sale with the owner’s own line, linked to its confirm page (L20)'
  );
  const details = of(group(p, 'details').block, 'invoice-now-row');
  const older = group(p, 'confirm');
  t.deepEqual(
    [
      group(p, 'details').way,
      details.map((r) => flat(of(r, 'invoice-now-confirm')[0])),
      of(group(p, 'correction').block, 'invoice-now-confirm').length,
      older.title,
      older.way,
      of(older.block, 'invoice-now-row').map((r) => [
        flat(of(r, 'invoice-now-party')[0]),
        of(r, 'invoice-now-document').map(flat),
        of(r, 'invoice-now-lack').map(flat),
        of(r, 'invoice-now-confirm').length,
      ]),
    ],
    [
      'Ask your agent to add the missing details. These documents pick them up at once.',
      [''],
      0,
      'Confirm older UENs (1)',
      'You confirm each UEN from the original invoice; your agent can’t.',
      [
        [
          'Sample Older Customer Pte. Ltd.:',
          ['SINV-2026-0414'],
          [
            'The customer’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
          ],
          0,
        ],
      ],
    ],
    'details: the agent’s line, no owner’s line; none in the group to correct; the older sale alone in Confirm older UENs, by party, the owner’s line once for the group'
  );
  p.unmount();

  // The verifier's S2-1: an older document with something else to correct
  // is in "Need a correction", where its row never gets the owner's line
  // (the new invoice carries the UEN), owner or viewer; the owner's lines
  // in the other groups stay.
  const olderToCorrect = inDoc(
    'SalesInvoice',
    'SINV-2026-0417',
    '2026-02-18',
    'Sample Older Retailer Pte. Ltd.',
    [
      inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
      inLack('LINE_NO_ITEM_NAME', { lines: [1] }),
    ]
  );
  const withOlderToCorrect: GstF5InvoiceNow = {
    ...IN_STORED,
    documents: [...IN_STORED.documents, olderToCorrect],
    documentsListed: IN_STORED.documents.length + 1,
    documentsToList: IN_STORED.documents.length + 1,
  };
  const L1 = 'gstF5.invoiceNowData.lack';
  for (const role of ['owner', 'viewer'] as const) {
    const q = await sheet(withOlderToCorrect, { role });
    const correction = group(q, 'correction');
    const row = correction.rows.find((r) => r.name === 'SINV-2026-0417');
    t.deepEqual(
      [
        correction.rows.map((r) => r.name),
        row?.lacks.length,
        row?.lacks.includes(en()[`${L1}.partyLegalIdNotConfirmed.customer`]),
        of(correction.block, 'invoice-now-confirm').length,
        q.byTest('invoice-now-confirm').length,
      ],
      [['PINV-2026-0412', 'SINV-2026-0413', 'SINV-2026-0417'], 2, true, 0, 1],
      `${role}: an older sale with an item name to correct is in the group to correct, its UEN said, no owner’s line there; the owner’s line on the customer’s row stays`
    );
    q.unmount();
  }

  // Only an older document's UEN: "Confirm older UENs" alone, the owner's
  // line for the group, none on its rows.
  const onlyConfirm: GstF5InvoiceNow = {
    ...IN_STORED,
    companyLacks: [],
    documents: IN_STORED.documents.filter((d) => d.name === 'SINV-2026-0414'),
    documentsListed: 1,
    documentsToList: 1,
  };
  const said: string[][] = [];
  for (const role of ['owner', 'viewer'] as const)
    for (const lang of LANGS3) {
      const q = await sheet(onlyConfirm, { role, lang });
      said.push([
        group(q, 'confirm').way,
        String(q.byTest('invoice-now-confirm').length),
        q
          .byTest('invoice-now-group')
          .map((b) => b.props['data-group'])
          .join(),
      ]);
      q.unmount();
    }
  const D = 'gstF5.invoiceNowData.details';
  const C = 'gstF5.invoiceNowData.confirm';
  t.deepEqual(
    said,
    [
      [words('en')[`${C}.wayOwner`], '0', 'confirm'],
      [words('vi')[`${C}.wayOwner`], '0', 'confirm'],
      [words('pl')[`${C}.wayOwner`], '0', 'confirm'],
      [words('en')[`${C}.wayViewer`], '0', 'confirm'],
      [words('vi')[`${C}.wayViewer`], '0', 'confirm'],
      [words('pl')[`${C}.wayViewer`], '0', 'confirm'],
    ],
    'only older documents’ UENs: Confirm older UENs alone, the owner’s line, owner or viewer, in en, vi and pl'
  );
  t.deepEqual(
    [
      words('en')[`${C}.wayOwner`],
      words('en')[`${C}.wayViewer`],
      words('en')[`${D}.confirmViewer`],
    ],
    [
      'You confirm each UEN from the original invoice; your agent can’t.',
      'The owner confirms each UEN from the original invoice.',
      'The owner confirms it from the original invoice.',
    ],
    'the owner confirms it; a viewer reads that the owner does'
  );
  t.notOk(
    LANGS3.some((lang) =>
      [
        `${D}.confirmOwner`,
        `${D}.confirmViewer`,
        `${C}.wayOwner`,
        `${C}.wayViewer`,
      ].some((k) =>
        /Ask your agent|asks the agent|Hãy nhờ agent|nhờ agent|Poproś agenta|prosi agenta/.test(
          words(lang)[k]
        )
      )
    ),
    'never an agent’s way out for an older document’s UEN, in any language'
  );
  // Issue 120 L20: the owner's confirm page has landed: no line says
  // there's no screen for it, in any language, and the keys that did are
  // retired (the lead, 12-14).
  const NO_SCREEN: Record<Lang, RegExp> = {
    en: /doesn’t have a screen|no screen/,
    vi: /chưa có màn hình/,
    pl: /nie ma jeszcze na to ekranu/,
  } as Record<Lang, RegExp>;
  t.deepEqual(
    LANGS3.map((lang) => [
      Object.entries(words(lang))
        .filter(([, v]) => NO_SCREEN[lang].test(v))
        .map(([k]) => k),
      `${D}.confirm` in words(lang),
      `${C}.way` in words(lang),
    ]),
    LANGS3.map(() => [[], false, false]),
    'no word says Pacioli has no screen for it, in en, vi or pl; details.confirm and confirm.way retired'
  );

  t.ok(
    LANGS3.every((lang) =>
      ['peppolWay', 'peppolWayViewer'].every((k) =>
        words(lang)[`gstF5.invoiceNowData.company.${k}`].includes('0195:SGUEN')
      )
    ),
    'the Peppol ID’s way out keeps 0195:SGUEN as it is, in en, vi and pl'
  );

  // A viewer and vi and pl, the stored sample: each new code's words.
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      const q = await sheet(IN_STORED, { role, lang });
      const w = words(lang);
      const L = 'gstF5.invoiceNowData.lack';
      const lines = (n: number) =>
        fill(
          w[`${L}.lineNoUnitCode.${new Intl.PluralRules(lang).select(n)}`] ??
            w[`${L}.lineNoUnitCode.other`],
          { lines: '2' }
        );
      t.deepEqual(
        [
          q.byTest('invoice-now-company-lack').map(flat),
          group(q, 'correction').rows.map((r) => r.lacks),
          group(q, 'details').rows.map((r) => r.lacks),
          of(group(q, 'confirm').block, 'invoice-now-lack').map(flat),
          group(q, 'confirm').way,
          q.byTest('invoice-now-confirm').map(flat),
        ],
        [
          [
            `${w[`${L}.companyNoPeppolId`]} ${
              w[
                `gstF5.invoiceNowData.company.${
                  role === 'owner' ? 'peppolWay' : 'peppolWayViewer'
                }`
              ]
            }`,
          ],
          [[w[`${L}.partyNoLegalId.supplier`]], [w[`${L}.noUuid`]]],
          [[lines(1)]],
          [w[`${L}.partyLegalIdNotConfirmed.customer`]],
          w[`${C}.${role === 'owner' ? 'wayOwner' : 'wayViewer'}`],
          [
            role === 'owner'
              ? `${w[`${D}.confirmOwner`]} ${w[`${C}.link`]}`
              : w[`${D}.confirmViewer`],
          ],
        ],
        `${lang}, ${role}: the Peppol ID (${
          role === 'owner' ? 'the agent adds it' : 'the owner asks the agent'
        }), the UENs, the UUID, the unit code; the older sale in Confirm older UENs with the group’s line; the owner’s line on the customer’s row`
      );
      t.ok(
        [
          w[`${L}.partyNoLegalId.customer`],
          w[`${L}.partyLegalIdNotConfirmed.supplier`],
        ].every((x) => typeof x === 'string' && x.length > 0),
        `${lang}: the other side’s words too`
      );
      q.unmount();
    }
  t.end();
});

test('issue 120 InvoiceNow: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('issue 120 in1c (Product/UX’s as-built S3-1): Confirm older UENs, the last group: a document whose only lack is the owner’s confirmation, one row per party and side, the owner’s line once; each document in one group', async (t) => {
  const g = await import('../src/lib/gstF5');
  const confirm = () => inLack('PARTY_LEGAL_ID_NOT_CONFIRMED');
  const doc = (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    name: string,
    lacks: GstF5InvoiceNowLack[]
  ) => inDoc(schemaName, name, '2026-01-10', 'Sample Party', lacks);
  // The rule (lib/gstF5): only a document whose every lack is the owner's
  // confirmation moves; one that also needs the agent's details stays.
  t.deepEqual(
    [
      doc('SalesInvoice', 'A', [confirm()]),
      doc('PurchaseInvoice', 'B', [confirm()]),
      doc('PurchaseInvoice', 'C', [
        confirm(),
        inLack('LINE_NO_UNIT_CODE', { lines: [1] }),
      ]),
      doc('PurchaseInvoice', 'D', [
        confirm(),
        inLack('SUPPLIER_NO_GST_NUMBER'),
      ]),
      doc('SalesInvoice', 'E', [confirm(), inLack('PARTY_NO_ADDRESS')]),
      doc('SalesInvoice', 'F', [
        confirm(),
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
      ]),
      doc('SalesInvoice', 'G', [confirm(), inLack('LINE_NO_GST_CODE')]),
    ].map((d) => g.invoiceNowGroup(d)),
    [
      'confirm',
      'confirm',
      'details',
      'details',
      'details',
      'customer',
      'correction',
    ],
    'the confirmation alone: Confirm older UENs (a sale or a purchase); with a unit code, a supplier’s GST number or an address read now: details; with its posted address: the customer; with a line to correct: correction'
  );
  // Each document in one group: the counts tie.
  for (const [label, data] of [
    ['all-confirm', IN_OLDER_CONFIRM],
    ['mixed', IN_OLDER_MIXED],
    ['stored', IN_STORED],
  ] as const) {
    const gs = g.invoiceNowGroups(data);
    const all = g.INVOICENOW_GROUPS.flatMap((k) => gs[k].map((d) => d.name));
    t.deepEqual(
      [all.length, new Set(all).size, data.counts.withLacks],
      [data.documents.length, data.documents.length, data.documents.length],
      `${label}: every document with lacks in exactly one group, as many as withLacks`
    );
  }

  // The mixed state, rendered: the agent's row, then the owner's rows.
  const W = en();
  const C = 'gstF5.invoiceNowData.confirm';
  const L = 'gstF5.invoiceNowData.lack';
  const customerWords = W[`${L}.partyLegalIdNotConfirmed.customer`];
  const supplierWords = W[`${L}.partyLegalIdNotConfirmed.supplier`];
  // A row of two or more documents says "these documents" (the lead and
  // the coordinator, 12-13); a one-document row keeps the document's words.
  const customersMany = W[`${C}.rowLack.customer.other`];
  const suppliersMany = W[`${C}.rowLack.supplier.other`];
  for (const role of ['owner', 'viewer'] as const) {
    const p = await sheet(IN_OLDER_MIXED, { role });
    const older = group(p, 'confirm');
    const rows = of(older.block, 'invoice-now-row');
    t.deepEqual(
      [
        p.byTest('invoice-now-group').map((b) => b.props['data-group']),
        group(p, 'details').way,
        group(p, 'details').rows.map((r) => r.name),
        of(group(p, 'details').block, 'invoice-now-confirm').length,
        older.title,
        older.way,
        rows.map((r) => [
          flat(of(r, 'invoice-now-party')[0]),
          of(r, 'invoice-now-document').map(flat),
          of(r, 'invoice-now-lack').map(flat),
        ]),
        of(older.block, 'invoice-now-confirm').length,
        of(older.block, 'invoice-now-note').length,
        of(older.block, 'invoice-now-date').length,
        of(older.block, 'invoice-now-item').every(
          (i) =>
            !classes(i).includes('whitespace-nowrap') &&
            of(i, 'invoice-now-document').every((a) =>
              classes(a).includes('whitespace-nowrap')
            )
        ),
        of(older.block, 'invoice-now-show-all').length,
      ],
      [
        ['details', 'confirm'],
        role === 'owner'
          ? 'Ask your agent to add each supplier’s GST registration number. These documents pick them up at once.'
          : 'The owner asks the agent to add each supplier’s GST registration number.',
        ['PINV-2026-0590'],
        0,
        'Confirm older UENs (20)',
        W[`${C}.${role === 'owner' ? 'wayOwner' : 'wayViewer'}`],
        [
          [
            'Sample Harbour Traders Pte. Ltd.:',
            [0, 1, 2, 3, 4, 5].map((i) => `SINV-2026-050${i}`),
            [customersMany],
          ],
          [
            'Sample Bayfront Catering LLP:',
            [0, 1, 2, 3, 4].map((i) => `SINV-2026-051${i}`),
            [customersMany],
          ],
          [
            'Sample Orchard Florist:',
            [0, 1, 2].map((i) => `SINV-2026-052${i}`),
            [customersMany],
          ],
          [
            'Sample Marina Logistics Pte. Ltd.:',
            [0, 1, 2, 3].map((i) => `PINV-2026-053${i}`),
            [suppliersMany],
          ],
          [
            'Sample Tampines Printers:',
            [0, 1].map((i) => `PINV-2026-054${i}`),
            [suppliersMany],
          ],
        ],
        0,
        0,
        0,
        true,
        0,
      ],
      `${role}: Need details added with the agent’s line and its one row, no owner’s line; then Confirm older UENs (20): the owner’s line once, five rows, one per party, each party’s documents inline, each name nowrap, its lack once, nothing else on a row`
    );
    p.unmount();
  }

  // One row per party and side: the same name as a customer and a supplier
  // is two rows, each in its side's words.
  const both = 'Sample Two-Way Trading Pte. Ltd.';
  const twoSides: GstF5InvoiceNow = {
    ...IN_OLDER_CONFIRM,
    counts: { ...IN_OLDER_CONFIRM.counts, withLacks: 3 },
    documents: [
      inDoc('SalesInvoice', 'SINV-2026-0601', '2026-01-02', both, [confirm()]),
      inDoc('PurchaseInvoice', 'PINV-2026-0602', '2026-01-03', both, [
        confirm(),
      ]),
      inDoc('SalesInvoice', 'SINV-2026-0603', '2026-01-04', both, [confirm()]),
    ],
    documentsListed: 3,
    documentsToList: 3,
  };
  const two = await sheet(twoSides);
  t.deepEqual(
    [
      group(two, 'confirm').title,
      of(group(two, 'confirm').block, 'invoice-now-row').map((r) => [
        flat(of(r, 'invoice-now-party')[0]),
        of(r, 'invoice-now-document').map(flat),
        of(r, 'invoice-now-lack').map(flat),
      ]),
    ],
    [
      'Confirm older UENs (3)',
      [
        [`${both}:`, ['SINV-2026-0601', 'SINV-2026-0603'], [customersMany]],
        [`${both}:`, ['PINV-2026-0602'], [supplierWords]],
      ],
    ],
    'one party on both sides: a customer’s row (its two sales, “these documents”) and a supplier’s row (one, the document’s own words), each in its own words'
  );
  two.unmount();

  // The row's line in en, vi and pl: one document, the document's words;
  // two or more, the count's plural form (pl: 2 and 3 few, 5 and 6 many).
  const withOne: GstF5InvoiceNow = {
    ...IN_OLDER_CONFIRM,
    counts: { ...IN_OLDER_CONFIRM.counts, withLacks: 21 },
    documents: [
      ...IN_OLDER_CONFIRM.documents,
      inDoc('PurchaseInvoice', 'PINV-2026-0599', '2026-01-30', both, [
        confirm(),
      ]),
    ],
    documentsListed: 21,
    documentsToList: 21,
  };
  const ROW_SIDES: [number, 'customer' | 'supplier'][] = [
    [6, 'customer'],
    [5, 'customer'],
    [3, 'customer'],
    [4, 'supplier'],
    [2, 'supplier'],
    [1, 'supplier'],
  ];
  for (const lang of LANGS3) {
    const w = words(lang);
    const q = await sheet(withOne, { lang });
    t.deepEqual(
      of(group(q, 'confirm').block, 'invoice-now-row').map((r) =>
        of(r, 'invoice-now-lack').map(flat)
      ),
      ROW_SIDES.map(([n, side]) => [
        n === 1
          ? w[`${L}.partyLegalIdNotConfirmed.${side}`]
          : w[`${C}.rowLack.${side}.${new Intl.PluralRules(lang).select(n)}`],
      ]),
      `${lang}: rows of 6, 5, 3, 4 and 2 documents in the plural, by the count’s form; a row of one in the document’s own words`
    );
    q.unmount();
  }
  t.deepEqual(
    [
      new Intl.PluralRules('pl').select(3),
      words('pl')[`${C}.rowLack.customer.few`],
      words('vi')[`${C}.rowLack.customer.other`],
      W[`${C}.rowLack.customer.one`],
    ],
    [
      'few',
      'Brak numeru UEN klienta: te dokumenty zaksięgowano, zanim Pacioli zaczął zapisywać numery UEN.',
      'Chưa có UEN của khách hàng: các chứng từ này được ghi sổ trước khi Pacioli lưu UEN.',
      customerWords,
    ],
    'pl’s few (three documents) says “te dokumenty”; vi one form, “các chứng từ này”; en’s one is the document’s own words'
  );

  // "Show all" past ten parties: twelve documents from eleven, named by
  // their side (the verifier's S4-a): customers, suppliers or both; then
  // eleven documents from two (no "Show all").
  const parties = (
    n: number,
    count: number,
    side: 'sales' | 'purchase' | 'mixed' = 'sales'
  ): GstF5InvoiceNow => ({
    ...IN_OLDER_CONFIRM,
    counts: { ...IN_OLDER_CONFIRM.counts, withLacks: n },
    documents: Array.from({ length: n }, (_, i) =>
      inDoc(
        side === 'purchase' || (side === 'mixed' && i % 2)
          ? 'PurchaseInvoice'
          : 'SalesInvoice',
        `DOC-2026-07${String(i).padStart(2, '0')}`,
        `2026-01-${String(1 + i).padStart(2, '0')}`,
        `Sample Older Party ${100 + (i % count)}`,
        [confirm()]
      )
    ),
    documentsListed: n,
    documentsToList: n,
  });
  const shows: string[][] = [];
  for (const side of ['sales', 'purchase', 'mixed'] as const) {
    forgetKept();
    const eleven = await sheet(parties(12, 11, side));
    const button = () =>
      of(group(eleven, 'confirm').block, 'invoice-now-show-all')[0] ?? null;
    const before = [
      group(eleven, 'confirm').title,
      String(group(eleven, 'confirm').rows.length),
      flat(button()),
    ];
    await (button()!.props.onClick as () => unknown)();
    await settle();
    shows.push([
      ...before,
      String(group(eleven, 'confirm').rows.length),
      flat(button()),
    ]);
    eleven.unmount();
  }
  t.deepEqual(
    shows,
    [
      [
        'Confirm older UENs (12)',
        '10',
        'Show all 11 customers',
        '11',
        'Show the first 10 customers only',
      ],
      [
        'Confirm older UENs (12)',
        '10',
        'Show all 11 suppliers',
        '11',
        'Show the first 10 suppliers only',
      ],
      [
        'Confirm older UENs (12)',
        '10',
        'Show all 12 customers and suppliers',
        '12',
        'Show the first 10 customers and suppliers only',
      ],
    ],
    'eleven parties: ten rows, then all; “Show all” names customers, suppliers, or both when the rows are mixed (there one party is on both sides, so twelve rows)'
  );
  // The gallery's older-many states (Product/UX's re-check S4-2).
  const galleryShows: string[][] = [];
  for (const data of [IN_OLDER_MANY, IN_OLDER_MANY_CUSTOMERS]) {
    forgetKept();
    const q = await sheet(data);
    const older = group(q, 'confirm');
    galleryShows.push([
      older.title,
      String(older.rows.length),
      flat(of(older.block, 'invoice-now-show-all')[0]),
      String(of(older.block, 'invoice-now-type').length),
      String(of(older.block, 'invoice-now-note').length),
    ]);
    q.unmount();
  }
  t.deepEqual(
    galleryShows,
    [
      [
        'Confirm older UENs (22)',
        '10',
        'Show all 13 customers and suppliers',
        '1',
        '0',
      ],
      ['Confirm older UENs (19)', '10', 'Show all 11 customers', '1', '0'],
    ],
    'the gallery’s older-many: thirteen rows, mixed words; its sales only: eleven customers; the credit note marked, no accountant’s line'
  );
  forgetKept();
  const fewer = await sheet(parties(11, 2));
  t.deepEqual(
    [
      group(fewer, 'confirm').rows.length,
      of(group(fewer, 'confirm').block, 'invoice-now-show-all').length,
    ],
    [2, 0],
    'eleven documents from two parties: two rows, no “Show all”'
  );
  fewer.unmount();
  forgetKept();
  t.end();
});

test('issue 120 L20: the codes the file’s preparation refuses: their groups and words in en, vi and pl; the owner’s links to the confirm page, a viewer’s none', async (t) => {
  const g = await import('../src/lib/gstF5');
  const L = 'gstF5.invoiceNowData.lack';
  const D = 'gstF5.invoiceNowData.details';
  const C = 'gstF5.invoiceNowData.confirm';
  const sale = (lacks: GstF5InvoiceNowLack[], more = {}) =>
    inDoc('SalesInvoice', 'S', '2026-03-01', 'Sample Customer', lacks, more);
  const notSigned = () =>
    inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true });
  const rate = () => inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true });
  const confirm = () => inLack('PARTY_LEGAL_ID_NOT_CONFIRMED');
  t.deepEqual(
    [
      sale([rate()]),
      sale([rate(), notSigned()]),
      sale([notSigned()]),
      sale([notSigned()], { isReturn: true }),
      sale([notSigned(), confirm()]),
      sale([notSigned(), inLack('PARTY_NO_ADDRESS', { fixed: true })]),
      sale([
        notSigned(),
        confirm(),
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
      ]),
      sale([notSigned(), inLack('LINE_NO_UNIT_CODE', { lines: [1] })]),
      sale([
        notSigned(),
        confirm(),
        inLack('LINE_NO_UNIT_CODE', { lines: [1] }),
      ]),
      sale([inLack('CUSTOMER_NO_GST_NUMBER')]),
    ].map((d) => g.invoiceNowGroup(d)),
    [
      'correction',
      'correction',
      'correction',
      'correction',
      'details',
      'correction',
      'customer',
      'correction',
      'details',
      'details',
    ],
    'a line at another rate: to correct (with a number not signed too); L30: a number not signed with an identity stored: to correct (a credit note too, beside a posted address or a unit code), nothing outside the document reaching it; beside an older UEN the owner confirms: details (a unit code too), with a posted address: the customer; a draft’s number now: details'
  );

  // Each new code's words, its own key in every language, never the
  // generic line; one tense, never "Fixed".
  const KEYS: [GstF5InvoiceNowLack, 'sales' | null, string, boolean][] = [
    [inLack('COMPANY_PEPPOL_ID_FORM'), null, `${L}.companyPeppolIdForm`, false],
    [
      inLack('COMPANY_PEPPOL_ID_FORM', { fixed: true }),
      null,
      `${L}.companyPeppolIdForm`,
      false,
    ],
    [notSigned(), 'sales', `${L}.customerGstNumberNotSigned`, false],
    [
      inLack('CUSTOMER_NO_GST_NUMBER'),
      'sales',
      `${L}.customerNoGstNumber`,
      false,
    ],
    [rate(), 'sales', `${L}.lineRateMismatch`, true],
  ];
  t.deepEqual(
    KEYS.map(([l, side]) => g.invoiceNowLackKey(l, side)),
    KEYS.map(([, , key, plural]) => ({ key, plural })),
    'each code its own key: COMPANY_PEPPOL_ID_FORM, CUSTOMER_GST_NUMBER_NOT_SIGNED, CUSTOMER_NO_GST_NUMBER, LINE_RATE_MISMATCH (by its lines’ count)'
  );
  const forms = (lang: Lang) =>
    lang === 'en'
      ? ['one', 'other']
      : lang === 'vi'
      ? ['other']
      : ['one', 'few', 'many', 'other'];
  const NEW_KEYS = [
    `${L}.companyPeppolIdForm`,
    `${L}.customerGstNumberNotSigned`,
    `${L}.customerNoGstNumber`,
    `${D}.confirmOwner`,
    `${D}.notSignedConfirm`,
    `${D}.notSignedConfirmViewer`,
    `${D}.wayNotSigned`,
    `${D}.wayNotSignedViewer`,
    `${C}.wayOwner`,
    `${C}.link`,
    `${C}.linkLabel`,
  ];
  t.deepEqual(
    LANGS3.map((lang) =>
      [
        ...NEW_KEYS,
        ...forms(lang).map((f) => `${L}.lineRateMismatch.${f}`),
      ].filter(
        (k) =>
          typeof words(lang)[k] !== 'string' ||
          !words(lang)[k].trim() ||
          words(lang)[k] === words(lang)[`${L}.unknown`]
      )
    ),
    [[], [], []],
    'every new key in en, vi and pl (the line lack in each plural form), none the generic line'
  );
  // Issue 120 L30: a number nothing reaches is corrected now, so its
  // detail line is retired (nothing reads it).
  t.deepEqual(
    LANGS3.map((lang) =>
      [`${D}.notSigned`, `${D}.notSignedViewer`].filter((k) => k in words(lang))
    ),
    [[], [], []],
    'details.notSigned and its viewer form: retired in en, vi and pl'
  );
  t.ok(
    LANGS3.every((lang) => {
      const w = words(lang);
      return (
        w[`${C}.linkLabel`].includes(w[`${C}.link`]) &&
        w[`${C}.linkLabel`].includes('{party}') &&
        !w[`${C}.link`].includes('{party}')
      );
    }),
    'the link’s accessible name holds its visible words, then names the party, in en, vi and pl'
  );
  // The verifier's S3-1: the owner and a viewer read the same lack line, and
  // the group's way line says who acts; so the rate's line says who decides
  // the template without telling the reader to ask anyone.
  const ACCOUNTANT_SAYS: Record<typeof LANGS3[number], string> = {
    en: 'The accountant says which GST template the correction should use.',
    vi: 'Kế toán sẽ cho biết nên dùng mẫu thuế GST nào khi điều chỉnh.',
    pl: 'Księgowy wskaże, jakiego szablonu GST użyć w korekcie.',
  };
  t.deepEqual(
    LANGS3.map((lang) =>
      forms(lang).filter((f) => {
        const s = words(lang)[`${L}.lineRateMismatch.${f}`];
        return (
          !s.endsWith(` ${ACCOUNTANT_SAYS[lang]}`) ||
          /Ask your|Hãy hỏi|Zapytaj/u.test(s)
        );
      })
    ),
    [[], [], []],
    'the rate’s line, every plural form: the accountant says which template, never “ask your accountant”, in en, vi and pl'
  );

  // The section, owner, en.
  const W = en();
  forgetKept();
  const p = await sheet(IN_ALIGNED);
  const links = (n: TestNode | null | undefined) =>
    of(n, 'invoice-now-confirm-link').map((a) => ({
      tag: a.tag,
      href: a.props.href,
      label: a.props['aria-label'],
      text: flat(a),
      tabindex: a.props.tabindex,
    }));
  const href = (party: string) =>
    `/invoicenow/confirm?party=${party
      .replace(/&/g, '%26')
      .replace(/ /g, '+')}`;
  const linkOf = (party: string) => ({
    tag: 'a',
    href: href(party),
    label: fill(W[`${C}.linkLabel`], { party }),
    text: 'Confirm the UEN',
    tabindex: undefined,
  });
  t.deepEqual(
    [
      p.byTest('invoice-now-company-lack').map(flat),
      p.byTest('invoice-now-group').map((b) => b.props['data-group']),
      group(p, 'correction').rows.map((r) => [r.name, r.lacks]),
      group(p, 'correction').way,
    ],
    [
      [
        'Your company’s Peppol ID isn’t in IMDA’s form. It’s the ID your InvoiceNow Access Point registers for your company, in IMDA’s form: usually 0195:SGUEN and your UEN. Ask your agent to set it again.',
      ],
      ['correction', 'customer', 'details', 'confirm'],
      [
        [
          'SINV-2026-0701',
          [
            'Line 2 was posted with GST at a rate other than its code’s. The accountant says which GST template the correction should use.',
          ],
        ],
        [
          'SINV-2026-0702',
          [
            'The customer’s GST registration number wasn’t kept with it when it was posted.',
          ],
        ],
        [
          'SINV-2026-0703',
          [
            'The customer’s GST registration number wasn’t kept with it when it was posted.',
          ],
        ],
      ],
      'Posted without it or with GST at a rate other than their codes’, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    ],
    'Your company: the Peppol ID’s form, its way out to set it again; the rate in Need a correction; L30: the numbers not signed with an identity stored there too, so the group’s line says posted without it or at another rate'
  );
  // L30: a correction row says its lack only: no line of its own for the
  // number (the new invoice signs it); a credit note the accountant's.
  t.deepEqual(
    [
      of(group(p, 'correction').block, 'invoice-now-not-signed').length,
      group(p, 'correction').rows.map((r) => r.note),
    ],
    [0, ['', '', 'Ask your accountant how to correct this note.']],
    'Need a correction: no not-signed line; the credit note gets the accountant’s line'
  );
  const details = group(p, 'details');
  const detailRows = of(details.block, 'invoice-now-row');
  t.deepEqual(
    [
      details.title,
      details.way,
      detailRows.map((r) => [
        flat(of(r, 'invoice-now-document')[0]),
        of(r, 'invoice-now-lack').map(flat),
        flat(of(r, 'invoice-now-confirm')[0]),
        of(r, 'invoice-now-not-signed').map(flat),
        of(of(r, 'invoice-now-not-signed')[0], 'invoice-now-confirm-link')
          .length,
        classes(of(r, 'invoice-now-not-signed')[0]).includes('text-text-muted'),
      ]),
    ],
    [
      'Need details added (1)',
      'Your agent can’t add these to posted documents.',
      [
        [
          'SINV-2026-0704',
          [
            'The customer’s UEN isn’t recorded: the document was posted before Pacioli kept UENs.',
            'The customer’s GST registration number wasn’t kept with it when it was posted.',
          ],
          'You confirm it from the original invoice; your agent can’t. Confirm the UEN',
          [
            'A change to the customer now won’t reach it: you confirm the number on the same page as the UEN.',
          ],
          0,
          true,
        ],
      ],
    ],
    'Need details added: the agent can’t add these; a number not signed beside the older UEN: the owner confirms it on the same page, its own muted line, no link of its own; the older UEN’s owner line with its link'
  );
  // Product/UX (B2 S4): the number's line comes before the owner's line,
  // so the row ends on its action, "Confirm the UEN". Mutation caught: the
  // line back after the link.
  const numberFirst = (r: Any) => {
    const all = allNodes(r);
    const number = of(r, 'invoice-now-not-signed')[0];
    const confirmP = of(r, 'invoice-now-confirm')[0];
    return (
      !!number && !!confirmP && all.indexOf(number) < all.indexOf(confirmP)
    );
  };
  t.ok(
    numberFirst(detailRows[0]),
    'the details row: the number’s line, then the owner’s line ending on Confirm the UEN'
  );
  t.deepEqual(
    [
      links(details.block),
      links(group(p, 'customer').block),
      links(group(p, 'confirm').block),
      of(group(p, 'correction').block, 'invoice-now-confirm-link').length,
      p.byTest('invoice-now-confirm-link').length,
    ],
    [
      [linkOf('Sample Older Builder & Co')],
      [linkOf('Sample Walk-in Buyer')],
      [
        linkOf('Sample Older Customer Pte. Ltd.'),
        linkOf('Sample Supplier & Partners LLP'),
      ],
      0,
      4,
    ],
    'the owner’s links: a normal link in tab order to each party’s confirm page, its id encoded (a space, “&”), named with the party; one on the details row, one on the customer row, one on each Confirm older UENs row (a customer and a supplier); none in the group to correct'
  );
  t.ok(
    p
      .byTest('invoice-now-confirm-link')
      .every(
        (a) =>
          new URLSearchParams(String(a.props.href).split('?')[1]).get(
            'party'
          ) ===
          (a.props['aria-label'] as string).replace('Confirm the UEN for ', '')
      ),
    'each link’s party, read back from its address, is the row’s party exactly'
  );
  t.ok(
    flat(p.root).includes('Confirm older UENs (2)') &&
      !/doesn’t have a screen/.test(flat(p.root)),
    'no “doesn’t have a screen” on the page'
  );
  p.unmount();

  // A viewer: no link anywhere, the owner's words kept.
  forgetKept();
  const v = await sheet(IN_ALIGNED, { role: 'viewer' });
  t.deepEqual(
    [
      v.byTest('invoice-now-confirm-link').length,
      v.byTest('invoice-now-confirm').map(flat),
      group(v, 'confirm').way,
      group(v, 'details').way,
      v.byTest('invoice-now-not-signed').map(flat),
    ],
    [
      0,
      [W[`${D}.confirmViewer`], W[`${D}.confirmViewer`]],
      W[`${C}.wayViewer`],
      'The agent can’t add these to posted documents.',
      [
        'A change to the customer now won’t reach it: the owner confirms the number on the same page as the UEN.',
      ],
    ],
    'a viewer: no link; the owner confirms it; the agent can’t add the number; with no identity stored, the owner confirms the number with the UEN (L30: the others are corrected)'
  );
  v.unmount();

  // vi and pl, owner and viewer: each new code's words, the links' words.
  for (const lang of ['vi', 'pl'] as const)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const q = await sheet(IN_ALIGNED, { role, lang });
      const w = words(lang);
      const rateWords = fill(
        w[`${L}.lineRateMismatch.${new Intl.PluralRules(lang).select(1)}`],
        { lines: '2' }
      );
      t.deepEqual(
        [
          q.byTest('invoice-now-company-lack').map(flat),
          group(q, 'correction').rows.map((r) => r.lacks),
          group(q, 'correction').way,
          group(q, 'details').rows.map((r) => r.lacks),
          group(q, 'details').way,
          q.byTest('invoice-now-not-signed').map(flat),
          q
            .byTest('invoice-now-confirm-link')
            .map((a) => [flat(a), a.props['aria-label']]),
        ],
        [
          [
            `${w[`${L}.companyPeppolIdForm`]} ${
              w[
                `gstF5.invoiceNowData.company.${
                  role === 'owner' ? 'peppolFormWay' : 'peppolFormWayViewer'
                }`
              ]
            }`,
          ],
          [
            [rateWords],
            [w[`${L}.customerGstNumberNotSigned`]],
            [w[`${L}.customerGstNumberNotSigned`]],
          ],
          w[
            `gstF5.invoiceNowData.correction.${
              role === 'owner' ? 'wayRateMixed' : 'wayRateMixedViewer'
            }`
          ],
          [
            [
              w[`${L}.partyLegalIdNotConfirmed.customer`],
              w[`${L}.customerGstNumberNotSigned`],
            ],
          ],
          w[`${D}.${role === 'owner' ? 'wayNotSigned' : 'wayNotSignedViewer'}`],
          [w[`${D}.notSignedConfirm${role === 'owner' ? '' : 'Viewer'}`]],
          role === 'owner'
            ? [
                'Sample Walk-in Buyer',
                'Sample Older Builder & Co',
                'Sample Older Customer Pte. Ltd.',
                'Sample Supplier & Partners LLP',
              ].map((party) => [
                w[`${C}.link`],
                fill(w[`${C}.linkLabel`], { party }),
              ])
            : [],
        ],
        `${lang}, ${role}: the Peppol ID’s form and its way out, the rate and (L30) the numbers not signed with an identity stored, to correct, and their group’s line, the number confirmed with the UEN, the details’ line, ${
          role === 'owner' ? 'the four links' : 'no link'
        }`
      );
      t.notOk(
        flat(q.root).includes(w[`${L}.unknown`]),
        `${lang}, ${role}: no generic line`
      );
      q.unmount();
    }

  // A group with something the agent adds keeps the agent's line.
  forgetKept();
  const mixed: GstF5InvoiceNow = {
    ...IN_ALIGNED,
    companyLacks: [],
    ...{
      documents: [
        sale([notSigned(), confirm()]),
        inDoc('PurchaseInvoice', 'P', '2026-03-02', 'Sample Supplier', [
          inLack('LINE_NO_UNIT_CODE', { lines: [1] }),
        ]),
      ],
      documentsListed: 2,
      documentsToList: 2,
    },
  };
  const m = await sheet(mixed);
  t.equal(
    group(m, 'details').way,
    W[`${D}.way`],
    'a unit code beside a number not signed (confirmed with its UEN): the agent’s line, as before'
  );
  m.unmount();
  forgetKept();
  t.end();
});

test('issue 120 L20 words (S4-2, f): a Peppol ID not in IMDA’s form is set again, not added; “Need a correction” says when it corrects a GST rate; en, vi and pl', async (t) => {
  const g = await import('../src/lib/gstF5');
  const CO = 'gstF5.invoiceNowData.company';
  const CR = 'gstF5.invoiceNowData.correction';
  const last = (s: string) => s.slice(s.lastIndexOf('. ') + 2);
  const opener = (s: string) => s.slice(0, s.indexOf('. ') + 1);
  const rest = (s: string) => s.slice(s.indexOf('. ') + 2);
  const form = (s: string) => s.slice(s.indexOf('0195:'), s.lastIndexOf('. '));

  // The Peppol ID set but not in IMDA's form: the missing ID's words (what
  // it is, the form written the same way), then set again, not added.
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang);
      return (['', 'Viewer'] as const).map((v) => {
        const set = w[`${CO}.peppolFormWay${v}`];
        const add = w[`${CO}.peppolWay${v}`];
        return [
          set.startsWith(add.slice(0, add.indexOf(':'))),
          form(set) === form(add) && form(set).startsWith('0195:SGUEN'),
          last(set) !== last(add),
        ];
      });
    }),
    LANGS3.map(() => [
      [true, true, true],
      [true, true, true],
    ]),
    'the ID’s form: the missing ID’s terms and its form as written (0195:SGUEN…), its last sentence its own, owner and viewer, in en, vi and pl'
  );
  t.ok(
    LANGS3.every(
      (lang) =>
        last(words(lang)[`${CO}.peppolFormWay`]) !==
        last(words(lang)[`${CO}.peppolFormWayViewer`])
    ),
    'a viewer reads who acts (the owner asks the agent), in en, vi and pl'
  );

  // Need a correction: the rate's opener in place of "posted without it",
  // or beside it; the rest of the line word for word.
  const MISSING: Record<typeof LANGS3[number], string> = {
    en: 'without it',
    vi: 'khi còn thiếu',
    pl: 'bez tych danych',
  };
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang);
      return (['', 'Viewer'] as const).map((v) => {
        const base = w[`${CR}.way${v}`];
        const only = w[`${CR}.wayRate${v}`];
        const mixed = w[`${CR}.wayRateMixed${v}`];
        return [
          rest(only) === rest(base) && rest(mixed) === rest(base),
          opener(base).includes(MISSING[lang]),
          !opener(only).includes(MISSING[lang]),
          opener(mixed).includes(MISSING[lang]) &&
            opener(mixed) !== opener(base),
        ];
      });
    }),
    LANGS3.map(() => [
      [true, true, true, true],
      [true, true, true, true],
    ]),
    'the rate’s lines: the rest of the group’s line word for word; rate only: nothing “missing”; beside rows posted without data: both, owner and viewer, in en, vi and pl'
  );

  // Which line: by each row's lacks to correct; a lack cleared outside the
  // document (a number not signed beside its older UEN, a unit code)
  // doesn't count. L30: a number not signed that nothing clears does, as
  // posted without data.
  const sale = (lacks: GstF5InvoiceNowLack[]) =>
    inDoc('SalesInvoice', 'S', '2026-03-01', 'Sample Customer', lacks);
  const buy = (lacks: GstF5InvoiceNowLack[]) =>
    inDoc('PurchaseInvoice', 'P', '2026-03-02', 'Sample Supplier', lacks);
  const rate = () => inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true });
  const noUen = () => inLack('PARTY_NO_LEGAL_ID', { fixed: true });
  const noUuid = () => inLack('DOCUMENT_NO_UUID', { fixed: true });
  const notSigned = () =>
    inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true });
  const olderUen = () => inLack('PARTY_LEGAL_ID_NOT_CONFIRMED');
  const CASES: GstF5InvoiceNowDocument[][] = [
    [],
    [sale([rate()])],
    [
      sale([rate(), notSigned(), olderUen()]),
      buy([rate(), inLack('LINE_NO_UNIT_CODE', { lines: [1] })]),
    ],
    [sale([rate()]), buy([noUen()])],
    [sale([rate(), noUuid()])],
    [buy([noUen()]), sale([noUuid()])],
    [sale([rate(), notSigned()])],
    [sale([rate()]), sale([notSigned()])],
  ];
  t.deepEqual(
    [
      CASES.flat().every((d) => g.invoiceNowGroup(d) === 'correction'),
      CASES.map((c) => g.correctionRates(c)),
    ],
    [true, [null, 'only', 'only', 'mixed', 'mixed', null, 'mixed', 'mixed']],
    'none; a rate; a rate beside a number not signed confirmed with its UEN, or a unit code: only; beside a UEN posted without, or a UUID on the same row: mixed; no rate: none; L30: a number not signed that nothing clears, on the same row or another: mixed'
  );

  // On the page: the owner, a missing ID (its words as before) and a mixed
  // group; a viewer, the ID's form and a rate only; no rate: as before.
  const of2 = (
    companyLacks: { code: string }[],
    documents: GstF5InvoiceNowDocument[]
  ) => ({
    ...IN_ALIGNED,
    companyLacks,
    documents,
    documentsListed: documents.length,
    documentsToList: documents.length,
  });
  const W = en();
  const seen: [string[], string][] = [];
  for (const [inv, role] of [
    [of2([{ code: 'COMPANY_NO_PEPPOL_ID' }], CASES[3]), 'owner'],
    [of2([{ code: 'COMPANY_PEPPOL_ID_FORM' }], CASES[1]), 'viewer'],
    [of2([{ code: 'COMPANY_PEPPOL_ID_FORM' }], CASES[5]), 'owner'],
  ] as const) {
    forgetKept();
    const q = await sheet(inv, { role });
    seen.push([
      q.byTest('invoice-now-company-lack').map(flat),
      group(q, 'correction').way,
    ]);
    q.unmount();
  }
  t.deepEqual(
    seen,
    [
      [
        [
          `${W[`gstF5.invoiceNowData.lack.companyNoPeppolId`]} ${
            W[`${CO}.peppolWay`]
          }`,
        ],
        'Posted without it or with GST at a rate other than their codes’, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
      ],
      [
        [
          'Your company’s Peppol ID isn’t in IMDA’s form. It’s the ID your InvoiceNow Access Point registers for your company, in IMDA’s form: usually 0195:SGUEN and your UEN. The owner asks the agent to set it again.',
        ],
        'Posted with GST at a rate other than their codes’, so they can’t be edited. The agent can correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which the owner approves.',
      ],
      [
        [
          'Your company’s Peppol ID isn’t in IMDA’s form. It’s the ID your InvoiceNow Access Point registers for your company, in IMDA’s form: usually 0195:SGUEN and your UEN. Ask your agent to set it again.',
        ],
        W[`${CR}.way`],
      ],
    ],
    'the owner: no Peppol ID, added as before; a rate beside a UEN posted without; a viewer: the ID’s form set again, a rate only; the owner, no rate: the line as before'
  );
  forgetKept();
  t.end();
});

test('issue 120 L20, the GST number: confirmed with the UEN where the document waits on both; L30: else corrected, in Need a correction, and no promise; en, vi and pl', async (t) => {
  const D = 'gstF5.invoiceNowData.details';
  // No word promises a later version, in any language.
  const PROMISE: Record<typeof LANGS3[number], RegExp> = {
    en: /later version/i,
    vi: /phiên bản Pacioli sau này/i,
    pl: /późniejsza wersja/i,
  };
  t.deepEqual(
    LANGS3.map((lang) =>
      Object.entries(words(lang))
        .filter(
          ([k, v]) =>
            k.startsWith('gstF5.invoiceNowData.') && PROMISE[lang].test(v)
        )
        .map(([k]) => k)
    ),
    [[], [], []],
    'no InvoiceNow word promises a later version, in en, vi or pl'
  );
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang);
      return [w[`${D}.notSignedConfirm`] !== w[`${D}.notSignedConfirmViewer`]];
    }),
    LANGS3.map(() => [true]),
    'confirmed with the UEN: who confirms it, in en, vi and pl'
  );

  // One customer, two sales with a posted address: one waiting on its UEN
  // too (the owner confirms both) in "Check the customer", its line; L30:
  // one with an identity kept in "Need a correction" (the new invoice
  // signs the number), its lack only. No party row carries both lines.
  const fixedAddress = () => inLack('PARTY_NO_ADDRESS', { fixed: true });
  const unsigned = () =>
    inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true });
  const documents = [
    inDoc('SalesInvoice', 'SINV-A', '2026-03-01', 'Sample Customer', [
      fixedAddress(),
      inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
      unsigned(),
    ]),
    inDoc('SalesInvoice', 'SINV-B', '2026-03-02', 'Sample Customer', [
      fixedAddress(),
      unsigned(),
    ]),
  ];
  const inv: GstF5InvoiceNow = {
    ...IN_ALIGNED,
    companyLacks: [],
    documents,
    documentsListed: 2,
    documentsToList: 2,
  };
  const seen: string[][] = [];
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const q = await sheet(inv, { role });
    const rows = of(group(q, 'customer').block, 'invoice-now-row');
    const fix = group(q, 'correction');
    seen.push([
      String(rows.length),
      ...of(rows[0], 'invoice-now-not-signed').map(flat),
      // Product/UX (B2 S4): the number's line before the owner's line.
      String(
        allNodes(rows[0]).indexOf(of(rows[0], 'invoice-now-not-signed')[0]) <
          allNodes(rows[0]).indexOf(of(rows[0], 'invoice-now-confirm')[0])
      ),
      ...fix.rows.map((r) => r.name),
      String(
        fix.rows[0]?.lacks.includes(
          'The customer’s GST registration number wasn’t kept with it when it was posted.'
        )
      ),
      String(of(fix.block, 'invoice-now-not-signed').length),
      fix.way,
    ]);
    q.unmount();
  }
  const E = en();
  t.deepEqual(
    seen,
    [
      [
        '1',
        'A change to the customer now won’t reach it: you confirm the number on the same page as the UEN.',
        'true',
        'SINV-B',
        'true',
        '0',
        E['gstF5.invoiceNowData.correction.way'],
      ],
      [
        '1',
        'A change to the customer now won’t reach it: the owner confirms the number on the same page as the UEN.',
        'true',
        'SINV-B',
        'true',
        '0',
        E['gstF5.invoiceNowData.correction.wayViewer'],
      ],
    ],
    'one customer row: its sale waiting on the UEN, the number confirmed with it, its line before the owner’s; its sale with an identity kept: to correct, posted without it, no line of its own; owner and viewer'
  );
  forgetKept();
  t.end();
});

test('issue 120 L24: a period read from 1 November 2025 says so, one muted line under the lead, its date as the page writes dates; none without readFrom; owner and viewer, en, vi and pl', async (t) => {
  const WORDS: Record<typeof LANGS3[number], string> = {
    en: 'Read from 2025-11-01: documents dated before it are outside InvoiceNow.',
    vi: 'Đọc từ ngày 2025-11-01: chứng từ có ngày trước ngày này không thuộc phạm vi InvoiceNow.',
    // Sweep 5 (the 4a verifier's S4-6): "Dane odczytano od", as the
    // status line's own key.
    pl: 'Dane odczytano od 01.11.2025: dokumenty z wcześniejszą datą są poza zakresem InvoiceNow.',
  };
  t.equal(IN_READ_FROM.readFrom, '2025-11-01', 'the sample: 2025-Q4');
  const { readFrom: _readFrom, ...without } = IN_READ_FROM;
  const seen: string[][] = [];
  const want: string[][] = [];
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const p = await sheet(IN_READ_FROM, { lang, role });
      const section = p.byTest('gst-f5-invoice-now-data')[0];
      const order = allNodes(section)
        .map((n) => n.props['data-test'])
        .filter(Boolean);
      const line = p.byTest('invoice-now-read-from');
      seen.push([
        lang,
        role,
        String(line.length),
        flat(line[0]),
        // Right after the lead, before the groups.
        String(
          order.indexOf('invoice-now-read-from') -
            order.indexOf('invoice-now-lead')
        ),
        String(
          order.indexOf('invoice-now-read-from') <
            order.indexOf('invoice-now-groups')
        ),
        String(
          classes(line[0]).includes('text-text-muted') &&
            classes(line[0]).includes('text-sm')
        ),
      ]);
      want.push([lang, role, '1', WORDS[lang], '1', 'true', 'true']);
      p.unmount();

      // The same section without readFrom: no line, and no such words.
      forgetKept();
      const q = await sheet(without, { lang, role });
      seen.push([
        lang,
        role,
        'without',
        String(q.byTest('invoice-now-read-from').length),
        String(
          flat(q.byTest('gst-f5-invoice-now-data')[0]).includes(WORDS[lang])
        ),
      ]);
      want.push([lang, role, 'without', '0', 'false']);
      q.unmount();
    }
  t.deepEqual(
    seen,
    want,
    'readFrom: the line under the lead, muted, the date ISO in en and vi and the locale’s in pl, the same for a viewer; without it, none'
  );

  // Every other sample has no readFrom, and so no line.
  forgetKept();
  const other = await sheet(IN_ALIGNED);
  t.equal(
    other.byTest('invoice-now-read-from').length,
    0,
    'a period from 1 November 2025 on (IN_ALIGNED): no line'
  );
  other.unmount();

  // The one new key: in each language, its {date} only.
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang)['gstF5.invoiceNowData.readFrom'];
      return [...w.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    }),
    [['date'], ['date'], ['date']],
    'gstF5.invoiceNowData.readFrom in en, vi and pl, with {date}'
  );
  forgetKept();
  t.end();
});

test('issue 120 L27: a ready period read from 1 November 2025 says so on a muted line of its own under the status line, in the same note, its date as the page writes dates; the status line keeps the ready words alone; none without readFrom; a not-ready line leaves it to the section; L29: the uncoded and nothing-in-scope lines get the same line; owner and viewer, en, vi and pl', async (t) => {
  const READY: Record<typeof LANGS3[number], string> = {
    en: 'The 14 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
    vi: '14 hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra. Agent tạo được tệp bán hàng; Pacioli không gửi.',
    pl: '14 faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli. Agent może tworzyć pliki sprzedaży; Pacioli ich nie wysyła.',
  };
  const FROM: Record<typeof LANGS3[number], string> = {
    en: 'Read from 2025-11-01: documents dated before it are outside InvoiceNow.',
    vi: 'Đọc từ ngày 2025-11-01: chứng từ có ngày trước ngày này không thuộc phạm vi InvoiceNow.',
    pl: 'Dane odczytano od 01.11.2025: dokumenty z wcześniejszą datą są poza zakresem InvoiceNow.',
  };
  // 2025-Q4 with nothing to fix: ready, so no section and no link.
  const readyFrom: GstF5InvoiceNow & { readFrom: string } = {
    ...IN_READY,
    readFrom: '2025-11-01',
  };
  const seen: string[][] = [];
  const want: string[][] = [];
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const p = await sheet(readyFrom, { lang, role });
      // Product/UX S3 (sweep 5): its own line, not joined to the ready
      // words (at 390 px that took them from 3 to 5 lines). In the note,
      // after the status line and outside it, muted, not announced.
      const note = p.one('gst-f5-invoice-now')!;
      const status = p.one('gst-f5-invoice-now-status')!;
      const from = p.one('gst-f5-invoice-now-read-from');
      const inNote = allNodes(note);
      seen.push([
        lang,
        role,
        flat(status),
        flat(from),
        String(
          !!from &&
            inNote.includes(from) &&
            inNote.indexOf(from) > inNote.indexOf(status) &&
            !allNodes(status).includes(from)
        ),
        String(
          classes(from).includes('block') &&
            classes(from).includes('text-text-muted') &&
            from?.props.role === undefined &&
            from?.props['aria-live'] === undefined
        ),
        String(p.byTest('gst-f5-invoice-now-data').length),
        String(p.byTest('gst-f5-to-invoice-now').length),
      ]);
      want.push([
        lang,
        role,
        READY[lang],
        FROM[lang],
        'true',
        'true',
        '0',
        '0',
      ]);
      p.unmount();

      // The same ready period without readFrom: the ready words alone, no
      // read-from line.
      forgetKept();
      const q = await sheet(IN_READY, { lang, role });
      seen.push([
        lang,
        role,
        'without',
        q.text('gst-f5-invoice-now-status'),
        String(q.byTest('gst-f5-invoice-now-read-from').length),
      ]);
      want.push([lang, role, 'without', READY[lang], '0']);
      q.unmount();

      // Not ready with readFrom: the section's line says it, the status
      // line doesn't (the grant is the ready line).
      forgetKept();
      const r = await sheet(IN_READ_FROM, { lang, role });
      seen.push([
        lang,
        role,
        'not ready',
        String(r.text('gst-f5-invoice-now-status').includes(FROM[lang])),
        String(r.byTest('gst-f5-invoice-now-read-from').length),
        String(r.byTest('invoice-now-read-from').length),
      ]);
      want.push([lang, role, 'not ready', 'false', '0', '1']);
      r.unmount();

      // Issue 120 L29: uncoded, or nothing in scope, with readFrom: no
      // section either, so the same muted line follows the status line
      // (nothing in scope from 1 November isn't nothing in the quarter).
      // Without readFrom, no line. Mutation caught: the line only when
      // ready.
      for (const [label, data] of [
        ['uncoded', IN_UNCODED_ONLY],
        ['none', IN_NONE],
      ] as const) {
        forgetKept();
        const u = await sheet(
          { ...data, readFrom: '2025-11-01' } as GstF5InvoiceNow,
          { lang, role }
        );
        const uNote = u.one('gst-f5-invoice-now')!;
        const uStatus = u.one('gst-f5-invoice-now-status')!;
        const uFrom = u.one('gst-f5-invoice-now-read-from');
        const inUNote = allNodes(uNote);
        seen.push([
          lang,
          role,
          label,
          String(flat(uStatus).includes(FROM[lang])),
          flat(uFrom),
          String(
            !!uFrom &&
              inUNote.includes(uFrom) &&
              inUNote.indexOf(uFrom) > inUNote.indexOf(uStatus) &&
              !allNodes(uStatus).includes(uFrom)
          ),
          String(
            classes(uFrom).includes('block') &&
              classes(uFrom).includes('text-text-muted') &&
              uFrom?.props.role === undefined &&
              uFrom?.props['aria-live'] === undefined
          ),
          String(u.byTest('gst-f5-invoice-now-data').length),
        ]);
        want.push([
          lang,
          role,
          label,
          'false',
          FROM[lang],
          'true',
          'true',
          '0',
        ]);
        u.unmount();

        forgetKept();
        const v = await sheet(data, { lang, role });
        seen.push([
          lang,
          role,
          label,
          'without',
          String(v.byTest('gst-f5-invoice-now-read-from').length),
        ]);
        want.push([lang, role, label, 'without', '0']);
        v.unmount();
      }
    }
  t.deepEqual(
    seen,
    want,
    'ready with readFrom: the status line the ready words alone, the read-from sentence on its own muted line after it in the note, the date ISO in en and vi and the locale’s in pl, the same for a viewer; without it, no such line; not ready, only the section says it; uncoded and nothing in scope (L29): the same line as ready'
  );

  // The one new key: in each language, its {date} only.
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang)['gstF5.invoiceNow.status.readFrom'];
      return [...w.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    }),
    [['date'], ['date'], ['date']],
    'gstF5.invoiceNow.status.readFrom in en, vi and pl, with {date}'
  );
  forgetKept();
  t.end();
});

test('issue 120 L25 (Product/UX S4-1, the verifier’s S4-D1): a credit note’s rate line says the fact only, its note line asks the accountant once; an invoice’s rate line keeps the accountant’s words; a row with more lacks the same; en, vi and pl', async (t) => {
  const L = 'gstF5.invoiceNowData.lack';
  const CR = 'gstF5.invoiceNowData.correction';
  const ACCOUNTANT: Record<typeof LANGS3[number], RegExp> = {
    en: /accountant/gi,
    vi: /kế toán/gi,
    // Not “zaksięgowano” (posted): the accountant, księgowy, alone.
    pl: /\bksięgow/gi,
  };
  const asks = (lang: typeof LANGS3[number], s: string) =>
    (s.match(ACCOUNTANT[lang]) ?? []).length;
  // The keys: the fact is the full line's first sentence, in every
  // plural form, and names no accountant.
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang);
      const forms = new Intl.PluralRules(lang).resolvedOptions()
        .pluralCategories as string[];
      return forms.map((f) => {
        const fact = w[`${L}.lineRateMismatchFact.${f}`];
        const full = w[`${L}.lineRateMismatch.${f}`];
        return [
          typeof fact === 'string' && full.startsWith(`${fact} `),
          asks(lang, full),
          asks(lang, fact ?? ''),
        ];
      });
    }),
    LANGS3.map((lang) =>
      (
        new Intl.PluralRules(lang).resolvedOptions()
          .pluralCategories as string[]
      ).map(() => [true, 1, 0])
    ),
    'lineRateMismatchFact: the full line’s first sentence word for word, without the accountant, in every plural form, en, vi and pl'
  );

  const sale = (
    name: string,
    date: string,
    lacks: GstF5InvoiceNowLack[],
    isReturn = false
  ) =>
    inDoc('SalesInvoice', name, date, 'Sample Customer', lacks, { isReturn });
  const rate = () => inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true });
  const noItem = () => inLack('LINE_NO_ITEM_NAME', { lines: [3] });
  const documents = [
    sale('SINV-R1', '2026-03-01', [rate()]),
    sale('SINV-R2', '2026-03-02', [rate()], true),
    sale('SINV-R3', '2026-03-03', [rate(), noItem()], true),
  ];
  const inv: GstF5InvoiceNow = {
    ...IN_ALIGNED,
    companyLacks: [],
    documents,
    documentsListed: 3,
    documentsToList: 3,
  };
  const seen: Any[] = [];
  const want: Any[] = [];
  for (const lang of LANGS3) {
    const w = words(lang);
    const one = new Intl.PluralRules(lang).select(1);
    const line = (key: string, n: string) =>
      fill(w[`${key}.${one}`], { lines: n });
    forgetKept();
    const p = await sheet(inv, { lang });
    const rows = of(group(p, 'correction').block, 'invoice-now-row');
    seen.push(
      rows.map((r) => [
        of(r, 'invoice-now-lack').map(flat),
        of(r, 'invoice-now-note').map(flat),
        asks(lang, flat(r)),
      ])
    );
    want.push([
      [[line(`${L}.lineRateMismatch`, '2')], [], 1],
      [[line(`${L}.lineRateMismatchFact`, '2')], [w[`${CR}.note`]], 1],
      [
        [
          line(`${L}.lineRateMismatchFact`, '2'),
          line(`${L}.lineNoItemName`, '3'),
        ],
        [w[`${CR}.note`]],
        1,
      ],
    ]);
    p.unmount();
  }
  t.deepEqual(
    seen,
    want,
    'the invoice: its rate line with the accountant’s words, no note line; the credit note: the fact, then its note line; the credit note with no item name too: the fact, the item’s line, the note line; the accountant once on each row, en, vi and pl'
  );

  // A viewer reads the same rows.
  forgetKept();
  const viewer = await sheet(inv, { role: 'viewer' });
  t.deepEqual(
    of(group(viewer, 'correction').block, 'invoice-now-row').map((r) =>
      asks('en', flat(r))
    ),
    [1, 1, 1],
    'a viewer: the accountant once on each row'
  );
  viewer.unmount();
  forgetKept();
  t.end();
});

test('issue 120 L25 (Product/UX S4-3): a credit note listed by document is marked beside its number, as on the rows by party; a debit note with its own words; an invoice unmarked; en, vi and pl', async (t) => {
  const mark = (lang: typeof LANGS3[number], schemaName: string) => {
    const w = words(lang)[`docType.${schemaName}.return`];
    return `(${w.charAt(0).toLocaleLowerCase(pack(lang).locale) + w.slice(1)})`;
  };
  const doc = (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    name: string,
    date: string,
    code: string,
    isReturn: boolean
  ) =>
    inDoc(
      schemaName,
      name,
      date,
      schemaName === 'SalesInvoice' ? 'Sample Customer' : 'Sample Supplier',
      [inLack(code, { fixed: code === 'CUSTOMER_GST_NUMBER_NOT_SIGNED' })],
      { isReturn }
    );
  const documents = [
    // Need details added, listed by document.
    doc(
      'SalesInvoice',
      'SINV-C1',
      '2026-03-01',
      'CUSTOMER_GST_NUMBER_NOT_SIGNED',
      true
    ),
    doc(
      'PurchaseInvoice',
      'PINV-D1',
      '2026-03-02',
      'SUPPLIER_NO_GST_NUMBER',
      true
    ),
    doc(
      'PurchaseInvoice',
      'PINV-P1',
      '2026-03-03',
      'SUPPLIER_NO_GST_NUMBER',
      false
    ),
    // Need a correction, listed by document.
    doc('SalesInvoice', 'SINV-C2', '2026-03-04', 'LINE_NO_GST_CODE', true),
    // Confirm older UENs, by party: a supplier's debit note.
    doc(
      'PurchaseInvoice',
      'PINV-D2',
      '2026-03-05',
      'PARTY_LEGAL_ID_NOT_CONFIRMED',
      true
    ),
  ];
  documents[3].lacks[0].lines = [1];
  // L30: beside its older UEN, so its number not signed is still a detail.
  documents[0].lacks.push(inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'));
  const inv: GstF5InvoiceNow = {
    ...IN_ALIGNED,
    companyLacks: [],
    documents,
    documentsListed: documents.length,
    documentsToList: documents.length,
  };
  const seen: Any[] = [];
  const want: Any[] = [];
  for (const lang of LANGS3) {
    forgetKept();
    const p = await sheet(inv, { lang });
    const marks = (g: string) =>
      of(group(p, g).block, 'invoice-now-row').map((r) => [
        flat(of(r, 'invoice-now-document')[0]),
        of(r, 'invoice-now-type').map(flat),
      ]);
    const items = of(group(p, 'details').block, 'invoice-now-item');
    seen.push([
      marks('details'),
      marks('correction'),
      marks('confirm'),
      // The mark in the same piece as its number's link; issue 120 L40:
      // an inline-block no wider than the line, not nowrap (the L40 test
      // below reads the rest).
      items.map((i) => [
        of(i, 'invoice-now-document').length,
        of(i, 'invoice-now-type').length,
        of(i, 'invoice-now-type').every(
          (m) =>
            classes(m).includes('inline-block') &&
            classes(m).includes('max-w-full') &&
            !wrapStops(m).length
        ),
      ]),
    ]);
    want.push([
      [
        ['SINV-C1', [mark(lang, 'SalesInvoice')]],
        ['PINV-D1', [mark(lang, 'PurchaseInvoice')]],
        ['PINV-P1', []],
      ],
      [['SINV-C2', [mark(lang, 'SalesInvoice')]]],
      [['PINV-D2', [mark(lang, 'PurchaseInvoice')]]],
      [
        [1, 1, true],
        [1, 1, true],
        [1, 0, true],
      ],
    ]);
    p.unmount();
  }
  t.deepEqual(
    seen,
    want,
    'details and correction, by document: a credit note “(credit note)”, a debit note “(debit note)”, an invoice none, the mark beside its link; Confirm older UENs’ supplier row: its debit note “(debit note)”, en, vi and pl'
  );
  t.deepEqual(
    LANGS3.map((lang) => [
      mark(lang, 'SalesInvoice'),
      mark(lang, 'PurchaseInvoice'),
    ]),
    [
      ['(credit note)', '(debit note)'],
      ['(chứng từ hàng bán trả lại)', '(chứng từ trả lại hàng mua)'],
      ['(faktura korygująca sprzedaży)', '(faktura korygująca zakupu)'],
    ],
    'the marks, from the document types’ own words'
  );
  forgetKept();
  t.end();
});

test('issue 120 L40 (Product/UX): on a row listed by document (Need a correction, Need details added), a note’s mark is an inline-block no wider than the line, after a plain space outside it, last in its item: it moves whole under its number when it fits a line and wraps among its own words only when wider; en, vi and pl', async (t) => {
  // The gallery's IN_NOTES_MARKED: Need a correction with a credit note
  // between two invoices, and a credit note whose customer GST number
  // wasn't kept at posting (L30: alone, a correction); Need details added
  // with a debit note.
  const mark = (lang: typeof LANGS3[number], schemaName: string) => {
    const w = words(lang)[`docType.${schemaName}.return`];
    return `(${w.charAt(0).toLocaleLowerCase(pack(lang).locale) + w.slice(1)})`;
  };
  const label = (x: TestNode) => String(x.props['data-test'] ?? x.tag);
  const hex = (s: string) =>
    s
      ? `U+${s
          .codePointAt(s.length - 1)!
          .toString(16)
          .toUpperCase()
          .padStart(4, '0')}`
      : '';
  const row = (g: string, r: TestNode) => {
    const item = of(r, 'invoice-now-item')[0];
    const name = flat(of(item, 'invoice-now-document')[0]);
    const marks = of(item, 'invoice-now-type');
    const m = marks[0];
    // An invoice: its number alone, no space after it.
    if (!m)
      return [g, name, classes(item).includes('wrap-anywhere'), textOf(item)];
    // The item's nodes in order: those before the mark and those after it
    // (the mark's own nodes left out).
    const inMark = new Set(allNodes(m));
    const list = allNodes(item);
    const at = list.indexOf(m);
    const textIn = (xs: TestNode[]) =>
      xs
        .filter((x) => x.kind === 'text' && !inMark.has(x))
        .map((x) => x.text)
        .join('');
    const before = textIn(list.slice(0, at));
    const after = list.slice(at).filter((x) => !inMark.has(x));
    // From the row's li down to the mark, and inside it: white-space and
    // text-wrap are inherited.
    const up: TestNode[] = [];
    for (let x = m.parent; x; x = x.parent) {
      up.unshift(x);
      if (x === r) break;
    }
    const path = [...up, ...allNodes(m)].filter((x) => x.kind === 'element');
    return [
      g,
      name,
      classes(item).includes('wrap-anywhere'),
      marks.length,
      path.map(label),
      path.flatMap((x) => wrapStops(x).map((s) => `${label(x)}: ${s}`)),
      ['inline-block', 'max-w-full'].filter((c) => classes(m).includes(c)),
      textOf(m),
      before,
      hex(before),
      textOf(item).includes('\u00a0'),
      after.filter((x) => x.kind === 'element').map(label),
      textIn(after),
    ];
  };
  const seen: Any[] = [];
  for (const lang of LANGS3) {
    forgetKept();
    const p = await sheet(IN_NOTES_MARKED, { lang });
    try {
      seen.push(
        ['correction', 'details'].flatMap((g) =>
          of(group(p, g).block, 'invoice-now-row').map((r) => row(g, r))
        )
      );
    } finally {
      p.unmount();
    }
  }
  const PATH = ['invoice-now-row', 'p', 'invoice-now-item', 'invoice-now-type'];
  const marked = (g: string, name: string, m: string) => [
    g,
    name,
    true,
    1,
    PATH,
    [],
    ['inline-block', 'max-w-full'],
    m,
    `${name} `,
    'U+0020',
    false,
    [],
    '',
  ];
  t.deepEqual(
    seen,
    LANGS3.map((lang) => [
      ['correction', 'SINV-2026-0801', true, 'SINV-2026-0801'],
      marked('correction', 'SINV-2026-0802', mark(lang, 'SalesInvoice')),
      ['correction', 'SINV-2026-0803', true, 'SINV-2026-0803'],
      marked('correction', 'SINV-2026-0804', mark(lang, 'SalesInvoice')),
      marked('details', 'PINV-2026-0805', mark(lang, 'PurchaseInvoice')),
    ]),
    'each note’s mark: one per item, the item wrap-anywhere; nothing from the li down to the mark or inside it nowrap, truncate, whitespace-pre* or an inline white-space or text-wrap style; the mark inline-block and max-w-full, its text “(…)” with no space inside; right before it, after the number, a plain space (U+0020, not U+00A0); nothing after it in its item; an invoice’s item its number alone'
  );
  forgetKept();
  t.end();
});

test('issue 120 L25 (the verifier’s S4-E1): “Need a correction” opens “Posted without it” only where every row was posted without data or at another rate; a row that lacks nothing (a negative line) gets “Already posted”; owner and viewer, en, vi and pl', async (t) => {
  const CR = 'gstF5.invoiceNowData.correction';
  const opener = (s: string) => s.slice(0, s.indexOf('. ') + 1);
  const rest = (s: string) => s.slice(s.indexOf('. ') + 2);
  const MISSING: Record<typeof LANGS3[number], string> = {
    en: 'without it',
    vi: 'khi còn thiếu',
    pl: 'bez tych danych',
  };
  t.deepEqual(
    LANGS3.map((lang) => {
      const w = words(lang);
      return (['', 'Viewer'] as const).map((v) => {
        const posted = w[`${CR}.wayPosted${v}`];
        return [
          rest(posted) === rest(w[`${CR}.way${v}`]),
          !opener(posted).includes(MISSING[lang]),
          opener(posted) !== opener(w[`${CR}.wayRate${v}`]),
        ];
      });
    }),
    LANGS3.map(() => [
      [true, true, true],
      [true, true, true],
    ]),
    'wayPosted: the rest of the group’s line word for word; its opener says nothing is missing and no rate, owner and viewer, en, vi and pl'
  );

  const sale = (name: string, lacks: GstF5InvoiceNowLack[]) =>
    inDoc('SalesInvoice', name, '2026-03-01', 'Sample Customer', lacks);
  const buy = (name: string, lacks: GstF5InvoiceNowLack[]) =>
    inDoc('PurchaseInvoice', name, '2026-03-02', 'Sample Supplier', lacks);
  const negative = () => inLack('LINE_NEGATIVE_ON_INVOICE', { lines: [1] });
  const rate = () => inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true });
  const noItem = () => inLack('LINE_NO_ITEM_NAME', { lines: [3] });
  const noUen = () => inLack('PARTY_NO_LEGAL_ID', { fixed: true });
  const notSigned = () =>
    inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true });
  const CASES: [string, GstF5InvoiceNowDocument[], string][] = [
    ['a negative line alone', [sale('N1', [negative()])], 'wayPosted'],
    [
      'beside a row posted without data',
      [sale('N1', [negative()]), buy('U1', [noUen()])],
      'wayPosted',
    ],
    [
      'beside a number not signed confirmed with its older UEN (cleared outside, not counted)',
      [
        sale('N1', [
          negative(),
          notSigned(),
          inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
        ]),
      ],
      'wayPosted',
    ],
    [
      'beside a number not signed with an identity stored (L30: posted without it, counted)',
      [sale('N1', [negative(), notSigned()])],
      'way',
    ],
    [
      'on a row posted without an item name',
      [sale('N2', [negative(), noItem()])],
      'way',
    ],
    ['on a row at another rate', [sale('N3', [negative(), rate()])], 'wayRate'],
    [
      'on a row at another rate, beside one posted without data',
      [sale('N3', [negative(), rate()]), buy('U1', [noUen()])],
      'wayRateMixed',
    ],
    ['no negative line, data missing', [buy('U1', [noUen()])], 'way'],
  ];
  const of2 = (documents: GstF5InvoiceNowDocument[]): GstF5InvoiceNow => ({
    ...IN_ALIGNED,
    companyLacks: [],
    documents,
    documentsListed: documents.length,
    documentsToList: documents.length,
  });
  const seen: string[][] = [];
  const want: string[][] = [];
  for (const [label, docs, key] of CASES)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const q = await sheet(of2(docs), { role });
      seen.push([label, role, group(q, 'correction').way]);
      want.push([
        label,
        role,
        en()[`${CR}.${key}${role === 'owner' ? '' : 'Viewer'}`],
      ]);
      q.unmount();
    }
  t.deepEqual(
    seen,
    want,
    'a row that lacks nothing: “Already posted”; a negative line beside missing data on the same row: “Posted without it”; beside a rate: the rate’s opener; owner and viewer'
  );

  // vi and pl, owner and viewer; the gallery's state.
  const words3: string[][] = [];
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const q = await sheet(IN_NOTES_MARKED, { lang, role });
      words3.push([
        lang,
        role,
        String(
          group(q, 'correction').way ===
            words(lang)[`${CR}.wayPosted${role === 'owner' ? '' : 'Viewer'}`]
        ),
      ]);
      q.unmount();
    }
  t.deepEqual(
    words3,
    LANGS3.flatMap((lang) =>
      (['owner', 'viewer'] as const).map((role) => [lang, role, 'true'])
    ),
    'the gallery’s IN_NOTES_MARKED (a negative line among rate rows): “Already posted” in en, vi and pl, owner and viewer'
  );
  t.equal(
    en()[`${CR}.wayPosted`],
    'Already posted, so they can’t be edited. Ask your agent to correct each one with a credit note and a new invoice (for a purchase, a debit note and a new purchase invoice), which you approve.',
    'the owner’s words'
  );
  forgetKept();
  t.end();
});

test('issue 120 reversed 1: a reversed document is in no group; the status counts only the rows still in groups (pure)', async (t) => {
  const g = await import('../src/lib/gstF5');
  const [original, ...still] = IN_REVERSED_ONE.documents;
  t.equal(original.reversed, true, 'the sample’s first row is flagged');
  t.equal(g.invoiceNowGroup(original), null, 'a reversed invoice: no group');
  const { reversed: _r, ...unflagged } = original;
  t.equal(
    g.invoiceNowGroup(unflagged),
    'correction',
    'the same invoice without the flag: “Need a correction” (the page reads the flag, never works it out)'
  );
  const note = IN_REVERSED_LEAVING.documents[1];
  t.equal(
    g.invoiceNowGroup(note),
    null,
    'a note that leaves with it: no group'
  );
  t.deepEqual(
    g.invoiceNowGroups(IN_REVERSED_ONE).correction.map((d) => d.name),
    still.map((d) => d.name),
    'state 1: “Need a correction” holds only the two rows still to correct'
  );
  for (const r of [IN_READY_REVERSED, IN_REVERSED_LEAVING]) {
    const gs = g.invoiceNowGroups(r);
    t.deepEqual(
      g.INVOICENOW_GROUPS.filter((k) => gs[k].length),
      [],
      'every row reversed: no group at all, “Need a correction” gone'
    );
  }
  const partial = IN_REVERSED_PARTIAL.documents;
  t.deepEqual(
    partial.map((d) => [g.invoiceNowGroup(d), d.credits?.full]),
    [
      ['correction', false],
      ['correction', false],
    ],
    'credited in part: still in “Need a correction”'
  );

  const st = (r: GstF5InvoiceNow) => g.invoiceNowStatus(r);
  t.deepEqual(
    [
      st(IN_REVERSED_ONE),
      st(IN_REVERSED_TWO_NOTES),
      st(IN_REVERSED_PURCHASE),
      st(IN_READY_REVERSED),
      st(IN_REVERSED_LEAVING),
      st(IN_REVERSED_MANY),
    ],
    [
      { state: 'documents', n: 2, total: 14, uncoded: 0, reversed: 1 },
      { state: 'documents', n: 1, total: 14, uncoded: 0, reversed: 2 },
      { state: 'documents', n: 1, total: 9, uncoded: 0, reversed: 1 },
      { state: 'ready', n: 0, total: 12, uncoded: 0, reversed: 2 },
      { state: 'ready', n: 0, total: 8, uncoded: 0, reversed: 2 },
      { state: 'documents', n: 1, total: 30, uncoded: 0, reversed: 12 },
    ],
    'n is withLacks less the reversed; only reversed rows left: ready, with reversed above 0'
  );
  t.equal(
    st({ ...IN_READY_REVERSED, companyLacks: [{ code: 'COMPANY_NO_UEN' }] })
      .state,
    'company',
    'the company lacking and only reversed rows: the company’s state, not “your company’s details and 0 of 12”'
  );
  t.equal(
    st({
      ...IN_READY_REVERSED,
      counts: { ...IN_READY_REVERSED.counts, uncoded: 1 },
    }).state,
    'uncoded',
    'only reversed rows and one uncoded: the uncoded state, as today'
  );
  const { reversed: _c, ...older } = IN_READY.counts as Any;
  t.deepEqual(
    st({ ...IN_READY, counts: older }),
    { state: 'ready', n: 0, total: 14, uncoded: 0, reversed: 0 },
    'an answer without counts.reversed: none reversed, as today'
  );
  t.end();
});

test('issue 120 reversed 2: the reversed invoices for the tail, by date, each with its notes and the notes that leave with it (pure)', async (t) => {
  const g = await import('../src/lib/gstF5');
  const brief = (r: GstF5InvoiceNow) =>
    g.invoiceNowReversed(r).map((x) => ({
      schemaName: x.schemaName,
      name: x.name,
      notes: x.notes,
      leaving: x.leaving.map((d) => [d.name, d.lacks.map((l) => l.code)]),
    }));
  t.deepEqual(
    brief(IN_REVERSED_TWO_NOTES),
    [
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-2026-0701',
        notes: ['CN-2026-0012'],
        leaving: [],
      },
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-2026-0702',
        notes: ['CN-2026-0013', 'CN-2026-0014'],
        leaving: [],
      },
    ],
    'one per reversed invoice; its notes from its credits, by date then name; a row still to correct isn’t one'
  );
  t.deepEqual(
    brief({
      ...IN_REVERSED_TWO_NOTES,
      documents: [...IN_REVERSED_TWO_NOTES.documents].reverse(),
    }).map((x) => x.name),
    ['SINV-2026-0701', 'SINV-2026-0702'],
    'by date, whatever the order given'
  );
  t.deepEqual(
    brief(IN_REVERSED_LEAVING),
    [
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-2026-0707',
        notes: ['CN-2026-0018'],
        leaving: [['CN-2026-0018', ['CUSTOMER_GST_NUMBER_NOT_SIGNED']]],
      },
    ],
    'a listed note that reverses it leaves with it, under it, with its own lacks: not a line of its own'
  );
  t.deepEqual(
    brief({
      ...IN_REVERSED_LEAVING,
      documents: IN_REVERSED_LEAVING.documents.slice(1),
    }),
    [
      {
        schemaName: 'SalesInvoice',
        name: 'SINV-2026-0707',
        notes: ['CN-2026-0018'],
        leaving: [['CN-2026-0018', ['CUSTOMER_GST_NUMBER_NOT_SIGNED']]],
      },
    ],
    'its invoice not listed (past the view’s limit): the note still gets its line, under the invoice’s name, never dropped'
  );
  t.deepEqual(
    brief(IN_REVERSED_PURCHASE).map((x) => [x.schemaName, x.name, x.notes]),
    [['PurchaseInvoice', 'PINV-2026-0705', ['DN-2026-0021']]],
    'a purchase by its debit note'
  );
  t.deepEqual(
    brief(IN_REVERSED_PARTIAL),
    [],
    'credited in part: not reversed, not in the tail'
  );
  t.equal(
    g.invoiceNowReversed(IN_REVERSED_MANY).length,
    12,
    'all twelve (the section shows ten, then Show all)'
  );
  const fullUnflagged = fullNotFlagged();
  t.deepEqual(
    [
      g.invoiceNowReversed(withFullNotFlagged()).map((x) => x.name),
      g.invoiceNowGroup(fullUnflagged),
    ],
    [['SINV-2026-0701'], 'correction'],
    'credited in full but not flagged (its lacks fixable, so the view didn’t mark it): not in the tail, still in “Need a correction”; the tail reads the flag, never credits.full'
  );
  t.end();
});

/**
 * A sale its credit notes credit in full that the view didn't flag
 * reversed (its lacks are fixable): the flag is the view's call.
 */
function fullNotFlagged(): GstF5InvoiceNowDocument {
  const d = IN_REVERSED_PARTIAL.documents[0];
  return {
    ...d,
    credits: {
      ...d.credits!,
      credited: d.credits!.total,
      left: '0.00',
      full: true,
    },
  };
}
/** State 1 with that sale listed beside the reversed one. */
function withFullNotFlagged(): GstF5InvoiceNow {
  const [original, ...still] = IN_REVERSED_ONE.documents;
  const documents = [original, fullNotFlagged(), ...still];
  return {
    ...IN_REVERSED_ONE,
    counts: { ...IN_REVERSED_ONE.counts, inScope: 15, withLacks: 4 },
    documents,
    documentsListed: documents.length,
    documentsToList: documents.length,
  };
}

/** The tail's reversed item: its count line and each invoice's line. */
function reversedTail(p: Page) {
  const block = p.one('invoice-now-reversed');
  return {
    block,
    count: flat(of(block, 'invoice-now-reversed-count')[0]),
    rows: of(block, 'invoice-now-reversed-row').map((r) => ({
      line: flat(allNodes(r).find((n) => n.tag === 'p')),
      hrefs: [
        ...of(r, 'invoice-now-reversed-original'),
        ...of(r, 'invoice-now-reversed-note'),
      ].map((a) => String(a.props.href)),
      leaving: of(r, 'invoice-now-reversed-leaving').map(flat),
    })),
  };
}
const REV = 'gstF5.invoiceNowData.reversed';

test('issue 120 reversed 3: the tail names the reversed invoices first, one line each, every name a link for the owner and a viewer', async (t) => {
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(IN_REVERSED_ONE, { role });
    const tail = reversedTail(p);
    t.deepEqual(
      [
        group(p, 'correction').title,
        group(p, 'correction').rows.map((r) => r.name),
      ],
      ['Need a correction (2)', ['SINV-2026-0036', 'PINV-2026-0019']],
      `${role}, state 1: the reversed invoice left its group; the heading counts the two still to correct`
    );
    t.deepEqual(
      [tail.count, tail.rows],
      [
        '1 reversed document gets no InvoiceNow file:',
        [
          {
            line: 'SINV-2026-0701 · credit note CN-2026-0012',
            hrefs: [
              '/doc/SalesInvoice/SINV-2026-0701',
              '/doc/SalesInvoice/CN-2026-0012',
            ],
            leaving: [],
          },
        ],
      ],
      `${role}, state 1: the count line, then one line, the invoice and its note each a link`
    );
    const closing = p.one('invoice-now-closing')!;
    const ul = allNodes(tail.block!).find((n) => n.tag === 'ul');
    t.deepEqual(
      [
        closing.children.find((c) => !!c.props['data-test'])?.props[
          'data-test'
        ],
        classes(closing).includes('text-text-muted'),
        classes(closing).includes('text-sm'),
        classes(ul).includes('space-y-1'),
        classes(ul).includes('list-disc'),
        p.before('invoice-now-groups', 'invoice-now-reversed'),
      ],
      ['invoice-now-reversed', true, true, true, false, true],
      `${role}: first in the muted tail, right under the groups; a list with no bullets, space-y-1`
    );
    t.equal(
      p.text('gst-f5-invoice-now-status'),
      'Not ready: 2 of 14 invoices and purchases lack data InvoiceNow needs. See them',
      `${role}, state 1: the status line counts only the rows still in groups and doesn’t name the reversed one`
    );
    const names = of(tail.block, 'invoice-now-reversed-original').concat(
      of(tail.block, 'invoice-now-reversed-note')
    );
    t.ok(
      names.every((a) => {
        const box = allNodes(tail.block!).find(
          (n) => n.tag === 'span' && n.children.includes(a)
        );
        return (
          classes(box).includes('inline-block') &&
          classes(box).includes('wrap-anywhere') &&
          classes(box).includes('max-w-full')
        );
      }),
      `${role}: each name in its own inline-block, wrap-anywhere only when longer than the line`
    );
    p.unmount();
  }

  forgetKept();
  const two = await sheet(IN_REVERSED_TWO_NOTES);
  t.deepEqual(
    [reversedTail(two).count, reversedTail(two).rows.map((r) => r.line)],
    [
      '2 reversed documents get no InvoiceNow file:',
      [
        'SINV-2026-0701 · credit note CN-2026-0012',
        'SINV-2026-0702 · credit notes CN-2026-0013, CN-2026-0014',
      ],
    ],
    'state 2: the plural count line; two notes after “credit notes”, joined by a comma'
  );
  two.unmount();

  forgetKept();
  const pur = await sheet(IN_REVERSED_PURCHASE, { role: 'viewer' });
  t.deepEqual(
    reversedTail(pur).rows,
    [
      {
        line: 'PINV-2026-0705 · debit note DN-2026-0021',
        hrefs: [
          '/doc/PurchaseInvoice/PINV-2026-0705',
          '/doc/PurchaseInvoice/DN-2026-0021',
        ],
        leaving: [],
      },
    ],
    'state 5: a purchase by its debit note, both linked'
  );
  t.equal(
    reversedTail(pur).count,
    '1 reversed document gets no InvoiceNow file:',
    'state 5: the count line’s word fits a purchase too'
  );
  pur.unmount();

  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const leave = await sheet(IN_REVERSED_LEAVING, { role });
    const tail = reversedTail(leave);
    t.deepEqual(
      [tail.count, tail.rows],
      [
        '2 reversed documents get no InvoiceNow file:',
        [
          {
            line: 'SINV-2026-0707 · credit note CN-2026-0018',
            hrefs: [
              '/doc/SalesInvoice/SINV-2026-0707',
              '/doc/SalesInvoice/CN-2026-0018',
            ],
            leaving: [
              `Its credit note CN-2026-0018 also gets no InvoiceNow file: ${
                en()['gstF5.invoiceNowData.lack.customerGstNumberNotSigned']
              }`,
            ],
          },
        ],
      ],
      `${role}, state 8: the note that leaves with its invoice, under it, its own lack named; the count 2`
    );
    t.equal(
      leave.byTest('invoice-now-groups').length,
      0,
      `${role}, state 8: in no group, so no group at all`
    );
    leave.unmount();
  }
  forgetKept();
  const debit = await sheet({
    ...IN_REVERSED_LEAVING,
    documents: IN_REVERSED_LEAVING.documents.map((d) => ({
      ...d,
      schemaName: 'PurchaseInvoice',
      side: 'purchase' as const,
      lacks: [inLack('SUPPLIER_NO_GST_NUMBER')],
    })),
  });
  t.deepEqual(
    reversedTail(debit).rows[0].leaving,
    [
      `Its debit note CN-2026-0018 also gets no InvoiceNow file: ${
        en()['gstF5.invoiceNowData.lack.supplierNoGstNumber']
      }`,
    ],
    'on a purchase: “Its debit note”'
  );
  debit.unmount();

  forgetKept();
  const rate = await sheet({
    ...IN_REVERSED_LEAVING,
    documents: IN_REVERSED_LEAVING.documents.map((d) =>
      d.reverses
        ? { ...d, lacks: [inLack('LINE_RATE_MISMATCH', { lines: [1] })] }
        : d
    ),
  });
  t.deepEqual(
    reversedTail(rate).rows[0].leaving,
    [
      'Its credit note CN-2026-0018 also gets no InvoiceNow file: Line 1 was posted with GST at a rate other than its code’s.',
    ],
    'a leaving note’s rate lack: the fact only, without the accountant’s words (the tail asks nothing)'
  );
  rate.unmount();

  forgetKept();
  const full = await sheet(withFullNotFlagged());
  t.deepEqual(
    [
      reversedTail(full).count,
      reversedTail(full).rows.map((r) => r.line),
      group(full, 'correction').title,
      group(full, 'correction').rows.map((r) => r.name),
    ],
    [
      '1 reversed document gets no InvoiceNow file:',
      ['SINV-2026-0701 · credit note CN-2026-0012'],
      'Need a correction (3)',
      ['SINV-2026-0704', 'SINV-2026-0036', 'PINV-2026-0019'],
    ],
    'credited in full but not flagged reversed: not in the tail, still in “Need a correction” (the page reads the flag)'
  );
  full.unmount();

  forgetKept();
  const [first] = IN_REVERSED_TWO_NOTES.documents;
  const cut = await sheet({
    ...IN_REVERSED_TWO_NOTES,
    documents: [first],
    documentsListed: 1,
    documentsToList: 3,
  });
  t.deepEqual(
    [
      reversedTail(cut).count,
      reversedTail(cut).rows.map((r) => r.line),
      cut.byTest('invoice-now-not-listed').length,
    ],
    [
      '2 reversed documents get no InvoiceNow file:',
      ['SINV-2026-0701 · credit note CN-2026-0012'],
      1,
    ],
    'the view listed fewer than it counted: the count line says counts.reversed (2), not the flagged rows listed (1)'
  );
  cut.unmount();

  forgetKept();
  const none = await sheet(IN_REVERSED_PARTIAL);
  t.equal(
    none.byTest('invoice-now-reversed').length,
    0,
    'no reversed documents: no tail item'
  );
  none.unmount();
  forgetKept();
  t.end();
});

test('issue 120 reversed 3b: the count line ends in “:” over its list, and in “.” when the view’s limit cut every reversed document off it', async (t) => {
  /** The tail's count line, whether its list renders, and its rows. */
  const seen = (p: Page) => {
    const tail = reversedTail(p);
    return {
      count: tail.count,
      list: allNodes(tail.block!).some((n) => n.tag === 'ul'),
      rows: tail.rows.length,
      notListed: p.byTest('invoice-now-not-listed').length,
    };
  };
  /** IN_REVERSED_UNLISTED, `n` reversed documents counted, none listed. */
  const unlisted = (n: number): GstF5InvoiceNow => ({
    ...IN_REVERSED_UNLISTED,
    counts: { ...IN_REVERSED_UNLISTED.counts, reversed: n },
    documentsToList: IN_REVERSED_UNLISTED.documentsListed + n,
  });
  const CASES: [
    typeof LANGS3[number],
    string,
    GstF5InvoiceNow,
    ReturnType<typeof seen>
  ][] = [
    [
      'en',
      'two listed',
      IN_REVERSED_TWO_NOTES,
      {
        count: '2 reversed documents get no InvoiceNow file:',
        list: true,
        rows: 2,
        notListed: 0,
      },
    ],
    [
      'en',
      'one listed',
      IN_REVERSED_ONE,
      {
        count: '1 reversed document gets no InvoiceNow file:',
        list: true,
        rows: 1,
        notListed: 0,
      },
    ],
    [
      'en',
      'three, none listed',
      IN_REVERSED_UNLISTED,
      {
        count: '3 reversed documents get no InvoiceNow file.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
    [
      'en',
      'one, none listed',
      unlisted(1),
      {
        count: '1 reversed document gets no InvoiceNow file.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
    [
      'vi',
      'two listed',
      IN_REVERSED_TWO_NOTES,
      {
        count:
          '2 chứng từ đã bị điều chỉnh giảm toàn bộ nên không có tệp InvoiceNow:',
        list: true,
        rows: 2,
        notListed: 0,
      },
    ],
    [
      'vi',
      'three, none listed',
      IN_REVERSED_UNLISTED,
      {
        count:
          '3 chứng từ đã bị điều chỉnh giảm toàn bộ nên không có tệp InvoiceNow.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
    [
      'pl',
      'one listed (one)',
      IN_REVERSED_ONE,
      {
        count: '1 dokument skorygowany w całości nie dostaje pliku InvoiceNow:',
        list: true,
        rows: 1,
        notListed: 0,
      },
    ],
    [
      'pl',
      'two listed (few)',
      IN_REVERSED_TWO_NOTES,
      {
        count:
          '2 dokumenty skorygowane w całości nie dostają pliku InvoiceNow:',
        list: true,
        rows: 2,
        notListed: 0,
      },
    ],
    [
      'pl',
      'twelve listed (many), ten shown',
      IN_REVERSED_MANY,
      {
        count:
          '12 dokumentów skorygowanych w całości nie dostaje pliku InvoiceNow:',
        list: true,
        rows: 10,
        notListed: 0,
      },
    ],
    [
      'pl',
      'one, none listed (one)',
      unlisted(1),
      {
        count: '1 dokument skorygowany w całości nie dostaje pliku InvoiceNow.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
    [
      'pl',
      'three, none listed (few)',
      IN_REVERSED_UNLISTED,
      {
        count:
          '3 dokumenty skorygowane w całości nie dostają pliku InvoiceNow.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
    [
      'pl',
      'five, none listed (many)',
      unlisted(5),
      {
        count:
          '5 dokumentów skorygowanych w całości nie dostaje pliku InvoiceNow.',
        list: false,
        rows: 0,
        notListed: 1,
      },
    ],
  ];
  for (const [lang, label, data, want] of CASES)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const p = await sheet(data, { lang, role });
      t.deepEqual(
        seen(p),
        want,
        `${lang} ${role}, ${label}: ${
          want.list
            ? 'the line ends in “:”, its list under it'
            : 'the line ends in “.”, no list; the line above the tail says more aren’t listed'
        }`
      );
      p.unmount();
    }

  // Each unlisted sentence is its listed one with "." for ":", in every
  // form each language has.
  const forms: Record<typeof LANGS3[number], string[]> = {
    en: ['one', 'other'],
    vi: ['other'],
    pl: ['one', 'few', 'many', 'other'],
  };
  t.deepEqual(
    LANGS3.flatMap((lang) =>
      forms[lang].map((f) => {
        const w = words(lang);
        const listed = w[`${REV}.count.${f}`];
        return [
          `${lang}.${f}`,
          listed.endsWith(':') &&
            w[`${REV}.countUnlisted.${f}`] === `${listed.slice(0, -1)}.`,
        ];
      })
    ),
    LANGS3.flatMap((lang) => forms[lang].map((f) => [`${lang}.${f}`, true])),
    'countUnlisted: the count’s sentence ending in “.” instead of “:”, in each plural form'
  );
  forgetKept();
  t.end();
});

test('issue 120 reversed 3c: each note but the last carries its comma inside its own box, so no line starts with a comma; the words as before', async (t) => {
  // Chrome breaks before and after an inline-block whatever the
  // punctuation (jsdom can't see breaks): each box is shown in brackets.
  // The comma is a static text in the box right after the note's link
  // (not in its text, so not underlined; testDesign's L36 lets closing
  // punctuation follow an element), the space before the next note
  // outside, where the line may break; the name alone is on data-note,
  // and is the link's whole text.
  const NOTES: Record<typeof LANGS3[number], [string, string]> = {
    en: ['credit note', 'credit notes'],
    vi: ['chứng từ hàng bán trả lại', 'chứng từ hàng bán trả lại'],
    pl: ['faktura korygująca sprzedaży', 'faktury korygujące sprzedaży'],
  };
  const BOX = ['inline-block', 'max-w-full', 'wrap-anywhere'];
  const bracketed = (n: TestNode): string =>
    n.kind === 'text'
      ? n.text
      : classes(n).includes('inline-block')
      ? `[${textOf(n)}]`
      : n.children.map(bracketed).join('');
  for (const lang of LANGS3)
    for (const [data, rows] of [
      [IN_REVERSED_TWO_NOTES, ['0701', '0702']],
      [IN_REVERSED_LONG, ['0706']],
    ] as const) {
      forgetKept();
      const p = await sheet(data, { lang });
      const [one, many] = NOTES[lang];
      const want: Record<string, Any> = {
        '0701': {
          boxes: `[SINV-2026-0701 ·] ${one} [CN-2026-0012]`,
          line: `SINV-2026-0701 · ${one} CN-2026-0012`,
          units: [['CN-2026-0012', 'CN-2026-0012', 'CN-2026-0012']],
        },
        '0702': {
          boxes: `[SINV-2026-0702 ·] ${many} [CN-2026-0013,] [CN-2026-0014]`,
          line: `SINV-2026-0702 · ${many} CN-2026-0013, CN-2026-0014`,
          units: [
            ['CN-2026-0013,', 'CN-2026-0013', 'CN-2026-0013'],
            ['CN-2026-0014', 'CN-2026-0014', 'CN-2026-0014'],
          ],
        },
        '0706': {
          boxes: `[SINV-2026-0706 ·] ${many} [CN-2026-0015,] [CN-2026-0016,] [CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017]`,
          line: `SINV-2026-0706 · ${many} CN-2026-0015, CN-2026-0016, CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017`,
          units: [
            ['CN-2026-0015,', 'CN-2026-0015', 'CN-2026-0015'],
            ['CN-2026-0016,', 'CN-2026-0016', 'CN-2026-0016'],
            [
              'CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017',
              'CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017',
              'CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017',
            ],
          ],
        },
      };
      const seen = of(
        p.one('invoice-now-reversed'),
        'invoice-now-reversed-row'
      ).map((r) => {
        const line = allNodes(r).find((n) => n.tag === 'p')!;
        const units = of(line, 'invoice-now-reversed-note-unit');
        return {
          boxes: bracketed(line).replace(/\s+/g, ' ').trim(),
          line: flat(line),
          // Each unit: its text with its comma, its name alone, its
          // link's text.
          units: units.map((u) => [
            flat(u),
            u.props['data-note'],
            flat(of(u, 'invoice-now-reversed-note')[0]),
          ]),
          // Each unit's box: its link, then only its comma as a text (none
          // after the last note).
          box: units.map(
            (u, j) =>
              BOX.every((k) => classes(u).includes(k)) &&
              u.children[0]?.props['data-test'] ===
                'invoice-now-reversed-note' &&
              u.children
                .slice(1)
                .map((k) => (k.kind === 'text' ? k.text : `<${k.tag}>`))
                .join('') === (j < units.length - 1 ? ',' : '')
          ),
          // No comma in a text node of the line outside the boxes.
          commaOutside: line.children.some(
            (k) => k.kind === 'text' && k.text.includes(',')
          ),
        };
      });
      t.deepEqual(
        seen,
        rows.map((id) => ({
          ...want[id],
          box: want[id].units.map(() => true),
          commaOutside: false,
        })),
        `${lang}, ${rows.join(
          ' and '
        )}: each note’s box holds its comma (not the last’s), the space outside; the line reads as before`
      );
      p.unmount();
    }
  forgetKept();
  t.end();
});

test('issue 120 reversed 4: a row credited in part says what isn’t credited yet, after its lacks', async (t) => {
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(IN_REVERSED_PARTIAL, { role });
    const rows = of(group(p, 'correction').block, 'invoice-now-row');
    t.deepEqual(
      rows.map((r) => {
        const kids = r.children.filter((c) => c.kind !== 'text');
        const at = kids.findIndex(
          (c) => c.props['data-test'] === 'invoice-now-credited'
        );
        const lastLack = kids
          .map((c) => c.props['data-test'])
          .lastIndexOf('invoice-now-lack');
        const line = kids[at];
        return [
          flat(line),
          at === lastLack + 1,
          classes(line).includes('text-text-muted'),
        ];
      }),
      [
        [
          'Not yet credited: SGD 6,000.00 of SGD 12,000.00 (CN-2026-0012 so far).',
          true,
          true,
        ],
        [
          'Not yet credited: USD 3,000.00 of USD 4,500.00 (DN-2026-0003, DN-2026-0004 so far).',
          true,
          true,
        ],
      ],
      `${role}, state 3: one muted line right after the lacks, with the currency; two notes joined by a comma`
    );
    t.equal(
      group(p, 'correction').title,
      'Need a correction (2)',
      `${role}: still counted in its group`
    );
    p.unmount();
  }
  forgetKept();
  const full = await sheet({
    ...IN_REVERSED_PARTIAL,
    documents: IN_REVERSED_PARTIAL.documents.map((d) => ({
      ...d,
      credits: { ...d.credits!, left: '0.00', full: true },
    })),
  });
  t.equal(
    full.byTest('invoice-now-credited').length,
    0,
    'credited in full but not flagged reversed (the view’s call): no line'
  );
  full.unmount();
  forgetKept();
  t.end();
});

test('issue 120 reversed 4b: the partial line keeps each note’s name and each amount with its currency whole', async (t) => {
  // The sentence before it was split around its placeholders: the line
  // reads exactly as it did, in every language; only where it may break
  // changed.
  const BEFORE: Record<typeof LANGS3[number], string> = {
    en: 'Not yet credited: {currency} {left} of {currency} {total} ({notes} so far).',
    vi: 'Chưa điều chỉnh giảm: {left} {currency} trên {total} {currency} (đến nay: {notes}).',
    pl: 'Jeszcze nieskorygowane: {left} {currency} z {total} {currency} (dotąd {notes}).',
  };
  const NOTE = ['inline-block', 'max-w-full', 'wrap-anywhere'];
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const p = await sheet(IN_REVERSED_PARTIAL, { lang, role });
      const money = (v: string, c: string) =>
        lang === 'en' ? `${c} ${amt(v, c)}` : `${amt(v, c)} ${c}`;
      const seen = p.byTest('invoice-now-credited').map((line, i) => {
        const c = IN_REVERSED_PARTIAL.documents[i].credits!;
        const names = c.notes.map((n) => n.name);
        const amounts = of(line, 'invoice-now-credited-amount');
        // Outside the amounts' units, no currency code: none split off.
        const outside = line.children
          .filter(
            (k) => k.props?.['data-test'] !== 'invoice-now-credited-amount'
          )
          .map((k) => textOf(k))
          .join('');
        return [
          textOf(line).trim() ===
            fill(BEFORE[lang], {
              currency: c.currency,
              left: amt(c.left, c.currency),
              total: amt(c.total, c.currency),
              notes: names.join(', '),
            }),
          of(line, 'invoice-now-credited-note').map((n) => [
            n.props['data-note'],
            NOTE.every((k) => classes(n).includes(k)),
          ]),
          amounts.map((a) => [
            textOf(a),
            classes(a).includes('whitespace-nowrap'),
          ]),
          outside.includes(c.currency),
          textOf(line).includes(names.join(', ')),
        ];
      });
      t.deepEqual(
        seen,
        IN_REVERSED_PARTIAL.documents.map((d) => {
          const c = d.credits!;
          return [
            true,
            c.notes.map((n) => [n.name, true]),
            [
              [money(c.left, c.currency), true],
              [money(c.total, c.currency), true],
            ],
            false,
            true,
          ];
        }),
        `${lang} ${role}: the words as before; each note’s name in its own wrapping span, two joined by “, ”; each amount with its currency in one nowrap unit, in the language’s order`
      );
      p.unmount();
    }
  forgetKept();
  t.end();
});

test('issue 120 reversed 4c: the punctuation a note touches is in the note’s own wrapping span; the line breaks at the spaces', async (t) => {
  // Chrome breaks before and after an inline-block whatever the
  // punctuation, and jsdom can't see breaks: each note's span (shown in
  // brackets) holds the punctuation it touches with no space between, as
  // one text with no element inside, and every space stays outside the
  // spans, where the line may break.
  const UNITS: Record<typeof LANGS3[number], string[]> = {
    en: [
      'Not yet credited: SGD 6,000.00 of SGD 12,000.00 [(CN-2026-0012] so far).',
      'Not yet credited: USD 3,000.00 of USD 4,500.00 [(DN-2026-0003,] [DN-2026-0004] so far).',
    ],
    vi: [
      'Chưa điều chỉnh giảm: 6.000,00 SGD trên 12.000,00 SGD (đến nay: [CN-2026-0012).]',
      'Chưa điều chỉnh giảm: 3.000,00 USD trên 4.500,00 USD (đến nay: [DN-2026-0003,] [DN-2026-0004).]',
    ],
    pl: [
      'Jeszcze nieskorygowane: 6000,00 SGD z 12 000,00 SGD (dotąd [CN-2026-0012).]',
      'Jeszcze nieskorygowane: 3000,00 USD z 4500,00 USD (dotąd [DN-2026-0003,] [DN-2026-0004).]',
    ],
  };
  const bracketed = (n: TestNode): string =>
    n.kind === 'text'
      ? n.text
      : n.props['data-test'] === 'invoice-now-credited-note'
      ? `[${textOf(n)}]`
      : n.children.map(bracketed).join('');
  for (const lang of LANGS3) {
    forgetKept();
    const p = await sheet(IN_REVERSED_PARTIAL, { lang });
    const lines = p.byTest('invoice-now-credited');
    t.deepEqual(
      lines.map((line) => bracketed(line).replace(/\s/g, ' ').trim()),
      UNITS[lang],
      `${lang}: each note with the punctuation it touches in its own span, the spaces outside`
    );
    t.deepEqual(
      lines.flatMap((line) =>
        of(line, 'invoice-now-credited-note').map((n) => [
          ['inline-block', 'max-w-full', 'wrap-anywhere'].every((k) =>
            classes(n).includes(k)
          ),
          n.children.every((k) => k.kind === 'text'),
          // Issue 120 (sweep 3, W32b): and nothing on it that splits its
          // words anywhere or keeps them from wrapping, inline style too.
          wrapStops(n),
        ])
      ),
      [
        [true, true, []],
        [true, true, []],
        [true, true, []],
      ],
      `${lang}: each note’s span an inline-block that wraps anywhere, so an over-long name wraps inside its box with its punctuation; one text, no element inside; no break-all, nowrap or inline word-break or white-space on it`
    );
    p.unmount();
  }
  forgetKept();
  t.end();
});

/** A node's markup as structure: tags, the attributes that matter, texts. */
const shape = (n: TestNode): string =>
  n.kind === 'text'
    ? n.text.replace(/\s+/g, ' ')
    : n.kind === 'comment'
    ? ''
    : `<${n.tag} ${['class', 'data-test', 'data-note']
        .map((k) => `${k}=${String(n.props[k] ?? '')}`)
        .join(' ')}>${n.children.map(shape).join('')}</${n.tag}>`;

test('issue 120 reversed 4d: under “Check the customer”, one line per partly credited invoice, its name first, by date; none under “Confirm older UENs” or “Need details added”', async (t) => {
  const LINES: Record<typeof LANGS3[number], string[]> = {
    en: [
      'SINV-2026-0034 · Not yet credited: SGD 6,000.00 of SGD 12,000.00 (CN-2026-0012 so far).',
      'SINV-2026-0037 · Not yet credited: SGD 8,000.00 of SGD 12,000.00 (CN-2026-0020, CN-2026-0021 so far).',
    ],
    vi: [
      'SINV-2026-0034 · Chưa điều chỉnh giảm: 6.000,00 SGD trên 12.000,00 SGD (đến nay: CN-2026-0012).',
      'SINV-2026-0037 · Chưa điều chỉnh giảm: 8.000,00 SGD trên 12.000,00 SGD (đến nay: CN-2026-0020, CN-2026-0021).',
    ],
    pl: [
      'SINV-2026-0034 · Jeszcze nieskorygowane: 6000,00 SGD z 12 000,00 SGD (dotąd CN-2026-0012).',
      'SINV-2026-0037 · Jeszcze nieskorygowane: 8000,00 SGD z 12 000,00 SGD (dotąd CN-2026-0020, CN-2026-0021).',
    ],
  };
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const) {
      forgetKept();
      const p = await sheet(IN_CUSTOMERS_CREDITED, { lang, role });
      const rows = of(group(p, 'customer').block, 'invoice-now-row');
      t.deepEqual(
        rows.map((r) => {
          const kids = r.children.filter(
            (c) => c.kind === 'element' && c.tag === 'p'
          );
          const tests = kids.map((c) => String(c.props['data-test'] ?? ''));
          const lines = of(r, 'invoice-now-credited');
          return {
            docs: of(r, 'invoice-now-document').map(flat),
            // The row's lines in order: its first line (no data-test), its
            // reason, then the partial lines, then the accountant's line.
            order: tests,
            lines: lines.map(flat),
            muted: lines.map((l) => classes(l).includes('text-text-muted')),
            name: lines.map((l) => {
              const [first, second] = l.children.filter(
                (c) => c.kind !== 'comment'
              );
              return [
                first.props['data-test'],
                flat(first),
                classes(first).includes('whitespace-nowrap'),
                first.children.every((c) => c.kind === 'text'),
                second.kind === 'text' && second.text === ' ',
              ];
            }),
          };
        }),
        [
          {
            docs: [
              'SINV-2026-0034',
              'SINV-2026-0035',
              'SINV-2026-0037',
              'CN-2026-0012',
            ],
            order: [
              '',
              'invoice-now-lack',
              'invoice-now-credited',
              'invoice-now-credited',
              'invoice-now-note',
            ],
            lines: LINES[lang],
            muted: [true, true],
            name: ['SINV-2026-0034', 'SINV-2026-0037'].map((n) => [
              'invoice-now-credited-of',
              `${n} ·`,
              true,
              true,
              true,
            ]),
          },
          {
            docs: ['SINV-2026-0036'],
            order: ['', 'invoice-now-lack'],
            lines: [],
            muted: [],
            name: [],
          },
        ],
        `${lang} ${role}: the customer’s row, after its reason and before the accountant’s line, a muted line per partly credited invoice in the row’s document order (by date, though listed out of order), its name plain in a nowrap span with its “·”, a space, the parts; the other customer’s row none`
      );
      // Issue 120 (sweep 3, W32): no credited note's span on the customer
      // rows splits its words anywhere or keeps them from wrapping.
      const notes = rows.flatMap((r) => of(r, 'invoice-now-credited-note'));
      t.deepEqual(
        [notes.length, notes.flatMap(wrapStops)],
        [3, []],
        `${lang} ${role}: each of the 3 credited notes’ spans on the customer rows wraps at its spaces only: no break-all, nowrap or inline word-break or white-space`
      );
      // The same parts as a document row's line for that invoice: the
      // invoice in "Need a correction" (a lack only a correction clears).
      const [inv] = IN_CUSTOMERS_CREDITED.documents.filter(
        (d) => d.name === 'SINV-2026-0034'
      );
      forgetKept();
      const q = await sheet(
        {
          ...IN_CUSTOMERS_CREDITED,
          documents: [{ ...inv, lacks: [inLack('LINE_NO_ITEM_NAME')] }],
        },
        { lang, role }
      );
      const docLine = of(group(q, 'correction').block, 'invoice-now-credited');
      const partyLine = of(group(p, 'customer').block, 'invoice-now-credited');
      const parts = (l: TestNode) =>
        l.children
          .filter((c) => c.props?.['data-test'] !== 'invoice-now-credited-of')
          .map(shape)
          .join('')
          .trim();
      t.deepEqual(
        [docLine.length, parts(partyLine[0])],
        [1, parts(docLine[0])],
        `${lang} ${role}: after the name, the party row’s parts are the document row’s, markup and words`
      );
      q.unmount();
      p.unmount();
    }

  // "Confirm older UENs" and "Need details added": a partly credited
  // invoice gets no line; "Need a correction" still does.
  const partial = IN_CUSTOMERS_CREDITED.documents.find(
    (d) => d.name === 'SINV-2026-0034'
  )!;
  const docs = [
    {
      ...partial,
      name: 'SINV-2026-0040',
      party: 'Sample Older Customer',
      lacks: [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')],
    },
    {
      ...partial,
      name: 'SINV-2026-0041',
      party: 'Sample Older Customer',
      date: '2026-03-10',
      lacks: [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')],
    },
    {
      ...partial,
      name: 'SINV-2026-0042',
      lacks: [inLack('LINE_NO_UNIT_CODE', { lines: [1] })],
    },
    {
      ...partial,
      name: 'SINV-2026-0043',
      lacks: [inLack('LINE_NO_ITEM_NAME')],
    },
  ];
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(
      { ...IN_CUSTOMERS_CREDITED, ...{ documents: docs } },
      { role }
    );
    t.deepEqual(
      ['confirm', 'details', 'correction'].map((g) => [
        g,
        of(group(p, g).block, 'invoice-now-document').map(flat),
        of(group(p, g).block, 'invoice-now-credited').map(flat),
      ]),
      [
        ['confirm', ['SINV-2026-0040', 'SINV-2026-0041'], []],
        ['details', ['SINV-2026-0042'], []],
        [
          'correction',
          ['SINV-2026-0043'],
          [
            'Not yet credited: SGD 6,000.00 of SGD 12,000.00 (CN-2026-0012 so far).',
          ],
        ],
      ],
      `${role}: partly credited, in “Confirm older UENs” (one row, two invoices) and “Need details added”: no line; in “Need a correction”: its line`
    );
    p.unmount();
  }
  forgetKept();
  t.end();
});

test('issue 120 reversed 4e and L43 (S4-7): on a customer’s row, the partial lines come right after the reasons, then the accountant’s line, the number line and the owner’s confirm line, so the row ends on its action', async (t) => {
  // SINV-2026-0034 (credited in part) also posted without the customer's
  // GST number and waiting on its older UEN: the row gets the not-signed
  // and the confirm lines; the credit note in the row, the accountant's.
  const data: GstF5InvoiceNow = IN_CUSTOMERS_CREDITED_CONFIRM;
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(data, { role });
    const [row] = of(group(p, 'customer').block, 'invoice-now-row');
    const order = row.children
      .filter((c) => c.kind === 'element' && c.tag === 'p')
      .map((c) => String(c.props['data-test'] ?? ''));
    t.deepEqual(
      [
        order.filter((x, i) => x !== order[i - 1]),
        order.filter((x) => x === 'invoice-now-credited').length,
        of(row, 'invoice-now-credited').map((l) =>
          flat(of(l, 'invoice-now-credited-of')[0])
        ),
      ],
      [
        [
          '',
          'invoice-now-lack',
          'invoice-now-credited',
          'invoice-now-note',
          'invoice-now-not-signed',
          'invoice-now-confirm',
        ],
        2,
        ['SINV-2026-0034 ·', 'SINV-2026-0037 ·'],
      ],
      `${role}: the row’s lines in order: its first line, the reasons, the two partial lines, the accountant’s line, the not-signed line, the owner’s confirm line (last: the row ends on its action)`
    );
    p.unmount();
  }
  forgetKept();
  t.end();
});

test('issue 120 reversed 5: past ten reversed invoices, the groups’ Show all', async (t) => {
  forgetKept();
  const p = await sheet(IN_REVERSED_MANY);
  const button = () => p.one('invoice-now-reversed-show-all');
  const ul = allNodes(p.one('invoice-now-reversed')!).find(
    (n) => n.tag === 'ul'
  );
  const before = button();
  t.deepEqual(
    [
      reversedTail(p).count,
      reversedTail(p).rows.length,
      flat(before),
      before?.props['aria-expanded'],
      before?.props['aria-controls'],
      ul?.props.id,
    ],
    [
      '12 reversed documents get no InvoiceNow file:',
      10,
      'Show all 12',
      false,
      'gst-f5-invoice-now-reversed',
      'gst-f5-invoice-now-reversed',
    ],
    'ten of twelve, then “Show all 12”, controlling the list'
  );
  await (before!.props.onClick as () => unknown)();
  await settle();
  t.deepEqual(
    [
      reversedTail(p).rows.length,
      flat(button()),
      button()?.props['aria-expanded'],
    ],
    [12, 'Show the first 10 only', true],
    'all twelve; the same words as the groups'
  );
  p.unmount();

  // Only past ten: exactly ten reversed invoices have no Show all.
  const originals = IN_REVERSED_MANY.documents.filter((d) => d.reversed);
  const still = IN_REVERSED_MANY.documents.filter((d) => !d.reversed);
  for (const [k, shown] of [
    [10, null],
    [11, 'Show all 11'],
  ] as const) {
    forgetKept();
    const documents = [...originals.slice(0, k), ...still];
    const q = await sheet({
      ...IN_REVERSED_MANY,
      counts: {
        ...IN_REVERSED_MANY.counts,
        ready: 30 - documents.length,
        withLacks: documents.length,
        reversed: k,
      },
      documents,
      documentsListed: documents.length,
      documentsToList: documents.length,
    });
    const b = q.byTest('invoice-now-reversed-show-all');
    t.deepEqual(
      [
        reversedTail(q).count,
        reversedTail(q).rows.length,
        b.length ? flat(b[0]) : null,
      ],
      [`${k} reversed documents get no InvoiceNow file:`, 10, shown],
      k === 10
        ? 'exactly ten reversed invoices: all ten lines, no Show all (only past ten)'
        : 'eleven: ten lines, then “Show all 11”'
    );
    q.unmount();
  }
  forgetKept();
  t.end();
});

test('issue 120 reversed 6: ready with reversed documents: the exception in the ready sentence, See them, and the section with only its tail', async (t) => {
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(
      { ...IN_READY_REVERSED, readFrom: '2025-11-01' } as GstF5InvoiceNow,
      { role, ret: GST_F5_CLAIMABLE }
    );
    t.deepEqual(
      [p.text('gst-f5-invoice-now-status'), p.text('gst-f5-to-invoice-now')],
      [
        'The 12 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except 2 reversed ones. Pacioli sends no files. See them',
        'See them',
      ],
      `${role}, state 4: one sentence, the exception inside it, then See them`
    );
    const r = await followed(
      () => (p.one('gst-f5-to-invoice-now')!.props.onClick as () => unknown)(),
      'gst-f5-invoice-now-data'
    );
    t.deepEqual(
      r.calls,
      ['scroll start', 'focus'],
      `${role}: See them goes to the section’s heading`
    );
    const section = p.one('gst-f5-invoice-now-data');
    t.deepEqual(
      [
        !!section,
        p.byTest('invoice-now-groups').length,
        p.byTest('invoice-now-company').length,
        p.text('invoice-now-lead'),
        p.text('invoice-now-read-from'),
        p.byTest('gst-f5-invoice-now-read-from').length,
        reversedTail(p).count,
        reversedTail(p).rows.map((x) => x.line),
      ],
      [
        true,
        0,
        0,
        en()['gstF5.invoiceNowData.lead'],
        'Read from 2025-11-01: documents dated before it are outside InvoiceNow.',
        0,
        '2 reversed documents get no InvoiceNow file:',
        [
          'SINV-2026-0701 · credit note CN-2026-0012',
          'SINV-2026-0702 · credit notes CN-2026-0013, CN-2026-0014',
        ],
      ],
      `${role}, state 4: the section mounts: title, lead, its read-from line (not the status’s), no groups, the tail with the count line first`
    );
    p.unmount();
  }
  forgetKept();
  const one = await sheet(
    {
      ...IN_REVERSED_LEAVING,
      counts: {
        ...IN_REVERSED_LEAVING.counts,
        inScope: 1,
        withLacks: 1,
        reversed: 1,
      },
    },
    { ret: GST_F5_CLAIMABLE }
  );
  t.equal(
    one.text('gst-f5-invoice-now-status'),
    'The 1 invoice or purchase in InvoiceNow’s scope is reversed, so it gets no InvoiceNow file. See it',
    'one in scope and it reversed: every one reversed, its own sentence in the singular, “See it”'
  );
  one.unmount();
  forgetKept();
  const twelveOne = await sheet(
    {
      ...IN_READY_REVERSED,
      counts: {
        ...IN_READY_REVERSED.counts,
        ready: 11,
        withLacks: 1,
        reversed: 1,
      },
      documents: IN_READY_REVERSED.documents.slice(0, 1),
      documentsListed: 1,
      documentsToList: 1,
    },
    { ret: GST_F5_CLAIMABLE }
  );
  t.deepEqual(
    [
      twelveOne.text('gst-f5-invoice-now-status'),
      twelveOne.text('gst-f5-to-invoice-now'),
    ],
    [
      `The 12 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except 1 reversed one. Pacioli sends no files. ${
        en()['gstF5.invoiceNow.status.seeDocuments.one']
      }`,
      'See it',
    ],
    '12 in scope, 1 reversed: the sentence follows the total, the link follows the reversed count (“See it”, not “See them”)'
  );
  twelveOne.unmount();

  // The plain ready period: exactly as before.
  for (const role of ['owner', 'viewer'] as const) {
    forgetKept();
    const p = await sheet(
      { ...IN_READY, readFrom: '2025-11-01' } as GstF5InvoiceNow,
      { role, ret: GST_F5_CLAIMABLE }
    );
    t.deepEqual(
      [
        p.text('gst-f5-invoice-now-status'),
        p.byTest('gst-f5-to-invoice-now').length,
        p.text('gst-f5-invoice-now-read-from'),
        p.byTest('gst-f5-invoice-now-data').length,
      ],
      [
        fill(en()['gstF5.invoiceNow.status.ready.other'], { count: 14 }),
        0,
        'Read from 2025-11-01: documents dated before it are outside InvoiceNow.',
        0,
      ],
      `${role}, a plain ready period: the ready words as before, no link, the read-from line under the status, no section`
    );
    t.equal(
      fill(en()['gstF5.invoiceNow.status.ready.other'], { count: 14 }),
      'The 14 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks. The agent can make sales files; Pacioli sends none.',
      'today’s ready words'
    );
    p.unmount();
  }
  forgetKept();
  t.end();
});

test('issue 120 reversed 6b: state 4’s words; every in-scope document reversed: its own sentence, See them, the section', async (t) => {
  const S = 'gstF5.invoiceNow.status';
  const X = `${S}.readyExcept`;
  // State 4's words as agreed, every form: the shorter exception, with no
  // agent clause, and the all-reversed sentence.
  const WORDS: Record<string, string> = {
    [`en ${X}.one`]:
      'The {count} invoice or purchase in InvoiceNow’s scope has the data Pacioli checks, except {reversed}. Pacioli sends no files.',
    [`en ${X}.other`]:
      'The {count} invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except {reversed}. Pacioli sends no files.',
    [`en ${X}.reversed.one`]: '{count} reversed one',
    [`en ${X}.reversed.other`]: '{count} reversed ones',
    [`en ${X}.allReversed.one`]:
      'The {count} invoice or purchase in InvoiceNow’s scope is reversed, so it gets no InvoiceNow file.',
    [`en ${X}.allReversed.other`]:
      'The {count} invoices and purchases in InvoiceNow’s scope are reversed, so none gets an InvoiceNow file.',
    [`vi ${X}.other`]:
      '{count} hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra, trừ {reversed}. Pacioli không gửi tệp nào.',
    [`vi ${X}.reversed.other`]:
      '{count} chứng từ đã bị điều chỉnh giảm toàn bộ',
    [`vi ${X}.allReversed.other`]:
      '{count} hóa đơn bán và mua thuộc phạm vi InvoiceNow đều đã bị điều chỉnh giảm toàn bộ, nên không có tệp InvoiceNow nào.',
    [`pl ${X}.one`]:
      '{count} faktura sprzedaży lub zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    [`pl ${X}.few`]:
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow mają dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    [`pl ${X}.many`]:
      '{count} faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    [`pl ${X}.other`]:
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz {reversed}. Pacioli nie wysyła żadnych plików.',
    [`pl ${X}.reversed.one`]: '{count} dokumentu skorygowanego w całości',
    [`pl ${X}.reversed.few`]: '{count} dokumentów skorygowanych w całości',
    [`pl ${X}.reversed.many`]: '{count} dokumentów skorygowanych w całości',
    [`pl ${X}.reversed.other`]: '{count} dokumentu skorygowanego w całości',
    [`pl ${X}.allReversed.one`]:
      '{count} faktura sprzedaży lub zakupu w zakresie InvoiceNow jest skorygowana w całości, więc nie dostaje pliku InvoiceNow.',
    [`pl ${X}.allReversed.few`]:
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow są skorygowane w całości, więc żadna nie dostaje pliku InvoiceNow.',
    [`pl ${X}.allReversed.many`]:
      '{count} faktur sprzedaży i zakupu w zakresie InvoiceNow jest skorygowanych w całości, więc żadna nie dostaje pliku InvoiceNow.',
    [`pl ${X}.allReversed.other`]:
      '{count} faktury sprzedaży i zakupu w zakresie InvoiceNow jest skorygowanych w całości, więc żadna nie dostaje pliku InvoiceNow.',
  };
  const have = Object.fromEntries(
    LANGS3.flatMap((lang) =>
      Object.entries(words(lang))
        .filter(([k]) => k.startsWith(`${X}.`))
        .map(([k, v]) => [`${lang} ${k}`, v])
    )
  );
  t.deepEqual(
    have,
    WORDS,
    'state 4, every form in en, vi and pl: the words as agreed'
  );

  // The status budget: the en state-4 line with its link, for a two-digit
  // total and reversed count, stays within 142 characters, the most the
  // budget's measurement fits on 3 lines at 390 px.
  const STATE4_MAX = 142;
  const state4 = (total: number, reversed: number) =>
    `${fill(en()[`${X}.other`], {
      count: total,
      reversed: fill(
        en()[`${X}.reversed.${reversed === 1 ? 'one' : 'other'}`],
        {
          count: reversed,
        }
      ),
    })} ${en()[`${S}.seeDocuments.${reversed === 1 ? 'one' : 'other'}`]}`;
  const all = (total: number) =>
    `${fill(en()[`${X}.allReversed.other`], { count: total })} ${
      en()[`${S}.seeDocuments.other`]
    }`;
  t.deepEqual(
    [state4(12, 2).length, state4(99, 98).length, all(99).length].map((n) => [
      n,
      n <= STATE4_MAX,
    ]),
    [
      [138, true],
      [139, true],
      [107, true],
    ],
    'the en state-4 line with its link: 138 characters for 12 and 2, 139 for two-digit counts, the all-reversed one shorter; each within 3 lines at 390 px'
  );

  // Every in-scope document reversed: the sentence by the total, the link
  // by the reversed count (the same number here), the section with its tail.
  const allOf = (n: number): GstF5InvoiceNow =>
    n === 2
      ? IN_ALL_REVERSED
      : {
          ...IN_ALL_REVERSED,
          counts: {
            ...IN_ALL_REVERSED.counts,
            inScope: n,
            withLacks: n,
            reversed: n,
          },
          documents: IN_ALL_REVERSED.documents.slice(0, Math.min(n, 2)),
          documentsListed: Math.min(n, 2),
          documentsToList: Math.min(n, 2),
        };
  const CASES: [typeof LANGS3[number], number, string][] = [
    ['en', 1, 'one'],
    ['en', 2, 'other'],
    ['vi', 1, 'other'],
    ['vi', 2, 'other'],
    ['pl', 1, 'one'],
    ['pl', 2, 'few'],
    ['pl', 5, 'many'],
  ];
  for (const role of ['owner', 'viewer'] as const)
    for (const [lang, n, form] of CASES) {
      forgetKept();
      const p = await sheet(allOf(n), { lang, role, ret: GST_F5_CLAIMABLE });
      const w = words(lang);
      const link = w[`${S}.seeDocuments.${form}`];
      t.deepEqual(
        [
          p.text('gst-f5-invoice-now-status'),
          p.text('gst-f5-to-invoice-now'),
          p.byTest('gst-f5-invoice-now-data').length,
          p.byTest('invoice-now-groups').length,
          p.byTest('invoice-now-reversed').length,
        ],
        [
          `${fill(w[`${X}.allReversed.${form}`], { count: n })} ${link}`,
          link,
          1,
          0,
          1,
        ],
        `${role}, ${lang}, ${n} in scope, all reversed: the ${form} all-reversed sentence, then ${link}; the section with only its tail`
      );
      p.unmount();
    }

  // Fewer reversed than in scope: the exception inside the ready sentence;
  // all of them: no "has the data" claim.
  const seen: string[] = [];
  for (const [lang, data] of [
    ['en', IN_ALL_REVERSED],
    ['vi', IN_ALL_REVERSED],
    ['pl', IN_ALL_REVERSED],
    [
      'en',
      {
        ...IN_ALL_REVERSED,
        counts: {
          ...IN_ALL_REVERSED.counts,
          ready: 1,
          withLacks: 1,
          reversed: 1,
        },
      },
    ],
    ['en', IN_READY_REVERSED],
    ['vi', IN_READY_REVERSED],
    ['pl', IN_READY_REVERSED],
  ] as const) {
    forgetKept();
    const p = await sheet(data, { lang, ret: GST_F5_CLAIMABLE });
    seen.push(p.text('gst-f5-invoice-now-status'));
    p.unmount();
  }
  const pl = words('pl');
  t.deepEqual(
    seen,
    [
      'The 2 invoices and purchases in InvoiceNow’s scope are reversed, so none gets an InvoiceNow file. See them',
      '2 hóa đơn bán và mua thuộc phạm vi InvoiceNow đều đã bị điều chỉnh giảm toàn bộ, nên không có tệp InvoiceNow nào. Xem',
      `2 faktury sprzedaży i zakupu w zakresie InvoiceNow są skorygowane w całości, więc żadna nie dostaje pliku InvoiceNow. ${
        pl[`${S}.seeDocuments.few`]
      }`,
      'The 2 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except 1 reversed one. Pacioli sends no files. See it',
      'The 12 invoices and purchases in InvoiceNow’s scope have the data Pacioli checks, except 2 reversed ones. Pacioli sends no files. See them',
      '12 hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra, trừ 2 chứng từ đã bị điều chỉnh giảm toàn bộ. Pacioli không gửi tệp nào. Xem',
      `12 faktur sprzedaży i zakupu w zakresie InvoiceNow ma dane, które sprawdza Pacioli, oprócz 2 dokumentów skorygowanych w całości. Pacioli nie wysyła żadnych plików. ${
        pl[`${S}.seeDocuments.few`]
      }`,
    ],
    '2 of 2 reversed: the all-reversed sentence in en, vi and pl; 1 of 2 and 2 of 12: the exception, in en, vi and pl'
  );
  forgetKept();
  t.end();
});

test('issue 120 reversed 7: en, vi and pl, owner and viewer: every state renders with no key missing', async (t) => {
  const forms: Record<string, string[]> = {
    en: ['one', 'other'],
    vi: ['other'],
    pl: ['one', 'few', 'many', 'other'],
  };
  const keys = [
    `${REV}.notYetCredited`,
    `${REV}.leavingCredit`,
    `${REV}.leavingDebit`,
    `${REV}.money`,
  ];
  const plurals = [
    `${REV}.count`,
    `${REV}.countUnlisted`,
    `${REV}.creditNotes`,
    `${REV}.debitNotes`,
    'gstF5.invoiceNow.status.readyExcept',
    'gstF5.invoiceNow.status.readyExcept.reversed',
    'gstF5.invoiceNow.status.readyExcept.allReversed',
  ];
  const missing: string[] = [];
  for (const lang of LANGS3) {
    const w = words(lang);
    for (const k of keys) if (!(k in w)) missing.push(`${lang} ${k}`);
    for (const k of plurals)
      for (const f of forms[lang])
        if (!(`${k}.${f}` in w)) missing.push(`${lang} ${k}.${f}`);
  }
  t.deepEqual(
    missing,
    [],
    'each new key in every language, in its plural forms'
  );

  const seen: string[] = [];
  for (const lang of LANGS3)
    for (const role of ['owner', 'viewer'] as const)
      for (const [name, data] of [
        ['one', IN_REVERSED_ONE],
        ['partial', IN_REVERSED_PARTIAL],
        ['ready', IN_READY_REVERSED],
        ['purchase', IN_REVERSED_PURCHASE],
        ['long', IN_REVERSED_LONG],
        ['leaving', IN_REVERSED_LEAVING],
        ['all', IN_ALL_REVERSED],
      ] as const) {
        forgetKept();
        const p = await sheet(data, { lang, role, ret: GST_F5_CLAIMABLE });
        const text = `${p.text('gst-f5-invoice-now')} ${p.text(
          'gst-f5-invoice-now-data'
        )}`;
        if (/gstF5\.|\{\w+\}/.test(text)) seen.push(`${lang} ${role} ${name}`);
        if (!p.one('invoice-now-reversed') !== (name === 'partial'))
          seen.push(`${lang} ${role} ${name}: tail`);
        p.unmount();
      }
  t.deepEqual(
    seen,
    [],
    'no raw key or unfilled placeholder; the tail wherever documents are reversed'
  );

  forgetKept();
  const vi = await sheet(IN_READY_REVERSED, {
    lang: 'vi',
    ret: GST_F5_CLAIMABLE,
  });
  const viSeen = [vi.text('gst-f5-invoice-now-status'), reversedTail(vi).count];
  vi.unmount();
  forgetKept();
  const pl = await sheet(IN_REVERSED_LONG, {
    lang: 'pl',
    ret: GST_F5_CLAIMABLE,
  });
  t.deepEqual(
    [
      ...viSeen,
      reversedTail(pl).count,
      reversedTail(pl).rows.map((r) => r.line),
    ],
    [
      '12 hóa đơn bán và mua thuộc phạm vi InvoiceNow có đủ dữ liệu Pacioli kiểm tra, trừ 2 chứng từ đã bị điều chỉnh giảm toàn bộ. Pacioli không gửi tệp nào. Xem',
      '2 chứng từ đã bị điều chỉnh giảm toàn bộ nên không có tệp InvoiceNow:',
      '1 dokument skorygowany w całości nie dostaje pliku InvoiceNow:',
      [
        'SINV-2026-0706 · faktury korygujące sprzedaży CN-2026-0015, CN-2026-0016, CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017',
      ],
    ],
    'vi and pl: the words as drafted'
  );
  pl.unmount();
  forgetKept();
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
