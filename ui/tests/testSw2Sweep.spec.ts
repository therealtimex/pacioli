/**
 * Task sw2: the bug-first sweep, on synthetic data only, the API mocked.
 * 1. Issue 156: the till's sales list with a session view that has no
 *    `sales` renders "No sales yet" instead of throwing; Till.vue reads
 *    the session's sales through one guarded list.
 * 2. Issue 120 (sg L17 verifier S3-1): TILL_CUSTOMER_ACCOUNTING says the
 *    items by name in the owner's language (each language's own list and
 *    quotes), and no "Pacioli: <the server's English>" after it.
 * 3. Issue 153 (vf1 follow-up 6): Party statement says a To before From
 *    once (the picker's line), not again under the bar.
 * 4. Issue 153 (vf1 follow-up 5): minLength/maxLength/minItems/maxItems in
 *    the plural form their number takes, with a noun.
 * 5. Issue 147 (set5 follow-ups 10, 11, 3): the opening AAA row's body no
 *    longer repeats the row's value; a named approver's empty state names
 *    who sets the type; the register's heading names its day.
 * 6. Issue 152 (ck1 F1): this year's first day in the company's zone, by a
 *    child run on a pinned clock (2027-01-01 00:30 in Ho Chi Minh is still
 *    2026 on the UTC clock).
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, renderSfc, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const ROOT = path.resolve(__dirname, '../..');
const src = path.resolve(__dirname, '../src');
const page = (name: string) => path.join(src, 'pages', `${name}.vue`);
const TOKEN = 'synthetic-token';
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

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
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
type Who = 'owner' | 'approver' | 'cashier';
function signIn(lang: Lang, who: Who = 'owner', type = 'llc') {
  const s = ses();
  if (who === 'approver')
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'approver');
  else if (who === 'cashier')
    s.signIn(TOKEN, 'Sample Cashier', 'cashier', null, 'cashier');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'USD',
      timeZone: 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: type,
    },
  });
  return s.session;
}
const words = (lang: Lang, key: string, v: Record<string, string> = {}) =>
  translate(lang, key, v);

/* ------------------------------------------------------------------ */
/* 1. Issue 156: a session view without sales                          */
/* ------------------------------------------------------------------ */

