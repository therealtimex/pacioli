/**
 * ui r148a (lead, team/lead/handoffs/ui-r148a-cit-pages-hidden-chart.md;
 * Product/UX's S2 on task 112b), on synthetic data only, with the API
 * mocked: the CIT pages (03/TNDN and CIT by quarter) for a household
 * business and a micro-enterprise, whose B02-DNN the server now refuses.
 * 1. A household: neither CIT link in Reports; by address, each page says
 *    in its own words (en, vi, pl) that a household doesn't file it, with
 *    no form and no read.
 * 2. A micro-enterprise: each page says why it isn't read for this type,
 *    with no form and no read.
 * 3. The server's refusal (FORM_NOT_FOR_ORGANIZATION_TYPE, the type
 *    changed under the page) reads the same: no BUSINESS_RULE_VIOLATION and
 *    no tool's name on the page.
 * 4. A TT133 company: both pages as before.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const PAGES = [
  ['cit-return', 'CitReturn.vue', '/cit-return?year=2026'],
  ['cit-quarters', 'CitQuarters.vue', '/cit-quarters?year=2026'],
] as const;

let shared: typeof import('../src/lib/session') | null = null;
/** ui r155: what this spec found, taken back at its end. */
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
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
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

/** The server's refusal of B02-DNN for a hidden-chart type (task 112b). */
const refusal = (type: string) =>
  new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    `get_cit_return (A1 is B02-DNN line 50): VN-B02-DNN is a Circular 133/2016 form for an enterprise. This company is (organization type ${type}). Nothing was read.`,
    {
      field: 'form',
      reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
      form: 'VN-B02-DNN',
      organizationType: type,
    }
  );
function mocks(reads: string[], refuse: Error | null = null) {
  const api = {
    view: async (_tk: string, name: string) => {
      reads.push(name);
      if (name === 'accounts')
        return { chart: { count: 0, accounts: [] }, history: null };
      if (refuse) throw refuse;
      if (name === 'cit-return') {
        const s = await import('../gallery/sample/citReturn');
        return { citReturn: s.CIT_RETURN_PAYABLE };
      }
      const q = await import('../gallery/sample/pitReturn');
      return { citQuarters: q.CIT_2026_STATED };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
  };
}
const RAW =
  /BUSINESS_RULE_VIOLATION|get_cit_return|get_cit_quarters|VN-B02-DNN:|organization type household|organization type micro|\/api\//;

test('ui r148a 1: Reports: no CIT link for a household business; both for a micro-enterprise and a TT133 company', async (t) => {
  const linksFor = async (type: string) => {
    asOwner('en', type);
    const { hasOwnerMenu } = await import('../src/lib/nav');
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page; task vn12 piece 7: for
      // an owner's menu, the accountant's page and the menu's Tax section.
      route: '/reports',
      props: { section: hasOwnerMenu() ? 'nav.accountant' : 'nav.reports' },
      mocks: mocks([]),
    });
    const bar = await mountPage(path.join(src, 'components/NavBar.vue'), {
      route: '/pit-return',
      mocks: mocks([]),
    });
    const hrefs = [...allNodes(n.root), ...allNodes(bar.root)]
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
    n.unmount();
    bar.unmount();
    t.ok(hrefs.includes('/pit-return'), `${type}: the tax links were read`);
    return ['/cit-return', '/cit-quarters'].filter((h) => hrefs.includes(h));
  };
  t.deepEqual(await linksFor('household'), [], 'household: neither');
  t.deepEqual(
    await linksFor('micro'),
    ['/cit-return', '/cit-quarters'],
    'micro: both (its words are on the pages)'
  );
  t.deepEqual(
    await linksFor('tt133'),
    ['/cit-return', '/cit-quarters'],
    'TT133: both, as before'
  );
  t.end();
});

