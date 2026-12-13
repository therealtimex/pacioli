/**
 * issue 130 follow-up (task set2b): the CIT quarters page and the owner's
 * saved Q1 amount (an earlier year's tax booked in Q1, saved on the CIT
 * return page). The view says where its amount came from (`choices`):
 *
 * - saved: the field fills with it, tagged Saved; "Show" leaves it out of
 *   the address while untouched, so it stays the saved one;
 * - from the address: tagged From the link (not saved);
 * - changed and not shown: no tag;
 * - another year: the old year's saved amount isn't sent;
 * - a saved amount the view refuses (above Q1): shown, in words saying
 *   it's the saved one, with the way out;
 * - an answer without `choices` (older): as before.
 *
 * Synthetic company and amounts (rule 9).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import type { CitQ1Source, CitQuarters } from '../src/lib/citQuarters';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key-set2b';

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
function ses() {
  if (!shared) {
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
    saved = { ...shared.session };
  }
  return shared;
}
const YEAR = String(new Date().getUTCFullYear());
function asOwner(lang: Lang = 'en', viewer = false) {
  const s = ses();
  if (viewer) s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, null);
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: `${YEAR}-01-01`,
      fiscalYearEnd: `${YEAR}-12-31`,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
}
/** Type into a field (or pick in a select) as the browser does. */
function type(n: TestNode | null | undefined, value: string) {
  for (const key of ['onInput', 'onChange']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') f({ target: { value } });
  }
}

/** The owner's saved amount per year, as the view reads it. */
const SAVED: Record<string, string> = { '2026': '10000000' };
/** The view: the address's amount wins, else the year's saved one. */
async function answer(q: Record<string, string>): Promise<CitQuarters> {
  const sample = await import('../gallery/sample/pitReturn');
  const given = q.priorYearInQ1;
  const kept = SAVED[q.year];
  const source: CitQ1Source =
    given !== undefined
      ? { value: given, from: 'argument' }
      : kept
      ? {
          value: kept,
          from: 'saved',
          savedOn: '2026-12-13',
          actionId: 'act-1',
        }
      : { value: null, from: 'none' };
  const base =
    source.value === null ? sample.CIT_2026_SHORT : sample.CIT_2026_STATED;
  return {
    ...base,
    year: Number(q.year),
    choices: { note: 'synthetic', priorYearInQ1: source },
  };
}
async function open(route: string, view?: (q: Any) => Promise<unknown>) {
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route,
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, { ...q }]);
        if (view) return view(q);
        return { citQuarters: await answer(q) };
      },
    }),
  });
  await settle(8);
  return { page, calls };
}
const field = (page: Any) => page.one('cit-quarters-priorYearInQ1');
const tag = (page: Any) => flat(page.one('cit-quarters-tag-priorYearInQ1'));

test('set2b 1: a saved amount fills the field, tagged Saved; Show keeps it out of the address', async (t) => {
  const m = words('en');
  asOwner('en');
  const { page, calls } = await open('/cit-quarters?year=2026');
  try {
    t.deepEqual(calls, [['cit-quarters', { year: '2026' }]], 'read once');
    t.equal(field(page)?.props.value, '10000000', 'the saved amount');
    t.equal(tag(page), m['citReturn.choices.tagSaved'], 'tagged Saved');
    t.ok(
      String(field(page)?.props['aria-describedby']).includes(
        'cit-quarters-tag-priorYearInQ1'
      ),
      'the tag describes the field'
    );
    await page.click('cit-quarters-show');
    await settle(8);
    t.deepEqual(
      calls.at(-1),
      ['cit-quarters', { year: '2026' }],
      'Show: untouched, the saved amount stays out of the question'
    );
    t.equal(
      page.router.currentRoute.value.query.priorYearInQ1,
      undefined,
      'nor in the address'
    );
    type(field(page), '20000000');
    await settle(2);
    // Product/UX set2b S3-1: the line stays, empty and hidden, so the
    // field doesn't jump under the cursor.
    t.equal(tag(page), '', 'changed: no tag words');
    t.equal(
      page.one('cit-quarters-tag-priorYearInQ1')?.props['aria-hidden'],
      'true',
      'its line kept, hidden from readers'
    );
    t.equal(
      field(page)?.props['aria-describedby'],
      'cit-quarters-priorYearInQ1-help',
      'only its help describes it'
    );
    await page.click('cit-quarters-show');
    await settle(8);
    t.equal(calls.at(-1)[1].priorYearInQ1, '20000000', 'a typed amount sent');
    t.equal(
      page.router.currentRoute.value.query.priorYearInQ1,
      '20000000',
      'in the address'
    );
    t.equal(tag(page), m['citReturn.choices.tagLink'], 'From the link');
  } finally {
    page.unmount();
  }
  t.end();
});

