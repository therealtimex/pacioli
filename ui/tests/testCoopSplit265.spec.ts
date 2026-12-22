import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import { citReturnCsv } from '../src/lib/citReturn';
import * as download from '../src/lib/download';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task co1 (issue 265), on synthetic data, the API mocked: a cooperative's
 * distribution says an accountant checks its split first, on its page, its
 * approval and its batch's; Approve stays; a viewer reads the fact alone.
 * And the CIT return's [B4] says purchases paid in cash aren't checked.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const said = (lang: Lang, key: string, entry = '') =>
  words(lang)[`dist.check.${key}`].replace('{entry}', entry);

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang, role: 'approver' | 'viewer') {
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
    role,
    name: role === 'viewer' ? 'Sample Viewer' : 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample-coop',
      name: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
}

const SPLIT = { fiscalYear: '2026', note: 'the server’s English' };
const approval = (o: Record<string, unknown> = {}): Any => ({
  id: 'APR-0265',
  kind: 'single',
  schemaName: 'JournalEntry',
  name: 'JV-0042',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  current: true,
  snapshotValid: true,
  contentHash: 'c'.repeat(64),
  currentContentHash: 'c'.repeat(64),
  documentStatus: 'Draft',
  requestedBy: 'sample-agent',
  requestReason: 'The year’s distribution',
  requestedAt: '2027-01-15T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: null,
  posted: null,
  lapsed: null,
  submitRefusals: [],
  imbalance: null,
  snapshot: {
    schemaName: 'JournalEntry',
    name: 'JV-0042',
    date: '2027-01-15',
    entryType: 'Journal Entry',
    referenceNumber: 'Income distribution 2026',
    accounts: [
      { account: '4211', debit: '70000000.00', credit: '0.00' },
      { account: '3388-01', debit: '0.00', credit: '70000000.00' },
    ],
  },
  posting: null,
  postingChecked: false,
  postsDifferently: null,
  overview: {
    kind: 'journal',
    documents: 1,
    postedCount: 0,
    byType: [],
    total: { amount: '70000000.00', currency: 'VND' },
    parties: { first: null, more: 0 },
    dateRange: { from: '2027-01-15', to: '2027-01-15' },
  },
  distributionSplit: SPLIT,
  ...o,
});
const batch = (o: Record<string, unknown> = {}): Any => ({
  id: 'APB-0265',
  kind: 'batch',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  batchHash: 'b'.repeat(64),
  integrity: { ok: true },
  documents: 0,
  posted: 0,
  summary: {
    bySchema: {},
    dateRange: { from: '2027-01-15', to: '2027-01-15' },
    accounts: [],
    totals: { debit: '0.00', credit: '0.00' },
    balanced: true,
    unbalanced: [],
    partial: [],
  },
  requestedBy: 'sample-agent',
  requestReason: 'January (sample)',
  requestedAt: '2027-01-15T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: null,
  lapsed: null,
  submitRefusals: [],
  notCurrent: [],
  items: [],
  distributionSplits: [
    { schemaName: 'JournalEntry', name: 'JV-0042', ...SPLIT },
  ],
  ...o,
});
const year = (entries: Any[] = []): Any => ({
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  years: [{ year: '2026', fromDate: '2026-01-01', toDate: '2026-12-31' }],
  inProgress: false,
  currency: 'VND',
  note: '',
  distribution: null,
  refusal: { code: 'DISTRIBUTION_NOTHING', message: 'nothing' },
  entries,
});

