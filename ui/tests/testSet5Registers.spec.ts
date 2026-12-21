import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { OWNER_PAGES, viewerMayOpen } from '../src/lib/credentials';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { SECTION_PARTS, settingsEntry, settingsMoved } from '../src/lib/nav';
import {
  aaaLine,
  partnersLine,
  shareholdersLine,
} from '../src/lib/settingsSummary';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * task set5 (issue 147; Settings audit §3 item 7; Product/UX set5 ask 1),
 * on synthetic data only, with the API mocked: the shareholders' and
 * partners' registers on their own pages under Lists, Settings keeping a
 * summary row with Open (the writes themselves stay pinned where they were:
 * testUiR156 and testUiR162 now mount these pages, testUiU126 the
 * allocation's Settings part).
 * 1. Lists: Shareholders under "The S corporation" for a US S corporation
 *    only, Partners under "The partnership" for a US partnership only; a
 *    named approver is offered them, a viewer isn't.
 * 2. The pages: the owner's register with h2 headings and the Settings
 *    link; a named approver reads it with no write control and no
 *    Settings link; another type: the empty state, no register.
 * 3. Settings: Shareholders and Partners are summary rows whose Open goes
 *    to the page; no register left in Settings; the opening AAA and the
 *    allocation rows keep their forms (h4 parts, no heading of their own).
 * 4. Old addresses: Settings' ?focus=s-corp-codes and ?focus=partners go
 *    to the pages (router.ts); the pages' ?focus= puts focus where asked.
 * 5. The summary rows: the first three by share, then "and n more"; the
 *    opening AAA's latest two.
 * 6. The words in en, vi and pl: each, with the same placeholders,
 *    translated; no key named as a plural category but the plural's own;
 *    the retired keys gone and unused.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const ui = path.resolve(__dirname, '../src');
const pages = path.join(ui, 'pages');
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
type Who = 'owner' | 'approver' | 'viewer';
function signIn(lang: Lang, type: string, who: Who = 'owner') {
  const s = ses();
  if (who === 'approver')
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'approver');
  else if (who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'viewer');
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
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const tags = (n: TestNode | null | undefined) =>
  n ? allNodes(n).map((x) => x.tag) : [];
const hrefs = (n: TestNode | null | undefined) =>
  n
    ? allNodes(n)
        .map((x) => String(x.props.href ?? ''))
        .filter(Boolean)
    : [];

/* ---- synthetic settings, as GET /api/approvals/settings answers ---- */
const SHAREHOLDING = {
  asOf: '2026-12-10',
  shareholders: [
    { party: 'Jordan Sample', shares: 75 },
    { party: 'Casey Sample', shares: 25 },
  ],
  totalShares: 100,
  history: [
    {
      party: 'Jordan Sample',
      shares: 100,
      effectiveFrom: '2026-01-01',
      kind: 'issued',
      changeDate: '2026-01-01',
      approverId: 'Sample Owner',
      reason: 'Synthetic',
      actionId: 'APA-0001',
    },
  ],
  changes: [
    {
      change: 'APA-0001',
      kind: 'issued',
      changeDate: '2026-01-01',
      effectiveFrom: '2026-01-01',
      parties: ['Jordan Sample'],
      words: 'server words',
      withdrawable: true,
    },
  ],
};
const share = (party: string, pct: string) => ({
  party,
  partnerType: 'general',
  profitPercent: pct,
  lossPercent: pct,
});
const PARTNERS = {
  asOf: '2026-12-10',
  partners: [
    { ...share('Partner A (sample)', '60%'), since: '2026-04-01' },
    { ...share('Partner B (sample)', '40%'), since: '2026-01-01' },
  ],
  left: [],
  changes: [
    {
      change: 'APA-0002',
      effectiveFrom: '2026-04-01',
      words: 'synthetic server words',
      withdrawable: true,
      partners: [
        share('Partner A (sample)', '60%'),
        share('Partner B (sample)', '40%'),
      ],
    },
    {
      change: 'APA-0001',
      effectiveFrom: '2026-01-01',
      words: 'synthetic server words',
      withdrawable: false,
      partners: [
        share('Partner A (sample)', '50%'),
        share('Partner B (sample)', '50%'),
      ],
    },
  ],
  allocation: [],
  notes: {
    accounts: 'synthetic accounts note',
    guaranteedPayments: 'synthetic guaranteed payments note',
    split: 'synthetic split note',
  },
};
function settingsFor(type: string) {
  // A new S corporation: nothing recorded yet, no rows sent.
  if (type === 's-corp-new')
    return {
      requireSecondApprover: false,
      purchaseOrderApprovalAbove: null,
      organizationType: 's-corp',
      organizationTypes: [],
    };
  return {
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: type,
    organizationTypes: [],
    ...(type === 's-corp'
      ? {
          shareholding: SHAREHOLDING,
          sCorpStatedFigures: {
            openingAAA: [
              {
                fiscalYearStart: '2026-01-01',
                amount: '1200.00',
                approverId: 'Sample Owner',
                actionId: 'APA-0003',
              },
            ],
            payrollCodes: [],
          },
        }
      : {}),
    ...(type === 'partnership' ? { partners: PARTNERS } : {}),
  };
}
/** The API, and where focus was asked to go (lib/focusHeading). */
function mocks(type: string, focused: string[] = []) {
  const record = async (sel: string) => {
    focused.push(sel);
    return true;
  };
  return {
    'lib/focusHeading': {
      ...focusHeading,
      focusAfter: record,
      focusAfterIfStill: record,
    },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api: {
        approvalSettings: async () => ({ settings: settingsFor(type) }),
        approverActions: async () => ({ actions: [] }),
        partyNames: async () => ({ parties: { names: [] } }),
        setApprovalSettings: async () => {
          throw new Error('no write in this spec');
        },
      },
      token: () => TOKEN,
      handleError,
    },
  };
}
async function mount(page: string, route: string, m: Any) {
  const p = await mountPage(path.join(pages, page), { route, mocks: m });
  await settle(8);
  return p;
}
const ownWrites = (p: Any, ids: string[]) => ids.filter((id) => p.one(id));
const S_CORP_WRITES = [
  's-corp-open-record',
  's-corp-open-code',
  's-corp-open-aaa',
  's-corp-withdraw',
];
const PARTNER_WRITES = [
  'partners-open-record',
  'partners-withdraw',
  'partners-alloc-open',
];

