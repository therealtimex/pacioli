/**
 * Task fa4 (issue 246 round 4): the Fixed asset register page and the
 * accounts with a balance that no asset in the register view uses (plan
 * team/task/fa4/plan.md §5, Product/UX answer 1).
 *
 * - The lib: each reason's sentence and state word, amounts without a sign,
 *   the tie rows last and with their sign, the notice's title.
 * - The words: every key in en, vi and pl with the same placeholders.
 * - The page: an empty register view (its sentence, the notice, the tie
 *   table, in that order), a partly registered company, the two help
 *   sentences, Why's name and place, lapsed matches on such an account, a
 *   viewer, a failed matches read, and the plain empty state.
 *
 * Synthetic data only (rule 9).
 */
import path from 'path';
import test from 'tape';
import { LANGUAGES, translate } from '../src/lib/i18n';
import { amt, day } from '../src/lib/format';
import { ApiError } from '../src/lib/api';
import { registerTie } from '../src/lib/assets';
import type { FixedAssetRegister, UnregisteredRow } from '../src/lib/assets';
import {
  anyDifference,
  needsRegistering,
  unregisteredLines,
  unregisteredStateKey,
} from '../src/lib/fixedAssetMatches';
import type { FixedAssetMatchesView } from '../src/lib/fixedAssetMatches';
import {
  A2142,
  FA_REGISTER,
  faMatchOnly,
} from '../gallery/sample/fixedAssetMatches';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lang = 'en' | 'vi' | 'pl';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const PAGE = path.resolve(__dirname, '../src/pages/FixedAssets.vue');
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const A2111 = '2111 - Nhà cửa, vật kiến trúc';
const A2112 = '2112 - Máy móc, thiết bị';
const A2113 = '2113 - TSCĐ vô hình';
const A2141 = '2141 - Hao mòn TSCĐ hữu hình';
const A2143 = '2143 - Hao mòn TSCĐ vô hình';

const un = (
  account: string,
  kind: UnregisteredRow['kind'],
  reason: UnregisteredRow['reason'],
  ledger: string,
  later: string[] = [],
  registeredFrom: string | null = null
) =>
  ({
    account,
    kind,
    reason,
    ledger,
    register: '0.00',
    difference: ledger,
    state: 'unreconciled',
    registeredFrom,
    registeredAssets: later,
    words: { en: `why ${account} (served)`, vi: `vì sao ${account} (served)` },
  } as UnregisteredRow);
/** Each case once: A; B with one and with two openings; C1; C2 and later. */
const NONE = un(A2113, 'asset', 'NO_REGISTERED_ASSET', '30000000.00');
const SEVERAL = un(
  A2111,
  'asset',
  'OPENING_LATER',
  '180000000.00',
  ['TS-1', 'TS-2'],
  '2027-03-31'
);
const LATER = un(
  A2143,
  'accumulated',
  'OPENING_LATER',
  '4000000.00',
  ['TS-3'],
  '2027-04-30'
);
const CREDIT = un(A2112, 'asset', 'CREDIT_BALANCE', '-5000000.00');
const WRONG = un(
  A2141,
  'accumulated',
  'WRONG_SIDE',
  '-2000000.00',
  ['TS-1'],
  '2027-03-31'
);

/** The sample register with every account of its assets reconciled. */
function registered(rows: UnregisteredRow[]): FixedAssetRegister {
  const r = clone(FA_REGISTER) as unknown as FixedAssetRegister;
  for (const x of [
    ...r.ledger.assetAccounts,
    ...r.ledger.accumulatedDepreciationAccounts,
  ] as Any[])
    Object.assign(x, {
      ledger: x.register,
      state: 'reconciled',
      difference: '0.00',
      words: null,
    });
  r.ledger.unregisteredAccounts = clone(rows);
  r.ledger.ties = !rows.length;
  return r;
}
function empty(rows: UnregisteredRow[]): FixedAssetRegister {
  const r = registered(rows);
  r.assets = [];
  r.totals = {
    cost: '0.00',
    accumulatedDepreciation: '0.00',
    netBookValue: '0.00',
  };
  r.ledger.assetAccounts = [];
  r.ledger.accumulatedDepreciationAccounts = [];
  return r;
}
const noMatches = (): FixedAssetMatchesView =>
  ({ asOf: '2026-12-21', accounts: [] } as unknown as FixedAssetMatchesView);

/* ================================================================ lib */

