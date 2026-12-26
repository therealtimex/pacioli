/**
 * ui r142 (lead, team/lead/handoffs/ui-r142-org-type-forms-reads.md), on
 * synthetic data only, with the API mocked:
 * 1. #107/#98 (core r95): the organization type. At setup and for a new
 *    company the field comes from `GET /api/setup/company`
 *    (`organizationTypes`, `defaultOrganizationType`); a type without a pack
 *    shows its issue and can't be chosen, and the type decides the chart.
 *    Settings shows the type; a change goes to the owner's approval
 *    (`POST /api/approvals/settings {organizationType}`), its refusals in
 *    words, its record in the log.
 * 3. A read nobody made (verifier-2, ui-verify2 r98): leaving a report page
 *    whose period is in the address must not read once more for the
 *    default period. `useLoad` loads only while the route is the page's own.
 * 4. CSV downloads start with a UTF-8 BOM (Excel); what the server answers
 *    and what the page builds stay as they are.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
    // Another spec may leave `window` declared but undefined.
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
function asOwner(lang: Lang = 'en', country = 'Vietnam') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: country === 'Vietnam' ? 'VND' : 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: country === 'Vietnam' ? 'VND' : 'USD',
      country,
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
/** Type into a field as the browser would (its input event). */
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel) throw new Error(`no select #${id}`);
  for (const h of [sel.props.onChange].flat())
    if (typeof h === 'function')
      (h as (e: unknown) => void)({ target: { value } });
  await settle(4);
}
const options = (root: TestNode, id: string) =>
  allNodes(allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)!)
    .filter((n) => n.tag === 'option')
    .map((n) => ({
      value: n.props.value,
      disabled: !!n.props.disabled,
      text: flat(n),
    }));

/* ------------------------------------------------------------------ */
/* The server's lists (models/organizationType.ts, offeredOrganizationTypes) */
/* ------------------------------------------------------------------ */

const TT133 = 'Vietnam - Hệ thống tài khoản TT133';
const STANDARD = 'Standard Chart of Accounts';
const NONPROFIT = 'United States - Nonprofit (net assets)';
const VN_TYPES = [
  {
    value: 'tt133',
    label: 'Small or medium enterprise (Circular 133/2016)',
    available: true,
    chartOfAccounts: TT133,
    issue: null,
  },
  {
    value: 'tt99',
    label: 'Enterprise on Circular 99/2025',
    available: false,
    chartOfAccounts: null,
    issue: 110,
  },
  {
    value: 'micro',
    label: 'Micro-enterprise (Circular 58/2026)',
    available: false,
    chartOfAccounts: null,
    issue: 116,
  },
  {
    value: 'household',
    label: 'Household business (Circular 152/2025)',
    available: false,
    chartOfAccounts: null,
    issue: 112,
  },
  {
    value: 'cooperative',
    label: 'Cooperative (Circular 71/2024)',
    available: false,
    chartOfAccounts: null,
    issue: 113,
  },
];
const US_TYPES = [
  {
    value: 'sole-proprietor',
    label: 'Sole proprietor or single-member LLC',
    available: false,
    chartOfAccounts: null,
    issue: 99,
  },
  {
    value: 'partnership',
    label: 'Partnership or multi-member LLC',
    available: false,
    chartOfAccounts: null,
    issue: 100,
  },
  {
    value: 's-corp',
    label: 'S corporation',
    available: false,
    chartOfAccounts: null,
    issue: 101,
  },
  {
    value: 'c-corp',
    label: 'C corporation',
    available: true,
    chartOfAccounts: STANDARD,
    issue: null,
  },
  {
    value: 'nonprofit',
    label: 'Nonprofit',
    available: true,
    chartOfAccounts: NONPROFIT,
    issue: null,
  },
];
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: [TT133, STANDARD],
  defaultChart: TT133,
  organizationTypes: VN_TYPES,
  defaultOrganizationType: 'tt133',
};
const US = {
  name: 'United States',
  code: 'us',
  currency: 'USD',
  fiscalYearStart: null,
  dateFormat: 'MM/dd/yyyy',
  timeZone: null,
  timeZones: ['America/New_York', 'America/Los_Angeles'],
  charts: [STANDARD, NONPROFIT],
  defaultChart: STANDARD,
  organizationTypes: US_TYPES,
  defaultOrganizationType: 'c-corp',
};
const INDIA = {
  name: 'India',
  code: 'in',
  currency: 'INR',
  fiscalYearStart: '04-01',
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Kolkata',
  timeZones: ['Asia/Kolkata'],
  charts: [STANDARD],
  defaultChart: STANDARD,
  organizationTypes: [],
  defaultOrganizationType: null,
};

