/**
 * issue 143 (task set4; Product/UX PRODUCTUX-1): the tax depreciation card
 * on the Form 1120 and Form 1120-S pages, and its row in Settings' Tax
 * group, the server mocked, synthetic figures only (shared rule 9).
 * - the three statuses: saved (the figure first, its source and day
 *   under it, S4-1), from the link (over a saved figure, or nothing saved),
 *   none;
 * - the owner: Set (the fields only), Change (a figure or the books'
 *   depreciation, Q3), the link's figure prefilled with the source empty
 *   (Q4), the AAA line on Form 1120-S only, the body POSTed, the notices
 *   (saved, cleared naming the old figure, nothing changed, S4-3), the
 *   refusals at their field, Cancel and Esc;
 * - focus (S3-2): Set → the first empty field, Save → the notice, a
 *   refusal → its field, Cancel → back to Set/Change, "Use the saved
 *   figure" → the status line;
 * - a named approver or viewer: no Set, a figure for this view and Show,
 *   a figure that isn't one said and Show waits;
 * - Settings: the row's value, its form named, Open at the latest year.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { TaxDepreciationFrom } from '../src/lib/form1120';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { FORM_1120S_CORP } from '../gallery/sample/form1120s';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const CARD = path.join(src, 'components/TaxDepreciationCard.vue');
const GROUP = path.join(src, 'components/TaxGroup.vue');
const PAGE_S = path.join(src, 'pages/Form1120S.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const VIEWER_TOKEN = 'synthetic-viewer-key';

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
function as(who: 'owner' | 'viewer', lang: Lang = 'en') {
  const s = ses();
  if (who === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else s.signIn(VIEWER_TOKEN, 'Sample Viewer', 'viewer', null, 'v1');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample S (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample S',
      currency: 'USD',
      country: 'United States',
      organizationType: 's-corp',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const w = (key: string, vars: Record<string, string | number> = {}) =>
  en()[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const usd = async () => {
  const fmt = await import('../src/lib/format');
  return (v: string) => fmt.amt(v, 'USD');
};
const day = async (d: string) => (await import('../src/lib/format')).day(d);

const SAVED_FIGURE = {
  amount: '7000.00',
  source: 'Form 4562, 2025, from our preparer (sample)',
  savedOn: '2026-02-10',
  actionId: 'APA-0201',
};
const NONE: TaxDepreciationFrom = { from: 'none', saved: null, note: '' };
const SAVED: TaxDepreciationFrom = {
  from: 'saved',
  saved: SAVED_FIGURE,
  note: '',
};
const LINK_OVER_SAVED: TaxDepreciationFrom = {
  from: 'argument',
  saved: SAVED_FIGURE,
  note: '',
};
const LINK_ONLY: TaxDepreciationFrom = {
  from: 'argument',
  saved: null,
  note: '',
};

/** What the card POSTed, and what the server answers next. */
let posts: Record<string, unknown>[] = [];
let answer: () => unknown = () => ({});
function mocks() {
  const api = {
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api,
      token: () => OWNER_TOKEN,
      handleError,
    },
  };
}
const changed = (amount: string | null, source: string | null = null) => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0202',
  taxDepreciationRequest: {
    taxYear: '2025',
    changed: true,
    actionId: 'APA-0202',
    saved: amount === null ? null : { amount, source },
    words: '',
  },
});

/** Focus: document.getElementById(id).focus() records the id. */
let focused: string[] = [];
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  return () => (doc.getElementById = was);
}

