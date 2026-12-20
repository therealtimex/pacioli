/**
 * Issue 120 (task cs1, c2b's D9; Product/UX PRODUCTUX-1): Singapore's Form
 * C-S account lists row in Settings' Tax group (SgCitListsRow in TaxGroup),
 * the server mocked, a synthetic Singapore-shaped chart (rule 9).
 *
 * 1. Closed: a line per list, its names and the day saved, "none" for an
 *    empty one; outside Singapore no row (Vietnam's CIT row as before).
 * 2. Open: the chart read once; each list offers only its kinds (no Tax
 *    Expenses, no Direct Income, nor a group above or under them); a
 *    disabled account too, marked (task a5l, Product/UX a5l Q5).
 * 3. One list only: an account another list holds (it, a group above, one
 *    under) is disabled, "In <list>" inside its label.
 * 4. A ticked group shows its accounts ticked and disabled (S3-1); untick
 *    it and they're back; only the group is sent.
 * 5. Save: the three lists, the reason and the owner's act; the saved and
 *    unchanged words; the settings read again.
 * 6. A refusal at a list: its words at that fieldset, focused, the row
 *    open; another error: the row's Alert.
 * 7. A saved name the chart doesn't have: said, Leave out drops it.
 * 8. A named approver or viewer: the lines, no Change.
 * 9. Words: every settings.sgCit key in en, vi and pl, the same
 *    placeholders; each refusal in words (lib/sgCitLists).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import {
  heldElsewhere,
  pickable,
  REFUSALS,
  refusalAt,
  related,
} from '../src/lib/sgCitLists';
import { LANGUAGES } from '../src/locales';
import {
  SG_CIT_CHART,
  SG_CIT_GROUP_AND_STALE,
  SG_CIT_NONE,
  SG_CIT_SAVED,
} from '../gallery/sample/sgCitLists';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import {
  fillRowReason,
  openRow,
  rowHasChange,
  rowOpen,
  saveRow,
} from './settingsRowDriver';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const GROUP = path.resolve(__dirname, '../src/components/TaxGroup.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const VIEWER_TOKEN = 'synthetic-viewer-key';
const ROW = 'sg-cit-lists';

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
    company: { id: 'sample-sg', name: 'Sample SG (sample)', currency: 'SGD' },
    companyView: {
      companyName: 'Sample SG',
      currency: 'SGD',
      country: 'Singapore',
      organizationType: null,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const w = (key: string, vars: Record<string, string> = {}, lang: Lang = 'en') =>
  words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/**
 * Task ga9 (issue 169): what a node keeps whole, as WholeText's nowrap
 * spans (never word joiners, which a copy would carry).
 */
const nowrapIn = (n: TestNode | null | undefined) =>
  n
    ? allNodes(n)
        .filter((x) => /\bwhitespace-nowrap\b/.test(String(x.props.class ?? '')))
        .map(flat)
    : [];
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const day = async (d: string) => (await import('../src/lib/format')).day(d);

/** What the row asked and POSTed; what the server answers next. */
let views: [string, unknown][] = [];
let posts: Any[] = [];
let reloads = 0;
let answer: () => unknown = () => ({});
let chartAnswer: () => unknown = () => ({
  chart: { count: SG_CIT_CHART.length, accounts: SG_CIT_CHART },
  history: null,
});
function mocks() {
  const api = {
    view: async (_token: string, route: string, query: unknown) => {
      views.push([route, query]);
      const out = chartAnswer();
      if (out instanceof Error) throw out;
      return out;
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const changed = (id = 'APA-0410') => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: id,
  sgCitChoicesRequest: { changed: true, actionId: id, words: '' },
});

/** Focus: document.getElementById(id).focus() records the id. */
let focused: string[] = [];
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({
    focus: () => focused.push(id),
    scrollIntoView: () => focused.push(`scroll:${id}`),
    hasAttribute: () => true,
  });
  return () => (doc.getElementById = was);
}

