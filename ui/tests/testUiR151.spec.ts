/**
 * ui r151 (lead handoff team-4336adb5a588c0e5da39a647): r149's follow-ups.
 * - Item 1 (Product/UX S3, from r149): Statutory forms' links to the
 *   accounting books carry the period, so a household's earlier TT133
 *   books aren't lost to the fiscal year's (fail-first).
 * - Item 2 (Product/UX S4): Books says until when the earlier type's books
 *   read, with a link that sets that period, as Statutory forms does.
 * - Item 5: after either earlier-type link, focus goes to the form choice
 *   (Statutory forms) or the first book (Books).
 * Synthetic only (rule 9): r149's fixtures.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const R149 = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/r149Views.json'), 'utf8')
);

let shared: typeof import('../src/lib/session') | null = null;
/**
 * ui r149 (verifier-2 r107 S4-1): what ses() added to the process, so the
 * cleanup test takes back exactly that, and the next spec in the shard
 * (testOwnerPages76) finds neither this spec's store nor its session.
 */
const added = {
  navigator: false,
  window: false,
  localStorage: false,
  sessionStorage: false,
  lang: '',
};
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      added.navigator = true;
    }
    if (!g.window) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      added.window = true;
    }
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    added.localStorage = !g.window.localStorage;
    added.sessionStorage = !g.window.sessionStorage;
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    added.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-r149', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2027-01-01',
      fiscalYearEnd: '2027-12-31',
      organizationType,
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
/** A day as the page shows it: Polish writes dd.mm.yyyy (t's own dates). */
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const fillIn = (w: string | undefined, vars: Record<string, string>) =>
  Object.entries(vars).reduce(
    (s, [k, v]) => s.split(`{${k}}`).join(v),
    w ?? '(no words)'
  );

function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes: () => {},
      downloadText: () => {},
      fileText: (x: string) => x,
    },
  };
}

function formsFor(type: string) {
  return (R149.microForms as Any[]).map((f) => ({
    ...f,
    applies:
      type === 'micro'
        ? /58\/2026/.test(f.basis)
        : type === 'tt133'
        ? /133\/2016/.test(f.basis)
        : f.applies,
  }));
}
function formsMocks(
  type: string,
  reads: Any[],
  form: Any,
  books: Any = R149.microBooks2027
) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, q]);
      if (name === 'statutory-forms')
        return { statutoryForms: { count: 0, forms: formsFor(type) } };
      if (name === 'accounting-books') return { accountingBooks: books };
      if (name === 'statutory-form') return { statutoryForm: form(q) };
      return {};
    },
  });
}

const dayOf = (asOf: string | undefined, later = 'household') =>
  asOf && asOf < '2027-01-01' ? 'tt133' : later;
function byDayMocks(reads: Any[], later = 'household', slow = false) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([name, q.asOf]);
      // ui r151b: as over the network, the answer comes a task later (after
      // the page's ticks), not within the same microtasks.
      if (slow) await new Promise((r) => setTimeout(r, 0));
      const type = dayOf(q.asOf, later);
      if (name === 'statutory-forms')
        return {
          statutoryForms: {
            ...(q.asOf ? { asOf: q.asOf, organizationType: type } : {}),
            count: 0,
            forms: (R149.microForms as Any[]).map((f) => ({
              ...f,
              applies: type === 'tt133' && /133\/2016/.test(f.basis),
            })),
          },
        };
      if (name === 'accounting-books')
        return {
          accountingBooks: {
            ...(q.asOf ? { asOf: q.asOf, organizationType: type } : {}),
            count: 0,
            books: (R149.microBooks2027.books as Any[]).map((b) => ({
              ...b,
              applies:
                type === 'tt133' ? /-DNN$/.test(b.id) : /-HKD$/.test(b.id),
            })),
          },
        };
      if (name === 'statutory-form') return { statutoryForm: R149.b09Dnn };
      return {};
    },
  });
}

