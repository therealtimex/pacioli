/**
 * issue 105 piece 105-7 (task f105; Product/UX words-105-7 and
 * PRODUCTUX-2): a private foundation's page, the server mocked, on
 * synthetic pages only (ui/gallery/sample/foundation.ts; shared rule 9):
 * - three reads for the address's year; the forms pages' preview line;
 * - the tracker composed from the view's figures in en, vi and pl, never
 *   the view's English `headline`, `reason` or warning `words`;
 * - the preparer's figures card: shown when needed, recorded by the owner
 *   (`form990pfFigure`), read by others;
 * - a month's values: only the missing accounts as fields, the checks at
 *   the field, one `investmentValuation` per account, the saved notice;
 * - the grants: the viewer's own rejected line, the history on demand,
 *   named by the grantee;
 * - the menu and the year picker follow the type history.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  FOUNDATION_CANT_YET,
  FOUNDATION_DISTRIBUTION,
  FOUNDATION_GRANT_DETAIL,
  FOUNDATION_GRANTS,
  FOUNDATION_VALUES,
} from '../gallery/sample/foundation';
import type { DistributionView } from '../src/lib/foundation';
import { mountPage, settle } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Foundation.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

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
// eslint-disable-next-line @typescript-eslint/no-var-requires
const th =
  require('../src/lib/typeHistory') as typeof import('../src/lib/typeHistory');

function signIn(
  lang: Lang = 'en',
  role: 'owner' | 'viewer' = 'owner',
  organizationType = 'private-foundation'
) {
  const s = ses();
  if (role === 'owner')
    s.signIn(OWNER_TOKEN, 'Owner (synthetic)', 'approver', null, 'owner');
  else s.signIn(OWNER_TOKEN, 'Board member (synthetic)', 'viewer', null);
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-pf', name: 'Sample Foundation', currency: 'USD' },
    companyView: {
      companyName: 'Sample Foundation (synthetic)',
      currency: 'USD',
      country: 'United States',
      organizationType,
    },
  });
  th.clearTypeHistory();
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
let posts: Any[] = [];
function mocks(
  distribution: DistributionView | Error = FOUNDATION_DISTRIBUTION,
  post: (body: Any) => unknown = () => ({ changed: true })
) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      if (name === 'form-990pf-distribution') {
        if (distribution instanceof Error) throw distribution;
        return { distribution };
      }
      if (name === 'investment-values')
        return { investmentValues: FOUNDATION_VALUES };
      if (name === 'grants')
        return query.name
          ? { grant: FOUNDATION_GRANT_DETAIL }
          : { grants: FOUNDATION_GRANTS };
      throw new Error(`unexpected view ${name}`);
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = post(body);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}

async function setValue(n: TestNode | undefined, v: string) {
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value: v } } : v
        );
  }
  await settle();
}
type Page = Awaited<ReturnType<typeof mountPage>>;
const byId = (page: Page, id: string) =>
  page.where('id', id).find((n) => n.tag === 'input') ??
  page.where('id', id)[0];
async function submit(page: Page, testId: string) {
  await (page.one(testId)!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  for (let i = 0; i < 6; i++) await settle(2);
}
const fill = (s: string, p: Record<string, string>) =>
  Object.entries(p).reduce((o, [k, v]) => o.split(`{${k}}`).join(v), s);

test('issue 105-7 1: three reads for the year; the preview; the tracker composed in en, never the view’s words', async (t) => {
  signIn();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks({
      ...FOUNDATION_DISTRIBUTION,
      // The view's English, which the page never shows.
      headline: 'SERVER HEADLINE',
      reason: 'SERVER REASON',
    } as Any),
  });
  try {
    const m = words('en');
    t.deepEqual(
      reads.map((r) => [r.name, r.query]).sort(),
      [
        ['form-990pf-distribution', { fiscalYear: '2026' }],
        ['grants', {}],
        ['investment-values', { fiscalYear: '2026' }],
      ],
      'the distribution and values for 2026, and the grants'
    );
    t.equal(page.text('foundation-preview'), m['scheduleC.preview']);
    t.equal(
      page.text('foundation-dist-headline'),
      'To distribute by 2027-12-31: 12,690.00',
      'the headline, from line 6f and the next year’s end'
    );
    t.equal(
      page.text('foundation-dist-reason'),
      "5% of the average value of investments and cash not used for charitable work: 20,500.00; less the excise tax, 310.00; less what was distributed in 2026 for 2026's own amount, 6,000.00 (the first 2,000.00 went to 2025's amount); less extra distributions carried from earlier years, 1,500.00.",
      'the reason, with the own-amount and carried clauses'
    );
    t.ok(
      page.text('foundation-dist-note').includes("2026 isn't over"),
      'the year in progress, said'
    );
    t.notOk(
      /SERVER/.test(page.text('foundation-distribution')),
      'never the view’s English'
    );
    t.equal(
      page.text('foundation-warn-due'),
      "2025's minimum distribution is due by 2026-12-31: 9,000.00. Distributed so far: 2,000.00; left: 7,000.00.",
      'the due warning, from `due`'
    );
    t.equal(
      page.text('foundation-warn-expiring'),
      "1,500.00 of extra distributions from 2021 can't be used after this year.",
      'the expiring warning, from `expiring`'
    );
    t.ok(
      page.before('foundation-distribution', 'foundation-figures') &&
        page.before('foundation-figures', 'foundation-values'),
      'the preparer’s figures between the distribution and the values'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 2: vi and pl: the deadline, the late warning, the joins', async (t) => {
  for (const lang of ['vi', 'pl'] as Lang[]) {
    signIn(lang);
    const m = words(lang);
    const late = await mountPage(PAGE, {
      route: '/foundation?year=2026',
      mocks: mocks({
        ...FOUNDATION_DISTRIBUTION,
        warnings: [{ kind: 'late' }],
      }),
    });
    try {
      t.ok(
        late
          .text('foundation-dist-headline')
          .startsWith(
            lang === 'vi'
              ? 'Phải phân phối chậm nhất vào ngày 2027-12-31'
              : 'Do rozdysponowania do 31.12.2027'
          ),
        `${lang}: the headline: ${late.text('foundation-dist-headline')}`
      );
      t.ok(
        late
          .text('foundation-warn-late')
          .includes(
            lang === 'vi'
              ? 'chưa được thực hiện đủ đến hết ngày 2026-12-31'
              : 'Od tej kwoty może zostać naliczony podatek 30%.'
          ),
        `${lang}: the late warning`
      );
      t.ok(
        late
          .text('foundation-dist-reason')
          .includes(
            lang === 'vi'
              ? 'thuế trên thu nhập đầu tư ròng'
              : 'podatek od dochodu netto z inwestycji'
          ),
        `${lang}: the excise tax, said as what it is`
      );
    } finally {
      late.unmount();
    }
    const cant = await mountPage(PAGE, {
      route: '/foundation?year=2026',
      mocks: mocks(FOUNDATION_CANT_YET),
    });
    try {
      const and = lang === 'vi' ? ' và ' : ' i ';
      t.ok(
        cant
          .text('foundation-dist-headline')
          .includes(`${m['foundation.dist.clause.opening']}${and}`),
        `${lang}: the clauses joined with "${and.trim()}"`
      );
      t.equal(
        cant.text('foundation-dist-reason'),
        m['foundation.dist.end.openingMore'],
        `${lang}: one ending, "records" once`
      );
    } finally {
      cant.unmount();
    }
  }
  t.end();
});

test('issue 105-7 3: not worked out: the clauses and the ending, in en', async (t) => {
  signIn();
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(FOUNDATION_CANT_YET),
  });
  try {
    t.equal(
      page.text('foundation-dist-headline'),
      "The minimum distribution can't be worked out yet: values are missing for March 2026, last year's undistributed amount isn't known, and other assets (line 1c) aren't known.",
      'the clauses, joined'
    );
    t.equal(
      page.text('foundation-dist-reason'),
      "Ask your preparer for last year's figure; the owner records them below."
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 4: the preparer’s figures: the owner records line 1c; checks at the field', async (t) => {
  signIn();
  posts = [];
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    const m = words('en');
    t.ok(
      page
        .text('foundation-figure-opening')
        .includes("9,000.00 · Recorded by you, from 'Preparer's worksheet"),
      'the recorded carry-in, by you'
    );
    t.ok(
      page
        .text('foundation-figure-otherAssets')
        .includes('1500 - Program-related loans has a balance.'),
      'line 1c: the account with a balance, in its hint'
    );
    t.notOk(
      page.one('foundation-figure-acquisitionDebt'),
      'no line 2: no debt account, none recorded'
    );
    await submit(page, 'foundation-figure-form-otherAssets');
    t.equal(
      page.text('foundation-figure-issue'),
      m['foundation.figures.needAmount'],
      'no amount: asked for at the field'
    );
    t.equal(posts.length, 0, 'nothing sent');
    await setValue(byId(page, 'foundation-figure-otherAssets-amount'), '-5');
    await submit(page, 'foundation-figure-form-otherAssets');
    t.equal(
      page.text('foundation-figure-issue'),
      m['foundation.figures.belowZero']
    );
    await setValue(byId(page, 'foundation-figure-otherAssets-amount'), '0');
    await submit(page, 'foundation-figure-form-otherAssets');
    t.equal(
      page.text('foundation-figure-issue'),
      m['foundation.figures.needSource']
    );
    await setValue(
      byId(page, 'foundation-figure-otherAssets-source'),
      "Preparer's worksheet (synthetic)"
    );
    await submit(page, 'foundation-figure-form-otherAssets');
    t.deepEqual(
      posts.map((p) => [p.form990pfFigure, p.approverKind]),
      [
        [
          {
            fiscalYear: '2026',
            kind: 'otherAssets',
            amount: '0',
            source: "Preparer's worksheet (synthetic)",
          },
          'human',
        ],
      ],
      'one approver action: line 1c for 2026'
    );
    t.equal(
      page.text('foundation-figures-notice'),
      'Recorded for 2026: Other assets (line 1c), 0.00.'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 5: a month’s values: the missing account only, checks, one action, the notice', async (t) => {
  signIn();
  posts = [];
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    const m = words('en');
    t.equal(
      page.text('foundation-record-2026-01-31'),
      m['foundation.values.change'],
      'a valued month: Change values'
    );
    t.equal(
      page.text('foundation-record-2026-03-31'),
      m['foundation.values.record'],
      'a month with a gap: Record values'
    );
    await page.click('foundation-record-2026-03-31');
    t.equal(
      page.byTest('foundation-value').length >= 1,
      true,
      'the form opens'
    );
    await submit(page, 'foundation-values-form-2026-03-31');
    t.equal(
      page.text('foundation-values-issue'),
      m['foundation.values.needOne']
    );
    const value = () => byId(page, 'foundation-2026-03-31-0-value');
    const source = () => byId(page, 'foundation-2026-03-31-0-source');
    await setValue(value(), 'abc');
    await submit(page, 'foundation-values-form-2026-03-31');
    t.equal(
      page.text('foundation-values-issue'),
      fill(m['foundation.values.notAmount'], { value: 'abc' })
    );
    await setValue(value(), '-3');
    await submit(page, 'foundation-values-form-2026-03-31');
    t.equal(
      page.text('foundation-values-issue'),
      m['foundation.values.belowZero'],
      'below zero: said at the field'
    );
    await setValue(value(), '418,250.00');
    await submit(page, 'foundation-values-form-2026-03-31');
    t.equal(
      page.text('foundation-values-issue'),
      fill(m['foundation.values.needSource'], {
        account: '1410 - Investments at cost',
      })
    );
    t.equal(posts.length, 0, 'nothing sent before the checks pass');
    await setValue(source(), 'Custodian A statement, March 2026');
    await submit(page, 'foundation-values-form-2026-03-31');
    t.deepEqual(
      posts.map((p) => p.investmentValuation),
      [
        {
          account: '1410 - Investments at cost',
          asOf: '2026-03-31',
          fairValue: '418250.00',
          source: 'Custodian A statement, March 2026',
        },
      ],
      'one investmentValuation, the commas dropped'
    );
    t.equal(
      page.text('foundation-values-saved'),
      'Recorded for 2026-03-31: 1 value.',
      'the notice, with no fair value pointer'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 6: a server refusal of a value, in the page’s words at its field', async (t) => {
  signIn('pl');
  posts = [];
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(
      FOUNDATION_DISTRIBUTION,
      () =>
        new ApiError(
          422,
          'VALIDATION_ERROR',
          'investmentValuation.source: Say where the value comes from. Nothing was saved.',
          { field: 'investmentValuation.source' }
        )
    ),
  });
  try {
    await page.click('foundation-record-2026-03-31');
    await setValue(byId(page, 'foundation-2026-03-31-0-value'), '1');
    await setValue(byId(page, 'foundation-2026-03-31-0-source'), 'x');
    await submit(page, 'foundation-values-form-2026-03-31');
    t.equal(
      page.text('foundation-values-issue'),
      fill(words('pl')['foundation.values.needSource'], {
        account: '1410 - Investments at cost',
      }),
      'the refusal, mapped by its field, in Polish'
    );
    t.notOk(page.one('foundation-values-error'), 'no English error');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 7: a viewer: the rejected commitment’s own line; no fields', async (t) => {
  signIn('en', 'viewer');
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    const m = words('en');
    t.equal(
      page.byTest('foundation-grant-line')[2] &&
        page
          .text('foundation-grant-GR-0003')
          .includes(
            "its commitment entry was rejected, so it isn't counted."
          ) &&
        !page.text('foundation-grant-GR-0003').includes('Ask your agent'),
      true,
      'the viewer’s rejected line: the fact, no step'
    );
    t.notOk(page.one('foundation-record-2026-03-31'), 'no Record values');
    t.notOk(page.one('foundation-figure-form-otherAssets'), 'no figure fields');
    t.equal(
      page.text('foundation-figures-owner'),
      m['foundation.figures.ownerRecords']
    );
    t.equal(
      page.text('foundation-owner-records'),
      m['foundation.values.ownerRecords']
    );
  } finally {
    page.unmount();
  }
  signIn();
  const owner = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    t.ok(
      owner.text('foundation-grant-GR-0003').includes('Ask your agent'),
      'the owner’s rejected line has the way out'
    );
    t.notOk(
      /\bPC\b|Public charity/.test(owner.text('foundation-grants')),
      'no status code on the page'
    );
  } finally {
    owner.unmount();
  }
  t.end();
});

test('issue 105-7 8: a grant’s history, read on demand, named by its grantee', async (t) => {
  signIn();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    const button = () => page.one('foundation-history-GR-0001')!;
    t.deepEqual(
      [button().props['aria-expanded'], button().props['aria-label']],
      [false, 'History, Reading Bridge (synthetic)'],
      'closed, named by the grantee'
    );
    await page.click('foundation-history-GR-0001');
    t.ok(
      reads.some((r) => r.name === 'grants' && r.query.name === 'GR-0001'),
      'reads the grant'
    );
    t.deepEqual(
      page
        .byTest('foundation-grant-entries')[0]
        .children.filter((c: Any) => c.tag === 'li')
        .map((c: Any) =>
          c.children
            .map((x: Any) => x.text ?? '')
            .join('')
            .trim()
        ),
      [
        'Commitment JV-1004, 2026-03-10, 30,000.00, posted',
        'Payment PAY-1010, 2026-04-15, 15,000.00, posted',
        'Payment PAY-1021, 2026-06-30, 5,000.00, waiting for approval',
      ],
      '{kind} {entry}, {date}, {amount}, {state}'
    );
    t.equal(button().props['aria-expanded'], true, 'open');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 105-7 9: the menu and the years follow the type history', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const f =
    require('../src/lib/foundation') as typeof import('../src/lib/foundation');
  const history = {
    booksStart: '2025-01-01',
    today: '2027-03-01',
    dnnForms: false,
    dnnBooks: false,
    types: [
      {
        organizationType: 'private-foundation',
        from: '2025-01-01',
        to: '2026-12-31',
        dnnForms: false,
        dnnBooks: false,
      },
      {
        organizationType: 'nonprofit',
        from: '2027-01-01',
        to: null,
        dnnForms: false,
        dnnBooks: false,
      },
    ],
  };
  t.ok(
    f.wasFoundation({ organizationType: 'nonprofit' }, history),
    'a foundation in an earlier year keeps the page in the menu'
  );
  t.notOk(
    f.wasFoundation({ organizationType: 'nonprofit' }, null),
    'not a foundation, history unknown: no page'
  );
  t.deepEqual(
    f.foundationYears(history, 2027, false),
    ['2026', '2025'],
    'the years it was a foundation'
  );
  t.deepEqual(
    f.foundationYears(null, 2026, true),
    ['2026', '2025'],
    'history unknown: from 2025 when a foundation today'
  );
  const later = {
    ...history,
    types: [
      { ...history.types[1], from: '2025-01-01', to: '2025-12-31' },
      { ...history.types[0], from: '2026-01-01', to: null },
    ],
  };
  signIn();
  th.typeHistory.companyId = 'sample-pf';
  th.typeHistory.types = later as never;
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2025',
    mocks: mocks(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'not a foundation', {
        reason: 'FORM_990PF_NOT_A_FOUNDATION_YEAR',
      })
    ),
  });
  try {
    t.equal(
      page.text('foundation-not-this-year'),
      "In 2025 this company isn't a private foundation; it's one from 2026-01-01. Choose 2026 or later.",
      'a year from a link: from when, and the way out'
    );
  } finally {
    page.unmount();
    th.clearTypeHistory();
  }
  t.end();
});
