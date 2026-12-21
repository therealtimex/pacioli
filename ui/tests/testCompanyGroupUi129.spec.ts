import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { countryWords, taxCodeIssue } from '../src/lib/companyProfile';
import type { CompanyProfile } from '../src/lib/companyProfile';
import { checkTaxCode } from '../../agent-tools/companyProfile';
import { allNodes, mountPage, settle, textOf } from './sfc';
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

/**
 * Task set1 (issue 129): Settings' Company group, synthetic data only, the
 * API mocked (the core's side: agent-tools/tests/testCompanyProfile129):
 * 1. The rows, in order: name, tax code (named by the country), address,
 *    email, phone (Change); country, currency, fiscal year, chart (Fixed);
 *    the time zone and the type inside the group; no type for Singapore.
 * 2. The tax code: the body (the browser judges nothing), "Saved." and the
 *    approvals it lapsed; a refusal by its code in the page's words.
 * 3. The address: a missing field said at itself, focused, nothing sent;
 *    the body; email and phone: empty clears (null).
 * 4. The lapse lines, by kind, in each language (VN, e-invoicing on).
 * 5. The name: the rename call, the session's company follows.
 * 6. Anyone but the owner reads: no Change in the group.
 * 7. Every company.* word in en, vi and pl.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}

const address = (line: string, city: string, country: string) => ({
  name: 'Synthetic',
  addressLine1: line,
  addressLine2: null,
  city,
  state: null,
  postalCode: null,
  country,
  lines: [line, city, country],
  formatted: `${line}, ${city}, ${country}`,
});
const NO_LAPSES = { address: 0, taxCode: 0, email: 0, name: 0 };
const PROFILES: Record<string, CompanyProfile> = {
  vn: {
    name: 'Sông Hồng Synthetic (sample)',
    country: 'Vietnam',
    countryCode: 'vn',
    currency: 'VND',
    fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
    chart: 'TT133',
    taxCode: { label: 'MST', value: '0101234567', household: false },
    contact: {
      email: 'ketoan@example.com',
      phone: '024 0000 0000',
      address: address('1 Phố Mẫu', 'Hà Nội', 'Vietnam'),
    },
    lapses: NO_LAPSES,
  },
  us: {
    name: 'Maple Synthetic Inc.',
    country: 'United States',
    countryCode: 'us',
    currency: 'USD',
    fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
    chart: 'Standard Chart of Accounts',
    taxCode: { label: 'EIN', value: null },
    contact: { email: null, phone: null, address: null },
    lapses: NO_LAPSES,
  },
  in: {
    name: 'Ganga Synthetic Pvt Ltd',
    country: 'India',
    countryCode: 'in',
    currency: 'INR',
    fiscalYear: { start: '2026-04-01', end: '2027-03-31' },
    chart: null,
    taxCode: { label: 'GSTIN', value: null },
    contact: { email: null, phone: null, address: null },
    lapses: NO_LAPSES,
  },
  pl: {
    name: 'Wisła Synthetic sp. z o.o.',
    country: 'Poland',
    countryCode: 'pl',
    currency: 'PLN',
    fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
    chart: null,
    taxCode: { label: 'NIP', value: null },
    contact: { email: null, phone: null, address: null },
    lapses: NO_LAPSES,
  },
  sg: {
    name: 'Lion Synthetic Pte. Ltd.',
    country: 'Singapore',
    countryCode: 'sg',
    currency: 'SGD',
    fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
    chart: null,
    taxCode: { label: 'UEN', value: null, gstRegistrationNumber: null },
    contact: { email: null, phone: null, address: null },
    lapses: NO_LAPSES,
  },
};
const TYPES = [
  {
    value: 'tt133',
    label: 'Small or medium enterprise',
    available: true,
    chartOfAccounts: 'TT133',
  },
];

function signIn(lang: Lang, cc: string, who: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  if (who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'CRED-0002');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  const p = PROFILES[cc];
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-129',
      name: p.name,
      currency: p.currency,
      timeZone: 'UTC',
      timeZoneSource: 'fallback',
    },
    companyView: {
      companyName: p.name,
      currency: p.currency,
      country: p.country,
      fiscalYearStart: p.fiscalYear?.start,
      fiscalYearEnd: p.fiscalYear?.end,
      organizationType: cc === 'vn' ? 'tt133' : null,
    },
  });
  return s.session;
}

/** The settings routes, the core's answers; the profile as given. */
function server(
  profile: CompanyProfile,
  o: { refuse?: { code: string; details: Any } | null; lapsed?: number } = {}
) {
  const sent: Any[] = [];
  const renamed: Any[] = [];
  const focus: string[] = [];
  let now: CompanyProfile = JSON.parse(JSON.stringify(profile));
  const settingsNow = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'UTC',
    timeZoneSource: 'fallback',
    thisFiscalYearStart: profile.fiscalYear?.start ?? '2026-01-01',
    einvoice: null,
    organizationType: profile.countryCode === 'vn' ? 'tt133' : null,
    organizationTypes: profile.countryCode === 'vn' ? TYPES : [],
    ...(profile.countryCode === 'sg'
      ? {
          sgIdentifiers: {
            uen: null,
            gstRegistrationNumber: null,
            warnings: [],
          },
        }
      : {}),
    company: now,
  });
  const api = {
    view: async (_tk: string, route: string) => {
      if (route === 'card-clearing')
        return { methods: [], method: null, clearing: null };
      throw new Error(`no view ${route}`);
    },
    approvalSettings: async () => ({ settings: settingsNow() }),
    approverActions: async () => ({ actions: [] }),
    renameCompany: async (_tk: string, id: string, body: Any) => {
      renamed.push({ id, ...body });
      const was = now.name;
      now = { ...now, name: body.companyName };
      return { before: was, after: body.companyName, actionId: 'APA-0130' };
    },
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(400, r.code, 'server words', r.details);
      }
      const lapsed = o.lapsed ?? 0;
      const out: Any = { settings: settingsNow(), changed: true };
      if (body.companyTaxCode) {
        now = {
          ...now,
          taxCode: { ...now.taxCode!, value: body.companyTaxCode.value },
        };
        out.companyTaxCodeRequest = {
          changed: true,
          actionId: 'APA-0129',
          lapsed,
          words: 'server words',
        };
      }
      if (body.companyContact) {
        const c = body.companyContact;
        now = {
          ...now,
          contact: {
            ...now.contact,
            ...('email' in c ? { email: c.email } : {}),
            ...('phone' in c ? { phone: c.phone } : {}),
            ...(c.address
              ? {
                  address: address(
                    c.address.addressLine1,
                    c.address.city,
                    c.address.country
                  ),
                }
              : {}),
          },
        };
        out.companyContactRequest = {
          changed: true,
          actionId: 'APA-0131',
          lapsed,
          words: 'server words',
          changedFields: Object.keys(c),
          contact: now.contact,
        };
      }
      out.settings = settingsNow();
      return out;
    },
  };
  return {
    sent,
    renamed,
    focus,
    mocks: {
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focus.push(sel);
          return true;
        },
      },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
