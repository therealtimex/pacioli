/**
 * tools r144 (lead, team/lead/handoffs/tools-r144-116-held-change-pdf-text.md),
 * on synthetic data only, with the API mocked:
 * 1. A change into micro held for the next fiscal year's start says so: the
 *    Settings card shows "From {date}: {type}"; the notice says held, then
 *    already set for that day when asked again, then taken back; choosing
 *    today's type takes it back (Change offered for it).
 * 2. A micro-enterprise's Statutory forms and Accounting books name the
 *    books its tax group keeps, or say why none is kept (no group), and
 *    name Circular 132/2018 for a fiscal year that began before 2026-07-01.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const YEAR = String(new Date().getFullYear());
const NEXT = `${Number(YEAR) + 1}-01-01`;
/** A day as the page shows it: Polish writes dd.mm.yyyy (t's own dates). */
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;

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
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: `${YEAR}-01-01`,
      fiscalYearEnd: `${YEAR}-12-31`,
      organizationType,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    // The forms page saves through it; mocked here as in ui r142's spec,
    // so a page of this spec never loads the real one (no DOM in Node).
    'lib/download': {
      downloadBytes: () => {},
      downloadText: () => {},
      fileText: (x: string) => x,
    },
  };
}
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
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

const TT133 = 'Vietnam - Hệ thống tài khoản TT133';
const VN_TYPES = [
  ['tt133', 'Small or medium enterprise (Circular 133/2016)'],
  ['micro', 'Micro-enterprise (Circular 58/2026)'],
].map(([value, label]) => ({
  value,
  label,
  available: true,
  chartOfAccounts: TT133,
  issue: null,
  hiddenChart: value === 'micro',
}));

/**
 * The server, as tools r144 answers: tt133 today; a request for micro is
 * held for the next year's start (then already set); tt133 takes it back.
 */
function heldServer(sent: Any[], heldAtFirst = false) {
  let held = heldAtFirst;
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZoneSource: 'set',
    organizationType: 'tt133',
    organizationTypes: VN_TYPES,
    ...(held
      ? { organizationTypeChange: { value: 'micro', effectiveFrom: NEXT } }
      : {}),
  });
  return apiMocks({
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      const wasHeld = held;
      let r: Any;
      if (body.organizationType === 'micro') {
        held = true;
        r = { changed: !wasHeld, held: true, takenBack: false };
      } else {
        held = false;
        r = { changed: wasHeld, held: false, takenBack: wasHeld };
      }
      return {
        changed: r.changed,
        actionId: r.changed ? 'APA-0144' : null,
        settings: settings(),
        organizationTypeRequest: {
          value: body.organizationType,
          ...r,
          effectiveFrom: r.held || r.takenBack ? NEXT : null,
          now: 'tt133',
          words: 'server words',
        },
      };
    },
  });
}

test('tools r144 1a: Settings shows a held change: "From {date}: {type}", why, and take-back offered', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'tt133');
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: heldServer([], true),
    });
    try {
      await settle(6);
      const held = flat(page.one('org-type-held'));
      t.ok(
        held.startsWith(
          fillIn(m, 'settings.orgType.held', { date: D(lang, NEXT), type: '' })
        ) && /Micro|siêu nhỏ|Mikro/i.test(held),
        `${lang}: ${held}`
      );
      t.ok(
        flat(page.one('org-type')).includes(m['settings.orgType.heldWhy']),
        `${lang}: why it waits`
      );
      t.ok(
        page.one('org-type-take-back'),
        `${lang}: today’s type takes it back`
      );
      t.notOk(
        page.one('org-type-change')?.props.disabled,
        `${lang}: Change is offered for the take-back`
      );
    } finally {
      page.unmount();
    }
  }
  asOwner('en', 'tt133');
  const none = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: heldServer([]),
  });
  try {
    await settle(6);
    t.deepEqual(
      [
        !!none.one('org-type-held'),
        !!none.one('org-type-take-back'),
        !!none.one('org-type-change')?.props.disabled,
      ],
      [false, false, true],
      'nothing held: no "From", no take-back, Change waits for another type'
    );
  } finally {
    none.unmount();
  }
  t.end();
});