test('set2b 2: an amount in the address is tagged From the link, in each language', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang);
    const { page } = await open('/cit-quarters?year=2026&priorYearInQ1=0');
    try {
      t.equal(field(page)?.props.value, '0', `${lang}: the link's`);
      t.equal(
        tag(page),
        words(lang)['citReturn.choices.tagLink'],
        `${lang}: From the link`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('set2b 3: another year: the old year’s saved amount isn’t sent; that year has none', async (t) => {
  asOwner('en');
  const { page, calls } = await open('/cit-quarters?year=2026');
  try {
    t.equal(field(page)?.props.value, '10000000', '2026’s saved');
    type(page.one('cit-quarters-year-input'), '2027');
    await settle(2);
    t.notOk(page.one('cit-quarters-tag-priorYearInQ1'), 'not 2027’s: no tag');
    await page.click('cit-quarters-show');
    await settle(8);
    t.deepEqual(
      calls.at(-1),
      ['cit-quarters', { year: '2027' }],
      '2027 asked without 2026’s amount'
    );
    t.equal(field(page)?.props.value, '', 'none saved for 2027: empty');
    t.notOk(page.one('cit-quarters-tag-priorYearInQ1'), 'and no tag');
  } finally {
    page.unmount();
  }
  t.end();
});

test('set2b 4: a saved amount the view refuses: shown, said to be the saved one, with the way out', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    asOwner(lang);
    const { page } = await open('/cit-quarters?year=2026', async () => {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'priorYearInQ1: 999999999.00 is more than Q1’s set-aside (the owner’s saved choice …)',
        {
          field: 'priorYearInQ1',
          savedChoice: 'priorYearInQ1',
          savedValue: '999999999',
        }
      );
    });
    try {
      t.equal(field(page)?.props.value, '999999999', `${lang}: shown`);
      t.equal(field(page)?.props['aria-invalid'], true, `${lang}: marked`);
      t.ok(m['citQuarters.problem.savedPriorAboveQ1'], `${lang}: words exist`);
      t.ok(
        flat(page.root).includes(m['citQuarters.problem.savedPriorAboveQ1']),
        `${lang}: the saved one’s words`
      );
      t.equal(tag(page), m['citReturn.choices.tagSaved'], `${lang}: Saved`);
      t.notOk(flat(page.root).includes('VALIDATION_ERROR'), `${lang}: no code`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('set2b 4b: a viewer is told the owner saved it, and only the way out it has (Product/UX S3-2)', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    asOwner(lang, true);
    const { page } = await open('/cit-quarters?year=2026', async () => {
      throw new ApiError(400, 'VALIDATION_ERROR', 'priorYearInQ1: …', {
        field: 'priorYearInQ1',
        savedChoice: 'priorYearInQ1',
        savedValue: '999999999',
      });
    });
    try {
      t.ok(
        m['citQuarters.problem.savedPriorAboveQ1NotOwner'],
        `${lang}: words exist`
      );
      t.ok(
        flat(page.root).includes(
          m['citQuarters.problem.savedPriorAboveQ1NotOwner']
        ),
        `${lang}: the viewer's words`
      );
      t.notOk(
        flat(page.root).includes(m['citQuarters.problem.savedPriorAboveQ1']),
        `${lang}: not the owner's`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('set2b 5: an answer without choices (older): no tag, nothing filled', async (t) => {
  asOwner('en');
  const sample = await import('../gallery/sample/pitReturn');
  const { page } = await open('/cit-quarters?year=2026', async () => ({
    citQuarters: sample.CIT_2026_SHORT,
  }));
  try {
    t.equal(field(page)?.props.value, '', 'empty');
    t.notOk(page.one('cit-quarters-tag-priorYearInQ1'), 'no tag');
  } finally {
    page.unmount();
  }
  t.end();
});

test('set2b: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