async function mount(
  sgCit: unknown,
  o: { owner?: boolean; lang?: Lang; cit?: unknown } = {}
) {
  as(o.owner === false ? 'viewer' : 'owner', o.lang);
  views = [];
  posts = [];
  reloads = 0;
  return mountPage(GROUP, {
    props: {
      microGroup: null,
      thisYearStart: '2026-04-01',
      household: null,
      cit: o.cit ?? null,
      taxDep: null,
      sgCit,
      owner: o.owner ?? true,
      reload: () => {
        reloads++;
        return Promise.resolve(true);
      },
    },
    mocks: mocks(),
    route: '/settings',
  });
}
type Page = Awaited<ReturnType<typeof mount>>;
const lines = (p: Page) => p.byTest('sg-cit-line').map(flat);
const box = (p: Page, list: string) =>
  p.byTest('sg-cit-list').find((n) => n.props['data-field'] === list) ?? null;
const accountsIn = (p: Page, list: string) =>
  allNodes(box(p, list)!).filter(
    (n) => n.props['data-test'] === 'sg-cit-account'
  );
const names = (p: Page, list: string) =>
  accountsIn(p, list).map((n) => String(n.props['data-account']));
const input = (p: Page, list: string, account: string) =>
  allNodes(
    accountsIn(p, list).find((n) => n.props['data-account'] === account)!
  ).find((n) => n.tag === 'input')!;
const label = (p: Page, list: string, account: string) =>
  flat(accountsIn(p, list).find((n) => n.props['data-account'] === account));
const state = (p: Page, list: string, account: string) => {
  const i = input(p, list, account);
  return [!!i.props.checked, !!i.props.disabled];
};
async function tick(p: Page, list: string, account: string, on: boolean) {
  const i = input(p, list, account);
  (i.props.onChange as (e: unknown) => void)({ target: { checked: on } });
  await settle();
}

test('1: closed, a line per list with its names and day; outside Singapore no row', async (t) => {
  const p = await mount(SG_CIT_SAVED);
  t.deepEqual(
    nowrapIn(p.byTest('sg-cit-line')[0]),
    ['2026-12-03'],
    'Product/UX ask 2 S3-1: the day never splits at its hyphens (a span)'
  );
  t.notOk(
    lines(p).join('').includes('\u2060'),
    'task ga9: no word joiner in the lines'
  );
  t.ok(rowHasChange(p, ROW), 'the owner: Change');
  t.deepEqual(lines(p), [
    `${w('settings.sgCit.line.nonDeductible', {
      list: 'Fines and Penalties, S-Plate Car Expenses',
    })} ${w('settings.sgCit.savedOn', {
      date: await day('2026-12-03'),
    })}`,
    w('settings.sgCit.line.nonTaxable', { list: w('settings.sgCit.none') }),
    `${w('settings.sgCit.line.separateSource', { list: 'Other Income' })} ${w(
      'settings.sgCit.savedOn',
      { date: await day('2026-11-20') }
    )}`,
  ]);
  t.ok(
    flat(p.root).includes(w('settings.sgCit.what')),
    'what the lists do, under them'
  );
  t.equal(views.length, 0, 'the chart isn’t read until the row opens');
  p.unmount();

  const none = await mount(SG_CIT_NONE);
  t.deepEqual(
    lines(none),
    ['nonDeductible', 'nonTaxable', 'separateSource'].map((k) =>
      w(`settings.sgCit.line.${k}`, { list: w('settings.sgCit.none') })
    ),
    'nothing saved: none, no day'
  );
  none.unmount();

  const vn = await mount(null, {
    cit: {
      nonDeductibleAccounts: [],
      interestAccounts: [],
      interestIncomeAccounts: [],
      years: {},
    },
  });
  t.equal(vn.byTest('sg-cit-line').length, 0, 'not Singapore: no lists row');
  t.ok(
    vn.where('data-row', 'cit-choices').length === 1 &&
      vn.where('data-row', ROW).length === 0,
    'Vietnam: its CIT row only'
  );
  vn.unmount();

  const nothing = await mount(null);
  t.equal(nothing.byTest('setting').length, 0, 'no row at all: no group');
  nothing.unmount();
  t.end();
});

