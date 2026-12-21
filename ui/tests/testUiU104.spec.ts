/**
 * task u104 (issue 104 P6; Product/UX PRODUCTUX-1), on synthetic data
 * only, with the API mocked:
 * 1. The words from the figures: a schedule's periods (a unit's latest run
 *    counts), the late-fee rule (W8) in each language, the invoices that
 *    still bill a withdrawn owner (h104 S4-2).
 * 2. Assessments: running schedules first, what's due first in its card,
 *    the latest 12 periods then "Show all", the skipped unit's way
 *    forward; the agent drafts (no button drafts); a viewer gets the facts.
 * 3. Delinquent units: the server's order, no "Not due" column, "—" for
 *    none, the totals in a tfoot, each unit to its ledger, the rule and
 *    the owner's link to it; a viewer gets the facts; nothing overdue.
 * 4. Settings, Association: the late-fee rule, a change row (task set3
 *    P3): checked at its fields, sent with the reason, cleared by its
 *    "no late fee" choice, the note first; no 4200 item.
 * 5. The unit ledger's warning, its invoices linked, one and several.
 * 6. The nav, the routes and the words in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { ApiError } from '../src/lib/api';
import { formatDay, translate, translateCount } from '../src/lib/i18n';
import { formatAmount, formatNumber } from '../src/lib/money';
import type { Lang } from '../src/lib/i18n';
import {
  dueWork,
  lateFeeWords,
  nextPeriod,
  periodName,
  periodSummaries,
  scheduleEnded,
  withdrawnStillBilled,
} from '../src/lib/association';
import type {
  AssessmentScheduleView,
  DelinquentUnitsAnswer,
  UnitLedgerAnswer,
} from '../src/lib/association';
import { GROUPS } from '../src/lib/nav';
import { viewerMayOpen } from '../src/lib/credentials';
import en from '../src/locales/en';
import vi from '../src/locales/vi';
import pl from '../src/locales/pl';
import { allNodes, mountPage, settle, textOf } from './sfc';
import {
  fillRowReason,
  openRow,
  rowHasChange,
  rowOpen,
  saveRow,
} from './settingsRowDriver';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: Any) => (n ? textOf(n).replace(/\s+/g, ' ').trim() : '');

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
function as(lang: Lang, role: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  s.signIn(
    TOKEN,
    role === 'owner' ? 'Sample Owner' : 'Sample Viewer',
    role === 'owner' ? 'approver' : 'viewer'
  );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample HOA (sample)',
      currency: 'USD',
      timeZone: 'America/New_York',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample HOA (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'hoa',
      reportingPack: 'us-hoa',
      accounts: [],
      taxTemplates: [],
    },
  });
  return s.session;
}
const T = (lang: Lang) => (k: string, p?: Any) => translate(lang, k, p);
/** An amount as the page shows it (USD, 2 decimals). */
const M = (lang: Lang) => (v: string) => formatAmount(v, 2, lang, {});
const TN = (lang: Lang) => (k: string, n: number, p?: Any) =>
  translateCount(lang, k, n, p);