let emitted: [string, unknown?][] = [];
async function card(
  from: TaxDepreciationFrom,
  o: {
    figure?: string | null;
    owner?: boolean;
    sCorp?: boolean;
    lang?: Lang;
  } = {}
) {
  as(o.owner === false ? 'viewer' : 'owner', o.lang);
  emitted = [];
  const figure =
    o.figure !== undefined
      ? o.figure
      : from.from === 'saved'
      ? from.saved?.amount ?? null
      : null;
  return mountPage(CARD, {
    props: {
      year: '2025',
      line: o.sCorp ? '14' : '20',
      figure,
      from,
      currency: 'USD',
      owner: o.owner ?? true,
      sCorp: o.sCorp ?? false,
      onSaved: () => emitted.push(['saved']),
      onUseSaved: () => emitted.push(['use-saved']),
      onShow: (a: unknown) => emitted.push(['show', a]),
    },
    mocks: mocks(),
    route: '/form-1120?taxYear=2025',
  });
}
async function type(root: TestNode, id: string, value: string) {
  const input = allNodes(root).find(
    (n) => n.tag === 'input' && n.props.id === id
  );
  if (!input || typeof input.props.onInput !== 'function')
    throw new Error(`no input #${id}`);
  (input.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(2);
}
const valueOf = (root: TestNode, id: string) =>
  allNodes(root).find((n) => n.tag === 'input' && n.props.id === id)?.props
    .value;
async function submit(page: { one(id: string): TestNode | null }, id: string) {
  await (page.one(id)!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(6);
}

test('issue 143 1: the three statuses: saved (figure, then source and day), from the link, none', async (t) => {
  const money = await usd();
  const saved = await card(SAVED);
  t.deepEqual(
    [
      flat(saved.one('tax-dep-line')),
      flat(saved.one('tax-dep-more')),
      flat(saved.one('tax-dep-open')),
      saved.one('tax-dep-use-saved'),
    ],
    [
      w('taxDep.saved', { line: '20', year: '2025', amount: money('7000.00') }),
      w('taxDep.savedFrom', {
        source: SAVED_FIGURE.source,
        date: await day('2026-02-10'),
      }),
      'Change',
      null,
    ],
    'saved: the figure first, its source and day under it; Change'
  );
  t.ok(
    String(saved.one('tax-dep-more')?.props.class)
      .split(' ')
      .includes('text-text-muted'),
    'PRODUCTUX-2 S3-1: the source line muted, with a class the build makes'
  );
  saved.unmount();

  const over = await card(LINK_OVER_SAVED, { figure: '7500.00' });
  t.deepEqual(
    [
      flat(over.one('tax-dep-line')),
      flat(over.one('tax-dep-more')),
      flat(over.one('tax-dep-use-saved')),
    ],
    [
      w('taxDep.fromLink', { line: '20', amount: money('7500.00') }),
      w('taxDep.fromLinkSaved', { year: '2025', amount: money('7000.00') }),
      en()['taxDep.useSaved'],
    ],
    'from the link over a saved figure: both said; “Use the saved figure”'
  );
  over.unmount();

  const link = await card(LINK_ONLY, { figure: '7500.00' });
  t.deepEqual(
    [flat(link.one('tax-dep-more')), flat(link.one('tax-dep-use-saved'))],
    [
      w('taxDep.fromLinkNone', { year: '2025' }),
      en()['f1120.useBooksDepreciation'],
    ],
    'from the link, nothing saved: “Use the books’ depreciation”'
  );
  link.unmount();

  const none = await card(NONE, { sCorp: true });
  t.deepEqual(
    [
      flat(none.one('tax-dep-line')),
      none.one('tax-dep-more'),
      flat(none.one('tax-dep-open')),
      none.one('tax-dep-form'),
    ],
    [w('taxDep.none', { line: '14', year: '2025' }), null, 'Set', null],
    'none (Form 1120-S): line 14 is the books’; Set, the form closed'
  );
  none.unmount();
});

test('issue 143 2: the owner sets a figure: the fields only, the body POSTed, the notice takes focus', async (t) => {
  const money = await usd();
  focused = [];
  const back = watchFocus();
  posts = [];
  answer = () =>
    changed('7000.00', 'Form 4562, 2025, from our preparer (sample)');
  const page = await card(NONE);
  await page.click('tax-dep-open');
  await settle(2);
  t.deepEqual(
    [
      !!page.one('tax-dep-form'),
      page.one('tax-dep-choice-figure'),
      page.one('tax-dep-aaa'),
      focused[focused.length - 1],
    ],
    [true, null, null, 'tax-dep-amount'],
    'Set: the two fields, no choice, no AAA line (Form 1120); the amount takes focus'
  );

  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-issue')), posts.length, focused.at(-1)],
    [en()['taxDep.needAmount'], 0, 'tax-dep-amount'],
    'no amount: said, nothing sent, the amount takes focus'
  );
  const fieldOf = (id: string) =>
    allNodes(page.root).find(
      (n) =>
        n.props.class === 'space-y-1' &&
        n.children.some((c) => c.props.id === id)
    );
  t.deepEqual(
    [
      allNodes(fieldOf('tax-dep-amount')!).some(
        (n) => n.props['data-test'] === 'tax-dep-issue'
      ),
      allNodes(fieldOf('tax-dep-source')!).some(
        (n) => n.props['data-test'] === 'tax-dep-issue'
      ),
      page.one('tax-dep-issue')?.props.id,
    ],
    [true, false, 'tax-dep-issue'],
    'PRODUCTUX-2 S3-3: the amount’s refusal under the amount, not the source; aria-describedby’s id'
  );
  await type(page.root, 'tax-dep-amount', '7,000.00');
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-issue')), posts.length, focused.at(-1)],
    [w('taxDep.needSource', { year: '2025' }), 0, 'tax-dep-source'],
    'no source: said, nothing sent, the source takes focus'
  );
  t.ok(
    allNodes(fieldOf('tax-dep-source')!).some(
      (n) => n.props['data-test'] === 'tax-dep-issue'
    ) && page.byTest('tax-dep-issue').length === 1,
    'and the source’s under the source, once'
  );
  await type(page.root, 'tax-dep-source', 'x'.repeat(141));
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-issue')), posts.length],
    [en()['taxDep.sourceTooLong'], 0],
    'a source over 140 characters: said, nothing sent'
  );

  await type(
    page.root,
    'tax-dep-source',
    '  Form 4562, 2025, from our preparer (sample) '
  );
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    posts,
    [
      {
        taxDepreciation: {
          taxYear: '2025',
          amount: '7000.00',
          source: 'Form 4562, 2025, from our preparer (sample)',
        },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: w('taxDep.reason', { year: '2025' }),
      },
    ],
    'Save: one POST, the amount as the server takes it, the source trimmed, the owner’s reason'
  );
  t.deepEqual(
    [
      flat(page.one('tax-dep-notice')),
      page.one('tax-dep-form'),
      emitted,
      focused.at(-1),
    ],
    [
      w('taxDep.savedNotice', { year: '2025', amount: money('7000.00') }),
      null,
      [['saved']],
      'tax-dep-notice',
    ],
    'saved: the notice, the form closed, the page told; the notice takes focus'
  );
  page.unmount();
  back();
});