/* ------------------------------------------------------------------ */
/* 1. The organization type at setup                                   */
/* ------------------------------------------------------------------ */

test('ui r142 1a: the setup form takes the type, and the type decides the chart', async (t) => {
  const s = await import('../src/lib/setup');
  const c = await import('../src/lib/companies');
  const vn = s.formFor(VIETNAM as Any, '2026-12-09', 'Sông Hồng (sample)');
  t.deepEqual(
    [vn.organizationType, vn.chartOfAccounts],
    ['tt133', TT133],
    'Vietnam: the default type, and its chart'
  );
  const us = s.formFor(US as Any, '2026-12-09');
  t.deepEqual(
    [us.organizationType, us.chartOfAccounts],
    ['c-corp', STANDARD],
    'the United States: a C corporation on the Standard chart'
  );
  const np = s.withOrganizationType(us, US as Any, 'nonprofit');
  t.deepEqual(
    [np.organizationType, np.chartOfAccounts],
    ['nonprofit', NONPROFIT],
    'a nonprofit: its chart with it'
  );
  t.deepEqual(
    s.setupBody(np),
    {
      companyName: '',
      country: 'United States',
      currency: 'USD',
      fiscalYearStart: np.fiscalYearStart,
      fiscalYearEnd: np.fiscalYearEnd,
      chartOfAccounts: NONPROFIT,
      organizationType: 'nonprofit',
    },
    'sent with the type and the type’s chart'
  );
  const india = s.formFor(INDIA as Any, '2026-12-09');
  t.deepEqual(
    [india.organizationType ?? '', 'organizationType' in s.setupBody(india)],
    ['', false],
    'a country with no types: none, and none sent'
  );
  const older = s.formFor(
    {
      ...US,
      organizationTypes: undefined,
      defaultOrganizationType: undefined,
    } as Any,
    '2026-12-09'
  );
  t.deepEqual(
    [older.organizationType ?? '', older.chartOfAccounts],
    ['', STANDARD],
    'an older server (no list): as before'
  );
  t.deepEqual(
    s
      .setupIssues({ ...vn, companyName: 'X', organizationType: 'tt99' }, [
        VIETNAM as Any,
      ])
      .filter((i) => i.field === 'organizationType'),
    [{ field: 'organizationType', key: 'setup.issue.typeNoPack' }],
    'a type without a pack is refused before sending'
  );
  t.equal(
    s.setupField('organizationType'),
    'organizationType',
    'the server’s refusal on organizationType lands at the field'
  );
  const made = c.withCountry(c.emptyNewCompany(), US as Any, '2026-12-09');
  t.deepEqual(
    [made.organizationType, made.chartOfAccounts],
    ['c-corp', STANDARD],
    'New company: the same'
  );
  t.equal(
    (
      c.newCompanyBody(
        s.withOrganizationType(made, US as Any, 'nonprofit') as Any,
        [US as Any]
      ) as Any
    ).organizationType,
    'nonprofit',
    'New company sends it'
  );
  t.end();
});

