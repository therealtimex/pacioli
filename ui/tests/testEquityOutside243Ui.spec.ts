/**
 * Issue 243 piece 3 (Product/UX PRODUCTUX-243): the Balance Sheet's notice
 * for equity kept under Liabilities or Assets, and the owner's "Add an
 * Equity group" dialog; Month end's reminder linking to it.
 * - One attention notice, one line per account (its ledger, where, its
 *   balance on the sheet's date); the way out said once.
 * - Case B (no Equity group): the owner's button and dialog; an approver
 *   is told the owner adds it; a viewer gets the fact only.
 * - The dialog sends `addEquityGroup: true` as the owner; on success, or
 *   NOTHING_TO_ADD, the sheet is read again and a polite line says so; any
 *   other refusal stays in the dialog.
 * - S3-1: a balance moved since is a note, without the way out.
 * Made-up figures.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/apiError';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const BS = path.join(pages, 'BalanceSheet.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

const section = (accounts: Any[], total: string) => ({ accounts, total });
const INDIA = {
  equityGroup: false,
  addEquityGroup: {
    root: 'Equity',
    accounts: ['Equity Share Capital', 'Other Equity'],
  },
  accounts: [
    {
      account: 'Shareholders Funds',
      rootType: 'Liability',
      parentAccount: 'Capital Account',
      balance: '1000.00',
      balanceToday: '1000.00',
      movedSince: false,
    },
  ],
};
const CASE_A = { equityGroup: true, accounts: INDIA.accounts };
const MOVED = {
  equityGroup: true,
  accounts: [{ ...INDIA.accounts[0], balanceToday: '0.00', movedSince: true }],
};
const sheet = (equityOutside: Any) => ({
  date: '2027-03-31',
  periodStart: '2026-04-01',
  currency: 'INR',
  asset: section(
    [{ account: 'Sample Bank', level: 1, isGroup: false, balance: '1000.00' }],
    '1000.00'
  ),
  liability: section(
    [
      {
        account: 'Shareholders Funds',
        level: 1,
        isGroup: false,
        balance: '1000.00',
      },
    ],
    '1000.00'
  ),
  equity: {
    ...section([], '0.00'),
    accountsTotal: '0.00',
    profitBroughtForward: '0.00',
    profitForPeriod: '0.00',
    comparative: null,
  },
  totalAsset: '1000.00',
  totalLiability: '1000.00',
  totalEquity: '0.00',
  totalLiabilityAndEquity: '1000.00',
  balanced: true,
  ledger: { from: '2026-04-01', to: '2027-03-31' },
  comparative: null,
  ...(equityOutside ? { equityOutside } : {}),
});

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
const calls: { what: string; args: Any }[] = [];
let answerNow: Any = INDIA;
let refuse: ApiError | null = null;
function mocks(
  lang: 'en' | 'vi',
  role: 'approver' | 'viewer',
  credential: string | null
) {
  if (!shared) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    saved = { ...shared.session };
  }
  Object.assign(shared.session, {
    role,
    credential,
    name: 'Owner A (sample)',
    lang,
    companyView: null,
  });
  calls.length = 0;
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api: {
        view: async (_tk: string, route: string, q: Any = {}) => {
          calls.push({ what: `view:${route}`, args: q });
          if (route === 'balance-sheet')
            return { balanceSheet: sheet(answerNow) };
          if (route === 'dimensions') return { costCenters: [], projects: [] };
          return {};
        },
        setApprovalSettings: async (_tk: string, body: Any) => {
          calls.push({ what: 'settings', args: body });
          if (refuse) throw refuse;
          answerNow = CASE_A;
          return { changed: true };
        },
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) => (e as Error).message,
    },
  };
}
const w = (lang: 'en' | 'vi', key: string, p: Record<string, string> = {}) =>
  translate(lang, key, p);
const mount = (lang: 'en' | 'vi', who: 'owner' | 'approver' | 'viewer') =>
  mountPage(BS, {
    route: '/bs?date=2027-03-31',
    mocks: mocks(
      lang,
      who === 'viewer' ? 'viewer' : 'approver',
      who === 'owner' ? 'owner' : who === 'approver' ? 'APC-0002' : 'APC-0001'
    ),
  });

test('setup: the page compiles afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

test('case B, the owner: one notice first in the sheet, the account with its ledger, the button', async (t) => {
  answerNow = INDIA;
  refuse = null;
  const m = await mount('en', 'owner');
  try {
    const notice = m.one('bs-equity-open');
    t.ok(notice, 'the notice');
    t.equal(
      m.byTest('bs-equity-outside').length,
      1,
      'one notice for all the accounts'
    );
    const order = allNodes(m.root)
      .map((n) => n.props['data-test'])
      .filter((d) => d === 'bs-equity-outside' || d === 'bs-balanced');
    t.deepEqual(
      order,
      ['bs-equity-outside', 'bs-balanced'],
      'above the balanced note'
    );
    t.equal(
      flat(m.one('bs-equity-account')),
      `Shareholders Funds ${w('en', 'bs.equityOut.underLiabilities')}: 1,000.00`
    );
    const a = allNodes(m.one('bs-equity-account')!).find((n) => n.tag === 'a');
    t.ok(
      decodeURIComponent(
        String(a?.props.href ?? '').replace(/\+/g, ' ')
      ).includes('account=Shareholders Funds'),
      'the account links to its ledger'
    );
    t.ok(
      String(a?.props.class ?? '').includes('link'),
      'the ledger link looks clickable'
    );
    t.equal(
      flat(m.one('bs-equity-way')),
      w('en', 'bs.equityOut.wayNoGroupOwner', {
        counting: w('en', 'bs.equityOut.countDebt'),
      })
    );
    t.equal(flat(m.one('bs-equity-add')), w('en', 'bs.equityOut.addButton'));
  } finally {
    m.unmount();
  }
});

test('case B: an approver is told the owner adds it, no button; a viewer gets the fact only', async (t) => {
  answerNow = INDIA;
  const ap = await mount('en', 'approver');
  try {
    t.equal(
      flat(ap.one('bs-equity-way')),
      w('en', 'bs.equityOut.wayNoGroupApprover', {
        counting: w('en', 'bs.equityOut.countDebt'),
      })
    );
    t.notOk(ap.one('bs-equity-add'), 'no button');
  } finally {
    ap.unmount();
  }
  const v = await mount('en', 'viewer');
  try {
    t.ok(v.one('bs-equity-account'), 'the account');
    t.notOk(v.one('bs-equity-way'), 'no way out');
    t.notOk(v.one('bs-equity-add'), 'no button');
  } finally {
    v.unmount();
  }
});

test('the dialog: what it adds; adding sends the owner’s request, reads the sheet again, case A in place', async (t) => {
  answerNow = INDIA;
  refuse = null;
  const m = await mount('en', 'owner');
  try {
    (m.one('bs-equity-add')!.props.onClick as () => void)();
    await settle();
    t.deepEqual(
      allNodes(m.one('bs-equity-plan')!)
        .filter((n) => n.tag === 'li')
        .map(flat),
      ['Equity Share Capital', 'Other Equity'],
      'the accounts beneath the group'
    );
    t.ok(flat(m.one('bs-equity-plan')).startsWith('Equity'), 'the group');
    (m.one('bs-equity-send')!.props.onClick as () => void)();
    await settle();
    const sent = calls.find((c) => c.what === 'settings')!.args;
    t.deepEqual(
      [sent.addEquityGroup, sent.approverKind, sent.approverId],
      [true, 'human', 'Owner A (sample)']
    );
    t.equal(
      calls.filter((c) => c.what === 'view:balance-sheet').length,
      2,
      'the sheet read again'
    );
    t.equal(
      flat(m.one('bs-equity-way')),
      w('en', 'bs.equityOut.way', {
        counting: w('en', 'bs.equityOut.countDebt'),
      }),
      'case A'
    );
    t.notOk(m.one('bs-equity-add'), 'no button now');
    t.equal(
      flat(m.one('bs-equity-done')),
      w('en', 'bs.equityOut.added', { group: 'Equity' })
    );
  } finally {
    m.unmount();
  }
});

test('the dialog: already added elsewhere is success; another refusal stays in the dialog', async (t) => {
  answerNow = INDIA;
  refuse = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'already', {
    reason: 'NOTHING_TO_ADD',
  });
  const m = await mount('en', 'owner');
  try {
    (m.one('bs-equity-add')!.props.onClick as () => void)();
    await settle();
    (m.one('bs-equity-send')!.props.onClick as () => void)();
    await settle();
    t.equal(
      flat(m.one('bs-equity-done')),
      w('en', 'bs.equityOut.alreadyThere')
    );
  } finally {
    m.unmount();
  }
  answerNow = INDIA;
  refuse = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'Not this chart (sample).',
    {
      reason: 'UNKNOWN_CHART',
    }
  );
  const r = await mount('en', 'owner');
  try {
    (r.one('bs-equity-add')!.props.onClick as () => void)();
    await settle();
    (r.one('bs-equity-send')!.props.onClick as () => void)();
    await settle();
    t.equal(flat(r.one('bs-equity-error')), 'Not this chart (sample).');
    t.ok(r.one('bs-equity-plan'), 'still in the dialog');
    t.notOk(r.one('bs-equity-done'));
  } finally {
    r.unmount();
    refuse = null;
  }
});

test('S3-1: an older sheet, the balance moved since: a note, no way out; and in Vietnamese', async (t) => {
  answerNow = MOVED;
  const m = await mount('vi', 'owner');
  try {
    t.notOk(m.one('bs-equity-open'), 'no attention notice');
    t.equal(
      flat(m.one('bs-equity-moved')),
      w('vi', 'bs.equityOut.movedSince', {
        account: 'Shareholders Funds',
        balance: '1.000,00',
      }).replace(/\s+/g, ' ')
    );
    t.notOk(m.one('bs-equity-way'));
  } finally {
    m.unmount();
  }
  answerNow = null;
  const none = await mount('en', 'owner');
  try {
    t.notOk(none.one('bs-equity-outside'), 'nothing to say: no notice');
  } finally {
    none.unmount();
  }
});

test('the way out names only the kind of balance shown; moved accounts share one note', async (t) => {
  answerNow = {
    equityGroup: true,
    accounts: [{ ...INDIA.accounts[0], rootType: 'Asset' }],
  };
  const assets = await mount('en', 'owner');
  try {
    t.equal(
      flat(assets.one('bs-equity-way')),
      w('en', 'bs.equityOut.way', {
        counting: w('en', 'bs.equityOut.countAssets'),
      })
    );
  } finally {
    assets.unmount();
  }
  answerNow = {
    equityGroup: true,
    accounts: [
      ...MOVED.accounts,
      {
        ...INDIA.accounts[0],
        account: 'Reserves and Surplus',
        balanceToday: '0.00',
        movedSince: true,
      },
    ],
  };
  const moved = await mount('en', 'owner');
  try {
    t.equal(moved.byTest('bs-equity-moved').length, 1, 'one note');
    t.ok(flat(moved.one('bs-equity-moved')).includes('Shareholders Funds'));
    t.ok(flat(moved.one('bs-equity-moved')).includes('Reserves and Surplus'));
  } finally {
    moved.unmount();
  }
});

test('Month end: a reminder apart from ready, linking to the Balance Sheet’s notice at the period’s end', async (t) => {
  const check = (equityOutsideEquity?: Any) => ({
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
    currency: 'INR',
    ready: true,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-12-31', lastChange: null, periodLocked: false },
    yearEnd: null,
    ...(equityOutsideEquity ? { equityOutsideEquity } : {}),
  });
  for (const outside of [
    {
      count: 2,
      equityGroup: false,
      accounts: [
        {
          account: 'Reserves and Surplus',
          rootType: 'Liability',
          balance: '200.00',
        },
        {
          account: 'Shareholders Funds',
          rootType: 'Liability',
          balance: '1000.00',
        },
      ],
    },
    undefined,
  ]) {
    const base = mocks('en', 'approver', 'owner');
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2027-01-01&to=2027-01-31',
      mocks: {
        ...base,
        'lib/useApi': {
          ...base['lib/useApi'],
          api: {
            periodLock: async () => ({
              periodLock: {
                lockDate: '2026-12-31',
                lastChange: null,
                history: [],
              },
            }),
            view: async () => ({ periodClose: check(outside) }),
          },
        },
      },
    });
    try {
      await settle(8);
      t.ok(page.one('check-ready'), 'ready as before');
      if (!outside) {
        t.notOk(page.one('check-equity-outside'), 'none: silent');
        continue;
      }
      t.ok(
        flat(page.one('check-equity-outside')).startsWith(
          w('en', 'close.equityOut', { count: '2' })
        ),
        'the count'
      );
      const href = decodeURIComponent(
        String(page.one('check-equity-outside-link')?.props.href ?? '')
      );
      t.equal(
        href,
        '/bs?date=2027-01-31#equity-outside',
        'to the notice at the end'
      );
      t.ok(
        String(
          page.one('check-equity-outside-link')?.props.class ?? ''
        ).includes('link'),
        'the reminder link looks clickable'
      );
    } finally {
      page.unmount();
    }
  }
});

test('teardown: the session as it was', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  t.end();
});
