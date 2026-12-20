/**
 * Issue 241, round 2: Settings' Lenders group (CovenantsGroup) and a
 * lender's covenants row (CovenantsRow).
 *
 * 1. Closed: a row per saved lender with its terms and the day saved, then
 *    Add for the owner; anyone else reads the rows, with no Change or Add.
 * 2. Open: the lender's name fixed once saved; the measures as saved; the
 *    loan box holds the chart's liability accounts (a group said as one);
 *    a saved account the chart lost is said.
 * 3. Save sends the whole set (the request the server takes) and the
 *    owner's act; the page reads the settings again.
 * 4. What the server would refuse is said at its field first, with nothing
 *    sent: no name, a name already saved, a limit of 0, DSCR with no loan
 *    or interest accounts.
 * 5. A refusal the server gives is said at its field, in the reader's
 *    words.
 * 6. In Vietnamese.
 *
 * Synthetic data only (gallery/sample/covenants.ts).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import {
  formOf,
  requestOf,
  savedPlaces,
  setLines,
  typedFigure,
} from '../src/lib/covenants';
import type { CovenantSet } from '../src/lib/covenants';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { BANK_D, COVENANT_CHART, LENDER_E } from '../gallery/sample/covenants';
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

const GROUP = path.resolve(__dirname, '../src/components/CovenantsGroup.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const VIEWER_TOKEN = 'synthetic-viewer-key';
const D = 'covenants-0';
const E = 'covenants-1';
const NEW = 'covenants-new';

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
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const w = (key: string, vars: Record<string, string> = {}, lang: Lang = 'en') =>
  words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const tr = (lang: Lang) => (k: string, v?: Record<string, string>) =>
  w(k, v ?? {}, lang);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let posts: Any[] = [];
let reloads = 0;
let answer: () => unknown = () => ({});
function mocks() {
  const api = {
    view: async () => ({
      chart: { count: COVENANT_CHART.length, accounts: COVENANT_CHART },
    }),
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
const changed = (id = 'APA-0303') => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: id,
  covenantsRequest: { changed: true, actionId: id, lender: '', words: '' },
});

async function mount(
  sets: CovenantSet[],
  o: { owner?: boolean; lang?: Lang } = {}
) {
  as(o.owner === false ? 'viewer' : 'owner', o.lang);
  posts = [];
  reloads = 0;
  answer = () => changed();
  return mountPage(GROUP, {
    props: {
      sets,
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
const rowOf = (p: Page, base: string) => p.where('data-row', base)[0] ?? null;
const inRow = (p: Page, base: string, test: string) =>
  allNodes(rowOf(p, base)!).filter((n) => n.props['data-test'] === test);
/** Set a v-model'd field (text, checkbox or select) as a person would. */
async function setField(n: TestNode, value: unknown) {
  for (const key of ['onUpdate:modelValue', 'onInput', 'onChange']) {
    const h = n.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onUpdate:modelValue'
            ? value
            : { target: { value, checked: value } }
        );
  }
  await settle();
}
const measure = (p: Page, base: string, m: string) =>
  inRow(p, base, 'covenants-measure').find(
    (n) => n.props['data-measure'] === m
  )!;
const tickBox = (p: Page, base: string, m: string) =>
  allNodes(measure(p, base, m)).find(
    (n) => n.tag === 'input' && n.props.type === 'checkbox'
  )!;
const threshold = (p: Page, base: string, m: string) =>
  allNodes(measure(p, base, m)).find(
    (n) => n.props['data-test'] === 'covenants-threshold'
  ) ?? null;
const list = (p: Page, base: string, l: string) =>
  inRow(p, base, 'covenants-list').find((n) => n.props['data-field'] === l)!;
const accounts = (p: Page, base: string, l: string) =>
  allNodes(list(p, base, l))
    .filter((n) => n.props['data-test'] === 'covenants-account')
    .map((n) => [String(n.props['data-account']), flat(n)]);
const rowText = (p: Page, base: string) => flat(rowOf(p, base));

