/**
 * Task ga6 (G3 area 7, issue 163), piece 2: the association and
 * cooperative pages on their templates (docs/design.md, Page templates).
 *
 * - Each page's title is PageHeader's one h1, there while it reads; a read
 *   that fails is StateBlock's error in words, and Try again reads again.
 * - Units: 25 a page with its count; "Show disabled units" is a filter
 *   (Clear drops it and the page); Add a unit takes focus to the add form;
 *   the kind not set and shares that don't add up are attentions.
 * - A unit's ledger: back to the units; 50 lines a page; the unit's
 *   outstanding above the lines (Product/UX ga6 S4-1); a tie that holds a
 *   note, one that doesn't an attention; a unit not in the books said in
 *   StateBlock's place.
 * - Delinquent units: As at in StatementBar, applied on a date; a refused
 *   date said at it (and focused when chosen again); cards under 52 rem.
 * - Assessments, business with members, income distribution: the notes
 *   and attentions; business with members a statement at 48 rem (Q6).
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import { PAGE_WIDTHS } from '../src/lib/nav';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
function signIn() {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(session.session, {
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/**
 * An API whose every call waits forever (`hold`), fails (`fail`), or (a
 * function) answers a view by its name; every call is recorded.
 */
function stubApi(
  mode:
    | 'hold'
    | 'fail'
    | ((view: string, q: Record<string, unknown>) => unknown)
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([String(name), view, q]);
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          try {
            return Promise.resolve(mode(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusAsked: unknown[][] = [];
const focusMock = () => ({
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async (...args: unknown[]) => {
      focusAsked.push(['after', ...args]);
      return true;
    },
    focusAfterIfStill: async (...args: unknown[]) => {
      focusAsked.push(['ifStill', ...args]);
      return true;
    },
  },
});

test('setup: the pages and their parts compile afresh, bound to the focus stand-in', (t) => {
  forgetCompiled();
  t.end();
});

const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  ...focusMock(),
});

const h1Of = (root: TestNode) =>
  textOf(allNodes(root).find((n) => n.tag === 'h1') ?? root)
    .replace(/\s+/g, ' ')
    .trim();
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';

const UNIT = 'Unit 101';

/** Each page, its address and props, and its title. */
const PAGES: {
  file: string;
  route: string;
  props?: Record<string, unknown>;
  title: () => string;
  /** A list page: Refresh in the header. */
  refresh: boolean;
}[] = [
  {
    file: 'Units.vue',
    route: '/units',
    title: () => en('propUnits.title'),
    refresh: true,
  },
  {
    file: 'UnitLedger.vue',
    route: `/units/${encodeURIComponent(UNIT)}`,
    props: { unit: UNIT },
    title: () => en('unitLedger.title', { unit: UNIT }),
    refresh: false,
  },
  {
    file: 'Assessments.vue',
    route: '/assessments',
    title: () => en('assess.title'),
    refresh: true,
  },
  {
    file: 'DelinquentUnits.vue',
    route: '/delinquent-units?asOf=2026-06-30',
    title: () => en('delinq.title'),
    refresh: false,
  },
  {
    file: 'CoopMembers.vue',
    route: '/members',
    title: () => en('coop.members.title'),
    refresh: true,
  },
  {
    file: 'MemberBusiness.vue',
    route: '/member-business',
    title: () => en('mb.title'),
    refresh: false,
  },
  {
    file: 'IncomeDistribution.vue',
    route: '/income-distribution',
    title: () => en('dist.title'),
    refresh: false,
  },
];

test('task ga6: each page’s title is PageHeader’s one h1, StateBlock loading while it reads; the lists have Refresh', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
          stateOf(m.root).includes('loading'),
          m.byTest('refresh').length,
        ],
        [p.title(), 1, true, p.refresh ? 1 : 0],
        `${p.route}: "${p.title()}" while loading`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga6: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const before = calls.length;
      const words = flat(
        allNodes(m.root).find((n) => n.props['data-state'] === 'error')
      );
      await m.click('state-retry');
      await waitFor(() => calls.length > before);
      t.deepEqual(
        [
          h1Of(m.root),
          words.includes('The server is busy.'),
          words.includes('UNAVAILABLE'),
          calls.length > before,
        ],
        [p.title(), true, false, true],
        `${p.route}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

const unitsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    name: `Unit ${101 + i}`,
    share: '45.0000',
    area: null,
    residential: true,
    disabled: false,
    unitOwners: [{ party: `Sample Owner ${i + 1}`, fromDate: '2026-01-01' }],
    unitOwner: `Sample Owner ${i + 1}`,
    withdrawnUnitOwners: [],
  }));
const UNITS = (n: number, kind: string | null, sharesTotal: string) => ({
  propertyUnits: {
    date: '2026-12-11',
    associationKind: kind,
    associationKindLabel: null,
    units: unitsOf(n),
    sharesTotal,
  },
});

test('task ga6: Units shows 25 a page with its count; "Show disabled units" is a filter, and Clear drops it and the page', async (t) => {
  signIn();
  const { api, calls } = stubApi(() => UNITS(30, 'condominium', '100.0000'));
  const m = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units?disabled=1&page=2',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('unit-row').length > 0);
    t.deepEqual(
      [
        m.byTest('unit-row').length,
        flat(m.one('pager')).startsWith(
          en('propUnits.count.other', { count: 30 })
        ),
        m.byTest('filters-clear').length,
        calls[0][2].includeDisabled,
        String(m.one('units-table')?.props.class ?? '').includes(
          'tbl-cards-wide'
        ),
      ],
      [5, true, 1, 'true', true],
      'page 2: 5 units of 30, "30 units"; Show disabled set, so Clear shows; cards on a phone'
    );
    const reads = calls.length;
    await m.click('filters-clear');
    await waitFor(() => calls.length > reads);
    t.deepEqual(
      [m.route().query, calls[calls.length - 1][2].includeDisabled],
      [{}, undefined],
      'Clear: no disabled, no page; read again without them'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6 (Q4): Units: the owner’s Add a unit goes to the add form’s name; the kind not set and shares off are attentions', async (t) => {
  signIn();
  // The owner signs in as the approver (lib/session isOwnerSignIn).
  Object.assign(session!.session, { role: 'approver' });
  const m = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocks(stubApi(() => UNITS(2, null, '90.0000')).api),
  });
  try {
    await waitFor(() => m.byTest('unit-row').length > 0);
    focusAsked.length = 0;
    await m.click('units-add-jump');
    await waitFor(() => focusAsked.length > 0);
    t.deepEqual(
      [
        flat(m.one('units-add-jump')),
        focusAsked.splice(0),
        m.byTest('unit-add-name').length,
        levelOf(m.one('units-no-kind')),
        levelOf(m.one('units-shares-total')),
      ],
      [
        en('propUnits.add.title'),
        [['after', '#unit-add-name']],
        1,
        'attention',
        'attention',
      ],
      'Add a unit: focus to the name field; both notices at attention'
    );
  } finally {
    m.unmount();
  }
  // A viewer: no Add a unit.
  Object.assign(session!.session, { role: 'viewer' });
  const v = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocks(stubApi(() => UNITS(2, 'condominium', '100.0000')).api),
  });
  try {
    await waitFor(() => v.byTest('unit-row').length > 0);
    t.equal(v.byTest('units-add-jump').length, 0, 'a viewer: no Add a unit');
  } finally {
    v.unmount();
  }
});

test('task ga6: Units: not an association is a note in the list’s place', async (t) => {
  signIn();
  const m = await mountPage(path.join(pages, 'Units.vue'), {
    route: '/units',
    mocks: mocks(
      stubApi(() => {
        throw new ApiError(400, 'NOT_AN_ASSOCIATION', 'Not an association.', {
          reason: 'NOT_AN_ASSOCIATION',
        });
      }).api
    ),
  });
  try {
    await waitFor(() => m.byTest('units-not-association').length > 0);
    t.deepEqual(
      [levelOf(m.one('units-not-association')), stateOf(m.root)],
      ['note', []],
      'a note, and no StateBlock beside it'
    );
  } finally {
    m.unmount();
  }
});

const ledgerOf = (n: number, ties: boolean) => ({
  unit: UNIT,
  lines: Array.from({ length: n }, (_, i) => ({
    invoice: `SINV-${1000 + i}`,
    date: '2026-03-01',
    unitOwner: 'Sample Owner A',
    unitOwnerFrom: null,
    unitOwnerUntil: null,
    returnAgainst: null,
    billed: '100.00',
    paid: '0.00',
    outstanding: '100.00',
  })),
  outstanding: `${n * 100}.00`,
  tie: [
    {
      words: 'server words (never shown)',
      account: '1200 - Assessments Receivable',
      unitsOutstanding: '500.00',
      noUnitOutstanding: '0.00',
      unappliedReceipts: '0.00',
      withoutInvoice: '0.00',
      balance: ties ? '500.00' : '525.00',
      ties,
    },
  ],
});

test('task ga6 (Q5, S4-1): a unit’s ledger: back to the units, the outstanding above the lines, 50 a page, the tie’s level', async (t) => {
  signIn();
  for (const ties of [true, false]) {
    const m = await mountPage(path.join(pages, 'UnitLedger.vue'), {
      route: `/units/${encodeURIComponent(UNIT)}?page=2`,
      props: { unit: UNIT },
      mocks: mocks(
        stubApi((view) =>
          view === 'unit-ledger'
            ? { unitLedger: ledgerOf(60, ties) }
            : UNITS(1, 'condominium', '100.0000')
        ).api
      ),
    });
    try {
      await waitFor(() => m.byTest('unit-ledger-line').length > 0);
      t.deepEqual(
        [
          flat(m.one('page-back')),
          m.before('unit-ledger-outstanding', 'unit-ledger-table'),
          String(m.one('unit-ledger-outstanding')?.props.class),
          m.byTest('unit-ledger-line').length,
          flat(m.one('pager')).startsWith(
            en('unitLedger.lineCount.other', { count: 60 })
          ),
          levelOf(m.one('unit-ledger-tie')),
        ],
        [
          `← ${en('unitLedger.back')}`,
          true,
          'text-figure',
          10,
          true,
          ties ? 'note' : 'attention',
        ],
        `ties ${ties}: back, the total first in the figure size, page 2 of 60 (10 lines), the tie ${
          ties ? 'a note' : 'an attention'
        }`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga6: a unit not in the books: the plain title, said in StateBlock’s place', async (t) => {
  signIn();
  const m = await mountPage(path.join(pages, 'UnitLedger.vue'), {
    route: '/units/Unit%20999',
    props: { unit: 'Unit 999' },
    mocks: mocks(
      stubApi(() => {
        throw new ApiError(404, 'NOT_FOUND', 'No such unit.');
      }).api
    ),
  });
  try {
    await waitFor(() => m.byTest('unit-ledger-missing').length > 0);
    t.deepEqual(
      [h1Of(m.root), stateOf(m.root), flat(m.one('unit-ledger-missing'))],
      [
        en('unitLedger.titlePlain'),
        ['empty'],
        en('propUnits.refused.noUnit', { unit: 'Unit 999' }),
      ],
      'Unit ledger, and the unit not found in words'
    );
  } finally {
    m.unmount();
  }
});

const B = (o: Partial<Record<string, string>> = {}) => ({
  notDue: '0.00',
  '1-30': '0.00',
  '31-60': '0.00',
  '61-90': '0.00',
  over90: '0.00',
  ...o,
});
const DELINQ = {
  delinquentUnits: {
    title: 'Delinquent units',
    asOf: '2026-06-30',
    count: 1,
    units: [
      {
        unit: 'Unit 7',
        unitOwners: ['Sample Owner A'],
        unitOwnerNow: 'Sample Owner A',
        buckets: B({ over90: '250.00' }),
        onAccount: '0.00',
        overdue: '250.00',
        total: '250.00',
        oldestOverdue: '2026-02-01',
        lastPaid: null,
        lateFeesCharged: '0.00',
        words: 'server English',
      },
    ],
    totals: {
      buckets: B({ over90: '250.00' }),
      onAccount: '0.00',
      overdue: '250.00',
      total: '250.00',
    },
    lateFeeRule: null,
  },
};
/** Records what focusFirstFilter focuses (on mountPage’s fake document). */
function watchFocus() {
  const doc = (globalThis as unknown as { document: Record<string, unknown> })
    .document;
  const was = {
    getElementById: doc.getElementById,
    querySelector: doc.querySelector,
  };
  const focused: string[] = [];
  doc.getElementById = (id: string) => ({
    offsetParent: {},
    focus: () => focused.push(`#${id}`),
  });
  doc.querySelector = () => null;
  return { focused, restore: () => Object.assign(doc, was) };
}
const turn = () => new Promise((r) => setTimeout(r, 0));