for (const lang of LANGS) {
  test(`ui r142 1b: setup in ${lang}: the type field, a type without a pack shows its issue and can't be chosen`, async (t) => {
    const m = words(lang);
    const s = asOwner(lang);
    s.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: apiMocks({
        setupStatus: async () => ({
          setupNeeded: true,
          countries: [VIETNAM, US, INDIA],
        }),
      }),
    });
    await settle(6);
    try {
      const opts = options(page.root, 'setup-org-type');
      t.deepEqual(
        opts.map((o) => [o.value, o.disabled]),
        VN_TYPES.map((x) => [x.value, !x.available]),
        'Vietnam’s five types, in order; those without a pack disabled'
      );
      t.ok(
        opts[0].text === m['orgType.tt133'],
        `the type in ${lang} (${opts[0].text})`
      );
      // ui r143 (Product/UX S4-1): "not available yet", its issue under
      // the field (testUiR143 3d).
      t.ok(
        opts[1].text.includes(m['orgType.tt99']) &&
          !opts[1].text.includes('#110'),
        `one without a pack says so (${opts[1].text})`
      );
      t.equal(
        flat(page.one('setup-chart-of-type')),
        m['setup.chartOfType'].replace('{chart}', TT133),
        'the chart the type brings, said'
      );
      t.notOk(page.one('setup-chart'), 'no chart to choose beside the type');

      await choose(page.root, 'setup-country', 'United States');
      t.deepEqual(
        options(page.root, 'setup-org-type')
          .map((o) => o.value)
          .sort(),
        US_TYPES.map((x) => x.value).sort(),
        'the United States: its own five (ui r143: the available first)'
      );
      await choose(page.root, 'setup-org-type', 'nonprofit');
      t.equal(
        flat(page.one('setup-chart-of-type')),
        m['setup.chartOfType'].replace('{chart}', NONPROFIT),
        'a nonprofit: the nonprofit chart'
      );
      await choose(page.root, 'setup-country', 'India');
      t.notOk(page.one('setup-org-type'), 'India: no type');
      t.ok(page.one('setup-chart'), 'and the chart as before');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r142 1g: live check: the type field spans the form’s row, so its long names fit', (t) => {
  for (const file of ['SetupCompany.vue', 'Companies.vue']) {
    const src = fs.readFileSync(path.join(pages, file), 'utf8');
    const open = src.slice(
      src.lastIndexOf('<div', src.indexOf('data-field="organizationType"')),
      src.indexOf('data-field="organizationType"')
    );
    t.ok(/sm:col-span-2/.test(open), `${file}: the whole row at sm and up`);
  }
  t.end();
});

test('ui r142 1c: New company has the type field too', async (t) => {
  asOwner('en', 'United States');
  const page = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: apiMocks({
      companies: async () => ({
        owner: true,
        broken: [],
        archived: [],
        current: 'main',
        companies: [
          { id: 'main', name: 'Sample Co (sample)', archived: false },
        ],
        countries: [VIETNAM, US, INDIA],
      }),
      agentAccess: async () => ({ refusals: [] }),
    }),
  });
  await settle(6);
  try {
    await choose(page.root, 'companies-country', 'United States');
    t.deepEqual(
      options(page.root, 'companies-org-type').map((o) => [
        o.value,
        o.disabled,
      ]),
      // ui r143 (Product/UX S4-1): the available first.
      [...US_TYPES]
        .sort((a, b) => Number(b.available) - Number(a.available))
        .map((x) => [x.value, !x.available]),
      'the country’s types, those without a pack disabled'
    );
    t.ok(page.one('companies-chart-of-type'), 'the type’s chart said');
  } finally {
    page.unmount();
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 1. The organization type in Settings                                */
/* ------------------------------------------------------------------ */

function settingsMocks(
  sent: Any[],
  opts: {
    type?: string | null;
    types?: Any[];
    refuse?: ApiError;
    actions?: Any[];
  } = {}
) {
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/New_York',
    timeZoneSource: 'set',
    organizationType: opts.type === undefined ? 'c-corp' : opts.type,
    organizationTypes: opts.types ?? US_TYPES,
  });
  return apiMocks({
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: opts.actions ?? [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (opts.refuse) throw opts.refuse;
      return {
        changed: true,
        actionId: 'APA-0007',
        settings: { ...settings(), organizationType: body.organizationType },
      };
    },
  });
}