/** A recording document: getElementById and querySelector focus. */
/**
 * ui r151b (verifier-2 r111 S3-1): like a real document, it finds only what
 * the mounted page shows now (`page`), so a focus tried while the list is
 * still being read (its data null) finds nothing, as it did live.
 */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  const found = (test: string, key: string) =>
    at.page && at.page.byTest(test).length
      ? { focus: () => calls.push(key) }
      : null;
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) => found(id, `#${id}`),
    querySelector: (sel: string) => {
      const m = /^\[data-test=([\w-]+)\]$/.exec(sel);
      return m ? found(m[1], sel) : null;
    },
  };
  return { calls, at, restore: () => void (g.document = saved) };
}
/**
 * Follow a router-link: its handlers (navigate, then the page's @click), all
 * in the one click, as the browser calls them. ui r151b: awaiting navigate
 * before the page's handler (r151) let the reread's null step pass before
 * the page knew of the click, which hid verifier-2 r111 S3-1.
 */
async function follow(n: TestNode | null) {
  const e = { preventDefault() {}, button: 0, defaultPrevented: false };
  const done = [n?.props.onClick]
    .flat()
    .filter((h): h is (e: unknown) => unknown => typeof h === 'function')
    .map((h) => h(e));
  await Promise.all(done);
  await settle(10);
}
const history = (to: string) => ({
  organizationTypes: {
    booksStart: '2026-01-05',
    today: '2026-12-20',
    types: [
      {
        organizationType: 'tt133',
        from: '2026-01-05',
        to,
        dnnForms: true,
        dnnBooks: true,
      },
      {
        organizationType: 'household',
        from: '2026-12-10',
        to: null,
        dnnForms: false,
        dnnBooks: false,
      },
    ],
    dnnForms: true,
    dnnBooks: true,
  },
});
/** A link's route, from its href: the page's name and its query. */
const NAMES: Record<string, string> = {
  '/books': 'accounting-books',
  '/forms': 'statutory-forms',
  '/household': 'household',
};
const linkTo = (n: TestNode | null): Any => {
  const href = n?.props.href;
  if (typeof href !== 'string') return null;
  const [p, q = ''] = href.split('?');
  const query = Object.fromEntries(new URLSearchParams(q));
  return Object.keys(query).length
    ? { name: NAMES[p] ?? p, query }
    : { name: NAMES[p] ?? p };
};

test('ui r151 1: Statutory forms’ books links carry the period (Product/UX S3, from r149)', async (t) => {
  asOwner('en', 'household');
  // The period before the change to household (the earlier type's link
  // sets it): Circular 133's forms, and the books link.
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?from=2026-01-01&to=2026-12-09',
    mocks: byDayMocks([]),
  });
  try {
    await settle(10);
    const to = linkTo(page.one('forms-books-link'));
    t.deepEqual(
      [to?.name, to?.query?.from, to?.query?.to],
      ['accounting-books', '2026-01-01', '2026-12-09'],
      'the books link reads 2026-01-01 – 2026-12-09, not the fiscal year'
    );
  } finally {
    page.unmount();
  }
  asOwner('en', 'micro');
  const micro = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?from=2027-01-01&to=2027-06-30',
    mocks: formsMocks('micro', [], () => R149.b01Dnsn),
  });
  try {
    await settle(10);
    const to = linkTo(micro.one('forms-hidden-chart-link'));
    t.deepEqual(
      [to?.name, to?.query?.from, to?.query?.to],
      ['accounting-books', '2027-01-01', '2027-06-30'],
      'a micro-enterprise’s books link: the period too'
    );
  } finally {
    micro.unmount();
  }
  asOwner('en', 'household');
  const hh = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?from=2027-01-01&to=2027-06-30',
    mocks: byDayMocks([]),
  });
  try {
    await settle(10);
    t.deepEqual(
      linkTo(hh.one('forms-hidden-chart-link')),
      { name: 'household' },
      'a household’s link to its own page: no period (that page reads none)'
    );
  } finally {
    hh.unmount();
  }
  t.end();
});