function choose(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no select');
  for (const f of [n.props.onChange].flat())
    if (typeof f === 'function') f({ target: { value } });
}
function fill(n: TestNode | null | undefined, value: string) {
  if (!n) throw new Error('no field');
  const h = n.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
const pick = (n: TestNode | null | undefined) =>
  (n?.props.onChange as (() => void) | undefined)?.();
async function click(n: TestNode | null | undefined) {
  if (!n) throw new Error('no button');
  for (const f of [n.props.onClick].flat())
    if (typeof f === 'function') await f({ preventDefault() {} });
  await settle(8);
}
async function submit(page: Any, id: string) {
  for (const h of [page.one(id)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
const errorAt = (page: Any, field: string) =>
  flat(
    page.byTest('field-error').find((n: Any) => n.props['data-field'] === field)
  );
const mocksWith = (
  view: (name: string, params: Any) => Any,
  extra: Any = {}
) => ({
  'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      view: async (_tk: string, name: string, params: Any) =>
        view(name, params ?? {}),
      ...extra,
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});
/** A router link's address, as rendered. */
const linkTo = (n: Any) => n?.props?.href;

/* ---------------- Synthetic answers ---------------- */

const run = (
  period: string,
  unit: string | null,
  outcome: 'drafted' | 'skipped',
  status: Any = null,
  code: string | null = null
) => ({
  period,
  unit,
  outcome,
  code,
  document: outcome === 'drafted' ? `SINV-${period}-${unit ?? ''}` : null,
  reason: null,
  by: null,
  at: null,
  status,
});
const months = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const m = from + i;
    const y = 2025 + Math.floor((m - 1) / 12);
    return `${y}-${String(((m - 1) % 12) + 1).padStart(2, '0')}-01`;
  });
/** 2025-05 to 2026-04 posted (12), then May 2026: mixed. */
const DUES_RUNS = [
  ...months(5, 12).flatMap((p) => [
    run(p, 'Unit 1', 'drafted', 'posted'),
    run(p, 'Unit 2', 'drafted', 'posted'),
  ]),
  run('2026-05-01', 'Unit 1', 'drafted', 'posted'),
  run('2026-05-01', 'Unit 2', 'drafted', 'draft'),
  run('2026-05-01', 'Unit 3', 'skipped', null, 'SHARE_MISSING'),
  run('2026-05-01', 'Unit 3', 'drafted', 'discarded'),
  run('2026-05-01', 'Unit 12', 'skipped', null, 'UNIT_NO_OWNER'),
];
const sched = (over: Partial<AssessmentScheduleView>): AssessmentScheduleView =>
  ({
    name: 'Dues 2026',
    item: 'Monthly dues',
    special: false,
    basis: 'equal',
    perUnit: '250.00',
    periodTotal: null,
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2025-05-01',
    endDate: null,
    dueDays: 15,
    summary: 'Assessments: …',
    nextDue: '2026-06-01',
    dueAsOf: ['2026-06-01'],
    agentId: null,
    runs: DUES_RUNS,
    ...over,
  } as AssessmentScheduleView);
const ROOF = sched({
  name: 'Roof 2025',
  item: 'Roof levy',
  special: true,
  basis: 'share',
  perUnit: null,
  periodTotal: '3000.00',
  frequency: 'quarterly',
  dayOfMonth: -1,
  startDate: '2025-01-31',
  endDate: '2025-12-31',
  dueDays: 0,
  nextDue: null,
  dueAsOf: [],
  runs: [run('2025-10-31', null, 'skipped', null, 'PERIOD_LOCKED')],
});
const SCHEDULES = (list: AssessmentScheduleView[]) => ({
  assessmentSchedules: { asOf: '2026-06-05', schedules: list },
});

const B = (o: Partial<Record<string, string>> = {}) => ({
  notDue: '0.00',
  '1-30': '0.00',
  '31-60': '0.00',
  '61-90': '0.00',
  over90: '0.00',
  ...o,
});
const RULE = {
  graceDays: 15,
  amount: '25.00',
  percent: '10',
  minimumOverdue: null,
  item: 'Late fee',
  words: 'Late fee: 25.00, or 10% … (server English, never shown)',
};
const DELINQ = (
  over: Partial<DelinquentUnitsAnswer> = {}
): DelinquentUnitsAnswer =>
  ({
    title: 'Delinquent units',
    asOf: '2026-06-30',
    count: 2,
    units: [
      {
        unit: 'Unit 7',
        unitOwners: ['Sample Owner A', 'Sample Owner B'],
        unitOwnerNow: 'Sample Owner B',
        buckets: B({ notDue: '250.00', over90: '250.00', '1-30': '250.00' }),
        onAccount: '0.00',
        overdue: '500.00',
        total: '750.00',
        oldestOverdue: '2026-02-01',
        lastPaid: null,
        lateFeesCharged: '25.00',
        words: 'server English',
      },
      {
        unit: 'Unit 101',
        unitOwners: ['Sample Owner C'],
        unitOwnerNow: 'Sample Owner C',
        buckets: B({ '31-60': '250.00' }),
        onAccount: '0.00',
        overdue: '250.00',
        total: '250.00',
        oldestOverdue: '2026-05-01',
        lastPaid: '2026-04-15',
        lateFeesCharged: '0.00',
        words: 'server English',
      },
    ],
    totals: {
      buckets: B({
        notDue: '250.00',
        '1-30': '250.00',
        '31-60': '250.00',
        over90: '250.00',
      }),
      onAccount: '0.00',
      overdue: '750.00',
      total: '1000.00',
    },
    allUnitsTotal: '1000.00',
    lateFeeRule: RULE,
    lateFeeNote: 'server note',
    ...over,
  } as DelinquentUnitsAnswer);

const ln = (
  invoice: string,
  date: string,
  unitOwner: string,
  billed: string,
  returnAgainst: string | null = null
) => ({
  invoice,
  date,
  unitOwner,
  unitOwnerFrom: null,
  unitOwnerUntil: null,
  returnAgainst,
  billed,
  paid: '0.00',
  outstanding: billed,
});
const HISTORY = [
  { party: 'Sample Owner A', fromDate: '2026-01-01', withdrawn: false },
  { party: 'Dana Wu (sample)', fromDate: '2026-05-01', withdrawn: true },
];
const LINES = [
  ln('SINV-1001', '2026-04-01', 'Sample Owner A', '300.00'),
  ln('SINV-1002', '2026-04-15', 'Dana Wu (sample)', '300.00'),
  ln('SINV-1003', '2026-05-01', 'Dana Wu (sample)', '300.00'),
  ln('SINV-1004', '2026-06-01', 'Dana Wu (sample)', '300.00'),
  ln('SINV-1005', '2026-06-10', 'Dana Wu (sample)', '-100.00', 'SINV-1004'),
  ln('SINV-1006', '2026-07-01', 'Dana Wu (sample)', '300.00'),
  ln('SINV-1007', '2026-07-05', 'Dana Wu (sample)', '-300.00', 'SINV-1006'),
  ln('SINV-1008', '2026-07-01', 'Sample Owner A', '300.00'),
];

/* ---------------- 1. The words ---------------- */

test('u104 1: periods from the runs; the rule in words; a withdrawn owner still billed', (t) => {
  const ps = periodSummaries(DUES_RUNS as Any);
  t.equal(ps.length, 13, 'one line per period');
  t.deepEqual(
    ps[0],
    {
      period: '2026-05-01',
      posted: 1,
      waiting: 1,
      discarded: 1,
      cancelled: 0,
      skipped: [{ unit: 'Unit 12', code: 'UNIT_NO_OWNER' }],
      whole: null,
    },
    'newest first; Unit 3 skipped, then drafted: counted by its latest run'
  );
  t.deepEqual(
    periodSummaries(ROOF.runs as Any)[0],
    {
      period: '2025-10-31',
      posted: 0,
      waiting: 0,
      discarded: 0,
      cancelled: 0,
      skipped: [],
      whole: 'PERIOD_LOCKED',
    },
    'a whole period skipped'
  );
  t.equal(
    periodSummaries([
      run('2026-01-01', null, 'skipped', null, 'NO_ACTIVE_UNITS'),
      run('2026-01-01', 'Unit 1', 'drafted', 'posted'),
    ] as Any)[0].whole,
    null,
    'a whole-period skip drafted later is no longer said'
  );
  t.deepEqual(
    [scheduleEnded(ROOF, '2026-06-05'), scheduleEnded(sched({}), '2026-06-05')],
    [true, false],
    'Roof 2025 has ended; Dues 2026 runs'
  );
  // Product/UX PRODUCTUX-2 S2-1: as periodWork, a drafted period with a
  // unit skipped isn't "not drafted".
  const split = dueWork(
    sched({
      dueAsOf: ['2026-04-01', '2026-05-01', '2026-06-01'],
      runs: [
        ...DUES_RUNS,
        run('2026-04-01', 'Unit 1', 'drafted', 'posted'),
        run('2026-04-01', 'Unit 12', 'skipped', null, 'UNIT_NO_OWNER'),
        run('2026-06-01', 'Unit 1', 'drafted', 'posted'),
        run('2026-06-01', null, 'skipped', null, 'PERIOD_LOCKED'),
      ],
    })
  );
  t.deepEqual(
    split,
    {
      notDrafted: ['2026-06-01'],
      skipped: [
        {
          unit: 'Unit 12',
          code: 'UNIT_NO_OWNER',
          periods: ['2026-04-01', '2026-05-01'],
        },
      ],
    },
    'skipped units by unit, their periods; a whole skip last is not drafted'
  );
  t.deepEqual(
    dueWork(sched({ dueAsOf: ['2026-07-01'], runs: [] })),
    { notDrafted: ['2026-07-01'], skipped: [] },
    'no run: not drafted'
  );
  const roofLeft = sched({
    ...ROOF,
    dueAsOf: ['2025-10-31'],
    nextDue: '2025-10-31',
    runs: [
      run('2025-10-31', 'Unit 1', 'drafted', 'posted'),
      run('2025-10-31', 'Unit 2', 'skipped', null, 'UNIT_NO_OWNER'),
    ],
  });
  t.deepEqual(
    [scheduleEnded(roofLeft, '2026-06-05'), nextPeriod(roofLeft)],
    [true, null],
    'past its end with only a skipped unit left: ended, no "next period"'
  );
  t.deepEqual(
    [
      scheduleEnded({ ...roofLeft, runs: [] }, '2026-06-05'),
      nextPeriod(sched({ dueAsOf: [], nextDue: '2026-07-01' })),
    ],
    [false, '2026-07-01'],
    'a period not drafted keeps it running; the next period when none is due'
  );

  const money = (v: string) => v;
  for (const lang of LANGS) {
    const tt = T(lang);
    const tn = TN(lang);
    const words = lateFeeWords(RULE, tt, tn, money);
    t.equal(
      words,
      tt('lateFee.rule.both', {
        amount: '25.00',
        percent: '10',
        grace: tn('lateFee.grace', 15),
        min: '',
      }),
      `${lang}: amount and percent, 15 days`
    );
    t.ok(!words.includes('{') && words.includes('25.00'), `${lang}: filled`);
    t.equal(
      lateFeeWords(
        { ...RULE, amount: null, graceDays: 0, minimumOverdue: '50.00' },
        tt,
        tn,
        money
      ),
      tt('lateFee.rule.percent', {
        percent: '10',
        grace: tt('lateFee.graceNone'),
        min: tt('lateFee.min', { minimum: '50.00' }),
      }),
      `${lang}: percent only, no grace, a minimum`
    );
    t.equal(
      lateFeeWords({ ...RULE, percent: null, graceDays: 1 }, tt, tn, money),
      tt('lateFee.rule.amount', {
        amount: '25.00',
        grace: tn('lateFee.grace', 1),
        min: '',
      }),
      `${lang}: a flat fee, one day`
    );
  }
  t.equal(
    lateFeeWords(RULE, T('en'), TN('en'), money),
    'Late fee: 25.00, or 10% of the overdue assessment if more, charged once per assessment unpaid 15 days after its due date.',
    'en: W8, as written'
  );
  // task w1212 (u104 follow-up): the percent in the language's number
  // format, as the amount is.
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map(
      (lang) =>
        lateFeeWords(
          { ...RULE, amount: null, percent: '1.5' },
          T(lang),
          TN(lang),
          money,
          (v) => formatNumber(v, lang)
        ).match(/1[.,]5%/)?.[0]
    ),
    ['1.5%', '1,5%', '1,5%'],
    'the percent: 1.5% in en, 1,5% in vi and pl'
  );

  t.deepEqual(
    withdrawnStillBilled(LINES as Any, HISTORY),
    [{ party: 'Dana Wu (sample)', invoices: ['SINV-1003', 'SINV-1004'] }],
    'from the change’s date (not SINV-1002); credited in part stays (1004); in full goes (1006)'
  );
  t.deepEqual(
    withdrawnStillBilled(LINES as Any, [
      ...HISTORY,
      { party: 'Dana Wu (sample)', fromDate: '2026-06-01', withdrawn: false },
    ]),
    [{ party: 'Dana Wu (sample)', invoices: ['SINV-1003'] }],
    'an invoice on a day the party owns the unit anyway isn’t wrong'
  );
  t.deepEqual(
    withdrawnStillBilled(LINES as Any, HISTORY.slice(0, 1)),
    [],
    'no withdrawn change: nothing'
  );
  t.end();
});

/* ---------------- 2. Assessments ---------------- */

test('u104 2: Assessments: running first, due first, 12 then all, skips with a way forward; no drafting', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    as(lang);
    const asked: Any[] = [];
    const page = await mountPage(path.join(pages, 'Assessments.vue'), {
      route: '/assessments',
      mocks: mocksWith((name, params) => {
        asked.push([name, params]);
        return SCHEDULES([ROOF, sched({})]);
      }),
    });
    try {
      await settle(8);
      t.equal(asked[0]?.[0], 'assessment-schedules', `${lang}: the view read`);
      t.ok(/^\d{4}-\d{2}-\d{2}$/.test(asked[0]?.[1]?.asOf), `${lang}: asOf`);
      t.equal(
        page.text('assessments-ask'),
        tt('assess.howToAsk'),
        `${lang}: how to ask the agent`
      );
      const cards = page.byTest('assessment-schedule');
      t.deepEqual(
        cards.map((c: Any) => [
          c.props['data-schedule'],
          c.props['data-ended'] ?? null,
        ]),
        [
          ['Dues 2026', null],
          ['Roof 2025', 'true'],
        ],
        `${lang}: running first, the ended one after`
      );
      t.deepEqual(
        page.byTest('assessment-special').length,
        1,
        `${lang}: only the special assessment has a badge`
      );
      t.equal(
        page.text('assessment-due'),
        tt('assess.dueNotDrafted', {
          periods: periodName('2026-06-01', lang),
        }),
        `${lang}: what's due, said, first`
      );
      t.equal(
        page.byTest('assessment-next').length,
        0,
        `${lang}: no "next" while a period is due, nor for the ended one`
      );
      const dues = cards[0];
      const terms = allNodes(dues).filter((n: Any) => n.props['data-term']);
      t.deepEqual(
        terms.map((n: Any) => flat(n)),
        [
          tt('assess.basis.equal.monthly', { amount: M(lang)('250.00') }),
          tt('assess.billed.day', { day: 1 }),
          TN(lang)('assess.dueDays', 15),
          tt('assess.runs.from', { from: formatDay(lang, '2025-05-01') }),
          'Monthly dues',
        ],
        `${lang}: the terms, field by field`
      );
      const roofTerms = allNodes(cards[1])
        .filter((n: Any) => n.props['data-term'])
        .map((n: Any) => flat(n));
      t.deepEqual(
        [roofTerms[0], roofTerms[1], roofTerms[2]],
        [
          tt('assess.basis.share.quarterly', { amount: M(lang)('3000.00') }),
          tt('assess.billed.last'),
          tt('assess.dueSameDay'),
        ],
        `${lang}: split by share, the last day, due the day billed`
      );
      const lines = () =>
        allNodes(dues).filter(
          (n: Any) => n.props['data-test'] === 'assessment-period'
        );
      t.equal(lines().length, 12, `${lang}: the latest 12`);
      t.equal(
        lines()[0].props['data-period'],
        '2026-05-01',
        `${lang}: newest first`
      );
      const may = lines()[0];
      const waiting = allNodes(may).find(
        (n: Any) => n.props['data-part'] === 'waiting'
      );
      t.deepEqual(
        [flat(waiting), linkTo(waiting)],
        [tt('assess.part.waiting', { n: 1 }), '/approvals'],
        `${lang}: waiting for approval, to Approvals`
      );
      const skipped = allNodes(may).filter(
        (n: Any) => n.props['data-test'] === 'assessment-skipped-unit'
      );
      t.deepEqual(
        skipped.map((n: Any) => [flat(n), linkTo(n)]),
        [
          [
            tt('assess.skip.unit', {
              unit: 'Unit 12',
              why: tt('assess.skip.code.UNIT_NO_OWNER'),
            }),
            '/units/Unit%2012',
          ],
        ],
        `${lang}: the skipped unit, to its ledger (S3-2)`
      );
      t.ok(
        flat(may).includes(tt('assess.skip.code.UNIT_NO_OWNER')),
        `${lang}: and why`
      );
      t.equal(
        page.byTest('assessment-skip-next').length,
        2,
        `${lang}: the way forward, on May and the locked quarter`
      );
      const roofLine = allNodes(cards[1]).find(
        (n: Any) => n.props['data-test'] === 'assessment-period'
      );
      t.ok(
        flat(roofLine).includes(
          tt('assess.skip.whole', {
            why: tt('assess.skip.code.PERIOD_LOCKED'),
          })
        ),
        `${lang}: a whole period skipped, and why`
      );
      const more = page.one('assessment-show-all')!;
      t.deepEqual(
        [flat(more), more.props['aria-expanded']],
        [tt('assess.showAll', { count: 13 }), 'false'],
        `${lang}: Show all, collapsed`
      );
      await click(more);
      t.deepEqual(
        [
          lines().length,
          page.one('assessment-show-all')!.props['aria-expanded'],
        ],
        [13, 'true'],
        `${lang}: all 13, expanded`
      );
      const clickable = allNodes(page.root).filter(
        (n: Any) => typeof n.props.onClick === 'function' && n.tag === 'button'
      );
      // Task ga6 (G3 List template): the header's Refresh re-reads.
      t.deepEqual(
        clickable.map((n: Any) => n.props['data-test']),
        ['refresh', 'assessment-show-all'],
        `${lang}: no button drafts: only Refresh and Show all`
      );
    } finally {
      page.unmount();
    }
  }

  // A viewer: the facts only (S3-1); none yet.
  for (const lang of LANGS) {
    const tt = T(lang);
    as(lang, 'viewer');
    const page = await mountPage(path.join(pages, 'Assessments.vue'), {
      route: '/assessments',
      mocks: mocksWith(() => SCHEDULES([sched({})])),
    });
    try {
      await settle(8);
      const may = page.byTest('assessment-period')[0];
      t.deepEqual(
        [
          page.byTest('assessments-ask').length,
          page.byTest('assessment-skip-next').length,
          linkTo(
            allNodes(may).find((n: Any) => n.props['data-part'] === 'waiting')
          ) ?? null,
          flat(page.root).includes(tt('assess.introViewer')),
          flat(page.root).includes(tt('assess.intro')),
        ],
        [0, 0, null, true, false],
        `${lang}: a viewer: no ask, no next step, no link to approve`
      );
    } finally {
      page.unmount();
    }
    for (const role of ['owner', 'viewer'] as const) {
      as(lang, role);
      const none = await mountPage(path.join(pages, 'Assessments.vue'), {
        route: '/assessments',
        mocks: mocksWith(() => SCHEDULES([])),
      });
      try {
        await settle(8);
        t.deepEqual(
          [
            none.text('assessments-none'),
            none.byTest('assessments-ask').length,
          ],
          [tt(role === 'owner' ? 'assess.none' : 'assess.noneViewer'), 0],
          `${lang} ${role}: no schedule: the EmptyState only`
        );
      } finally {
        none.unmount();
      }
    }
  }
  t.end();
});