for (const lang of LANGS) {
  test(`ui r142 1d: Settings in ${lang}: the type shown; a change asks, with the reason, and is sent`, async (t) => {
    const m = words(lang);
    const s = asOwner(lang, 'United States');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: settingsMocks(sent),
    });
    await settle(6);
    t.equal(
      flat(page.one('org-type-state')),
      m['orgType.c-corp'],
      'the type now, in words (task set1: no "Now:", as every row)'
    );
    // task set1: the type is a row of the Company group; Change opens it.
    await openRow(page, 'org-type');
    // ui r143 (Product/UX S4-1): the available first; "not available yet".
    t.deepEqual(
      options(page.root, 'org-type-new').map((o) => [o.value, o.disabled]),
      [...US_TYPES]
        .sort((a, b) => Number(b.available) - Number(a.available))
        .map((x) => [x.value, !x.available]),
      'the country’s types, those without a pack disabled'
    );
    t.ok(
      options(page.root, 'org-type-new')[4].text.includes(m['orgType.s-corp']),
      'one without a pack says so'
    );
    await openRow(page, 'org-type');
    await choose(page.root, 'org-type-new', 'nonprofit');
    await saveRow(page, 'org-type');
    t.equal(sent.length, 0, 'no reason: nothing asked or sent');
    t.equal(
      page.where('id', 'org-type-reason')[0]?.props['aria-invalid'],
      true,
      'the reason asked for at its field (the row’s)'
    );
    fillRowReason(page, 'org-type', 'We are a nonprofit, synthetic');
    await saveRow(page, 'org-type');
    t.ok(
      flat(page.one('settings-confirm')).includes(
        // ui r181 (Product/UX 105-1 Q1): the sentence name in a sentence.
        m['settings.orgType.confirm'].replace(
          '{type}',
          m['orgType.inSentence.nonprofit']
        )
      ),
      'the confirmation names the new type'
    );
    // ui r143 (Product/UX S3-2): which chart, not "if" (testUiR143 3c).
    t.ok(
      flat(page.one('settings-confirm')).includes(
        m['settings.orgType.chartChanges'].replace('{chart}', NONPROFIT)
      ),
      'and says the chart changes, to which'
    );
    await page.click('settings-send');
    t.deepEqual(
      sent.map((b) => [b.organizationType, b.reason, b.approverKind]),
      [['nonprofit', 'We are a nonprofit, synthetic', 'human']],
      'sent: the type, the reason, as the Human'
    );
    t.ok(
      flat(page.one('settings-notice')).includes(m['orgType.nonprofit']) &&
        flat(page.one('settings-notice')).includes('APA-0007'),
      'said: the new type, recorded as its action'
    );
    t.equal(
      s.companyView?.organizationType,
      'nonprofit',
      'the session’s company has it at once'
    );
    page.unmount();
    t.end();
  });
}

test('ui r142 1e: Settings: the refusals in words, no codes', async (t) => {
  const cases: [string, ApiError, (m: Record<string, string>) => string[]][] = [
    [
      'POSTED_ENTRIES',
      new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        "The organization type can't change from c-corp to nonprofit: …",
        {
          field: 'organizationType',
          reason: 'POSTED_ENTRIES',
          chart: { from: STANDARD, to: NONPROFIT },
        }
      ),
      () => [STANDARD, NONPROFIT],
    ],
    [
      'ACCOUNTS_IN_USE',
      new ApiError(
        422,
        'BUSINESS_RULE_VIOLATION',
        "The organization type can't change …",
        {
          field: 'organizationType',
          reason: 'ACCOUNTS_IN_USE',
          chart: { from: STANDARD, to: NONPROFIT },
          inUse: [
            { schemaName: 'JournalEntry', count: 1 },
            { schemaName: 'Item', count: 2 },
          ],
        }
      ),
      (m) => [m['docType.JournalEntry'], '2'],
    ],
    [
      'PACK_NOT_YET',
      new ApiError(
        400,
        'VALIDATION_ERROR',
        '"s-corp" (S corporation) has no pack in Pacioli yet: it comes with #101. Nothing was changed.',
        {
          field: 'organizationType',
          reason: 'PACK_NOT_YET',
          issue: 101,
        }
      ),
      () => ['101'],
    ],
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    for (const [reason, err, has] of cases) {
      asOwner(lang, 'United States');
      const sent: Any[] = [];
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: settingsMocks(sent, { refuse: err }),
      });
      await settle(6);
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', 'nonprofit');
      fillRowReason(page, 'org-type', 'Synthetic reason');
      await saveRow(page, 'org-type');
      await page.click('settings-send');
      const said = flat(page.one('settings-error'));
      const key = `settings.orgType.refused.${reason}`;
      t.ok(
        m[key] &&
          said.startsWith(m[key].split('{')[0].trim()) &&
          !/BUSINESS_RULE_VIOLATION|VALIDATION_ERROR|\(|#101/.test(
            said.replace(/\(.*?\)/g, '')
          ) &&
          !said.includes(reason) &&
          has(m).every((x) => said.includes(x)),
        `${lang} ${reason}: in words (${said})`
      );
      page.unmount();
    }
  }
  t.end();
});

