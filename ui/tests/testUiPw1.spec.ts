/**
 * Task pw1, synthetic data only:
 * 1. Decree 141/2026's two notes (CIT_EXEMPTION_CHECK, a company in its
 *    first year of books; CIT_MAY_BE_EXEMPT) in each language: the core's
 *    en, every language's words, and the view's English never on a vi or pl
 *    page (fx111 Product/UX S3-2), on the 03/TNDN sheet and the quarters'.
 * 2. The interest cap's left-out note names each entry, linked to its page
 *    (fx111 Product/UX S4-1): "(2 entries: JV-0012, JV-0031)".
 * 3. The field-row label keeps its width (lr1 Product/UX S4-1, "Diễn giải:"
 *    wrapped): every class on it is one Tailwind builds (`shrink-0` isn't,
 *    in Tailwind 2).
 */
import path from 'path';
import test from 'tape';
import { defineComponent, h } from 'vue';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountSfc, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const components = path.resolve(__dirname, '../src/components');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const plain = (s: string) => s.replace(/[’']/g, "'");
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function as(lang: Lang) {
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
  shared.signIn(
    'synthetic-owner-key',
    'Sample Owner',
    'approver',
    null,
    'owner'
  );
  Object.assign(shared.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
  });
  return shared;
}
/** RouterLink as an <a> that keeps where it goes. */
const routerLink = {
  'vue-router': {
    RouterLink: defineComponent({
      props: { to: { type: Object, required: true } },
      setup:
        (p, { slots, attrs }) =>
        () =>
          h(
            'a',
            { ...attrs, 'data-to': JSON.stringify(p.to) },
            slots.default?.()
          ),
    }),
  },
};

const PRIOR_EN = (year: number) =>
  `The books show no revenue or result for ${year - 1}.`;

/* ------------------------------------------------------------------ */
/* 1. Decree 141/2026's notes                                          */
/* ------------------------------------------------------------------ */

test('pw1 1a: the en words are the core’s, each language has both notes', async (t) => {
  const en = words('en');
  // The core's messages (agent-tools/tools/citExemption.ts), as the agent
  // reads them; the page's en says the same.
  const src = (await import('fs')).readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/citExemption.ts'),
    'utf8'
  );
  const coreCheck = /message: `(The books show no revenue[^`]*)`/.exec(src)![1];
  t.equal(
    plain(
      fillIn(en['citQuarters.issue.exemptionCheck'], {
        prior: '${prior}',
        year: '${year}',
      })
    ),
    plain(coreCheck),
    'CIT_EXEMPTION_CHECK: the core’s en'
  );
  const coreMay = /message: `(\$\{prior\}'s total revenue[^`]*)`/
    .exec(src)![1]
    // The core says "<n> đồng, at most 1 billion"; the page's total carries
    // its currency, so "<n ₫>, at most 1 billion đồng".
    .replace(
      /\$\{money\(\s*total\s*\)\} đồng, at most 1 billion/,
      '${total}, at most 1 billion đồng'
    );
  t.equal(
    plain(
      fillIn(en['citQuarters.issue.mayBeExempt'], {
        prior: '${prior}',
        year: '${year}',
        total: '${total}',
      })
    ).replace('only you know', 'only the owner knows'),
    plain(coreMay),
    'CIT_MAY_BE_EXEMPT: the core’s en, to the owner'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    for (const [k, ps] of [
      ['citQuarters.issue.exemptionCheck', ['{prior}', '{year}']],
      ['citQuarters.issue.mayBeExempt', ['{prior}', '{year}', '{total}']],
    ] as const)
      for (const p of ps) t.ok(m[k]?.includes(p), `${lang} ${k}: ${p}`);
  }
  t.end();
});