test('tools r144 1b: Settings: "Yes, change it" to micro says held and from which day; again, already set; tt133 takes it back', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'tt133');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: heldServer(sent),
    });
    const ask = async (value: string) => {
      await choose(page.root, 'org-type-new', value);
      fill(page.one('org-type-reason'), 'Synthetic reason');
      await page.click('org-type-change');
      const title = flat(page.one('settings-confirm'));
      await page.click('settings-send');
      await settle(6);
      return { title, notice: flat(page.one('settings-notice')) };
    };
    try {
      await settle(6);
      const first = await ask('micro');
      t.ok(
        first.notice.startsWith(
          m['settings.orgType.heldSet'].split('{')[0].trim()
        ) &&
          first.notice.includes(D(lang, NEXT)) &&
          first.notice.includes('APA-0144') &&
          !first.notice.includes(m['settings.unchanged']),
        `${lang}: held, from ${NEXT}: ${first.notice}`
      );
      t.ok(page.one('org-type-held'), `${lang}: the card shows it`);
      const again = await ask('micro');
      t.ok(
        again.notice.includes(D(lang, NEXT)) &&
          again.notice !== m['settings.unchanged'] &&
          again.notice.startsWith(
            m['settings.orgType.heldAlready'].split('{')[0].trim()
          ),
        `${lang}: asked again, already set for that day: ${again.notice}`
      );
      const back = await ask('tt133');
      t.ok(
        back.title.includes(
          m['settings.orgType.confirmTakeBack'].split('{')[0].trim()
        ) && back.title.includes(D(lang, NEXT)),
        `${lang}: the confirmation asks to take it back: ${back.title.slice(
          0,
          80
        )}`
      );
      t.ok(
        back.notice.startsWith(
          m['settings.orgType.takenBack'].split('{')[0].trim()
        ) && back.notice.includes(D(lang, NEXT)),
        `${lang}: taken back: ${back.notice}`
      );
      t.notOk(page.one('org-type-held'), `${lang}: nothing held after`);
      t.deepEqual(
        sent.map((b) => b.organizationType),
        ['micro', 'micro', 'tt133'],
        `${lang}: three requests`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

const FORM_LIST = {
  statutoryForms: {
    count: 1,
    forms: [
      {
        id: 'VN-B02-DNN',
        country: 'Vietnam',
        name: { local: 'Báo cáo kết quả', en: 'Income statement' },
        basis: 'Thông tư 133/2016/TT-BTC',
        kind: 'period',
        columns: [],
        status: 'preview',
        statusNote: null,
        applies: false,
      },
    ],
  },
};
const S1 = {
  id: 'VN-S1-DNSN',
  country: 'Vietnam',
  name: { local: 'Sổ doanh thu', en: 'Revenue book' },
  basis: 'Thông tư 58/2026/TT-BTC',
  source: { text: 'x', url: 'https://example.invalid/', kind: 'secondary' },
  reads: { kind: 'revenue' },
  columns: [],
  status: 'preview',
  statusNote: '',
  applies: true,
};
const MICRO = (regime: 'TT132' | 'TT58', group: number | null) => ({
  asOf: `${YEAR}-06-01`,
  regime,
  fiscalYearStart: regime === 'TT132' ? `${YEAR}-01-01` : '2026-07-01',
  group,
  books: group === 1 ? ['VN-S1-DNSN'] : [],
  optionalBooks: [],
});
const booksList = (micro: Any) => ({
  accountingBooks: { count: 1, books: [S1], micro },
});

test('tools r144 2a: Statutory forms for a micro-enterprise: the group’s books with the link, or why none is kept; Circular 132 for an earlier year', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const [regime, group] of [
      ['TT132', null],
      ['TT58', 1],
    ] as const) {
      asOwner(lang, 'micro');
      const reads: string[] = [];
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: '/forms',
        mocks: apiMocks({
          view: async (_tk: string, name: string) => {
            reads.push(name);
            return name === 'accounting-books'
              ? booksList(MICRO(regime, group))
              : FORM_LIST;
          },
        }),
      });
      try {
        await settle(8);
        const lines = page.byTest('forms-micro-books').map(flat);
        const tt132 = fillIn(m, 'books.micro.tt132', {
          date: D(lang, `${YEAR}-01-01`),
        });
        t.deepEqual(
          lines,
          regime === 'TT132'
            ? [tt132, m['books.micro.noGroup']]
            : [
                fillIn(m, 'books.micro.group', {
                  group: '1',
                  books: 'S1-DNSN',
                }),
              ],
          `${lang} ${regime}: ${lines.join(' | ').slice(0, 90)}`
        );
        t.equal(
          !!page.one('forms-hidden-chart-link'),
          group !== null,
          `${lang} ${regime}: the books link only when there are books`
        );
        t.ok(
          !flat(page.one('forms-hidden-chart')).includes(
            'Its books are under Accounting books'
          ),
          `${lang}: no promise of books`
        );
        t.ok(reads.includes('accounting-books'), `${lang}: the books read`);
      } finally {
        page.unmount();
      }
    }
  }
  asOwner('en', 'household');
  const reads: string[] = [];
  const household = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms',
    mocks: apiMocks({
      view: async (_tk: string, name: string) => {
        reads.push(name);
        return FORM_LIST;
      },
    }),
  });
  try {
    await settle(8);
    t.deepEqual(
      [
        reads.includes('accounting-books'),
        !!household.one('forms-hidden-chart-link'),
      ],
      [false, true],
      'a household: no books read, its page linked as before'
    );
  } finally {
    household.unmount();
  }
  t.end();
});

test('tools r144 2b: Accounting books for a micro-enterprise: the same lines under the intro', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'micro');
    const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
      route: '/books',
      mocks: apiMocks({
        view: async () => booksList(MICRO('TT132', 1)),
      }),
    });
    try {
      await settle(8);
      t.deepEqual(
        page.byTest('books-micro').map(flat),
        [
          fillIn(m, 'books.micro.tt132', { date: D(lang, `${YEAR}-01-01`) }),
          fillIn(m, 'books.micro.group', { group: '1', books: 'S1-DNSN' }),
        ],
        `${lang}: Circular 132’s year, then the group’s books`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('tools r144 2c: the static micro words name Circular 132/2018; every new word in en, vi and pl', (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of [
      'forms.otherType.micro',
      'books.notOwn.micro',
      'cit.hiddenChart.micro',
    ])
      t.ok(m[k].includes('132/2018'), `${lang} ${k}`);
    t.deepEqual(
      [
        'settings.orgType.held',
        'settings.orgType.heldWhy',
        'settings.orgType.heldSet',
        'settings.orgType.heldAlready',
        'settings.orgType.takenBack',
        'settings.orgType.takeBackHelp',
        'settings.orgType.confirmTakeBack',
        'settings.orgType.refused.CHANGE_PENDING',
        'books.micro.tt132',
        'books.micro.noGroup',
        'books.micro.group',
      ].filter((k) => !m[k]),
      [],
      `${lang}: every word`
    );
  }
  t.end();
});

test('cleanup', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.end();
});
