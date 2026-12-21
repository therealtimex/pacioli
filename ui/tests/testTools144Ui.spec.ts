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
import { today } from '../src/lib/format';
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
/**
 * What was on globalThis before ses() (tools r150, ui r152: takeBack, as
 * ui r151's specs; it also takes away the stores this spec put on window,
 * tools r147's addedStores, so a later spec's own is the one it reads).
 */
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
function asOwner(lang: Lang, organizationType: string, setupYear = YEAR) {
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
      // As setup stored it: the setup year's, never rolled forward.
      fiscalYearStart: `${setupYear}-01-01`,
      fiscalYearEnd: `${setupYear}-12-31`,
      organizationType,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
// task hh6: a book's code carries word joiners (U+2060); read without them.
const flat = (n: TestNode | null | undefined) =>
  n
    ? textOf(n)
        .replace(/\u2060/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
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
function heldServer(
  sent: Any[],
  heldAtFirst = false,
  microChangeFrom: string = NEXT,
  /** tools r147c: the types offered (household and TT99 as well). */
  types: Any[] = VN_TYPES
) {
  let held = heldAtFirst;
  const settings = () => ({
    microChangeFrom,
    thisFiscalYearStart: `${YEAR}-01-01`,
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZoneSource: 'set',
    organizationType: 'tt133',
    organizationTypes: types,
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
      // task set1: the type is a row; Change opens it on today's type.
      t.ok(
        page.where('id', 'org-type-change')[0],
        `${lang}: Change is offered for the take-back`
      );
      await openRow(page, 'org-type');
      // task set3 (FU 7): the why is in the open row.
      t.ok(
        flat(page.where('data-row', 'org-type')[0] ?? null).includes(
          m['settings.orgType.heldWhy']
        ),
        `${lang}: why it waits`
      );
      t.ok(
        page.one('org-type-take-back'),
        `${lang}: today’s type takes it back`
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
    await openRow(none, 'org-type');
    fillRowReason(none, 'org-type', 'Synthetic reason');
    await saveRow(none, 'org-type');
    t.deepEqual(
      [
        !!none.one('org-type-held'),
        !!none.one('org-type-take-back'),
        flat(none.one('setting-error')).includes(
          words('en')['company.orgType.pickAnother']
        ),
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
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', value);
      fillRowReason(page, 'org-type', 'Synthetic reason');
      await saveRow(page, 'org-type');
      const title = flat(page.one('settings-confirm'));
      const send = flat(page.one('settings-send'));
      await page.click('settings-send');
      await settle(6);
      return { title, send, notice: flat(page.one('settings-notice')) };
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
      // tools r144b (Product/UX S4): the take-back's own button.
      t.deepEqual(
        [first.send, again.send, back.send],
        [
          m['settings.confirm.send'],
          m['settings.confirm.send'],
          m['settings.orgType.takeBackSend'],
        ],
        `${lang}: "${back.send}" for the take-back only`
      );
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

const GROUPS = [
  ['revenuePercent', 'revenuePercent', 'VAT and CIT as a % of revenue'],
  [
    'revenuePercent',
    'taxableIncome',
    'VAT as a % of revenue, CIT on taxable income',
  ],
  ['deduction', 'revenuePercent', 'VAT by deduction, CIT as a % of revenue'],
  ['deduction', 'taxableIncome', 'VAT by deduction, CIT on taxable income'],
].map(([vat, cit, en], i) => ({
  group: i + 1,
  vat,
  cit,
  article: `Thông tư 58/2026 Điều ${5 + i}`,
  books: [],
  words: { en, vi: `Nhóm ${i + 1} (vi)`, pl: `Grupa ${i + 1} (pl)` },
}));
/** The server for a micro-enterprise: no group, then the one the owner sets. */
function microServer(
  sent: Any[],
  opts: {
    stretchFrom?: string | null;
    actions?: Any[];
    thisFiscalYearStart?: string;
    /** tools r147: the first day a group may apply from. */
    earliestFrom?: string;
    /** tools r147: the setter refuses with these details. */
    refuse?: { reason: string; earliestFrom: string };
    /** tools r147b: the regime of asOf's year, and the group ahead. */
    regime?: 'TT132' | 'TT58';
    next?: Any;
    /** tools r147c: a group in force at first, and the day it applies. */
    inForce?: Any;
    appliesFrom?: string;
  } = {}
) {
  let group: Any = opts.inForce ?? null;
  const settings = () => ({
    thisFiscalYearStart: opts.thisFiscalYearStart ?? `${YEAR}-01-01`,
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZoneSource: 'set',
    organizationType: 'micro',
    organizationTypes: VN_TYPES,
    microTaxGroup: {
      asOf: `${YEAR}-12-10`,
      stretchFrom: 'stretchFrom' in opts ? opts.stretchFrom : `${YEAR}-01-01`,
      ...(opts.earliestFrom ? { earliestFrom: opts.earliestFrom } : {}),
      ...(opts.regime
        ? { regime: { regime: opts.regime, fiscalYearStart: `${YEAR}-01-01` } }
        : {}),
      ...('next' in opts ? { next: opts.next } : {}),
      group: group?.group ?? null,
      ...(group
        ? {}
        : {
            missing: {
              en: 'No tax group is set for this micro-enterprise period.',
              vi: 'Chưa chọn nhóm.',
              pl: 'Nie ustawiono grupy.',
            },
          }),
      vat: group?.vat ?? null,
      cit: group?.cit ?? null,
      effectiveFrom: group?.effectiveFrom ?? null,
      ...(opts.appliesFrom ? { appliesFrom: opts.appliesFrom } : {}),
      books: [],
      groups: GROUPS,
    },
  });
  return apiMocks({
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: opts.actions ?? [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (opts.refuse)
        throw new ApiError(
          422,
          'BUSINESS_RULE_VIOLATION',
          'The server’s own words',
          {
            field: 'microTaxGroup.effectiveFrom',
            effectiveFrom: body.microTaxGroup.effectiveFrom,
            ...opts.refuse,
          }
        );
      const g = GROUPS.find(
        (x) =>
          x.vat === body.microTaxGroup.vat && x.cit === body.microTaxGroup.cit
      )!;
      group = { ...g, effectiveFrom: body.microTaxGroup.effectiveFrom };
      return { changed: true, actionId: 'APA-0145', settings: settings() };
    },
  });
}

test('tools r144b 1c: Settings: a micro-enterprise’s tax group on the type card; the owner sets it (Product/UX S2)', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'micro');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: microServer(sent),
    });
    try {
      await settle(6);
      // task set3: the tax group is a change row of the Tax group.
      const card = page.one('micro-tax-group');
      t.ok(card, `${lang}: the tax group's row`);
      t.ok(
        page.where('data-group', 'tax')[0] &&
          allNodes(page.where('data-group', 'tax')[0]).includes(card!),
        `${lang}: in the Tax group`
      );
      t.ok(
        flat(page.one('micro-tax-group-state')).length > 0 &&
          flat(page.one('micro-tax-group-state')) ===
            (
              {
                en: 'No tax group is set for this micro-enterprise period.',
                vi: 'Chưa chọn nhóm.',
                pl: 'Nie ustawiono grupy.',
              } as Any
            )[lang],
        `${lang}: none yet, in the server's words`
      );
      await openRow(page, 'micro-tax-group');
      const choices = page.byTest('micro-tax-group-choice');
      t.equal(choices.length, 4, `${lang}: the four groups`);
      t.ok(
        flat(page.where('id', 'micro-tax-group-edit')[0]).includes(
          fillIn(m, 'settings.microGroup.option', {
            group: '2',
            words: GROUPS[1].words[lang as 'en'],
          })
        ),
        `${lang}: each group with its methods`
      );
      for (const h of [choices[1].props.onChange].flat())
        if (typeof h === 'function') h({ target: { checked: true } });
      await settle();
      fillRowReason(page, 'micro-tax-group', 'Synthetic: our methods');
      await saveRow(page, 'micro-tax-group');
      await settle(8);
      t.deepEqual(
        sent.map((b) => [b.microTaxGroup, b.approverKind, b.reason]),
        [
          [
            {
              vat: 'revenuePercent',
              cit: 'taxableIncome',
              effectiveFrom: `${YEAR}-01-01`,
            },
            'human',
            'Synthetic: our methods',
          ],
        ],
        `${lang}: group 2 from the stretch's first day, with the reason`
      );
      // task set3: said in the row (its Saved line), not a page notice.
      t.equal(
        flat(
          allNodes(page.one('micro-tax-group')!).find(
            (n) => n.props['data-test'] === 'setting-saved'
          )
        ),
        fillIn(m, 'settings.microGroup.saved', {
          group: '2',
          words: mid(GROUPS[1].words[lang as 'en'], lang),
          date: D(lang, `${YEAR}-01-01`),
          id: 'APA-0145',
        }),
        `${lang}: said, with the record`
      );
      t.equal(
        flat(page.one('micro-tax-group-state')),
        fillIn(m, 'settings.microGroup.state', {
          group: '2',
          words: mid(GROUPS[1].words[lang as 'en'], lang),
          date: D(lang, `${YEAR}-01-01`),
        }),
        `${lang}: the card shows it`
      );
    } finally {
      page.unmount();
    }
  }
  const s = asOwner('en', 'micro');
  s.role = 'approver';
  (s as Any).credential = 'APC-0003';
  // Issue 247: a named approver's Settings is This device only; the
  // company rows' reader view is CompanySettings' own, mounted directly.
  const named = await mountPage(
    path.join(pages, '..', 'components', 'CompanySettings.vue'),
    {
      route: '/settings',
      mocks: microServer([]),
    }
  );
  try {
    await settle(6);
    t.deepEqual(
      [!!named.one('micro-tax-group'), rowHasChange(named, 'micro-tax-group')],
      [true, false],
      'a named approver: the group shown, no Change (task set3: a row)'
    );
  } finally {
    named.unmount();
  }
  asOwner('en', 'tt133');
  const tt133 = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: heldServer([]),
  });
  try {
    await settle(6);
    t.notOk(tt133.one('micro-tax-group'), 'tt133: no tax group');
  } finally {
    tt133.unmount();
  }
  t.end();
});

test('tools r145 1e (verifier-2 r144b S3 1, S4 1): the day the owner chooses is the day posted; no reason, nothing posted', async (t) => {
  asOwner('en', 'micro');
  const sent: Any[] = [];
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: microServer(sent),
  });
  // task set3: the row's own Save (its form), after Change.
  const submit = async () => {
    await saveRow(page, 'micro-tax-group');
    await settle(8);
  };
  try {
    await settle(6);
    await openRow(page, 'micro-tax-group');
    const choices = page.byTest('micro-tax-group-choice');
    for (const h of [choices[2].props.onChange].flat())
      if (typeof h === 'function') h({ target: { checked: true } });
    // Typed into the date field, as the owner would.
    fill(page.one('micro-tax-group-from'), `${YEAR}-03-15`);
    await settle(2);
    await submit();
    t.deepEqual(
      [sent.length, rowOpen(page, 'micro-tax-group')],
      [0, true],
      'no reason: nothing posted, the row stays open'
    );
    t.ok(
      flat(page.where('id', 'micro-tax-group-edit')[0]).includes(
        words('en')['decide.needReason']
      ),
      'and it says a reason is needed'
    );
    fillRowReason(page, 'micro-tax-group', 'Synthetic: methods changed');
    await submit();
    t.deepEqual(
      sent.map((b) => b.microTaxGroup),
      [
        {
          vat: 'deduction',
          cit: 'revenuePercent',
          effectiveFrom: `${YEAR}-03-15`,
        },
      ],
      'group 3 from the day typed, not the default'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('tools r144b 1d: Settings: the confirmation says a change into micro waits for a fiscal year’s start (Product/UX S3 1)', async (t) => {
  const m = words('en');
  asOwner('en', 'tt133');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: heldServer([], true),
  });
  try {
    await settle(6);
    await openRow(page, 'org-type');
    await choose(page.root, 'org-type-new', 'micro');
    fillRowReason(page, 'org-type', 'Synthetic reason');
    await saveRow(page, 'org-type');
    t.equal(
      flat(page.one('settings-confirm-waits')),
      fillIn(m, 'settings.orgType.confirmWaitsNext', { date: NEXT }),
      'into micro: when it takes effect, before "Yes"'
    );
    await page.click('settings-cancel');
    await settle(4);
    await openRow(page, 'org-type');
    await choose(page.root, 'org-type-new', 'tt133');
    await saveRow(page, 'org-type');
    t.notOk(page.one('settings-confirm-waits'), 'a take-back: nothing waits');
  } finally {
    page.unmount();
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
/**
 * tools r148 (lead's r148 item 2): a group's words inside a sentence: the
 * vi words' first letter lowered ("nhóm 1 (nộp thuế …)").
 */
const mid = (w: string, lang: string) =>
  lang === 'vi' ? w.charAt(0).toLocaleLowerCase('vi') + w.slice(1) : w;
/** Group 1 in words, as regional/vnMicro.ts gives them (synthetic copy). */
const GROUP1 = {
  en: 'VAT and CIT as a % of revenue',
  vi: 'Nộp thuế GTGT và thuế TNDN theo tỷ lệ % trên doanh thu',
  pl: 'VAT i CIT jako % przychodu',
};
const MICRO = (regime: 'TT132' | 'TT58', group: number | null) => ({
  asOf: `${YEAR}-06-01`,
  regime,
  fiscalYearStart: regime === 'TT132' ? `${YEAR}-01-01` : '2026-07-01',
  group,
  groupWords: group === 1 ? GROUP1 : null,
  books: group === 1 ? ['VN-S1-DNSN'] : [],
  optionalBooks: [],
});
/**
 * ui r149 (Product/UX r149 recheck S3 1): the line about MICRO's day,
 * which isn't today (but on 1 June): "On {date}:", not "Today, {date}:".
 */
const GROUP_LINE =
  `${YEAR}-06-01` === today() ? 'books.micro.group' : 'books.micro.groupOn';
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
                fillIn(m, GROUP_LINE, {
                  date: D(lang, `${YEAR}-06-01`),
                  group: '1',
                  words: mid(GROUP1[lang as 'en'], lang),
                  books: 'S1-DNSN',
                }),
              ],
          `${lang} ${regime}: ${lines.join(' | ').slice(0, 90)}`
        );
        // tools r144b (Product/UX S4): a space between the sentences.
        const all = flat(page.one('forms-hidden-chart'));
        t.ok(
          all.startsWith([m['forms.hiddenChart.micro'], ...lines].join(' ')) &&
            (group === null ||
              all.endsWith(
                `${lines[lines.length - 1]} ${m['forms.booksLinkPlain']}`
              )),
          `${lang} ${regime}: the sentences apart: ${all.slice(0, 60)}…`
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
          fillIn(m, GROUP_LINE, {
            date: D(lang, `${YEAR}-06-01`),
            group: '1',
            words: mid(GROUP1[lang as 'en'], lang),
            books: 'S1-DNSN',
          }),
        ],
        `${lang}: Circular 132’s year, then the group’s books`
      );
      // Task ga8 (issue 169): the book's code kept whole by a span, with
      // no word joiner in the words.
      const group = page.byTest('books-micro')[1];
      t.ok(
        !/\u2060/.test(textOf(group)) &&
          allNodes(group).some(
            (x) =>
              String(x.props.class ?? '').includes('whitespace-nowrap') &&
              textOf(x) === 'S1-DNSN'
          ),
        `${lang}: S1-DNSN kept whole, no joiner`
      );
      const lines = page.byTest('books-micro').map(flat);
      t.ok(
        flat(page.one('accounting-books')).includes(
          [m['books.intro.micro'], ...lines].join(' ')
        ),
        `${lang}: the sentences apart (tools r144b)`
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
        'settings.orgType.takeBackSend',
        'settings.orgType.confirmWaitsNow',
        'settings.orgType.confirmWaitsNext',
        'settings.microGroup.title',
        'settings.microGroup.what',
        'settings.microGroup.state',
        'settings.microGroup.choose',
        'settings.microGroup.option',
        'settings.microGroup.from',
        'settings.microGroup.required',
        'settings.microGroup.save',
        'settings.microGroup.saved',
        'settings.microGroup.ownerOnly',
        'settings.orgType.refused.CHANGE_PENDING',
        'books.micro.tt132',
        'books.micro.noGroup',
        'books.micro.group',
      ].filter((k) => !m[k]),
      [],
      `${lang}: every word`
    );
    // tools r144b (Product/UX S2): the words send the owner to the
    // control that is there now (Settings, the type card), never to an
    // agent (no agent can set the group).
    t.ok(
      /Settings|Cài đặt|Ustawieniach/.test(m['books.micro.noGroup']) &&
        !/agent/i.test(m['books.micro.noGroup']),
      `${lang}: no group: Settings, where the control is`
    );
  }
  t.end();
});