test('set5 1: Lists: Shareholders under “The S corporation”, Partners under “The partnership”, each for its type only; a named approver is offered them, a viewer isn’t', async (t) => {
  const m = words('en');
  const parts = SECTION_PARTS['nav.lists'].map((p) => p.key);
  t.deepEqual(
    parts.slice(parts.indexOf('cooperative'), parts.indexOf('imports') + 1),
    ['cooperative', 'sCorporation', 'partnership', 'imports'],
    'the two headings after The cooperative, before Imports (Product/UX Q1)'
  );
  const listsFor = async (type: string, who: Who = 'owner') => {
    signIn('en', type, who);
    const n = await mountPage(path.resolve(ui, 'components/SectionPage.vue'), {
      route: '/lists',
      props: { section: 'nav.lists' },
      mocks: mocks(type),
    });
    const out = { hrefs: hrefs(n.root), text: flat(n.root) };
    n.unmount();
    return out;
  };
  const s = await listsFor('s-corp');
  t.ok(
    s.hrefs.includes('/shareholders') &&
      !s.hrefs.includes('/partners') &&
      s.text.includes(m['nav.part.sCorporation']) &&
      s.text.includes(m['nav.about.shareholders']),
    'a US S corporation: Shareholders, under its heading, with its line'
  );
  const p = await listsFor('partnership');
  t.ok(
    p.hrefs.includes('/partners') &&
      !p.hrefs.includes('/shareholders') &&
      p.text.includes(m['nav.part.partnership']),
    'a US partnership: Partners, under its heading'
  );
  const llc = await listsFor('llc');
  t.ok(
    !llc.hrefs.includes('/partners') && !llc.hrefs.includes('/shareholders'),
    'another type: neither'
  );
  const named = await listsFor('s-corp', 'approver');
  t.ok(
    named.hrefs.includes('/shareholders'),
    'a named approver is offered it (they read the register)'
  );
  t.deepEqual(
    [
      viewerMayOpen('shareholders'),
      viewerMayOpen('partners'),
      OWNER_PAGES.has('shareholders'),
      OWNER_PAGES.has('partners'),
    ],
    [false, false, false, false],
    'a viewer isn’t (the server refuses them the settings read); not the owner’s alone'
  );
  t.end();
});