test('u104 2b: Assessments: a unit skipped in drafted periods is said at the top, with its periods, not as "not drafted" (Product/UX PRODUCTUX-2 S2-1)', async (t) => {
  const left = sched({
    dueAsOf: ['2026-04-01', '2026-05-01'],
    nextDue: '2026-04-01',
    runs: [
      ...DUES_RUNS,
      run('2026-04-01', 'Unit 1', 'drafted', 'posted'),
      run('2026-04-01', 'Unit 12', 'skipped', null, 'UNIT_NO_OWNER'),
    ],
  });
  const roofLeft = sched({
    ...ROOF,
    dueAsOf: ['2025-10-31'],
    nextDue: '2025-10-31',
    runs: [
      run('2025-10-31', 'Unit 1', 'drafted', 'posted'),
      run('2025-10-31', 'Unit 2', 'skipped', null, 'UNIT_NO_OWNER'),
    ],
  });
  for (const lang of LANGS)
    for (const role of ['owner', 'viewer'] as const) {
      const tt = T(lang);
      as(lang, role);
      const page = await mountPage(path.join(pages, 'Assessments.vue'), {
        route: '/assessments',
        mocks: mocksWith(() => SCHEDULES([roofLeft, left])),
      });
      try {
        await settle(8);
        const cards = page.byTest('assessment-schedule');
        t.deepEqual(
          cards.map((c: Any) => [
            c.props['data-schedule'],
            c.props['data-ended'] ?? null,
          ]),
          [
            ['Dues 2026', null],
            ['Roof 2025', 'true'],
          ],
          `${lang} ${role}: only a skipped unit left after its end: ended, last`
        );
        t.deepEqual(
          [
            page.byTest('assessment-due').length,
            page.byTest('assessment-next').length,
          ],
          [0, 0],
          `${lang} ${role}: no "not drafted", no "next period" for a retry`
        );
        const name = (p: string) => periodName(p, lang);
        const links = page.byTest('assessment-due-skipped-unit');
        t.deepEqual(
          links.map((n: Any) => [flat(n), linkTo(n)]),
          [
            [
              tt('assess.dueSkipped.unit', {
                unit: 'Unit 12',
                why: tt('assess.skip.code.UNIT_NO_OWNER'),
                periods: `${name('2026-04-01')}${
                  { en: ' and ', vi: ' và ', pl: ' i ' }[lang]
                }${name('2026-05-01')}`,
              }),
              '/units/Unit%2012',
            ],
            [
              tt('assess.dueSkipped.unit', {
                unit: 'Unit 2',
                why: tt('assess.skip.code.UNIT_NO_OWNER'),
                periods: name('2025-10-31'),
              }),
              '/units/Unit%202',
            ],
          ],
          `${lang} ${role}: each skipped unit at the top, its periods, to its ledger`
        );
        t.ok(
          page
            .byTest('assessment-due-skipped')
            .every((n: Any) => n.props['data-tone'] === 'warn'),
          `${lang} ${role}: in the warning tone`
        );
        t.equal(
          page.byTest('assessment-due-skipped-next').length,
          role === 'owner' ? 2 : 0,
          `${lang} ${role}: the step for an approver only`
        );
        if (role === 'owner')
          t.equal(
            flat(page.byTest('assessment-due-skipped-next')[0]),
            tt('assess.dueSkipped.next'),
            `${lang}: fix it, then ask the agent`
          );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

/* ---------------- 3. Delinquent units ---------------- */

test('u104 3: Delinquent units: order, columns, totals, links; the rule; a viewer; nothing overdue', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    as(lang);
    const asked: Any[] = [];
    const page = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
      route: '/delinquent-units?asOf=2026-06-30',
      mocks: mocksWith((name, params) => {
        asked.push([name, params]);
        return { delinquentUnits: DELINQ() };
      }),
    });
    try {
      await settle(8);
      t.deepEqual(
        asked[0],
        ['delinquent-units', { asOf: '2026-06-30' }],
        `${lang}: the view, as at the address's date`
      );
      t.equal(
        page.text('delinquent-summary'),
        TN(lang)('delinq.summary', 2, {
          overdue: M(lang)('750.00'),
          total: M(lang)('1000.00'),
          date: formatDay(lang, '2026-06-30'),
        }),
        `${lang}: the summary: overdue, and outstanding in all`
      );
      const table = page.one('delinquent-table')!;
      const heads = allNodes(table)
        .filter((n: Any) => n.tag === 'th' && n.props.scope === 'col')
        .map((n: Any) => flat(n));
      t.deepEqual(
        heads,
        [
          tt('delinq.col.unit'),
          tt('delinq.col.owners'),
          tt('statement.bucket.1-30'),
          tt('statement.bucket.31-60'),
          tt('statement.bucket.61-90'),
          tt('statement.bucket.over90'),
          tt('delinq.col.overdue'),
          tt('delinq.col.lastPaid'),
          tt('delinq.col.lateFees'),
        ],
        `${lang}: nine columns, no "Not due" (Product/UX Q2)`
      );
      const rows = page.byTest('delinquent-row');
      t.deepEqual(
        rows.map((r: Any) => r.props['data-unit']),
        ['Unit 7', 'Unit 101'],
        `${lang}: the server's order`
      );
      t.deepEqual(
        page.byTest('delinquent-ledger').map((n: Any) => linkTo(n)),
        ['/units/Unit%207', '/units/Unit%20101'],
        `${lang}: each unit to its ledger`
      );
      const cell = (r: Any, b: string) =>
        flat(allNodes(r).find((n: Any) => n.props['data-bucket'] === b));
      t.deepEqual(
        [
          cell(rows[0], 'over90'),
          cell(rows[0], '31-60'),
          page.text('delinquent-overdue'),
          page.byTest('delinquent-last-paid').map((n: Any) => flat(n)),
          page.byTest('delinquent-fees').map((n: Any) => flat(n)),
        ],
        [
          M(lang)('250.00'),
          '—',
          `${M(lang)('500.00')} ${M(lang)('250.00')}`,
          [tt('delinq.noPayment'), formatDay(lang, '2026-04-15')],
          [M(lang)('25.00'), '—'],
        ],
        `${lang}: none is "—"; no payment said; the overdue sum per unit`
      );
      t.equal(
        flat(page.byTest('delinquent-owners')[0]),
        `Sample Owner A${
          { en: ' and ', vi: ' và ', pl: ' i ' }[lang]
        }Sample Owner B`,
        `${lang}: both owners`
      );
      const foot = page.one('delinquent-totals')!;
      const rowHead = allNodes(foot).find((n: Any) => n.tag === 'th');
      t.deepEqual(
        [
          rowHead?.props.scope,
          flat(rowHead),
          flat(foot).includes(M(lang)('750.00')),
        ],
        ['row', tt('delinq.totals'), true],
        `${lang}: the totals, a row header in the foot`
      );
      t.equal(
        page.text('delinquent-total-fees'),
        M(lang)('25.00'),
        `${lang}: the late fees totalled too (Product/UX PRODUCTUX-2 S4-1)`
      );
      t.equal(
        table.props['aria-labelledby'],
        'delinquent-summary',
        `${lang}: the table named by its summary`
      );
      t.equal(
        page.text('delinquent-rule-words'),
        `${lateFeeWords(RULE, tt, TN(lang), M(lang))} ${tt(
          'delinq.ruleAgent'
        )}`,
        `${lang}: the rule in words (never the server's), drafted by the agent`
      );
      t.deepEqual(
        [
          linkTo(page.one('delinquent-rule-link')),
          page.text('delinquent-rule-link'),
        ],
        ['/settings?focus=late-fee', tt('delinq.changeRule')],
        `${lang}: the owner's way to the rule`
      );
    } finally {
      page.unmount();
    }

    as(lang, 'viewer');
    const v = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
      route: '/delinquent-units?asOf=2026-06-30',
      mocks: mocksWith(() => ({
        delinquentUnits: DELINQ({ lateFeeRule: null }),
      })),
    });
    try {
      await settle(8);
      t.deepEqual(
        [
          v.text('delinquent-rule-none'),
          v.byTest('delinquent-rule-link').length,
        ],
        [tt('delinq.noRule'), 0],
        `${lang}: a viewer: that there's no rule, no Settings link`
      );
    } finally {
      v.unmount();
    }

    as(lang);
    const none = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
      route: '/delinquent-units?asOf=2026-06-30',
      mocks: mocksWith(() => ({
        delinquentUnits: DELINQ({
          units: [],
          count: 0,
          lateFeeRule: null,
        }),
      })),
    });
    try {
      await settle(8);
      t.deepEqual(
        [
          none.text('delinquent-none'),
          none.byTest('delinquent-table').length,
          none.text('delinquent-rule-link'),
        ],
        [
          tt('delinq.none', { date: formatDay(lang, '2026-06-30') }),
          0,
          tt('delinq.setRule'),
        ],
        `${lang}: nothing overdue: said; no rule: set one`
      );
    } finally {
      none.unmount();
    }
  }
  t.end();
});