test('1: closed: a row per lender with its terms and the day; Add for the owner only', async (t) => {
  const p = await mount([BANK_D, LENDER_E]);
  t.deepEqual(
    p.byTest('covenants-line').map(flat),
    [
      setLines(BANK_D, tr('en'), 'en').join(''),
      w('settings.covenants.lineNone'),
      w('settings.covenants.none'),
    ],
    'Bank D’s terms; Lender E tests nothing; the add row'
  );
  t.deepEqual(
    inRow(p, D, 'covenants-term').map(flat),
    [
      'Current ratio at least 1.50, tested quarterly',
      'Debt to equity at most 2.00 (all liabilities), tested quarterly',
      'Debt service cover (DSCR) at least 1.25, tested quarterly',
      'Minimum cash at least 100,000, tested monthly',
    ],
    'Product/UX Q4 and S3-3: one covenant a line, the limits as given, debt to equity’s basis said'
  );
  t.ok(rowText(p, D).includes('APA-0301'), 'the record of the save');
  t.deepEqual(
    [D, E, NEW].map((b) => rowHasChange(p, b)),
    [true, true, true],
    'the owner: Change on each, and Add'
  );
  p.unmount();
  const r = await mount([BANK_D], { owner: false });
  t.deepEqual(
    [rowHasChange(r, D), !!rowOf(r, NEW)],
    [false, false],
    'anyone else: the line, no Change, no Add'
  );
  r.unmount();
  const none = await mount([], { owner: false });
  t.equal(
    none.byTest('covenants-row').length,
    0,
    'none saved: no group for a reader'
  );
  none.unmount();
  t.end();
});

test('2: open: the name fixed, the measures as saved, the boxes, a lost account said', async (t) => {
  const p = await mount([BANK_D, LENDER_E]);
  await openRow(p, D);
  t.ok(rowOpen(p, D), 'open');
  const lender = inRow(p, D, 'covenants-lender')[0];
  t.deepEqual(
    [lender.props.value ?? lender.props.modelValue, !!lender.props.readonly],
    [BANK_D.lender, true]
  );
  t.deepEqual(
    ['minimumCash', 'currentRatio', 'quickRatio', 'debtToEquity', 'dscr'].map(
      (m) => !!tickBox(p, D, m).props.checked
    ),
    [true, true, false, true, true],
    'ticked as saved'
  );
  t.notOk(threshold(p, D, 'quickRatio'), 'an untested measure shows no limit');
  t.equal(inRow(p, D, 'covenants-basis').length, 1, 'debt to equity’s basis');
  t.deepEqual(
    accounts(p, D, 'loanAccounts').map(([n]) => n),
    [
      'Current Liabilities',
      'Creditors',
      'Bank Facilities',
      'Term Loan',
      'Revolving Credit',
      'Loans-Non Current',
    ],
    'the chart’s liability accounts, in its order, the root left out (Product/UX S4)'
  );
  t.equal(
    accounts(p, D, 'loanAccounts').find(([n]) => n === 'Bank Facilities')![1],
    w('settings.covenants.group', { name: 'Bank Facilities' }),
    'a group marked as one, its meaning said once above the boxes'
  );
  t.ok(
    rowText(p, D).includes(w('settings.covenants.groupMeaning')),
    'the group mark explained'
  );
  t.deepEqual(
    inRow(p, D, 'covenants-ticked').map(flat),
    [
      w('settings.covenants.ticked', {
        names: `${w('settings.covenants.group', {
          name: 'Bank Facilities',
        })}, Loans-Non Current`,
      }),
      w('settings.covenants.ticked', { names: 'Interest on Loan' }),
      w('settings.covenants.nothingTicked'),
      w('settings.covenants.nothingTicked'),
      w('settings.covenants.nothingTicked'),
    ],
    'Product/UX S3-1: what is ticked, above each box'
  );
  t.deepEqual(
    [
      flat(inRow(p, D, 'covenants-floor')[0]),
      allNodes(measure(p, D, 'minimumCash')).filter((n) => n.tag === 'select')
        .length,
    ],
    [w('settings.covenants.atLeast'), 1],
    'minimum cash: at least, with no choice (a floor; its one select is how often)'
  );
  t.equal(
    threshold(p, D, 'minimumCash')!.props.value,
    '100,000',
    'the saved limit in the page’s format'
  );
  for (const [id, key] of [
    [`${D}-debtService`, 'settings.covenants.debtServiceAmount'],
    [`${D}-debtServiceOn`, 'settings.covenants.debtServiceOn'],
  ])
    t.equal(
      flat(p.where('for', id)[0]),
      w(key),
      `Product/UX S3-2: ${id} has a visible label`
    );
  t.deepEqual(
    accounts(p, D, 'interestAccounts').map(([n]) => n),
    [
      'Interest on Loan',
      'Income Tax',
      'Dep-Plant & Machinery',
      'Rental-Premises',
    ],
    'the expense accounts'
  );
  p.unmount();
  const e = await mount([BANK_D, LENDER_E]);
  await openRow(e, E);
  t.equal(
    flat(inRow(e, E, 'covenants-stale')[0]),
    w('settings.covenants.stale', { names: '“Old Overdraft”' }),
    'a saved account the chart lost'
  );
  e.unmount();
  t.end();
});