test('issue 143 3: Change: a figure or the books’ depreciation (Q3); clearing names the old figure; nothing changed says so', async (t) => {
  const money = await usd();
  posts = [];
  answer = () => changed(null);
  const page = await card(SAVED, { sCorp: true });
  await page.click('tax-dep-open');
  await settle(2);
  t.deepEqual(
    [
      valueOf(page.root, 'tax-dep-amount'),
      valueOf(page.root, 'tax-dep-source'),
      !!page.one('tax-dep-choice-books'),
      flat(page.one('tax-dep-aaa')),
    ],
    ['7000.00', SAVED_FIGURE.source, true, w('taxDep.aaa', { year: '2025' })],
    'Change: prefilled with the saved figure; the choice; the AAA line (Form 1120-S)'
  );
  (page.one('tax-dep-choice-books')!.props.onChange as () => void)();
  await settle(2);
  t.notOk(page.one('tax-dep-amount'), 'the books’ depreciation: no fields');
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    posts.map((p) => p.taxDepreciation),
    [{ taxYear: '2025', amount: null }],
    'the books’: amount null, no source'
  );
  t.equal(
    flat(page.one('tax-dep-notice')),
    w('taxDep.clearedNotice', {
      line: '14',
      year: '2025',
      amount: money('7000.00'),
      source: SAVED_FIGURE.source,
    }),
    'cleared: the old figure named'
  );
  page.unmount();

  posts = [];
  answer = () => ({
    ...changed('7000.00', SAVED_FIGURE.source),
    changed: false,
    taxDepreciationRequest: { taxYear: '2025', changed: false },
  });
  const same = await card(SAVED);
  await same.click('tax-dep-open');
  await settle(2);
  await submit(same, 'tax-dep-form');
  t.equal(
    flat(same.one('tax-dep-notice')),
    w('taxDep.sameNotice', { year: '2025' }),
    'the same figure again: “nothing changed” (S4-3)'
  );
  same.unmount();
});