test('2: open, the chart read once; each list offers only its kinds', async (t) => {
  const p = await mount(SG_CIT_SAVED);
  await openRow(p, ROW);
  await settle();
  t.deepEqual(views, [['accounts', { includeDisabled: 'true' }]]);
  t.deepEqual(
    names(p, 'nonDeductibleAccounts'),
    [
      'Direct Expenses',
      'Cost of Goods Sold',
      'Indirect Expenses',
      'Fines and Penalties',
      'Let Property Expenses',
      'Office Rent',
      'Old Entertainment',
      'S-Plate Car Expenses',
    ],
    'expenses: no Expenses (it takes in Tax Expenses), no Tax Expenses or under it; a disabled one too (task a5l)'
  );
  // task a5l (cs1 FU 4, Product/UX a5l Q5): offered though no list holds
  // it, marked, and free to tick; an active one is unmarked.
  t.equal(
    label(p, 'nonDeductibleAccounts', 'Old Entertainment'),
    w('settings.sgCit.disabledMark', { name: 'Old Entertainment' }),
    'a disabled account says so in its label'
  );
  t.deepEqual(
    state(p, 'nonDeductibleAccounts', 'Old Entertainment'),
    [false, false],
    'not held, and it can be ticked'
  );
  t.equal(
    label(p, 'nonDeductibleAccounts', 'Office Rent'),
    'Office Rent',
    'an active one: no mark'
  );
  const income = [
    'Indirect Income',
    'Gain on Disposal of FA',
    'Government Grants',
    'Interest Income',
    'Fixed Deposit Interest Earned',
    'Other Income',
  ];
  t.deepEqual(
    names(p, 'nonTaxableAccounts'),
    income,
    'income outside Direct Income'
  );
  t.deepEqual(names(p, 'separateSourceAccounts'), income, 'the same');
  t.deepEqual(
    state(p, 'nonDeductibleAccounts', 'Fines and Penalties'),
    [true, false],
    'a saved name ticked'
  );
  const nd = allNodes(box(p, 'nonDeductibleAccounts')!).find(
    (n) => n.props['data-test'] === 'sg-cit-box'
  );
  t.ok(
    String(nd?.props.class ?? '').includes('sm:max-h-96'),
    'S3-2: the non-deductible box is taller from 640'
  );
  const ni = allNodes(box(p, 'nonTaxableAccounts')!).find(
    (n) => n.props['data-test'] === 'sg-cit-box'
  );
  t.notOk(
    String(ni?.props.class ?? '').includes('max-h-96'),
    'the income boxes aren’t'
  );
  // Closing and opening again doesn't read the chart again.
  p.unmount();

  // task a5l: a disabled account is offered whether a list holds it or
  // not, so an account disabled after the year can be added.
  const offered = pickable(SG_CIT_CHART, 'nonDeductibleAccounts').map(
    (a) => a.name
  );
  t.ok(offered.includes('Old Entertainment'), 'a disabled account: offered');
  t.notOk(
    pickable(SG_CIT_CHART, 'nonTaxableAccounts').some(
      (a) => a.name === 'Old Entertainment'
    ),
    'still only in a list of its own kind'
  );
  t.end();
});

test('3: one list only: another list’s account disabled, “In <list>” in its label', async (t) => {
  const p = await mount(SG_CIT_SAVED);
  await openRow(p, ROW);
  t.deepEqual(state(p, 'nonTaxableAccounts', 'Other Income'), [false, true]);
  t.equal(
    label(p, 'nonTaxableAccounts', 'Other Income'),
    `Other Income (${w('settings.sgCit.inOther', {
      list: w('settings.sgCit.listIn.separateSource'),
    })})`,
    'the list that holds it, read with its name'
  );
  t.deepEqual(
    nowrapIn(
      accountsIn(p, 'nonTaxableAccounts').find(
        (n) => n.props['data-account'] === 'Other Income'
      )
    ),
    ['separate-source'],
    'task w1215 S4-1, ga9: “separate-” / “source” never splits (a span)'
  );
  t.deepEqual(
    state(p, 'nonTaxableAccounts', 'Indirect Income'),
    [false, true],
    'a group above it: disabled too'
  );
  t.deepEqual(
    state(p, 'separateSourceAccounts', 'Other Income'),
    [true, false],
    'its own list: ticked, free'
  );
  await tick(p, 'nonTaxableAccounts', 'Government Grants', true);
  t.deepEqual(
    state(p, 'separateSourceAccounts', 'Government Grants'),
    [false, true],
    'ticking one in a list takes it from the other'
  );
  t.deepEqual(state(p, 'separateSourceAccounts', 'Indirect Income'), [
    false,
    true,
  ]);
  p.unmount();
  t.ok(
    related(SG_CIT_CHART, 'Fixed Deposit Interest Earned', 'Indirect Income') &&
      related(
        SG_CIT_CHART,
        'Indirect Income',
        'Fixed Deposit Interest Earned'
      ) &&
      !related(SG_CIT_CHART, 'Other Income', 'Government Grants'),
    'related: above or under, any depth; siblings aren’t'
  );
  t.equal(
    heldElsewhere(
      SG_CIT_CHART,
      {
        nonDeductibleAccounts: [],
        nonTaxableAccounts: ['Interest Income'],
        separateSourceAccounts: [],
      },
      'separateSourceAccounts',
      'Fixed Deposit Interest Earned'
    ),
    'nonTaxableAccounts',
    'held through a group'
  );
  t.end();
});

