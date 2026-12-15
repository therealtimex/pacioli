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
import { allNodes, mountPage, settle, textOf } from './sfc';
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
      fill(m['foundation.values.needValue'], {
        account: '1410 - Investments at cost',
      }),
      'one field, empty: that account’s value (PRODUCTUX-3 S4-3)'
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

test('issue 105-7 10: PRODUCTUX-3: a rejected commitment is not waiting; its own clause, in en, vi and pl', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const f =
    require('../src/lib/foundation') as typeof import('../src/lib/foundation');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const i18n = require('../src/lib/i18n') as typeof import('../src/lib/i18n');
  const w = (lang: Lang) => ({
    t: (k: string, p?: Record<string, string | number>) =>
      i18n.translate(lang, k, p),
    tn: (k: string, n: number, p?: Record<string, string | number>) =>
      i18n.translateCount(lang, k, n, p),
    amt: (v: string) => v,
    lang,
  });
  const rows = FOUNDATION_GRANTS.grants;
  const waitingRow = { ...rows[2], grant: 'GR-0004', rejected: false };
  const counted = (grants: typeof rows) => ({ ...FOUNDATION_GRANTS, grants });
  t.equal(
    f.grantsHeadline(FOUNDATION_GRANTS, w('en')),
    "2 grants: 45000.00 approved, 20000.00 paid, 25000.00 left to pay; 1 more isn't counted: its commitment entry was rejected.",
    'en: the view counts it as awaiting; the page says rejected'
  );
  t.equal(
    f.grantsHeadline(FOUNDATION_GRANTS, w('vi')),
    '2 khoản tài trợ đã cấp: 45000.00 đã duyệt, 20000.00 đã chi, còn phải chi 25000.00; thêm 1 khoản không được tính vì bút toán cam kết đã bị từ chối.',
    'vi'
  );
  t.equal(
    f.grantsHeadline(FOUNDATION_GRANTS, w('pl')),
    '2 granty: zatwierdzono 45000.00, wypłacono 20000.00, do wypłaty zostało 25000.00; jeszcze 1 grant nie jest liczony, bo zapis zobowiązania odrzucono.',
    'pl'
  );
  t.equal(
    f.grantsHeadline(counted([...rows, waitingRow]), w('en')),
    "2 grants: 45000.00 approved, 20000.00 paid, 25000.00 left to pay; 1 more is waiting for its commitment entry to be approved, so it isn't counted yet; 1 more isn't counted: its commitment entry was rejected.",
    'waiting, then rejected, one full stop'
  );
  t.equal(
    f.grantsHeadline(counted([waitingRow]), w('en')),
    "2 grants: 45000.00 approved, 20000.00 paid, 25000.00 left to pay; 1 more is waiting for its commitment entry to be approved, so it isn't counted yet.",
    'waiting only: as before'
  );
  const none = { ...FOUNDATION_GRANTS.totals, counted: 0 };
  t.equal(
    f.grantsHeadline({ totals: none, grants: [rows[2]] }, w('en')),
    "1 grant isn't counted: its commitment entry was rejected.",
    'only rejected, 1'
  );
  t.equal(
    f.grantsHeadline(
      { totals: none, grants: [rows[2], { ...rows[2], grant: 'x' }] },
      w('pl')
    ),
    '2 granty nie są liczone, bo zapisy zobowiązań odrzucono.',
    'only rejected, pl few'
  );
  t.equal(
    f.grantsHeadline({ totals: none, grants: [rows[2], waitingRow] }, w('en')),
    "1 grant is waiting for its commitment entry to be approved, so it isn't counted yet; 1 more isn't counted: its commitment entry was rejected.",
    'only waiting and rejected'
  );
  const commitment = {
    kind: 'commitment' as const,
    entry: 'JV-1006',
    date: '2026-05-20',
    amount: '8000.00',
    state: 'waiting' as const,
  };
  t.equal(
    f.entryWords(commitment, w('en'), { rejected: true }),
    'Commitment JV-1006, 2026-05-20, 8000.00, rejected',
    'History: a rejected commitment says rejected'
  );
  t.equal(
    f.entryWords(commitment, w('en')),
    'Commitment JV-1006, 2026-05-20, 8000.00, waiting for approval',
    'a waiting one still waits'
  );
  t.equal(
    f.entryWords(commitment, w('pl'), { rejected: true }),
    'Zobowiązanie JV-1006, 20.05.2026, 8000.00, odrzucone',
    'pl: History dates the Polish way (S3-2)'
  );
  t.ok(
    f
      .distributionWords(FOUNDATION_DISTRIBUTION, w('pl'))
      .notes.some((n) => n.includes('na koniec miesięcy do 28.02.2026')),
    'pl: the year in progress, to the month end date (S3-1)'
  );
  const noTax = f.distributionWords(
    { ...FOUNDATION_DISTRIBUTION, partX: { line2c: '0.00' } },
    w('en')
  ).reason!;
  t.ok(
    !noTax.includes('excise') &&
      noTax.startsWith(
        '5% of the average value of investments and cash not used for charitable work: 20500.00; less what was distributed'
      ),
    'no excise tax: no clause (S4-1)'
  );
  t.ok(
    f
      .distributionWords(FOUNDATION_DISTRIBUTION, w('en'))
      .reason!.includes('; less the excise tax, 310.00;'),
    'an excise tax: its clause'
  );
  t.equal(
    f.valuesFormIssue(
      [{ account: '1410 - Investments at cost', fairValue: '', source: '' }],
      w('en').t
    )?.words,
    'Enter the value for 1410 - Investments at cost.',
    'one field, empty: that account’s value (S4-3, S4-4)'
  );
  t.end();
});