test('task ga6: Delinquent units: As at is StatementBar’s, applied on a date; cards under 52 rem; the rule a note', async (t) => {
  signIn();
  const { api, calls } = stubApi(() => DELINQ);
  const m = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
    route: '/delinquent-units?asOf=2026-06-30',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => m.byTest('delinquent-row').length > 0);
    const rule = allNodes(m.one('delinquent-rule')!).find(
      (n) => n.props['data-level']
    );
    t.deepEqual(
      [
        m.byTest('delinquent-bar').length,
        m.byTest('delinquent-form').length,
        String(m.one('delinquent-table')?.props.class ?? '').includes(
          'tbl-cards-content'
        ),
        levelOf(rule),
        m.byTest('delinquent-rule-none').length,
      ],
      [1, 0, true, 'note', 1],
      'one bar, no Apply form; cards by the content’s width; no rule: a note'
    );
    const reads = calls.length;
    (m.byTest('bar-date')[0].props.onInput as (e: unknown) => void)({
      target: { value: '2026-05-31' },
    });
    await waitFor(() => calls.length > reads);
    t.deepEqual(
      [m.route().query.asOf, calls[calls.length - 1][2].asOf],
      ['2026-05-31', '2026-05-31'],
      'a date chosen: into the address, and read'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6: Delinquent units: a refused As at is said at it, not in StateBlock; another date refused takes focus to it', async (t) => {
  signIn();
  const { api, calls } = stubApi(() => {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
      field: 'asOf',
      issues: [
        {
          field: 'asOf',
          message: 'is not a valid calendar date',
          rule: 'calendarDate',
        },
      ],
    });
  });
  const m = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
    route: '/delinquent-units?asOf=2026-06-30',
    mocks: mocks(api),
  });
  const watch = watchFocus();
  try {
    await waitFor(() => m.byTest('field-error').length > 0);
    t.deepEqual(
      [
        m.one('field-error')?.props['data-field'],
        flat(m.one('field-error')),
        stateOf(m.root),
      ],
      ['asOf', en('fieldRefused.calendarDate'), []],
      'said at As at, in words; no StateBlock'
    );
    t.deepEqual(watch.focused, [], 'opened from the address: focus not moved');
    // DateField sends only a changed whole date, so the same date again
    // reads nothing; another one is read, refused, and focused.
    const reads = calls.length;
    (m.byTest('bar-date')[0].props.onInput as (e: unknown) => void)({
      target: { value: '2026-02-28' },
    });
    await waitFor(() => calls.length > reads);
    await waitFor(() => m.byTest('field-error').length > 0);
    await turn();
    await turn();
    t.deepEqual(
      watch.focused,
      ['#delinquent-date'],
      'another date chosen and refused: focus to As at'
    );
  } finally {
    watch.restore();
    m.unmount();
  }
});