test('set5 2: the pages: the owner’s register (h2) and Settings link; a named approver reads it with no write control; another type: the empty state', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang, 's-corp');
    let p = await mount('Shareholders.vue', '/shareholders', mocks('s-corp'));
    try {
      const card = p.one('s-corp');
      t.ok(
        card &&
          card.props['data-part'] === 'register' &&
          p.one('s-corp-holders-box') &&
          p.one('s-corp-codes') &&
          !p.one('s-corp-aaa'),
        `${lang}: the register and the payroll codes; the opening AAA is Settings’`
      );
      const h = tags(card).filter((x) => /^h\d$/.test(x));
      t.ok(
        h.length >= 3 && h.every((x) => x === 'h2'),
        `${lang}: its headings h2 under the page’s h1 (S3-1): ${h.join(',')}`
      );
      t.ok(
        tags(p.root).filter((x) => x === 'h1').length === 1,
        `${lang}: one h1`
      );
      t.deepEqual(
        [
          hrefs(p.one('shareholders-aaa-link')),
          flat(p.one('shareholders-aaa-link')),
        ],
        [['/settings?focus=s-corp-aaa'], m['shareholders.aaaLink']],
        `${lang}: the owner’s link to the opening AAA`
      );
      t.deepEqual(
        ownWrites(p, S_CORP_WRITES),
        ['s-corp-open-record', 's-corp-open-code', 's-corp-withdraw'],
        `${lang}: the owner’s forms, each behind its button`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 's-corp', 'approver');
    p = await mount('Shareholders.vue', '/shareholders', mocks('s-corp'));
    try {
      t.deepEqual(
        [
          !!p.one('s-corp-holders-box'),
          ownWrites(p, S_CORP_WRITES),
          !!p.one('shareholders-aaa-link'),
          flat(p.one('s-corp-owner-only')),
          allNodes(p.root).filter((x) => x.tag === 'form').length,
        ],
        [true, [], false, m['sCorp.ownerOnly'], 0],
        `${lang}: a named approver reads the register; no write control, no form, no Settings link`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 's-corp');
    p = await mount('Shareholders.vue', '/shareholders', mocks('s-corp-new'));
    try {
      t.ok(
        p.one('s-corp') &&
          p.one('s-corp-none') &&
          !p.one('shareholders-not-s-corp'),
        `${lang}: a new S corporation, nothing sent yet: its register, none recorded (not the empty state)`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 'llc');
    p = await mount('Shareholders.vue', '/shareholders', mocks('llc'));
    try {
      t.deepEqual(
        [
          flat(p.one('shareholders-not-s-corp')),
          !!p.one('s-corp'),
          !!p.one('shareholders-aaa-link'),
        ],
        [m['shareholders.notSCorp'], false, false],
        `${lang}: not an S corporation: the empty state, no register, no link`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 'partnership');
    p = await mount('Partners.vue', '/partners', mocks('partnership'));
    try {
      const card = p.one('partners');
      const h = tags(card).filter((x) => /^h\d$/.test(x));
      t.ok(
        card?.props['data-part'] === 'register' &&
          !p.one('partners-alloc') &&
          h.length >= 2 &&
          h.every((x) => x === 'h2'),
        `${lang}: the partners register, h2 headings; the allocation is Settings’`
      );
      t.deepEqual(
        [
          hrefs(p.one('partners-alloc-link')),
          flat(p.one('partners-alloc-link')),
          ownWrites(p, PARTNER_WRITES),
          !!p.one('partners-owner-only'),
          m['partners.allocLink'].startsWith(m['partners.alloc.title']),
        ],
        [
          ['/settings?focus=partners-allocation'],
          m['partners.allocLink'],
          ['partners-open-record', 'partners-withdraw'],
          false,
          true,
        ],
        `${lang}: shares changed: the owner’s link names the Settings row it opens (verifier S4-1); the owner’s forms, no owner-only line`
      );
      const table = p.one('partners-table');
      const cells = allNodes(table).filter((x) => x.tag === 'td');
      t.ok(
        /\btbl-cards-wide\b/.test(String(table?.props.class)) &&
          table?.props.role === 'table' &&
          cells.length === 10 &&
          cells.every((c) => c.props.role === 'cell') &&
          cells.filter((c) => c.props['data-label']).length === 8,
        `${lang}: below 640 px one card per partner, each cell but the name labelled; still a table to a screen reader (Product/UX ask 2 S3-1)`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 'partnership', 'approver');
    p = await mount('Partners.vue', '/partners', mocks('partnership'));
    try {
      t.deepEqual(
        [
          !!p.one('partners-table-box'),
          ownWrites(p, PARTNER_WRITES),
          !!p.one('partners-alloc-link'),
          allNodes(p.root).filter((x) => x.tag === 'form').length,
          flat(p.one('partners-owner-only')),
        ],
        [true, [], false, 0, m['partners.ownerOnly']],
        `${lang}: a named approver reads the partners; no write control, no form, no Settings link; who records them, once (verifier S3-1)`
      );
    } finally {
      p.unmount();
    }

    signIn(lang, 'llc');
    p = await mount('Partners.vue', '/partners', mocks('llc'));
    try {
      t.deepEqual(
        [flat(p.one('partners-not-partnership')), !!p.one('partners')],
        [m['partners.notPartnership'], false],
        `${lang}: not a partnership: the empty state, no register`
      );
    } finally {
      p.unmount();
    }
  }
  t.end();
});

test('set5 3: Settings: Shareholders and Partners are summary rows with Open to their page; no register left in Settings; the opening AAA and the split keep their rows', async (t) => {
  const m = words('en');
  signIn('en', 's-corp');
  let p = await mount('Settings.vue', '/settings', mocks('s-corp'));
  try {
    const row = p.where('data-row', 's-corp')[0];
    t.ok(
      flat(row).includes(m['sCorp.shareholders.title']) &&
        flat(row).includes('Jordan Sample') &&
        hrefs(row).includes('/shareholders'),
      'the Shareholders row: who holds what, Open to the page'
    );
    t.deepEqual(
      [
        's-corp-holders-box',
        's-corp-record-part',
        's-corp-codes',
        's-corp-withdraw',
      ].filter((id) => p.one(id)),
      [],
      'no register, no payroll codes in Settings'
    );
    const aaa = p.where('data-row', 's-corp-aaa')[0];
    t.ok(
      flat(aaa).includes(m['sCorp.aaa.title']) &&
        allNodes(aaa).some((x) => x.props['data-test'] === 's-corp-open-aaa') &&
        !allNodes(p.one('s-corp')).some((x) => /^h\d$/.test(x.tag)),
      'the opening AAA row: its form in the row’s body, no heading of its own (the row’s h3 names it)'
    );
  } finally {
    p.unmount();
  }
  signIn('en', 'partnership');
  p = await mount('Settings.vue', '/settings', mocks('partnership'));
  try {
    const row = p.where('data-row', 'partners')[0];
    t.ok(
      flat(row).includes('Partner A (sample)') &&
        hrefs(row).includes('/partners'),
      'the Partners row: the shares, Open to the page'
    );
    t.deepEqual(
      ['partners-today', 'partners-record-part', 'partners-changes'].filter(
        (id) => p.one(id)
      ),
      [],
      'no register in Settings'
    );
    const split = p.where('data-row', 'partners-allocation')[0];
    t.ok(
      flat(split).includes(m['partners.alloc.title']) &&
        flat(split).includes(m['partners.alloc.none']) &&
        allNodes(split).some((x) => x.props['data-test'] === 'partners-alloc'),
      'shares changed: the split’s row, what is recorded, its form in the body'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('set5 4: old addresses: Settings’ ?focus=s-corp-codes and ?focus=partners go to the pages; the pages put focus where asked', async (t) => {
  t.deepEqual(
    [
      settingsMoved('s-corp-codes'),
      settingsMoved('partners'),
      settingsMoved('s-corp-aaa'),
      settingsMoved('partners-allocation'),
      settingsMoved(undefined),
    ],
    [
      { name: 'shareholders', query: { focus: 'codes' } },
      { name: 'partners', query: { focus: 'record' } },
      null,
      null,
      null,
    ],
    'the two that moved; the opening AAA and the split stay in Settings'
  );
  const router = fs.readFileSync(path.join(ui, 'router.ts'), 'utf8');
  // Issue 247: the guard is lib/nav settingsEntry, which sends the owner's
  // moved addresses on with settingsMoved, as before.
  t.ok(
    /path: '\/settings',\s*name: 'settings',\s*component: Settings,[\s\S]{0,200}beforeEnter: \(to\) => settingsEntry\(to\.query\)/.test(
      router
    ),
    'the settings route sends them on before Settings opens'
  );
  t.deepEqual(
    [
      settingsEntry({ focus: 's-corp-codes' }, true),
      settingsEntry({ focus: 'partners' }, true),
      settingsEntry({ focus: 'zone' }, true),
    ],
    [
      { name: 'shareholders', query: { focus: 'codes' } },
      { name: 'partners', query: { focus: 'record' } },
      true,
    ],
    'the owner: the two that moved go on; a row of Settings stays'
  );
  const LINKS: [string, string][] = [
    [
      'components/DistributionChecks.vue',
      "{ name: 'shareholders', query: { focus: 'codes' } }",
    ],
    [
      'components/Form1120SSheet.vue',
      "{ name: 'shareholders', query: { focus: 'codes' } }",
    ],
    [
      'components/Form1065Sheet.vue',
      "{ name: 'partners', query: { focus: 'record' } }",
    ],
    ['pages/Form1065.vue', "{ name: 'partners', query: { focus: 'record' } }"],
  ];
  for (const [f, to] of LINKS) {
    const x = fs.readFileSync(path.join(ui, f), 'utf8');
    t.ok(
      x.includes(to) && !/focus: '(s-corp-codes|partners)'/.test(x),
      `${f}: links the page, not Settings`
    );
  }
  for (const who of ['owner', 'approver'] as Who[]) {
    const focused: string[] = [];
    signIn('en', 's-corp', who);
    const p = await mount(
      'Shareholders.vue',
      '/shareholders?focus=codes',
      mocks('s-corp', focused)
    );
    p.unmount();
    t.equal(
      focused.at(-1),
      who === 'owner' ? '#s-corp-open-code' : '#s-corp-codes',
      `?focus=codes, ${who}: ${who === 'owner' ? 'its button' : 'its section'}`
    );
  }
  const focused: string[] = [];
  signIn('en', 'partnership');
  const p = await mount(
    'Partners.vue',
    '/partners?focus=record',
    mocks('partnership', focused)
  );
  p.unmount();
  t.equal(focused.at(-1), '#partners-open-record', '?focus=record: Record');
  t.end();
});

test('set5 5: the summary rows: the first three by share, then “and n more”; the opening AAA’s latest two', (t) => {
  const tt = (k: string, p: Record<string, string | number> = {}) =>
    `${k}(${Object.entries(p)
      .map(([a, b]) => `${a}=${b}`)
      .join(',')})`;
  const tn = (k: string, n: number) => `${k}#${n}`;
  const num = (v: unknown) => String(v);
  const holders = ['A', 'B', 'C', 'D', 'E'].map((party, i) => ({
    party,
    shares: i + 1,
  }));
  const line = shareholdersLine(
    {
      ...SHAREHOLDING,
      shareholders: holders,
      totalShares: 15,
    } as Any,
    tt,
    num,
    tn
  );
  t.equal(
    line,
    [
      'settings.owners.shareholder(party=E,shares=5,percent=33.33)',
      'settings.owners.shareholder(party=D,shares=4,percent=26.67)',
      'settings.owners.shareholder(party=C,shares=3,percent=20)',
    ].join(' · ') + ' settings.owners.andMore#2',
    'five shareholders: the largest three, then “and 2 more”'
  );
  t.equal(
    shareholdersLine(
      {
        ...SHAREHOLDING,
        shareholders: holders.slice(0, 3),
        totalShares: 6,
      } as Any,
      tt,
      num,
      tn
    ).includes('andMore'),
    false,
    'three: all of them, nothing more'
  );
  const p = partnersLine(
    {
      ...PARTNERS,
      partners: ['10%', '30%', '20%', '40%'].map((x, i) => ({
        ...share(`P${i}`, x),
        since: '2026-01-01',
      })),
    } as Any,
    tt,
    num,
    tn
  );
  t.ok(
    p.startsWith('settings.owners.partner(party=P3,percent=40%)') &&
      p.endsWith('settings.owners.andMore#1') &&
      !p.includes('P0'),
    'four partners: the largest profit shares first, the smallest left to Open'
  );
  const years = ['2024', '2026', '2025'].map((y) => ({
    fiscalYearStart: `${y}-01-01`,
    amount: '1.00',
    approverId: 'x',
    actionId: null,
  }));
  t.equal(
    aaaLine(
      { openingAAA: years, payrollCodes: [] },
      tt,
      (d) => d,
      (a) => `$${a}`,
      tn
    ),
    'sCorp.aaa.stated(date=2026-01-01,amount=$1.00) · sCorp.aaa.stated(date=2025-01-01,amount=$1.00) settings.owners.andMore#1',
    'three years stated: the latest two, then “and 1 more”'
  );
  t.end();
});

const NEW_KEYS = [
  'nav.part.sCorporation',
  'nav.part.partnership',
  'nav.shareholders',
  'nav.about.shareholders',
  'nav.partners',
  'nav.about.partners',
  'shareholders.intro',
  'shareholders.notSCorp',
  'shareholders.aaaLink',
  'partners.intro',
  'partners.notPartnership',
  'partners.allocLink',
  'distChecks.wages.pageLink',
  'f1065.check.recordPage',
  'f1065.refused.recordPartnersPage',
  'partners.ownerOnly',
];
const RETIRED = [
  'sCorp.title',
  'sCorp.what',
  'partners.what',
  'distChecks.wages.cardLink',
  'f1065.check.record',
  'f1065.refused.recordPartners',
];
test('set5 6: the words: each in en, vi and pl, same placeholders, translated; “and n more” a plural; the retired keys gone and unused', (t) => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  const en = words('en');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      NEW_KEYS.filter((k) => !en[k] || !m[k] || holes(m[k]) !== holes(en[k])),
      [],
      `${lang}: each, with the same placeholders`
    );
    t.deepEqual(
      NEW_KEYS.filter((k) => m[k] === en[k]),
      [],
      `${lang}: translated`
    );
    t.ok(
      m['settings.owners.andMore.other']?.includes('{count}'),
      `${lang}: “and n more”, its count`
    );
  }
  t.ok(
    en['settings.owners.andMore.one'] && en['settings.owners.andMore.other'],
    'en: one and other'
  );
  t.ok(
    ['one', 'few', 'many', 'other'].every(
      (c) => words('pl')[`settings.owners.andMore.${c}`]
    ),
    'pl: each of its plural forms'
  );
  t.deepEqual(
    NEW_KEYS.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    [],
    'no other key named as a plural category'
  );
  for (const lang of LANGS)
    t.deepEqual(
      RETIRED.filter((k) => k in words(lang)),
      [],
      `${lang}: the retired keys gone`
    );
  const sources: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'locales') walk(f);
      } else if (/\.(ts|vue)$/.test(e.name)) sources.push(f);
    }
  };
  walk(ui);
  t.deepEqual(
    RETIRED.filter((k) =>
      sources.some((f) => fs.readFileSync(f, 'utf8').includes(`'${k}'`))
    ),
    [],
    'and nothing in ui/src asks for them'
  );
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