test('ui r148a 2: by address, a household business and a micro-enterprise: each CIT page says why in its own words, with no form and no read', async (t) => {
  for (const type of ['household', 'micro']) {
    for (const lang of LANGS) {
      const m = words(lang);
      for (const [id, file, route] of PAGES) {
        asOwner(lang, type);
        const reads: string[] = [];
        const page = await mountPage(path.join(pages, file), {
          route,
          mocks: mocks(reads),
        });
        try {
          await settle(8);
          const said = page.one(`${id}-hidden-chart`);
          t.ok(
            said && flat(said).includes(m[`cit.hiddenChart.${type}`]),
            `${type} ${lang} ${id}: in the page’s words`
          );
          t.equal(
            page.one(`${id}-hidden-chart-link`)?.props.href,
            type === 'household' ? '/household' : '/books',
            `${type} ${lang} ${id}: the way to its own books`
          );
          t.notOk(page.one(`${id}-form`), `${type} ${lang} ${id}: no form`);
          t.notOk(
            page.one(`${id}-preview`),
            `${type} ${lang} ${id}: no preview banner over nothing`
          );
          t.deepEqual(
            reads.filter((r) => r === id),
            [],
            `${type} ${lang} ${id}: nothing read`
          );
          t.notOk(
            RAW.test(flat(page.root)),
            `${type} ${lang} ${id}: no server words`
          );
        } finally {
          page.unmount();
        }
      }
    }
  }
  t.end();
});

test('ui r148a 3: the server’s refusal for the type (changed under the page) reads the same: words, no form, no raw code', async (t) => {
  for (const type of ['household', 'micro', 'tt99']) {
    for (const [id, file, route] of PAGES) {
      // The session still says TT133; the server refuses by the type in force.
      asOwner('vi', 'tt133');
      const reads: string[] = [];
      const page = await mountPage(path.join(pages, file), {
        route,
        mocks: mocks(reads, refusal(type)),
      });
      try {
        await settle(8);
        const m = words('vi');
        const key = type === 'tt99' ? 'another' : type;
        t.ok(
          flat(page.one(`${id}-hidden-chart`)).includes(
            m[`cit.hiddenChart.${key}`]
          ),
          `${type} ${id}: said in the page’s words`
        );
        t.notOk(page.one(`${id}-form`), `${type} ${id}: the form goes`);
        t.notOk(
          RAW.test(flat(page.root)),
          `${type} ${id}: no BUSINESS_RULE_VIOLATION, no tool name`
        );
        t.equal(
          reads.filter((r) => r === id).length,
          1,
          `${type} ${id}: read once, not again`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r148a 3b: another refusal with the same code (not a Vietnamese company) reads as before, not as the type’s', async (t) => {
  const notVietnam = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'region: not a Vietnamese company',
    { field: 'region' }
  );
  const m = words('en');
  for (const [id, file, route] of PAGES) {
    asOwner('en', 'tt133');
    const page = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks([], notVietnam),
    });
    try {
      await settle(8);
      t.notOk(page.one(`${id}-hidden-chart`), `${id}: not said as the type’s`);
      t.ok(
        flat(page.one(`${id}-refused`)).includes(
          m['citQuarters.refused.notVietnam']
        ),
        `${id}: its own words, as before`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r148a 4: a TT133 company: both CIT pages as before (the form, a read, no such words)', async (t) => {
  for (const [id, file, route] of PAGES) {
    asOwner('en', 'tt133');
    const reads: string[] = [];
    const page = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks(reads),
    });
    try {
      await settle(8);
      t.ok(page.one(`${id}-form`), `${id}: the form`);
      t.ok(
        page.one(
          id === 'cit-return' ? 'cit-return-sheet' : 'cit-quarters-sheet'
        ),
        `${id}: and what it read`
      );
      t.notOk(page.one(`${id}-hidden-chart`), `${id}: no such words`);
      t.equal(reads.filter((r) => r === id).length, 1, `${id}: read once`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r148a 5: the words: each type in en, vi and pl, with no server or tool words', (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of ['household', 'micro', 'another']) {
      const w = m[`cit.hiddenChart.${k}`];
      t.ok(
        w && !RAW.test(w) && !/_/.test(w),
        `${lang} ${k}: ${w ? 'said' : 'missing'}`
      );
    }
  }
  t.end();
});

// ui r155 (a reversed run, after verifier-2 r115 S3-2): signed out, the
// language and the globals as before, so the next file isn't this
// Vietnamese company's (testNavSections showed its /einvoices).
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