async function settingsPage(mocks: Any, route = '/settings') {
  // Issue 247: Settings shows the company's tab to the owner only; a
  // reader's view of these rows is CompanySettings' own, mounted directly.
  const file = ses().isOwnerSignIn()
    ? path.join(pages, 'Settings.vue')
    : path.join(pages, '..', 'components', 'CompanySettings.vue');
  const page = await mountPage(file, {
    route,
    mocks,
  });
  await settle(8);
  return page;
}
const groupOf = (page: Any): TestNode | null =>
  page.where('data-group', 'company')[0] ?? null;
const rowsIn = (page: Any): string[] =>
  allNodes(groupOf(page)!)
    .map((n) => n.props?.['data-row'])
    .filter((x): x is string => typeof x === 'string');
const rowText = (page: Any, row: string) =>
  flat(page.where('data-row', row)[0]);
const savedOf = (page: Any, base: string) =>
  flat(page.where('id', `${base}-saved`)[0]);
const errorOf = (page: Any, base: string) =>
  flat(page.where('id', `${base}-error`)[0]);

test('issue 129 1: the Company group’s rows, Change and Fixed, the time zone and type inside it; none of the type for Singapore', async (t) => {
  const T = words('en');
  signIn('en', 'vn');
  const vn = await settingsPage(server(PROFILES.vn).mocks);
  try {
    t.deepEqual(
      rowsIn(vn),
      [
        'company-name',
        'company-tax',
        'company-address',
        'company-email',
        'company-phone',
        'company-country',
        'company-currency',
        'company-fiscal-year',
        'company-chart',
        'time-zone',
        'org-type',
      ],
      'the rows in order, the time zone and type inside the group'
    );
    t.deepEqual(
      [
        'company-name',
        'company-tax',
        'company-address',
        'company-email',
        'company-phone',
        'company-country',
        'company-currency',
        'company-fiscal-year',
        'company-chart',
      ].map((r) => rowHasChange(vn, r)),
      [true, true, true, true, true, false, false, false, false],
      'name, tax code, address, email, phone: Change; country, currency, fiscal year, chart: none'
    );
    t.ok(
      rowText(vn, 'company-tax').startsWith(T['company.tax.label.vn']) &&
        rowText(vn, 'company-tax').includes('0101234567'),
      `the tax code named MST, with its value (${rowText(vn, 'company-tax')})`
    );
    t.ok(rowText(vn, 'company-chart').includes('TT133'), 'the chart, fixed');
  } finally {
    vn.unmount();
  }
  for (const cc of ['us', 'in', 'pl', 'sg']) {
    signIn('en', cc);
    const page = await settingsPage(server(PROFILES[cc]).mocks);
    try {
      t.ok(
        rowText(page, 'company-tax').startsWith(T[`company.tax.label.${cc}`]),
        `${cc}: the tax code named ${T[`company.tax.label.${cc}`]}`
      );
      t.equal(
        rowsIn(page).includes('company-chart'),
        PROFILES[cc].chart !== null,
        `${cc}: a chart row only when the type names one`
      );
      t.equal(
        rowsIn(page).includes('org-type'),
        false,
        `${cc}: no type row (no types to choose)`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 129 2: the tax code: the body, “Saved.” with the approvals it lapsed; a refusal in the page’s words', async (t) => {
  for (const lang of LANGS) {
    const s = signIn(lang, 'vn');
    const T = words(lang);
    const srv = server(PROFILES.vn, { lapsed: 2 });
    const page = await settingsPage(srv.mocks);
    try {
      await openRow(page, 'company-tax');
      t.equal(
        page.one('company-tax-value')?.props.value,
        '0101234567',
        `${lang}: open, the stored MST in the field`
      );
      fill(page.one('company-tax-value'), ' 0101234567-001 ');
      fillRowReason(page, 'company-tax', 'Synthetic: the branch');
      await saveRow(page, 'company-tax');
      await settle(8);
      t.deepEqual(
        srv.sent.at(-1),
        {
          companyTaxCode: { value: '0101234567-001' },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: the branch',
        },
        `${lang}: the body (trimmed; the core checks)`
      );
      t.equal(
        savedOf(page, 'company-tax'),
        `${T['company.saved']} ${ses().tn('company.lapsed', 2)} ${
          T['company.lapsedNext']
        }`,
        `${lang}: saved, with the two approvals it lapsed and who acts on them (Product/UX S3-2)`
      );
      const link = page.one('company-lapsed-link');
      const to = JSON.stringify(link?.props.to ?? link?.props.href ?? '');
      t.deepEqual(
        [flat(link), to.includes('/approvals'), to.includes('stale')],
        [T['company.lapsedSee'], true, true],
        `${lang}: the closed row links them: Approvals, “Changed since request”`
      );
      t.ok(
        rowText(page, 'company-tax').includes('0101234567-001'),
        `${lang}: the row shows the new value`
      );
      t.equal(s.lang, lang, `${lang}: the session's language`);
    } finally {
      page.unmount();
    }
    // Product/UX S3-1: a wrong MST is said at its field, which takes
    // focus; nothing is sent and the row stays open.
    const wrong = server(PROFILES.vn);
    const page2 = await settingsPage(wrong.mocks);
    try {
      await openRow(page2, 'company-tax');
      fill(page2.one('company-tax-value'), '12345');
      fillRowReason(page2, 'company-tax', 'Synthetic: a slip');
      await saveRow(page2, 'company-tax');
      await settle(8);
      const input = page2.one('company-tax-value');
      t.deepEqual(
        [
          wrong.sent.length,
          page2.byTest('field-error').map(flat),
          input?.props['aria-invalid'],
          input?.props['aria-describedby'],
          wrong.focus.at(-1),
          errorOf(page2, 'company-tax'),
          page2.byTest('setting-edit').length,
        ],
        [
          0,
          [T['company.tax.refused.TAX_CODE_VN_SHAPE']],
          true,
          'company-tax-format company-tax-issue',
          '#company-tax-value',
          '',
          1,
        ],
        `${lang}: a wrong MST at its field, described by it and focused; nothing sent, no row error, still open`
      );
      fill(page2.one('company-tax-value'), '0101234567');
      await settle(2);
      t.equal(
        page2.byTest('field-error').length,
        0,
        `${lang}: typed right, the field's words go`
      );
    } finally {
      page2.unmount();
    }
    // What the browser lets through and the core refuses (India's GSTIN is
    // the core's alone) is said at the field, in words; the row stays open
    // (task set3, set1 FU 6: SettingsRow's fieldError).
    signIn(lang, 'in');
    const refused = server(PROFILES.in, {
      refuse: {
        code: 'VALIDATION_ERROR',
        details: { field: 'taxCode', reason: 'TAX_CODE_GSTIN_SHAPE' },
      },
    });
    const page3 = await settingsPage(refused.mocks);
    try {
      await openRow(page3, 'company-tax');
      fill(page3.one('company-tax-value'), '27AAPFU0939F1ZX');
      fillRowReason(page3, 'company-tax', 'Synthetic: a slip');
      await saveRow(page3, 'company-tax');
      await settle(8);
      const field = page3.where('id', 'company-tax-issue')[0];
      const input = page3.one('company-tax-value');
      t.deepEqual(
        [
          refused.sent.length,
          field ? textOf(field).replace(/\s+/g, ' ').trim() : null,
          input?.props['aria-invalid'],
          errorOf(page3, 'company-tax'),
          rowOpen(page3, 'company-tax'),
          refused.focus.at(-1),
          (page3.where('id', 'company-tax-reason')[0]?.props.value as
            | string
            | undefined) ?? null,
        ],
        [
          1,
          T['company.tax.refused.TAX_CODE_GSTIN_SHAPE'],
          true,
          '',
          true,
          '#company-tax-value',
          'Synthetic: a slip',
        ],
        `${lang}: the core's refusal in words at the field, the row open, no box, the reason kept`
      );
      // Typing again clears it.
      fill(page3.one('company-tax-value'), '27AAPFU0939F1ZV');
      await settle();
      t.notOk(
        page3.where('id', 'company-tax-issue')[0],
        `${lang}: typing again clears it`
      );
    } finally {
      page3.unmount();
    }
  }
  t.end();
});

test('issue 129 3: the address: a missing field said at itself and focused, nothing sent; the body; email and phone: empty clears', async (t) => {
  const T = words('en');
  signIn('en', 'us');
  const srv = server(PROFILES.us);
  const page = await settingsPage(srv.mocks);
  try {
    await openRow(page, 'company-address');
    t.equal(
      page.one('company-address-country')?.props.value,
      'United States',
      'no address yet: the country filled in from the company'
    );
    fill(page.one('company-address-addressLine1'), '1 Sample Street');
    fillRowReason(page, 'company-address', 'Synthetic: the office');
    await saveRow(page, 'company-address');
    await settle(4);
    t.deepEqual(
      [
        srv.sent.length,
        page
          .byTest('field-error')
          .map((n: TestNode) => [n.props['data-field'], flat(n)]),
        srv.focus.at(-1),
        page.one('company-address-city')?.props['aria-describedby'],
        errorOf(page, 'company-address'),
      ],
      [
        0,
        [['company-address-city', T['company.address.required']]],
        '#company-address-city',
        'company-address-city-missing',
        '',
      ],
      'the city missing: said at it, focused, described by it; no row error; nothing sent'
    );
    fill(page.one('company-address-city'), 'Springfield');
    await saveRow(page, 'company-address');
    await settle(8);
    t.deepEqual(
      srv.sent.at(-1)?.companyContact,
      {
        address: {
          addressLine1: '1 Sample Street',
          city: 'Springfield',
          country: 'United States',
        },
      },
      'the address sent: the lines typed, empty optional ones left out'
    );
    t.ok(
      rowText(page, 'company-address').includes('1 Sample Street'),
      'the row shows the new address'
    );

    await openRow(page, 'company-email');
    fill(page.one('company-email-new'), ' books@example.com ');
    fillRowReason(page, 'company-email', 'Synthetic: the books inbox');
    await saveRow(page, 'company-email');
    await settle(8);
    t.deepEqual(
      srv.sent.at(-1)?.companyContact,
      { email: 'books@example.com' },
      'the email, trimmed'
    );
    await openRow(page, 'company-email');
    fill(page.one('company-email-new'), '  ');
    fillRowReason(page, 'company-email', 'Synthetic: no inbox');
    await saveRow(page, 'company-email');
    await settle(8);
    t.deepEqual(
      srv.sent.at(-1)?.companyContact,
      { email: null },
      'an empty email clears (null)'
    );
    await openRow(page, 'company-phone');
    fill(page.one('company-phone-new'), '');
    fillRowReason(page, 'company-phone', 'Synthetic: no phone');
    await saveRow(page, 'company-phone');
    await settle(8);
    t.deepEqual(
      srv.sent.at(-1)?.companyContact,
      { phone: null },
      'an empty phone clears (null)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 129 4: VN with e-invoicing on: each row says how many approvals its change lapses, in each language', async (t) => {
  for (const lang of LANGS) {
    signIn(lang, 'vn');
    const lapses = { address: 3, taxCode: 2, email: 1, name: 0 };
    const page = await settingsPage(server({ ...PROFILES.vn, lapses }).mocks);
    try {
      const lines: Record<string, string[]> = {};
      for (const [row, base] of [
        ['address', 'company-address'],
        ['taxCode', 'company-tax'],
        ['email', 'company-email'],
        ['name', 'company-name'],
        ['phone', 'company-phone'],
      ]) {
        await openRow(page, base);
        lines[row] = allNodes(page.where('data-row', base)[0]!)
          .filter((n) => n.props?.['data-test'] === 'company-lapse')
          .map(flat);
      }
      const tn = ses().tn;
      t.deepEqual(
        lines,
        {
          address: [tn('company.lapse.address', 3)],
          taxCode: [tn('company.lapse.taxCode', 2)],
          email: [tn('company.lapse.email', 1)],
          name: [],
          phone: [],
        },
        `${lang}: the count by kind, in the row being changed; none at 0 or for the phone`
      );
      t.ok(
        Object.values(lines)
          .flat()
          .every((l) => l && !/\{|\}/.test(l)),
        `${lang}: every line filled in`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 129 5: the name: the rename call; the session’s company follows', async (t) => {
  const s = signIn('en', 'vn');
  const srv = server(PROFILES.vn);
  const page = await settingsPage(srv.mocks);
  try {
    await openRow(page, 'company-name');
    fill(page.one('company-name-new'), '');
    fillRowReason(page, 'company-name', 'Synthetic: renamed');
    await saveRow(page, 'company-name');
    await settle(4);
    t.deepEqual(
      [srv.renamed.length, srv.focus.at(-1), errorOf(page, 'company-name')],
      [0, '#company-name-new', ''],
      'an empty name: said at the field, focused; nothing sent'
    );
    fill(page.one('company-name-new'), 'Sông Hồng Synthetic 2 (sample)');
    await saveRow(page, 'company-name');
    await settle(8);
    t.deepEqual(
      [srv.renamed.at(-1), s.company?.name, srv.sent.length],
      [
        {
          id: 'sample-129',
          companyName: 'Sông Hồng Synthetic 2 (sample)',
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: renamed',
        },
        'Sông Hồng Synthetic 2 (sample)',
        0,
      ],
      'the rename call (as on Companies), the session’s company named anew; no settings save'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 129 6: anyone but the owner reads the group: no Change', async (t) => {
  signIn('en', 'vn', 'viewer');
  const page = await settingsPage(server(PROFILES.vn).mocks);
  try {
    t.ok(rowsIn(page).length > 0, 'the group shows');
    t.deepEqual(
      allNodes(groupOf(page)!)
        .filter((n) => n.props?.['data-test'] === 'setting-change')
        .map((n) => n.props.id),
      [],
      'no Change on any row'
    );
    t.ok(
      rowText(page, 'company-email').includes('ketoan@example.com'),
      'the values read'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 129 7: every company.* word in en, vi and pl; plurals by each language’s forms', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('company.'));
  t.ok(keys.length > 40, `${keys.length} words`);
  const stem = (k: string) => k.replace(/\.(one|few|many|other)$/, '');
  const stems = [...new Set(keys.map(stem))];
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const has = (s: string) =>
      m[s] !== undefined ||
      Object.keys(m).some((k) => stem(k) === s && k !== s);
    t.deepEqual(
      stems.filter((s) => !has(s)),
      [],
      `${lang}: every word there`
    );
  }
  t.end();
});

test('issue 129 8 (Product/UX S3-1): the browser’s tax code check and the core’s agree, over one table', (t) => {
  // The core stays the authority; the browser only says a wrong format at
  // the field before anything is sent. Each case: refused by both (with
  // the same reason) or by neither. India is the core's alone.
  const CASES: [string, string, boolean][] = [
    ['vn', '0101234567', false],
    ['vn', '0101234567-001', false],
    ['vn', '0101234567001', false],
    ['vn', ' 0101234567 ', false],
    ['vn', '0101234567-000', false],
    ['vn', '010123456', false],
    ['vn', '01012345678', false],
    ['vn', '012345678901', false],
    ['vn', '012345678901', true],
    ['vn', '0101234567-01', true],
    ['vn', 'MST0101234567', false],
    ['us', '12-3456789', false],
    ['us', '123456789', false],
    ['us', '12-345678', false],
    ['us', '1-23456789', false],
    ['pl', '123-456-32-18', false],
    ['pl', '1234563218', false],
    ['pl', '123 456 32 18', false],
    ['pl', '1234563219', false],
    ['pl', '123456321', false],
    ['pl', '0000000000', false],
    // The weighted sum leaves 10: no NIP has this (the check can't be 10).
    ['pl', '1000000160', false],
    ['ch', 'CHE-123.456.789', false],
  ];
  const ui = taxCodeIssue;
  for (const [cc, raw, household] of CASES) {
    let core: string | null = null;
    try {
      checkTaxCode(cc, raw, { household });
    } catch (e) {
      core = `company.tax.refused.${
        (e as { details?: { reason?: string } }).details?.reason ?? '?'
      }`;
    }
    t.equal(
      ui(cc, raw, household),
      core,
      `${cc} ${JSON.stringify(raw)}${household ? ' (household)' : ''}: ${
        core ?? 'accepted'
      } by both`
    );
  }
  t.equal(ui('vn', '   '), null, 'empty: no issue (it clears)');
  t.equal(ui('in', 'not a gstin'), null, 'India: left to the core');
  t.end();
});

test('issue 129 9 (Product/UX S4-1): the country in the reader’s language, from its code', async (t) => {
  const want: Record<string, string> = {
    en: 'Vietnam',
    vi: 'Việt Nam',
    pl: 'Wietnam',
  };
  for (const lang of LANGS) {
    signIn(lang, 'vn');
    const srv = server({ ...PROFILES.vn, country: 'Stored name (sample)' });
    const page = await settingsPage(srv.mocks);
    try {
      const row = rowText(page, 'company-country');
      t.ok(
        row.includes(want[lang]) && !row.includes('Stored name'),
        `${lang}: ${want[lang]} (${row})`
      );
    } finally {
      page.unmount();
    }
  }
  t.equal(
    countryWords('zz9', 'Somewhere (sample)', 'en'),
    'Somewhere (sample)',
    'a code that is no region: the stored name'
  );
  t.equal(countryWords(null, null, 'en'), null, 'neither: none');
  t.end();
});

test('issue 129 10 (Product/UX S3-2): a rename that lapses approvals says who acts and links them', async (t) => {
  const T = words('en');
  signIn('en', 'vn');
  const srv = server({
    ...PROFILES.vn,
    lapses: { ...PROFILES.vn.lapses, name: 1 },
  });
  const page = await settingsPage(srv.mocks);
  try {
    await openRow(page, 'company-name');
    fill(page.one('company-name-new'), 'Sông Hồng Synthetic 3 (sample)');
    fillRowReason(page, 'company-name', 'Synthetic: renamed');
    await saveRow(page, 'company-name');
    await settle(8);
    t.deepEqual(
      [
        savedOf(page, 'company-name'),
        page.byTest('company-lapsed-link').length,
      ],
      [
        `${T['company.saved']} ${ses().tn('company.lapsed', 1)} ${
          T['company.lapsedNext']
        }`,
        1,
      ],
      'the count said before Save is what the saved line says, with who acts and the link'
    );
  } finally {
    page.unmount();
  }
  const srv2 = server(PROFILES.vn, { lapsed: 2 });
  const page2 = await settingsPage(srv2.mocks);
  try {
    await openRow(page2, 'company-address');
    fill(page2.one('company-address-addressLine1'), '2 Phố Mẫu');
    fillRowReason(page2, 'company-address', 'Synthetic: moved');
    await saveRow(page2, 'company-address');
    await settle(8);
    t.deepEqual(
      [
        savedOf(page2, 'company-address'),
        rowText(page2, 'company-address').includes(T['company.lapsedSee']),
      ],
      [
        `${T['company.saved']} ${ses().tn('company.lapsed', 2)} ${
          T['company.lapsedNext']
        }`,
        true,
      ],
      'an address save that lapses two: who acts, and the link in its row'
    );
  } finally {
    page2.unmount();
  }
  t.end();
});

test('set3 P3b (lead note, hh3 S3-3): /settings?focus=company-tax opens the tax code row and focuses the tax code, as ?focus=uen; anyone else: the row closed, focus on its heading', async (t) => {
  for (const lang of ['en', 'vi'] as Lang[]) {
    signIn(lang, 'vn');
    const s = server(PROFILES.vn);
    const page = await settingsPage(s.mocks, '/settings?focus=company-tax');
    try {
      t.deepEqual(
        [
          rowOpen(page, 'company-tax'),
          page.where('id', 'company-tax-value').length,
          s.focus[s.focus.length - 1],
        ],
        [true, 1, '#company-tax-value'],
        `${lang}, the owner: the row open, focus on the tax code`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en', 'vn', 'viewer');
  const s = server(PROFILES.vn);
  const page = await settingsPage(s.mocks, '/settings?focus=company-tax');
  try {
    t.deepEqual(
      [
        rowOpen(page, 'company-tax'),
        page.where('id', 'company-tax-value').length,
        s.focus.includes('#company-tax-value'),
        s.focus[s.focus.length - 1],
      ],
      [false, 0, false, '[data-row=company-tax] h3'],
      'a viewer: the row closed, no field; focus on the row’s heading'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