test('4: a ticked group shows its accounts ticked and disabled; only the group is sent', async (t) => {
  answer = () => changed();
  const p = await mount(SG_CIT_GROUP_AND_STALE);
  await openRow(p, ROW);
  t.deepEqual(state(p, 'nonDeductibleAccounts', 'Indirect Expenses'), [
    true,
    false,
  ]);
  for (const a of [
    'Fines and Penalties',
    'Office Rent',
    'S-Plate Car Expenses',
  ])
    t.deepEqual(
      state(p, 'nonDeductibleAccounts', a),
      [true, true],
      `${a}: by the group`
    );
  t.deepEqual(state(p, 'nonDeductibleAccounts', 'Cost of Goods Sold'), [
    false,
    false,
  ]);
  await tick(p, 'nonDeductibleAccounts', 'Office Rent', true);
  // (disabled in the page; ticking it here stands for its own earlier state)
  await tick(p, 'nonDeductibleAccounts', 'Indirect Expenses', false);
  t.deepEqual(
    state(p, 'nonDeductibleAccounts', 'Fines and Penalties'),
    [false, false],
    'unticked: back to its own state'
  );
  t.deepEqual(state(p, 'nonDeductibleAccounts', 'Office Rent'), [true, false]);
  await tick(p, 'nonDeductibleAccounts', 'Indirect Expenses', true);
  fillRowReason(p, ROW, 'Our accountant’s lists (sample)');
  await saveRow(p, ROW);
  t.deepEqual(
    posts[0]?.sgCitChoices.nonDeductibleAccounts,
    ['Indirect Expenses'],
    'an account a ticked group takes in isn’t sent on its own'
  );
  p.unmount();
  t.end();
});

test('5: save: the three lists, the reason, the owner’s act; saved and unchanged words', async (t) => {
  answer = () => changed('APA-0411');
  const p = await mount(SG_CIT_SAVED);
  await openRow(p, ROW);
  await tick(p, 'nonTaxableAccounts', 'Gain on Disposal of FA', true);
  await tick(p, 'nonDeductibleAccounts', 'S-Plate Car Expenses', false);
  fillRowReason(p, ROW, '  Our accountant’s lists for YA 2026 (sample) ');
  await saveRow(p, ROW);
  t.deepEqual(posts, [
    {
      sgCitChoices: {
        nonDeductibleAccounts: ['Fines and Penalties'],
        nonTaxableAccounts: ['Gain on Disposal of FA'],
        separateSourceAccounts: ['Other Income'],
      },
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'Our accountant’s lists for YA 2026 (sample)',
    },
  ]);
  t.equal(reloads, 1, 'the settings read again');
  t.notOk(rowOpen(p, ROW), 'closed');
  t.equal(
    p.text('setting-saved'),
    w('settings.sgCit.saved', { id: 'APA-0411' })
  );
  p.unmount();

  answer = () => ({
    settings: { requireSecondApprover: false },
    changed: false,
    actionId: null,
    sgCitChoicesRequest: { changed: false, actionId: null, words: '' },
  });
  const same = await mount(SG_CIT_SAVED);
  await openRow(same, ROW);
  fillRowReason(same, ROW, 'checking (sample)');
  await saveRow(same, ROW);
  t.equal(
    same.text('setting-saved'),
    w('settings.unchanged'),
    'nothing changed: said'
  );
  same.unmount();
  t.end();
});