test('issue 143 4: the link’s figure prefills the amount, the source empty (Q4); refusals at their field; Cancel and Esc', async (t) => {
  focused = [];
  const back = watchFocus();
  posts = [];
  const page = await card(LINK_OVER_SAVED, { figure: '7500.00' });
  await page.click('tax-dep-open');
  await settle(2);
  t.deepEqual(
    [
      valueOf(page.root, 'tax-dep-amount'),
      valueOf(page.root, 'tax-dep-source'),
      focused.at(-1),
    ],
    ['7500.00', '', 'tax-dep-source'],
    'the link’s amount, the source empty; the first empty field takes focus'
  );
  await type(page.root, 'tax-dep-source', 'Form 4562 (sample)');
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'source: no source', {
      field: 'taxDepreciation',
      reason: 'TAX_DEPRECIATION_NO_SOURCE',
    });
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-issue')), focused.at(-1), emitted],
    [w('taxDep.needSource', { year: '2025' }), 'tax-dep-source', []],
    'the server’s refusal of the source: said at it, focus there, nothing told'
  );
  answer = () =>
    new ApiError(400, 'VALIDATION_ERROR', 'amount: not an amount', {
      field: 'taxDepreciation',
      reason: 'TAX_DEPRECIATION_NOT_AN_AMOUNT',
    });
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-issue')), focused.at(-1)],
    [en()['taxDep.needAmount'], 'tax-dep-amount'],
    'the server’s refusal of the amount: said at it'
  );
  answer = () =>
    new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'On 31 Dec 2025 this company is not a corporation.',
      { reason: 'TAX_DEPRECIATION_NOT_A_CORPORATION' }
    );
  await submit(page, 'tax-dep-form');
  t.deepEqual(
    [flat(page.one('tax-dep-error')), page.one('tax-dep-issue')],
    [
      'BUSINESS_RULE_VIOLATION: On 31 Dec 2025 this company is not a corporation.',
      null,
    ],
    'another refusal: the server’s words, in the form'
  );

  await page.click('tax-dep-cancel');
  await settle(2);
  t.deepEqual(
    [page.one('tax-dep-form'), focused.at(-1)],
    [null, 'tax-dep-open'],
    'Cancel: closed, focus back on Change'
  );
  await page.click('tax-dep-open');
  await settle(2);
  (page.one('tax-dep-form')!.props.onKeydown as (e: unknown) => void)({
    key: 'Escape',
    preventDefault() {},
  });
  await settle(2);
  t.deepEqual(
    [page.one('tax-dep-form'), focused.at(-1)],
    [null, 'tax-dep-open'],
    'Esc: the same'
  );

  await page.click('tax-dep-use-saved');
  await settle(2);
  t.deepEqual(
    [emitted, focused.at(-1)],
    [[['use-saved']], 'tax-dep-status'],
    '“Use the saved figure”: the page told; the status line takes focus'
  );
  page.unmount();
  back();
});

test('issue 143 5: a named approver or viewer: no Set; a figure for this view, and Show', async (t) => {
  const page = await card(NONE, { owner: false });
  t.deepEqual(
    [
      page.one('tax-dep-open'),
      !!page.one('tax-dep-view-form'),
      flat(page.one('tax-dep-not-owner')),
    ],
    [null, true, en()['taxDep.notOwner']],
    'no Set; the one-off field; only the owner saves'
  );
  await type(page.root, 'tax-dep-view', '7.000,5');
  t.ok(
    page.one('tax-dep-view-bad') && page.one('tax-dep-show')?.props.disabled,
    'a figure that isn’t one: said, Show waits'
  );
  await submit(page, 'tax-dep-view-form');
  t.deepEqual(emitted, [], 'and nothing is shown');
  await type(page.root, 'tax-dep-view', '7,000.00');
  await submit(page, 'tax-dep-view-form');
  t.deepEqual(
    emitted,
    [['show', '7000.00']],
    'Show: the figure, for this view'
  );
  await type(page.root, 'tax-dep-view', '');
  await submit(page, 'tax-dep-view-form');
  t.deepEqual(emitted.at(-1), ['show', null], 'empty: none');
  t.notOk(page.one('tax-dep-form'), 'never the owner’s form');
  page.unmount();

  const linked = await card(LINK_ONLY, { owner: false, figure: '7500.00' });
  t.equal(
    valueOf(linked.root, 'tax-dep-view'),
    '7500.00',
    'the link’s figure in the field'
  );
  t.ok(linked.one('tax-dep-use-saved'), 'the way back is theirs too');
  linked.unmount();
});

test('issue 143 6: the words in vi and pl: no key shown as itself', async (t) => {
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const page = await card(LINK_OVER_SAVED, {
      figure: '7500.00',
      sCorp: true,
      lang,
    });
    await page.click('tax-dep-open');
    await settle(2);
    const text = flat(page.root);
    t.notOk(/taxDep\.|f1120\./.test(text), `${lang}: every word found`);
    t.notEqual(
      flat(page.one('tax-dep-line')),
      w('taxDep.fromLink', { line: '14', amount: '$7,500.00' }),
      `${lang}: not the English`
    );
    page.unmount();
  }
  for (const key of Object.keys(en()).filter(
    (k) => k.startsWith('taxDep.') || k.startsWith('settings.taxDep.')
  )) {
    const plural = /\.(one|other|few|many)$/.test(key);
    const base = key.replace(/\.(one|other|few|many)$/, '');
    for (const lang of ['vi', 'pl'] as Lang[]) {
      const has = plural ? `${base}.other` in words(lang) : key in words(lang);
      if (!has) t.fail(`${lang} lacks ${key}`);
    }
  }
  t.pass('every taxDep word in vi and pl');
});