test('ui r151 2: Books says until when the earlier type’s books read, with a link that sets that period (Product/UX S4)', async (t) => {
  const th = await import('../src/lib/typeHistory');
  const look = async (lang: Lang, route: string) => {
    asOwner(lang, 'household');
    const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route,
      mocks: byDayMocks([]),
    });
    await settle(10);
    const out = {
      line: flat(page.one('books-earlier-type')),
      to: linkTo(page.one('books-earlier-type-link')),
      forms: linkTo(page.one('books-forms-link')),
    };
    page.unmount();
    return out;
  };
  try {
    for (const lang of LANGS) {
      const m = words(lang);
      th.clearTypeHistory();
      await th.loadTypeHistory('sample-r149', async () =>
        history('2026-12-09')
      );
      const got = await look(lang, '/books?from=2026-01-01&to=2027-01-31');
      t.equal(
        got.line,
        `${fillIn(m['books.earlierTypeLine'], {
          to: D(lang, '2026-12-09'),
          type: m['orgType.tt133'],
        })} ${fillIn(m['forms.earlierTypeLink'], {
          from: D(lang, '2026-01-01'),
          to: D(lang, '2026-12-09'),
        })}`,
        `${lang}: the line, then its link`
      );
      t.deepEqual(
        [got.to?.name, got.to?.query?.from, got.to?.query?.to],
        ['accounting-books', '2026-01-01', '2026-12-09'],
        `${lang}: the link reads 2026-01-01 – 2026-12-09`
      );
      t.equal(
        got.forms,
        null,
        `${lang}: a household: no Circular 133 paragraph beside the line`
      );
    }
    th.clearTypeHistory();
    t.equal(
      (await look('en', '/books?from=2026-01-01&to=2027-01-31')).line,
      '',
      'no history read: no line'
    );
    await th.loadTypeHistory('sample-r149', async () => history('2026-12-09'));
    t.equal(
      (await look('en', '/books?from=2027-01-01&to=2027-01-31')).line,
      '',
      'a period after the change: no line'
    );
    // verifier-2 r111 S4-1: only a household gets the line; a company that
    // became a micro-enterprise (its own books, B01-DNSN) doesn't.
    th.clearTypeHistory();
    await th.loadTypeHistory('sample-r149', async () => {
      const h = history('2026-12-09');
      h.organizationTypes.types[1].organizationType = 'micro';
      return h;
    });
    asOwner('en', 'micro');
    const micro = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route: '/books?from=2026-01-01&to=2027-01-31',
      mocks: byDayMocks([], 'micro'),
    });
    try {
      await settle(10);
      t.deepEqual(
        [
          flat(micro.one('books-earlier-type')),
          !!micro.one('books-forms-link'),
        ],
        ['', false],
        'micro after tt133: no earlier-type line (and not the tt133 paragraph: micro’s own)'
      );
    } finally {
      micro.unmount();
    }
    th.clearTypeHistory();
    await th.loadTypeHistory('sample-r149', async () => history('2026-12-09'));
    const before = await look('en', '/books?from=2026-01-01&to=2026-12-09');
    t.equal(before.line, '', 'a period before the change: no line');
    t.deepEqual(
      [before.forms?.name, before.forms?.query?.from, before.forms?.query?.to],
      ['statutory-forms', '2026-01-01', '2026-12-09'],
      'Books’ forms link carries the period too'
    );
  } finally {
    th.clearTypeHistory();
  }
  t.end();
});

test('ui r151 5a: after the earlier type’s link, focus goes to the form choice (Statutory forms) or the first book (Books)', async (t) => {
  const th = await import('../src/lib/typeHistory');
  const f = recordFocus();
  try {
    th.clearTypeHistory();
    await th.loadTypeHistory('sample-r149', async () => history('2026-12-09'));
    asOwner('en', 'household');
    const forms = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?from=2026-01-01&to=2027-01-31',
      mocks: byDayMocks([], 'household', true),
    });
    f.at.page = forms;
    try {
      await settle(10);
      f.calls.length = 0;
      await follow(forms.one('forms-earlier-type-link'));
      t.deepEqual(
        [forms.route().query.to, forms.byTest('forms-earlier-type').length],
        ['2026-12-09', 0],
        'the period set; the line gone'
      );
      t.ok(f.calls.includes('#form-choice'), 'focus on the form choice');
      // ui r152 (verifier-2 r112 S4-1): once: the owner's next period, read
      // again, leaves the focus where it is.
      f.calls.length = 0;
      await forms.push('/forms?from=2026-01-01&to=2026-11-30');
      await settle(10);
      t.deepEqual(
        [forms.route().query.to, f.calls],
        ['2026-11-30', []],
        'a period set by hand afterwards: no focus moved'
      );
    } finally {
      forms.unmount();
    }
    const books = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route: '/books?from=2026-01-01&to=2027-01-31',
      mocks: byDayMocks([], 'household', true),
    });
    f.at.page = books;
    try {
      await settle(10);
      f.calls.length = 0;
      await follow(books.one('books-earlier-type-link'));
      t.deepEqual(
        [books.route().query.to, books.byTest('books-earlier-type').length],
        ['2026-12-09', 0],
        'Books: the period set; the line gone'
      );
      t.ok(
        f.calls.includes('[data-test=book-open]'),
        'focus on the first book'
      );
      f.calls.length = 0;
      await books.push('/books?from=2026-01-01&to=2026-11-30');
      await settle(10);
      t.deepEqual(
        [books.route().query.to, f.calls],
        ['2026-11-30', []],
        'Books: a period set by hand afterwards: no focus moved'
      );
    } finally {
      books.unmount();
    }
  } finally {
    f.restore();
    th.clearTypeHistory();
  }
  t.end();
});