test('6: a refusal at a list: said at its fieldset, focused; another error: the Alert', async (t) => {
  const restore = watchFocus();
  try {
    for (const [refusal, list, extra, want] of [
      [
        'notInChart',
        'separateSourceAccounts',
        {},
        w('settings.sgCit.refused.notInChart', { name: 'Old Rent' }),
      ],
      [
        'twoLists',
        'nonTaxableAccounts',
        { otherList: 'separateSourceAccounts' },
        w('settings.sgCit.refused.twoLists', {
          name: 'Old Rent',
          other: w('settings.sgCit.listIn.separateSource'),
        }),
      ],
    ] as const) {
      focused = [];
      answer = () =>
        new ApiError(
          422,
          refusal === 'notInChart' ? 'NOT_FOUND' : 'VALIDATION_ERROR',
          'x',
          {
            field: `sgCitChoices.${list}[1]`,
            refusal,
            account: 'Old Rent',
            ...extra,
          }
        );
      const p = await mount(SG_CIT_GROUP_AND_STALE);
      await openRow(p, ROW);
      fillRowReason(p, ROW, 'the lists (sample)');
      await saveRow(p, ROW);
      await settle();
      const at = box(p, list)!;
      t.equal(
        flat(
          allNodes(at).find((n) => n.props['data-test'] === 'sg-cit-problem')
        ),
        want,
        `${refusal}: at ${list}`
      );
      // Task w1215 (cs1 FU 9), ga9: kept whole by a span, as the bracket.
      t.deepEqual(
        nowrapIn(
          allNodes(at).find((n) => n.props['data-test'] === 'sg-cit-problem')
        ),
        refusal === 'twoLists' ? ['separate-source'] : [],
        `${refusal}: its hyphenated list name whole`
      );
      t.equal(at.props['aria-invalid'], true, 'the fieldset says so');
      const id = `sg-cit-lists-${list.replace('Accounts', '')}`;
      t.deepEqual(focused, [`scroll:${id}`, id], 'scrolled to and focused');
      t.ok(rowOpen(p, ROW), 'the row stays open');
      t.equal(p.byTest('setting-error').length, 0, 'no Alert');
      t.equal(p.text('setting-saved'), '', 'not said saved');
      p.unmount();
    }
  } finally {
    restore();
  }
  answer = () => new ApiError(0, 'NETWORK', 'offline');
  const p = await mount(SG_CIT_SAVED);
  await openRow(p, ROW);
  fillRowReason(p, ROW, 'the lists (sample)');
  await saveRow(p, ROW);
  t.ok(p.text('setting-error').includes('NETWORK: offline'), 'the row’s Alert');
  t.equal(p.byTest('sg-cit-problem').length, 0);
  p.unmount();
  t.end();
});

test('7: a saved name the chart doesn’t have: said; Leave out drops it', async (t) => {
  answer = () => changed();
  const p = await mount(SG_CIT_GROUP_AND_STALE);
  await openRow(p, ROW);
  const quoted = w('settings.sgCit.quoted', { name: 'Old Rent' });
  t.ok(
    p
      .text('sg-cit-stale')
      .includes(w('settings.sgCit.stale', { names: quoted })),
    p.text('sg-cit-stale')
  );
  const restore = watchFocus();
  focused = [];
  try {
    await p.click('sg-cit-leave-out');
    await settle();
  } finally {
    restore();
  }
  t.equal(p.byTest('sg-cit-stale').length, 0, 'gone from the list');
  t.deepEqual(
    focused,
    ['scroll:sg-cit-lists-separateSource', 'sg-cit-lists-separateSource'],
    'Product/UX ask 2 S3-2: focus on the list, not lost with the button'
  );
  fillRowReason(p, ROW, 'the lists (sample)');
  await saveRow(p, ROW);
  t.deepEqual(posts[0]?.sgCitChoices.separateSourceAccounts, ['Other Income']);
  p.unmount();

  // Verifier v1 S2: a saved account still in the chart, moved under Tax
  // Expenses: the list can't hold it, so it's said (no "not in the chart").
  const moved = await mount({
    lists: {
      nonDeductibleAccounts: ['Fines and Penalties', 'Tax Expenses 1'],
      nonTaxableAccounts: [],
      separateSourceAccounts: [],
    },
    savedOn: {
      nonDeductibleAccounts: '2026-12-03',
      nonTaxableAccounts: null,
      separateSourceAccounts: null,
    },
  });
  await openRow(moved, ROW);
  t.equal(
    moved.text('sg-cit-stale').split(' “')[0] + '',
    w('settings.sgCit.stale', {
      names: w('settings.sgCit.quoted', { name: 'Tax Expenses 1' }),
    }).split(' “')[0],
    'a moved account: said as no longer one this list can hold'
  );
  t.ok(
    moved.text('sg-cit-stale').includes('Tax Expenses 1') &&
      !names(moved, 'nonDeductibleAccounts').includes('Tax Expenses 1'),
    'named, and not offered in the box'
  );
  t.notOk(
    /not in the chart/.test(moved.text('sg-cit-stale')),
    'never says it isn’t in the chart'
  );
  moved.unmount();

  chartAnswer = () => new ApiError(0, 'NETWORK', 'offline');
  const f = await mount(SG_CIT_SAVED);
  await openRow(f, ROW);
  t.equal(
    f.byTest('sg-cit-unread').length,
    3,
    'the chart unread: said in each list'
  );
  t.equal(f.byTest('sg-cit-account').length, 0);
  f.unmount();
  chartAnswer = () => ({
    chart: { count: SG_CIT_CHART.length, accounts: SG_CIT_CHART },
    history: null,
  });
  t.end();
});