test('issue 143 6b (PRODUCTUX-2 S3-2): a notice goes when a link’s figure arrives, and stays through the save’s own read', async (t) => {
  as('owner');
  posts = [];
  answer = () => ({
    ...changed('7000.00', SAVED_FIGURE.source),
    changed: false,
    taxDepreciationRequest: { taxYear: '2025', changed: false },
  });
  const reads: Record<string, unknown>[] = [];
  const m = mocks();
  const api = {
    ...(m['lib/useApi'].api as Record<string, unknown>),
    view: async (_t: string, _n: string, q: Any = {}) => {
      reads.push(q);
      return {
        form1120s: q.taxDepreciation
          ? {
              ...FORM_1120S_CORP,
              taxDepreciation: q.taxDepreciation,
              taxDepreciationFrom: LINK_OVER_SAVED,
            }
          : {
              ...FORM_1120S_CORP,
              taxDepreciation: '7000.00',
              taxDepreciationFrom: SAVED,
            },
      };
    },
  };
  const page = await mountPage(PAGE_S, {
    route: '/form-1120-s?taxYear=2025',
    mocks: { ...m, 'lib/useApi': { ...m['lib/useApi'], api } },
  });
  await page.click('tax-dep-open');
  await settle(2);
  await submit(page, 'tax-dep-form');
  await settle(4);
  t.deepEqual(
    [flat(page.one('tax-dep-notice')), reads.length],
    [w('taxDep.sameNotice', { year: '2025' }), 2],
    'the save’s notice, kept through the one read after it'
  );
  await page.push('/form-1120-s?taxYear=2025&taxDepreciation=7500.00');
  await settle(4);
  t.deepEqual(
    [
      page.one('tax-dep-notice'),
      page.text('tax-dep-line').includes('7,500.00'),
    ],
    [null, true],
    'a link’s figure arrives: the old notice is gone'
  );
  page.unmount();
});

test('issue 143 7: Settings’ Tax group: the row for a US corporation, its form named, Open at the latest saved year', async (t) => {
  const money = await usd();
  const years = [
    { ...SAVED_FIGURE, taxYear: '2026', amount: '7000.00' },
    { ...SAVED_FIGURE, taxYear: '2025', amount: '4000.00' },
  ];
  const mount = async (taxDep: unknown, sCorp: boolean) => {
    as('owner');
    return mountPage(GROUP, {
      props: {
        microGroup: null,
        thisYearStart: '2026-01-01',
        household: null,
        cit: null,
        taxDep,
        sCorp,
        owner: true,
        reload: () => Promise.resolve(true),
      },
      mocks: mocks(),
      route: '/settings',
    });
  };
  const s = await mount({ years }, true);
  const row = s
    .byTest('setting')
    .find((n) =>
      flat(n).includes(w('settings.taxDep.title', { form: '1120-S' }))
    );
  t.ok(row, 'an S corporation: the row names Form 1120-S');
  t.equal(
    flat(allNodes(row!).find((n) => n.props['data-test'] === 'setting-value')),
    `${w('settings.taxDep.value', {
      year: '2026',
      amount: money('7000.00'),
    })} (and 1 earlier year)`,
    'the latest year, and how many earlier'
  );
  const open = allNodes(row!).find(
    (n) => n.props['data-test'] === 'setting-open'
  );
  t.deepEqual(
    [open?.props.href, flat(open)],
    ['/form-1120-s?taxYear=2026', 'Form 1120-S'],
    'Open: the 1120-S page at the latest saved year'
  );
  t.notOk(
    allNodes(row!).some((n) => n.props['data-test'] === 'setting-change'),
    'read only: one editor, on the page'
  );
  s.unmount();

  const c = await mount({ years: [] }, false);
  const cRow = c
    .byTest('setting')
    .find((n) =>
      flat(n).includes(w('settings.taxDep.title', { form: '1120' }))
    );
  t.deepEqual(
    [
      flat(
        allNodes(cRow!).find((n) => n.props['data-test'] === 'setting-value')
      ),
      allNodes(cRow!).find((n) => n.props['data-test'] === 'setting-open')
        ?.props.href,
    ],
    [en()['settings.taxDep.unset'], '/form-1120'],
    'a C corporation, nothing saved: said; Open at the form’s own year'
  );
  c.unmount();

  const none = await mount(null, false);
  t.equal(none.byTest('setting').length, 0, 'no figures key: no row, no group');
  none.unmount();
});

test('issue 143: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