test('3: save sends the whole set and the owner’s act; the page reads again', async (t) => {
  const p = await mount([BANK_D]);
  await openRow(p, D);
  await setField(threshold(p, D, 'minimumCash')!, '120,000');
  fillRowReason(p, D, 'The new facility letter (synthetic)');
  await saveRow(p, D);
  t.equal(posts.length, 1, 'one save');
  const want = requestOf(formOf(BANK_D, 'en'), 'en');
  want.covenants = want.covenants.map((c) =>
    c.measure === 'minimumCash' ? { ...c, threshold: '120000' } : c
  );
  t.deepEqual(
    posts[0].covenants,
    want,
    'the whole set, the limit as plain digits'
  );
  t.deepEqual(
    [posts[0].approverId, posts[0].approverKind, posts[0].reason],
    ['Sample Owner', 'human', 'The new facility letter (synthetic)'],
    'as the owner, a person'
  );
  t.equal(reloads, 1, 'the settings read again');
  t.notOk(rowOpen(p, D), 'closed');
  p.unmount();
  t.end();
});

test('4: what the server would refuse is said at its field first, nothing sent', async (t) => {
  const p = await mount([BANK_D]);
  await openRow(p, NEW);
  fillRowReason(p, NEW, 'synthetic');
  await saveRow(p, NEW);
  t.equal(posts.length, 0, 'no name: nothing sent');
  t.ok(
    rowText(p, NEW).includes(w('settings.covenants.problem.noLender')),
    'the name asked for'
  );
  t.ok(rowOpen(p, NEW), 'still open');

  await setField(inRow(p, NEW, 'covenants-lender')[0], BANK_D.lender);
  fillRowReason(p, NEW, 'synthetic');
  await saveRow(p, NEW);
  t.equal(posts.length, 0, 'a lender already saved: nothing sent');
  t.ok(
    rowText(p, NEW).includes(w('settings.covenants.problem.takenLender')),
    'its own row changes it'
  );

  await setField(inRow(p, NEW, 'covenants-lender')[0], 'Lender F (synthetic)');
  await setField(tickBox(p, NEW, 'dscr'), true);
  await setField(threshold(p, NEW, 'dscr')!, '0');
  fillRowReason(p, NEW, 'synthetic');
  await saveRow(p, NEW);
  t.equal(posts.length, 0, 'a limit of 0, DSCR with no accounts: nothing sent');
  const text = rowText(p, NEW);
  t.ok(
    text.includes(
      w('settings.covenants.problem.notPositive', { example: '1.25' })
    ),
    'the limit'
  );
  t.ok(
    text.includes(
      w('settings.covenants.problem.needsAccounts', {
        list: w('settings.covenants.list.loanAccounts'),
      })
    ) &&
      text.includes(
        w('settings.covenants.problem.needsAccounts', {
          list: w('settings.covenants.list.interestAccounts'),
        })
      ),
    'the loan and interest accounts DSCR reads'
  );
  p.unmount();
  t.end();
});