test('8: a named approver or a viewer: the lines, no Change', async (t) => {
  const p = await mount(SG_CIT_SAVED, { owner: false });
  t.equal(lines(p).length, 3);
  t.notOk(rowHasChange(p, ROW), 'no Change');
  p.unmount();
  t.end();
});

test('9: the words: en, vi and pl alike; each refusal in words; vi and pl lines', async (t) => {
  const keys = (lang: Lang) =>
    Object.keys(words(lang))
      .filter((k) => k.startsWith('settings.sgCit.'))
      .sort();
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    t.deepEqual(keys(lang), keys('en'), `${lang}: the same keys`);
    t.deepEqual(
      keys(lang).filter((k) => holes(words(lang)[k]) !== holes(words('en')[k])),
      [],
      `${lang}: the same placeholders`
    );
  }
  const tr = (k: string, p?: Record<string, string>) => w(k, p ?? {});
  for (const refusal of REFUSALS) {
    const out = refusalAt(
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        field: 'sgCitChoices.nonTaxableAccounts[0]',
        refusal,
        account: 'Sample Account',
        otherList: 'separateSourceAccounts',
      }),
      tr
    );
    t.equal(out?.list, 'nonTaxableAccounts', refusal);
    t.ok(out?.words.includes('Sample Account'), `${refusal}: names it`);
    t.notOk(out?.words.includes('\u2060'), `${refusal}: no word joiner`);
  }
  t.equal(
    refusalAt(
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        field: 'sgCitChoices',
        refusal: 'notInChart',
      }),
      tr
    ),
    null,
    'not at a list: the Alert'
  );
  t.equal(
    refusalAt(
      new ApiError(422, 'VALIDATION_ERROR', 'x', {
        field: 'sgCitChoices.nonTaxableAccounts[0]',
      }),
      tr
    ),
    null,
    'no refusal named: the Alert'
  );
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const p = await mount(SG_CIT_SAVED, { lang });
    t.equal(
      lines(p)[1],
      w(
        'settings.sgCit.line.nonTaxable',
        { list: w('settings.sgCit.none', {}, lang) },
        lang
      ),
      `${lang}: the lines in ${lang}`
    );
    p.unmount();
  }
  t.end();
});

test('10: once the chart is read, focus goes to the first checkbox only while the reason is empty (Product/UX ask 2 S4-2)', async (t) => {
  const doc = (globalThis as Any).document;
  const was = { q: doc.querySelector, a: doc.activeElement };
  const hits: string[] = [];
  doc.querySelector = (sel: string) =>
    sel.includes('input[type=checkbox]')
      ? { focus: () => hits.push('first checkbox') }
      : null;
  try {
    for (const [label, active, want] of [
      ['the reason empty', { id: 'sg-cit-lists-reason', value: '' }, 1],
      [
        'the reason being typed',
        { id: 'sg-cit-lists-reason', value: 'Our ' },
        0,
      ],
      ['focus elsewhere', { id: 'somewhere-else', value: '' }, 0],
    ] as const) {
      hits.length = 0;
      doc.activeElement = active;
      const p = await mount(SG_CIT_SAVED);
      await openRow(p, ROW);
      await settle();
      t.equal(hits.length, want, label);
      p.unmount();
    }
  } finally {
    doc.querySelector = was.q;
    doc.activeElement = was.a;
  }
  t.end();
});

test('teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
