import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import {
  fillRowReason,
  openRow,
  rowOpen,
  saveRow,
} from './settingsRowDriver';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r181 (issue 105, tools 105-1; Product/UX PRODUCTUX-105-1 S2 and S3s,
 * words-r181), on synthetic data only, with the API mocked: a US
 * nonprofit becomes a private foundation, and back, from Settings.
 * 1. Private foundation chosen: the foundation's rule in place of "takes
 *    effect today", the two days from foundationFrom, the preparer's line,
 *    what it brings and what isn't covered; no API name.
 * 2. Into it: no day asked for at the field, nothing sent; the
 *    confirmation in sentence names, the day sent, the notice with the
 *    accounts made; held from the next year: its own why, not micro's.
 * 3. Out of it to nonprofit: the way back's preparer line and words; a
 *    take-back of a held change into it says the accounts stay.
 * 4. Its refusals in the session's words, by reason, with no codes.
 * 5. Setup and the Forms page say what isn't covered; the Form 990 lines
 *    on a foundation's year are said to be for reference.
 * 6. Every new word in en, vi and pl, with the same placeholders.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
// The server's days: fixed, so the run's clock and zone don't matter.
const THIS = '2026-01-01';
const NEXT = '2027-01-01';
/** A day as the page shows it: Polish writes dd.mm.yyyy (t's own dates). */
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const API_NAMES =
  /organizationTypeFrom|thisFiscalYear|nextFiscalYear|VALIDATION_ERROR|BUSINESS_RULE_VIOLATION|FOUNDATION_|TYPE_CHANGED|private-foundation|foundationFrom/;

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses(), taken back at the end. */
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
function asOwner(lang: Lang, organizationType: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Foundation (sample)',
      currency: 'USD',
      timeZone: 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Foundation (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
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
async function pick(page: Any, test: string) {
  const h = page.one(test)?.props.onChange;
  for (const f of [h].flat())
    if (typeof f === 'function') (f as (e: unknown) => void)({});
  await settle(2);
}

// As models/organizationType.ts offers them for the US (tools 105-1).
const STANDARD = 'Standard Chart of Accounts';
const NONPROFIT_CHART = 'United States - Nonprofit (net assets)';
const PF = 'private-foundation';
const US_TYPES = [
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
    chartOfAccounts: NONPROFIT_CHART,
    issue: null,
  },
  {
    value: PF,
    label: 'Private foundation (files Form 990-PF)',
    available: true,
    chartOfAccounts: NONPROFIT_CHART,
    issue: null,
  },
];
// The accounts tools 105-1 makes, number first (synthetic company).
const MADE = ['1400 - Investments at cost', '2500 - Grants payable'];

/**
 * A US nonprofit's (or foundation's) settings, as tools 105-1 answers:
 * foundationFrom gives the two days; a change into or out of private
 * foundation needs one; from the next year's start it is held.
 */
function server(
  sent: Any[],
  opts: {
    type?: string;
    held?: string;
    refuse?: { reason: string; changedOn?: string; account?: string };
  } = {}
) {
  let now = opts.type ?? 'nonprofit';
  let held: string | null = opts.held ?? null;
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: now,
    organizationTypes: US_TYPES,
    foundationFrom: { thisFiscalYear: THIS, nextFiscalYear: NEXT },
    ...(held
      ? { organizationTypeChange: { value: held, effectiveFrom: NEXT } }
      : {}),
  });
  const api = {
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      const from = body.organizationTypeFrom;
      if (opts.refuse)
        throw new ApiError(
          opts.refuse.reason === 'FOUNDATION_FROM_NEEDED' ? 400 : 422,
          opts.refuse.reason === 'FOUNDATION_FROM_NEEDED'
            ? 'VALIDATION_ERROR'
            : 'BUSINESS_RULE_VIOLATION',
          'organizationTypeFrom: server words',
          {
            field: 'organizationTypeFrom',
            reason: opts.refuse.reason,
            ...(opts.refuse.changedOn
              ? { changedOn: opts.refuse.changedOn }
              : {}),
            ...(opts.refuse.account ? { account: opts.refuse.account } : {}),
          }
        );
      const type = body.organizationType;
      let r: Any;
      if (held && type === now) {
        r = { changed: true, held: false, takenBack: true, from: NEXT };
        held = null;
      } else if (held && type === held)
        r = { changed: false, held: true, takenBack: false, from: NEXT };
      else if (from === 'nextFiscalYear') {
        held = type;
        r = { changed: true, held: true, takenBack: false, from: NEXT };
      } else {
        now = type;
        r = { changed: true, held: false, takenBack: false, from: THIS };
      }
      return {
        changed: r.changed,
        actionId: r.changed ? 'APA-0181' : null,
        settings: settings(),
        organizationTypeRequest: {
          value: type,
          changed: r.changed,
          held: r.held,
          takenBack: r.takenBack,
          effectiveFrom: r.from,
          now,
          words: 'server words',
          ...(type === PF && r.changed && !r.takenBack
            ? { foundationAccounts: MADE }
            : {}),
        },
      };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
}
async function settingsPage(lang: Lang, mocks: Any, type = 'nonprofit') {
  asOwner(lang, type);
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks,
  });
  await settle(6);
  return page;
}
async function ask(page: Any, which?: 'this' | 'next') {
  if (which) await pick(page, `org-type-s-from-${which}`);
  fillRowReason(page, 'org-type', 'Synthetic reason');
  await saveRow(page, 'org-type');
  await settle(2);
}

