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
 * ui r155b (issue 101, tools r152b; Product/UX r152b S3-1 and S3-2, a
 * release condition for v0.4.11), on synthetic data only, with the API
 * mocked: the Settings type card makes an S election.
 * 1. With S corporation chosen, the card says the rule in place of "takes
 *    effect today", and offers the two days the server gives
 *    (sElectionFrom): this fiscal year's start and the next's, the
 *    late-election line under this year's only; no API name shows.
 * 2. No day chosen: asked for at the field, nothing sent. This year's:
 *    the confirmation names the day, the request carries it, and the
 *    notice says it. The next's: held, and the held line has its own why,
 *    not micro's.
 * 3. Any other type sends no day; with an S election held, choosing S
 *    corporation again asks for none.
 * 4. The S election's refusals in the session's words, with the days.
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
  /organizationTypeFrom|thisFiscalYear|nextFiscalYear|VALIDATION_ERROR|BUSINESS_RULE_VIOLATION|S_ELECTION|TYPE_CHANGED|withdrawShareholding/;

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
      name: 'Sample Corp (sample)',
      currency: 'USD',
      timeZone: 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Corp (sample)',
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

// As models/organizationType.ts offers them for the US (tools r152).
const STANDARD = 'Standard Chart of Accounts';
const US_TYPES = [
  {
    value: 'sole-proprietor',
    label: 'Sole proprietor or single-member LLC',
    available: true,
    chartOfAccounts: STANDARD,
    issue: null,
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
    available: true,
    chartOfAccounts: STANDARD,
    issue: null,
  },
  {
    value: 'c-corp',
    label: 'C corporation',
    available: true,
    chartOfAccounts: STANDARD,
    issue: null,
  },
];

/**
 * A US C corporation's settings, as tools r152b answers: sElectionFrom
 * gives the two days; a change into S corporation needs one (refused in
 * words without), and from the next year's start it is held.
 */
