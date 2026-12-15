/**
 * Task gp2 (issue 155): G3's shared files, round 2 (the vp1 and ga4
 * follow-ups).
 *
 * 1. Vat's invoice list is cards while the content is under 52 rem
 *    (`tbl-cards-content`), its box hugging from there (Product/UX vp1
 *    S3-3).
 * 2. PeriodPicker drops `page` itself, in the same navigation, so a page's
 *    period watcher no longer drops it on Back too (Product/UX vp1 S4-1).
 *    Only a new page moves focus to the list (useListPage). The ledger and
 *    the party statement keep their own watchers this round (follow-up);
 *    the pages with no `page` (GstF5Return, Household) see no difference.
 * 3. StateBlock's polite line says "Didn't load" in the error state, never
 *    "Loaded": one page per template that has StateBlock.
 * 4. StatutoryForms: no CSV or Save as PDF while the list is in error.
 * 5. A statutory form with four figure columns is cards up to 767 px
 *    (`tbl-cards-md`), its `box-hug` box hugging from 768.
 *
 * Synthetic answers only (ga4's and ga3's fixtures, numbered). No server.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const root = path.resolve(__dirname, '..', '..');
const pages = path.resolve(__dirname, '../src/pages');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const fixture = (file: string): Any =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures/view', file), 'utf8')
  );
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const classes = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '').split(/\s+/);

let session: typeof import('../src/lib/session') | null = null;
let before: Record<string, unknown> | null = null;
function signIn(country: 'Vietnam' | 'India', lang = 'en') {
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
    lang,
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

/** An API answering a view by its name (a throw is a failed read). */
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
          calls.push([view, q]);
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
    focusAfterIfStill: async () => true,
  },
});
const busy = () => new ApiError(503, 'UNAVAILABLE', 'The server is busy.');

/**
 * The selectors the page asked the document for: useListPage's move to the
 * list asks for the list (`#vat-list`), and nothing else here does.
 */
function watchQueries(): { asked: string[]; restore: () => void } {
  const doc = (globalThis as Any).document;
  const was = doc.querySelector;
  const asked: string[] = [];
  doc.querySelector = (sel: string) => {
    asked.push(sel);
    return null;
  };
  return { asked, restore: () => (doc.querySelector = was) };
}

/** Type a whole date into the PeriodPicker's From (or To). */
function typeDate(m: { root: TestNode }, which: 'from' | 'to', v: string) {
  const field = allNodes(m.root).find((n) => n.props['data-test'] === which);
  if (!field || typeof field.props.onInput !== 'function')
    throw new Error(`no ${which} field`);
  (field.props.onInput as (e: unknown) => void)({ target: { value: v } });
}

