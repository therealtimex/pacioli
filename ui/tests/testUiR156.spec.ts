import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { holdingsOn, percentOf, sCorpRefusal } from '../src/lib/sCorp';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r156 (issue 101 part 4a; lead brief ui-r156-scorp-settings-card.md),
 * on synthetic data only, with the API mocked: the S corporation card in
 * Settings.
 * 1. Who holds what on a day, read as the server reads it (last row in
 *    force per party, withdrawn rows skipped, a transfer counting from the
 *    day after the sale); the percentages.
 * 2. The card: the list on a chosen day, the changes latest first in the
 *    session's words, Withdraw only on the latest; signed in as anyone but
 *    the owner (a guard: only the owner opens Settings), no forms.
 * 3. Record an issue and a transfer: asked at the fields first, nothing
 *    sent; then the request and the notice.
 * 4. Withdraw with a reason.
 * 5. Every refusal in words by details.reason, en/vi/pl, no codes.
 * 6. The opening AAA (the first-year line) and the payroll codes.
 * 7. A held S election shows the card from its day.
 * 8. The list opens on the company's today, not the process's (HCM, LA).
 * 9. Every new word in en, vi and pl with the same placeholders.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const CODES =
  /[A-Z]{3,}_[A-Z_]{3,}|VALIDATION_ERROR|BUSINESS_RULE|NOT_FOUND|withdrawShareholding|sCorpOpeningAAA|shareholderPayrollCode/;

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
function signIn(
  lang: Lang,
  o: { owner?: boolean; zone?: string; type?: string } = {}
) {
  const s = ses();
  if (o.owner === false)
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'approver');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample S Corp (sample)',
      currency: 'USD',
      timeZone: o.zone ?? 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample S Corp (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: o.type ?? 's-corp',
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
const lower = (w: string) => `${w.charAt(0).toLowerCase()}${w.slice(1)}`;
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
/** A row's cells, each on its own. */
const cells = (n: TestNode) =>
  allNodes(n)
    .filter((x) => x.tag === 'td')
    .map(flat)
    .filter(Boolean)
    .join(' ');
/** Whether a form says `words` (a field's error). */
const says = (page: Any, form: string, words: string) =>
  flat(page.one(form)).includes(words);
async function change(n: TestNode | null | undefined) {
  for (const f of [n?.props.onChange].flat())
    if (typeof f === 'function') (f as (e: unknown) => void)({});
  await settle(2);
}
async function submit(page: Any, test: string) {
  for (const h of [page.one(test)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
/** ui r156b (Product/UX r156 S3-2): each form opens from its own button. */
async function opened(page: Any, form: 'record' | 'aaa' | 'code') {
  if (!page.one(`s-corp-open-${form}`))
    throw new Error(`no button for the ${form} form`);
  await page.click(`s-corp-open-${form}`);
  await settle(2);
}

const STANDARD = 'Standard Chart of Accounts';
const US_TYPES = [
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

type Row = {
  party: string;
  shares: number;
  effectiveFrom: string;
  kind: 'issued' | 'transferred' | 'correction';
  changeDate: string;
  approverId: string;
  reason: string;
  actionId: string;
  withdrawn?: boolean;
};
const dayAfter = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
/** Two shareholders: Jordan 100 from 01-01; 25 to Casey on 06-30. */
function startRows(): Row[] {
  const row = (o: Partial<Row>): Row => ({
    party: 'Jordan Sample',
    shares: 100,
    effectiveFrom: '2026-01-01',
    kind: 'issued',
    changeDate: '2026-01-01',
    approverId: 'Sample Owner',
    reason: 'Synthetic',
    actionId: 'APA-0001',
    ...o,
  });
  return [
    row({}),
    row({
      party: 'Jordan Sample',
      shares: 75,
      effectiveFrom: '2026-07-01',
      kind: 'transferred',
      changeDate: '2026-06-30',
      actionId: 'APA-0002',
    }),
    row({
      party: 'Casey Sample',
      shares: 25,
      effectiveFrom: '2026-07-01',
      kind: 'transferred',
      changeDate: '2026-06-30',
      actionId: 'APA-0002',
    }),
  ];
}
/** The server's changes in force, latest first (models/sCorp/shareholding.ts). */
function changesOf(rows: Row[]) {
  const by = new Map<string, Row[]>();
  for (const r of rows)
    if (!r.withdrawn) by.set(r.actionId, [...(by.get(r.actionId) ?? []), r]);
  const list = [...by].map(([change, rs]) => ({
    change,
    kind: rs[0].kind,
    changeDate: rs[0].changeDate,
    effectiveFrom: rs[0].effectiveFrom,
    parties: rs.map((x) => x.party),
    words: 'server words',
    withdrawable: false,
  }));
  list.sort(
    (a, b) =>
      b.effectiveFrom.localeCompare(a.effectiveFrom) ||
      b.change.localeCompare(a.change)
  );
  return list.map((c) => ({
    ...c,
    withdrawable: c.parties.every(
      (p) => list.find((x) => x.parties.includes(p)) === c
    ),
  }));
}

/**
 * The settings as tools r152b/r153 answer, with state: the rows, the stated
 * figures; `refuse` throws one refusal on the next write.
 */
/** ui r180: the company's parties for the suggestions, and what was asked. */
const COMPANY_PARTIES = ['Alex Sample', 'Customer Sample Co', 'Morgan Sample'];
const partyAsks: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function server(
  sent: Any[],
  o: {
    rows?: Row[];
    type?: string;
    zone?: string;
    held?: string;
    refuse?: { status: number; code: string; details: Any } | null;
  } = {}
) {
  const rows = o.rows ?? startRows();
  const aaa: Any[] = [];
  const codes: Any[] = [];
  let n = 10;
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: o.zone ?? 'America/Los_Angeles',
    timeZoneSource: 'set',
    organizationType: o.type ?? 's-corp',
    organizationTypes: US_TYPES,
    sElectionFrom: {
      thisFiscalYear: '2026-01-01',
      nextFiscalYear: '2027-01-01',
    },
    ...(o.held
      ? { organizationTypeChange: { value: 's-corp', effectiveFrom: o.held } }
      : {}),
    ...(rows.length || (o.type ?? 's-corp') === 's-corp'
      ? {
          shareholding: {
            asOf: '2026-12-10',
            shareholders: [],
            totalShares: 0,
            history: rows,
            changes: changesOf(rows),
          },
        }
      : {}),
    ...((o.type ?? 's-corp') === 's-corp' || aaa.length || codes.length
      ? { sCorpStatedFigures: { openingAAA: aaa, payrollCodes: codes } }
      : {}),
  });
  const api = {
    approvalSettings: async () => ({ settings: settings() }),
    // ui r180: the company's parties, as ?parties= gives them.
    partyNames: async (_tk: string, text: string) => {
      partyAsks.push(text);
      const want = text.trim().toLowerCase();
      return {
        settings: settings(),
        parties: {
          names: COMPANY_PARTIES.filter((n) => n.toLowerCase().includes(want)),
          truncated: false,
        },
      };
    },
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(r.status, r.code, 'server words', r.details);
      }
      const id = `APA-00${n++}`;
      const out: Any = { changed: true, actionId: id, settings: {} };
      if (body.shareholding) {
        const b = body.shareholding;
        const base = {
          kind: b.kind,
          changeDate: b.date,
          approverId: body.approverId,
          reason: body.reason,
          actionId: id,
        };
        const held = (p: string) =>
          holdingsOn(rows as Any, b.date).holders.find((h) => h.party === p)
            ?.shares ?? 0;
        if (b.kind === 'issued')
          rows.push({
            ...base,
            party: b.party,
            shares: held(b.party) + b.shares,
            effectiveFrom: b.date,
          });
        else
          rows.push(
            {
              ...base,
              party: b.from,
              shares: held(b.from) - b.shares,
              effectiveFrom: dayAfter(b.date),
            },
            {
              ...base,
              party: b.to,
              shares: held(b.to) + b.shares,
              effectiveFrom: dayAfter(b.date),
            }
          );
        rows.sort((a, c) => a.effectiveFrom.localeCompare(c.effectiveFrom));
        out.shareholdingRequest = { changed: true, actionId: id };
      }
      if (body.withdrawShareholding) {
        for (const r of rows)
          if (r.actionId === body.withdrawShareholding.change)
            r.withdrawn = true;
        out.withdrawShareholdingRequest = { changed: true, actionId: id };
      }
      if (body.sCorpOpeningAAA) {
        const start = `${body.sCorpOpeningAAA.fiscalYear}-01-01`;
        aaa.splice(0, aaa.length, {
          fiscalYearStart: start,
          amount: body.sCorpOpeningAAA.amount ?? '',
          approverId: body.approverId,
          actionId: id,
        });
        out.sCorpOpeningAAARequest = {
          changed: true,
          actionId: id,
          fiscalYearStart: start,
        };
      }
      if (body.shareholderPayrollCode) {
        codes.splice(0, codes.length, {
          party: body.shareholderPayrollCode.party,
          payrollCode: body.shareholderPayrollCode.payrollCode ?? '',
          approverId: body.approverId,
          actionId: id,
        });
        out.shareholderPayrollCodeRequest = { changed: true, actionId: id };
      }
      return out;
    },
  };
  return {
    rows,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
/**
 * task set5 (issue 147): the register (the shareholders, the changes, record
 * and withdraw, the payroll codes) is on the Shareholders page under Lists
 * now: the same reads and writes. The opening AAA stays in Settings.
 */
async function settingsPage(mocks: Any) {
  const page = await mountPage(path.join(pages, 'Shareholders.vue'), {
    route: '/shareholders',
    mocks,
  });
  await settle(6);
  return page;
}
async function aaaInSettings(mocks: Any) {
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks,
  });
  await settle(6);
  return page;
}
/** The company's today, as Intl reads it in `zone`. */
const todayIn = (zone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

test('ui r156 1: who holds what on a day, as the server reads it; the percentages', (t) => {
  const rows = startRows();
  const on = (d: string) =>
    holdingsOn(rows as Any, d).holders.map((h) => [
      h.party,
      h.shares,
      h.percent,
    ]);
  t.deepEqual(on('2025-12-31'), [], 'before the first issue: none');
  t.deepEqual(
    on('2026-06-30'),
    [['Jordan Sample', 100, '100.00']],
    'the day of the sale: the seller holds them'
  );
  t.deepEqual(
    on('2026-07-01'),
    [
      ['Casey Sample', 25, '25.00'],
      ['Jordan Sample', 75, '75.00'],
    ],
    'the day after: both, by name'
  );
  const withdrawn = startRows().map((r) =>
    r.actionId === 'APA-0002' ? { ...r, withdrawn: true } : r
  );
  t.deepEqual(
    holdingsOn(withdrawn as Any, '2026-12-31').holders.map((h) => h.shares),
    [100],
    'a withdrawn change no longer counts'
  );
  const out = startRows().concat({
    ...startRows()[2],
    shares: 0,
    effectiveFrom: '2026-09-01',
    kind: 'correction',
    actionId: 'APA-0003',
  });
  t.deepEqual(
    holdingsOn(out as Any, '2026-09-01').holders.map((h) => h.party),
    ['Jordan Sample'],
    'a count of 0: no longer a shareholder'
  );
  t.deepEqual(
    [percentOf(1, 3), percentOf(2, 3), percentOf(1, 8), percentOf(1, 200000)],
    ['33.33', '66.67', '12.50', '0.00'],
    'two decimals, half up'
  );
  t.end();
});

test('ui r156 2: the card: the list on a chosen day, the changes latest first in words, Withdraw only on the latest; not the owner: no forms (a guard)', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const { mocks } = server([]);
    const page = await settingsPage(mocks);
    try {
      t.ok(page.one('s-corp'), `${lang}: the card`);
      fill(page.one('s-corp-asof'), '2026-06-30');
      await settle(2);
      t.deepEqual(
        page.byTest('s-corp-holder').map(cells),
        [
          `Jordan Sample 100 ${fillIn(m, 'sCorp.shareholders.pct', {
            percent: '100',
          })}`,
        ],
        `${lang}: on 06-30, the seller alone`
      );
      fill(page.one('s-corp-asof'), '2026-07-01');
      await settle(2);
      t.equal(page.byTest('s-corp-holder').length, 2, `${lang}: on 07-01, two`);
      fill(page.one('s-corp-asof'), '2025-12-31');
      await settle(2);
      t.equal(
        flat(page.one('s-corp-none')),
        fillIn(m, 'sCorp.shareholders.none', { date: D(lang, '2025-12-31') }),
        `${lang}: none before`
      );
      const list = page.byTest('s-corp-change').map(flat);
      t.ok(
        list[0].startsWith(
          fillIn(m, 'sCorp.change.transferred', {
            date: D(lang, '2026-06-30'),
            from: 'Jordan Sample',
            to: 'Casey Sample',
            counts: D(lang, '2026-07-01'),
          })
        ) &&
          list[1].startsWith(
            fillIn(m, 'sCorp.change.issued', {
              date: D(lang, '2026-01-01'),
              party: 'Jordan Sample',
              shares: '100',
            })
          ),
        `${lang}: latest first, in words: ${list[0].slice(0, 60)}`
      );
      t.equal(
        page.byTest('s-corp-withdraw').length,
        1,
        `${lang}: Withdraw on the latest only`
      );
      t.notOk(
        CODES.test(flat(page.one('s-corp'))),
        `${lang}: no API names on the card`
      );
      t.deepEqual(
        [
          !!page.one('s-corp-open-record'),
          !!page.one('s-corp-open-aaa'),
          !!page.one('s-corp-open-code'),
          !!page.one('s-corp-record'),
          !!page.one('s-corp-aaa-form'),
          !!page.one('s-corp-code-form'),
        ],
        [true, false, true, false, false, false],
        `${lang}: the owner: each form behind its button, none open (r156b); the opening AAA is Settings’ (set5)`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en', { owner: false });
  const reader = await settingsPage(server([]).mocks);
  try {
    t.deepEqual(
      [
        !!reader.one('s-corp'),
        !!reader.one('s-corp-record'),
        !!reader.one('s-corp-aaa-form'),
        !!reader.one('s-corp-code-form'),
        reader.byTest('s-corp-withdraw').length,
        flat(reader.one('s-corp-owner-only')),
        ['record', 'aaa', 'code'].filter((f) => reader.one(`s-corp-open-${f}`)),
      ],
      [true, false, false, false, 0, words('en')['sCorp.ownerOnly'], []],
      'not the owner (a guard): no forms, no Withdraw'
    );
  } finally {
    reader.unmount();
  }
  t.end();
});

test('ui r156 3: record an issue and a transfer: the fields first, nothing sent; then the request and the notice', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const sent: Any[] = [];
    const { mocks } = server(sent);
    const page = await settingsPage(mocks);
    try {
      await opened(page, 'record');
      await submit(page, 's-corp-record');
      t.deepEqual(
        [
          says(page, 's-corp-record', m['sCorp.record.partyMissing']),
          says(page, 's-corp-record', m['sCorp.record.sharesBad']),
          says(page, 's-corp-record', m['decide.needReason']),
          sent.length,
        ],
        [true, true, true, 0],
        `${lang}: asked at the fields; nothing sent`
      );
      fill(page.one('s-corp-party'), 'Morgan Sample');
      fill(page.one('s-corp-shares'), '50');
      fill(page.one('s-corp-date'), '2026-08-01');
      fill(page.one('s-corp-reason'), 'Synthetic issue');
      await submit(page, 's-corp-record');
      t.deepEqual(
        sent[0]?.shareholding,
        {
          kind: 'issued',
          date: '2026-08-01',
          party: 'Morgan Sample',
          shares: 50,
        },
        `${lang}: the issue sent`
      );
      t.deepEqual(
        [sent[0]?.approverKind, sent[0]?.reason],
        ['human', 'Synthetic issue'],
        `${lang}: the owner's act, with its reason`
      );
      t.equal(
        flat(page.one('s-corp-notice')),
        fillIn(m, 'sCorp.saved.issued', {
          shares: '50',
          party: 'Morgan Sample',
          date: D(lang, '2026-08-01'),
          id: 'APA-0010',
        }),
        `${lang}: the notice`
      );
      t.notOk(
        page.one('s-corp-record'),
        `${lang}: saved: the form closes, the notice under its button`
      );
      await opened(page, 'record');
      await change(page.one('s-corp-kind-transferred'));
      fill(page.one('s-corp-from'), 'Morgan Sample');
      fill(page.one('s-corp-to'), 'Morgan Sample');
      fill(page.one('s-corp-shares'), '0');
      fill(page.one('s-corp-reason'), 'Synthetic sale');
      await submit(page, 's-corp-record');
      t.deepEqual(
        [
          says(page, 's-corp-record', m['sCorp.record.sameParty']),
          says(page, 's-corp-record', m['sCorp.record.sharesBad']),
          sent.length,
        ],
        [true, true, 1],
        `${lang}: to the same shareholder, 0 shares: asked, nothing sent`
      );
      fill(page.one('s-corp-to'), 'Casey Sample');
      fill(page.one('s-corp-shares'), '10');
      fill(page.one('s-corp-date'), '2026-09-30');
      await settle(2);
      t.equal(
        flat(page.one('s-corp-counts')),
        fillIn(m, 'sCorp.record.counts', {
          date: D(lang, '2026-09-30'),
          counts: D(lang, '2026-10-01'),
        }),
        `${lang}: the day it counts from, before sending`
      );
      await submit(page, 's-corp-record');
      t.deepEqual(
        sent[1]?.shareholding,
        {
          kind: 'transferred',
          date: '2026-09-30',
          from: 'Morgan Sample',
          to: 'Casey Sample',
          shares: 10,
        },
        `${lang}: the transfer sent`
      );
      t.equal(
        flat(page.one('s-corp-notice')),
        fillIn(m, 'sCorp.saved.transferred', {
          shares: '10',
          from: 'Morgan Sample',
          to: 'Casey Sample',
          date: D(lang, '2026-09-30'),
          counts: D(lang, '2026-10-01'),
          id: 'APA-0011',
        }),
        `${lang}: the transfer's notice`
      );
      fill(page.one('s-corp-asof'), '2026-10-01');
      await settle(2);
      t.deepEqual(
        page
          .byTest('s-corp-holder')
          .map((n) => cells(n).split(' ').slice(0, 3).join(' ')),
        ['Casey Sample 35', 'Jordan Sample 75', 'Morgan Sample 40'],
        `${lang}: the list read again after the write`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r156 4: withdraw the latest change, with a reason', async (t) => {
  const m = words('en');
  signIn('en');
  const sent: Any[] = [];
  const { mocks, rows } = server(sent);
  const page = await settingsPage(mocks);
  try {
    await page.click('s-corp-withdraw');
    await page.click('s-corp-withdraw-send');
    t.deepEqual(
      [!!page.one('s-corp-withdraw-form'), sent.length],
      [true, 0],
      'no reason: nothing sent'
    );
    fill(page.one('s-corp-withdraw-reason'), 'Synthetic: entered by mistake');
    await page.click('s-corp-withdraw-send');
    t.deepEqual(
      sent[0],
      {
        withdrawShareholding: { change: 'APA-0002' },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'Synthetic: entered by mistake',
      },
      'the latest change, by its id'
    );
    t.ok(
      flat(page.one('s-corp-notice')).startsWith(
        fillIn(m, 'sCorp.saved.withdrawn', {
          // r156 S4-2: lowercase after "Withdrawn:".
          change: lower(
            fillIn(m, 'sCorp.change.transferred', {
              date: '2026-06-30',
              from: 'Jordan Sample',
              to: 'Casey Sample',
              counts: '2026-07-01',
            })
          ),
          id: 'APA-0010',
        })
      ),
      `the notice says what was withdrawn: ${flat(page.one('s-corp-notice'))}`
    );
    t.ok(rows.filter((r) => r.withdrawn).length === 2, 'both rows marked');
    t.equal(page.byTest('s-corp-change').length, 1, 'one change left');
  } finally {
    page.unmount();
  }
  t.end();
});

const REFUSALS: {
  name: string;
  form: 'record' | 'aaa' | 'code' | 'withdraw';
  status: number;
  code: string;
  details: Any;
  key: string;
  params: (lang: Lang, m: Record<string, string>) => Record<string, string>;
}[] = [
  {
    name: 'NOT_AN_S_CORP (from a later day)',
    form: 'record',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: {
      reason: 'NOT_AN_S_CORP',
      organizationType: 'c-corp',
      day: '2026-08-01',
      sCorporationFrom: '2027-01-01',
    },
    key: 'sCorp.refused.notYet',
    params: (lang, m) => ({
      day: D(lang, '2026-08-01'),
      type: m['orgType.c-corp'],
      from: D(lang, '2027-01-01'),
    }),
  },
  {
    name: 'NOT_AN_S_CORP (never)',
    form: 'aaa',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: {
      reason: 'NOT_AN_S_CORP',
      organizationType: 'c-corp',
      day: '2026-01-01',
      sCorporationFrom: null,
    },
    key: 'sCorp.refused.notAnSCorp',
    params: (lang, m) => ({
      day: D(lang, '2026-01-01'),
      type: m['orgType.c-corp'],
    }),
  },
  {
    name: 'SHAREHOLDING_OUT_OF_ORDER (the buyer has a later change)',
    form: 'record',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: {
      reason: 'SHAREHOLDING_OUT_OF_ORDER',
      party: 'Casey Sample',
      laterFrom: '2026-07-01',
      withdrawFirst: ['APA-0002'],
    },
    key: 'sCorp.refused.outOfOrder',
    params: (lang, m) => ({
      party: 'Casey Sample',
      later: fillIn(m, 'sCorp.change.transferred', {
        date: D(lang, '2026-06-30'),
        from: 'Jordan Sample',
        to: 'Casey Sample',
        counts: D(lang, '2026-07-01'),
      }),
      date: D(lang, '2026-08-01'),
    }),
  },
  {
    name: 'SHARES_NOT_HELD',
    form: 'record',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: {
      reason: 'SHARES_NOT_HELD',
      party: 'Casey Sample',
      held: 25,
      shares: 50,
      date: '2026-08-01',
    },
    key: 'sCorp.refused.notHeld',
    params: (lang) => ({
      party: 'Casey Sample',
      held: '25',
      shares: '50',
      date: D(lang, '2026-08-01'),
    }),
  },
  {
    name: 'NOT_FOUND (no such party)',
    form: 'record',
    status: 404,
    code: 'NOT_FOUND',
    details: { field: 'shareholding.party' },
    key: 'sCorp.refused.noParty',
    params: () => ({ party: 'Morgan Sample' }),
  },
  {
    name: 'SHAREHOLDING_NOT_LATEST',
    form: 'withdraw',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: {
      reason: 'SHAREHOLDING_NOT_LATEST',
      change: 'APA-0002',
      withdrawFirst: ['APA-0002'],
    },
    key: 'sCorp.refused.notLatest',
    params: (lang, m) => ({
      later: fillIn(m, 'sCorp.change.transferred', {
        date: D(lang, '2026-06-30'),
        from: 'Jordan Sample',
        to: 'Casey Sample',
        counts: D(lang, '2026-07-01'),
      }),
    }),
  },
  {
    name: 'OPENING_AAA_BEFORE_THE_BOOKS',
    form: 'aaa',
    status: 400,
    code: 'VALIDATION_ERROR',
    details: {
      field: 'sCorpOpeningAAA.fiscalYear',
      reason: 'OPENING_AAA_BEFORE_THE_BOOKS',
      booksFrom: '2026-01-01',
    },
    key: 'sCorp.refused.aaaBeforeBooks',
    params: (lang) => ({
      year: '2025',
      books: D(lang, '2026-01-01'),
      first: '2026',
      previous: '2025',
    }),
  },
  {
    name: 'PAYROLL_CODE_TAKEN',
    form: 'code',
    status: 422,
    code: 'BUSINESS_RULE_VIOLATION',
    details: { reason: 'PAYROLL_CODE_TAKEN', party: 'Casey Sample' },
    key: 'sCorp.refused.codeTaken',
    params: () => ({ party: 'Casey Sample' }),
  },
];

test('ui r156 5: every refusal in the session’s words by details.reason, no codes', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const r of REFUSALS) {
      signIn(lang);
      const { mocks } = server([], {
        refuse: { status: r.status, code: r.code, details: r.details },
      });
      // task set5: the opening AAA is Settings'; the rest, the page's.
      const page = await (r.form === 'aaa' ? aaaInSettings : settingsPage)(
        mocks
      );
      try {
        let errTest = '';
        if (r.form === 'record') {
          await opened(page, 'record');
          fill(page.one('s-corp-party'), 'Morgan Sample');
          fill(page.one('s-corp-shares'), '50');
          fill(page.one('s-corp-date'), '2026-08-01');
          fill(page.one('s-corp-reason'), 'Synthetic');
          await submit(page, 's-corp-record');
          errTest = 's-corp-record-error';
        } else if (r.form === 'aaa') {
          await opened(page, 'aaa');
          fill(page.one('s-corp-aaa-year'), '2025');
          fill(page.one('s-corp-aaa-amount'), '0');
          fill(page.one('s-corp-aaa-reason'), 'Synthetic');
          await submit(page, 's-corp-aaa-form');
          errTest = 's-corp-aaa-error';
        } else if (r.form === 'code') {
          await opened(page, 'code');
          fill(page.one('s-corp-code-party'), 'Jordan Sample');
          fill(page.one('s-corp-code-code'), 'EMP-0007');
          fill(page.one('s-corp-code-reason'), 'Synthetic');
          await submit(page, 's-corp-code-form');
          errTest = 's-corp-code-error';
        } else {
          await page.click('s-corp-withdraw');
          fill(page.one('s-corp-withdraw-reason'), 'Synthetic');
          await page.click('s-corp-withdraw-send');
          errTest = 's-corp-withdraw-error';
        }
        const said = flat(page.one(errTest));
        t.equal(said, fillIn(m, r.key, r.params(lang, m)), `${lang} ${r.name}`);
        t.notOk(CODES.test(said), `${lang} ${r.name}: no code`);
      } finally {
        page.unmount();
      }
    }
  }
  // The lib alone: a refusal it doesn't know is left to the caller.
  t.equal(
    sCorpRefusal(
      new ApiError(400, 'VALIDATION_ERROR', 'x', { reason: 'SOMETHING_NEW' }),
      (k) => k,
      (d) => d,
      (v) => String(v),
      (id) => id,
      {}
    ),
    null,
    'an unknown reason: null (the server’s words then)'
  );
  t.end();
});

test('ui r156 6: the opening AAA (the first-year line, cleared with empty) and the payroll codes', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const sent: Any[] = [];
    const { mocks } = server(sent);
    // task set5: the opening AAA in Settings, the payroll codes on the page.
    let page = await aaaInSettings(mocks);
    try {
      await opened(page, 'aaa');
      t.equal(
        flat(page.one('s-corp-aaa-first')),
        fillIn(m, 'sCorp.aaa.first', { year: '2026' }),
        `${lang}: "if 2026 is the first year, state 0", the first year a shareholder counts in`
      );
      fill(page.one('s-corp-aaa-year'), '2027');
      await settle(2);
      t.ok(
        flat(page.one('s-corp-aaa-first')).includes('2027'),
        `${lang}: the line follows the year typed`
      );
      fill(page.one('s-corp-aaa-amount'), '12,500');
      fill(page.one('s-corp-aaa-reason'), 'Synthetic');
      await submit(page, 's-corp-aaa-form');
      t.equal(
        sent.length,
        0,
        `${lang}: "12,500" isn't dollars and cents: nothing sent`
      );
      fill(page.one('s-corp-aaa-amount'), '-300.50');
      await submit(page, 's-corp-aaa-form');
      t.deepEqual(
        sent[0]?.sCorpOpeningAAA,
        { fiscalYear: '2027', amount: '-300.50' },
        `${lang}: a negative AAA sent as typed`
      );
      // task sw2 (set5 follow-up 10): said by the row's value, and not
      // again in its body (one year stated, the row's value isn't capped).
      const stated = fillIn(m, 'sCorp.aaa.stated', {
        date: D(lang, '2027-01-01'),
        amount: '',
      })
        .trim()
        .slice(0, -1);
      const rowValue = page
        .byTest('setting-value')
        .map((n) => flat(n))
        .find((v) => v.startsWith(stated));
      t.ok(
        rowValue && !page.one('s-corp-aaa-stated'),
        `${lang}: stated, in the row's value only: ${rowValue}`
      );
      await opened(page, 'aaa');
      fill(page.one('s-corp-aaa-year'), '2027');
      fill(page.one('s-corp-aaa-reason'), 'Synthetic clear');
      await submit(page, 's-corp-aaa-form');
      t.deepEqual(
        sent[1]?.sCorpOpeningAAA,
        { fiscalYear: '2027', amount: null },
        `${lang}: empty clears it (null)`
      );
      t.equal(
        flat(page.one('s-corp-notice')),
        fillIn(m, 'sCorp.saved.aaaCleared', {
          date: D(lang, '2027-01-01'),
          id: 'APA-0011',
        }),
        `${lang}: cleared, in words`
      );
      page.unmount();
      page = await settingsPage(mocks);
      await opened(page, 'code');
      fill(page.one('s-corp-code-party'), 'Jordan Sample');
      fill(page.one('s-corp-code-code'), 'Jordan Sample');
      fill(page.one('s-corp-code-reason'), 'Synthetic');
      await submit(page, 's-corp-code-form');
      t.equal(
        sent.length,
        2,
        `${lang}: a name isn't a payroll code: nothing sent`
      );
      fill(page.one('s-corp-code-code'), 'EMP-0007');
      await submit(page, 's-corp-code-form');
      t.deepEqual(
        sent[2]?.shareholderPayrollCode,
        { party: 'Jordan Sample', payrollCode: 'EMP-0007' },
        `${lang}: the code sent`
      );
      t.equal(
        flat(page.one('s-corp-code-stated')),
        fillIn(m, 'sCorp.codes.stated', {
          party: 'Jordan Sample',
          code: 'EMP-0007',
        }),
        `${lang}: stated`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r156 7: a held S election shows the card from its day', async (t) => {
  const m = words('en');
  signIn('en', { type: 'c-corp' });
  const page = await settingsPage(
    server([], { rows: [], type: 'c-corp', held: '2027-01-01' }).mocks
  );
  try {
    t.ok(page.one('s-corp'), 'the register, before the election’s day');
    t.equal(
      flat(page.one('s-corp-none')),
      fillIn(m, 'sCorp.shareholders.none', { date: '2027-01-01' }),
      'the list opens on the election’s day'
    );
    await opened(page, 'record');
    t.equal(
      page.one('s-corp-date')?.props.value ??
        page.one('s-corp-date')?.props.modelValue,
      '2027-01-01',
      'a change is dated from it by default'
    );
  } finally {
    page.unmount();
  }
  // task set5: the opening AAA, in Settings.
  signIn('en', { type: 'c-corp' });
  const aaa = await aaaInSettings(
    server([], { rows: [], type: 'c-corp', held: '2027-01-01' }).mocks
  );
  try {
    await opened(aaa, 'aaa');
    t.equal(
      flat(aaa.one('s-corp-aaa-first')),
      fillIn(m, 'sCorp.aaa.first', { year: '2027' }),
      'the opening AAA starts on that year'
    );
  } finally {
    aaa.unmount();
  }
  signIn('en', { type: 'c-corp' });
  const none = await settingsPage(
    server([], { rows: [], type: 'c-corp' }).mocks
  );
  try {
    t.ok(
      !none.one('s-corp') && none.one('shareholders-not-s-corp'),
      'a C corporation with nothing held: no register, the page says why (set5)'
    );
  } finally {
    none.unmount();
  }
  t.end();
});

test('ui r156 8: the list opens on the company’s today, not the process’s', async (t) => {
  const m = words('en');
  for (const zone of ['Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
    signIn('en', { zone });
    // One issue counting from Ho Chi Minh's today: listed on that day only.
    const hcm = todayIn('Asia/Ho_Chi_Minh');
    const rows = [{ ...startRows()[0], effectiveFrom: hcm, changeDate: hcm }];
    const page = await settingsPage(server([], { rows, zone }).mocks);
    try {
      const today = todayIn(zone);
      t.equal(
        today >= hcm
          ? page.byTest('s-corp-holder').length
          : flat(page.one('s-corp-none')),
        today >= hcm
          ? 1
          : fillIn(m, 'sCorp.shareholders.none', { date: today }),
        `${zone} (process ${process.env.TZ ?? 'local'}): opens on ${today}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

/** Product/UX r156 S2: how a new shareholder becomes a party, in each language. */
const ASK_AGENT: Record<Lang, string> = {
  en: 'ask it to add them (with this exact name)',
  vi: 'hãy nhờ agent thêm họ (đúng tên này)',
  pl: 'poproś agenta o dodanie go (pod dokładnie tą nazwą)',
};

test('ui r156 10: a new shareholder: the help line and the “isn’t a party” refusal say to ask the agent (Product/UX S2)', async (t) => {
  for (const lang of LANGS) {
    signIn(lang);
    const { mocks } = server([], {
      refuse: {
        status: 404,
        code: 'NOT_FOUND',
        details: { field: 'shareholding.party' },
      },
    });
    const page = await settingsPage(mocks);
    try {
      await opened(page, 'record');
      const help = flat(page.one('s-corp-party-help'));
      t.ok(help.includes(ASK_AGENT[lang]), `${lang}: the help line: ${help}`);
      t.equal(
        page.one('s-corp-party')?.props['aria-describedby'],
        's-corp-party-help',
        `${lang}: the name field is described by it`
      );
      fill(page.one('s-corp-party'), 'Nobody Sample');
      fill(page.one('s-corp-shares'), '10');
      fill(page.one('s-corp-date'), '2026-08-01');
      fill(page.one('s-corp-reason'), 'Synthetic');
      await submit(page, 's-corp-record');
      const said = flat(page.one('s-corp-record-error'));
      t.ok(
        said.includes('Nobody Sample') && said.includes(ASK_AGENT[lang]),
        `${lang}: the refusal: ${said}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r156 9: every new word in en, vi and pl, with the same placeholders', (t) => {
  const keys = Object.keys(words('en')).filter((k) => k.startsWith('sCorp.'));
  // task set5: sCorp.title and sCorp.what retired (the card's Settings
  // title and intro; the page's own words are shareholders.*); task sw2:
  // the register's heading by its day (onDay, who).
  t.equal(
    keys.length,
    75,
    'seventy-five words (r156b: three buttons, Cancel; set5: two retired; sw2: two headings)'
  );
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const k of keys)
      t.ok(
        m[k] &&
          (m[k] !== words('en')[k] || k === 'sCorp.shareholders.pct') &&
          holes(m[k]) === holes(words('en')[k]),
        `${lang} ${k}`
      );
  }
  t.end();
});

/**
 * ui r156b: a document that records which ids are focused, and finds only
 * what the mounted page shows now (as testBooks131bPage's recordFocus).
 */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) =>
      at.page && at.page.one(id) ? { focus: () => calls.push(id) } : null,
  };
  return { calls, at, restore: () => void (g.document = saved) };
}
const inside = (outer: TestNode | null, test: string) =>
  outer ? allNodes(outer).some((n) => n.props['data-test'] === test) : false;

test('ui r156 11 (r156b, Product/UX r156 S3-1, S3-2): each form behind its button; Cancel gives focus back; a save closes the form and its notice shows under that button, focused', async (t) => {
  const m = words('en');
  signIn('en');
  const sent: Any[] = [];
  const { mocks } = server(sent);
  const focus = recordFocus();
  // task set5: the opening AAA in Settings, then the register's page.
  let page = await aaaInSettings(mocks);
  focus.at.page = page;
  try {
    await opened(page, 'aaa');
    t.deepEqual(
      [
        !!page.one('s-corp-aaa-form'),
        !!page.one('s-corp-open-aaa'),
        focus.calls.at(-1),
      ],
      [true, false, 's-corp-aaa-year'],
      'opened: the form in place of its button, focus on its first field'
    );
    await page.click('s-corp-aaa-cancel');
    await settle(2);
    t.deepEqual(
      [
        !!page.one('s-corp-aaa-form'),
        !!page.one('s-corp-open-aaa'),
        focus.calls.at(-1),
        sent.length,
      ],
      [false, true, 's-corp-open-aaa', 0],
      'Cancel: closed, nothing sent, focus back on its button'
    );
    await opened(page, 'aaa');
    fill(page.one('s-corp-aaa-amount'), '0');
    fill(page.one('s-corp-aaa-reason'), 'Synthetic');
    await submit(page, 's-corp-aaa-form');
    t.deepEqual(
      [
        sent.length,
        !!page.one('s-corp-aaa-form'),
        inside(page.one('s-corp-aaa'), 's-corp-notice'),
        page.byTest('s-corp-notice').length,
        page.one('s-corp-notice')?.props.tabindex,
        page.one('s-corp-notice')?.props.role,
        focus.calls.at(-1),
      ],
      [1, false, true, 1, '-1', 'status', 's-corp-notice'],
      'the opening AAA saved: the form closes; the notice under its button, focused'
    );
    page.unmount();
    page = await settingsPage(mocks);
    focus.at.page = page;
    await opened(page, 'code');
    fill(page.one('s-corp-code-party'), 'Jordan Sample');
    fill(page.one('s-corp-code-code'), 'EMP-0007');
    fill(page.one('s-corp-code-reason'), 'Synthetic');
    await submit(page, 's-corp-code-form');
    t.deepEqual(
      [
        inside(page.one('s-corp-codes'), 's-corp-notice'),
        inside(page.one('s-corp-aaa'), 's-corp-notice'),
        focus.calls.at(-1),
      ],
      [true, false, 's-corp-notice'],
      'a payroll code saved: its notice under the payroll codes'
    );
    await opened(page, 'record');
    t.equal(
      page.byTest('s-corp-notice').length,
      0,
      'opening another form clears it'
    );
    t.equal(
      focus.calls.at(-1),
      's-corp-kind-issued',
      'record: focus on the chosen kind'
    );
    fill(page.one('s-corp-party'), 'Morgan Sample');
    fill(page.one('s-corp-shares'), '5');
    fill(page.one('s-corp-date'), '2026-08-01');
    fill(page.one('s-corp-reason'), 'Synthetic');
    await submit(page, 's-corp-record');
    t.deepEqual(
      [
        inside(page.one('s-corp-record-part'), 's-corp-notice'),
        !!page.one('s-corp-record'),
        focus.calls.at(-1),
      ],
      [true, false, 's-corp-notice'],
      'a change recorded: its notice under its button'
    );
    await page.click('s-corp-withdraw');
    fill(page.one('s-corp-withdraw-reason'), 'Synthetic');
    await page.click('s-corp-withdraw-send');
    await settle(4);
    t.deepEqual(
      [
        inside(page.one('s-corp-record-part'), 's-corp-notice'),
        page.byTest('s-corp-notice').length,
        flat(page.one('s-corp-notice')).startsWith(
          fillIn(m, 'sCorp.saved.withdrawn', { change: '', id: '' }).split(
            ' '
          )[0]
        ),
        focus.calls.at(-1),
      ],
      [false, 1, true, 's-corp-notice'],
      'withdrawn: its notice under the changes, focused'
    );
  } finally {
    page.unmount();
    focus.restore();
  }
  t.end();
});

test('ui r156 11b (r156b, verifier-2 r120 S4-1): Cancel on the opening AAA and payroll code forms clears their refusal; reopened, the form asks afresh', async (t) => {
  const cases = [
    {
      form: 'aaa' as const,
      refuse: {
        status: 400,
        code: 'VALIDATION_ERROR',
        details: {
          field: 'sCorpOpeningAAA.fiscalYear',
          reason: 'OPENING_AAA_BEFORE_THE_BOOKS',
          booksFrom: '2026-01-01',
        },
      },
      fillIt: (page: Any) => {
        fill(page.one('s-corp-aaa-year'), '2025');
        fill(page.one('s-corp-aaa-amount'), '0');
        fill(page.one('s-corp-aaa-reason'), 'Synthetic');
      },
      submitTest: 's-corp-aaa-form',
    },
    {
      form: 'code' as const,
      refuse: {
        status: 422,
        code: 'BUSINESS_RULE_VIOLATION',
        details: { reason: 'PAYROLL_CODE_TAKEN', party: 'Casey Sample' },
      },
      fillIt: (page: Any) => {
        fill(page.one('s-corp-code-party'), 'Jordan Sample');
        fill(page.one('s-corp-code-code'), 'EMP-0007');
        fill(page.one('s-corp-code-reason'), 'Synthetic');
      },
      submitTest: 's-corp-code-form',
    },
  ];
  for (const c of cases) {
    signIn('en');
    // task set5: the opening AAA is Settings'; the payroll codes, the page's.
    const page = await (c.form === 'aaa' ? aaaInSettings : settingsPage)(
      server([], { refuse: c.refuse }).mocks
    );
    try {
      await opened(page, c.form);
      c.fillIt(page);
      await submit(page, c.submitTest);
      t.ok(
        page.one(`s-corp-${c.form}-error`),
        `${c.form}: refused, at its form`
      );
      await page.click(`s-corp-${c.form}-cancel`);
      await settle(2);
      await opened(page, c.form);
      t.notOk(
        page.one(`s-corp-${c.form}-error`),
        `${c.form}: Cancel cleared the refusal; reopened, no old refusal`
      );
      await submit(page, c.submitTest);
      t.notOk(
        page.one(`s-corp-${c.form}-error`),
        `${c.form}: the field messages start again too (nothing asked until sent)`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r156 12 (r156b, Product/UX r156 S4-3): the first-year line only for a year in the books (they begin with the fiscal year the company was set up in)', async (t) => {
  const m = words('en');
  const session = signIn('en');
  const page = await aaaInSettings(server([]).mocks);
  try {
    await opened(page, 'aaa');
    const line = () => [
      flat(page.one('s-corp-aaa-first')),
      page.one('s-corp-aaa-amount')?.props['aria-describedby'] ?? null,
    ];
    t.deepEqual(
      line(),
      [fillIn(m, 'sCorp.aaa.first', { year: '2026' }), 's-corp-aaa-first'],
      'the books begin in 2026: 2026 has the line'
    );
    fill(page.one('s-corp-aaa-year'), '2025');
    await settle(2);
    t.deepEqual(
      line(),
      ['', null],
      '2025, before the books: no line, nothing described'
    );
    fill(page.one('s-corp-aaa-year'), '2027');
    await settle(2);
    t.deepEqual(
      line(),
      [fillIn(m, 'sCorp.aaa.first', { year: '2027' }), 's-corp-aaa-first'],
      '2027: the line'
    );
    session.companyView = {
      ...(session.companyView as Any),
      fiscalYearStart: undefined,
    };
    fill(page.one('s-corp-aaa-year'), '2025');
    await settle(2);
    t.equal(
      line()[0],
      fillIn(m, 'sCorp.aaa.first', { year: '2025' }),
      'the books’ start unknown: the line, as before'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r156 13 (r156b, verifier-2 S4-1, Product/UX S4-1): Withdraw says the audit history keeps it; pl’s heading is not its button', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    t.notOk(
      /marked|đánh dấu|oznaczon/i.test(m['sCorp.changes.withdrawWhat']),
      `${lang}: no "marked withdrawn" (withdrawn changes aren't listed)`
    );
    t.notEqual(
      m['sCorp.record.title'],
      m['sCorp.record.save'],
      `${lang}: the form's heading and its save button differ`
    );
  }
  t.equal(
    words('pl')['sCorp.record.title'],
    'Nowa zmiana',
    'pl: "Nowa zmiana"'
  );
  signIn('pl');
  const page = await settingsPage(server([]).mocks);
  try {
    await opened(page, 'record');
    t.ok(
      flat(page.one('s-corp-record')).startsWith('Nowa zmiana'),
      'pl: the open form is headed "Nowa zmiana"'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r180 1 (Product/UX r156 S3-3): the shareholder fields suggest the company’s parties as the owner types, after a pause; the card’s own names first; a late answer dropped', async (t) => {
  const { mergeNames, partySuggester, PARTY_SUGGEST_WAIT_MS } = await import(
    '../src/lib/partySuggest'
  );
  t.deepEqual(
    mergeNames(
      ['Morgan Sample', 'Jo Sample'],
      ['Alex Sample', 'Morgan Sample', '']
    ),
    ['Morgan Sample', 'Jo Sample', 'Alex Sample'],
    'own first, each once, no empty'
  );
  // a late answer for older text is dropped
  const answers: Record<string, () => void> = {};
  const s = partySuggester(
    (text) =>
      new Promise<string[]>((resolve) => {
        answers[text] = () => resolve([`for ${text}`]);
      }),
    0
  );
  s.ask('a');
  await sleep(5);
  s.ask('al');
  await sleep(5);
  answers.al();
  await sleep(1);
  answers.a();
  await sleep(1);
  t.deepEqual(
    s.names.value,
    ['for al'],
    'the older answer, arriving last, dropped'
  );
  s.ask('x');
  s.stop();
  await sleep(5);
  t.notOk('x' in answers, 'stopped: nothing read');
  const inFlight = partySuggester(
    (text) =>
      new Promise<string[]>((resolve) => {
        answers[`late ${text}`] = () => resolve([`for ${text}`]);
      }),
    0
  );
  inFlight.ask('m');
  await sleep(5);
  inFlight.stop();
  answers['late m']();
  await sleep(1);
  t.deepEqual(
    inFlight.names.value,
    [],
    'stopped while a read is out (the card closed): its answer is dropped'
  );
  const failing = partySuggester(async () => {
    throw new Error('offline');
  }, 0);
  failing.ask('a');
  await sleep(5);
  t.deepEqual(failing.names.value, [], 'a failed read: no suggestions');

  signIn('en');
  partyAsks.length = 0;
  const { mocks } = server([]);
  const page = await settingsPage(mocks);
  try {
    await opened(page, 'record');
    fill(page.one('s-corp-party'), 'Sam');
    fill(page.one('s-corp-party'), 'Samp');
    t.deepEqual(partyAsks, [], 'nothing asked before the pause');
    await sleep(PARTY_SUGGEST_WAIT_MS + 60);
    await settle(4);
    const options = allNodes(page.root)
      .filter((n) => n.tag === 'datalist' && n.props.id === 's-corp-parties')
      .flatMap((d) => allNodes(d).filter((n) => n.tag === 'option'))
      .map((n) => n.props.value);
    t.deepEqual(partyAsks, ['Samp'], 'one read, for the text after the pause');
    t.ok(
      ['Alex Sample', 'Customer Sample Co'].every((n) => options.includes(n)),
      'parties the card never named are offered'
    );
    t.ok(
      options.indexOf('Alex Sample') > 0 &&
        options.indexOf('Alex Sample') > options.indexOf(options[0]),
      'after the card’s own names'
    );
    t.equal(new Set(options).size, options.length, 'each once');
  } finally {
    page.unmount();
  }
  t.end();
});

test('set3 P3b 6 (G3 S10e item 6): a transfer recorded today counts from tomorrow; once saved, the list shows that day, not the old one', async (t) => {
  for (const lang of LANGS) {
    signIn(lang);
    const zone = 'America/Los_Angeles';
    const today = todayIn(zone);
    const sent: Any[] = [];
    const page = await settingsPage(server(sent, { zone }).mocks);
    try {
      const listed = () =>
        page
          .byTest('s-corp-holder')
          .map((n) => cells(n).split(' ').slice(0, 3).join(' '));
      const before = listed();
      await opened(page, 'record');
      await change(page.one('s-corp-kind-transferred'));
      fill(page.one('s-corp-from'), 'Jordan Sample');
      fill(page.one('s-corp-to'), 'Casey Sample');
      fill(page.one('s-corp-shares'), '5');
      fill(page.one('s-corp-date'), today);
      fill(page.one('s-corp-reason'), 'Synthetic sale today');
      await submit(page, 's-corp-record');
      await settle(4);
      t.equal(sent.length, 1, `${lang}: sent`);
      t.equal(
        page.one('s-corp-asof')?.props.value,
        dayAfter(today),
        `${lang}: the list moves to the day the transfer counts from`
      );
      t.deepEqual(
        [before, listed()],
        [
          ['Casey Sample 25', 'Jordan Sample 75'],
          ['Casey Sample 30', 'Jordan Sample 70'],
        ],
        `${lang}: and shows the change without a reload`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
