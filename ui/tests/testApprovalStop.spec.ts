import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
// The real modules other specs mock, listed in this spec's own mocks (sfc.ts
// page mocks), as testUiR153 does.
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  STOP_ORDER,
  blockersLeft,
  signedNotSaid,
  stopReasons,
} from '../src/lib/approvalStop';
import { lookOnce } from '../src/lib/lookAgain';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task os1 (ga1 FU 1; docs/design.md, Notices: at most one stop per page),
 * on synthetic data only, with the API mocked:
 * 1. The order (lib/approvalStop), and the decide panel's reasons no item
 *    says.
 * 2. A single approval's page: none, one, several; one stop on the page,
 *    its items in order, each with its own words; Approve not offered while
 *    any reason stands (the panel's blockers, unchanged).
 * 3. A batch's page: the same, and a superseded batch: only that reason.
 * The server's refusals for the same cases are pinned in agent-tools
 * (testApprovalStopGate.spec.ts) and the specs it names.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang) {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample',
      name: 'Sample Roasters (sample)',
      currency: 'USD',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Lan Sample',
  });
  return shared;
}

const overview = (o: Record<string, unknown> = {}) => ({
  kind: 'journal',
  documents: 1,
  postedCount: 0,
  byType: [],
  total: { amount: '900.00', currency: 'USD' },
  parties: { first: null, more: 0 },
  dateRange: { from: '2026-06-04', to: '2026-06-04' },
  ...o,
});

const DISABLED = [
  { schemaName: 'JournalEntry', name: 'JV-3001', accounts: ['Cash (sample)'] },
];

/** A journal entry's approval, pending, nothing wrong. */
function single(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-0301',
    kind: 'single',
    schemaName: 'JournalEntry',
    name: 'JV-3001',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'f'.repeat(64),
    currentContentHash: 'f'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'Rent for June (sample)',
    requestedAt: '2026-06-04T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    posted: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: {
      schemaName: 'JournalEntry',
      name: 'JV-3001',
      date: '2026-06-04',
      accounts: [
        { account: 'Rent', debit: '900.00', credit: '0.00' },
        { account: 'Cash', debit: '0.00', credit: '900.00' },
      ],
    },
    posting: [
      { account: 'Rent', party: null, debit: '900.00', credit: '0.00' },
      { account: 'Cash', party: null, debit: '0.00', credit: '900.00' },
    ],
    postingChecked: true,
    postsDifferently: null,
    overview: overview(),
    ...o,
  };
}

const jv = (name: string, debit: string, credit: string) => ({
  schemaName: 'JournalEntry',
  name,
  date: '2026-06-02',
  accounts: [
    { account: 'Rent', debit, credit: '0.00' },
    { account: 'Cash', debit: '0.00', credit },
  ],
});

