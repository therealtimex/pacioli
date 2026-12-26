/**
 * Task vp1 (issue 154): the tax and form pages, the round after ga4.
 *
 * - Vat's invoice list (50 lines a page) and the GST register (25, Product/UX
 *   vp1 S3-1), with the
 *   shared Pager and a count line; Vat's list is cards on a phone
 *   (`tbl-cards-wide`, a label on each cell but the first); the totals are
 *   the whole period's on every page; another kind or period is page 1
 *   again (Product/UX ga4 ask 1 S2-1, ask 4 S3-2).
 * - Vat's rate "none" in words (ask 1 S4-2).
 * - The GST register's problems list their invoices by number (ask 5 S4).
 * - StatutoryForms: a failed re-read of the list puts focus on Try again,
 *   and a Try again that reads it puts focus back in the date field (ask 3
 *   S3-1); the form table keeps the statements' 48 rem rule (ask 1 S4-1).
 *
 * The answers are ga4's synthetic fixtures (fixtures/view/ga4-*.json), with
 * their rows repeated to make a long period. No server.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate, translateCount } from '../src/lib/i18n';
import { invoiceCountWords } from '../src/lib/invoiceCount';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const fixture = (file: string): Any =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures/view', file), 'utf8')
  );
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
let before: Record<string, unknown> | null = null;
function signIn(country: 'Vietnam' | 'India') {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before = { ...session.session };
  }
  Object.assign(session.session, {
    role: 'approver',
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang: 'en',
    credential: 'owner',
    companyView: {
      country,
      currency: country === 'India' ? 'INR' : 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    company: { id: 'sample', name: 'Sample Tax Co.', currency: 'VND' },
  });
}

/** An API answering a view by its name; calls recorded. */
function stubApi(
  answer: (view: string, q: Record<string, unknown>) => unknown
) {
  const calls: [string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          // Issue 361: the notice's own read names no view.
          if (view) calls.push([view, q]);
          try {
            return Promise.resolve(answer(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
/** Where the page asked focus to go: [selector, from]. */
let focused: [string, string][] = [];
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async () => true,
    focusAfterIfStill: async (sel: string, from: string) => {
      focused.push([sel, from]);
      return true;
    },
  },
});

test('setup: the pages compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

/**
 * Vat's answer with `n` lines: ga4's first line repeated, numbered; the
 * last invoice at two rates when `twoRates` (one more line than invoices).
 */
function vatAnswer(n: number, twoRates: boolean) {
  const base = fixture('ga4-vat-sales.json').vatInvoices;
  const row = base.rows[0];
  const rows = Array.from({ length: n }, (_, i) => ({
    ...row,
    invoice: `SINV-${2001 + i}`,
    rate: i % 2 ? '10' : 'none',
  }));
  if (twoRates) rows[n - 1] = { ...rows[n - 2], rate: '10' };
  const invoices = new Set(rows.map((r) => r.invoice)).size;
  return {
    vatInvoices: {
      ...base,
      rows,
      byRate: [
        { rate: '10', invoices: 60, net: '700000', vat: '70000' },
        { rate: 'none', invoices: 60, net: '500000', vat: '0' },
      ],
      total: { invoices, net: '1200000', vat: '70000' },
    },
  };
}

test('task vp1: the count line: invoices, and the lines too when an invoice has two rates', (t) => {
  const tn = (k: string, c: number) => translateCount('en', k, c);
  t.deepEqual(
    [
      invoiceCountWords(175, 175, tn),
      invoiceCountWords(180, 175, tn),
      invoiceCountWords(1, 1, tn),
    ],
    ['175 invoices', '180 lines, 175 invoices', '1 invoice'],
    'one invoice a line: the invoices; otherwise both'
  );
  t.deepEqual(
    ['vi', 'pl'].map((l) =>
      invoiceCountWords(180, 175, (k, c) => translateCount(l as 'vi', k, c))
    ),
    ['180 dòng, 175 hóa đơn', '180 pozycji, 175 faktur'],
    'vi and pl, each with its plural'
  );
  t.end();
});

test('task vp1: Vat: 50 lines a page with the count line, cards on a phone, the period’s totals on every page, "none" in words', async (t) => {
  signIn('Vietnam');
  const { api, calls } = stubApi(() => vatAnswer(120, true));
  const m = await mountPage(path.join(pages, 'Vat.vue'), {
    route: '/vat?from=2026-08-01&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    const ratesText = flat(m.one('vat-rates'));
    t.equal(m.byTest('vat-row').length, 50, 'page 1: 50 lines');
    t.equal(
      flat(m.one('pager-count')).replace(/\s*·\s*/, ' · '),
      `120 lines, 119 invoices · ${en('pager.shown', {
        first: '1',
        last: '50',
        total: '120',
      })}`,
      'the count line: lines and invoices, and the range'
    );
    t.ok(m.one('pager-next'), 'Next');
    t.ok(
      m.before('vat-rates', 'vat-rows') && m.before('vat-rows', 'pager'),
      'the totals above the list, the Pager under it'
    );
    // Cards on a phone, each cell named but the first. Task gp2: while the
    // content is under 52 rem (`tbl-cards-content`), not only below 640 px.
    const table = m.one('vat-rows')!;
    t.ok(
      String(table.props.class).split(' ').includes('tbl-cards-content'),
      'the list is cards while the content is under 52 rem'
    );
    const cells = allNodes(m.byTest('vat-row')[0]).filter(
      (n) => n.tag === 'td'
    );
    t.deepEqual(
      cells.map((c) => c.props['data-label'] ?? null),
      [
        null,
        en('vat.col.number'),
        en('ledger.col.date'),
        en('doc.col.party'),
        en('vat.col.taxId'),
        en('vat.col.rate'),
        en('vat.col.net'),
        en('vat.col.vat'),
      ],
      'a card: the invoice, then each cell with its label'
    );
    t.deepEqual(
      cells
        .filter((c) => String(c.props.class ?? '').includes('cell-none'))
        .map((c) => c.props['data-label']),
      [en('vat.col.number'), en('vat.col.taxId')],
      'no symbol or tax code: those cells are left out of the card'
    );
    // Product/UX ga4 ask 1 S4-2: the rate "none" in words.
    t.ok(
      ratesText.includes(en('vat.rate.none')) &&
        !/(^|\s)none(\s|$)/.test(ratesText),
      'the by-rate table: "No VAT rate", never "none"'
    );
    t.equal(
      flat(cells[5]),
      en('vat.rate.none'),
      'a line with no VAT template: "No VAT rate"'
    );
    t.equal(
      flat(allNodes(m.byTest('vat-row')[1]).filter((n) => n.tag === 'td')[5]),
      '10%',
      'a number: a percentage'
    );

    // Page 2, then 3: the period's totals the same on every page.
    await m.router.replace({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    t.deepEqual(
      [
        m.byTest('vat-row').length,
        flat(m.one('vat-row')!).includes('SINV-2051'),
        flat(m.one('vat-rates')),
        calls.length,
      ],
      [50, true, ratesText, 1],
      'page 2: lines 51–100, the same totals, nothing read again'
    );
    await m.router.replace({ query: { ...m.route().query, page: '3' } });
    await settle(10);
    t.equal(m.byTest('vat-row').length, 20, 'page 3: the last 20 lines');

    // Another period: page 1 again (read again). Task gp2: PeriodPicker
    // drops `page`, so the period is typed in its From.
    const from = allNodes(m.root).find((n) => n.props['data-test'] === 'from');
    (from!.props.onInput as (e: unknown) => void)({
      target: { value: '2026-09-01' },
    });
    await settle(10);
    t.deepEqual(
      [m.route().query.page, calls.length, m.byTest('vat-row').length],
      [undefined, 2, 50],
      'a new period: page 1, read again'
    );

    // Another kind: page 1 again.
    await m.router.replace({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.clickWhere('id', 'vat-kind-purchase');
    await settle(10);
    t.deepEqual(
      [m.route().query.kind, m.route().query.page],
      ['purchase', undefined],
      'Purchases: page 1'
    );
  } finally {
    m.unmount();
  }

  // One line an invoice, a short period: the invoices only, no buttons.
  const short = stubApi(() => vatAnswer(12, false));
  const s = await mountPage(path.join(pages, 'Vat.vue'), {
    route: '/vat?from=2026-10-01&to=2026-10-31',
    mocks: mocks(short.api),
  });
  try {
    await settle(10);
    t.deepEqual(
      [flat(s.one('pager-count')), !!s.one('pager-nav')],
      ['12 invoices', false],
      'one page: the count, no range or buttons'
    );
  } finally {
    s.unmount();
  }
});

/** The GST register with `n` lines, ga4's lines repeated and numbered. */
function gstAnswer(n: number) {
  const base = fixture('ga4-gst-sales.json').gstRegister;
  const rows = Array.from({ length: n }, (_, i) => ({
    ...base.rows[i % base.rows.length],
    invoice: `SINV-${1001 + i}`,
  }));
  const issue = (invoice: string) => ({
    invoice,
    code: 'PLACE_OF_SUPPLY_UNKNOWN',
    message: `${invoice}: the place of supply is not known.`,
  });
  return {
    gstRegister: {
      ...base,
      rows,
      total: { ...base.total, invoices: n },
      // The register's order (date, then line), not the number's.
      issues: [
        base.issues[0],
        issue('SINV-1013'),
        issue('SINV-1100'),
        issue('SINV-1002'),
        issue('SINV-1013'),
        issue('SINV-1036'),
      ],
    },
  };
}

test('task vp1: the GST register: 25 lines a page, a blank figure left out of its card, the period’s total row on every page; each problem’s invoices by number', async (t) => {
  signIn('India');
  const { api } = stubApi(() => gstAnswer(70));
  const m = await mountPage(path.join(pages, 'GstRegister.vue'), {
    route: '/gst?from=2026-10-01&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    t.equal(m.byTest('gst-row').length, 25, 'page 1: 25 lines');
    // Product/UX vp1 S3-2: a zero shown blank is left out of the card.
    const first = allNodes(m.byTest('gst-row')[0]).filter(
      (n) => n.tag === 'td'
    );
    const none = (label: string) =>
      String(
        first.find((c) => c.props['data-label'] === label)?.props.class ?? ''
      ).includes('cell-none');
    t.deepEqual(
      [none('IGST'), none('CGST'), none('SGST'), none(en('gst.col.cess'))],
      [true, false, false, true],
      'IGST 0 and cess 0: out of the card; CGST and SGST shown'
    );
    t.notOk(
      allNodes(m.one('gst-total')!).some((n) =>
        String(n.props.class ?? '').includes('cell-none')
      ),
      'the total row keeps every figure'
    );
    t.ok(
      flat(m.one('pager-count')).startsWith('70 invoices'),
      `the count line: "${flat(m.one('pager-count'))}"`
    );
    const total = flat(m.one('gst-total'));
    t.ok(m.before('gst-table', 'pager'), 'the Pager under the register');
    t.deepEqual(
      m
        .byTest('gst-issue')
        .filter((n) => n.props['data-code'] === 'PLACE_OF_SUPPLY_UNKNOWN')
        .map((n) =>
          allNodes(n)
            .filter((x) => x.props['data-test'] === 'gst-issue-invoice')
            .map((x) => flat(x))
        ),
      [['SINV-1002', 'SINV-1013', 'SINV-1036', 'SINV-1100']],
      'Product/UX ga4 ask 5 S4: by number, each once'
    );
    await m.router.replace({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    t.deepEqual(
      [
        m.byTest('gst-row').length,
        m.byTest('gst-row')[0]?.props['data-invoice'],
        flat(m.one('gst-total')),
      ],
      [25, 'SINV-1026', total],
      'page 2: lines 26–50, the same total row (the period’s)'
    );
    await m.clickWhere('id', 'gst-kind-purchase');
    await settle(10);
    t.deepEqual(
      [m.route().query.kind, m.route().query.page],
      ['purchase', undefined],
      'Purchases: page 1'
    );
  } finally {
    m.unmount();
  }
});

test('task vp1 (Product/UX ga4 ask 3 S3-1): StatutoryForms: a failed re-read puts focus on Try again; Try again puts it back in the date', async (t) => {
  signIn('Vietnam');
  let lists = 0;
  let failing = true;
  const { api } = stubApi((v) => {
    if (v === 'statutory-forms') {
      lists += 1;
      if (lists > 1 && failing)
        throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
      return fixture('ga4-forms.json');
    }
    return fixture('ga4-form-b01a.json');
  });
  focused = [];
  const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
    mocks: mocks(api),
  });
  const doc = (globalThis as Any).document;
  const hadActive = Object.getOwnPropertyDescriptor(doc, 'activeElement');
  try {
    await settle(12);
    // The owner types a new As at: focus is in the bar's date field.
    doc.activeElement = { id: 'form-date' };
    const date = allNodes(m.root).find(
      (n) => n.props['data-test'] === 'bar-date'
    );
    (date!.props.onInput as (e: unknown) => void)({
      target: { value: '2026-10-31' },
    });
    await settle(12);
    const retry = '[data-test="forms-list-state"] [data-test="state-retry"]';
    t.deepEqual(
      [lists, focused.map((f) => f[0])],
      [2, [retry]],
      'the re-read failed: focus to its Try again'
    );
    t.ok(
      allNodes(m.root).some(
        (n) =>
          n.props['data-test'] === 'forms-list-state' &&
          n.props['data-state'] === 'error'
      ),
      'the list’s block is the error'
    );
    // Try again reads it: focus back in the date field, not the title.
    failing = false;
    doc.activeElement = undefined;
    focused = [];
    await m.click('state-retry');
    await settle(12);
    t.deepEqual(
      focused.map((f) => f[0]),
      ['#form-date'],
      'Try again read the list: focus back in As at'
    );
    t.ok(m.one('form-choice'), 'the choice and the bar are back');
  } finally {
    if (hadActive) Object.defineProperty(doc, 'activeElement', hadActive);
    else delete doc.activeElement;
    m.unmount();
  }
});

test('task vp1 (Product/UX ga4 ask 1 S4-1): StatutoryForms: the form table keeps the statements’ 48 rem rule, its box hugs it', async (t) => {
  signIn('Vietnam');
  const { api } = stubApi((v) =>
    v === 'statutory-forms'
      ? fixture('ga4-forms.json')
      : fixture('ga4-form-b01a.json')
  );
  const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(12);
    t.ok(
      String(m.one('form-lines')?.props.class)
        .split(' ')
        .includes('form-lines'),
      'the table carries the rule’s class'
    );
    t.ok(
      String(m.one('form-panel')?.props.class).split(' ').includes('box-hug'),
      'its box hugs it from 640 px'
    );
  } finally {
    m.unmount();
  }
  const sfc = fs.readFileSync(path.join(pages, 'StatutoryForms.vue'), 'utf8');
  t.ok(
    /\.form-lines:not\(:has\(tr > :nth-child\(8\)\)\)\s*\{\s*max-width: 48rem;\s*\}/.test(
      sfc
    ),
    'up to four figure columns (7 cells): at most 48 rem; more keep their width'
  );
  t.end();
});

test('teardown: the session as it was', (t) => {
  if (session && before) Object.assign(session.session, before);
  t.end();
});