test('ui r151 5b: earlierTypeIn, the history’s question both pages ask', async (t) => {
  const th = (await import('../src/lib/typeHistory')) as Any;
  t.equal(typeof th.earlierTypeIn, 'function', 'the shared helper');
  if (typeof th.earlierTypeIn !== 'function') return t.end();
  const h = history('2026-12-09').organizationTypes;
  const p = (from: string, to: string) => ({ from, to });
  t.equal(
    th.earlierTypeIn(h, p('2026-01-01', '2027-01-31'), 'dnnBooks')?.to,
    '2026-12-09'
  );
  t.equal(
    th.earlierTypeIn(h, p('2026-12-09', '2026-12-31'), 'dnnForms')?.to,
    '2026-12-09',
    'its last day in the period'
  );
  t.equal(
    th.earlierTypeIn(h, p('2026-01-01', '2026-12-09'), 'dnnBooks'),
    null,
    'a period ending on its last day: its own'
  );
  t.equal(
    th.earlierTypeIn(h, p('2026-12-10', '2027-01-31'), 'dnnBooks'),
    null,
    'a period wholly after: none'
  );
  t.equal(
    th.earlierTypeIn(null, p('2026-01-01', '2027-01-31'), 'dnnBooks'),
    null,
    'no history: none'
  );
  const noBooks = {
    ...h,
    types: h.types.map((x: Any) => ({ ...x, dnnBooks: false })),
  };
  t.equal(
    th.earlierTypeIn(noBooks, p('2026-01-01', '2027-01-31'), 'dnnBooks'),
    null,
    'only a type with those books'
  );
  t.end();
});

test('ui r151 4: the year’s CSV: ties in box order, line 13’s and Schedule A’s notes in the note column; vi “Chuyển từ quý trước” (Product/UX r150 recheck S4s)', async (t) => {
  const { payrollYearCsv, w3TiesInOrder } = await import(
    '../src/lib/payrollYear'
  );
  // verifier-2 r111 S4-2: the runs' tie after box 2 by its own key, not by
  // the input's order.
  t.deepEqual(
    w3TiesInOrder(
      ['box_3', 'box_2_runs', 'box_2', 'box_1'].map((tie) => ({
        tie,
        ok: true,
      })) as Any
    ).map((x: Any) => x.tie),
    ['box_1', 'box_2', 'box_2_runs', 'box_3'],
    'box_2_runs after box_2, though it came first'
  );
  const { PAYROLL_YEAR_CA } = await import('../gallery/sample/payrollYear');
  const year = {
    ...PAYROLL_YEAR_CA,
    form940: {
      ...PAYROLL_YEAR_CA.form940,
      notes: [
        ...PAYROLL_YEAR_CA.form940.notes,
        'Deposits of 300.00 before 2026-01-01.',
      ],
      noteCodes: [
        ...PAYROLL_YEAR_CA.form940.noteCodes!,
        {
          code: 'f940_early_deposits',
          params: { amount: '300.00', before: '2026-01-01' },
        },
      ],
    },
  };
  const rows = payrollYearCsv(year).split('\r\n');
  const ties = rows.filter((r) => /^box_/.test(r)).map((r) => r.split(',')[0]);
  t.deepEqual(
    ties,
    [
      'box_1',
      'box_2',
      'box_2_runs',
      'box_3',
      'box_4',
      'box_5',
      'box_6',
      'box_7',
    ],
    'the W-3’s ties in box order, as the sheet lists them'
  );
  // ui r152 (Product/UX r151 S4-2): our English words, as the sheet's.
  const early = fillIn(words('en')['payrollTaxes.note.f940_early_deposits'], {
    amount: '300.00',
    before: '2026-01-01',
  });
  t.ok(
    rows.some((r) => r.startsWith('13,') && r.includes(early)),
    'line 13’s note in its row’s note column'
  );
  const sched = rows.filter((r) => r.startsWith('scheduleA,'));
  t.equal(
    sched[0],
    'scheduleA,state,futaWages,reduction,amount,note',
    'Schedule A has a note column'
  );
  t.ok(
    /^scheduleA,CA,.*Department of Labor/.test(sched[1] ?? ''),
    'the credit reduction’s note on its first state'
  );
  t.ok(
    rows.some((r) => /^12,[0-9.]+,$/.test(r)),
    'a line with no note: an empty note cell'
  );
  t.equal(
    words('vi')['payrollTaxes.f940.col.carriedIn'],
    'Chuyển từ quý trước',
    'vi: carried in from the quarter before'
  );
  t.end();
});