test('issue 105-7 11: PRODUCTUX-3: the page: History rejected, Change this figure, a year that isn’t a foundation year', async (t) => {
  signIn();
  const page = await mountPage(PAGE, {
    route: '/foundation?year=2026',
    mocks: mocks(),
  });
  try {
    t.ok(
      page
        .text('foundation-grants-headline')
        .endsWith("1 more isn't counted: its commitment entry was rejected."),
      'the page’s headline: rejected, not waiting'
    );
    t.notOk(
      page.text('foundation-grants-headline').includes('waiting'),
      'no waiting clause for a rejected commitment'
    );
    t.ok(
      page
        .text('foundation-grant-GR-0003')
        .includes("if the board's decision stands."),
      'the owner’s rejected line ends with a full stop (S4-2)'
    );
    const button = page.one('foundation-history-GR-0001')!;
    t.equal(
      button.props['aria-controls'],
      'foundation-grant-entries-0',
      'History points at its list (S4-6)'
    );
    t.ok(
      page.where('id', 'foundation-grant-entries-0')[0],
      'the list is there'
    );
    // S3-4: the recorded carry-in: its line and "Change this figure".
    t.notOk(
      page.one('foundation-figure-form-opening'),
      'a recorded figure: no open form'
    );
    t.equal(
      page.text('foundation-figure-change-opening'),
      'Change this figure'
    );
    t.ok(
      page.one('foundation-figure-form-otherAssets'),
      'a figure not yet recorded keeps its form'
    );
    await page.click('foundation-figure-change-opening');
    t.ok(page.one('foundation-figure-form-opening'), 'Change opens the form');
    t.equal(
      byId(page, 'foundation-figure-opening-amount')?.props.value,
      '9000.00',
      'prefilled with the recorded figure'
    );
    t.equal(
      byId(page, 'foundation-figure-opening-source')?.props.placeholder,
      "Preparer's worksheet for the 2025 return",
      'the carry-in’s example names last year’s return (S4-5)'
    );
    t.equal(
      byId(page, 'foundation-figure-otherAssets-source')?.props.placeholder,
      "Preparer's worksheet for the 2026 return",
      'line 1c’s example names this year’s return (S4-5)'
    );
    await page.click('foundation-figure-cancel-opening');
    t.notOk(page.one('foundation-figure-form-opening'), 'Cancel closes it');
    t.ok(page.one('foundation-figure-change-opening'), 'the button is back');
  } finally {
    page.unmount();
  }
  th.typeHistory.companyId = 'sample-pf';
  th.typeHistory.types = {
    booksStart: '2025-01-01',
    today: '2026-12-01',
    dnnForms: false,
    dnnBooks: false,
    types: [
      {
        organizationType: 'nonprofit',
        from: '2025-01-01',
        to: '2025-12-31',
        dnnForms: false,
        dnnBooks: false,
      },
      {
        organizationType: 'private-foundation',
        from: '2026-01-01',
        to: null,
        dnnForms: false,
        dnnBooks: false,
      },
    ],
  } as never;
  const other = await mountPage(PAGE, {
    route: '/foundation?year=2025',
    mocks: mocks(),
  });
  try {
    t.ok(other.one('foundation-not-this-year'), 'the line');
    t.notOk(other.one('foundation-distribution'), 'no tracker (S3-3)');
    t.notOk(other.one('foundation-figures'), 'no figures card');
    t.notOk(other.one('foundation-values'), 'no month values');
    t.ok(other.one('foundation-grants'), 'Grants, which lists grants to date');
  } finally {
    other.unmount();
    th.clearTypeHistory();
  }
  t.end();
});