/* ---------------- 4. Settings: the late-fee rule ---------------- */

test('u104 4: the late-fee rule, a change row (task set3 P3, Product/UX S2-1): no fee or a fee, checked at its fields, sent with the reason, cleared by its choice; the note first; no 4200 item', async (t) => {
  for (const lang of LANGS) {
    const tt = T(lang);
    as(lang);
    const sent: Any[] = [];
    let reloads = 0;
    const mount = (association: Any, owner = true) =>
      mountPage(path.join(components, 'AssociationRows.vue'), {
        route: '/settings',
        props: {
          association,
          owner,
          reload: () => {
            reloads++;
          },
        },
        mocks: mocksWith(() => ({}), {
          setApprovalSettings: async (_tk: string, body: Any) => {
            sent.push(body);
            return {
              changed: true,
              lateFeeRuleRequest: { changed: true, actionId: 'a-1' },
            };
          },
        }),
      });
    const base = {
      associationKind: 'condominium',
      associationKindLabel: 'Condominium management association',
      lateFeeNote: 'server note',
    };
    /** A part of the late-fee row (the row's value, help…). */
    const inRow = (p: Any, part: string) => {
      const row = p.where('data-row', 'late-fee')[0];
      return row
        ? flat(allNodes(row).find((n: Any) => n.props?.class === part))
        : '';
    };
    const value = (p: Any) => inRow(p, 'ui-setting-value');
    const said = (p: Any, part: string) =>
      flat(p.where('id', `late-fee-${part}`)[0]);

    const page = await mount({
      ...base,
      lateFeeRule: null,
      lateFeeItems: ['Late charge', 'Late fee'],
    });
    try {
      await settle(4);
      t.deepEqual(
        [
          value(page),
          rowHasChange(page, 'late-fee'),
          page.byTest('late-fee-note').length,
        ],
        [tt('lateFee.none'), true, 0],
        `${lang}: no rule: said in the row, Change, the note only once open`
      );
      await openRow(page, 'late-fee');
      // task set3 P3b (Product/UX P3a S3-1): no rule opens on "no late
      // fee", the choice in force; the fields once "charge" is picked.
      t.deepEqual(
        [
          page.text('late-fee-note'),
          page.one('late-fee-none')?.props.type,
          page.one('late-fee-charge')?.props.type,
          !!page.one('late-fee-none')?.props.checked,
          !!page.one('late-fee-charge')?.props.checked,
          !!page.one('late-fee-grace'),
        ],
        [tt('lateFee.note'), 'radio', 'radio', true, false, false],
        `${lang}: open: the note first, no fee / a fee as radios; no rule: no fee chosen, no fields`
      );
      pick(page.one('late-fee-charge'));
      await settle(4);
      t.ok(
        !!page.one('late-fee-grace') &&
          !!page.one('late-fee-charge')?.props.checked,
        `${lang}: a fee picked: the fields`
      );
      fillRowReason(page, 'late-fee', 'Synthetic: the board’s vote');
      await saveRow(page, 'late-fee');
      t.deepEqual(
        [
          sent.length,
          errorAt(page, 'lateFeeRule.amount'),
          errorAt(page, 'lateFeeRule.item'),
          rowOpen(page, 'late-fee'),
        ],
        [0, tt('lateFee.err.fee'), tt('lateFee.err.item'), true],
        `${lang}: no fee, no item: said at the fields, nothing sent, the row open`
      );
      t.equal(
        page.one('late-fee-amount')!.props['aria-describedby'],
        'late-fee-amount-help late-fee-amount-error',
        `${lang}: the error described on its field`
      );
      fill(page.one('late-fee-grace'), '400');
      fill(page.one('late-fee-percent'), '120');
      await settle(4);
      t.deepEqual(
        [
          errorAt(page, 'lateFeeRule.graceDays'),
          errorAt(page, 'lateFeeRule.percent'),
        ],
        [tt('lateFee.err.grace'), tt('lateFee.err.percent')],
        `${lang}: grace over 365, percent over 100`
      );
      fill(page.one('late-fee-grace'), '15');
      fill(page.one('late-fee-percent'), '10');
      fill(page.one('late-fee-amount'), '25.00');
      choose(page.one('late-fee-item'), 'Late fee');
      await saveRow(page, 'late-fee');
      await settle(8);
      t.deepEqual(
        sent,
        [
          {
            lateFeeRule: {
              graceDays: 15,
              amount: '25.00',
              percent: '10',
              minimumOverdue: null,
              item: 'Late fee',
            },
            approverId: 'Sample Owner',
            approverKind: 'human',
            reason: 'Synthetic: the board’s vote',
          },
        ],
        `${lang}: the rule sent with the owner and the row's reason`
      );
      t.ok(
        said(page, 'saved').includes(tt('lateFee.done', { rule: '' }).trim()) &&
          said(page, 'saved').includes(M(lang)('25.00')) &&
          !rowOpen(page, 'late-fee') &&
          reloads === 1,
        `${lang}: closed, said with the rule in words, the page reread`
      );
    } finally {
      page.unmount();
    }

    sent.length = 0;
    const set = await mount({
      ...base,
      lateFeeRule: RULE,
      lateFeeItems: ['Late fee'],
    });
    try {
      await settle(4);
      t.equal(
        value(set),
        lateFeeWords(RULE, tt, TN(lang), M(lang)),
        `${lang}: the saved rule in words, as the row's value`
      );
      await openRow(set, 'late-fee');
      t.equal(
        set.one('late-fee-grace')?.props.value ??
          set.one('late-fee-grace')?.props.modelValue,
        String(RULE.graceDays),
        `${lang}: open: the fields hold the rule in force`
      );
      fillRowReason(set, 'late-fee', 'Synthetic: same again');
      await saveRow(set, 'late-fee');
      t.deepEqual(
        [
          sent.length,
          said(set, 'error').includes(tt('lateFee.same')),
          rowOpen(set, 'late-fee'),
        ],
        [0, true, true],
        `${lang}: nothing changed: said in the row, nothing sent`
      );
      pick(set.one('late-fee-none'));
      await settle(4);
      t.equal(
        set.byTest('late-fee-grace').length,
        0,
        `${lang}: no fee: no fields`
      );
      // task set3 P3b v2 (Product/UX P3b S4-1): the error was about the
      // other choice: it goes.
      t.equal(
        said(set, 'error'),
        '',
        `${lang}: another choice: the error about the last one goes`
      );
      await saveRow(set, 'late-fee');
      await settle(8);
      t.deepEqual(
        [sent.map((b) => b.lateFeeRule), said(set, 'saved')],
        [[null], tt('lateFee.cleared')],
        `${lang}: no late fee: cleared with null, said (no second button)`
      );
      t.equal(
        set.byTest('late-fee-clear').length,
        0,
        `${lang}: no Clear button`
      );
    } finally {
      set.unmount();
    }

    for (const rule of [null, RULE]) {
      const none = await mount({
        ...base,
        lateFeeRule: rule,
        lateFeeItems: [],
      });
      try {
        await settle(4);
        const help = inRow(none, 'ui-setting-help');
        if (!rule) {
          t.deepEqual(
            [
              rowHasChange(none, 'late-fee'),
              help.includes(tt('lateFee.noItem')),
            ],
            [false, true],
            `${lang}: no 4200 item, no rule: no Change; the help says how to get one`
          );
        } else {
          await openRow(none, 'late-fee');
          t.deepEqual(
            [
              !!none.one('late-fee-none'),
              none.byTest('late-fee-charge').length,
              none.byTest('late-fee-grace').length,
              none.text('late-fee-no-item'),
            ],
            [true, 0, 0, tt('lateFee.noItem')],
            `${lang}: no 4200 item, a rule: Change opens with only no late fee (S2-1)`
          );
        }
      } finally {
        none.unmount();
      }
    }

    const viewer = await mount(
      { ...base, lateFeeRule: RULE, lateFeeItems: ['Late fee'] },
      false
    );
    try {
      await settle(4);
      t.equal(
        rowHasChange(viewer, 'late-fee'),
        false,
        `${lang}: not the owner: no Change`
      );
    } finally {
      viewer.unmount();
    }
  }
  // Issue 247: Settings' company rows are CompanySettings.vue's.
  const settings = fs.readFileSync(
    path.join(pages, '..', 'components', 'CompanySettings.vue'),
    'utf8'
  );
  t.ok(
    settings.includes("key === 'late-fee'") &&
      settings.includes('<AssociationRows'),
    'Settings takes ?focus=late-fee and has the rows'
  );
  t.end();
});