test('setup: the pages compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

/** Vat's answer with `n` lines, numbered from SINV-2001. */
function vatAnswer(n: number) {
  const base = fixture('ga4-vat-sales.json').vatInvoices;
  const rows = Array.from({ length: n }, (_, i) => ({
    ...base.rows[0],
    invoice: `SINV-${2001 + i}`,
  }));
  return {
    vatInvoices: {
      ...base,
      rows,
      total: { ...base.total, invoices: n },
    },
  };
}

test('task gp2 item 1: Vat’s list is cards while the content is under 52 rem, its box hugging from there', async (t) => {
  signIn('Vietnam');
  const { api } = stubApi(() => vatAnswer(3));
  const m = await mountPage(path.join(pages, 'Vat.vue'), {
    route: '/vat?from=2026-08-01&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    const table = classes(m.one('vat-rows'));
    t.ok(
      table.includes('tbl-cards-content') && !table.includes('tbl-cards-wide'),
      'the list: tbl-cards-content (the general ledger’s), not cards below 640 only'
    );
    const box = allNodes(m.root).find((n) => n.props.id === 'vat-list');
    t.ok(
      classes(box).includes('box-hug-content') &&
        !classes(box).includes('box-hug'),
      'its box hugs from 52 rem of content, where it is a table'
    );
    // Each cell but the first still named for its card.
    const cells = allNodes(m.byTest('vat-row')[0]).filter(
      (n) => n.tag === 'td'
    );
    t.deepEqual(
      cells.map((c) => !!c.props['data-label']),
      [false, true, true, true, true, true, true, true],
      'a card: the invoice, then each cell labelled'
    );
  } finally {
    m.unmount();
  }
  const css = read('ui/src/styles.css');
  t.ok(
    /@container content \(max-width: 831px\)\s*\{\s*\.tbl-cards-content thead/.test(
      css
    ) &&
      /@container content \(min-width: 832px\)\s*\{\s*\.box-hug-content \{/.test(
        css
      ),
    'the class and its hug: cards under 832 px of content, a hugged table from 832'
  );
  t.ok(
    /\*\*The VAT invoice list\*\* \(Vat\) is cards while the content is under 52 rem too \(`tbl-cards-content`/.test(
      read('docs/design.md')
    ),
    'docs/design.md says so'
  );
  t.end();
});

test('task gp2 item 2: Vat: a new period is page 1 in one navigation, focus stays in From; Back keeps its page; only Next moves focus', async (t) => {
  signIn('Vietnam');
  const { api, calls } = stubApi(() => vatAnswer(130));
  const q = watchQueries();
  const m = await mountPage(path.join(pages, 'Vat.vue'), {
    route: '/vat?from=2026-08-01&to=2026-11-30',
    mocks: mocks(api),
  });
  let navs = 0;
  const stop = m.router.afterEach(() => void (navs += 1));
  try {
    await settle(10);
    // Next, twice (the Pager's links push): each moves focus to the list.
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    t.ok(q.asked.includes('#vat-list'), 'Next: focus goes to the list');
    await m.router.push({ query: { ...m.route().query, page: '3' } });
    await settle(10);
    t.equal(m.byTest('vat-row').length, 30, 'page 3: the last 30 lines');

    // A new From, typed: page 1 of the new period, in one navigation.
    q.asked.length = 0;
    navs = 0;
    const reads = calls.length;
    typeDate(m, 'from', '2026-09-01');
    await settle(10);
    t.deepEqual(
      [m.route().query.from, m.route().query.page, navs],
      ['2026-09-01', undefined, 1],
      'PeriodPicker: the new period without `page`, one navigation'
    );
    t.deepEqual(
      [calls.length - reads, m.byTest('vat-row').length],
      [1, 50],
      'read again: page 1'
    );
    t.notOk(
      q.asked.includes('#vat-list'),
      'focus is not moved to the list: it stays in the date typed'
    );

    // Back: the address before the period change, with its page.
    navs = 0;
    m.router.back();
    await settle(12);
    t.deepEqual(
      [m.route().query.from, m.route().query.page, navs],
      ['2026-08-01', '2', 1],
      'Back: the old period at the page of that address (page 2), not page 1; no second navigation'
    );
    t.ok(flat(m.one('vat-row')).includes('SINV-2051'), 'its lines: 51 onwards');
    t.notOk(q.asked.includes('#vat-list'), 'Back moves no focus');

    // Another kind still starts at page 1, focus on its tab.
    q.asked.length = 0;
    await m.clickWhere('id', 'vat-kind-purchase');
    await settle(10);
    t.deepEqual(
      [m.route().query.kind, m.route().query.page],
      ['purchase', undefined],
      'Purchases: page 1'
    );
    t.notOk(q.asked.includes('#vat-list'), 'focus stays on the tab');
  } finally {
    stop();
    q.restore();
    m.unmount();
  }
  t.notOk(
    /watch\(period,/.test(read('ui/src/pages/Vat.vue')),
    'the page’s own period watcher is gone'
  );
  t.end();
});

/** The GST register's answer with `n` lines, from ga4's sales register. */
function gstAnswer(n: number) {
  const base = fixture('ga4-gst-sales.json');
  const reg = base.gstRegister ?? base;
  const rows = Array.from({ length: n }, (_, i) => ({
    ...reg.rows[0],
    invoice: `SINV-${1001 + i}`,
  }));
  const out = { ...reg, rows, issues: [] };
  return base.gstRegister ? { ...base, gstRegister: out } : out;
}

test('task gp2 item 2: the GST register: a new period is page 1 in one navigation; Back keeps its page', async (t) => {
  signIn('India');
  const { api } = stubApi(() => gstAnswer(70));
  const m = await mountPage(path.join(pages, 'GstRegister.vue'), {
    route: '/gst?from=2026-10-01&to=2026-11-30',
    mocks: mocks(api),
  });
  let navs = 0;
  const stop = m.router.afterEach(() => void (navs += 1));
  try {
    await settle(10);
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.router.push({ query: { ...m.route().query, page: '3' } });
    await settle(10);
    navs = 0;
    typeDate(m, 'to', '2026-10-31');
    await settle(10);
    t.deepEqual(
      [m.route().query.to, m.route().query.page, navs],
      ['2026-10-31', undefined, 1],
      'a new To: page 1, one navigation'
    );
    navs = 0;
    m.router.back();
    await settle(12);
    t.deepEqual(
      [m.route().query.to, m.route().query.page, navs],
      ['2026-11-30', '2', 1],
      'Back: the old period at page 2, not page 1'
    );
  } finally {
    stop();
    m.unmount();
  }
  const src = read('ui/src/pages/GstRegister.vue');
  t.ok(
    !/watch\(period,/.test(src) && /Showing 1–25"\)/.test(src),
    'its period watcher is gone; its header says "Showing 1–25"'
  );
  t.end();
});

test('task gp2 item 2: the other PeriodPicker users: the ledger and the party statement drop `page` only for their own controls (task gp3); no `page` on GstF5Return and Household', (t) => {
  const picker = read('ui/src/components/PeriodPicker.vue');
  t.ok(
    /query: withoutPage\(\{ \.\.\.route\.query, from: from\.value, to: to\.value \}\)/.test(
      picker
    ),
    'PeriodPicker sets the period without `page`'
  );
  // Task gp3 (gp2 follow-up 1): the two watchers no longer drop `page` on
  // a period change, only on another account or filter, party or side
  // (their behaviour: testG3SharedFixesGp3).
  t.ok(
    /if \(route\.query\.page && \(a !== aBefore \|\| f !== fBefore\)\)\s*void router\.replace\(\{ query: withoutPage\(route\.query\) \}\);/.test(
      read('ui/src/pages/Ledger.vue')
    ),
    'the ledger: its watcher drops `page` on another account or filter, not on a period change (task gp3)'
  );
  t.ok(
    /if \(route\.query\.page && \(p !== pBefore \|\| s !== sBefore\)\)\s*void router\.replace\(\{ query: withoutPage\(route\.query\) \}\);/.test(
      read('ui/src/pages/PartyStatement.vue')
    ),
    'the party statement: its watcher drops `page` on another party or side, not on a period change (task gp3)'
  );
  for (const f of ['GstF5Return.vue', 'Household.vue']) {
    const src = read(`ui/src/pages/${f}`);
    t.ok(
      /PeriodPicker/.test(src) &&
        !/useListPage|query\.page|<Pager|withoutPage/.test(src),
      `${f}: a PeriodPicker and no \`page\` in its address: dropping it changes nothing`
    );
  }
  t.end();
});

test('task gp2 item 2: useListPage moves focus only when `page` alone changed', (t) => {
  const src = read('ui/src/lib/listPage.ts');
  t.ok(
    /\(\) => \[route\.query\.page, otherKeys\(route\.query\)\] as const,\s*\(\[now, rest\], \[before, restBefore\]\) => \{[\s\S]*?if \(rest !== restBefore\) return;/.test(
      src
    ),
    'anything else in the address changed: no move (a search, tab, filter, period, Back)'
  );
  t.ok(
    /A new period starts a paged list at page 1\*\* \(task gp2\): PeriodPicker drops `\?page=`/.test(
      read('docs/design.md')
    ),
    'docs/design.md says so'
  );
  t.end();
});

test('task gp2 item 3: StateBlock says "Didn’t load" when a page fails, one page per template (List, Document, Report), en/vi/pl', async (t) => {
  const words = {
    en: 'Didn’t load',
    vi: 'Không tải được',
    pl: 'Nie wczytano',
  } as const;
  const cases = [
    ['List', 'Quotes.vue', '/quotes'],
    ['Document', 'DocumentPage.vue', '/doc/SalesInvoice/SINV-1001'],
    ['Report', 'Vat.vue', '/vat?from=2026-08-01&to=2026-11-30'],
  ] as const;
  for (const [template, file, route] of cases)
    for (const lang of ['en', 'vi', 'pl'] as const) {
      signIn('Vietnam', lang);
      const { api } = stubApi(() => {
        throw busy();
      });
      const m = await mountPage(path.join(pages, file), {
        route,
        mocks: mocks(api),
      });
      try {
        await settle(12);
        const blocks = allNodes(m.root).filter(
          (n) => n.props.class === 'ui-state'
        );
        const failed = blocks.filter((n) => n.props['data-state'] === 'error');
        const said = failed.map((b) =>
          flat(
            allNodes(b).find((n) => n.props['data-test'] === 'state-announce')
          )
        );
        t.ok(
          failed.length > 0 && said.every((s) => s === words[lang]),
          `${template} (${file}), ${lang}: "${words[lang]}" (${JSON.stringify(
            said
          )})`
        );
      } finally {
        m.unmount();
      }
    }
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) => translate(l, 'state.notLoaded')),
    [words.en, words.vi, words.pl],
    'the words, in each language'
  );
  t.end();
});

test('task gp2 item 4: StatutoryForms: no CSV or Save as PDF while the list is in error; back after Try again', async (t) => {
  signIn('Vietnam');
  let lists = 0;
  let failing = true;
  const { api } = stubApi((v) => {
    if (v === 'statutory-forms') {
      lists += 1;
      if (lists > 1 && failing) throw busy();
      return fixture('ga4-forms.json');
    }
    return fixture('ga4-form-b01a.json');
  });
  const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(12);
    t.deepEqual(
      [!!m.one('csv'), !!m.one('form-pdf')],
      [true, true],
      'a form on screen: Download CSV and Save as PDF'
    );
    const date = allNodes(m.root).find(
      (n) => n.props['data-test'] === 'bar-date'
    );
    (date!.props.onInput as (e: unknown) => void)({
      target: { value: '2026-10-31' },
    });
    await settle(12);
    t.ok(
      allNodes(m.root).some(
        (n) =>
          n.props['data-test'] === 'forms-list-state' &&
          n.props['data-state'] === 'error'
      ),
      'the re-read failed: the list’s block is the error'
    );
    t.deepEqual(
      [!!m.one('csv'), !!m.one('form-pdf')],
      [false, false],
      'no form on screen: neither offered'
    );
    failing = false;
    await m.click('state-retry');
    await settle(12);
    t.deepEqual(
      [!!m.one('csv'), !!m.one('form-pdf')],
      [true, true],
      'Try again read it: both back'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('task gp2 item 5: a form with four figure columns is cards up to 767 px; two keep cards below 640; its box hugs from 768', async (t) => {
  signIn('Vietnam');
  const two = fixture('ga4-form-b01a.json');
  const four = JSON.parse(JSON.stringify(two));
  four.statutoryForm.columns = [
    ...two.statutoryForm.columns,
    {
      key: 'q3',
      label: { local: 'Quý 3', en: 'Quarter 3' },
      date: '2026-09-30',
    },
    {
      key: 'q2',
      label: { local: 'Quý 2', en: 'Quarter 2' },
      date: '2026-06-30',
    },
  ];
  for (const [form, answer, md] of [
    ['two figures', two, false],
    ['four figures', four, true],
  ] as const) {
    const { api } = stubApi((v) =>
      v === 'statutory-forms' ? fixture('ga4-forms.json') : answer
    );
    const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
      mocks: mocks(api),
    });
    try {
      await settle(12);
      const table = classes(m.one('form-lines'));
      t.deepEqual(
        [
          table.includes('tbl-cards-wide'),
          table.includes('tbl-cards-md'),
          classes(m.one('form-panel')).includes('box-hug'),
        ],
        [true, md, true],
        `${form}: cards below 640${
          md ? ' and up to 767 px' : ' only'
        }; its box hugs`
      );
    } finally {
      m.unmount();
    }
  }
  t.ok(
    /@media \(min-width: 640px\) and \(max-width: 767px\) \{\s*\.box-hug:has\(\.tbl-cards-md\) \{\s*width: auto;\s*\}\s*\}/.test(
      read('ui/src/styles.css')
    ),
    'styles.css: a box-hug box around tbl-cards-md cards takes the page’s width below 768'
  );
  t.ok(
    /A `box-hug-content` or `box-hug` box around a table that is cards up to 767 px \(`tbl-cards-md`: a party's statement and its ageing; a statutory form with four figure columns/.test(
      read('docs/design.md')
    ),
    'docs/design.md says so'
  );
  t.end();
});

test('teardown: the session as it was', (t) => {
  if (session && before) Object.assign(session.session, before);
  t.end();
});