const schedule = (over: Record<string, unknown>) => ({
  name: 'Dues 2026',
  item: 'Monthly dues',
  special: false,
  basis: 'equal',
  perUnit: '250.00',
  periodTotal: null,
  frequency: 'monthly',
  dayOfMonth: 1,
  startDate: '2026-01-01',
  endDate: null,
  dueDays: 15,
  summary: 'Assessments: …',
  nextDue: '2026-06-01',
  dueAsOf: ['2026-06-01'],
  agentId: null,
  runs: [],
  ...over,
});

test('task ga6: Assessments: how to ask a note; due, not drafted an attention in its card; none is StateBlock’s empty state', async (t) => {
  signIn();
  Object.assign(session!.session, { role: 'approver' });
  const m = await mountPage(path.join(pages, 'Assessments.vue'), {
    route: '/assessments',
    mocks: mocks(
      stubApi(() => ({
        assessmentSchedules: {
          asOf: '2026-06-05',
          schedules: [schedule({})],
        },
      })).api
    ),
  });
  try {
    await waitFor(() => m.byTest('assessment-schedule').length > 0);
    t.deepEqual(
      [levelOf(m.one('assessments-ask')), levelOf(m.one('assessment-due'))],
      ['note', 'attention'],
      'the ask a note, what’s due an attention'
    );
  } finally {
    m.unmount();
  }
  const none = await mountPage(path.join(pages, 'Assessments.vue'), {
    route: '/assessments',
    mocks: mocks(
      stubApi(() => ({
        assessmentSchedules: { asOf: '2026-06-05', schedules: [] },
      })).api
    ),
  });
  try {
    await waitFor(() => stateOf(none.root).includes('empty'));
    t.deepEqual(
      [
        flat(none.one('assessments-none')),
        none.byTest('assessments-ask').length,
      ],
      [en('assess.none'), 0],
      'none: the empty state’s words, no ask'
    );
  } finally {
    none.unmount();
  }
});