test('pw1 1b: the words, or null for another issue', async (t) => {
  const q = await import('../src/lib/citQuarters');
  const tr = (await import('../src/lib/i18n')).translate;
  const money = (v: string) => `<${v}>`;
  const exemption = {
    priorYear: 2026,
    priorYearRevenue: { total: '800000000' },
  };
  for (const lang of LANGS) {
    const t_ = (k: string, p?: Record<string, string | number>) =>
      tr(lang, k, p);
    const check = q.exemptionIssueWords(
      'CIT_EXEMPTION_CHECK',
      2027,
      exemption,
      t_,
      money
    )!;
    t.equal(
      check,
      fillIn(words(lang)['citQuarters.issue.exemptionCheck'], {
        prior: '2026',
        year: '2027',
      }),
      `${lang}: the first year's note`
    );
    t.equal(
      q.exemptionIssueWords('CIT_EXEMPTION_CHECK', 2027, null, t_, money),
      check,
      `${lang}: the prior year is the year before, without the block`
    );
    t.equal(
      q.exemptionIssueWords('CIT_MAY_BE_EXEMPT', 2027, exemption, t_, money),
      fillIn(words(lang)['citQuarters.issue.mayBeExempt'], {
        prior: '2026',
        year: '2027',
        total: '<800000000>',
      }),
      `${lang}: may be exempt, with the prior year's total`
    );
  }
  const t_ = (k: string) => k;
  t.equal(
    q.exemptionIssueWords('CIT_MAY_BE_EXEMPT', 2027, null, t_, money),
    null,
    'no total: null'
  );
  t.equal(
    q.exemptionIssueWords('CIT_RATE_CHECK', 2027, exemption, t_, money),
    null,
    'another issue: null'
  );
  t.end();
});

test('pw1 1c: both CIT sheets say it in the reader’s language', async (t) => {
  const r = await import('../gallery/sample/citReturn');
  const p = await import('../gallery/sample/pitReturn');
  const year = 2027;
  const issue = {
    code: 'CIT_EXEMPTION_CHECK',
    basis: 'reproduction',
    message: `${PRIOR_EN(year)} If the company was set up in ${year}, …`,
  };
  for (const lang of LANGS) {
    as(lang);
    const want = fillIn(words(lang)['citQuarters.issue.exemptionCheck'], {
      prior: String(year - 1),
      year: String(year),
    });
    const ret = mountSfc(
      path.join(components, 'CitReturnSheet.vue'),
      {
        ret: {
          ...r.CIT_RETURN_PAYABLE,
          year,
          issues: [{ ...issue, from: 'get_cit_quarters' }],
          exemption: null,
        },
      },
      routerLink
    );
    try {
      const text = flat(ret.byTest('cit-return-issues'));
      t.ok(text.includes(want), `${lang}: 03/TNDN, the note in its words`);
      if (lang !== 'en')
        t.notOk(
          text.includes(PRIOR_EN(year)),
          `${lang}: 03/TNDN, not the view’s English`
        );
    } finally {
      ret.unmount();
    }
    const qs = mountSfc(
      path.join(components, 'CitQuartersSheet.vue'),
      {
        cit: { ...p.CIT_2026_SHORT, year, issues: [issue] },
      },
      routerLink
    );
    try {
      const text = flat(qs.root);
      t.ok(text.includes(want), `${lang}: quarters, the note in its words`);
      if (lang !== 'en')
        t.notOk(
          text.includes(PRIOR_EN(year)),
          `${lang}: quarters, not the view’s English`
        );
    } finally {
      qs.unmount();
    }
  }
  t.end();
});

