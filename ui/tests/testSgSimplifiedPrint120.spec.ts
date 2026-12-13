/**
 * issue 120 SG6b-2 (Product/UX Q4, Q5, Q6, (e), (g), S3-3): the document
 * page's second print, "Print simplified tax invoice", on synthetic
 * documents only, the views faked:
 * 1. a posted invoice the view offers it on: both buttons in one flex-wrap
 *    row, the outline full print named, the outline simplified one (task ga1); offered
 *    false, no answer, a draft, a credit note, a purchase invoice: one
 *    button, today's label (a draft's its own); a viewer, none;
 * 2. the labels in en, vi and pl;
 * 3. an order's page (OrderDetail) never gets it;
 * 4. the simplified print: asked with simplified=true, saved as
 *    <number>-simplified.pdf, its own lead and lacks, never "(not needed on
 *    a simplified tax invoice)" in an item, no way-out line;
 * 5. the full print's way-out line: only when the simplified print is
 *    offered and every lack listed is the customer's address; after the
 *    list, in en, vi and pl;
 * 6. focus back to the button that printed, once it is enabled again (a
 *    failed print too); the done line still a status;
 * 7. every language has every key (the four new ones included).
 * The expected words are written out here, from the brief's table, not
 * read from the locale files: a changed word fails this spec.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import type { SgTaxInvoiceLack, SgTaxInvoiceLackCode } from '../src/lib/print';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const DOC_PAGE = path.resolve(__dirname, '../src/pages/DocumentPage.vue');
const ORDER_PAGE = path.resolve(__dirname, '../src/pages/OrderDetail.vue');
const OWNER_TOKEN = 'synthetic-sg6b2-owner-key';
const PARTY = 'Sample Customer Pte. Ltd. (synthetic)';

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
/** Signed in to a GST-registered Singapore company: the owner or a viewer. */
function signedIn(who: 'owner' | 'viewer' = 'owner', lang: Lang = 'en') {
  const s = ses();
  s.signIn(
    who === 'owner' ? OWNER_TOKEN : 'synthetic-sg6b2-viewer-key',
    who === 'owner' ? 'Sample Owner' : 'Sample Person',
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0062'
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
    },
  });
}

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

/** A synthetic PDF, as the print view sends it. */
const PDF = Buffer.from('%PDF-1.4\n% synthetic, issue 120 SG6b-2\n');
/** The print view's answer for `name`, the simplified paper or the full. */
function printed(
  name: string,
  warnings: SgTaxInvoiceLack[] = [],
  simplified = false
) {
  return {
    print: {
      fileName: `${name}${simplified ? '-simplified' : ''}.pdf`,
      contentType: 'application/pdf',
      bytes: PDF.length,
      pages: 1,
      sha256: 'synthetic',
      watermark: null,
      pdfBase64: PDF.toString('base64'),
      warnings,
      print: { returnAgainst: null },
    },
  };
}
function lack(
  code: SgTaxInvoiceLackCode,
  extra: Partial<SgTaxInvoiceLack> = {}
): SgTaxInvoiceLack {
  return {
    code,
    text: 'The agent’s English (synthetic): never shown.',
    lines: [],
    party: null,
    draft: false,
    fixed: false,
    ...extra,
  };
}
const COMPANY = lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS');
const COMPANY_FIXED = lack('SG_TAX_INVOICE_NO_COMPANY_ADDRESS', {
  fixed: true,
});
const CUSTOMER = lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', { party: PARTY });
const CUSTOMER_FIXED = lack('SG_TAX_INVOICE_NO_PARTY_ADDRESS', {
  party: PARTY,
  fixed: true,
});

/** The words, from the brief's tables (en, vi, pl). */
const WORDS: Record<
  Lang,
  {
    full: string;
    simplified: string;
    send: string;
    lead: string;
    leadSimplified: string;
    wayOut: string;
    company: string;
    party: string;
  }