test('ui r142 1f: Settings: the log says a type change; no card for a country with no types', async (t) => {
  const m = words('en');
  asOwner('en', 'United States');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([], {
      actions: [
        {
          id: 'APA-0007',
          at: '2026-12-09T03:00:00.000Z',
          action: 'set_organization_type',
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic',
          detail: {
            from: 'c-corp',
            to: 'nonprofit',
            chart: { from: STANDARD, to: NONPROFIT },
            accountsRemoved: 40,
            accountsAdded: 52,
          },
        },
      ],
    }),
  });
  await settle(6);
  const row = allNodes(page.root).find(
    (n) => n.props['data-id'] === 'APA-0007'
  );
  const said = flat(row);
  t.ok(
    said.includes(
      m['settings.orgType.log']
        .replace('{from}', m['orgType.c-corp'])
        .replace('{to}', m['orgType.nonprofit'])
    ) && said.includes(NONPROFIT),
    `the change in words, with the chart (${said})`
  );
  t.notOk(said.includes('set_organization_type'), 'not the action’s name');
  page.unmount();

  asOwner('en', 'India');
  const india = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([], { type: null, types: [] }),
  });
  await settle(6);
  t.notOk(
    india.where('data-row', 'org-type')[0] ?? null,
    'India: no type card'
  );
  india.unmount();

  asOwner('en', 'Vietnam');
  const none = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks([], { type: null, types: VN_TYPES }),
  });
  await settle(6);
  t.equal(
    flat(none.one('org-type-state')),
    m['settings.orgType.none'],
    'Vietnam on its own chart: none yet, said'
  );
  none.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. A read nobody made                                               */
/* ------------------------------------------------------------------ */

test('ui r142 3: leaving a report page reads nothing more; a new period on it still reads', async (t) => {
  for (const [file, from, other, name] of [
    [
      'TrialBalance.vue',
      '/tb?from=2026-10-01&to=2026-10-31',
      '/tb?from=2026-11-01&to=2026-11-30',
      'trial-balance',
    ],
    [
      'VatReturn.vue',
      '/vat-return?period=2026-10',
      // Not the default (the month just ended), so leaving would change it.
      '/vat-return?period=2026-08',
      'vat-return',
    ],
  ] as const) {
    asOwner('en');
    const reads: Any[] = [];
    // issue 235 round 4: the VAT page also reads how often VAT is filed,
    // once on opening; counted apart from the return's reads.
    let filingReads = 0;
    // Issue 309: so does the section under the trial balance.
    let oldBooksReads = 0;
    const page = await mountPage(path.join(pages, file), {
      route: from,
      mocks: apiMocks({
        view: async (_tk: string, route: string, q: Any = {}) => {
          if (route === 'tax-filing') {
            filingReads++;
            return {};
          }
          if (route === 'old-books') {
            oldBooksReads++;
            return {};
          }
          reads.push([route, JSON.stringify(q)]);
          return {};
        },
      }),
    });
    await settle(6);
    t.equal(reads.length, 1, `${name}: one read on opening`);
    await page.push(other);
    await settle(6);
    t.equal(reads.length, 2, `${name}: a new period on the page reads it`);
    await page.push('/');
    await settle(6);
    t.deepEqual(
      reads.length,
      2,
      `${name}: leaving reads nothing more (was: the default period, a read nobody made)`
    );
    t.equal(
      oldBooksReads,
      name === 'trial-balance' ? 1 : 0,
      `${name}: the comparisons once, whatever the period`
    );
    t.equal(
      filingReads,
      name === 'vat-return' ? 1 : 0,
      `${name}: the saved frequency read once, on opening only`
    );
    page.unmount();
  }
  t.end();
});