test('issue 109: the sheet asks about a related company, and names the rate', async (t) => {
  const r = await import('../gallery/sample/citReturn');
  for (const lang of LANGS) {
    as(lang);
    const m = words(lang);
    const ret = mountSfc(
      path.join(components, 'CitReturnSheet.vue'),
      {
        ret: {
          ...r.CIT_RETURN_PAYABLE,
          issues: [
            ...r.CIT_RETURN_PAYABLE.issues,
            {
              code: 'CIT_RATE_RELATED_COMPANY',
              basis: 'read',
              message: 'the server’s text',
            },
            {
              code: 'CIT_RATE_COOPERATIVE',
              basis: 'read',
              message: 'the server’s text',
            },
          ],
        },
      },
      routerLink
    );
    try {
      const text = flat(ret.byTest('cit-return-issues'));
      t.ok(
        text.includes(
          fillIn(m['citReturn.issue.rate.related'], { year: '2026' })
        ),
        `${lang}: the related-company question`
      );
      t.ok(
        text.includes(m['citReturn.issue.rate.cooperative']),
        `${lang}: a cooperative’s own rules`
      );
      t.ok(
        text.includes(m['citReturn.issue.rate.atGeneral']),
        `${lang}: the rate check, and the tax at 20%`
      );
      t.notOk(text.includes('the server’s text'), `${lang}: in its words`);
      t.notOk(
        text.includes(m['vatReturn.secondary']),
        `${lang}: no "secondary source" badge: the decree was read`
      );
    } finally {
      ret.unmount();
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The left-out entries, linked                                     */
/* ------------------------------------------------------------------ */

test('pw1 2: the left-out note names each entry, linked to its page', async (t) => {
  const r = await import('../gallery/sample/citReturn');
  const names = r.INTEREST_CAP_FX.exchangeDifferences!.entries;
  t.deepEqual(names, ['JV-0012', 'JV-0031'], 'the sample’s two entries');
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of Object.keys(m).filter((x) =>
      x.startsWith('citReturn.cap.exchangeLeftOut.')
    ))
      t.ok(m[k].includes('{list}'), `${lang} ${k}: names the entries`);
    as(lang);
    const c = mountSfc(
      path.join(components, 'CitReturnSheet.vue'),
      {
        ret: { ...r.CIT_RETURN_PAYABLE, interestCap: r.INTEREST_CAP_FX },
      },
      routerLink
    );
    try {
      const note = c.byTest('cit-return-cap-exchange');
      t.equal(
        flat(note),
        fillIn(
          m['citReturn.cap.exchangeLeftOut.few'] ??
            m['citReturn.cap.exchangeLeftOut.other'],
          { count: '2', list: names.join(', ') }
        ),
        `${lang}: the note with the names`
      );
      const links = (function all(n: TestNode): TestNode[] {
        return [n, ...n.children.flatMap(all)];
      })(note!).filter(
        (n) => n.props['data-test'] === 'cit-return-cap-exchange-entry'
      );
      t.deepEqual(
        links.map((l) => [textOf(l), JSON.parse(String(l.props['data-to']))]),
        names.map((name) => [
          name,
          { name: 'document', params: { schemaName: 'JournalEntry', name } },
        ]),
        `${lang}: each name opens its entry`
      );
      // Product/UX PRODUCTUX-1 S3-1: a name never breaks at its hyphen.
      t.ok(
        links.every((l) =>
          String(l.props.class ?? '')
            .split(/\s+/)
            .includes('whitespace-nowrap')
        ),
        `${lang}: each name stays on one line`
      );
    } finally {
      c.unmount();
    }
  }
  const c = await import('../src/lib/citReturn');
  t.deepEqual(c.aroundList(`a ${c.LIST_MARK} b`), ['a ', ' b']);
  t.equal(c.aroundList('no list here'), null, 'words without a list: null');
  t.deepEqual(
    c.interestCapView({ ...r.INTEREST_CAP_FX, rows: undefined })
      .exchangeEntryNames,
    [],
    'the prompt: no entries'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. The field-row label                                              */
/* ------------------------------------------------------------------ */

test('pw1 3: the field-row label’s classes are all ones Tailwind builds', async (t) => {
  const fs = await import('fs');
  const ui = path.resolve(__dirname, '..');
  const src = fs.readFileSync(
    path.join(components, 'DocumentContent.vue'),
    'utf8'
  );
  const dt = /<dt class="([^"]+)">\{\{ fieldLabel\(key\) \}\}:<\/dt>/.exec(src);
  t.ok(dt, 'the label row');
  const classes = dt![1].split(/\s+/);
  t.ok(classes.includes('flex-shrink-0'), 'it keeps its width');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const postcss = require('postcss');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const tailwind = require('tailwindcss');
  const css: string = (
    await postcss([tailwind(path.join(ui, 'tailwind.config.cjs'))]).process(
      '@tailwind utilities;',
      { from: undefined }
    )
  ).css;
  for (const k of classes)
    t.ok(css.includes(`.${k} {`) || css.includes(`.${k}{`), `.${k} is built`);
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