/** A book read for the page: enough for its header and file names. */
const S03A = {
  book: {
    id: 'VN-S03a-DNN',
    country: 'Vietnam',
    name: { local: 'Sổ Nhật ký chung', en: 'General journal' },
    basis: 'Thông tư 133/2016/TT-BTC',
    source: { text: 'x', url: 'https://example.invalid/', kind: 'secondary' },
    status: 'preview',
    statusNote: '',
  },
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  currency: 'VND',
  columns: [],
  filters: { account: null, party: null },
  sections: [],
  totals: {},
  checks: [],
};

test('tools r144b 2d: a book’s CSV and PDF under one name, the book’s whole id (Product/UX S4)', async (t) => {
  asOwner('en', 'tt133');
  const saved: string[][] = [];
  const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
    route: '/books?book=VN-S03a-DNN&from=2026-01-01&to=2026-12-31',
    mocks: {
      ...apiMocks({
        view: async (_tk: string, name: string, q: Any = {}) =>
          name === 'accounting-books'
            ? {
                accountingBooks: {
                  count: 1,
                  books: [
                    {
                      ...S1,
                      id: 'VN-S03a-DNN',
                      basis: 'Thông tư 133/2016/TT-BTC',
                      reads: { kind: 'journal' },
                    },
                  ],
                },
              }
            : q.format === 'csv'
            ? { accountingBook: { ...S03A, csv: 'S03a\n' } }
            : { accountingBook: S03A },
        bookPdf: async () => ({
          bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          mediaType: 'application/pdf',
          fileName: 'something-else.pdf',
        }),
      }),
      'lib/download': {
        downloadBytes: (_b: Uint8Array, name: string) =>
          saved.push(['pdf', name]),
        downloadText: (_x: string, name: string) => saved.push(['csv', name]),
        fileText: (x: string) => x,
      },
    },
  });
  try {
    await settle(8);
    await page.click('csv');
    await settle(4);
    await page.click('book-pdf');
    await settle(4);
    t.deepEqual(
      saved,
      [
        ['csv', 'VN-S03a-DNN_2026-01-01_2026-12-31.csv'],
        ['pdf', 'VN-S03a-DNN_2026-01-01_2026-12-31.pdf'],
      ],
      'the CSV keeps "VN-" as the PDF does, the same name'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* tools r146: the micro follow-ups (Product/UX on r144b)              */
/* ------------------------------------------------------------------ */

test('tools r146 1: the change log in words: a group change, a type change with its day, a take-back', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'micro');
    const row = (id: string, action: string, detail: Any) => ({
      id,
      action,
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'Synthetic',
      detail,
      at: `${YEAR}-12-01T03:00:00Z`,
    });
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: microServer([], {
        actions: [
          row('APA-0011', 'set_micro_tax_group', {
            group: 2,
            effectiveFrom: `${YEAR}-07-01`,
            before: null,
          }),
          row('APA-0012', 'set_micro_tax_group', {
            group: 3,
            effectiveFrom: `${YEAR}-12-01`,
            before: { group: 2 },
          }),
          row('APA-0013', 'set_organization_type', {
            from: 'tt133',
            to: 'micro',
            effectiveFrom: NEXT,
          }),
          row('APA-0014', 'set_organization_type', {
            from: 'micro',
            to: 'tt133',
            effectiveFrom: NEXT,
            takenBack: true,
          }),
        ],
      }),
    });
    try {
      await settle(6);
      const all = flat(page.one('settings'));
      const g = (n: number) =>
        fillIn(m, 'settings.microGroup.logGroup', {
          group: String(n),
          words: mid(GROUPS[n - 1].words[lang as 'en'], lang),
        });
      const type = (v: string) => m[`orgType.${v}`] ?? v;
      const expected = [
        fillIn(m, 'settings.microGroup.log', {
          from: m['settings.orgType.none'],
          to: g(2),
          date: D(lang, `${YEAR}-07-01`),
        }),
        fillIn(m, 'settings.microGroup.log', {
          from: g(2),
          to: g(3),
          date: D(lang, `${YEAR}-12-01`),
        }),
        fillIn(m, 'settings.orgType.logFrom', {
          from: type('tt133'),
          to: type('micro'),
          date: D(lang, NEXT),
        }),
        fillIn(m, 'settings.orgType.logTakenBack', {
          type: type('micro'),
          date: D(lang, NEXT),
          stays: type('tt133'),
        }),
      ];
      t.deepEqual(
        expected.filter((x) => !all.includes(x)),
        [],
        `${lang}: every row in words`
      );
      t.notOk(
        all.includes('set_micro_tax_group'),
        `${lang}: no tool name in the log`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('tools r146 2: a first group on a company micro since setup starts at the fiscal year’s start, not today', async (t) => {
  asOwner('en', 'micro');
  const sent: Any[] = [];
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: microServer(sent, { stretchFrom: null }),
  });
  try {
    await settle(6);
    await openRow(page, 'micro-tax-group');
    const choices = page.byTest('micro-tax-group-choice');
    for (const h of [choices[0].props.onChange].flat())
      if (typeof h === 'function') h({ target: { checked: true } });
    fillRowReason(page, 'micro-tax-group', 'Synthetic: first group');
    await saveRow(page, 'micro-tax-group');
    await settle(8);
    t.deepEqual(
      sent.map((b) => b.microTaxGroup.effectiveFrom),
      [`${YEAR}-01-01`],
      'From: the fiscal year’s start (the settings’ asOf is 12-10)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('tools r146 5: the confirmation names the one day that applies', async (t) => {
  for (const [day, key] of [
    [NEXT, 'settings.orgType.confirmWaitsNext'],
    [`${YEAR}-01-01`, 'settings.orgType.confirmWaitsNow'],
  ] as const) {
    for (const lang of LANGS) {
      const m = words(lang);
      asOwner(lang, 'tt133');
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: heldServer([], false, day),
      });
      try {
        await settle(6);
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', 'micro');
        fillRowReason(page, 'org-type', 'Synthetic reason');
        await saveRow(page, 'org-type');
        t.equal(
          flat(page.one('settings-confirm-waits')),
          fillIn(m, key, { date: D(lang, day) }),
          `${lang} ${day}: one day`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('tools r146b (verifier-2 S2-1): a company set up a year before: "this fiscal year" is today’s, from the server, not the setup year’s', async (t) => {
  const m = words('en');
  asOwner('en', 'tt133', String(Number(YEAR) - 1));
  const held = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: heldServer([], false, `${YEAR}-01-01`),
  });
  try {
    await settle(6);
    await openRow(held, 'org-type');
    await choose(held.root, 'org-type-new', 'micro');
    fillRowReason(held, 'org-type', 'Synthetic reason');
    await saveRow(held, 'org-type');
    t.equal(
      flat(held.one('settings-confirm-waits')),
      fillIn(m, 'settings.orgType.confirmWaitsNow', {
        date: D('en', `${YEAR}-01-01`),
      }),
      'nothing posted this year: this year’s start, said as this year’s'
    );
  } finally {
    held.unmount();
  }
  asOwner('en', 'micro', String(Number(YEAR) - 1));
  const sent: Any[] = [];
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: microServer(sent, { stretchFrom: null }),
  });
  try {
    await settle(6);
    await openRow(page, 'micro-tax-group');
    const choices = page.byTest('micro-tax-group-choice');
    for (const h of [choices[0].props.onChange].flat())
      if (typeof h === 'function') h({ target: { checked: true } });
    fillRowReason(page, 'micro-tax-group', 'Synthetic: first group');
    await saveRow(page, 'micro-tax-group');
    await settle(8);
    t.deepEqual(
      sent.map((b) => b.microTaxGroup.effectiveFrom),
      [`${YEAR}-01-01`],
      'a first group: from this year’s start, not the setup year’s'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/* tools r147: a group's From, no earlier than it may apply */

async function saveFirstGroup(page: Any) {
  await openRow(page, 'micro-tax-group');
  const choices = page.byTest('micro-tax-group-choice');
  for (const h of [choices[0].props.onChange].flat())
    if (typeof h === 'function') h({ target: { checked: true } });
  fillRowReason(page, 'micro-tax-group', 'Synthetic: first group');
  await saveRow(page, 'micro-tax-group');
  await settle(8);
}

test('tools r147 1: the card’s From is never before the first day a group may apply from', async (t) => {
  const PREV = `${Number(YEAR) - 1}-01-01`;
  for (const [earliestFrom, expected, why] of [
    [NEXT, NEXT, 'this year is Circular 132’s: the first Circular 58 year'],
    [
      PREV,
      `${YEAR}-01-01`,
      'an earlier first day: this year’s start, as before',
    ],
  ] as const) {
    asOwner('en', 'micro');
    const sent: Any[] = [];
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: microServer(sent, { stretchFrom: null, earliestFrom }),
    });
    try {
      await settle(6);
      await saveFirstGroup(page);
      t.deepEqual(
        sent.map((b) => b.microTaxGroup.effectiveFrom),
        [expected],
        `earliestFrom ${earliestFrom}: ${why}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('tools r147 1: a From the group can’t apply from is refused in the session’s words', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const reason of [
      'TT132_YEAR',
      'BEFORE_BOOKS_START',
      'SOMETHING_ELSE',
    ]) {
      asOwner(lang, 'micro');
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: microServer([], {
          refuse: { reason, earliestFrom: NEXT },
        }),
      });
      try {
        await settle(6);
        await saveFirstGroup(page);
        // tools r147b (Product/UX S4 on r147): a refused From is the
        // field's own error: aria-invalid, described by the words.
        const input = page.one('micro-tax-group-from')!;
        const fieldError = allNodes(page.root).find(
          (n) => n.props.id === 'micro-tax-group-from-error'
        );
        // task set3: any other refusal is the row's own alert ("Not
        // saved", then the server's words).
        const alert = page.where('id', 'micro-tax-group-error')[0] ?? null;
        t.deepEqual(
          [
            fieldError ? flat(fieldError) : null,
            input.props['aria-invalid'] ?? null,
            input.props['aria-describedby'] ?? null,
            alert ? flat(alert).replace(m['settingsRow.notSaved'], '') : null,
          ],
          reason === 'SOMETHING_ELSE'
            ? [
                null,
                null,
                null,
                'BUSINESS_RULE_VIOLATION: The server’s own words',
              ]
            : [
                fillIn(m, `settings.microGroup.refused.${reason}`, {
                  date: D(lang, NEXT),
                  from: D(lang, `${YEAR}-01-01`),
                }),
                'true',
                'micro-tax-group-from-error',
                null,
              ],
          `${lang} ${reason}: ${
            reason === 'SOMETHING_ELSE' ? 'the alert' : 'on the From field'
          }`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

/* tools r147b: before the first day a group may apply (Product/UX S2) */

const NEXT_GROUP = {
  effectiveFrom: NEXT,
  group: 1,
  words: GROUP1,
  books: ['VN-S1-DNSN'],
};

test('tools r147b 1: the card in a Circular 132 year: why none this year, then the group set for the first day, or the ask', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const why = fillIn(m, 'settings.microGroup.tt132Wait', {
      start: D(lang, `${YEAR}-01-01`),
      date: D(lang, NEXT),
    });
    for (const next of [null, NEXT_GROUP]) {
      asOwner(lang, 'micro');
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: microServer([], {
          stretchFrom: null,
          earliestFrom: NEXT,
          regime: 'TT132',
          next,
        }),
      });
      try {
        await settle(6);
        t.equal(
          flat(page.one('micro-tax-group-state')),
          next
            ? `${why} ${fillIn(m, 'settings.microGroup.next', {
                date: D(lang, NEXT),
                group: '1',
                words: mid(GROUP1[lang as 'en'], lang),
              })}`
            : `${why} ${
                lang === 'en'
                  ? 'No tax group is set for this micro-enterprise period.'
                  : lang === 'vi'
                  ? 'Chưa chọn nhóm.'
                  : 'Nie ustawiono grupy.'
              }`,
          `${lang} ${next ? 'group 1 set for the first day' : 'none set yet'}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('tools r147b 2: Forms and Books in a Circular 132 year: no book this year; the group set for the first day, and the link only while none is', async (t) => {
  for (const [file, test_, link] of [
    ['StatutoryForms.vue', 'forms-micro-books', 'forms-micro-settings'],
    ['AccountingBooks.vue', 'books-micro', 'books-micro-settings'],
  ] as const) {
    for (const lang of LANGS) {
      const m = words(lang);
      for (const [regime, next] of [
        ['TT132', null],
        ['TT132', NEXT_GROUP],
        ['TT58', null],
      ] as const) {
        asOwner(lang, 'micro');
        const micro = {
          ...MICRO(regime, null),
          earliestFrom: NEXT,
          next,
        };
        const page = await mountPage(path.join(pages, file), {
          route: file === 'StatutoryForms.vue' ? '/forms' : '/books',
          mocks: apiMocks({
            view: async (_tk: string, name: string) =>
              name === 'accounting-books' ? booksList(micro) : FORM_LIST,
          }),
        });
        try {
          await settle(8);
          t.deepEqual(
            [page.byTest(test_).map(flat), !!page.one(link)],
            [
              [
                regime === 'TT132'
                  ? fillIn(m, 'books.micro.tt132Wait', {
                      date: D(lang, `${YEAR}-01-01`),
                      first: D(lang, NEXT),
                    })
                  : fillIn(m, 'books.micro.notYet', { first: D(lang, NEXT) }),
                next
                  ? fillIn(m, 'books.micro.next', {
                      date: D(lang, NEXT),
                      group: '1',
                      words: mid(GROUP1[lang as 'en'], lang),
                      books: 'S1-DNSN',
                    })
                  : fillIn(m, 'books.micro.noGroupFrom', {
                      date: D(lang, NEXT),
                    }),
              ],
              !next,
            ],
            `${file} ${lang} ${regime} ${next ? 'group set' : 'none set'}`
          );
          t.notOk(
            page
              .byTest(test_)
              .map(flat)
              .join(' ')
              .includes(m['books.micro.tt132'].slice(-30)),
            `${file} ${lang} ${regime}: not "Circular 58’s show the figures only"`
          );
        } finally {
          page.unmount();
        }
      }
    }
  }
  t.end();
});

test('tools r147c: a group recorded from an earlier day than it may apply: the card says both days', async (t) => {
  const PREV = `${Number(YEAR) - 1}-01-01`;
  for (const lang of LANGS) {
    const m = words(lang);
    const recorded = fillIn(m, 'settings.microGroup.recorded', {
      recorded: D(lang, PREV),
      date: D(lang, NEXT),
    });
    const g1 = GROUP1[lang as 'en'];
    for (const shape of ['waiting', 'inForce'] as const) {
      asOwner(lang, 'micro');
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: microServer(
          [],
          shape === 'waiting'
            ? {
                stretchFrom: null,
                earliestFrom: NEXT,
                regime: 'TT132',
                next: { ...NEXT_GROUP, recordedFrom: PREV },
              }
            : {
                inForce: { ...GROUPS[0], effectiveFrom: PREV },
                appliesFrom: NEXT,
              }
        ),
      });
      try {
        await settle(6);
        t.equal(
          flat(page.one('micro-tax-group-state')),
          shape === 'waiting'
            ? `${fillIn(m, 'settings.microGroup.tt132Wait', {
                start: D(lang, `${YEAR}-01-01`),
                date: D(lang, NEXT),
              })} ${fillIn(m, 'settings.microGroup.next', {
                date: D(lang, NEXT),
                group: '1',
                words: mid(g1, lang),
              })} ${recorded}`
            : `${fillIn(m, 'settings.microGroup.state', {
                group: '1',
                words: mid(GROUPS[0].words[lang as 'en'], lang),
                date: D(lang, NEXT),
              })}. ${recorded}`,
          `${lang} ${shape}: recorded from ${PREV}, applies from ${NEXT}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

/** tools r147c: micro books as the list gives them, `kept` by the server. */
const DNSN = (id: string, kept: boolean) => ({ ...S1, id, kept });
const BOOK_NOT_KEPT = new ApiError(
  422,
  'BUSINESS_RULE_VIOLATION',
  'VN-S1-DNSN is kept by a micro-enterprise in group 1 … Nothing was read.',
  { reason: 'BOOK_NOT_KEPT', book: 'VN-S1-DNSN', groups: [1], spans: [] }
);

test('tools r147c 2 (Product/UX S2 on r147b): the Books list opens a micro book only when the group on the day keeps it, and says why not', async (t) => {
  const cases = [
    {
      name: 'TT132, group set from the first day',
      micro: {
        ...MICRO('TT132', null),
        optionalBooks: ['VN-S4a-DNSN'],
        earliestFrom: NEXT,
        next: NEXT_GROUP,
      },
      kept: { 'VN-S1-DNSN': false, 'VN-S2a-DNSN': false, 'VN-S4a-DNSN': false },
      notes: (m: Record<string, string>, lang: string) => ({
        'VN-S1-DNSN': fillIn(m, 'books.micro.from', {
          date: D(lang as 'en', NEXT),
        }),
        'VN-S2a-DNSN': m['books.micro.noGroupYet'],
        'VN-S4a-DNSN': fillIn(m, 'books.micro.from', {
          date: D(lang as 'en', NEXT),
        }),
      }),
    },
    {
      name: 'TT132, none set',
      micro: {
        ...MICRO('TT132', null),
        optionalBooks: ['VN-S4a-DNSN'],
        earliestFrom: NEXT,
        next: null,
      },
      kept: { 'VN-S1-DNSN': false, 'VN-S2a-DNSN': false, 'VN-S4a-DNSN': false },
      notes: (m: Record<string, string>) => ({
        'VN-S1-DNSN': m['books.micro.noGroupYet'],
        'VN-S2a-DNSN': m['books.micro.noGroupYet'],
        'VN-S4a-DNSN': m['books.micro.noGroupYet'],
      }),
    },
    {
      name: 'TT58, group 2 in force',
      micro: {
        ...MICRO('TT58', 2),
        books: ['VN-S2a-DNSN'],
        optionalBooks: ['VN-S4a-DNSN'],
      },
      kept: { 'VN-S1-DNSN': false, 'VN-S2a-DNSN': true, 'VN-S4a-DNSN': true },
      notes: (m: Record<string, string>) => ({
        'VN-S1-DNSN': fillIn(m, 'books.micro.notKeptBy', { group: '2' }),
        'VN-S2a-DNSN': '',
        'VN-S4a-DNSN': '',
      }),
    },
  ];
  for (const c of cases)
    for (const lang of LANGS) {
      const m = words(lang);
      asOwner(lang, 'micro');
      const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
        route: '/books',
        mocks: apiMocks({
          view: async (_tk: string, name: string) =>
            name === 'accounting-books'
              ? {
                  accountingBooks: {
                    count: 3,
                    books: Object.entries(c.kept).map(([id, k]) => DNSN(id, k)),
                    micro: c.micro,
                  },
                }
              : FORM_LIST,
        }),
      });
      try {
        await settle(8);
        const notes = c.notes(m, lang) as Record<string, string>;
        t.deepEqual(
          page.byTest('book-item').map((li: Any) => {
            const id = li.props['data-book'];
            const note = allNodes(li).find(
              (x: Any) => x.props?.['data-test'] === 'book-kept-note'
            );
            return [
              id,
              li.props['data-applies'],
              allNodes(li).some(
                (x: Any) => x.props?.['data-test'] === 'book-open'
              ),
              note ? flat(note) : '',
            ];
          }),
          Object.entries(c.kept).map(([id, k]) => [
            id,
            k ? 'yes' : 'no',
            k,
            notes[id],
          ]),
          `${lang} ${c.name}: opened only when kept; the note`
        );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('tools r147c 3 (Product/UX S2 on r147b): a micro book opened by its address for a period no group keeping it covers: the words, not the refusal; no CSV or PDF', async (t) => {
  const cases = [
    { name: 'TT132, group set', regime: 'TT132', next: NEXT_GROUP },
    { name: 'TT132, none set', regime: 'TT132', next: null },
    { name: 'TT58, group 2', regime: 'TT58', next: undefined },
  ] as const;
  for (const c of cases)
    for (const lang of LANGS) {
      const m = words(lang);
      asOwner(lang, 'micro');
      const micro =
        c.next === undefined
          ? { ...MICRO('TT58', 2), books: ['VN-S2a-DNSN'] }
          : { ...MICRO('TT132', null), earliestFrom: NEXT, next: c.next };
      const reads: string[] = [];
      const page = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
        route: `/books?book=VN-S1-DNSN&from=${YEAR}-01-01&to=${YEAR}-12-31`,
        mocks: apiMocks({
          view: async (_tk: string, name: string) => {
            reads.push(name);
            if (name === 'accounting-book') throw BOOK_NOT_KEPT;
            return {
              accountingBooks: {
                count: 1,
                books: [DNSN('VN-S1-DNSN', false)],
                micro,
              },
            };
          },
        }),
      });
      try {
        await settle(10);
        const lines =
          c.next === undefined
            ? [
                fillIn(m, 'books.micro.notKeptPeriod', {
                  book: 'S1-DNSN',
                  groups: '1',
                  from: D(lang, `${YEAR}-01-01`),
                  to: D(lang, `${YEAR}-12-31`),
                }),
              ]
            : [
                fillIn(m, 'books.micro.tt132Wait', {
                  date: D(lang, `${YEAR}-01-01`),
                  first: D(lang, NEXT),
                }),
                c.next
                  ? fillIn(m, 'books.micro.next', {
                      date: D(lang, NEXT),
                      group: '1',
                      words: mid(GROUP1[lang as 'en'], lang),
                      books: 'S1-DNSN',
                    })
                  : fillIn(m, 'books.micro.noGroupFrom', {
                      date: D(lang, NEXT),
                    }),
              ];
        const said = flat(page.one('book-not-kept'));
        // Task vp1 (issue 154, Product/UX ga4 ask 1 S3-2): the note's words
        // in the always-present status line, so a screen reader hears them.
        const status = page.one('book-not-kept-said');
        t.deepEqual(
          [status?.props.role, flat(status).startsWith(lines[0])],
          ['status', true],
          `${lang} ${c.name}: task vp1: said in the status line`
        );
        t.equal(
          flat(status),
          lines.join(' '),
          `${lang} ${c.name}: task vp1: the note's lines, whole`
        );
        const link = c.next === null;
        t.deepEqual(
          [
            reads.includes('accounting-book'),
            said,
            !!page.one('book-not-kept-set-group'),
            !!page.one('csv'),
            !!page.one('book-pdf'),
            flat(page.root).includes('BUSINESS_RULE_VIOLATION'),
            page.byTest('books-micro').length,
            // Task ga3: the note says it; no StateBlock below repeats it
            // (nor a skeleton that never ends: nothing is loading).
            allNodes(page.root)
              .map((n) => n.props['data-state'])
              .filter((x) => x != null && x !== 'ready').length,
          ],
          [
            true,
            link
              ? `${lines.join(' ')} ${m['books.micro.setGroup']}`
              : lines.join(' '),
            link,
            false,
            false,
            false,
            0,
            0,
          ],
          `${lang} ${c.name}: the words (once), no CSV, no PDF, no code`
        );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('tools r147c 4 (the bookkeeper’s v0.4.9 check, item 3): on a posted TT133 company the type card’s words follow the type chosen, before the confirmation', async (t) => {
  const TT99 = 'Vietnam - Hệ thống tài khoản TT99';
  const types = [
    ...VN_TYPES,
    {
      value: 'household',
      label: 'Household business (Circular 152/2025)',
      available: true,
      chartOfAccounts: TT133,
      issue: null,
      hiddenChart: true,
    },
    {
      value: 'tt99',
      label: 'Enterprise (Circular 99/2025)',
      available: true,
      chartOfAccounts: TT99,
      issue: null,
      hiddenChart: false,
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'tt133');
    // heldServer's company has postings this fiscal year: a change into
    // micro waits for the next one's start (NEXT).
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: heldServer([], false, NEXT, types),
    });
    try {
      await settle(6);
      const what = () => flat(page.one('org-type-what'));
      const keeps = fillIn(m, 'settings.orgType.whatKeeps', { chart: TT133 });
      // task set3 (FU 7): what the type decides is in the open row.
      await openRow(page, 'org-type');
      const seen: string[] = [what()];
      for (const v of ['micro', 'household', 'tt99', 'tt133']) {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', v);
        seen.push(what());
      }
      t.deepEqual(
        seen,
        [
          m['settings.orgType.what'],
          `${keeps} ${fillIn(m, 'settings.orgType.confirmWaitsNext', {
            date: D(lang, NEXT),
          })}`,
          // ui r153 (the bookkeeper's v0.4.10 check; Product/UX r153 S3): today.
          `${keeps} ${m['settings.orgType.householdToday']}`,
          m['settings.orgType.what'],
          m['settings.orgType.what'],
        ],
        `${lang}: as it is; micro (kept chart, next year’s day); household (kept chart, today; Circular 133’s books stop); TT99 (replaced: the rule); back`
      );
      // ui r153: the confirmation says it too, before "Yes"; micro's doesn't.
      const finalLine: string[] = [];
      for (const v of ['household', 'micro']) {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', v);
        fillRowReason(page, 'org-type', 'Synthetic reason');
        await saveRow(page, 'org-type');
        await settle(2);
        finalLine.push(flat(page.one('settings-confirm-household')));
        await page.click('settings-cancel');
        await settle(2);
      }
      t.deepEqual(
        finalLine,
        [m['settings.orgType.householdToday'], ''],
        `${lang}: the confirmation: household’s change takes effect today; micro’s waits (its own line)`
      );
      t.equal(
        page.one('org-type-what')?.props['aria-live'],
        'polite',
        `${lang}: said as it changes`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

const YEAR_GROUPS = [
  {
    fromDate: `${YEAR}-01-01`,
    toDate: `${YEAR}-05-31`,
    group: null,
    words: null,
    books: [],
  },
  {
    fromDate: `${YEAR}-06-01`,
    toDate: `${YEAR}-11-30`,
    group: 1,
    words: GROUP1,
    books: ['VN-S1-DNSN'],
  },
  {
    fromDate: `${YEAR}-12-01`,
    toDate: `${YEAR}-12-31`,
    group: 3,
    words: GROUP1,
    books: ['VN-S3a-DNSN', 'VN-S3b-DNSN'],
  },
];

test('tools r146 4, 5: Forms and Books: every group of the year with its days and books; a link to Settings while a group is missing (owner only)', async (t) => {
  for (const [file, test_, link] of [
    ['StatutoryForms.vue', 'forms-micro-books', 'forms-micro-settings'],
    ['AccountingBooks.vue', 'books-micro', 'books-micro-settings'],
  ] as const) {
    for (const lang of LANGS) {
      const m = words(lang);
      for (const who of ['owner', 'approver'] as const) {
        const s = asOwner(lang, 'micro');
        if (who === 'approver') {
          s.role = 'approver';
          (s as Any).credential = 'APC-0003';
        }
        const micro = { ...MICRO('TT58', 3), yearGroups: YEAR_GROUPS };
        const page = await mountPage(path.join(pages, file), {
          route: file === 'StatutoryForms.vue' ? '/forms' : '/books',
          mocks: apiMocks({
            view: async (_tk: string, name: string) =>
              name === 'accounting-books' ? booksList(micro) : FORM_LIST,
          }),
        });
        try {
          await settle(8);
          if (who === 'owner')
            t.deepEqual(
              page.byTest(test_).map(flat),
              [
                fillIn(m, 'books.micro.spanNoGroup', {
                  from: D(lang, `${YEAR}-01-01`),
                  to: D(lang, `${YEAR}-05-31`),
                }),
                fillIn(m, 'books.micro.span', {
                  from: D(lang, `${YEAR}-06-01`),
                  to: D(lang, `${YEAR}-11-30`),
                  group: '1',
                  words: mid(GROUP1[lang as 'en'], lang),
                  books: 'S1-DNSN',
                }),
                fillIn(m, 'books.micro.span', {
                  from: D(lang, `${YEAR}-12-01`),
                  to: D(lang, `${YEAR}-12-31`),
                  group: '3',
                  words: mid(GROUP1[lang as 'en'], lang),
                  books: 'S3a-DNSN, S3b-DNSN',
                }),
              ],
              `${file} ${lang}: the year's three spans`
            );
          const a = page.one(link);
          t.deepEqual(
            [!!a, a ? flat(a) : '', a?.props.href],
            who === 'owner'
              ? [true, m['books.micro.setGroup'], '/settings?focus=tax-group']
              : [false, '', undefined],
            `${file} ${lang} ${who}: the Settings link while a span has no group`
          );
        } finally {
          page.unmount();
        }
      }
    }
  }
  asOwner('en', 'micro');
  const one = await mountPage(path.join(pages, 'AccountingBooks.vue'), {
    route: '/books',
    mocks: apiMocks({
      view: async () =>
        booksList({
          ...MICRO('TT58', 1),
          yearGroups: [YEAR_GROUPS[1]],
        }),
    }),
  });
  try {
    await settle(8);
    t.deepEqual(
      [page_lines(one), !!one.one('books-micro-settings')],
      [1, false],
      'one group all year: the one "Today" line, no Settings link'
    );
  } finally {
    one.unmount();
  }
  t.end();
});
const page_lines = (p: Any) => p.byTest('books-micro').length;

const S4 = ['VN-S4a-DNSN', 'VN-S4b-DNSN', 'VN-S4c-DNSN', 'VN-S4d-DNSN'];

test('tools r148 1 (Product/UX r147c S3): the intro and Forms name S4a–S4d after the group’s books, and not while no group applies', async (t) => {
  for (const [file, test_] of [
    ['StatutoryForms.vue', 'forms-micro-books'],
    ['AccountingBooks.vue', 'books-micro'],
  ] as const) {
    for (const lang of LANGS) {
      const m = words(lang);
      asOwner(lang, 'micro');
      const micro = { ...MICRO('TT58', 1), optionalBooks: S4 };
      const page = await mountPage(path.join(pages, file), {
        route: file === 'StatutoryForms.vue' ? '/forms' : '/books',
        mocks: apiMocks({
          view: async (_tk: string, name: string) =>
            name === 'accounting-books' ? booksList(micro) : FORM_LIST,
        }),
      });
      try {
        await settle(8);
        t.deepEqual(
          page.byTest(test_).map(flat),
          [
            fillIn(m, GROUP_LINE, {
              date: D(lang, `${YEAR}-06-01`),
              group: '1',
              words: mid(GROUP1[lang as 'en'], lang),
              books: 'S1-DNSN',
            }),
            fillIn(m, 'books.micro.optional', {
              books: 'S4a-DNSN, S4b-DNSN, S4c-DNSN, S4d-DNSN',
            }),
          ],
          `${file} ${lang}: the group’s books, then S4a–S4d`
        );
      } finally {
        page.unmount();
      }
    }
  }
  const { microBooksLines } = await import('../src/lib/accountingBooks');
  const m = words('en');
  const tt = (k: string, v: Record<string, string> = {}) => fillIn(m, k, v);
  const optional = tt('books.micro.optional', {
    books: 'S4a-DNSN, S4b-DNSN, S4c-DNSN, S4d-DNSN',
  });
  const base = { ...MICRO('TT58', null), optionalBooks: S4 };
  const waiting = {
    ...base,
    regime: 'TT132' as const,
    earliestFrom: NEXT,
    asOf: `${YEAR}-06-01`,
  };
  const next = {
    effectiveFrom: NEXT,
    group: 1,
    words: GROUP1,
    books: ['VN-S1-DNSN'],
  };
  const has = (x: Any) => microBooksLines(x, tt, 'en').includes(optional);
  t.deepEqual(
    [
      has(base),
      has({ ...waiting, next: null }),
      has({ ...waiting, next }),
      has({ ...base, yearGroups: [YEAR_GROUPS[0], { ...YEAR_GROUPS[0] }] }),
      has({ ...base, yearGroups: YEAR_GROUPS }),
      has({ ...MICRO('TT58', 1), optionalBooks: S4 }),
      has({ ...MICRO('TT58', 1), optionalBooks: [] }),
    ],
    [false, false, true, false, true, true, false],
    'said with a group in force, set for the first day, or in a span; not with none, nor without S4 books from the server'
  );
  t.equal(
    microBooksLines({ ...waiting, next }, tt, 'en').at(-1),
    optional,
    'after the group set for the first day'
  );
  t.end();
});

test('tools r148 2 (Product/UX r147c S4s, verifier-2 r108 S4-2): the words', async (t) => {
  const { groupWordsIn } = await import('../src/lib/accountingBooks');
  t.deepEqual(
    LANGS.map((l) => groupWordsIn(GROUP1, l)),
    LANGS.map((l) =>
      l === 'vi'
        ? 'nộp thuế GTGT và thuế TNDN theo tỷ lệ % trên doanh thu'
        : GROUP1[l as 'en']
    ),
    'vi: lowered inside a sentence; en and pl as they are'
  );
  t.deepEqual(
    [groupWordsIn(null, 'vi'), groupWordsIn({ en: 'X' }, 'vi')],
    ['', 'x'],
    'none: empty; no vi words: the en ones'
  );
  t.ok(
    words('en')['books.micro.notKeptPeriod'].includes(
      'this company is in no group that keeps it'
    ) &&
      words('pl')['books.micro.notKeptPeriod'].includes(
        'firma nie jest w żadnej grupie'
      ),
    'not kept: "is in no group" (en, pl; vi has no tense)'
  );
  t.deepEqual(
    LANGS.map(
      (l) => words(l)['vatReturn.notTheirs.microNoGroup'].split(':')[0]
    ),
    [
      'No tax group applies to this period',
      'Không có nhóm thuế nào áp dụng cho kỳ này',
      'Do tego okresu nie ma zastosowania żadna grupa podatkowa',
    ].slice(0, LANGS.length),
    'VAT return: no group applies (a recorded one may apply later)'
  );
  const types = [
    ...VN_TYPES,
    {
      value: 'household',
      label: 'Household business (Circular 152/2025)',
      available: true,
      chartOfAccounts: TT133,
      issue: null,
      hiddenChart: true,
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    asOwner(lang, 'tt133');
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: heldServer([], false, NEXT, types),
    });
    try {
      await settle(6);
      const ids = () =>
        String(page.one('org-type-new')?.props['aria-describedby'] ?? '')
          .split(' ')
          .filter(Boolean);
      const shown = (id: string) =>
        allNodes(page.root).some((n) => n.props?.id === id);
      await openRow(page, 'org-type');
      const before = ids();
      await choose(page.root, 'org-type-new', 'household');
      const after = ids();
      t.deepEqual(
        [
          flat(page.one('org-type-brings')),
          before.length > 0 && before.every(shown),
          after,
          after.every(shown),
        ],
        [
          m['orgType.bringsMade.household'],
          true,
          ['org-type-chart', 'org-type-brings'],
          true,
        ],
        `${lang}: household on Settings: the tax status on the Household books page (not "after the company is made"); the select described by its lines`
      );
      t.notEqual(
        m['orgType.bringsMade.household'],
        m['orgType.brings.household'],
        `${lang}: Setup keeps its own line`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('tools r149 (verifier-2 r148 S4): an acronym at the start of a group’s vi words stays in capitals', async (t) => {
  const { groupWordsIn } = await import('../src/lib/accountingBooks');
  t.deepEqual(
    [
      groupWordsIn({ en: 'VAT', vi: 'GTGT theo tỷ lệ % trên doanh thu' }, 'vi'),
      groupWordsIn({ en: 'CIT', vi: 'TNDN theo thu nhập tính thuế' }, 'vi'),
      groupWordsIn({ en: 'x', vi: 'Nộp thuế GTGT' }, 'vi'),
      groupWordsIn({ en: 'x', vi: 'Ở mức 1%' }, 'vi'),
      groupWordsIn({ en: 'x', vi: 'A' }, 'vi'),
      groupWordsIn({ en: 'VAT and CIT' }, 'en'),
    ],
    [
      'GTGT theo tỷ lệ % trên doanh thu',
      'TNDN theo thu nhập tính thuế',
      'nộp thuế GTGT',
      'ở mức 1%',
      'a',
      'VAT and CIT',
    ],
    'GTGT and TNDN kept; a word that only begins with a capital lowered; en as it is'
  );
  t.end();
});

// tools r150 (ui r152): the last test, after every test that signs in (r148's
// and r149's had come after the old cleanup, so a Vietnamese owner stayed
// signed in for testNavSections).
test('cleanup: signed out; the globals this spec added taken back (tools r150, as ui r151)', (t) =>
  takeBack(t, before, shared));