> = {
  en: {
    full: 'Print tax invoice (PDF)',
    simplified: 'Print simplified tax invoice',
    send: 'Print (PDF)',
    lead: 'Before you send it, this tax invoice lacks what IRAS asks one to show:',
    leadSimplified:
      'Before you hand it over, this simplified tax invoice lacks what IRAS asks one to show:',
    wayOut:
      'A simplified tax invoice doesn’t need the customer’s address: Print simplified tax invoice prints one now.',
    company: 'The company’s address. The agent can add it; then print again.',
    party: `The customer’s address (${PARTY}). The agent can add it; then print again.`,
  },
  vi: {
    full: 'In Tax Invoice (PDF)',
    simplified: 'In Tax Invoice rút gọn',
    send: 'In (PDF)',
    lead: 'Trước khi gửi: Tax Invoice này còn thiếu những mục IRAS yêu cầu:',
    leadSimplified:
      'Trước khi giao: Tax Invoice rút gọn này còn thiếu những mục IRAS yêu cầu:',
    wayOut:
      'Tax Invoice rút gọn không cần địa chỉ khách hàng: nút In Tax Invoice rút gọn in được ngay.',
    company:
      'Địa chỉ của công ty. Agent có thể thêm địa chỉ này; sau đó hãy in lại.',
    party: `Địa chỉ của khách hàng (${PARTY}). Agent có thể thêm địa chỉ này; sau đó hãy in lại.`,
  },
  pl: {
    full: 'Drukuj fakturę (Tax Invoice, PDF)',
    simplified: 'Drukuj uproszczoną fakturę (Simplified Tax Invoice)',
    send: 'Drukuj (PDF)',
    lead: 'Zanim ją wyślesz: tej fakturze (Tax Invoice) brakuje tego, czego wymaga IRAS:',
    leadSimplified:
      'Zanim ją przekażesz: tej uproszczonej fakturze (Simplified Tax Invoice) brakuje tego, czego wymaga IRAS:',
    wayOut:
      'Uproszczona faktura (Simplified Tax Invoice) nie wymaga adresu klienta: przycisk „Drukuj uproszczoną fakturę” wydrukuje ją od razu.',
    company: 'Adresu firmy. Agent może go dodać; potem wydrukuj ponownie.',
    party: `Adresu klienta (${PARTY}). Agent może go dodać; potem wydrukuj ponownie.`,
  },
};
const DRAFT_EN = 'Print the draft (PDF, marked DRAFT)';
const COMPANY_FIXED_EN =
  'The company’s address. This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.';
const PARTY_FIXED_EN = `The customer’s address (${PARTY}). This invoice was posted without it and keeps the addresses it was posted with. The agent can add the address for later invoices, and correct this one with a credit note and a new invoice, for the owner to approve.`;

/** The document view's `simplifiedTaxInvoice`, or none (undefined). */
type Offer = { offered: boolean; refusal: string | null } | undefined;
const OFFERED: Offer = { offered: true, refusal: null };