test('ui r142 3b: the guard is in useLoad, and no two routes share a page that loads', (t) => {
  const useLoad = fs.readFileSync(path.join(src, 'lib/useLoad.ts'), 'utf8');
  t.ok(
    /routeLocationKey/.test(useLoad),
    'useLoad knows the route it was made on'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  const used = [...router.matchAll(/component:\s*(\w+)/g)].map((x) => x[1]);
  const shared = [...new Set(used.filter((c, i) => used.indexOf(c) !== i))];
  for (const c of shared) {
    const file = router.match(
      new RegExp(`import ${c} from '\\./(pages/[\\w/]+\\.vue)'`)
    )?.[1];
    t.ok(file, `${c}: its file`);
    t.notOk(
      /useLoad\(/.test(fs.readFileSync(path.join(src, file!), 'utf8')),
      `${c} serves several routes, so it must not use useLoad (its route name changes while it stays mounted)`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. CSV downloads with a BOM                                         */
/* ------------------------------------------------------------------ */

test('ui r142 4: a CSV download starts with a UTF-8 BOM, once; other files and the CSV text as they are', async (t) => {
  // Read fresh from the source: another spec may have replaced the module.
  const file = path.join(src, 'lib/download.ts');
  const source = fs.readFileSync(file, 'utf8');
  const ts = await import('typescript');
  const out = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod: Any = { exports: {} };
  // What it imports (issue 376: which copy) is for a file's name, not its text.
  const none = () => ({});
  new Function('module', 'exports', 'require', out)(mod, mod.exports, none);
  const { fileText } = mod.exports as typeof import('../src/lib/download');
  const bytes = (s: string) => [...Buffer.from(s, 'utf8')];
  t.deepEqual(
    bytes(fileText('indicator,label\r\n21,"Không phát sinh"\r\n')).slice(0, 4),
    [0xef, 0xbb, 0xbf, 0x69],
    'a CSV: EF BB BF, then its text'
  );
  t.deepEqual(
    bytes(fileText('\uFEFFalready,marked')).slice(0, 4),
    [0xef, 0xbb, 0xbf, 0x61],
    'one already marked: once'
  );
  t.deepEqual(
    bytes(fileText('plain text', 'text/plain')).slice(0, 1),
    [0x70],
    'not a CSV: as it is'
  );
  t.ok(
    /new Blob\(\[fileText\(text, type\)\]/.test(source),
    'downloadText saves fileText’s text'
  );
  const v = await import('../src/lib/vatReturn');
  const sample = await import('../gallery/sample/vatReturn');
  t.notOk(
    v.vatReturnCsv(sample.VAT_RETURN_OCTOBER).startsWith('\uFEFF'),
    'the CSV the page builds has none: only the file gets it'
  );
  const blobsElsewhere = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? blobsElsewhere(path.join(dir, d.name))
          : /\.(ts|vue)$/.test(d.name) &&
            /new Blob\(/.test(
              fs.readFileSync(path.join(dir, d.name), 'utf8')
            ) &&
            /csv/i.test(fs.readFileSync(path.join(dir, d.name), 'utf8'))
          ? [path.relative(src, path.join(dir, d.name))]
          : []
      );
  t.deepEqual(
    blobsElsewhere(src),
    ['lib/download.ts'],
    'every CSV file is made in downloadText'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The Statutory forms page, for core2 r120's forms                 */
/* ------------------------------------------------------------------ */

const F01_COLUMNS = [
  ['openingDebit', 'Số dư đầu năm - Nợ'],
  ['openingCredit', 'Số dư đầu năm - Có'],
  ['periodDebit', 'Số phát sinh trong năm - Nợ'],
  ['periodCredit', 'Số phát sinh trong năm - Có'],
  ['closingDebit', 'Số dư cuối năm - Nợ'],
  ['closingCredit', 'Số dư cuối năm - Có'],
];
/** F01-DNN as get_statutory_form gives it (core2 r120): an account table. */
function f01(ties: boolean) {
  const tc: Record<string, string> = {
    openingDebit: '100000000.00',
    openingCredit: ties ? '100000000.00' : '90000000.00',
    periodDebit: '5000000.00',
    periodCredit: '5000000.00',
    closingDebit: '105000000.00',
    closingCredit: ties ? '105000000.00' : '95000000.00',
  };
  const check = (id: string, debit: string, credit: string) => {
    const difference = (
      (Number(tc[debit]) - Number(tc[credit])) as number
    ).toFixed(2);
    return {
      id,
      label: { local: 'Nợ = Có', en: 'Debit = credit' },
      lines: ['TC', 'TC'] as [string, string],
      columns: [debit, credit],
      ties: difference === '0.00',
      difference,
      byColumn: [
        {
          column: debit,
          against: credit,
          ties: difference === '0.00',
          difference,
        },
      ],
    };
  };
  return {
    form: {
      id: 'VN-F01-DNN',
      country: 'Vietnam',
      name: { local: 'Bảng cân đối tài khoản', en: 'Trial balance' },
      basis: 'TT133 Điều 83',
      kind: 'period',
      status: 'preview',
      statusNote: null,
      layout: 'accountTable',
    },
    currency: 'VND',
    columns: F01_COLUMNS.map(([key, local]) => ({
      key,
      label: { local, en: key },
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })),
    lines: [
      {
        code: '111',
        label: { local: 'Tiền mặt', en: 'Cash' },
        level: 1,
        note: null,
        source: { kind: 'trialBalance', account: '111' },
        amounts: { ...tc },
        trace: [],
      },
      {
        code: 'TC',
        label: { local: 'Tổng cộng', en: 'Total' },
        level: 1,
        note: null,
        source: { kind: 'none', reason: 'total' },
        amounts: tc,
        trace: [],
      },
    ],
    checks: [
      check('opening', 'openingDebit', 'openingCredit'),
      check('period', 'periodDebit', 'periodCredit'),
      check('closing', 'closingDebit', 'closingCredit'),
    ],
    coverage: { unmapped: [], overlapping: [], oneSided: [] },
    leftOut: [],
    warnings: [],
  };
}

test('ui r142 2a: F01’s ties read its column checks: debit against credit', async (t) => {
  const r = await import('../src/lib/reports');
  const problems = r.formTieProblems(f01(false) as Any);
  t.deepEqual(
    problems.map((p) => [
      p.left.code,
      p.left.column,
      p.left.amount,
      p.right.code,
      p.right.column,
      p.right.amount,
      p.difference,
    ]),
    [
      [
        'TC',
        'openingDebit',
        '100000000.00',
        'TC',
        'openingCredit',
        '90000000.00',
        '10000000.00',
      ],
      [
        'TC',
        'closingDebit',
        '105000000.00',
        'TC',
        'closingCredit',
        '95000000.00',
        '10000000.00',
      ],
    ],
    'each failing pair: the total’s debit against its credit (was: the same column twice)'
  );
  t.deepEqual(r.formTieProblems(f01(true) as Any), [], 'tied: nothing');
  const m = words('en');
  const lines = r.tieLines(problems, {
    t: (k, p = {}) =>
      m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? String(p[n]) : x)),
    amt: (v) => v,
    columnLabel: (k) => `<${k}>`,
  });
  t.equal(
    lines[0],
    m['forms.tie.columns']
      .replace('{line}', 'TC')
      .replace('{leftColumn}', '<openingDebit>')
      .replace('{leftAmount}', '100000000.00')
      .replace('{rightColumn}', '<openingCredit>')
      .replace('{rightAmount}', '90000000.00')
      .replace('{difference}', '10000000.00'),
    'said with both columns'
  );
  t.end();
});

test('ui r142 2b: the words: the TT133 trial balance, and a form’s reads', async (t) => {
  const c = await import('../src/lib/credentials');
  for (const lang of LANGS) {
    const m = words(lang);
    t.ok(
      m['forms.statement.trialBalanceTT133'],
      `${lang}: the TT133 trial balance as a source`
    );
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      (m[k] ?? k).replace(/\{(\w+)\}/g, (x, n: string) =>
        n in p ? String(p[n]) : x
      );
    const read = (route: string) =>
      c.readText(tr, {
        route,
        path: `/api/view/${route}`,
        query: { form: 'VN-F01-DNN', from: '2026-01-01', to: '2026-12-31' },
      } as Any);
    t.equal(
      read('statutory-form.pdf'),
      `${tr('credentials.read.formPdf', {
        form: 'VN-F01-DNN',
      })}, 2026-01-01 – 2026-12-31`,
      `${lang}: the form’s PDF read, in words`
    );
    t.equal(
      read('statutory-form'),
      `${tr('credentials.read.form', {
        form: 'VN-F01-DNN',
      })}, 2026-01-01 – 2026-12-31`,
      `${lang}: the form read, in words`
    );
  }
  t.end();
});

for (const role of ['owner', 'named approver', 'viewer'] as const) {
  test(`ui r142 2c: the form’s PDF for ${
    role === 'viewer' ? 'no viewer' : `the ${role}`
  }`, async (t) => {
    const s = asOwner('en');
    if (role !== 'owner') s.role = role === 'viewer' ? 'viewer' : 'approver';
    if (role !== 'owner') s.credential = 'APC-0003';
    const asked: Any[] = [];
    const saved: Any[] = [];
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-F01-DNN&from=2026-01-01&to=2026-12-31',
      mocks: {
        ...apiMocks({
          view: async (_tk: string, name: string) =>
            name === 'statutory-forms'
              ? {
                  statutoryForms: {
                    count: 1,
                    forms: [{ ...f01(true).form, columns: [], applies: true }],
                  },
                }
              : { statutoryForm: f01(true) },
          formPdf: async (_tk: string, q: Any) => {
            asked.push(q);
            return {
              bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
              mediaType: 'application/pdf',
              fileName: 'F01-DNN-2026.pdf',
            };
          },
        }),
        'lib/download': {
          downloadBytes: (b: Uint8Array, name: string) =>
            saved.push([b.length, name]),
          downloadText: () => {},
          fileText: (x: string) => x,
        },
      },
    });
    await settle(8);
    try {
      if (role === 'viewer') {
        t.notOk(
          page.one('form-pdf'),
          'a viewer: no PDF (the server refuses one)'
        );
      } else {
        t.ok(page.one('form-pdf'), 'offered');
        await page.click('form-pdf');
        await settle(4);
        t.deepEqual(
          asked,
          [{ form: 'VN-F01-DNN', from: '2026-01-01', to: '2026-12-31' }],
          'the form shown, for its period'
        );
        t.deepEqual(
          saved,
          [[4, 'VN-F01-DNN_2026-01-01_2026-12-31.pdf']],
          'saved under the CSV’s name, with .pdf (tools r144: one rule)'
        );
      }
    } finally {
      page.unmount();
    }
  });
}

test('ui r142: words in en, vi and pl', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    /^(orgType\.|settings\.orgType\.|setup\.(orgType|chartOfType|issue\.type)|forms\.statement\.trialBalanceTT133|forms\.tie\.columns|forms\.pdf|credentials\.read\.form)/.test(
      k
    )
  );
  t.ok(keys.length >= 20, `the new words (${keys.length})`);
  for (const lang of ['vi', 'pl'] as const) {
    const m = words(lang);
    const missing = keys.filter((k) => !m[k]);
    const same = keys.filter(
      (k) => m[k] === words('en')[k] && !/^\{\w+\}$/.test(m[k])
    );
    t.deepEqual(missing, [], `${lang}: every word`);
    t.deepEqual(same, [], `${lang}: none left in English`);
  }
  t.end();
});

test('ui r142: teardown', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