/* ---------------- 5. The unit ledger ---------------- */

test('u104 5: the unit ledger warns while a posted invoice bills a withdrawn owner, the invoices linked', async (t) => {
  const units = (withdrawn: Any[]) => ({
    propertyUnits: {
      date: '2026-12-11',
      associationKind: 'condominium',
      associationKindLabel: null,
      sharesTotal: '100.0000',
      units: [
        {
          name: 'Unit 9',
          share: '100.0000',
          area: '900.00',
          residential: true,
          disabled: false,
          unitOwners: [{ party: 'Sample Owner A', fromDate: '2026-01-01' }],
          unitOwner: 'Sample Owner A',
          withdrawnUnitOwners: withdrawn,
        },
      ],
    },
  });
  const ledger = (lines: Any[]): { unitLedger: UnitLedgerAnswer } => ({
    unitLedger: { unit: 'Unit 9', lines, outstanding: '0.00', tie: [] },
  });
  const W = [{ party: 'Dana Wu (sample)', fromDate: '2026-05-01' }];
  for (const lang of LANGS) {
    as(lang);
    for (const [lines, withdrawn, invoices] of [
      [LINES, W, ['SINV-1003', 'SINV-1004']],
      [LINES.slice(0, 3), W, ['SINV-1003']],
      [LINES, [], []],
    ] as const) {
      const page = await mountPage(path.join(pages, 'UnitLedger.vue'), {
        route: '/units/Unit%209',
        mocks: mocksWith((name) =>
          name === 'unit-ledger'
            ? ledger(lines as Any)
            : units(withdrawn as Any)
        ),
      });
      try {
        await settle(8);
        const links = page.byTest('unit-ledger-withdrawn-invoice');
        t.deepEqual(
          links.map((n: Any) => [flat(n), linkTo(n)]),
          invoices.map((i) => [i, `/doc/SalesInvoice/${i}`]),
          `${lang}: ${invoices.length} invoice(s) linked`
        );
        if (invoices.length) {
          const list = invoices.join(
            invoices.length === 2
              ? { en: ' and ', vi: ' và ', pl: ' i ' }[lang]
              : ''
          );
          t.equal(
            page.text('unit-ledger-withdrawn-line'),
            TN(lang)('unitLedger.withdrawnBilled', invoices.length, {
              invoices: list,
              name: 'Dana Wu (sample)',
            }),
            `${lang}: the warning, ${invoices.length === 1 ? 'one' : 'several'}`
          );
          t.equal(
            page.one('unit-ledger-withdrawn-billed')!.props['data-tone'],
            'warn',
            `${lang}: in the warning tone (Product/UX Q5)`
          );
          as(lang, 'viewer');
          const v = await mountPage(path.join(pages, 'UnitLedger.vue'), {
            route: '/units/Unit%209',
            mocks: mocksWith((name) =>
              name === 'unit-ledger'
                ? ledger(lines as Any)
                : units(withdrawn as Any)
            ),
          });
          try {
            await settle(8);
            t.equal(
              v.text('unit-ledger-withdrawn-line'),
              TN(lang)('unitLedger.withdrawnBilledFact', invoices.length, {
                invoices: list,
                name: 'Dana Wu (sample)',
              }),
              `${lang}: a viewer, the fact only (Product/UX PRODUCTUX-2 S4-2)`
            );
          } finally {
            v.unmount();
            as(lang);
          }
        } else
          t.equal(
            page.byTest('unit-ledger-withdrawn-billed').length,
            0,
            `${lang}: no withdrawn owner: no warning`
          );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

/* ---------------- 6. Nav, routes, words ---------------- */

test('u104 6: the nav (association only, after Units), the routes, a viewer, and the words in en, vi and pl', (t) => {
  const lists = GROUPS.flatMap((g: Any) => g.children ?? []);
  const i = lists.findIndex((l: Any) => l.to === '/units');
  t.deepEqual(
    lists.slice(i, i + 3).map((l: Any) => [l.to, l.key, !!l.association]),
    [
      ['/units', 'nav.units', true],
      ['/assessments', 'nav.assessments', true],
      ['/delinquent-units', 'nav.delinquent', true],
    ],
    'Lists: after Units and owners, association only'
  );
  const router = fs.readFileSync(
    path.resolve(__dirname, '../src/router.ts'),
    'utf8'
  );
  t.ok(
    router.includes("name: 'assessments'") &&
      router.includes("name: 'delinquent-units'"),
    'both routes'
  );
  t.deepEqual(
    ['assessments', 'delinquent-units'].map((n) => viewerMayOpen(n)),
    [true, true],
    'a viewer (the board) opens both'
  );
  const packs: Record<Lang, Record<string, string>> = {
    en: (en as Any).messages,
    vi: (vi as Any).messages,
    pl: (pl as Any).messages,
  };
  const ours = Object.keys(packs.en).filter((k) =>
    /^(assess|delinq|lateFee)\.|^nav\.(assessments|delinquent)$|^unitLedger\.withdrawnBilled(Fact)?\./.test(
      k
    )
  );
  t.ok(ours.length > 60, `${ours.length} new keys`);
  const plural = /\.(one|other)$/;
  const missing: string[] = [];
  for (const k of ours) {
    if (!packs.pl[k]) missing.push(`pl ${k}`);
    if (!(k.endsWith('.one') || packs.vi[k])) missing.push(`vi ${k}`);
    if (plural.test(k)) {
      const stem = k.replace(plural, '');
      for (const f of ['few', 'many'])
        if (!packs.pl[`${stem}.${f}`]) missing.push(`pl ${stem}.${f}`);
    }
  }
  t.deepEqual(
    missing,
    [],
    'every new key in vi and pl, pl with its plural forms'
  );
  const placeholders = (v: string) => (v.match(/\{\w+\}/g) ?? []).sort().join();
  const off = ours.filter(
    (k) =>
      !k.endsWith('.one') &&
      (placeholders(packs.vi[k] ?? '') !== placeholders(packs.en[k]) ||
        placeholders(packs.pl[k] ?? '') !== placeholders(packs.en[k]))
  );
  t.deepEqual(off, [], 'the same placeholders in each language');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