test('sw2 1 (issue 156): the sales list with no `sales` says “No sales yet”, not a TypeError', async (t) => {
  signIn('en');
  const file = path.join(src, 'components/till/SalesList.vue');
  for (const sales of [undefined, null, []]) {
    let html = '';
    let thrown: unknown = null;
    try {
      html = await renderSfc(file, { sales, currency: 'SGD', open: true });
    } catch (e) {
      thrown = e;
    }
    t.equal(thrown, null, `sales ${JSON.stringify(sales)}: renders`);
    t.ok(
      html.includes('data-test="till-no-sales"') &&
        plain(html).includes(words('en', 'till.sales.none')),
      `sales ${JSON.stringify(sales)}: “No sales yet”`
    );
  }
  const till = fs.readFileSync(page('Till'), 'utf8');
  t.notOk(
    /sess\.sales\b/.test(till.split('<template>')[1] ?? ''),
    'Till.vue’s template reads the session’s sales only through sessSales'
  );
  t.ok(
    /const sessSales = computed\(\(\) => sess\.value\?\.sales \?\? \[\]\)/.test(
      till
    ),
    'sessSales: the session’s sales or an empty list'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* An item that doesn't exist, by name, for who asks                    */
/* ------------------------------------------------------------------ */

test('ITEM_UNKNOWN names the items, in the owner’s language', async (t) => {
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const refusal = (items?: unknown) =>
    new ApiError(400, 'ITEM_UNKNOWN', 'There are no items named …', {
      field: 'lines',
      items,
    });
  const both: Record<string, string> = {
    en: '“No such cake” and “No such tea”',
    vi: '“No such cake” và “No such tea”',
    pl: '„No such cake” i „No such tea”',
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    for (const [who, key] of [
      ['owner', 'till.refusal.itemUnknownOwner'],
      ['cashier', 'till.refusal.itemUnknown'],
    ] as [Who, string][]) {
      signIn(lang, who);
      const got = tillRefusalText(refusal(['No such cake', 'No such tea']));
      t.equal(got, words(lang, key, { items: both[lang] }), `${lang} ${who}`);
      t.equal(
        got?.includes('create_item'),
        who === 'owner',
        `${lang}: only the owner is told the agent's tool`
      );
    }
    for (const items of [undefined, [], ['']])
      t.equal(
        tillRefusalText(refusal(items)),
        words(lang, 'till.refusal.ITEM_UNKNOWN'),
        `${lang}: no names given, so none said`
      );
  }
});

/* ------------------------------------------------------------------ */
/* 2. Issue 120: the SRCA-S refusal names its items, once              */
/* ------------------------------------------------------------------ */

const SERVER =
  '"Gold bar 1 oz (sample)" and "Phone X (sample)" are under customer accounting (GST code SRCA-S). Goods under customer accounting need a tax invoice …';
const caRefusal = (items?: unknown) =>
  new ApiError(409, 'TILL_CUSTOMER_ACCOUNTING', SERVER, {
    field: 'lines',
    ...(items === undefined ? {} : { items }),
    code: 'SRCA-S',
  });

test('sw2 2 (issue 120): TILL_CUSTOMER_ACCOUNTING names its items in the owner’s language, without the server’s English', async (t) => {
  const { tillRefusalText } = await import('../src/lib/useTillSend');
  const { TILL_REFUSAL_DETAIL } = await import('../src/lib/till');
  t.notOk(
    TILL_REFUSAL_DETAIL.includes('TILL_CUSTOMER_ACCOUNTING'),
    'no longer a “detail” code (its words say the particulars)'
  );
  const lists: Record<Lang, string> = {
    en: '“Gold bar 1 oz (sample)” and “Phone X (sample)”',
    vi: '“Gold bar 1 oz (sample)” và “Phone X (sample)”',
    pl: '„Gold bar 1 oz (sample)” i „Phone X (sample)”',
  } as Record<Lang, string>;
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    for (const who of ['owner', 'cashier'] as Who[]) {
      signIn(lang, who);
      const got = tillRefusalText(
        caRefusal(['Gold bar 1 oz (sample)', 'Phone X (sample)'])
      );
      t.equal(
        got,
        words(lang, 'till.refusal.customerAccountingItems', {
          items: lists[lang],
        }),
        `${lang} ${who}: the words, both items in the language’s own list`
      );
      t.ok(
        got !== null &&
          !got.includes('Pacioli:') &&
          !got.includes('under customer accounting (GST code'),
        `${lang} ${who}: said once, no “Pacioli: …” and no server English`
      );
    }
    signIn(lang);
    t.equal(
      tillRefusalText(caRefusal(['Phone X (sample)'])),
      words(lang, 'till.refusal.customerAccountingItems', {
        items: words(lang, 'till.refusal.itemQuoted', {
          item: 'Phone X (sample)',
        }),
      }),
      `${lang}: one item`
    );
    for (const items of [undefined, [], [''], 'Phone X'])
      t.equal(
        tillRefusalText(caRefusal(items)),
        words(lang, 'till.refusal.TILL_CUSTOMER_ACCOUNTING'),
        `${lang}: items ${JSON.stringify(
          items
        )}: the words without names, still no server English`
      );
  }
  // Another detail code keeps its particulars (the change is this code's).
  signIn('en');
  t.ok(
    tillRefusalText(
      new ApiError(409, 'PRICE_CHANGED', 'Synthetic particulars.')
    )?.endsWith(' Pacioli: Synthetic particulars.'),
    'PRICE_CHANGED: still its words, then the particulars'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. Issue 153: Party statement says a To before From once            */
/* ------------------------------------------------------------------ */

function refusing(issue: Record<string, unknown>) {
  return new Proxy(
    {},
    {
      get: (_t, name) =>
        name === 'then'
          ? undefined
          : () =>
              Promise.reject(
                new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
                  field: issue.field,
                  issues: [issue],
                })
              ),
    }
  );
}
const viewMocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
  'lib/focusHeading': { ...focusHeading },
});
type Mounted = Awaited<ReturnType<typeof mountPage>>;
const fieldErrors = (m: Mounted) => m.byTest('field-error').map((n) => flat(n));

test('sw2 3 (issue 153): Party statement: a period the picker refuses is said once, by the picker; another refused period under the bar', async (t) => {
  for (const lang of ['en', 'pl'] as Lang[]) {
    signIn(lang);
    const back = await mountPage(page('PartyStatement'), {
      route: '/statement?party=Sample%20Customer&from=2026-03-01&to=2026-02-01',
      mocks: viewMocks(
        refusing({
          field: 'to',
          message: 'must be on or after from (2026-03-01)',
          rule: 'onOrAfter',
          params: { after: 'from', date: '2026-03-01' },
        })
      ),
    });
    try {
      await waitFor(() =>
        flat(back.root).includes(words(lang, 'period.toBeforeFrom'))
      );
      await settle();
      const said = flat(back.root).split(words(lang, 'period.toBeforeFrom'));
      t.equal(said.length - 1, 1, `${lang}: “To is before From.” once`);
      t.notOk(
        back
          .byTest('field-error')
          .some((n) => n.props['data-field'] === 'period'),
        `${lang}: no second line under the bar`
      );
      t.notOk(
        flat(back.root).includes('must be on or after'),
        `${lang}: not the view’s English`
      );
    } finally {
      back.unmount();
    }
    const bad = await mountPage(page('PartyStatement'), {
      route: '/statement?party=Sample%20Customer&from=2026-02-30&to=2026-03-31',
      mocks: viewMocks(
        refusing({
          field: 'from',
          message: 'is not a valid calendar date: 2026-02-30',
          rule: 'calendarDate',
        })
      ),
    });
    try {
      await waitFor(() => fieldErrors(bad).length > 0);
      await settle();
      const at = bad.byTest('field-error').map((n) => n.props['data-field']);
      t.deepEqual(
        at,
        ['period-from'],
        `${lang}: a date that isn’t on the calendar: said once, at From (the date field), not again under the bar`
      );
    } finally {
      bad.unmount();
    }
    const other = await mountPage(page('PartyStatement'), {
      route: '/statement?party=Sample%20Customer&from=2026-02-01&to=2026-03-31',
      mocks: viewMocks(
        refusing({
          field: 'from',
          message: 'must be a date string YYYY-MM-DD',
          rule: 'date',
        })
      ),
    });
    try {
      await waitFor(() =>
        other
          .byTest('field-error')
          .some((n) => n.props['data-field'] === 'period')
      );
      t.deepEqual(
        fieldErrors(other),
        [words(lang, 'fieldRefused.date')],
        `${lang}: a refusal of a period the picker takes: the page’s line, once`
      );
    } finally {
      other.unmount();
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. Issue 153: plural forms in the length and choice refusals        */
/* ------------------------------------------------------------------ */

test('sw2 4 (issue 153): length and choice refusals take their number’s plural form, with a noun', async (t) => {
  const { refusalWords } = await import('../src/lib/fieldRefusal');
  const say = (rule: string, k: 'min' | 'max', v: number) =>
    refusalWords({ field: 'f', rule, params: { [k]: v } });
  signIn('pl');
  t.deepEqual(
    [1, 2, 5, 22, 25].map((v) => say('minLength', 'min', v)),
    [
      'Wpisz co najmniej 1 znak.',
      'Wpisz co najmniej 2 znaki.',
      'Wpisz co najmniej 5 znaków.',
      'Wpisz co najmniej 22 znaki.',
      'Wpisz co najmniej 25 znaków.',
    ],
    'pl minLength: znak / znaki / znaków'
  );
  t.deepEqual(
    [1, 3, 12].map((v) => say('maxLength', 'max', v)),
    [
      'Wpisz najwyżej 1 znak.',
      'Wpisz najwyżej 3 znaki.',
      'Wpisz najwyżej 12 znaków.',
    ],
    'pl maxLength'
  );
  t.deepEqual(
    [1, 2, 5].map((v) => say('minItems', 'min', v)),
    [
      'Wybierz co najmniej 1 opcję.',
      'Wybierz co najmniej 2 opcje.',
      'Wybierz co najmniej 5 opcji.',
    ],
    'pl minItems: opcję / opcje / opcji'
  );
  t.deepEqual(
    [1, 4, 11].map((v) => say('maxItems', 'max', v)),
    [
      'Wybierz najwyżej 1 opcję.',
      'Wybierz najwyżej 4 opcje.',
      'Wybierz najwyżej 11 opcji.',
    ],
    'pl maxItems'
  );
  signIn('en');
  t.deepEqual(
    [
      say('minLength', 'min', 1),
      say('minLength', 'min', 8),
      say('maxLength', 'max', 1200),
      say('minItems', 'min', 1),
      say('maxItems', 'max', 3),
    ],
    [
      'Enter at least 1 character.',
      'Enter at least 8 characters.',
      'Enter at most 1,200 characters.',
      'Choose at least 1 option.',
      'Choose at most 3 options.',
    ],
    'en: one and other, the number grouped'
  );
  signIn('vi');
  t.deepEqual(
    [say('minLength', 'min', 1), say('minItems', 'min', 2)],
    ['Nhập ít nhất 1 ký tự.', 'Chọn ít nhất 2 mục.'],
    'vi: one form, with its noun'
  );
  // The plain keys are gone; each plural key has every form its language
  // needs (and no other key ends in a plural category's name).
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const forms = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
    for (const rule of ['minLength', 'maxLength', 'minItems', 'maxItems']) {
      const key = `fieldRefused.${rule}`;
      t.equal(
        translate(lang, key),
        key,
        `${lang}: ${key} no longer a plain key`
      );
      for (const f of forms.filter((x) => x !== 'zero' && x !== 'two'))
        t.notEqual(
          translate(lang, `${key}.${f}`),
          `${key}.${f}`,
          `${lang}: ${key}.${f}`
        );
    }
  }
  t.equal(
    translateCount('pl', 'fieldRefused.minItems', 2, { min: '2' }),
    'Wybierz co najmniej 2 opcje.',
    'tn reads them as plurals'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 5. Issue 147: set5 follow-ups 10, 11 and 3                          */
/* ------------------------------------------------------------------ */

const stated = (years: string[]) => ({
  openingAAA: years.map((y, i) => ({
    fiscalYearStart: `${y}-01-01`,
    amount: `${1200 + i}.00`,
    approverId: 'Sample Owner',
    actionId: `APA-000${i + 1}`,
  })),
  payrollCodes: [],
});
const cardMocks = () => ({
  'lib/focusHeading': {
    ...focusHeading,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      partyNames: async () => ({ parties: { names: [] } }),
      setApprovalSettings: async () => {
        throw new Error('no write in this spec');
      },
    },
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
});
async function card(props: Record<string, unknown>) {
  const m = await mountPage(path.join(src, 'components/SCorpCard.vue'), {
    route: '/settings',
    props: {
      shareholding: null,
      owner: true,
      firstDay: '2026-12-10',
      firstYear: '2026',
      ...props,
    },
    mocks: cardMocks(),
  });
  await settle(4);
  return m;
}

test('sw2 5a (issue 147, set5 FU 10): in Settings’ row, the AAA body lists the years only when the row’s value is capped', async (t) => {
  signIn('en', 'owner', 's-corp');
  for (const [years, inRow, listed] of [
    [['2026'], true, 0],
    [['2025', '2026'], true, 0],
    [['2024', '2025', '2026'], true, 3],
    [['2025', '2026'], false, 2],
  ] as [string[], boolean, number][]) {
    const m = await card({ part: 'aaa', figures: stated(years), inRow });
    try {
      t.equal(
        m.byTest('s-corp-aaa-stated').length,
        listed,
        `${years.length} stated, ${
          inRow ? 'in the row' : 'alone'
        }: ${listed} listed`
      );
      t.ok(m.one('s-corp-open-aaa'), '…and the owner’s button stays');
    } finally {
      m.unmount();
    }
  }
  // Product/UX sw2 S4-1: the body runs latest first, as the value does.
  const capped = await card({
    part: 'aaa',
    figures: stated(['2024', '2026', '2025']),
    inRow: true,
  });
  try {
    t.deepEqual(
      capped
        .byTest('s-corp-aaa-stated')
        .map((n) => (/20\d\d/.exec(flat(n)) ?? [''])[0]),
      ['2026', '2025', '2024'],
      'capped: the body lists the years latest first, as the row’s value'
    );
  } finally {
    capped.unmount();
  }
  const none = await card({ part: 'aaa', figures: stated([]), inRow: true });
  try {
    t.notOk(
      none.one('s-corp-aaa-none'),
      'none stated, in the row: “none” is the row’s value, not said again'
    );
  } finally {
    none.unmount();
  }
  // Issue 247: Settings' company rows are CompanySettings.vue's.
  const settings = fs.readFileSync(
    path.resolve(
      path.dirname(page('Settings')),
      '../components/CompanySettings.vue'
    ),
    'utf8'
  );
  t.ok(
    /part="aaa"\s+in-row/.test(settings),
    'Settings passes in-row to its AAA part'
  );
  t.end();
});

test('sw2 5c (issue 147, set5 FU 3): the register’s heading names its day, not the page’s title', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang, 'owner', 's-corp');
    const m = await card({
      part: 'register',
      level: 2,
      figures: stated([]),
      shareholding: {
        asOf: '2026-12-10',
        shareholders: [],
        totalShares: 0,
        history: [],
        changes: [],
      },
    });
    try {
      const h = allNodes(m.root).find(
        (n) => n.props.id === 's-corp-holders-title'
      );
      const said = flat(h);
      t.notEqual(
        said,
        words(lang, 'sCorp.shareholders.title'),
        `${lang}: not “${words(lang, 'sCorp.shareholders.title')}” again`
      );
      t.ok(
        said.startsWith(
          words(lang, 'sCorp.shareholders.onDay', { date: '' }).trim()
        ) && /2026/.test(said),
        `${lang}: “${said}”`
      );
    } finally {
      m.unmount();
    }
  }
  t.end();
});

function settingsFor(type: string) {
  return {
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: type,
    organizationTypes: [],
  };
}
const pageMocks = (type: string) => ({
  ...cardMocks(),
  'lib/useApi': {
    api: {
      approvalSettings: async () => ({ settings: settingsFor(type) }),
      approverActions: async () => ({ actions: [] }),
      partyNames: async () => ({ parties: { names: [] } }),
    },
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
});

test('sw2 5b (issue 147, set5 FU 11): another type’s empty state: the owner reads “in Settings”, a named approver who sets it', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const [name, route, dt, key] of [
      [
        'Shareholders',
        '/shareholders',
        'shareholders-not-s-corp',
        'shareholders.notSCorp',
      ],
      [
        'Partners',
        '/partners',
        'partners-not-partnership',
        'partners.notPartnership',
      ],
    ])
      for (const who of ['owner', 'approver'] as Who[]) {
        signIn(lang, who, 'llc');
        const m = await mountPage(page(name), {
          route,
          mocks: pageMocks('llc'),
        });
        try {
          await waitFor(() => !!m.one(dt));
          const want = words(lang, who === 'owner' ? key : `${key}Approver`);
          t.equal(flat(m.one(dt)), want, `${lang} ${name} ${who}`);
          if (who === 'approver')
            t.notEqual(want, words(lang, key), '…not the owner’s sentence');
        } finally {
          m.unmount();
        }
      }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 6. Issue 152: this year in the company's zone, on a pinned clock     */
/* ------------------------------------------------------------------ */

test('sw2 6 (issue 152, ck1 F1): this year’s first day is the company’s, not the UTC clock’s (child run pinned to 2027-01-01 00:30 Ho Chi Minh)', (t) => {
  const env: Record<string, string | undefined> = {
    ...process.env,
    TZ: 'UTC',
    IS_TEST: '1',
    PACIOLI_TEST_NOW: '2027-01-01T00:30:00+07:00',
  };
  // The run's own pin (--ahead) must not reach the child: its own only.
  delete env.PACIOLI_TEST_CLOCK_OFFSET;
  delete env.NODE_OPTIONS;
  const out = spawnSync(
    'zsh',
    ['scripts/runner.sh', 'ui/tests/sw2YearStartChild.ts'],
    { cwd: ROOT, env, encoding: 'utf8', timeout: 120_000 }
  );
  t.equal(out.status, 0, `the child ran${out.status ? `: ${out.stderr}` : ''}`);
  const line = (out.stdout ?? '').trim().split('\n').pop() ?? '{}';
  const got = JSON.parse(line) as Record<string, string>;
  t.equal(got.utcYear, '2026', 'the pin: still 2026 on the UTC clock');
  t.equal(got.today, '2027-01-01', 'the company’s today: 1 January 2027');
  t.equal(
    got.yearStart,
    '2027-01-01',
    'with no year from the server: the company’s year, 2027'
  );
  t.equal(got.fromServer, '2031-01-01', 'with one: the server’s');
  const group = fs.readFileSync(
    path.join(src, 'components/TaxGroup.vue'),
    'utf8'
  );
  t.ok(
    group.includes('calendarYearStart(props.thisYearStart)') &&
      !group.includes('toISOString'),
    'TaxGroup.vue takes its fallback from calendarYearStart'
  );
  t.end();
});

test('sw2: signed out, the language and the globals as before', (t) => {
  takeBack(t, before, shared);
});