/**
 * Task ga8 (G3, issue 169): the page on the Report template. Each read is
 * held, failed or answered on its own.
 */
type ReadMode = 'hold' | 'fail' | 'ok';
function readMocks(modes: Record<string, ReadMode>) {
  const asked: string[] = [];
  const answer = (name: string, out: () => unknown) => {
    asked.push(name);
    const mode = modes[name] ?? 'ok';
    if (mode === 'hold') return new Promise(() => {});
    if (mode === 'fail')
      return Promise.reject(
        new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
      );
    return Promise.resolve(out());
  };
  const api = {
    view: (_token: string, name: string) =>
      answer(name, () =>
        name === 'form-990pf-distribution'
          ? { distribution: FOUNDATION_DISTRIBUTION }
          : name === 'investment-values'
          ? { investmentValues: FOUNDATION_VALUES }
          : { grants: FOUNDATION_GRANTS }
      ),
  };
  return {
    asked,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
    },
  };
}
const READS = ['form-990pf-distribution', 'investment-values', 'grants'];
const all = (mode: ReadMode) =>
  Object.fromEntries(READS.map((r) => [r, mode])) as Record<string, ReadMode>;
const stateOf = (page: Page) =>
  page.where('class', 'ui-state').map((n) => String(n.props['data-state']));
const flatText = (n: TestNode | null | undefined): string =>
  n ? textOf(n) : '';
async function until(ok: () => boolean) {
  for (let i = 0; i < 40 && !ok(); i++) await settle(2);
}