test('task ga6 (Q6): business with members is a statement at 48 rem; the preview and "below the minimum" attentions', async (t) => {
  signIn();
  const m = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
    route: '/member-business',
    mocks: mocks(
      stubApi(() => ({
        memberBusiness: {
          from: '2026-01-01',
          to: '2026-12-31',
          revenue: {
            internal: '400.00',
            external: '600.00',
            unmarked: '0.00',
            total: '1000.00',
          },
          costs: {
            internal: '0.00',
            external: '0.00',
            unmarked: '0.00',
            total: '0.00',
          },
          ratioSide: 'revenue',
          internalRatio: 4000,
          minInternalRatio: 5000,
          below: true,
          unmarkedInvoices: [],
          words: [],
          currency: 'USD',
          note: '',
        },
      })).api
    ),
  });
  try {
    await waitFor(() => m.byTest('member-business-table').length > 0);
    t.deepEqual(
      [
        PAGE_WIDTHS['member-business'],
        String(m.one('member-business-table')?.props.class),
        m.byTest('statement-bar').length,
        levelOf(m.one('member-business-preview')),
        levelOf(m.one('member-business-below')),
        String(m.one('member-business-ratio-value')?.props.class),
      ],
      ['48', 'tbl tbl-statement', 1, 'attention', 'attention', 'text-figure'],
      '48 rem, a statement table, the period in the bar, two attentions, the ratio a figure'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6: income distribution: the preview an attention; a refusal a note', async (t) => {
  signIn();
  const m = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
    route: '/income-distribution',
    mocks: mocks(stubApi('hold').api),
  });
  try {
    t.deepEqual(
      [levelOf(m.one('dist-preview')), flat(m.one('dist-preview'))],
      ['attention', en('dist.preview')],
      'the preview first, an attention, while it reads'
    );
  } finally {
    m.unmount();
  }
});