test('ui r151 5b: the build cache keeps only the newest few source states of a kind (verifier-2 r108 S4)', async (t) => {
  const fs = await import('fs');
  const os = await import('os');
  const { evictOld, KEEP_STATES } = await import('./prebuilt');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r151-cache-'));
  try {
    const names = ['ui-a', 'ui-b', 'ui-c', 'ui-d', 'ui-e'];
    names.forEach((n, i) => {
      fs.mkdirSync(path.join(dir, n));
      const at = new Date(Date.UTC(2026, 0, 1 + i));
      fs.utimesSync(path.join(dir, n), at, at);
    });
    fs.mkdirSync(path.join(dir, '.ui-building'));
    fs.mkdirSync(path.join(dir, 'gallery-old'));
    fs.utimesSync(path.join(dir, 'gallery-old'), new Date(0), new Date(0));
    t.equal(KEEP_STATES, 3, 'three states kept');
    t.deepEqual(
      evictOld('ui', dir).sort(),
      ['ui-a', 'ui-b'],
      'the two oldest go'
    );
    t.deepEqual(
      fs.readdirSync(dir).sort(),
      ['.ui-building', 'gallery-old', 'ui-c', 'ui-d', 'ui-e'],
      'the newest three stay; a build in progress and the other kind untouched'
    );
    t.deepEqual(
      evictOld('ui', path.join(dir, 'none')),
      [],
      'no cache yet: nothing'
    );
    // cached(): a hit is touched and the older states go, by the same rule.
    const { buildKey, cached } = await import('./prebuilt');
    const tmpWas = process.env.TMPDIR;
    process.env.TMPDIR = dir;
    try {
      const cache = path.join(dir, 'pacioli-build-cache');
      const hit = path.join(cache, `ui-${buildKey('ui')}`);
      fs.mkdirSync(hit, { recursive: true });
      fs.writeFileSync(path.join(hit, 'index.html'), '<!doctype html>');
      for (const [i, n] of ['ui-old1', 'ui-old2', 'ui-old3'].entries()) {
        fs.mkdirSync(path.join(cache, n));
        const at = new Date(Date.UTC(2026, 0, 1 + i));
        fs.utimesSync(path.join(cache, n), at, at);
      }
      fs.utimesSync(hit, new Date(0), new Date(0));
      t.equal(cached('ui'), hit, 'a hit: no build');
      t.deepEqual(
        fs.readdirSync(cache).sort(),
        ['ui-old2', 'ui-old3', `ui-${buildKey('ui')}`].sort(),
        'the hit counts as newest; the oldest other state goes'
      );
    } finally {
      if (tmpWas === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = tmpWas;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back (verifier-2 r107 S4-1)', (t) => {
  const g = globalThis as Any;
  if (shared) {
    shared.signOut();
    shared.session.lang = added.lang as Lang;
    t.deepEqual(
      [
        shared.session.token,
        shared.session.company,
        shared.session.companyView,
      ],
      [null, null, null],
      'signed out: no token, company or view'
    );
  }
  if (added.window) delete g.window;
  else if (g.window) {
    if (added.localStorage) delete g.window.localStorage;
    if (added.sessionStorage) delete g.window.sessionStorage;
  }
  if (added.navigator) delete g.navigator;
  t.ok(
    (!added.window || g.window === undefined) &&
      (!added.navigator || typeof navigator === 'undefined') &&
      (added.window ||
        !g.window ||
        ((!added.localStorage || g.window.localStorage === undefined) &&
          (!added.sessionStorage || g.window.sessionStorage === undefined))),
    'window, navigator and the stores: as before this spec'
  );
  t.end();
});