test('ui r181 1: private foundation chosen: its rule in place of “today”, the two days, the preparer’s line, what it brings and what isn’t covered, no API names', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const page = await settingsPage(lang, server([]));
    try {
      t.notOk(page.one('org-type-s-from'), `${lang}: no day asked before`);
      t.notOk(
        page.one('org-type-not-covered'),
        `${lang}: a nonprofit: no gap said`
      );
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', PF);
      const what = flat(page.one('org-type-what'));
      t.ok(
        what.includes(m['settings.orgType.foundationRule']) &&
          !what.includes(m['settings.orgType.whatToday']) &&
          !what.includes(m['settings.orgType.sElectionRule']),
        `${lang}: the foundation’s rule, not today: ${what.slice(-90)}`
      );
      const box = page.one('org-type-s-from');
      t.deepEqual(
        [
          flat(allNodes(box!).find((n) => n.tag === 'legend')),
          allNodes(box!)
            .filter((n) => n.props?.type === 'radio')
            .map((n) => n.props.value),
        ],
        [
          m['settings.orgType.foundationFrom'],
          ['thisFiscalYear', 'nextFiscalYear'],
        ],
        `${lang}: one question, two days`
      );
      const text = flat(box);
      for (const [k, d] of [
        ['settings.orgType.sElectionThisYear', THIS],
        ['settings.orgType.sElectionNextYear', NEXT],
      ])
        t.ok(
          text.includes(fillIn(m, k, { date: D(lang, d) })),
          `${lang}: ${d} offered`
        );
      t.equal(
        flat(page.one('org-type-s-late')),
        m['settings.orgType.foundationPreparerInto'],
        `${lang}: the preparer’s line, not the S election’s late line`
      );
      t.deepEqual(
        [
          flat(page.one('org-type-brings')),
          flat(page.one('org-type-not-covered')),
          page.byTest('org-type-not-covered').length,
        ],
        [
          m['orgType.brings.private-foundation'],
          m['orgType.foundationNotCovered'],
          1,
        ],
        `${lang}: what it brings, and what isn’t covered, once`
      );
      t.ok(
        String(
          page.one('org-type-new')?.props['aria-describedby'] ?? ''
        ).includes('org-type-not-covered'),
        `${lang}: the select is described by the gap`
      );
      t.ok(
        allNodes(page.one('org-type-new')!).some(
          (n) =>
            n.tag === 'option' && flat(n) === m['orgType.private-foundation']
        ),
        `${lang}: listed by its list name`
      );
      t.notOk(
        API_NAMES.test(flat((page.where('data-row', 'org-type')[0] ?? null))),
        `${lang}: no API name on the card`
      );
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', 'c-corp');
      t.deepEqual(
        [!!page.one('org-type-s-from'), !!page.one('org-type-not-covered')],
        [false, false],
        `${lang}: gone with C corporation`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r181 2: into it: no day: asked, nothing sent; the confirmation in sentence names; the day sent; the notice with the accounts; held: its own why', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const pfName = m['orgType.inSentence.private-foundation'];
    const npName = m['orgType.inSentence.nonprofit'];
    for (const which of ['this', 'next'] as const) {
      const sent: Any[] = [];
      const page = await settingsPage(lang, server(sent));
      try {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', PF);
        await ask(page);
        t.deepEqual(
          [
            flat(page.one('org-type-s-from-missing')),
            !!page.one('settings-send'),
            sent.length,
          ],
          [m['settings.orgType.foundationFromMissing'], false, 0],
          `${lang} ${which}: the day asked for, nothing sent`
        );
        await ask(page, which);
        t.ok(
          flat(page.one('settings-confirm')).includes(
            fillIn(m, 'settings.orgType.confirm', { type: pfName })
          ),
          `${lang} ${which}: the question names ${pfName}, not the list name`
        );
        t.equal(
          flat(page.one('settings-confirm-s-election')),
          which === 'this'
            ? fillIn(m, 'settings.orgType.confirmFoundationThisYear', {
                type: pfName,
                date: D(lang, THIS),
              })
            : fillIn(m, 'settings.orgType.confirmFoundationNextYear', {
                type: pfName,
                date: D(lang, NEXT),
                now: npName,
              }),
          `${lang} ${which}: the confirmation names the day`
        );
        await page.click('settings-send');
        await settle(6);
        t.deepEqual(
          [
            sent.length,
            sent[0]?.organizationType,
            sent[0]?.organizationTypeFrom,
          ],
          [1, PF, which === 'this' ? 'thisFiscalYear' : 'nextFiscalYear'],
          `${lang} ${which}: the day sent`
        );
        const notice = flat(page.one('settings-notice'));
        const accounts = fillIn(m, 'settings.orgType.foundationAccounts', {
          accounts: MADE.join(', '),
        });
        t.equal(
          notice,
          (which === 'this'
            ? fillIn(m, 'settings.orgType.foundationDone', {
                type: pfName,
                date: D(lang, THIS),
                id: 'APA-0181',
              })
            : fillIn(m, 'settings.orgType.foundationSet', {
                type: pfName,
                date: D(lang, NEXT),
                now: npName,
                id: 'APA-0181',
              })) +
            ' ' +
            accounts,
          `${lang} ${which}: the notice: the day, then the accounts made`
        );
        t.notOk(API_NAMES.test(notice), `${lang} ${which}: no API name`);
        if (which === 'next') {
          // task set3 (FU 7): the why is in the open row.
          await openRow(page, 'org-type');
          t.equal(
            flat(page.one('org-type-held-why')),
            fillIn(m, 'settings.orgType.heldWhyFoundation', {
              date: D(lang, NEXT),
              now: npName,
            }),
            `${lang}: the held change’s own why`
          );
          t.notOk(
            flat((page.where('data-row', 'org-type')[0] ?? null)).includes(m['settings.orgType.heldWhy']),
            `${lang}: no Circular 58 line`
          );
          t.equal(
            flat(page.one('org-type-not-covered')),
            m['orgType.foundationNotCovered'],
            `${lang}: held into it: the gap under the state`
          );
        } else
          t.equal(
            flat(page.one('org-type-not-covered')),
            m['orgType.foundationNotCovered'],
            `${lang}: now one: the gap under the state`
          );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r181 3: out of it to nonprofit: the way back’s words; a take-back of a held change into it says the accounts stay, one out of it doesn’t', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const pfName = m['orgType.inSentence.private-foundation'];
    const npName = m['orgType.inSentence.nonprofit'];
    const sent: Any[] = [];
    const page = await settingsPage(lang, server(sent, { type: PF }), PF);
    try {
      t.equal(
        flat(page.one('org-type-not-covered')),
        m['orgType.foundationNotCovered'],
        `${lang}: a foundation: the gap under the state`
      );
      // Product/UX words-r181 Q2: once, under "Now:", though the select
      // starts on the type it is.
      t.deepEqual(
        page.byTest('org-type-not-covered').map((n: TestNode) => n.tag),
        // task set1: in the row's help, a line of its own.
        ['span'],
        `${lang}: a foundation: said once, under the state`
      );
      await openRow(page, 'org-type');
      t.notOk(
        String(
          page.one('org-type-new')?.props['aria-describedby'] ?? ''
        ).includes('org-type-not-covered'),
        `${lang}: a foundation: not under the select (it starts on the type it is)`
      );
      await choose(page.root, 'org-type-new', 'nonprofit');
      t.ok(
        flat(page.one('org-type-what')).includes(
          m['settings.orgType.foundationRule']
        ),
        `${lang}: the way back has the rule too`
      );
      t.equal(
        flat(page.one('org-type-s-late')),
        m['settings.orgType.foundationPreparerOut'],
        `${lang}: the way back’s preparer line (Product/UX S3)`
      );
      await ask(page, 'next');
      t.equal(
        flat(page.one('settings-confirm-s-election')),
        fillIn(m, 'settings.orgType.confirmFoundationNextYear', {
          type: npName,
          date: D(lang, NEXT),
          now: pfName,
        }),
        `${lang}: the confirmation in sentence names`
      );
      await page.click('settings-send');
      await settle(6);
      t.deepEqual(
        [sent[0]?.organizationType, sent[0]?.organizationTypeFrom],
        ['nonprofit', 'nextFiscalYear'],
        `${lang}: the way back sent with its day`
      );
      t.equal(
        flat(page.one('settings-notice')),
        fillIn(m, 'settings.orgType.foundationSet', {
          type: npName,
          date: D(lang, NEXT),
          now: pfName,
          id: 'APA-0181',
        }),
        `${lang}: held, said; no accounts`
      );
      // task set3 (FU 7): the why is in the open row.
      await openRow(page, 'org-type');
      t.equal(
        flat(page.one('org-type-held-why')),
        fillIn(m, 'settings.orgType.heldWhyFoundation', {
          date: D(lang, NEXT),
          now: pfName,
        }),
        `${lang}: held out of it: the foundation’s why`
      );
      // Taking the way back back: the accounts line isn't said.
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', PF);
      t.notOk(page.one('org-type-s-from'), `${lang}: a take-back asks no day`);
      await ask(page);
      await page.click('settings-send');
      await settle(6);
      t.equal(
        flat(page.one('settings-notice')),
        fillIn(m, 'settings.orgType.takenBack', {
          date: D(lang, NEXT),
          now: pfName,
          id: 'APA-0181',
        }),
        `${lang}: taken back out of it: no accounts line`
      );
    } finally {
      page.unmount();
    }
    const into = await settingsPage(lang, server([], { held: PF }));
    try {
      await openRow(into, 'org-type');
      await choose(into.root, 'org-type-new', PF);
      t.equal(
        into.byTest('org-type-not-covered').length,
        1,
        `${lang}: held into it, chosen again: the gap said once`
      );
      await openRow(into, 'org-type');
      await choose(into.root, 'org-type-new', 'nonprofit');
      // ui r185 (Product/UX r181 S4, words-r185 W10): the change taken
      // back is named in a sentence's words, not the list's.
      t.equal(
        flat(into.one('org-type-take-back')),
        fillIn(m, 'settings.orgType.takeBackHelp', {
          date: D(lang, NEXT),
          type: pfName,
        }),
        `${lang}: the take-back help names ${pfName}`
      );
      await ask(into);
      t.ok(
        flat(into.one('settings-confirm')).includes(
          fillIn(m, 'settings.orgType.confirmTakeBack', {
            date: D(lang, NEXT),
            type: pfName,
          })
        ),
        `${lang}: the take-back question names ${pfName}`
      );
      await into.click('settings-send');
      await settle(6);
      t.equal(
        flat(into.one('settings-notice')),
        fillIn(m, 'settings.orgType.takenBack', {
          date: D(lang, NEXT),
          now: npName,
          id: 'APA-0181',
        }) +
          ' ' +
          m['settings.orgType.foundationAccountsStay'],
        `${lang}: taken back into it: the accounts stay (Product/UX S4)`
      );
    } finally {
      into.unmount();
    }
  }
  t.end();
});

test('ui r181 4: the foundation’s refusals in the session’s words, by reason and way, no codes', async (t) => {
  const ACCOUNT = '2500 - Board retreat (synthetic)';
  const cases: {
    type: string;
    to: string;
    reason: string;
    key: string;
    changedOn?: string;
    account?: string;
  }[] = [
    {
      type: 'nonprofit',
      to: PF,
      reason: 'FOUNDATION_FROM_NEEDED',
      key: 'FOUNDATION_FROM_NEEDED',
    },
    {
      type: PF,
      to: 'nonprofit',
      reason: 'FOUNDATION_FROM_NEEDED',
      key: 'FOUNDATION_FROM_NEEDED_OUT',
    },
    {
      type: 'nonprofit',
      to: PF,
      reason: 'TYPE_CHANGED_THIS_YEAR',
      key: 'TYPE_CHANGED_THIS_YEAR_FOUNDATION',
      changedOn: '2026-07-01',
    },
    {
      type: 'nonprofit',
      to: PF,
      reason: 'FOUNDATION_ACCOUNT_CONFLICT',
      key: 'FOUNDATION_ACCOUNT_CONFLICT',
      account: ACCOUNT,
    },
    {
      type: 'nonprofit',
      to: PF,
      reason: 'FOUNDATION_ACCOUNT_CLOSED',
      key: 'FOUNDATION_ACCOUNT_CLOSED',
      account: ACCOUNT,
    },
    {
      type: 'nonprofit',
      to: PF,
      reason: 'FOUNDATION_CHART_UNKNOWN',
      key: 'FOUNDATION_CHART_UNKNOWN',
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    for (const c of cases) {
      const page = await settingsPage(
        lang,
        server([], { type: c.type, refuse: c }),
        c.type
      );
      try {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', c.to);
        await ask(page, 'this');
        await page.click('settings-send');
        await settle(6);
        const said = flat(page.one('settings-error'));
        if (lang === 'en' && c.key === 'FOUNDATION_ACCOUNT_CONFLICT') {
          t.equal(
            said,
            'organizationTypeFrom: server words',
            'en clash: the server’s own words until its details name the number (Product/UX words-r181 Q1)'
          );
          continue;
        }
        t.equal(
          said,
          fillIn(m, `settings.orgType.refused.${c.key}`, {
            thisYear: D(lang, THIS),
            nextYear: D(lang, NEXT),
            changedOn: D(lang, c.changedOn ?? ''),
            account: c.account ?? '',
            now: m[`orgType.inSentence.${c.type}`],
            chart: NONPROFIT_CHART,
          }),
          `${lang} ${c.key}: ${said.slice(0, 70)}`
        );
        t.notOk(API_NAMES.test(said), `${lang} ${c.key}: no code`);
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r181 4b: an account clash, by the server’s details (tools 105-4, details.clash): which account, under what, and what the foundation needs', async (t) => {
  const IN_WAY = '2500 - Board retreat (synthetic)';
  const NEEDS = '2500 - Grants payable';
  const cases = [
    {
      clash: {
        kind: 'number-root',
        account: IN_WAY,
        accountUnder: 'Expenses',
        accountIs: 'account',
        number: '2500',
        needs: NEEDS,
        needsUnder: 'Liabilities',
        needsIs: 'account',
      },
      key: 'clash.numberRoot',
    },
    {
      clash: {
        kind: 'number-kind',
        account: IN_WAY,
        accountUnder: 'Liabilities',
        accountIs: 'group',
        number: '2500',
        needs: NEEDS,
        needsUnder: 'Liabilities',
        needsIs: 'account',
      },
      key: 'clash.numberKind',
    },
    {
      clash: {
        kind: 'name',
        account: null,
        accountUnder: null,
        accountIs: null,
        number: '2500',
        needs: NEEDS,
        needsUnder: 'Liabilities',
        needsIs: 'account',
      },
      key: 'clash.name',
    },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    for (const c of cases) {
      const sent: Any[] = [];
      const mocks = server(sent, {
        refuse: { reason: 'FOUNDATION_ACCOUNT_CONFLICT' },
      });
      const set = (mocks as Any)['lib/useApi'].api;
      set.setApprovalSettings = async (_tk: string, body: Any) => {
        sent.push(body);
        throw new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server words', {
          field: 'organizationType',
          reason: 'FOUNDATION_ACCOUNT_CONFLICT',
          account: c.clash.account,
          clash: c.clash,
        });
      };
      const page = await settingsPage(lang, mocks);
      try {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', PF);
        await ask(page, 'this');
        await page.click('settings-send');
        await settle(6);
        const said = flat(page.one('settings-error'));
        const is = (v: string | null) =>
          m[`settings.orgType.clashIs.${v === 'group' ? 'group' : 'account'}`];
        t.equal(
          said,
          fillIn(m, `settings.orgType.refused.${c.key}`, {
            account: c.clash.account ?? '',
            accountUnder: c.clash.accountUnder ?? '',
            accountIs: is(c.clash.accountIs),
            number: c.clash.number,
            needs: c.clash.needs,
            needsUnder: c.clash.needsUnder,
            needsIs:
              m[
                `settings.orgType.clashFor.${
                  c.clash.needsIs === 'group' ? 'group' : 'account'
                }`
              ],
            now: m['orgType.inSentence.nonprofit'],
          }),
          `${lang} ${c.clash.kind}: ${said.slice(0, 70)}`
        );
        t.ok(
          !/\{\w+\}/.test(said) &&
            !API_NAMES.test(said) &&
            !said.includes('server words'),
          `${lang} ${c.clash.kind}: every hole filled, no code, not the server’s words`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r181 5: setup says what isn’t covered for a private foundation only; the Forms page’s Form 990 lines on a foundation’s year say they are for reference', async (t) => {
  const us = {
    name: 'United States',
    code: 'us',
    currency: 'USD',
    fiscalYearStart: '01-01',
    dateFormat: 'MM/dd/yyyy',
    charts: [STANDARD, NONPROFIT_CHART],
    defaultChart: STANDARD,
    timeZone: null,
    timeZones: ['America/New_York'],
    organizationTypes: US_TYPES,
  };
  const g = globalThis as Any;
  const was = { setInterval: g.setInterval, clearInterval: g.clearInterval };
  Object.assign(g, { setInterval: () => 1, clearInterval: () => undefined });
  try {
    for (const lang of LANGS) {
      const m = words(lang);
      asOwner(lang, 'nonprofit');
      const setup = await mountPage(path.join(pages, 'SetupCompany.vue'), {
        route: '/setup',
        mocks: {
          'lib/useApi': {
            api: {
              setupStatus: async () => ({
                setupNeeded: true,
                mode: 'page',
                claim: { required: false, done: false },
                countries: [us],
              }),
              createCompany: async () => ({ created: true, company: {} }),
            },
          },
          'lib/setupGate': { setupFinished: () => undefined },
        },
      });
      try {
        for (let i = 0; i < 20; i++) await settle(2);
        await choose(setup.root, 'setup-org-type', 'nonprofit');
        t.notOk(
          setup.one('setup-not-covered'),
          `${lang}: setup, a nonprofit: no gap`
        );
        await choose(setup.root, 'setup-org-type', PF);
        t.equal(
          flat(setup.one('setup-not-covered')),
          m['orgType.foundationNotCovered'],
          `${lang}: setup, a private foundation: what isn’t covered`
        );
        t.ok(
          String(
            setup.one('setup-org-type')?.props['aria-describedby'] ?? ''
          ).includes('setup-not-covered'),
          `${lang}: the type field is described by it`
        );
      } finally {
        setup.unmount();
      }
    }
  } finally {
    Object.assign(g, was);
  }
  const FORM = 'US-990-PVIII';
  const formsPage = async (lang: Lang, type: string, formId = FORM) => {
    asOwner(lang, type);
    const reads: string[] = [];
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: `/forms?form=${formId}&from=2026-01-01&to=2026-12-31`,
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/download': {
          downloadBytes() {},
          downloadText() {},
          fileText: (x: string) => x,
        },
        'lib/useApi': {
          api: {
            view: async (_tk: string, name: string) => {
              reads.push(name);
              const form = {
                id: formId,
                country: 'United States',
                name: {
                  local: 'Form 990, Part VIII',
                  en: 'Form 990, Part VIII',
                },
                basis: 'IRS Form 990, Part VIII',
                kind: 'period',
                status: 'preview',
                statusNote: null,
              };
              return name === 'statutory-forms'
                ? {
                    statutoryForms: {
                      count: 1,
                      organizationType: type,
                      forms: [{ ...form, columns: [], applies: true }],
                    },
                  }
                : {
                    statutoryForm: {
                      form,
                      currency: 'USD',
                      columns: [
                        {
                          key: 'current',
                          label: { local: '2026', en: '2026' },
                          fromDate: '2026-01-01',
                          toDate: '2026-12-31',
                        },
                      ],
                      lines: [],
                      checks: [],
                      coverage: { unmapped: [], overlapping: [], oneSided: [] },
                      leftOut: [],
                      warnings: [],
                      csv: `${formId},synthetic`,
                    },
                  };
            },
            formPdf: async () => ({ bytes: new Uint8Array() }),
          },
          token: () => TOKEN,
          handleError,
        },
      },
    });
    await settle(10);
    return { page, reads };
  };
  for (const lang of LANGS) {
    const m = words(lang);
    const pf = await formsPage(lang, PF);
    try {
      t.ok(pf.reads.includes('statutory-form'), `${lang}: the form read`);
      t.equal(
        flat(pf.page.one('form-foundation-990')),
        // the test renderer joins the two paragraphs with no space
        `${m['forms.foundation990Lines']}${m['orgType.foundationNotCovered']}`,
        `${lang}: a foundation’s year: for reference, 990-PF, and the gap`
      );
    } finally {
      pf.page.unmount();
    }
    const np = await formsPage(lang, 'nonprofit');
    try {
      t.notOk(
        np.page.one('form-foundation-990'),
        `${lang}: a nonprofit’s year: no such line`
      );
    } finally {
      np.page.unmount();
    }
    // ui r185 (verifier-2 r155 S4-1): only on a Form 990 page; a
    // foundation's year on another US form has no such line.
    const other = await formsPage(lang, PF, 'US-940');
    try {
      t.deepEqual(
        [
          other.reads.includes('statutory-form'),
          !!other.page.one('form-foundation-990'),
        ],
        [true, false],
        `${lang}: a foundation’s year, another US form: no such line`
      );
    } finally {
      other.page.unmount();
    }
  }
  t.end();
});

test('ui r181 6: every new word in en, vi and pl, with the same placeholders; the list name keeps 990-PF, the sentence names don’t', (t) => {
  const NEW =
    /^(orgType\.(private-foundation|brings\.private-foundation|foundationNotCovered|inSentence\.)|settings\.orgType\.(foundation|confirmFoundation|heldWhyFoundation|clash(Is|For)\.|refused\.(FOUNDATION_|TYPE_CHANGED_THIS_YEAR_FOUNDATION|clash\.))|forms\.foundation990Lines)/;
  const en = words('en');
  const keys = Object.keys(en).filter((k) => NEW.test(k));
  t.equal(keys.length, 31, 'thirty-one words');
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const k of keys)
      t.ok(
        m[k] && m[k] !== en[k] && holes(m[k]) === holes(en[k]),
        `${lang} ${k}`
      );
  }
  for (const lang of LANGS) {
    const m = words(lang);
    t.ok(
      m['orgType.private-foundation'].includes('990-PF'),
      `${lang}: the list name says 990-PF`
    );
    t.notOk(
      /990|\(/.test(m['orgType.inSentence.private-foundation']),
      `${lang}: the sentence name doesn’t`
    );
  }
  t.equal(
    en['settings.orgType.foundationPreparerOut'],
    'Whether the IRS stops treating the organization as a private foundation from that day is a question for your US preparer.',
    'en: the way back, as Product/UX wrote it'
  );
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