function server(
  sent: Any[],
  opts: {
    held?: boolean;
    refuse?: { reason: string; changedOn?: string };
  } = {}
) {
  let held = !!opts.held;
  let now = 'c-corp';
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: now,
    organizationTypes: US_TYPES,
    sElectionFrom: { thisFiscalYear: THIS, nextFiscalYear: NEXT },
    ...(held
      ? { organizationTypeChange: { value: 's-corp', effectiveFrom: NEXT } }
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
          opts.refuse.reason === 'TYPE_CHANGED_THIS_YEAR' ? 422 : 400,
          opts.refuse.reason === 'TYPE_CHANGED_THIS_YEAR'
            ? 'BUSINESS_RULE_VIOLATION'
            : 'VALIDATION_ERROR',
          'organizationTypeFrom: server words',
          {
            field: 'organizationTypeFrom',
            reason: opts.refuse.reason,
            ...(opts.refuse.changedOn
              ? { changedOn: opts.refuse.changedOn }
              : {}),
          }
        );
      if (body.organizationType === 's-corp' && !held && !from)
        throw new ApiError(400, 'VALIDATION_ERROR', 'no day', {
          field: 'organizationTypeFrom',
          reason: 'S_ELECTION_FROM_NEEDED',
        });
      let r: Any;
      if (body.organizationType === 's-corp' && held)
        r = { changed: false, held: true, takenBack: false, from: NEXT };
      else if (
        body.organizationType === 's-corp' &&
        from === 'nextFiscalYear'
      ) {
        held = true;
        r = { changed: true, held: true, takenBack: false, from: NEXT };
      } else if (body.organizationType === 's-corp') {
        now = 's-corp';
        r = { changed: true, held: false, takenBack: false, from: THIS };
      } else {
        now = body.organizationType;
        r = { changed: true, held: false, takenBack: false, from: null };
      }
      return {
        changed: r.changed,
        actionId: r.changed ? 'APA-0155' : null,
        settings: settings(),
        organizationTypeRequest: {
          value: body.organizationType,
          changed: r.changed,
          held: r.held,
          takenBack: r.takenBack,
          effectiveFrom: r.from,
          now: held ? 'c-corp' : now,
          words: 'server words',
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
async function settingsPage(lang: Lang, mocks: Any) {
  asOwner(lang, 'c-corp');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks,
  });
  await settle(6);
  return page;
}

test('ui r155b 1: S corporation chosen: the rule in place of “today”, the two days from the server, the late line under this year’s only, no API names', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const page = await settingsPage(lang, server([]));
    try {
      t.notOk(page.one('org-type-s-from'), `${lang}: no day asked before`);
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', 's-corp');
      const what = flat(page.one('org-type-what'));
      t.ok(
        what.includes(m['settings.orgType.sElectionRule']) &&
          !what.includes(m['settings.orgType.whatToday']),
        `${lang}: the rule, not today: ${what.slice(-90)}`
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
          m['settings.orgType.sElectionFrom'],
          ['thisFiscalYear', 'nextFiscalYear'],
        ],
        `${lang}: one question, two days`
      );
      const text = flat(box);
      const first = fillIn(m, 'settings.orgType.sElectionThisYear', {
        date: D(lang, THIS),
      });
      const second = fillIn(m, 'settings.orgType.sElectionNextYear', {
        date: D(lang, NEXT),
      });
      const late = m['settings.orgType.sElectionLate'];
      const at = (s: string) => text.indexOf(s);
      t.ok(
        at(first) >= 0 && at(first) < at(late) && at(late) < at(second),
        `${lang}: this year’s day, its late line, then the next’s: ${text.slice(
          0,
          60
        )}`
      );
      t.equal(
        text.split(late).length - 1,
        1,
        `${lang}: the late line once, under this year’s`
      );
      t.equal(
        page.one('org-type-s-from-this')?.props['aria-describedby'],
        'org-type-s-late',
        `${lang}: this year’s choice is described by the late line`
      );
      t.notOk(
        API_NAMES.test(flat((page.where('data-row', 'org-type')[0] ?? null))),
        `${lang}: no API name on the card`
      );
      // Back to the type it is: no day asked.
      await openRow(page, 'org-type');
      await choose(page.root, 'org-type-new', 'c-corp');
      t.notOk(page.one('org-type-s-from'), `${lang}: gone with C corporation`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r155b 2: no day: asked at the field, nothing sent; this year’s: named in the confirmation, sent, said; the next’s: held, with its own why', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const which of ['this', 'next'] as const) {
      const sent: Any[] = [];
      const page = await settingsPage(lang, server(sent));
      try {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', 's-corp');
        fillRowReason(page, 'org-type', 'Synthetic reason');
        await saveRow(page, 'org-type');
        await settle(2);
        t.deepEqual(
          [
            flat(page.one('org-type-s-from-missing')),
            !!page.one('settings-send'),
            sent.length,
          ],
          [m['settings.orgType.sElectionMissing'], false, 0],
          `${lang} ${which}: the day asked for, no confirmation, nothing sent`
        );
        await pick(page, `org-type-s-from-${which}`);
        t.notOk(
          page.one('org-type-s-from-missing'),
          `${lang} ${which}: the ask goes once a day is chosen`
        );
        await saveRow(page, 'org-type');
        await settle(2);
        const day = which === 'this' ? THIS : NEXT;
        const confirm = flat(page.one('settings-confirm-s-election'));
        t.equal(
          confirm,
          which === 'this'
            ? fillIn(m, 'settings.orgType.confirmSElectionThisYear', {
                date: D(lang, THIS),
              })
            : fillIn(m, 'settings.orgType.confirmSElectionNextYear', {
                date: D(lang, NEXT),
                now: m['orgType.c-corp'],
              }),
          `${lang} ${which}: the confirmation names ${day}`
        );
        await page.click('settings-send');
        await settle(6);
        t.deepEqual(
          [
            sent.length,
            sent[0]?.organizationType,
            sent[0]?.organizationTypeFrom,
          ],
          [1, 's-corp', which === 'this' ? 'thisFiscalYear' : 'nextFiscalYear'],
          `${lang} ${which}: the day sent`
        );
        const notice = flat(page.one('settings-notice'));
        t.equal(
          notice,
          which === 'this'
            ? fillIn(m, 'settings.orgType.sElectionDone', {
                type: m['orgType.s-corp'],
                date: D(lang, THIS),
                id: 'APA-0155',
              })
            : fillIn(m, 'settings.orgType.sElectionSet', {
                type: m['orgType.s-corp'],
                date: D(lang, NEXT),
                now: m['orgType.c-corp'],
                id: 'APA-0155',
              }),
          `${lang} ${which}: the notice says the day`
        );
        if (which === 'next') {
          // task set3 (FU 7): the why is in the open row.
          await openRow(page, 'org-type');
          t.equal(
            flat(page.one('org-type-held-why')),
            m['settings.orgType.heldWhySElection'],
            `${lang}: the held S election’s own why, not micro’s`
          );
          t.notOk(
            flat((page.where('data-row', 'org-type')[0] ?? null)).includes(m['settings.orgType.heldWhy']),
            `${lang}: no Circular 58 line`
          );
        }
        t.notOk(
          API_NAMES.test(notice),
          `${lang} ${which}: no API name in the notice`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r155b 3: another type sends no day and keeps “today”; with an S election held, choosing it again asks for none and offers no Change (ui r185)', async (t) => {
  const m = words('en');
  const sent: Any[] = [];
  const page = await settingsPage('en', server(sent));
  try {
    await openRow(page, 'org-type');
    await choose(page.root, 'org-type-new', 'sole-proprietor');
    t.ok(
      flat(page.one('org-type-what')).includes(m['settings.orgType.whatToday']),
      'a sole proprietor takes effect today'
    );
    t.notOk(page.one('org-type-s-from'), 'no day asked');
    fillRowReason(page, 'org-type', 'Synthetic reason');
    await saveRow(page, 'org-type');
    await settle(2);
    t.notOk(page.one('settings-confirm-s-election'), 'no day confirmed');
    await page.click('settings-send');
    await settle(6);
    t.deepEqual(
      sent.map((b) => ['organizationTypeFrom' in b, b.organizationType]),
      [[false, 'sole-proprietor']],
      'sent without a day'
    );
  } finally {
    page.unmount();
  }
  const heldSent: Any[] = [];
  const held = await settingsPage('en', server(heldSent, { held: true }));
  try {
    // task set3 (FU 7): the why is in the open row.
    await openRow(held, 'org-type');
    t.equal(
      flat(held.one('org-type-held-why')),
      m['settings.orgType.heldWhySElection'],
      'a held S election: its own why on load'
    );
    await choose(held.root, 'org-type-new', 's-corp');
    t.notOk(held.one('org-type-s-from'), 'held: no day asked again');
    // ui r185 (Product/UX v0.4.11 S3, words-r185 W2): nothing to change:
    // the held line in place of "takes effect", and no Change to press.
    const what = flat(held.one('org-type-what'));
    t.ok(
      what.endsWith(
        fillIn(m, 'settings.orgType.sElectionHeld', {
          date: NEXT,
          c: 'C corporation',
          s: 'S corporation',
        })
      ) && !what.includes(m['settings.orgType.whatToday']),
      `held: the S election’s held line, not today: ${what.slice(-90)}`
    );
    // task set1: the type is a row; its Save says the held line in the
    // row, and nothing asks.
    fillRowReason(held, 'org-type', 'Synthetic reason');
    await saveRow(held, 'org-type');
    t.ok(
      !held.one('settings-confirm') &&
        flat(held.one('setting-error')).includes(
          fillIn(m, 'settings.orgType.sElectionHeld', {
            date: NEXT,
            c: 'C corporation',
            s: 'S corporation',
          })
        ),
      'held: Save says why, and asks nothing'
    );
    t.deepEqual(heldSent, [], 'held: nothing sent');
  } finally {
    held.unmount();
  }
  t.end();
});

test('ui r155b 4: the S election’s refusals in the session’s words, with the days, no codes', async (t) => {
  const cases = [
    { reason: 'TYPE_CHANGED_THIS_YEAR', changedOn: '2026-07-01' },
    { reason: 'S_ELECTION_FROM_NEEDED' },
    { reason: 'S_ELECTION_FROM_NOT_HERE' },
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    for (const c of cases) {
      const page = await settingsPage(lang, server([], { refuse: c }));
      try {
        await openRow(page, 'org-type');
        await choose(page.root, 'org-type-new', 's-corp');
        await pick(page, 'org-type-s-from-this');
        fillRowReason(page, 'org-type', 'Synthetic reason');
        await saveRow(page, 'org-type');
        await settle(2);
        await page.click('settings-send');
        await settle(6);
        const said = flat(page.one('settings-error'));
        t.equal(
          said,
          fillIn(m, `settings.orgType.refused.${c.reason}`, {
            thisYear: D(lang, THIS),
            nextYear: D(lang, NEXT),
            changedOn: D(lang, c.changedOn ?? ''),
          }),
          `${lang} ${c.reason}: ${said.slice(0, 70)}`
        );
        t.notOk(API_NAMES.test(said), `${lang} ${c.reason}: no code`);
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r155b 5: every new word in en, vi and pl, with the same placeholders', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    // ui r181: not the foundation's TYPE_CHANGED_THIS_YEAR_FOUNDATION;
    // ui r185: nor sElectionHeld (pinned in test 3).
    /^settings\.orgType\.(sElection(?!Held)|confirmSElection|heldWhySElection|refused\.(S_ELECTION|TYPE_CHANGED_THIS_YEAR$))/.test(
      k
    )
  );
  t.equal(keys.length, 14, 'fourteen words');
  // Product/UX r155b S4: both days name the fiscal year, in every language.
  const YEAR_WORD: Record<Lang, string> = {
    en: 'fiscal year',
    vi: 'năm tài chính',
    pl: 'roku obrotowego',
  };
  for (const lang of LANGS)
    for (const k of ['sElectionThisYear', 'sElectionNextYear'])
      t.ok(
        words(lang)[`settings.orgType.${k}`].includes(YEAR_WORD[lang]),
        `${lang} ${k}: says ${YEAR_WORD[lang]}`
      );
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const k of keys)
      t.ok(
        m[k] &&
          m[k] !== words('en')[k] &&
          holes(m[k]) === holes(words('en')[k]),
        `${lang} ${k}`
      );
  }
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