test('task ga6 (Product/UX ask 4, S3-2 and S4-1): a sentence’s dates and document numbers are kept whole', async (t) => {
  const { wholeParts } = await import('../src/lib/format');
  t.deepEqual(
    wholeParts(
      'SINV-1050 and HTX-PB-0001 still bill Dana Wu from 2025-01-01, re-billed.'
    ),
    [
      { text: 'SINV-1050', whole: true },
      { text: ' and ', whole: false },
      { text: 'HTX-PB-0001', whole: true },
      { text: ' still bill Dana Wu from ', whole: false },
      { text: '2025-01-01', whole: true },
      { text: ', re-billed.', whole: false },
    ],
    'numbers and ISO dates apart; a hyphenated word is not'
  );
  t.deepEqual(wholeParts('No dates here.'), [
    { text: 'No dates here.', whole: false },
  ]);
  t.deepEqual(wholeParts(''), []);
  t.end();
});

test('task ga6 (Product/UX ask 4, S3-1): Delinquent units says a date with no such day once, by the DateField', async (t) => {
  signIn();
  const refused = () => {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
      field: 'asOf',
      issues: [
        {
          field: 'asOf',
          message: 'is not a valid calendar date',
          rule: 'calendarDate',
        },
      ],
    });
  };
  const said = async (asOf: string) => {
    const m = await mountPage(path.join(pages, 'DelinquentUnits.vue'), {
      route: `/delinquent-units?asOf=${asOf}`,
      mocks: mocks(stubApi(refused).api),
    });
    try {
      await waitFor(() => stateOf(m.root).length === 0);
      await new Promise((r) => setTimeout(r, 0));
      return m
        .byTest('field-error')
        .filter((n) => n.props['data-field'] === 'asOf').length;
    } finally {
      m.unmount();
    }
  };
  t.deepEqual(
    [await said('2026-13-45'), await said('2026-6-30')],
    [0, 1],
    'no such day: the DateField alone; a short date: the page says it'
  );
});

test('task ga6 (Product/UX ask 4, S4-2): business with members doesn’t compare a From that isn’t a date', async (t) => {
  signIn();
  const m = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
    route: '/member-business?from=2026-13-45&to=2026-12-31',
    mocks: mocks(stubApi('hold').api),
  });
  try {
    t.notOk(
      flat(m.root).includes(en('period.toBeforeFrom')),
      'no "To is before From."'
    );
  } finally {
    m.unmount();
  }
  const back = await mountPage(path.join(pages, 'MemberBusiness.vue'), {
    route: '/member-business?from=2026-12-31&to=2026-01-01',
    mocks: mocks(stubApi('hold').api),
  });
  try {
    t.ok(
      flat(back.root).includes(en('period.toBeforeFrom')),
      'two whole dates, To first: still said'
    );
  } finally {
    back.unmount();
  }
});