async function mount(
  pageName: 'ApprovalDetail' | 'BatchDetail' | 'IncomeDistribution',
  row: Any,
  lang: Lang,
  role: 'approver' | 'viewer' = 'approver'
) {
  useSession(lang, role);
  const page = await mountPage(path.join(pages, `${pageName}.vue`), {
    route:
      pageName === 'IncomeDistribution'
        ? '/income-distribution?year=2026'
        : `/a/${String(row.id)}`,
    props: row.id ? { id: row.id } : {},
    mocks: {
      'lib/useApi': {
        api: {
          getApproval: async () => ({ approval: row }),
          getBatch: async () => ({ batch: row }),
          getBatchItems: async () => ({ batch: row }),
          listInbox: async () => ({ requests: [], waitingCount: 0 }),
          approvalSettings: async () => ({
            settings: {
              requireSecondApprover: false,
              purchaseOrderApprovalAbove: null,
            },
          }),
          view: async () => ({
            rows: [],
            actions: [],
            incomeDistribution: row,
          }),
          waitingCount: async () => 0,
        },
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}
type Page = Awaited<ReturnType<typeof mount>>;
const read = (page: Page) => ({
  level: page.one('dist-check')?.props['data-level'],
  fact: flat(page.one('dist-check-fact')),
  act: flat(page.one('dist-check-act')),
});

test('265: the approval says to have the split checked first; Approve stays', async (t) => {
  for (const lang of LANGS) {
    const page = await mount('ApprovalDetail', approval(), lang);
    try {
      t.deepEqual(
        read(page),
        {
          level: 'attention',
          fact: said(lang, 'fact'),
          act: said(lang, 'approval'),
        },
        lang
      );
      t.ok(
        flat(page.one('dist-check')).includes(said(lang, 'title')),
        `${lang}: its title`
      );
      t.equal(
        page.one('approve')?.props.disabled,
        false,
        `${lang}: Approve stays`
      );
    } finally {
      page.unmount();
    }
  }
  for (const [row, role, act, what] of [
    [approval(), 'viewer', '', 'a viewer: the fact alone'],
    [
      approval({ status: 'approved', effectiveStatus: 'approved' }),
      'approver',
      said('en', 'approved'),
      'approved, not posted: ask the agent to wait',
    ],
  ] as const) {
    const page = await mount('ApprovalDetail', row, 'en', role);
    try {
      t.deepEqual(
        [read(page).fact, read(page).act],
        [said('en', 'fact'), act],
        what
      );
    } finally {
      page.unmount();
    }
  }
  const none = await mount(
    'ApprovalDetail',
    approval({ distributionSplit: undefined }),
    'en'
  );
  try {
    t.equal(none.one('dist-check'), null, 'no mark: no notice');
  } finally {
    none.unmount();
  }
  t.end();
});

test('265: a batch names the distribution to be checked', async (t) => {
  for (const lang of LANGS) {
    const page = await mount('BatchDetail', batch(), lang);
    try {
      t.deepEqual(
        [
          flat(page.one('dist-check-document')),
          read(page).fact,
          read(page).act,
        ],
        ['JV-0042', said(lang, 'fact'), said(lang, 'batch', 'JV-0042')],
        lang
      );
    } finally {
      page.unmount();
    }
  }
  const approved = await mount(
    'BatchDetail',
    batch({ status: 'approved', effectiveStatus: 'approved' }),
    'en'
  );
  try {
    t.equal(read(approved).act, said('en', 'approved'), 'approved, not posted');
  } finally {
    approved.unmount();
  }
  const none = await mount(
    'BatchDetail',
    batch({ distributionSplits: undefined }),
    'en'
  );
  try {
    t.equal(none.one('dist-check'), null, 'no mark: no notice');
  } finally {
    none.unmount();
  }
  t.end();
});

test('265: the page says it first; a posted year: before members are paid', async (t) => {
  const posted = {
    name: 'JV-0040',
    date: '2027-01-15',
    status: 'posted',
    approval: null,
    stale: null,
  };
  for (const lang of LANGS) {
    const page = await mount('IncomeDistribution', year([posted]), lang);
    try {
      t.deepEqual(
        [
          flat(page.one('dist-check-preview')),
          read(page).fact,
          read(page).act,
          flat(page.one('dist-check-posted')),
        ],
        [
          words(lang)['dist.preview'],
          said(lang, 'fact'),
          said(lang, 'page'),
          said(lang, 'posted', 'JV-0040'),
        ],
        lang
      );
    } finally {
      page.unmount();
    }
  }
  const draft = await mount(
    'IncomeDistribution',
    year([{ ...posted, status: 'draft' }]),
    'en'
  );
  try {
    t.equal(draft.one('dist-check-posted'), null, 'a draft only: not said');
  } finally {
    draft.unmount();
  }
  const viewer = await mount(
    'IncomeDistribution',
    year([posted]),
    'en',
    'viewer'
  );
  try {
    t.deepEqual(
      [
        read(viewer).fact,
        viewer.one('dist-check-act'),
        viewer.one('dist-check-posted'),
      ],
      [said('en', 'fact'), null, null],
      'a viewer: the fact alone'
    );
  } finally {
    viewer.unmount();
  }
  t.end();
});

test('co1: [B4] says purchases paid in cash aren’t checked, on the sheet and in the CSV', async (t) => {
  const { CIT_RETURN_PAYABLE } = await import('../gallery/sample/citReturn');
  const sheet = path.resolve(__dirname, '../src/components/CitReturnSheet.vue');
  const b4 = CIT_RETURN_PAYABLE.indicators.find((i) => i.id === 'B4');
  t.ok(b4?.notChecked, 'the sample has the server’s sentence');
  for (const lang of LANGS) {
    useSession(lang, 'approver');
    const page = await mountPage(sheet, {
      route: '/cit-return',
      props: { ret: CIT_RETURN_PAYABLE },
    });
    try {
      t.equal(
        flat(page.one('cit-return-b4-cash')),
        words(lang)['citReturn.b4.cash'],
        lang
      );
    } finally {
      page.unmount();
    }
  }
  t.ok(
    citReturnCsv(CIT_RETURN_PAYABLE)
      .split('\r\n')
      .some((l) => l.startsWith('notChecked,B4,')),
    'the CSV: beside the indicators'
  );
  t.end();
});

test('cleanup: the session and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