/** A batch of two journal entries, pending, nothing wrong. */
function batch(o: Record<string, unknown> = {}): Any {
  const item = (position: number, name: string, snapshot: Any) => ({
    position,
    schemaName: 'JournalEntry',
    name,
    date: '2026-06-02',
    party: null,
    total: '100.00',
    currency: 'USD',
    isReturn: false,
    contentHash: String(position).repeat(64),
    posted: null,
    snapshot,
  });
  return {
    id: 'APB-0201',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'b'.repeat(64),
    integrity: { ok: true },
    documents: 2,
    posted: 0,
    summary: {
      bySchema: { JournalEntry: 2 },
      dateRange: { from: '2026-06-02', to: '2026-06-02' },
      accounts: [
        { account: 'Rent', debit: '200.00', credit: '0.00' },
        { account: 'Cash', debit: '0.00', credit: '200.00' },
      ],
      totals: { debit: '200.00', credit: '200.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    overview: overview({ kind: 'batch', documents: 2 }),
    requestedBy: 'sample-agent',
    requestReason: 'June rent (sample)',
    requestedAt: '2026-06-03T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    notCurrent: [],
    items: [
      item(1, 'JV-2001', jv('JV-2001', '100.00', '100.00')),
      item(2, 'JV-2002', jv('JV-2002', '100.00', '100.00')),
    ],
    ...o,
  };
}

async function mount(file: string, id: string, row: () => Any, lang: Lang) {
  useSession(lang);
  const api = {
    getApproval: async () => ({ approval: row() }),
    getBatch: async () => ({ batch: row() }),
    getBatchItems: async () => ({ batch: row() }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async () => ({ replayed: false }),
    waitingCount: async () => 0,
  };
  const page = await mountPage(path.join(pages, file), {
    route: `/a/${id}`,
    props: { id },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}
type Page = Awaited<ReturnType<typeof mount>>;

/** Approve there and enabled (the panel disables it while a reason stands). */
const approveOffered = (m: Page) => {
  const b = m.one('approve');
  return Boolean(b) && !b!.props.disabled;
};
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();
/** Every stop on the page (Notice level="stop"). */
const stopsOn = (m: Page) =>
  allNodes(m.root).filter((n) => n.props['data-level'] === 'stop');
const titleOf = (stop: TestNode) =>
  allNodes(stop).find((n) => n.props.class === 'ui-notice-title') ?? null;
const inside = (outer: TestNode, inner: TestNode | null) => {
  for (let n = inner; n; n = n.parent) if (n === outer) return true;
  return false;
};
/** Every role="alert" box on the page that isn't the stop. */
const otherAlerts = (m: Page, stop: TestNode | undefined) =>
  allNodes(m.root).filter(
    (n) => n.props.role === 'alert' && n !== stop && !(stop && inside(stop, n))
  );
/**
 * Task os1 S3-1 (lead LEAD-S3-1): with a stop, the decide panel says one
 * muted line pointing to it, never its own red box.
 */
const panelPoints = (m: Page) =>
  m.byTest('blockers-above').length === 1 &&
  m.byTest('blockers-above-link').length === 1 &&
  m.byTest('blockers').length === 0 &&
  m.one('blockers-above')!.props['data-level'] === 'note' &&
  m.one('blockers-above')!.props.role === undefined;

test('os1 1: the order, most serious first; the decide panel’s reasons no item says', (t) => {
  t.deepEqual(
    [...STOP_ORDER],
    [
      'integrity',
      'unbalanced',
      'unbalancedDocs',
      'lapsed',
      'waitsForOwner',
      'superseded',
      'vatWrongSide',
      'changed',
      'closeStale',
      'couponsShort',
      'cantPost',
      'postsToDisabled',
      'approveBlocked',
    ],
    'the ten, in the plan’s order, and issues 215’s and 327’s'
  );
  t.deepEqual(
    stopReasons({
      postsToDisabled: true,
      integrity: true,
      changed: 1,
      lapsed: false,
      approveBlocked: true,
    }),
    ['integrity', 'changed', 'postsToDisabled', 'approveBlocked'],
    'in STOP_ORDER, whatever order they are given in; false left out'
  );
  t.deepEqual(stopReasons({}), [], 'none: no stop');
  t.deepEqual(
    blockersLeft(
      [
        'block.snapshot',
        'block.invalid',
        'block.stale',
        'block.vatWrongSide',
        'block.postsToDisabled',
      ],
      { integrity: true, vatWrongSide: true, postsToDisabled: true }
    ),
    ['block.invalid', 'block.stale'],
    'said by a shown item: left out; the rest kept, in the panel’s order'
  );
  t.deepEqual(
    blockersLeft(['block.closingStale', 'block.unbalancedDocs'], {}),
    ['block.closingStale', 'block.unbalancedDocs'],
    'nothing shown: all of the panel’s'
  );
  t.deepEqual(
    blockersLeft(
      ['block.stale', 'block.pricingDrift'],
      { changed: true },
      signedNotSaid('differs')
    ),
    ['block.pricingDrift'],
    'a single approval posting differently: its item says the change, not the pricing (verifier v1 FU 1)'
  );
  t.deepEqual(
    blockersLeft(
      ['block.stale', 'block.pricingDrift'],
      { changed: true },
      signedNotSaid('pricing')
    ),
    ['block.stale'],
    'its pricing changed: its item says the pricing, not that the document changed'
  );
  t.deepEqual(
    [signedNotSaid('same'), signedNotSaid('signed')],
    [[], []],
    'no item: nothing to set aside'
  );
  t.end();
});

test('os1 1b (S3-1): the panel’s line is display only: Approve offered or withheld by its blockers alone', async (t) => {
  useSession('en');
  const panel = async (blockers: string[], stopAbove: boolean) => {
    const m = await mountPage(
      path.resolve(__dirname, '../src/components/DecidePanel.vue'),
      {
        props: {
          id: 'APR-0301',
          status: 'pending',
          blockers,
          stopAbove,
          confirm: {
            kind: 'single',
            schemaName: 'JournalEntry',
            name: 'JV-3001',
          },
        },
        mocks: {
          'lib/useApi': {
            api: {
              approvalSettings: async () => ({
                settings: { requireSecondApprover: false },
              }),
              decide: async () => ({ replayed: false }),
            },
            token: () => 'synthetic-token',
            handleError: String,
          },
        },
      }
    );
    await settle(4);
    const b = m.one('approve');
    const out = {
      approve: b ? (b.props.disabled ? 'off' : 'on') : 'hidden',
      line: m.byTest('blockers-above').length,
      box: m.byTest('blockers').length,
      alerts: allNodes(m.root).filter((n) => n.props.role === 'alert').length,
    };
    m.unmount();
    return out;
  };
  t.deepEqual(
    [
      await panel([], false),
      await panel([], true),
      await panel(['block.postsToDisabled'], false),
      await panel(['block.postsToDisabled'], true),
      await panel(['block.stale'], true),
    ],
    [
      { approve: 'on', line: 0, box: 0, alerts: 0 },
      { approve: 'on', line: 0, box: 0, alerts: 0 },
      { approve: 'off', line: 0, box: 1, alerts: 1 },
      { approve: 'off', line: 1, box: 0, alerts: 0 },
      { approve: 'hidden', line: 1, box: 0, alerts: 0 },
    ],
    'no reasons: Approve on, nothing said; reasons: Approve off (hidden when changed), the red box alone or, with the stop above, the muted line'
  );
  t.end();
});

for (const lang of LANGS) {
  const T = (k: string, p?: Any) => translate(lang, k, p);

  test(`os1 2 (${lang}): a single approval: none, one, several; one stop, in order; Approve not offered`, async (t) => {
    // None.
    let m = await mount('ApprovalDetail.vue', 'APR-0301', () => single(), lang);
    try {
      t.equal(stopsOn(m).length, 0, 'nothing wrong: no stop');
      t.equal(
        m.byTest('blockers-above').length + m.byTest('blockers').length,
        0,
        'nothing in the panel either'
      );
      t.ok(approveOffered(m), 'Approve offered');
    } finally {
      m.unmount();
    }

    // One: the record changed outside Pacioli.
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () => single({ snapshotValid: false, effectiveStatus: 'invalid' }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'one stop');
      t.equal(stops[0].props['data-reasons'], 'integrity', 'its one reason');
      t.equal(titleOf(stops[0]), null, 'one reason: no title over it');
      t.equal(
        flat(m.one('integrity-bad')!),
        T('single.integrityBad'),
        'the words its box had'
      );
      t.ok(inside(stops[0], m.one('integrity-bad')), 'inside the stop');
      t.notOk(approveOffered(m), 'Approve not offered');
      t.deepEqual(
        otherAlerts(m, stops[0]),
        [],
        'one alert on the page: the stop'
      );
      t.ok(panelPoints(m), 'the panel: one muted line pointing to the stop');
    } finally {
      m.unmount();
    }

    // Several: integrity, the VAT template's side, a disabled account, and
    // the document's own imbalance.
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          snapshotValid: false,
          vatWrongSide: {
            line: 1,
            tax: 'VAT-10-IN',
            takes: 'VAT-10-OUT',
            sentence: 'server English (never shown)',
            ownerSentence: 'server English (never shown)',
          },
          postsToDisabled: DISABLED,
          snapshot: {
            schemaName: 'JournalEntry',
            name: 'JV-3001',
            date: '2026-06-04',
            accounts: [
              { account: 'Rent', debit: '900.00', credit: '0.00' },
              { account: 'Cash', debit: '0.00', credit: '800.00' },
            ],
          },
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'still one stop');
      t.equal(
        stops[0].props['data-reasons'],
        'integrity unbalancedDocs vatWrongSide postsToDisabled',
        'most serious first'
      );
      t.equal(
        flat(titleOf(stops[0])!),
        T('stop.titleSingle'),
        'two or more: the stop’s title'
      );
      const order = [
        'integrity-bad',
        'doc-unbalanced',
        'vat-wrong-side',
        'posts-to-disabled',
      ];
      const nodes = order.map((id) => m.one(id));
      t.ok(
        nodes.every((n) => inside(stops[0], n)),
        'each reason inside the stop'
      );
      const all = allNodes(stops[0]);
      t.deepEqual(
        nodes.map((n) => all.indexOf(n!)),
        [...nodes.map((n) => all.indexOf(n!))].sort((a, b) => a - b),
        'drawn in that order'
      );
      t.ok(
        flat(m.one('posts-to-disabled')!).startsWith(
          T('disabled.titlePending')
        ),
        'a disabled account: its own first line'
      );
      t.notOk(approveOffered(m), 'Approve not offered');
      t.deepEqual(
        otherAlerts(m, stops[0]),
        [],
        'one alert on the page: the stop'
      );
      t.ok(panelPoints(m), 'the panel: one muted line pointing to the stop');
      t.equal(
        allNodes(m.root).filter(
          (n) => n.props['data-test'] === 'doc-unbalanced'
        ).length,
        1,
        'the imbalance said once (the document card no longer has it)'
      );
    } finally {
      m.unmount();
    }

    // Posts differently and its pricing changed: the item says the first,
    // the panel's leftover the second (verifier os1 v1 FU 1).
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          current: false,
          effectiveStatus: 'stale',
          postsDifferently: {
            account: 'Cash',
            party: null,
            approved: 'Cr $900.00',
            now: 'Cr $950.00',
          },
          pricingDrift: ['loyalty program Club (sample) is disabled'],
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(
        stops[0]?.props['data-reasons'],
        'changed approveBlocked',
        'both: the change, then what the item doesn’t say'
      );
      t.ok(m.byTest('posts-differently').length === 1, 'the change’s words');
      t.equal(
        flat(m.one('stop-blockers')!),
        `${T('decide.blocked')}${T('block.pricingDrift')}`,
        'the pricing, in the panel’s words'
      );
    } finally {
      m.unmount();
    }

    // Exactly two: the VAT template's side and a disabled account.
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          vatWrongSide: {
            line: 1,
            tax: 'VAT-10-IN',
            takes: 'VAT-10-OUT',
            sentence: 'server English (never shown)',
            ownerSentence: 'server English (never shown)',
          },
          postsToDisabled: DISABLED,
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(
        stops[0]?.props['data-reasons'],
        'vatWrongSide postsToDisabled',
        'two reasons, in order'
      );
      t.equal(
        flat(titleOf(stops[0])!),
        T('stop.titleSingle'),
        'two already take the title and the list'
      );
      t.equal(
        allNodes(stops[0]).filter((n) => n.tag === 'li' && n.props['data-stop'])
          .length,
        2,
        'one item each'
      );
    } finally {
      m.unmount();
    }

    // Decided, its signature failing (invalid): no decide panel, so no
    // "Approve is not offered" in the stop either.
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          status: 'approved',
          effectiveStatus: 'invalid',
          decision: {
            decision: 'approve',
            approverId: 'Lan Sample',
            approverKind: 'human',
            reason: 'ok (sample)',
            decidedAt: '2026-06-04T03:00:00.000Z',
            signatureValid: false,
          },
        }),
      lang
    );
    try {
      t.equal(m.byTest('decide').length, 0, 'decided: no decide panel');
      t.equal(
        m.byTest('stop-blockers').length,
        0,
        'so the stop doesn’t say Approve is not offered'
      );
    } finally {
      m.unmount();
    }

    // Approved, then lapsed: it posts nothing.
    m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          status: 'approved',
          effectiveStatus: 'lapsed',
          decision: {
            decision: 'approve',
            approverId: 'Lan Sample',
            approverKind: 'human',
            reason: 'ok (sample)',
            decidedAt: '2026-06-04T03:00:00.000Z',
            signatureValid: true,
          },
          lapsed: {
            code: 'PERIOD_LOCKED',
            at: '2026-06-05T03:00:00.000Z',
            by: 'sample-agent',
            discarded: { schemaName: 'JournalEntry', name: 'JV-3001' },
          },
          postsToDisabled: DISABLED,
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'lapsed: one stop');
      t.equal(
        stops[0].props['data-reasons'],
        'lapsed',
        'lapsed alone: a disabled account doesn’t matter once it posts nothing (as before)'
      );
      t.ok(
        flat(m.one('lapsed')!).startsWith(T('lapsed.title')),
        'its own first line'
      );
      // Product/UX os1 S4-2, after ga8's spans: the sentence's document
      // number and dates each stay on one line.
      const what = m.one('lapsed-what')!;
      const whole = allNodes(what)
        .filter((n) =>
          String(n.props.class ?? '').includes('whitespace-nowrap')
        )
        .map((n) => flat(n));
      const isoIn = flat(what).match(/\d{4}-\d{2}-\d{2}/g) ?? [];
      t.ok(
        whole.includes('JV-3001') && isoIn.every((d) => whole.includes(d)),
        `the document number and any ISO date whole: ${JSON.stringify(whole)}`
      );
    } finally {
      m.unmount();
    }
    t.end();
  });

  test(`414 (${lang}): approved, and waits for the owner: its own stop, on both pages; a lapse says only the lapse`, async (t) => {
    const decision = {
      decision: 'approve',
      approverId: 'Mai Sample',
      approverKind: 'human',
      reason: 'ok (sample)',
      decidedAt: '2026-06-04T03:00:00.000Z',
      signatureValid: true,
    };
    for (const [file, id, row] of [
      ['ApprovalDetail.vue', 'APR-0301', single],
      ['BatchDetail.vue', 'APB-0201', batch],
    ] as const)
      for (const why of ['tap', 'peopleConfirmed'] as const) {
        const m = await mount(
          file,
          id,
          () =>
            row({
              status: 'approved',
              effectiveStatus: 'approved',
              decision,
              waitsForOwner: { approver: 'Mai Sample', since: null, why },
            }),
          lang
        );
        try {
          const stops = stopsOn(m);
          t.deepEqual(
            stops.map((s) => s.props['data-reasons']),
            ['waitsForOwner'],
            `${file} ${why}: one stop`
          );
          t.equal(m.one('waits-for-owner')?.props['data-why'], why);
          t.ok(
            flat(m.one('waits-for-owner')!).includes(
              T(`approval.waitsForOwner.${why}`, { approver: 'Mai Sample' })
            ),
            `${file} ${why}: in a person's words`
          );
        } finally {
          m.unmount();
        }
      }
    const m = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      () =>
        single({
          status: 'approved',
          effectiveStatus: 'lapsed',
          decision,
          lapsed: {
            code: 'APPROVER_BROWSER_ENDED',
            at: '2026-06-05T03:00:00.000Z',
            by: 'Sample Owner',
            discarded: { schemaName: 'JournalEntry', name: 'JV-3001' },
          },
          waitsForOwner: { approver: null, since: null, why: 'tap' },
        }),
      lang
    );
    try {
      t.deepEqual(
        stopsOn(m).map((s) => s.props['data-reasons']),
        ['lapsed'],
        'lapsed: the lapse alone'
      );
    } finally {
      m.unmount();
    }
    t.end();
  });

  test(`os1 3 (${lang}): a batch: none, several in order, superseded alone; Approve not offered`, async (t) => {
    let m = await mount('BatchDetail.vue', 'APB-0201', () => batch(), lang);
    try {
      t.equal(stopsOn(m).length, 0, 'nothing wrong: no stop');
      t.equal(
        m.byTest('blockers-above').length + m.byTest('blockers').length,
        0,
        'nothing in the panel either'
      );
      t.ok(approveOffered(m), 'Approve offered');
    } finally {
      m.unmount();
    }

    const unbalancedSummary = {
      ...batch().summary,
      unbalanced: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-2002',
          debit: '100.00',
          credit: '90.00',
        },
      ],
    };
    const changedItem = {
      schemaName: 'JournalEntry',
      name: 'JV-2001',
      status: 'changed',
    };
    // Several: a document that doesn't balance, one changed, a disabled
    // account.
    m = await mount(
      'BatchDetail.vue',
      'APB-0201',
      () =>
        batch({
          effectiveStatus: 'stale',
          notCurrent: [changedItem],
          postsToDisabled: DISABLED,
          summary: unbalancedSummary,
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'one stop');
      t.equal(
        stops[0].props['data-reasons'],
        'unbalancedDocs changed postsToDisabled',
        'most serious first'
      );
      t.equal(
        flat(titleOf(stops[0])!),
        T('stop.titleBatch'),
        'the batch’s title'
      );
      const order = ['unbalanced-docs', 'not-current', 'posts-to-disabled'];
      const nodes = order.map((id) => m.one(id));
      t.ok(
        nodes.every((n) => inside(stops[0], n)),
        'each inside the stop'
      );
      const all = allNodes(stops[0]);
      const at = nodes.map((n) => all.indexOf(n!));
      t.deepEqual(
        at,
        [...at].sort((x, y) => x - y),
        'drawn in that order'
      );
      t.ok(
        flat(m.one('not-current')!).startsWith(
          T('batch.notCurrent', { count: 1 })
        ),
        'changed: its own first line'
      );
      t.ok(
        flat(m.one('unbalanced-docs')!).startsWith(
          T('batch.unbalancedDocs', { count: 1 })
        ),
        'unbalanced documents: its own first line, no ⚠'
      );
      t.ok(
        flat(m.one('posts-to-disabled')!).startsWith(
          T('disabled.titlePending')
        ),
        'a disabled account: its own first line'
      );
      t.equal(m.byTest('stop-blockers').length, 0, 'nothing left unsaid');
      t.notOk(approveOffered(m), 'Approve not offered');
      t.deepEqual(
        otherAlerts(m, stops[0]),
        [],
        'one alert on the page: the stop'
      );
      t.ok(panelPoints(m), 'the panel: one muted line pointing to the stop');
    } finally {
      m.unmount();
    }

    // The batch fails its integrity check (so it is invalid, where the
    // disabled-account box never showed): integrity first, and the panel's
    // own reason for the account under "Approve is not offered:".
    m = await mount(
      'BatchDetail.vue',
      'APB-0201',
      () =>
        batch({
          effectiveStatus: 'invalid',
          integrity: { ok: false, problem: 'JV-2002 does not hash (sample)' },
          notCurrent: [changedItem],
          postsToDisabled: DISABLED,
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'one stop');
      t.equal(
        stops[0].props['data-reasons'],
        'integrity changed approveBlocked',
        'integrity first; the panel’s leftover last'
      );
      t.equal(
        flat(m.one('integrity-bad')!),
        T('batch.integrityBad', { problem: 'JV-2002 does not hash (sample)' }),
        'integrity: the words its box had'
      );
      t.equal(
        flat(m.one('stop-blockers')!),
        `${T('decide.blocked')}${T('block.postsToDisabled')}`,
        'the panel’s words for what no item says'
      );
      t.notOk(approveOffered(m), 'Approve not offered');
      t.deepEqual(
        otherAlerts(m, stops[0]),
        [],
        'one alert on the page: the stop'
      );
      t.ok(panelPoints(m), 'the panel: one muted line pointing to the stop');
    } finally {
      m.unmount();
    }

    // Superseded: only that, though a document changed (r29, as before).
    m = await mount(
      'BatchDetail.vue',
      'APB-0201',
      () =>
        batch({
          effectiveStatus: 'superseded',
          supersededBy: 'APB-0202',
          notCurrent: [
            { schemaName: 'JournalEntry', name: 'JV-2001', status: 'changed' },
          ],
        }),
      lang
    );
    try {
      const stops = stopsOn(m);
      t.equal(stops.length, 1, 'one stop');
      t.equal(stops[0].props['data-reasons'], 'superseded', 'superseded alone');
      t.equal(
        flat(m.one('superseded')!),
        `${T('batch.superseded')} APB-0202`,
        'its words and the newer batch'
      );
      t.notOk(approveOffered(m), 'nothing to decide');
      t.equal(m.byTest('decide').length, 0, 'no decide panel');
      t.equal(
        m.byTest('review-aside').length,
        0,
        'no empty side panel (Product/UX os1 S4-1)'
      );
      t.equal(
        m.one('review-layout')?.props['data-aside'],
        'none',
        'the review takes the width'
      );
    } finally {
      m.unmount();
    }
    t.end();
  });
}

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});