test('5: a refusal the server gives is said at its field, in the reader’s words', async (t) => {
  const p = await mount([BANK_D]);
  answer = () =>
    new ApiError(
      422,
      'VALIDATION_ERROR',
      'covenants.interestAccounts[0]: "Interest on Loan" isn’t in this company’s chart of accounts.',
      {
        field: 'covenants.interestAccounts[0]',
        refusal: 'notInChart',
        account: 'Interest on Loan',
      }
    );
  await openRow(p, D);
  fillRowReason(p, D, 'synthetic');
  await saveRow(p, D);
  t.equal(posts.length, 1, 'sent');
  t.ok(rowOpen(p, D), 'still open');
  t.ok(
    flat(list(p, D, 'interestAccounts')).includes(
      w('settings.covenants.refused.notInChart', { name: 'Interest on Loan' })
    ),
    'said at the interest accounts'
  );
  t.equal(reloads, 0, 'nothing read again');
  p.unmount();
  t.end();
});

test('6: in Vietnamese', async (t) => {
  const p = await mount([BANK_D], { lang: 'vi' });
  t.equal(
    flat(p.byTest('covenants-line')[0]),
    setLines(BANK_D, tr('vi'), 'vi').join(''),
    'the lines'
  );
  t.ok(
    setLines(BANK_D, tr('vi'), 'vi').includes(
      'Tiền tối thiểu ít nhất 100.000, kiểm tra hằng tháng'
    ),
    setLines(BANK_D, tr('vi'), 'vi').join(' | ')
  );
  p.unmount();
  t.end();
});

test('7: a limit is read the page’s way, read back, and never saved silently wrong (Product/UX S2-1)', async (t) => {
  const read = (text: string, lang: Lang) => typedFigure(text, lang);
  t.deepEqual(
    [
      read('1,25', 'vi'),
      read('500.000.000', 'vi'),
      read('500.000', 'vi'),
      read('1,25', 'pl'),
      read('500\u00a0000', 'pl'),
      read('500 000', 'pl'),
      read('1,250', 'en'),
      read('1.25', 'en'),
      read('1234567890', 'vi'),
    ],
    [
      { value: '1.25' },
      { value: '500000000' },
      { value: '500000' },
      { value: '1.25' },
      { value: '500000' },
      { value: '500000' },
      { value: '1250' },
      { value: '1.25' },
      { value: '1234567890' },
    ],
    'vi, pl and en, each its own way; a VND amount past 9 digits'
  );
  t.deepEqual(
    [read('1.250', 'en'), read('1.2345678', 'en'), read('abc', 'vi')],
    [
      {
        problem: 'twoWays',
        vars: { grouped: '1,250', decimal: '1.2500' },
      },
      { problem: 'tooManyDecimals' },
      { problem: 'notNumber', vars: { example: '1,25' } },
    ],
    'what can be read two ways asks, with two ways each read once'
  );
  t.deepEqual(
    [
      read(String((read('1.250', 'en') as Any).vars.grouped), 'en'),
      read(String((read('1.250', 'en') as Any).vars.decimal), 'en'),
      read(String((read('1,250', 'vi') as Any).vars.decimal), 'vi'),
    ],
    [{ value: '1250' }, { value: '1.2500' }, { value: '1.2500' }],
    'the two ways it suggests are each read one way (no loop)'
  );
  // Opening a saved row and saving it sends what was saved, in every
  // language, also a limit whose page format reads two ways (1.250 in en).
  const odd: CovenantSet = {
    ...BANK_D,
    covenants: BANK_D.covenants.map((c) =>
      c.measure === 'dscr' ? { ...c, threshold: '1.250' } : c
    ),
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const set of [BANK_D, odd])
      t.deepEqual(
        requestOf(formOf(set, lang), lang).covenants.map((c) => c.threshold),
        set.covenants
          .slice()
          .sort(
            (a, b) =>
              [
                'minimumCash',
                'currentRatio',
                'quickRatio',
                'debtToEquity',
                'dscr',
              ].indexOf(a.measure) -
              [
                'minimumCash',
                'currentRatio',
                'quickRatio',
                'debtToEquity',
                'dscr',
              ].indexOf(b.measure)
          )
          .map((c) => c.threshold),
        `${lang}: open and save sends the saved limits (${
          set === odd ? 'a 1.250 limit' : 'Bank D'
        })`
      );

  const p = await mount([BANK_D], { lang: 'vi' });
  await openRow(p, D);
  t.equal(
    threshold(p, D, 'minimumCash')!.props.value,
    '100.000',
    'vi: the saved limit shown the vi way'
  );
  await setField(threshold(p, D, 'dscr')!, '1,25');
  await setField(threshold(p, D, 'minimumCash')!, '500.000.000');
  t.deepEqual(
    inRow(p, D, 'covenants-read').map(flat),
    [
      w('settings.covenants.readAs', { value: '500.000.000' }, 'vi'),
      w('settings.covenants.readAs', { value: '1,50' }, 'vi'),
      w('settings.covenants.readAs', { value: '2,00' }, 'vi'),
      w('settings.covenants.readAs', { value: '1,25' }, 'vi'),
      w('settings.covenants.readAs', { value: '148.000' }, 'vi'),
    ],
    'each figure read back the vi way, before Save'
  );
  // Sweep 12-19 item 29 (Product/UX S4): each "Read as" sits under its own
  // field (the limit's wrapper, not the whole terms row), and the field
  // names it.
  const reads = inRow(p, D, 'covenants-read');
  const limitReads = reads.filter(
    (n) => n.parent?.props['data-test'] === 'covenants-limit'
  );
  t.equal(limitReads.length, 4, 'four limits, each read under its own field');
  t.deepEqual(
    limitReads.map((n) => {
      const input = allNodes(n.parent!).find(
        (x) => x.props['data-test'] === 'covenants-threshold'
      );
      return (
        Boolean(n.props.id) && input?.props['aria-describedby'] === n.props.id
      );
    }),
    [true, true, true, true],
    'the limit field is described by its own "Read as"'
  );
  const debtRead = reads.find((n) => !limitReads.includes(n))!;
  const debtInput = allNodes(debtRead.parent!).find(
    (x) => x.props['data-test'] === 'covenants-debt-amount'
  );
  t.equal(
    debtInput?.props['aria-describedby'],
    debtRead.props.id,
    'the debt service amount likewise, in its own column'
  );
  fillRowReason(p, D, 'synthetic');
  await saveRow(p, D);
  t.deepEqual(
    Object.fromEntries(
      posts[0].covenants.covenants.map((c: Any) => [c.measure, c.threshold])
    ),
    {
      minimumCash: '500000000',
      currentRatio: '1.50',
      debtToEquity: '2.00',
      dscr: '1.25',
    },
    'vi: 1,25 saved as 1.25 and 500.000.000 as 500000000, never 125 or 500'
  );
  p.unmount();

  const q = await mount([BANK_D]);
  await openRow(q, D);
  await setField(threshold(q, D, 'dscr')!, '1.250');
  fillRowReason(q, D, 'synthetic');
  await saveRow(q, D);
  t.equal(posts.length, 0, 'en: 1.250 reads two ways: nothing sent');
  t.ok(
    rowText(q, D).includes(
      w('settings.covenants.problem.twoWays', {
        grouped: '1,250',
        decimal: '1.2500',
      })
    ),
    'and the two ways are said at the limit'
  );
  q.unmount();
  t.end();
});