test('fa4 lib: each reason has its sentence and state word; no sign in the sentence', (t) => {
  const r = empty([NONE, SEVERAL, LATER, CREDIT, WRONG]);
  t.deepEqual(
    unregisteredLines(r).map((l) => [
      l.account,
      l.lineKey.replace('assets.unregistered.line.', ''),
      l.amount,
      unregisteredStateKey(l.reason).replace('assets.unregistered.state.', ''),
    ]),
    [
      [A2113, 'none', '30000000.00', 'none'],
      [A2111, 'laterSeveral', '180000000.00', 'later'],
      [A2143, 'later', '4000000.00', 'later'],
      [A2112, 'credit', '5000000.00', 'none'],
      [A2141, 'wrongSide', '2000000.00', 'wrongSide'],
    ]
  );
  t.end();
});

test('fa4 lib: the tie rows come last, by kind, and keep their sign', (t) => {
  const r = registered([CREDIT, WRONG]);
  const rows = registerTie(r);
  const n =
    r.ledger.assetAccounts.length +
    r.ledger.accumulatedDepreciationAccounts.length;
  t.ok(n > 0 && rows.slice(0, n).every((x) => x.ties), 'the others tie, first');
  t.deepEqual(
    rows.slice(n).map((x) => [x.account, x.kindKey, x.difference, x.ties]),
    [
      [A2112, 'assets.tie.asset', '-5000000.00', false],
      [A2141, 'assets.tie.accumulated', '-2000000.00', false],
    ]
  );
  t.end();
});

test('fa4 lib: the title counts them; the help only where nothing is registered', (t) => {
  t.equal(anyDifference(registered([NONE])), true, 'only 2113 is unregistered');
  t.equal(anyDifference(registered([])), false, 'all registered');
  const old = registered([]);
  delete old.ledger.unregisteredAccounts;
  t.equal(anyDifference(old), false, 'an answer without the list');
  t.deepEqual(
    [NONE, CREDIT, LATER, WRONG].map((x) => needsRegistering(registered([x]))),
    [true, true, false, false]
  );
  t.end();
});

test('fa4 words: every key in en, vi and pl with the same placeholders', (t) => {
  const packs = Object.fromEntries(
    LANGUAGES.map((l) => [l.code, l.messages as Record<string, string>])
  ) as Record<Lang, Record<string, string>>;
  const mine = (l: Lang) =>
    Object.keys(packs[l])
      .filter(
        (k) => k.startsWith('assets.unregistered.') || k === 'assets.whyFor'
      )
      .sort();
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  t.equal(mine('en').length, 10, 'five sentences, three states, help, Why');
  for (const l of ['vi', 'pl'] as const) {
    t.deepEqual(mine(l), mine('en'), `${l}: the same keys`);
    for (const k of mine(l))
      t.equal(ph(packs[l][k]), ph(packs.en[k]), `${l} ${k}: placeholders`);
  }
  t.end();
});

/* =============================================================== page */