for (const lang of LANGS)
  test(`issue 138 (${lang}): a household’s year start draft: not needed, with its own way out`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const stale = {
      code: 'CLOSING_YEAR_START_HOUSEHOLD',
      since: 'this company is a household business on 2027-01-01',
    };
    for (const status of ['pending', 'approved'] as const) {
      const m = await mount(
        'ApprovalDetail.vue',
        'APR-0301',
        () => single({ status, effectiveStatus: 'stale', closingStale: stale }),
        lang
      );
      try {
        const box = m.one('household-year-start');
        t.ok(box, `${status}: said`);
        const text = box ? flat(box) : '';
        t.ok(
          text.includes(T('signedPosting.householdYearStartTitle')) &&
            text.includes(
              T(
                status === 'approved'
                  ? 'signedPosting.householdYearStartWayOutApproved'
                  : 'signedPosting.householdYearStartWayOut'
              )
            ),
          `${status}: what it is and the way out`
        );
        t.equal(
          m.byTest('closing-stale').length,
          0,
          `${status}: no word of drafting the close again`
        );
        t.notOk(approveOffered(m), `${status}: Approve not offered`);
      } finally {
        m.unmount();
      }
    }
    t.end();
  });

/** v0.4.64's check, BN: what a tab that was left open says on return. */
async function leftOpen(
  file: string,
  id: string,
  first: Any,
  then: () => Any,
  see: (m: Page, comeBack: (seconds: number) => Promise<void>) => Promise<void>
) {
  // The page's stub of the document is there once a page was mounted.
  (await mount(file, id, () => first, 'en')).unmount();
  const doc = (globalThis as Any).document;
  const kept = [
    doc.addEventListener,
    doc.removeEventListener,
    doc.visibilityState,
    Date.now,
  ];
  const on = new Set<() => void>();
  let ahead = 0;
  doc.addEventListener = (type: string, f: () => void) =>
    type === 'visibilitychange' && on.add(f);
  doc.removeEventListener = (_: string, f: () => void) => on.delete(f);
  Date.now = () => (kept[3] as () => number)() + ahead;
  let row = () => first;
  const m = await mount(file, id, () => row(), 'en');
  try {
    row = then;
    await see(m, async (seconds) => {
      ahead += seconds * 1000;
      for (const state of ['hidden', 'visible']) {
        doc.visibilityState = state;
        [...on].forEach((f) => f());
        await settle(8);
      }
    });
  } finally {
    m.unmount();
    [
      doc.addEventListener,
      doc.removeEventListener,
      doc.visibilityState,
      Date.now,
    ] = kept as Any;
  }
  return on.size;
}
const revokedLapse = (by: string) => ({
  effectiveStatus: 'lapsed',
  status: 'approved',
  decision: {
    decision: 'approved',
    approverId: 'Mai Sample',
    approverKind: 'human',
    reason: 'ok',
    decidedAt: '2026-06-04T03:00:00.000Z',
  },
  lapsed: {
    at: '2026-06-04T04:00:00.000Z',
    code: 'APPROVER_REVOKED',
    by: null,
    message: `Mai Sample's sign-in was revoked by ${by}`,
    discarded: { schemaName: 'JournalEntry', name: 'JV-3001' },
  },
});