test('8: a set whose saved terms can’t be read says so', async (t) => {
  const p = await mount([{ ...LENDER_E, unreadable: true }]);
  t.equal(
    flat(p.byTest('covenants-line')[0]),
    w('settings.covenants.lineUnreadable'),
    'nothing tested, and why'
  );
  p.unmount();
  t.end();
});

test('9: the verifier’s page notes: Vietnam’s own defaults, a saved 1.250, list names quoted', async (t) => {
  // S2-1: the optional lists' help names the country's default.
  const helpTexts = async (country: string | null, lang: Lang) => {
    const p = await mount([BANK_D], { lang });
    ses().session.companyView = country
      ? ({ companyName: 'Sample', country, currency: 'VND' } as Any)
      : null;
    await openRow(p, D);
    const out = ['incomeTaxAccounts', 'depreciationAccounts'].map((l) => {
      const text = flat(list(p, D, l));
      return [
        text.includes(w(`settings.covenants.listHelpVn.${l}`, {}, lang)),
        text.includes(w(`settings.covenants.listHelp.${l}`, {}, lang)),
      ];
    });
    ses().session.companyView = null;
    p.unmount();
    return out;
  };
  t.deepEqual(
    await helpTexts('Vietnam', 'vi'),
    [
      [true, false],
      [true, false],
    ],
    'a Vietnamese company: 821 and 214, never "type Tax / Depreciation"'
  );
  t.deepEqual(
    await helpTexts('Singapore', 'en'),
    [
      [false, true],
      [false, true],
    ],
    'elsewhere: the accounts of type Tax and Depreciation'
  );
  t.ok(
    /821/.test(
      w('settings.covenants.listHelpVn.incomeTaxAccounts', {}, 'vi')
    ) &&
      /214/.test(
        w('settings.covenants.listHelpVn.depreciationAccounts', {}, 'vi')
      ),
    'the Vietnamese help names 821 and 214'
  );

  // S4-1: a saved 1.250 shows as 1.25 (one way), and is sent untouched.
  const odd: CovenantSet = {
    ...BANK_D,
    covenants: BANK_D.covenants.map((c) =>
      c.measure === 'dscr' ? { ...c, threshold: '1.250' } : c
    ),
  };
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).map((lang) => [
      formOf(odd, lang).rows.dscr.threshold,
      'value' in typedFigure(formOf(odd, lang).rows.dscr.threshold, lang),
    ]),
    [
      ['1.25', true],
      ['1,25', true],
      ['1,25', true],
    ],
    'shown without the extra zero, and read one way as shown'
  );
  t.ok(
    setLines(odd, (k, v) => w(k, v), 'en').some((x) => x.includes('1.25')) &&
      !setLines(odd, (k, v) => w(k, v), 'en').some((x) => x.includes('1.250')),
    'the closed line likewise'
  );
  t.deepEqual(
    requestOf(formOf(odd, 'en'), 'en').covenants.find(
      (c) => c.measure === 'dscr'
    )?.threshold,
    '1.250',
    'untouched, the saved 1.250 goes back as saved'
  );

  // Delta S4: three places (1.125) read two ways on en: a fourth is shown.
  const three: CovenantSet = {
    ...BANK_D,
    covenants: BANK_D.covenants.map((c) =>
      c.measure === 'dscr' ? { ...c, threshold: '1.125' } : c
    ),
  };
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).map((lang) => {
      const shown = formOf(three, lang).rows.dscr.threshold;
      return [shown, typedFigure(shown, lang)];
    }),
    [
      ['1.1250', { value: '1.1250' }],
      ['1,1250', { value: '1.1250' }],
      ['1,1250', { value: '1.1250' }],
    ],
    'a saved 1.125 shows as 1.1250, read one way as shown'
  );
  t.equal(
    requestOf(formOf(three, 'en'), 'en').covenants.find(
      (c) => c.measure === 'dscr'
    )?.threshold,
    '1.125',
    'and goes back as saved'
  );
  // Sweep 12-19 item 29 (Product/UX S4): nothing is typed back on the
  // closed line, so it keeps the saved places.
  const dscrLine = (set: CovenantSet, lang: Lang) =>
    setLines(set, (k, v) => w(k, v, lang), lang).find((x) =>
      x.includes(w('settings.covenants.measure.dscr', {}, lang))
    ) ?? '';
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).map((lang) => {
      const line = dscrLine(three, lang);
      return [
        line.includes(lang === 'en' ? '1.125' : '1,125'),
        /1[.,]1250/.test(line),
      ];
    }),
    [
      [true, false],
      [true, false],
      [true, false],
    ],
    'the closed line shows a saved 1.125 as 1.125 (1,125 on vi and pl), not 1.1250'
  );
  t.deepEqual(
    ['1.125', '1.250', '1.25', '1.5', '100000', '1.1000', '1.12500'].map(
      savedPlaces
    ),
    ['1.125', '1.25', '1.25', '1.5', '100000', '1.10', '1.125'],
    'savedPlaces: zeros past two places dropped, a third kept'
  );

  // S4-2: a list's name in a sentence is quoted, as a name.
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const key of [
      'settings.covenants.problem.needsAccounts',
      'settings.covenants.refused.rootType',
    ]) {
      const said = w(key, { list: 'LIST', name: 'X' }, lang);
      t.ok(
        /[“„]LIST”/.test(said),
        `${lang} ${key}: the list's name in quotation marks`
      );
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