/** Each print asked: its route and query. */
let asked: { route: string; params: Record<string, unknown> }[] = [];
/** What the print view answers next: by the query, an error, or a promise. */
let answer: (simplified: boolean) => unknown = () => printed('SINV-SG-0101');
let saved: string[] = [];
function mocks(document: Record<string, unknown>, order?: unknown) {
  const api = {
    view: async (
      _token: string,
      route: string,
      params: Record<string, unknown> = {}
    ) => {
      if (route.startsWith('print/')) {
        asked.push({ route, params });
        const out = await answer(params.simplified === 'true');
        if (out instanceof Error) throw out;
        return out;
      }
      if (route.startsWith('order/')) return { order };
      return { document, approvals: [], batches: [] };
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api,
      token: () => OWNER_TOKEN,
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
    'lib/download': {
      downloadBytes: (_b: Uint8Array, fileName: string) =>
        void saved.push(fileName),
      downloadText() {},
    },
  };
}
/** A document's page, mounted with its view's answer. */
async function docPage(
  name: string,
  opts: {
    status?: string;
    offer?: Offer;
    schemaName?: string;
    returnAgainst?: string;
  } = {}
) {
  saved = [];
  asked = [];
  const schemaName = opts.schemaName ?? 'SalesInvoice';
  return mountPage(DOC_PAGE, {
    route: `/doc/${schemaName}/${name}`,
    props: { schemaName, name },
    mocks: mocks({
      schemaName,
      name,
      status: opts.status ?? 'Unpaid',
      party: PARTY,
      items: [],
      ...(opts.returnAgainst
        ? { isReturn: true, returnAgainst: opts.returnAgainst }
        : {}),
      ...(opts.offer === undefined ? {} : { simplifiedTaxInvoice: opts.offer }),
    }),
  });
}
type Page = Awaited<ReturnType<typeof docPage>>;
/** The print buttons as drawn: label, variant, and their one row. */
function buttonsOf(page: Page) {
  const ids = ['print-send', 'print-simplified'];
  const nodes = ids.map((id) => page.one(id)).filter(Boolean) as TestNode[];
  const row = nodes[0]?.parent ?? null;
  return {
    labels: nodes.map(flat),
    variants: nodes.map((n) => n.props['data-variant']),
    oneRow:
      nodes.every((n) => n.parent === row) &&
      String(row?.props.class ?? '')
        .split(/\s+/)
        .filter((c) => ['flex', 'flex-wrap', 'gap-2'].includes(c)).length === 3,
  };
}
/** The lacks as shown: the lead, the items, the way-out line. */
function listOf(page: Page) {
  const box = page.one('print-lacks');
  if (!box) return null;
  return {
    lead: flat(allNodes(box).find((n) => n.tag === 'p')),
    items: page.byTest('print-lack').map(flat),
    wayOut: page.one('print-way-out') ? page.text('print-way-out') : null,
  };
}

test('issue 120 SG6b-2 1: both buttons in one row where the view offers the simplified print; one, with today’s label, everywhere else', async (t) => {
  signedIn('owner', 'en');
  const both = await docPage('SINV-SG-0101', { offer: OFFERED });
  try {
    t.deepEqual(
      buttonsOf(both),
      {
        labels: [WORDS.en.full, WORDS.en.simplified],
        variants: ['outline', 'outline'],
        oneRow: true,
      },
      'a posted invoice the view offers it on: the outline full print, named, then the simplified one, outline too (task ga1, Product/UX SG6b-2 S3), in one flex flex-wrap gap-2 row'
    );
    t.notOk(
      both.one('print-simplified')?.props.disabled,
      'the second is shown and enabled, never disabled in its place'
    );
  } finally {
    both.unmount();
  }
  const cases: [string, Parameters<typeof docPage>[1], string[]][] = [
    [
      'offered false (print_document would refuse it)',
      { offer: { offered: false, refusal: 'SG_SIMPLIFIED_OVER_LIMIT' } },
      [WORDS.en.send],
    ],
    [
      'no simplifiedTaxInvoice in the view (another country, an older server)',
      {},
      [WORDS.en.send],
    ],
    [
      'a draft, even if a view said offered',
      { status: 'Draft', offer: OFFERED },
      [DRAFT_EN],
    ],
    [
      'a credit note, even if a view said offered',
      { offer: OFFERED, returnAgainst: 'SINV-SG-0100' },
      [WORDS.en.send],
    ],
    [
      'a purchase invoice, even if a view said offered',
      { offer: OFFERED, schemaName: 'PurchaseInvoice' },
      [WORDS.en.send],
    ],
  ];
  for (const [what, opts, labels] of cases) {
    const page = await docPage('SINV-SG-0102', opts);
    try {
      t.deepEqual(
        [buttonsOf(page).labels, page.one('print-simplified')],
        [labels, null],
        `${what}: one button, its label as today; no simplified print`
      );
    } finally {
      page.unmount();
    }
  }
  signedIn('viewer', 'en');
  const viewer = await docPage('SINV-SG-0103', { offer: OFFERED });
  try {
    t.deepEqual(
      [viewer.one('print-send'), viewer.one('print-simplified')],
      [null, null],
      'a viewer: no print at all'
    );
  } finally {
    viewer.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 2: the two labels in en, vi and pl', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signedIn('owner', lang);
    const page = await docPage('SINV-SG-0104', { offer: OFFERED });
    try {
      t.deepEqual(
        buttonsOf(page).labels,
        [WORDS[lang].full, WORDS[lang].simplified],
        `${lang}: “${WORDS[lang].full}” and “${WORDS[lang].simplified}”`
      );
    } finally {
      page.unmount();
    }
  }
  signedIn('owner', 'pl');
  const one = await docPage('SINV-SG-0104', {});
  try {
    t.deepEqual(
      buttonsOf(one).labels,
      [WORDS.pl.send],
      'pl, not offered: today’s label'
    );
  } finally {
    one.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 3: an order’s page never gets the simplified print', async (t) => {
  signedIn('owner', 'en');
  const order = {
    schemaName: 'SalesOrder',
    name: 'SO-SG-0001',
    party: PARTY,
    date: '2026-06-01',
    expectedDate: null,
    status: 'confirmed',
    statusReason: null,
    currency: 'SGD',
    exchangeRate: null,
    quote: null,
    terms: null,
    paymentTermDays: null,
    lines: [],
    netTotal: '100.00',
    taxes: [],
    grandTotal: '109.00',
    progress: { lines: [], state: 'toBill', toDeliver: false, toBill: true },
    documents: [],
    // As if a view said so: the order's page doesn't read it.
    simplifiedTaxInvoice: OFFERED,
  };
  saved = [];
  asked = [];
  const page = await mountPage(ORDER_PAGE, {
    route: '/order/SO-SG-0001',
    props: { name: 'SO-SG-0001' },
    mocks: mocks({}, order),
  });
  try {
    t.deepEqual(
      [page.byTest('print-send').length, page.one('print-simplified')],
      [1, null],
      'the order’s one Print, and no simplified print'
    );
    t.equal(page.text('print-send'), WORDS.en.send, 'its label as today');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 4: the simplified print: asked with simplified=true, saved as -simplified.pdf, its own lead and lacks, no way-out line', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signedIn('owner', lang);
    answer = (simplified) =>
      simplified
        ? printed('SINV-SG-0105', [COMPANY], true)
        : printed('SINV-SG-0105', [COMPANY, CUSTOMER]);
    const page = await docPage('SINV-SG-0105', { offer: OFFERED });
    try {
      await page.click('print-simplified');
      t.deepEqual(
        [asked, saved],
        [
          [
            {
              route: 'print/SalesInvoice/SINV-SG-0105',
              params: { simplified: 'true' },
            },
          ],
          ['SINV-SG-0105-simplified.pdf'],
        ],
        `${lang}: one print, asked with simplified=true; saved under the simplified paper’s name`
      );
      t.deepEqual(
        listOf(page),
        {
          lead: WORDS[lang].leadSimplified,
          items: [WORDS[lang].company],
          wayOut: null,
        },
        `${lang}: the simplified paper’s lead, its one lack (the company’s address), no way-out line`
      );
      t.ok(
        page.text('print-done').includes('SINV-SG-0105-simplified.pdf'),
        `${lang}: the done line names the simplified paper`
      );
    } finally {
      page.unmount();
    }
  }
  // The full print after it: its own paper, its own lacks.
  signedIn('owner', 'en');
  const page = await docPage('SINV-SG-0105', { offer: OFFERED });
  try {
    await page.click('print-simplified');
    await page.click('print-send');
    t.deepEqual(
      [asked.map((a) => a.params), saved, listOf(page)],
      [
        [{ simplified: 'true' }, {}],
        ['SINV-SG-0105-simplified.pdf', 'SINV-SG-0105.pdf'],
        {
          lead: WORDS.en.lead,
          items: [WORDS.en.company, WORDS.en.party],
          wayOut: null,
        },
      ],
      'then the full print: no simplified in its query, the full paper’s name, its lead and its two lacks, the customer’s address among them'
    );
    t.equal(
      page.text('print-done'),
      'Saved SINV-SG-0105.pdf (1 page). Nothing is kept on the server.',
      'its done line'
    );
    // A posted invoice that keeps its addresses: the simplified paper's
    // fixed company address in its own words.
    answer = () => printed('SINV-SG-0105', [COMPANY_FIXED], true);
    await page.click('print-simplified');
    t.deepEqual(
      listOf(page),
      {
        lead: WORDS.en.leadSimplified,
        items: [COMPANY_FIXED_EN],
        wayOut: null,
      },
      'the simplified paper, its company address fixed: the item’s fixed words'
    );
    t.notOk(
      page
        .byTest('print-lack')
        .some((n) => flat(n).includes('not needed on a simplified')),
      'no item says “(not needed on a simplified tax invoice)”'
    );
    answer = () => printed('SINV-SG-0105', [], true);
    await page.click('print-simplified');
    t.deepEqual(
      [page.one('print-lacks'), page.text('print-done') !== ''],
      [null, true],
      'a simplified paper lacking nothing: done, and no list'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 5: the full print’s way-out line: offered, and every lack listed the customer’s address', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signedIn('owner', lang);
    answer = () => printed('SINV-SG-0106', [CUSTOMER]);
    const page = await docPage('SINV-SG-0106', { offer: OFFERED });
    try {
      await page.click('print-send');
      t.deepEqual(
        [listOf(page), page.before('print-lack', 'print-way-out')],
        [
          {
            lead: WORDS[lang].lead,
            items: [WORDS[lang].party],
            wayOut: WORDS[lang].wayOut,
          },
          true,
        ],
        `${lang}: only the customer’s address lacking: the list, then the way out to the second button`
      );
      t.equal(
        page.byTest('print-way-out').length +
          page.byTest('print-send').length +
          page.byTest('print-simplified').length,
        3,
        `${lang}: one way-out line, and still two buttons (no third)`
      );
    } finally {
      page.unmount();
    }
  }
  signedIn('owner', 'en');
  const cases: [string, Offer, SgTaxInvoiceLack[], string | null][] = [
    [
      'the customer’s address kept as posted (fixed): still only the customer’s address',
      OFFERED,
      [CUSTOMER_FIXED],
      WORDS.en.wayOut,
    ],
    ['the company’s address lacking too', OFFERED, [COMPANY, CUSTOMER], null],
    ['only the company’s address', OFFERED, [COMPANY], null],
    [
      'an uncoded line too',
      OFFERED,
      [CUSTOMER, lack('SG_TAX_INVOICE_UNCODED_LINES', { lines: [2] })],
      null,
    ],
    [
      'the GST worked out before the discount too',
      OFFERED,
      [CUSTOMER, lack('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT')],
      null,
    ],
    [
      'the simplified print not offered',
      { offered: false, refusal: 'SG_SIMPLIFIED_NOT_STANDARD_RATED' },
      [CUSTOMER],
      null,
    ],
    ['no answer from the view', undefined, [CUSTOMER], null],
  ];
  for (const [what, offer, warnings, wayOut] of cases) {
    answer = () => printed('SINV-SG-0107', warnings);
    const page = await docPage('SINV-SG-0107', { offer });
    try {
      await page.click('print-send');
      t.equal(
        listOf(page)?.wayOut ?? null,
        wayOut,
        `${what}: ${wayOut ? 'the way-out line' : 'no way-out line'}`
      );
    } finally {
      page.unmount();
    }
  }
  // A fixed customer's address: its own words, then the way out.
  answer = () => printed('SINV-SG-0108', [CUSTOMER_FIXED]);
  const fixed = await docPage('SINV-SG-0108', { offer: OFFERED });
  try {
    await fixed.click('print-send');
    t.deepEqual(
      listOf(fixed)?.items,
      [PARTY_FIXED_EN],
      'the fixed item in its own words, unchanged'
    );
    // A new print clears the way-out line with the list.
    answer = () => printed('SINV-SG-0108', [COMPANY, CUSTOMER]);
    await fixed.click('print-send');
    t.equal(
      fixed.one('print-way-out'),
      null,
      'printed again with the company’s address lacking too: the way out gone'
    );
  } finally {
    fixed.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 6: focus returns to the button that printed, once it is enabled again; the done line is still a status', async (t) => {
  signedIn('owner', 'en');
  const page = await docPage('SINV-SG-0109', { offer: OFFERED });
  /** Fire a button's click with a currentTarget that records its focus. */
  const press = async (id: string) => {
    const seen: { focused: boolean; disabledThen: unknown } = {
      focused: false,
      disabledThen: null,
    };
    const click = page.one(id)!.props.onClick as (e: unknown) => unknown;
    await click({
      preventDefault() {},
      currentTarget: {
        focus: () => {
          seen.focused = true;
          seen.disabledThen = page.one(id)!.props.disabled;
        },
      },
    });
    await settle();
    return seen;
  };
  try {
    answer = () => printed('SINV-SG-0109', [CUSTOMER]);
    t.deepEqual(
      await press('print-send'),
      { focused: true, disabledThen: false },
      'the full print: focus back on it, enabled again'
    );
    t.equal(
      page.one('print-done')?.props.role,
      'status',
      'its done line is a status, still read out'
    );
    answer = () => printed('SINV-SG-0109', [COMPANY], true);
    t.deepEqual(
      await press('print-simplified'),
      { focused: true, disabledThen: false },
      'the simplified print: focus back on it, enabled again'
    );
    t.equal(page.one('print-done')?.props.role, 'status', 'its done line too');
    answer = () => new ApiError(500, 'INTERNAL', 'synthetic failure');
    t.deepEqual(
      await press('print-simplified'),
      { focused: true, disabledThen: false },
      'a failed print: focus back on its button'
    );
    // While one prints, both wait: the other is disabled.
    let release: (v: unknown) => void = () => undefined;
    answer = () =>
      new Promise((r) => {
        release = r;
      });
    const click = page.one('print-send')!.props.onClick as (
      e: unknown
    ) => unknown;
    const running = click({ preventDefault() {} });
    await settle();
    t.deepEqual(
      [
        page.one('print-send')!.props['data-loading'],
        page.one('print-simplified')!.props.disabled,
      ],
      [true, true],
      'while the full print is on its way: it spins, the simplified one waits'
    );
    release(printed('SINV-SG-0109'));
    await running;
    await settle();
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG6b-2 7: every language has every key, the same placeholders (the four new ones among them)', (t) => {
  const en = LANGUAGES.find((l) => l.code === 'en')!;
  const plural = /\.(zero|one|two|few|many|other)$/;
  const ph = (s: string) =>
    [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))]
      .sort()
      .join(',');
  for (const lang of LANGUAGES) {
    const own = lang.messages as Record<string, string>;
    const ref = en.messages as Record<string, string>;
    t.deepEqual(
      Object.keys(ref).filter((k) => !plural.test(k) && !(k in own)),
      [],
      `${lang.code}: every key English has`
    );
    t.deepEqual(
      Object.keys(own).filter((k) => !plural.test(k) && !(k in ref)),
      [],
      `${lang.code}: no key English lacks`
    );
    t.deepEqual(
      Object.keys(ref).filter(
        (k) => !plural.test(k) && k in own && ph(own[k]) !== ph(ref[k])
      ),
      [],
      `${lang.code}: the same placeholders`
    );
    const mine = {
      'print.sgFull': WORDS[lang.code].full,
      'print.sgSimplified': WORDS[lang.code].simplified,
      'print.sgLacks.leadSimplified': WORDS[lang.code].leadSimplified,
      'print.sgLacks.simplifiedWayOut': WORDS[lang.code].wayOut,
    };
    t.deepEqual(
      Object.fromEntries(Object.keys(mine).map((k) => [k, own[k]])),
      mine,
      `${lang.code}: the four new keys, in the brief’s words`
    );
  }
  t.end();
});

test('issue 120 SG6b-2: teardown', (t) => {
  answer = () => printed('SINV-SG-0101');
  saved = [];
  asked = [];
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