test('BN: a tab that was open before reads again when it is seen', async (t) => {
  for (const [file, id, row] of [
    ['BatchDetail.vue', 'APB-0201', batch],
    ['ApprovalDetail.vue', 'APR-0301', single],
  ] as [string, string, typeof batch][]) {
    let asked = 0;
    let now: Any = row(revokedLapse('Lan Sample'));
    let meanwhile: () => unknown = () => undefined;
    const left = await leftOpen(
      file,
      id,
      row(),
      () => {
        asked++;
        meanwhile();
        meanwhile = () => undefined;
        return now;
      },
      async (m, comeBack) => {
        await comeBack(5);
        t.deepEqual([asked, approveOffered(m)], [0, true], 'not at a glance');
        t.equal(m.text('looked-again'), '');
        const doc = (globalThis as Any).document;
        const find = doc.querySelector;
        doc.querySelector = () => ({});
        await comeBack(60);
        doc.querySelector = find;
        t.equal(asked, 0, 'not under an open question');
        meanwhile = () => (doc.querySelector = () => ({}));
        await comeBack(60);
        doc.querySelector = find;
        t.deepEqual(
          [asked, approveOffered(m), m.text('looked-again')],
          [1, true, ''],
          'nor under one that was opened while it read'
        );
        asked = 0;
        const lapsed = now;
        now = { ...row(), requestedAt: '2026-06-04T03:30:00.000Z' };
        await comeBack(60);
        t.deepEqual(
          [asked, m.text('looked-again')],
          [1, ''],
          'the state is the same: nothing is said'
        );
        [asked, now] = [0, lapsed];
        await comeBack(60);
        t.equal(asked, 1, file);
        t.notOk(approveOffered(m), 'Approve is gone');
        t.match(m.text('lapsed'), /revoked by Lan Sample/);
        t.equal(m.one('looked-again')!.props.role, 'status');
        t.equal(
          m.text('looked-again'),
          'This request has changed. It is now: Lapsed',
          'said to a screen reader'
        );
        t.equal(
          m.text('lapsed-again'),
          'Ask your agent to request approval again.'
        );
        await comeBack(60);
        t.equal(asked, 1, 'nothing can change here any more');
      }
    );
    t.equal(left, 0, 'and listens no more');

    await leftOpen(
      file,
      id,
      row(),
      () => {
        throw new Error('no connection');
      },
      async (m, comeBack) => {
        await comeBack(60);
        t.ok(approveOffered(m), 'no answer: what was read stays');
        t.notOk(flat(m.root).includes('no connection'));
      }
    );
  }
  t.end();
});

test('BN: an answer from before the page’s own change isn’t shown', async (t) => {
  let page = 'waits';
  const read = (meanwhile: () => void) => () => {
    meanwhile();
    return Promise.resolve(() => void (page = 'as it was read'));
  };
  const change = () => void (page = 'approved here');
  await lookOnce(() => page, read(change));
  t.equal(page, 'approved here');
  await lookOnce(
    () => page,
    read(() => undefined)
  );
  t.equal(page, 'as it was read');
  t.end();
});

test('BN: a till’s batch whose approver was revoked: the way to its session', async (t) => {
  for (const [lang, again] of [
    ['en', 'Ask for approval again on its till session page.'],
    ['vi', null],
    ['pl', null],
  ] as [Lang, string | null][]) {
    useSession(lang);
    const page = await mountPage(
      path.join(pages, '../components/LapsedNote.vue'),
      {
        props: {
          batch: true,
          again: 'till',
          tillSession: 'TS-1',
          ...revokedLapse('Lan Sample'),
        },
      }
    );
    const said = page.text('lapsed-again');
    if (again) t.equal(said, `${again} TS-1`);
    t.equal(page.one('lapsed-till-link')?.props.href, '/till/sessions/TS-1');
    page.unmount();
  }
  t.end();
});