let session: typeof import('../src/lib/session') | null = null;
let before: Any = null;
async function open(
  register: FixedAssetRegister,
  o: {
    role?: 'approver' | 'viewer';
    lang?: Lang;
    matches?: () => FixedAssetMatchesView;
  } = {}
) {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before = { ...session.session };
  }
  Object.assign(session.session, {
    role: o.role ?? 'approver',
    name: 'Synthetic person',
    cashier: null,
    lang: o.lang ?? 'en',
    companyView: null,
    company: { id: 'sample', name: 'Công ty mẫu (synthetic)', currency: 'VND' },
  });
  const api = {
    view: async (_t: string, view: string) =>
      view === 'fixed-asset-matches'
        ? { fixedAssetMatches: (o.matches ?? noMatches)() }
        : { fixedAssets: clone(register) },
    periodLock: async () => ({ periodLock: { lockDate: null } }),
  };
  const m = await mountPage(PAGE, {
    route: '/assets?asOf=2026-12-21',
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
  await waitFor(
    () =>
      m.byTest('assets-none').length > 0 || m.byTest('assets-table').length > 0
  );
  await settle();
  return m;
}
/** The page's parts in reading order. */
const order = (m: Any, ids: string[]) =>
  allNodes(m.root)
    .map((n: TestNode) => String(n.props['data-test'] ?? ''))
    .filter((x: string) => ids.includes(x));
const kids = (n: TestNode, tag: string) =>
  allNodes(n).filter((x) => String(x.tag).toLowerCase() === tag);

for (const lang of LANGS)
  test(`fa4 page (${lang}): an empty register view with balances: its sentence, the notice, the tie table`, async (t) => {
    const tr = (k: string, p?: Record<string, string>) => translate(lang, k, p);
    const rows = [NONE, SEVERAL, LATER, CREDIT, WRONG];
    const m = await open(empty(rows), { lang });
    try {
      t.deepEqual(
        order(m, ['assets-none', 'assets-no-tie', 'assets-tie']),
        ['assets-none', 'assets-no-tie', 'assets-tie'],
        'in this order'
      );
      const date = day('2026-12-21');
      t.ok(m.text('assets-none').includes(tr('assets.none', { date })));
      t.ok(flat(m.one('assets-no-tie')).includes(tr('assets.noTie', { date })));
      const a = (x: string) => amt(x);
      t.deepEqual(
        m
          .byTest('assets-unregistered-line')
          .map((n: TestNode) => flat(kids(n, 'span')[0])),
        [
          tr('assets.unregistered.line.none', {
            account: A2113,
            amount: a('30000000.00'),
          }),
          tr('assets.unregistered.line.laterSeveral', {
            account: A2111,
            amount: a('180000000.00'),
            date: day('2027-03-31'),
          }),
          tr('assets.unregistered.line.later', {
            account: A2143,
            amount: a('4000000.00'),
            asset: 'TS-3',
            date: day('2027-04-30'),
          }),
          tr('assets.unregistered.line.credit', {
            account: A2112,
            amount: a('5000000.00'),
          }),
          tr('assets.unregistered.line.wrongSide', {
            account: A2141,
            amount: a('2000000.00'),
          }),
        ].map((x) => x.replace(/\s+/g, ' ')),
        'each account by its reason, amounts with no sign'
      );
      t.deepEqual(
        m.byTest('tie-state').map(flat),
        ['none', 'later', 'later', 'none', 'wrongSide'].map((k) =>
          tr(`assets.unregistered.state.${k}`)
        ),
        'the state words'
      );
      t.deepEqual(
        m.byTest('tie-difference').map(flat),
        rows.map((x) => a(x.ledger).replace(/\s+/g, ' ')),
        'the tie table keeps the sign'
      );
      for (const [i, n] of (
        m.byTest('assets-unregistered-line') as TestNode[]
      ).entries()) {
        const parts = allNodes(kids(n, 'details')[0]).filter((x) =>
          ['summary', 'p'].includes(String(x.tag).toLowerCase())
        );
        t.deepEqual(
          [
            parts.length,
            parts[0].props['aria-label'],
            flat(parts[0]),
            flat(parts[1]),
          ],
          [
            2,
            tr('assets.whyFor', { account: rows[i].account }),
            tr('assets.match.why'),
            lang === 'vi' ? rows[i].words.vi : rows[i].words.en,
          ],
          'Why names its account, and its text comes right after it'
        );
      }
      const notice = flat(m.one('assets-no-tie'));
      t.ok(notice.includes(tr('assets.unregistered.help')), 'the way out');
      t.notOk(notice.includes(tr('assets.noTieHelp')), 'no “posted by hand”');
      for (const id of [
        'assets-table',
        'assets-totals',
        'assets-ties',
        'assets-review-link',
        'match-section',
      ])
        t.equal(m.byTest(id).length, 0, `no ${id}`);
    } finally {
      m.unmount();
    }
  });

test('fa4 page: partly registered: only 2113 differs, after the accounts that tie', async (t) => {
  const r = registered([NONE]);
  const m = await open(r);
  try {
    const notice = flat(m.one('assets-no-tie'));
    t.ok(
      /does not tie to the ledger/.test(notice),
      'the title doesn’t say it agrees'
    );
    t.notOk(
      notice.includes(translate('en', 'assets.noTieHelp')),
      'no “posted by hand”: every registered account ties'
    );
    t.ok(m.one('assets-unregistered-help'), 'the way out');
    t.equal(m.byTest('assets-state-line').length, 0, 'no line for the others');
    const ties = m.byTest('tie-row').map((n: TestNode) => n.props['data-ties']);
    t.deepEqual(
      [ties.pop(), ties.length > 0 && ties.every((x: unknown) => x === 'yes')],
      ['no', true],
      '2113 last, the others tie'
    );
    t.ok(
      m.one('assets-table') && m.one('assets-totals'),
      'the assets as before'
    );
  } finally {
    m.unmount();
  }
});

test('fa4 page: a registered account differs and one comes in later: the first help, not the second', async (t) => {
  const r = clone(FA_REGISTER) as unknown as FixedAssetRegister;
  r.ledger.unregisteredAccounts = [clone(LATER)];
  const m = await open(r);
  try {
    t.deepEqual(
      [...new Set(order(m, ['assets-state-line', 'assets-unregistered-line']))],
      ['assets-state-line', 'assets-unregistered-line'],
      'registered accounts first'
    );
    t.ok(
      flat(m.one('assets-no-tie')).includes(translate('en', 'assets.noTieHelp'))
    );
    t.equal(
      m.byTest('assets-unregistered-help').length,
      0,
      'nothing to register'
    );
    const line = m.byTest('assets-state-line')[0] as TestNode;
    const account = String(line.props['data-account']);
    t.equal(
      kids(line, 'summary')[0]?.props['aria-label'],
      `Why: ${account}`,
      'a registered account’s Why names it too'
    );
  } finally {
    m.unmount();
  }
});

for (const role of ['approver', 'viewer'] as const)
  test(`fa4 page (${role}): lapsed matches on such an account keep their section`, async (t) => {
    const { matches } = faMatchOnly();
    matches.accounts = matches.accounts.filter((a) => a.inRegister === false);
    const row = un(A2142, 'accumulated', 'NO_REGISTERED_ASSET', '1000000.00');
    const m = await open(empty([row]), { role, matches: () => clone(matches) });
    try {
      await waitFor(() => m.byTest('match-section').length > 0);
      t.deepEqual(
        order(m, [
          'assets-none',
          'assets-no-tie',
          'assets-orphans',
          'assets-tie',
          'match-section',
        ]),
        [
          'assets-none',
          'assets-no-tie',
          'assets-orphans',
          'assets-tie',
          'match-section',
        ],
        'the earlier decisions below the tie table'
      );
      t.equal(m.byTest('match-lapsed-item').length, 1, 'the lapsed match');
      t.equal(m.byTest('assets-review-link').length, 0, 'no Review link');
      t.equal(
        m.byTest('match-take-back').length,
        role === 'approver' ? 1 : 0,
        role === 'approver' ? 'Take back' : 'a viewer has no control'
      );
      t.ok(m.one('assets-unregistered-help'), 'the same guidance for both');
    } finally {
      m.unmount();
    }
  });

test('fa4 page: a failed matches read leaves the accounts on the page', async (t) => {
  const m = await open(empty([NONE]), {
    matches: () => {
      throw new ApiError(500, 'INTERNAL', 'synthetic failure');
    },
  });
  try {
    await waitFor(() => m.byTest('matches-error').length > 0);
    t.equal(m.byTest('assets-unregistered-line').length, 1, 'the notice');
    t.equal(m.byTest('tie-row').length, 1, 'the tie table');
  } finally {
    m.unmount();
  }
});

test('fa4 page: with no such account: the plain empty state, and a register that ties', async (t) => {
  const old = empty([]);
  delete old.ledger.unregisteredAccounts;
  for (const r of [empty([]), old]) {
    const m = await open(r);
    try {
      t.ok(m.one('assets-none'), 'the plain empty state');
      t.deepEqual(
        [m.byTest('assets-no-tie').length, m.byTest('assets-tie').length],
        [0, 0],
        'no notice, no tie table'
      );
    } finally {
      m.unmount();
    }
  }
  const m = await open(registered([]));
  try {
    t.ok(m.one('assets-ties'), 'it ties');
    t.equal(m.byTest('assets-no-tie').length, 0, 'no notice');
  } finally {
    m.unmount();
  }
});

test('fa4 page: an empty view with earlier decisions only: no notice that it doesn’t tie, no tie table', async (t) => {
  const { matches } = faMatchOnly();
  matches.accounts = matches.accounts.filter((a) => a.inRegister === false);
  const m = await open(empty([]), { matches: () => clone(matches) });
  try {
    await waitFor(() => m.byTest('match-section').length > 0);
    t.deepEqual(
      ['assets-none', 'assets-orphans', 'assets-no-tie', 'assets-tie'].map(
        (id) => m.byTest(id).length
      ),
      [1, 1, 0, 0]
    );
  } finally {
    m.unmount();
  }
});

test('fa4: the session as it was; forget compiled pages', (t) => {
  if (session && before) Object.assign(session.session, before);
  forgetCompiled();
  t.end();
});