test('task ga8 1: the title is PageHeader’s, back to Reports; the year in its own bar; the preview an attention; loading while it reads', async (t) => {
  signIn();
  const { mocks: m } = readMocks(all('hold'));
  const page = await mountPage(PAGE, { route: '/foundation', mocks: m });
  try {
    const en = words('en');
    const h1s = allNodes(page.root).filter((n) => n.tag === 'h1');
    t.deepEqual(
      [
        h1s.length,
        flatText(h1s[0]).trim(),
        flatText(page.one('page-back')).includes(en['nav.reports']),
        !!page.one('foundation-period')?.children?.length,
        String(page.one('foundation-preview')?.props['data-level']),
        stateOf(page),
      ],
      [1, en['foundation.title'], true, true, 'attention', ['loading']],
      'one h1, PageHeader’s; back to Reports; the year bar; the preview’s level; StateBlock loading'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 2: all three reads failing is StateBlock’s error, in words without the code; Try again reads all three again', async (t) => {
  signIn();
  const modes = all('fail');
  const r = readMocks(modes);
  const page = await mountPage(PAGE, { route: '/foundation', mocks: r.mocks });
  try {
    await until(() => stateOf(page).includes('error'));
    const block = page.where('data-state', 'error')[0];
    const said = flatText(block);
    t.deepEqual(
      [
        stateOf(page),
        said.includes('The server is busy.'),
        said.includes('UNAVAILABLE'),
      ],
      [['error'], true, false],
      'failed, said in words, no code'
    );
    Object.assign(modes, all('ok'));
    const before = r.asked.length;
    await page.click('state-retry');
    await until(() => stateOf(page).includes('ready'));
    t.deepEqual(
      [
        r.asked.slice(before).sort(),
        stateOf(page),
        !!page.one('foundation-grants'),
      ],
      [[...READS].sort(), ['ready'], true],
      'Try again reads the three again, and the page shows'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 3: one read failing leaves the page ready, with that failure at its card in words, and the others shown', async (t) => {
  signIn();
  const r = readMocks({ ...all('ok'), grants: 'fail' });
  const page = await mountPage(PAGE, { route: '/foundation', mocks: r.mocks });
  try {
    await until(() => stateOf(page).includes('ready'));
    const grants = flatText(page.one('foundation-grants'));
    t.deepEqual(
      [
        stateOf(page),
        grants.includes('The server is busy.'),
        grants.includes('UNAVAILABLE'),
        !!page.one('foundation-dist-headline'),
      ],
      [['ready'], true, false, true],
      'ready; the grants card says it failed, in words; the distribution shows'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga8 4: a year it wasn’t a foundation is a note; the page is the route’s width (no width of its own)', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const text = fs.readFileSync(PAGE, 'utf8');
  const main = /<main\b[^>]*class="([^"]*)"/.exec(text)?.[1] ?? '';
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nav = require('../src/lib/nav') as typeof import('../src/lib/nav');
  t.deepEqual(
    [/max-w-|mx-auto/.test(main), nav.PAGE_WIDTHS.foundation],
    [false, '72'],
    'no width class of its own (AppShell set the width anyway: 72 rem, left-aligned)'
  );
  t.ok(
    /<Notice\s[^>]*level="note"[^>]*data-test="foundation-not-this-year"|<Notice\s+v-if="notThisYear"\s+level="note"/.test(
      text
    ),
    '"not a foundation that year" is a note'
  );
  t.end();
});

test('task ga8 5: what has been read shows while the rest is read; one failure with the rest still out is not yet a failed page', async (t) => {
  signIn();
  const shown = readMocks({
    'form-990pf-distribution': 'ok',
    'investment-values': 'hold',
    grants: 'hold',
  });
  const a = await mountPage(PAGE, { route: '/foundation', mocks: shown.mocks });
  try {
    await until(() => !!a.one('foundation-dist-headline'));
    t.deepEqual(
      [stateOf(a), !!a.one('foundation-dist-headline')],
      [['ready'], true],
      'the distribution answered, the others still out: ready, the distribution shown'
    );
    t.deepEqual(
      [
        !!a.one('foundation-dist-loading'),
        !!a.one('foundation-values-loading'),
        !!a.one('foundation-grants-loading'),
      ],
      [false, true, true],
      'Product/UX ga8 ask 2 S4-1: the cards still reading show loading, not an empty box'
    );
  } finally {
    a.unmount();
  }
  const failedOne = readMocks({
    'form-990pf-distribution': 'fail',
    'investment-values': 'hold',
    grants: 'hold',
  });
  const b = await mountPage(PAGE, {
    route: '/foundation',
    mocks: failedOne.mocks,
  });
  try {
    for (let i = 0; i < 10; i++) await settle(2);
    t.deepEqual(
      stateOf(b),
      ['loading'],
      'one read failed, two still out: still loading, not failed'
    );
  } finally {
    b.unmount();
  }
  t.end();
});
