/**
 * Task hm6: Home on its template, as Product/UX's answer 1 put it
 * (team/task/hm6/PRODUCTUX-1.md): Needs you's cards, the "couldn't check"
 * line and its Try again (only the failed reads again), the owner's other
 * companies inside Needs you (S3-1), no approvals card for a viewer, the
 * band's links and the agent note only while its card shows.
 *
 * Synthetic data only.
 */
import { ANSWERED, ENDED, SALE } from '../gallery/recurringOpenSample';
import path from 'path';
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { today } from '../src/lib/format';
import { HOUSEHOLD_CROSSED } from '../gallery/sample/household';
import {
  SIZE_ANY,
  SIZE_CAPITAL,
  SIZE_INDUSTRY,
} from '../gallery/sample/microOwner';
import { monthsBefore } from '../src/lib/home';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const HOME = path.join(path.resolve(__dirname, '../src'), 'pages/Home.vue');
const TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  return shared;
}

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

/** The last day of the month before `iso`'s month start. */
const dayBefore = (iso: string) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);

const TODAY = today();
// The page asks for today again: at midnight into a new month it had another
// month to close than the locks below. The run's day, but its midday.
pinClock(`${TODAY}T12:00:00Z`);
const plusDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
const w3 = (x: string) => ({ en: x, vi: x, pl: x });
/** Locked three months back: the first open month is the one before last. */
const LOCK_BEHIND = dayBefore(monthsBefore(TODAY, 2));
const OPEN_FROM = monthsBefore(TODAY, 2);

const statement = (date: string, difference: string) => ({
  name: `ST-${date}`,
  date,
  closingBalance: '100',
  ledgerBalance: '100',
  difference,
  reconciled: difference === '0',
});
const account = (name: string, difference: string | null) => ({
  account: name,
  currency: 'USD',
  foreign: false,
  ledgerBalance: '100.00',
  baseLedgerBalance: '100.00',
  latestStatement:
    difference === null ? null : statement(OPEN_FROM, difference),
  unreconciledLines: 0,
});

interface Setup {
  /** Issue 310: what only the owner can settle. */
  asking?: { unsettled: number; answers: number };
  role?: 'approver' | 'viewer';
  /** View routes (or 'waiting') that fail: a 500, or a 403 if listed in refuse. */
  fail?: string[];
  refuse?: string[];
  approvals?: number;
  batches?: number;
  /** Issue 332: how many of `approvals` changed, and how many wait in all. */
  changed?: number;
  waiting?: number;
  keyInUseAt?: string | null;
  others?: boolean;
  differs?: number;
  /** The lock date; default: three months back (behind). */
  lockDate?: string;
  /** A household over the threshold, its next return in 5 days. */
  household?: boolean;
  /** issue 116: a micro-enterprise, and what its size read answers. */
  micro?: unknown;
  /** Issue 293: a Vietnamese company, and what its pay-by-bank read answers. */
  payByBank?: unknown;
  /** Issue 168 (task cur2): the company's currency is no longer in use. */
  withdrawn?: Record<string, unknown> | null;
  /** Issue 363: an older company file was put back; the owner decides. */
  keptOn?: boolean;
  /** The credential signed in (default the owner's key). */
  credential?: string;
  /** Routes whose answer never comes, from the start. */
  hangFrom?: string[];
  /** Issue 365: the people whose sign-in the owner's key hasn't signed. */
  unsigned?: string[];
  /** Issue 308: recurring documents with periods that weren't entered. */
  recurring?: unknown[];
  /** Issue 398: cashiers to make a new sign-in. */
  oldCashiers?: string[];
  /** A company's keys shown at a web address, the newest first. */
  keysShown?: { at: string; company: string }[];
  /** Task ac1: the oldest waiting request, as the inbox answers it. */
  oldest?: Record<string, unknown>;
}

/** Mounts Home on synthetic answers; `reads` counts each route asked. */
async function home(o: Setup = {}) {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Owner',
    o.role ?? 'approver',
    null,
    o.credential ?? 'owner'
  );
  const company = {
    companyName: 'Sample Trading (sample)',
    currency: 'USD',
    country: o.payByBank !== undefined ? 'Vietnam' : 'United States',
    organizationType: o.household
      ? 'household'
      : o.micro !== undefined
      ? 'micro'
      : 'company',
    lockDate: o.lockDate ?? LOCK_BEHIND,
    booksStart: '2026-01-02',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    currencyWithdrawn: o.withdrawn ?? null,
  };
  Object.assign(s.session, {
    lang: 'en',
    company: { id: 'main', name: company.companyName, currency: 'USD' },
    companyView: company,
  });
  const reads: Record<string, number> = {};
  const fail = new Set(o.fail ?? []);
  /** Routes whose answer never comes (a read in flight). */
  const hang = new Set<string>(o.hangFrom ?? []);
  /** What the page asked focusAfter to focus. */
  const focused: string[] = [];
  const refuse = new Set(o.refuse ?? []);
  const answer = async (route: string, body: () => unknown) => {
    reads[route] = (reads[route] ?? 0) + 1;
    if (hang.has(route)) return new Promise<never>(() => {});
    if (refuse.has(route))
      throw new ApiError(403, 'FORBIDDEN', `${route} refused (sample)`);
    if (fail.has(route))
      throw new ApiError(500, 'INTERNAL', `${route} failed (sample)`);
    return body();
  };
  const differs = o.differs ?? 0;
  const api = {
    view: (_tk: string, route: string) =>
      answer(route, () =>
        route === 'company'
          ? { company }
          : route === 'period-close'
          ? {
              periodClose: {
                fromDate: OPEN_FROM,
                toDate: dayBefore(monthsBefore(TODAY, 1)),
                drafts: { count: 2 },
                openApprovals: { count: 0 },
                unreconciledBankLines: { count: 1 },
                trialBalance: { balanced: true },
              },
            }
          : route === 'overdue'
          ? {
              overdue: {
                asOf: TODAY,
                side: 'receivable',
                minDaysOverdue: 1,
                count: 1,
                parties: [
                  {
                    party: 'Acme Supplies (sample)',
                    total: '250.00',
                    items: [{ name: 'SINV-1001', daysOverdue: 40 }],
                  },
                ],
              },
            }
          : route === 'bank'
          ? {
              count: 3,
              accounts: [
                account('1010 Operating (sample)', differs > 0 ? '5' : '0'),
                account('1020 Savings (sample)', differs > 1 ? '7' : '0'),
                account('1030 Payroll (sample)', '0'),
              ],
            }
          : route === 'pay-by-bank'
          ? { payByBank: o.payByBank }
          : route === 'micro-size'
          ? { microSize: o.micro }
          : route === 'household'
          ? {
              household: {
                ...HOUSEHOLD_CROSSED,
                returns: {
                  calendar: {
                    entries: [
                      {
                        key: 'sample-next',
                        formWords: w3('Form 01/CNKD (sample)'),
                        period: { words: w3('Q4 2026') },
                        due: plusDays(TODAY, 5),
                        when: 'next',
                      },
                    ],
                  },
                },
              },
            }
          : route === 'recurring-open'
          ? { recurringOpen: { templates: o.recurring ?? [] } }
          : route === 'agent-actions'
          ? { actions: [] }
          : {}
      ),
    listBatches: () =>
      answer('waiting', () => ({
        batches: Array.from({ length: o.batches ?? 0 }, (_, i) => ({
          id: `APB-${i + 1}`,
          effectiveStatus: 'pending',
        })),
      })),
    listApprovals: () =>
      answer('approvals', () => ({
        approvals: Array.from({ length: o.approvals ?? 0 }, (_, i) => ({
          name: `APR-${i + 1}`,
          effectiveStatus: i < (o.changed ?? 0) ? 'stale' : 'pending',
        })),
      })),
    listInbox: () =>
      o.oldest || o.waiting
        ? Promise.resolve({
            requests: o.oldest ? [o.oldest] : [],
            waitingCount: o.waiting,
          })
        : Promise.reject(new Error('no inbox (sample)')),
    agentAccess: () =>
      answer('agentAccess', () => ({
        owner: true,
        company: {
          id: 'main',
          open: false,
          count: 0,
          firstAt: null,
          last: null,
          byReason: [],
          keyInUseAt:
            o.keyInUseAt === undefined ? '2026-01-05T09:00:00Z' : o.keyInUseAt,
          dismissedAt: null,
          recent: [],
          key: { agentKeyRequired: true, keptOn: o.keptOn === true },
        },
      })),
    credentials: () =>
      answer('credentials', () => ({
        credentials: (o.unsigned ?? []).map((fullName, i) => ({
          id: `APC-000${i + 1}`,
          kind: 'approver',
          fullName,
          doesNotCount: 'unverified',
        })),
      })),
    askingSwitch: () =>
      answer('asking', () => ({
        stopped: null,
        ...(o.asking ?? { unsettled: 0, answers: 0 }),
      })),
    cashiers: () =>
      answer('cashiers', () => ({
        cashiers: (o.oldCashiers ?? []).map((fullName, i) => ({
          id: `CSH-0000000${i + 1}`,
          fullName,
          makeNew: 'none',
        })),
        oldUntil: '2027-01-15',
      })),
    companies: () =>
      answer('companies', () => ({
        owner: true,
        companies: o.others
          ? [
              { id: 'main', name: company.companyName },
              {
                id: 'second',
                name: 'Second Shop (sample)',
                workspaceContest: { workspaceSlug: 'shop', with: ['third'] },
              },
              { id: 'third', name: 'Third Shop (sample)' },
            ]
          : [],
        ...(o.keysShown
          ? {
              keyRelease: {
                openUntil: null,
                shownThroughWebServer: o.keysShown,
              },
            }
          : {}),
      })),
  };
  const page = await mountPage(HOME, {
    route: '/',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focused.push(sel);
          return true;
        },
      },
      'lib/useApi': {
        api,
        token: () => TOKEN,
        handleError: (e: unknown) => String(e),
      },
    },
  });
  for (let i = 0; i < 10; i++) await settle(2);
  const cards = () =>
    page.byTest('needs-you-card').map((c) => String(c.props['data-key']));
  const card = (key: string) =>
    page.byTest('needs-you-card').find((c) => c.props['data-key'] === key);
  const item = (key: string) =>
    page.byTest('status-item').find((c) => c.props['data-key'] === key);
  const linkOf = (n: TestNode | undefined) => {
    if (!n) return null;
    const stack = [n];
    while (stack.length) {
      const x = stack.shift()!;
      if (x.props['data-test'] === 'status-item-link')
        return String(x.props.href ?? '');
      stack.push(...((x.children ?? []) as TestNode[]));
    }
    return null;
  };
  const inside = (outer: string, inner: string) => {
    const o2 = page.one(outer);
    if (!o2) return false;
    const stack = [o2];
    while (stack.length) {
      const x = stack.shift()!;
      if (x.props['data-test'] === inner) return true;
      stack.push(...((x.children ?? []) as TestNode[]));
    }
    return false;
  };
  const hrefIn = (n: TestNode | undefined, test: string) => {
    if (!n) return null;
    const stack = [n];
    while (stack.length) {
      const x = stack.shift()!;
      if (x.props['data-test'] === test) return String(x.props.href ?? '');
      stack.push(...((x.children ?? []) as TestNode[]));
    }
    return null;
  };
  return {
    page,
    reads,
    fail,
    hang,
    focused,
    cards,
    card,
    item,
    linkOf,
    inside,
    hrefIn,
  };
}

const EN = (k: string) =>
  (LANGUAGES.find((l) => l.code === 'en')!.messages as Record<string, string>)[
    k
  ];

test('task hm6: Needs you in Product/UX’s order; the band, its warnings and links', async (t) => {
  const h = await home({ approvals: 2, keyInUseAt: null, differs: 1 });
  t.deepEqual(
    h.cards(),
    ['agent', 'approval', 'close', 'overdue'],
    'Connect your agent first (P1), approvals, the month to close, overdue'
  );
  t.equal(
    h.hrefIn(h.card('agent'), 'needs-you-action'),
    '/agent-key',
    'Connect it opens Agent key'
  );
  // Issue 236 round 3 (Product/UX S4): the owner's Monday start opens
  // Collections, who to call first; Overdue is one link from there.
  t.equal(
    h.hrefIn(h.card('overdue'), 'needs-you-action'),
    '/collections',
    'the overdue card opens Collections'
  );
  t.equal(
    h.card('close')?.props['data-tone'],
    'attention',
    'the month before last still open: the close card says it'
  );
  const closed = h.item('closed');
  const bank = h.item('bank');
  const agent = h.item('agent');
  t.deepEqual(
    [
      closed?.props['data-warn'],
      h.linkOf(closed),
      bank?.props['data-warn'],
      flat(bank).includes('1010 Operating (sample)'),
      h.linkOf(bank),
      flat(agent).includes(EN('home.band.connectAbove')),
      h.linkOf(agent),
    ],
    [true, '/month-end', true, true, '/bank', true, '/activity'],
    'band: behind and a differing statement warn, in words; Month end, Bank, Agent activity'
  );
  h.page.unmount();

  const two = await home({ differs: 2 });
  t.ok(
    flat(two.item('bank')).includes(
      '2 accounts: the statement and the books differ'
    ),
    `two differ: counted (${flat(two.item('bank'))})`
  );
  two.page.unmount();
  t.end();
});

test('issue 332: more wait than one read gives: Home says how many in all', async (t) => {
  const said = async (o: Setup) => {
    const h = await home(o);
    const words = flat(h.card('approval'));
    h.page.unmount();
    return words;
  };
  const cut = await said({ approvals: 500, changed: 3, waiting: 620 });
  t.ok(cut.includes('620 requests waiting'), cut);
  t.notOk(cut.includes('500'), 'not the number read');
  t.ok(cut.includes('At least 3 of them changed since the request.'), cut);
  const many = await said({ batches: 500, approvals: 2, waiting: 530 });
  t.ok(many.includes('530 requests waiting'), `batches too: ${many}`);
  const whole = await said({ approvals: 499, changed: 3, waiting: 499 });
  t.ok(whole.includes('499 single approvals waiting'), whole);
  t.ok(whole.includes('3 of them changed since the request.'), whole);
  t.notOk(whole.includes('At least'), 'all were read');
  const odd = await said({ approvals: 2, oldest: {} });
  t.ok(
    odd.includes('2 single approvals waiting'),
    `the oldest can't be read: the count stays (${odd})`
  );
  t.end();
});

test('task hm6: five apply: four shown, overdue drops (PRODUCTUX-1 P1)', async (t) => {
  const h = await home({ household: true, approvals: 1, keyInUseAt: null });
  t.deepEqual(
    h.cards(),
    ['agent', 'approval', 'close', 'return'],
    'agent, approvals, close, the return in 5 days; threshold and overdue left out'
  );
  t.equal(h.item('return') ? 1 : 0, 1, 'the next return in the band');
  h.page.unmount();
  t.end();
});

test('task hm6: the agent’s note only while Connect your agent shows (PRODUCTUX-1)', async (t) => {
  const h = await home({ keyInUseAt: '2026-01-05T09:00:00Z' });
  t.deepEqual(
    [
      h.cards().includes('agent'),
      flat(h.item('agent')).includes(EN('home.band.connectAbove')),
    ],
    [false, false],
    'the key in use: no card, no note pointing at one'
  );
  h.page.unmount();
  t.end();
});

test('task hm6: a viewer gets no approvals card, and nothing waiting is read', async (t) => {
  const h = await home({ role: 'viewer', approvals: 2 });
  t.deepEqual(
    [h.cards().includes('approval'), h.reads.waiting, h.reads.approvals],
    [false, undefined, undefined],
    'no card, no read'
  );
  h.page.unmount();
  const named = await home({ approvals: 2 });
  t.ok(named.cards().includes('approval'), 'an approver keeps it');
  named.page.unmount();
  t.end();
});

test('task hm6: a failed read says so in one line; Try again asks only it again', async (t) => {
  const h = await home({ fail: ['overdue'] });
  const line = h.page.text('home-unchecked');
  t.deepEqual(
    [
      h.cards().includes('overdue'),
      line.includes(EN('home.unchecked.overdue')),
    ],
    [false, true],
    `no overdue card; the line names it: ${line}`
  );
  t.ok(
    h.inside('needs-you', 'home-unchecked'),
    'the line is in Needs you, under the cards'
  );
  const before = { ...h.reads };
  h.fail.delete('overdue');
  await h.page.click('home-unchecked-retry');
  for (let i = 0; i < 5; i++) await settle(2);
  t.deepEqual(
    [
      h.reads.overdue - before.overdue,
      h.reads['period-close'] - before['period-close'],
      h.reads.waiting - before.waiting,
      h.reads.company - before.company,
    ],
    [1, 0, 0, 0],
    'Try again: the overdue read again, nothing else'
  );
  t.deepEqual(
    [h.cards().includes('overdue'), h.page.text('home-unchecked')],
    [true, ''],
    'answered: its card, the line gone'
  );
  h.page.unmount();
  t.end();
});

test('task hm6: while Try again runs, the line stays, loading; never "Nothing needs you" (verdict v1 S2)', async (t) => {
  const lastMonth = dayBefore(monthsBefore(TODAY, 0));
  const h = await home({ lockDate: lastMonth, fail: ['overdue'] });
  h.fail.delete('overdue');
  h.hang.add('overdue');
  void h.page.click('home-unchecked-retry');
  for (let i = 0; i < 5; i++) await settle(2);
  const button = h.page.one('home-unchecked-retry');
  t.deepEqual(
    [
      !!h.page.one('needs-you-none'),
      h.page.text('home-unchecked').includes(EN('home.unchecked.overdue')),
      !!button,
      button?.props['aria-busy'],
      button?.props['aria-disabled'],
    ],
    [false, true, true, true, true],
    'in flight: the line names it, its button loading (busy, disabled), no "Nothing needs you"'
  );
  t.deepEqual(h.focused, [], 'focus not moved while it runs');
  h.page.unmount();

  // Answered: the line goes, and focus goes on to Needs you's heading.
  const ok = await home({ lockDate: lastMonth, fail: ['overdue'] });
  ok.fail.delete('overdue');
  await ok.page.click('home-unchecked-retry');
  for (let i = 0; i < 5; i++) await settle(2);
  t.deepEqual(
    [!!ok.page.one('home-unchecked'), ok.focused],
    [false, ['#needs-you-heading']],
    'answered: the line gone, focus on the section’s heading'
  );
  ok.page.unmount();

  // Failed again: the line stays and focus stays on the button.
  const again = await home({ lockDate: lastMonth, fail: ['overdue'] });
  await again.page.click('home-unchecked-retry');
  for (let i = 0; i < 5; i++) await settle(2);
  t.deepEqual(
    [!!again.page.one('home-unchecked-retry'), again.focused],
    [true, ['[data-test=home-unchecked-retry]']],
    'failed again: the line and its button stay, focus back on Try again (PRODUCTUX-2 S3-1)'
  );
  again.page.unmount();
  t.end();
});

test('task hm6: never "Nothing needs you" while a read failed; a refused read is quiet', async (t) => {
  // Locked to last month: this month isn't over, so no close card.
  const lastMonth = dayBefore(monthsBefore(TODAY, 0));
  const failing = await home({ lockDate: lastMonth, fail: ['overdue'] });
  t.deepEqual(
    [
      failing.cards(),
      !!failing.page.one('needs-you-none'),
      !!failing.page.one('home-unchecked'),
    ],
    [[], false, true],
    'nothing to show and overdue failed: the line, not "Nothing needs you"'
  );
  failing.page.unmount();
  const refused = await home({ lockDate: lastMonth, refuse: ['overdue'] });
  t.deepEqual(
    [
      refused.cards(),
      !!refused.page.one('needs-you-none'),
      !!refused.page.one('home-unchecked'),
    ],
    [[], true, false],
    'refused (403): left out quietly'
  );
  refused.page.unmount();
  t.end();
});

test('task hm6: the owner’s other companies sit in Needs you (PRODUCTUX-1 S3-1)', async (t) => {
  const h = await home({ others: true });
  t.deepEqual(
    [
      !!h.page.one('home-workspace-others'),
      h.inside('needs-you', 'home-workspace-others'),
      h.page.before('home-zone-fallback', 'home-workspace-others') ||
        !h.page.one('home-zone-fallback'),
    ],
    [true, true, true],
    'the attention Notice is inside Needs you, not under the header'
  );
  t.equal(
    h.page.one('home-workspace-others')?.props['data-level'],
    'attention',
    'an attention'
  );
  h.page.unmount();
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 168 (task cur2, piece 2): a currency no longer in use          */
/* ------------------------------------------------------------------ */

const BGN = {
  code: 'BGN',
  country: 'Bulgaria',
  replacedBy: 'EUR',
  since: '2026-01',
  euro: true,
};
const HRK = {
  code: 'HRK',
  country: 'Croatia',
  replacedBy: 'EUR',
  since: '2023-01',
  euro: true,
};

test('365: sign-ins that don’t count: under Needs you, never beside "Nothing needs you"', async (t) => {
  const nothing: Setup = {
    lockDate: dayBefore(monthsBefore(TODAY, 0)),
    refuse: ['overdue'],
  };
  const h = await home({ ...nothing, unsigned: ['Sample Ann'] });
  t.ok(h.inside('needs-you', 'sign-ins-unverified'), 'in Needs you');
  t.notOk(h.page.one('needs-you-none'), 'and nothing says all is done');
  t.equal(
    h.hrefIn(h.page.one('sign-ins-unverified')!, 'sign-ins-open'),
    '/settings/sign-ins?focus=who',
    'its button opens the people'
  );
  h.page.unmount();
  const loading = await home({
    unsigned: ['Sample Ann'],
    hangFrom: ['waiting'],
  });
  t.ok(loading.page.one('sign-ins-unverified'), 'said while the rest loads');
  loading.page.unmount();
  const failed = await home({ ...nothing, refuse: [], fail: ['credentials'] });
  t.notOk(failed.page.one('needs-you-none'), 'not known: nothing says so');
  t.ok(
    failed.page.text('home-unchecked').includes(EN('home.unchecked.signIns')),
    'the read that failed is named'
  );
  failed.fail.delete('credentials');
  await failed.page.click('home-unchecked-retry');
  await settle(5);
  t.notOk(failed.page.one('home-unchecked'), 'Try again asks for it');
  failed.page.unmount();
  const named = await home({
    unsigned: ['Sample Ann'],
    credential: 'APC-0009',
  });
  t.notOk(named.page.one('sign-ins-unverified'), 'for the owner only');
  t.notOk(named.reads.credentials, 'and nobody else asks');
  named.page.unmount();
  t.end();
});

test('308: recurring periods nobody entered: under Needs you, never beside "Nothing needs you"', async (t) => {
  const nothing: Setup = {
    lockDate: dayBefore(monthsBefore(TODAY, 0)),
    refuse: ['overdue'],
  };
  const NOTICE = 'recurring-open-notice';
  const h = await home({ ...nothing, recurring: [SALE, ANSWERED, ENDED] });
  t.ok(h.inside('needs-you', NOTICE), 'in Needs you');
  t.equal(h.page.byTest('recurring-open-line').length, 2, 'not the answered');
  t.notOk(h.page.one('needs-you-none'), 'and nothing says all is done');
  h.page.unmount();
  const done = await home({ ...nothing, recurring: [ANSWERED] });
  t.notOk(done.page.one(NOTICE), 'only answered: no notice');
  t.ok(done.page.one('needs-you-none'));
  done.page.unmount();
  const loading = await home({ recurring: [SALE], hangFrom: ['waiting'] });
  t.ok(loading.page.one(NOTICE), 'said while the rest loads');
  loading.page.unmount();
  const failed = await home({ ...nothing, fail: ['recurring-open'] });
  t.notOk(failed.page.one('needs-you-none'), 'not known: nothing says so');
  t.ok(
    failed.page.text('home-unchecked').includes(EN('home.unchecked.recurring')),
    'the read that failed is named'
  );
  failed.fail.delete('recurring-open');
  await failed.page.click('home-unchecked-retry');
  await settle(5);
  t.ok(failed.page.one('needs-you-none'), 'Try again asks for it');
  failed.page.unmount();
});

test('310: answers and messages that wait for the owner, a card of theirs only', async (t) => {
  const nothing: Setup = {
    lockDate: dayBefore(monthsBefore(TODAY, 0)),
    refuse: ['overdue'],
  };
  const none = await home(nothing);
  t.notOk(none.card('asking'), 'nothing waits: no card');
  none.page.unmount();
  const h = await home({ ...nothing, asking: { unsettled: 1, answers: 2 } });
  const said = flat(h.card('asking'));
  t.ok(said.includes('Answers that wait for you: 2.'), said);
  t.ok(said.includes('Messages not confirmed as sent: 1.'), said);
  t.equal(h.hrefIn(h.card('asking'), 'needs-you-action'), '/settings/asking');
  h.page.unmount();
  const one = await home({ ...nothing, asking: { unsettled: 0, answers: 1 } });
  t.notOk(flat(one.card('asking')).includes('not confirmed'), 'only what is');
  one.page.unmount();
  const failed = await home({ ...nothing, refuse: [], fail: ['asking'] });
  t.notOk(failed.page.one('needs-you-none'), 'not known: nothing says so');
  t.ok(
    failed.page.text('home-unchecked').includes(EN('home.unchecked.asking'))
  );
  failed.page.unmount();
  const named = await home({
    asking: { unsettled: 1, answers: 1 },
    credential: 'APC-0009',
  });
  t.notOk(named.card('asking'), 'for the owner only');
  t.notOk(named.reads.asking, 'and nobody else asks');
  named.page.unmount();
  t.end();
});

test('398: cashiers to make a new sign-in: under Needs you, for the owner only', async (t) => {
  const nothing: Setup = {
    lockDate: dayBefore(monthsBefore(TODAY, 0)),
    refuse: ['overdue'],
  };
  const h = await home({ ...nothing, oldCashiers: ['Sample Cat'] });
  t.ok(h.inside('needs-you', 'cashiers-old'), 'in Needs you');
  t.notOk(h.page.one('sign-ins-unverified'), 'the approvers are fine');
  t.notOk(h.page.one('needs-you-none'), 'and nothing says all is done');
  t.equal(
    h.hrefIn(h.page.one('cashiers-old')!, 'cashiers-open'),
    '/till/cashiers'
  );
  h.page.unmount();
  const failed = await home({ ...nothing, refuse: [], fail: ['cashiers'] });
  t.notOk(failed.page.one('needs-you-none'), 'not known: nothing says so');
  failed.page.unmount();
  const named = await home({
    oldCashiers: ['Sample Cat'],
    credential: 'APC-0009',
  });
  t.notOk(named.page.one('cashiers-old'), 'for the owner only');
  t.notOk(named.reads.cashiers, 'and nobody else asks');
  named.page.unmount();
  t.end();
});

test('issue 363: an older company file put back: Needs you asks for the decision, never beside "Nothing needs you"', async (t) => {
  const nothing: Setup = {
    lockDate: dayBefore(monthsBefore(TODAY, 0)),
    refuse: ['overdue'],
  };
  const kept = await home({ ...nothing, keptOn: true });
  t.ok(
    kept.inside('needs-you', 'home-agent-key-review'),
    'the notice is in Needs you'
  );
  t.notOk(kept.page.one('needs-you-none'), 'and nothing says all is done');
  t.equal(
    kept.hrefIn(
      kept.page.one('home-agent-key-review')!,
      'home-agent-key-review-open'
    ),
    '/agent-key',
    'it opens Connect your agent'
  );
  kept.page.unmount();
  const decided = await home(nothing);
  t.notOk(decided.page.one('home-agent-key-review'), 'decided: gone');
  decided.page.unmount();
  t.end();
});

test('issue 168: a BGN company’s attention is first in Needs you, before the cards (Product/UX cur2 ask 2 Q1)', async (t) => {
  const h = await home({ withdrawn: BGN, approvals: 1 });
  const box = h.page.one('home-currency-withdrawn');
  t.deepEqual(
    [
      box?.props['data-level'],
      box?.props['data-code'],
      h.inside('needs-you', 'home-currency-withdrawn'),
      h.page.before('home-currency-withdrawn', 'needs-you-card'),
    ],
    ['attention', 'BGN', true, true],
    'an attention, inside Needs you, before the first card'
  );
  const parts = (text: string, list: string[]) => {
    let at = 0;
    for (const x of list) {
      const i = text.indexOf(x, at);
      if (i < 0) return false;
      at = i + x.length;
    }
    return true;
  };
  t.ok(
    parts(flat(box), [
      EN('currencyWithdrawn.title'),
      EN('currencyWithdrawn.euroNow')
        .replace('{code}', 'BGN')
        .replace('{country}', 'Bulgaria')
        .replace(/\{year\}/g, '2026'),
      EN('currencyWithdrawn.newCompany'),
      EN('currencyWithdrawn.dismiss'),
    ]),
    `its title, words, the euro company and Dismiss, in that order (${flat(
      box
    )})`
  );
  const href = h.hrefIn(box!, 'home-currency-withdrawn-new') ?? '';
  const q = new URLSearchParams(href.split('?')[1] ?? '');
  t.deepEqual(
    [
      href.split('?')[0],
      q.get('new'),
      q.get('name'),
      q.get('country'),
      q.get('currency'),
      q.get('fyStart'),
      q.get('fyEnd'),
    ],
    [
      '/companies',
      'withdrawn',
      'Sample Trading (sample) (EUR)',
      'United States',
      'EUR',
      '2026-01-01',
      '2026-12-31',
    ],
    'the link fills the New company form: name (EUR), country, EUR, the same fiscal year'
  );
  h.page.unmount();
  t.end();
});

test('issue 168: the attention shows in every Needs you state, and never beside "Nothing needs you" (ask 2 Q1)', async (t) => {
  const lastMonth = dayBefore(monthsBefore(TODAY, 0));
  const loading = await home({ withdrawn: BGN, hangFrom: ['waiting'] });
  t.deepEqual(
    [
      !!loading.page.one('home-currency-withdrawn'),
      loading.page.before('home-currency-withdrawn', 'needs-you'),
      !!loading.page.one('needs-you'),
    ],
    [true, false, false],
    'loading: under the heading, before the block'
  );
  loading.page.unmount();

  const failed = await home({ withdrawn: BGN, fail: ['waiting'] });
  t.ok(
    failed.page.one('home-currency-withdrawn'),
    'the block’s error: still shown'
  );
  failed.page.unmount();

  const nothing = await home({
    withdrawn: BGN,
    lockDate: lastMonth,
    refuse: ['overdue'],
  });
  t.deepEqual(
    [
      nothing.cards(),
      !!nothing.page.one('home-currency-withdrawn'),
      !!nothing.page.one('needs-you-none'),
    ],
    [[], true, false],
    'no cards: the attention, and no "Nothing needs you right now."'
  );
  nothing.page.unmount();

  const current = await home({ lockDate: lastMonth, refuse: ['overdue'] });
  t.deepEqual(
    [
      !!current.page.one('home-currency-withdrawn'),
      !!current.page.one('needs-you-none'),
    ],
    [false, true],
    'a current currency: no attention, "Nothing needs you" as before'
  );
  current.page.unmount();
  t.end();
});

test('issue 168: an older code has no action; a named approver reads the words alone (ask 2 Q1, Q2)', async (t) => {
  const old = await home({ withdrawn: HRK });
  const box = old.page.one('home-currency-withdrawn');
  t.deepEqual(
    [
      !!old.page.one('home-currency-withdrawn-new'),
      !!old.page.one('home-currency-withdrawn-dismiss'),
      flat(box).includes(
        EN('currencyWithdrawn.euro')
          .replace('{code}', 'HRK')
          .replace('{country}', 'Croatia')
          .replace('{year}', '2023')
      ),
    ],
    [false, true, true],
    'HRK: the accountant’s words, Dismiss, no euro company'
  );
  old.page.unmount();

  const named = await home({ withdrawn: BGN, credential: 'APC-0001' });
  t.deepEqual(
    [
      !!named.page.one('home-currency-withdrawn'),
      !!named.page.one('home-currency-withdrawn-new'),
    ],
    [true, false],
    'a named approver: the words, no link to make a company'
  );
  named.page.unmount();
  t.end();
});

test('issue 168: Dismiss hides it for this person on this device, focus on Needs you (ask 2 Q3)', async (t) => {
  const g = globalThis as Any;
  const kept = new Map<string, string>();
  const before = g.window.localStorage;
  g.window.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
  try {
    const h = await home({ withdrawn: BGN, approvals: 1 });
    await h.page.click('home-currency-withdrawn-dismiss');
    for (let i = 0; i < 3; i++) await settle(2);
    t.deepEqual(
      [!!h.page.one('home-currency-withdrawn'), h.focused.slice(-1)],
      [false, ['#needs-you-heading']],
      'gone, focus on the Needs you heading'
    );
    t.deepEqual(
      [...kept.keys()],
      ['pacioli.ui.currencyWithdrawnSeen.main.owner.BGN'],
      'remembered for this company, this sign-in and this code'
    );
    h.page.unmount();

    const again = await home({ withdrawn: BGN, approvals: 1 });
    t.notOk(
      again.page.one('home-currency-withdrawn'),
      'the same person, again: still dismissed'
    );
    again.page.unmount();

    const other = await home({
      withdrawn: BGN,
      approvals: 1,
      credential: 'APC-0001',
    });
    t.ok(
      other.page.one('home-currency-withdrawn'),
      'another person on this device: shown'
    );
    other.page.unmount();
  } finally {
    g.window.localStorage = before;
  }
  t.end();
});

test('issue 116: a micro-enterprise over the size limits has a card; within them, another type or a viewer none', async (t) => {
  const over = await home({ micro: SIZE_ANY });
  t.ok(over.cards().includes('microSize'), 'the card');
  const said = flat(over.card('microSize'));
  t.ok(
    said.includes('revenue and capital are over the limits') &&
      said.includes('2029-01-01'),
    `what, and from which day: ${said}`
  );
  over.page.unmount();
  const capital = await home({ micro: SIZE_CAPITAL });
  const alone = flat(capital.card('microSize'));
  t.ok(
    alone.includes('capital is over the limit') &&
      !alone.includes('revenue and capital are over'),
    `judged by capital alone: revenue isn't said to be over: ${alone}`
  );
  capital.page.unmount();
  const some = await home({ micro: SIZE_INDUSTRY });
  t.deepEqual(
    [some.cards().includes('microSize'), some.reads['micro-size']],
    [false, 1],
    'over for some lines of business only: no card it could never clear'
  );
  some.page.unmount();
  const within = await home({ micro: null });
  t.deepEqual(
    [within.cards().includes('microSize'), within.reads['micro-size']],
    [false, 1],
    'within: read, no card'
  );
  within.page.unmount();
  for (const o of [{}, { micro: SIZE_ANY, role: 'viewer' as const }]) {
    const none = await home(o);
    t.equal(none.reads['micro-size'], undefined, 'not read');
    none.page.unmount();
  }
  const failed = await home({ micro: SIZE_ANY, fail: ['micro-size'] });
  t.ok(
    failed.page.text('home-unchecked').includes(EN('home.unchecked.microSize')),
    'a failed read is said, not silent'
  );
  failed.page.unmount();
  t.end();
});

test('293: big bills to pay by bank before their VAT comes off', async (t) => {
  const pay = {
    period: '2026-09',
    late: 1,
    soon: 2,
    total: '1500000',
    payBy: '2026-09-25',
    drafted: 0,
  };
  const both = await home({ payByBank: pay });
  const card = both.card('payByBank');
  const said = flat(card);
  t.ok(
    said.includes('3 bills to pay by bank') &&
      said.includes('2026-09-25') &&
      said.includes('next bank-payment deadline') &&
      said.includes(
        'Past due: 1. Due soon: 2. VAT that may come off: 1,500,000 đồng.'
      ) &&
      !said.includes('already entered'),
    `both counts, the VAT and the next day: ${said}`
  );
  t.ok(said.includes('Review bills'), 'one action');
  const cards = both.cards();
  t.ok(
    cards.indexOf('payByBank') === cards.indexOf('close') + 1,
    `after month end: ${cards.join(', ')}`
  );
  const html = JSON.stringify(card, (k, v) =>
    k === 'parent' || k === 'parentNode' ? undefined : v
  );
  t.ok(/vat-return\?period=2026-09&bills=pay/.test(html), 'to those bills');
  both.page.unmount();
  const one = await home({
    payByBank: { ...pay, late: 0, soon: 1, drafted: 1 },
  });
  const single = flat(one.card('payByBank'));
  t.ok(
    single.includes('1 bill to pay by bank') &&
      !single.includes('Past due') &&
      single.includes('A bank payment is already entered for: 1.'),
    `one, with a draft: ${single}`
  );
  one.page.unmount();
  const nothing = await home({ payByBank: null });
  t.same(
    [nothing.cards().includes('payByBank'), nothing.reads['pay-by-bank']],
    [false, 1],
    'nothing to do: read, no card'
  );
  nothing.page.unmount();
  const abroad = await home({});
  t.equal(abroad.reads['pay-by-bank'], undefined, 'elsewhere: not read');
  abroad.page.unmount();
  const failed = await home({ payByBank: pay, fail: ['pay-by-bank'] });
  t.ok(
    failed.page.text('home-unchecked').includes(EN('home.unchecked.payByBank')),
    'a failed read is said'
  );
  failed.page.unmount();
  t.end();
});

test('ac1 (#245): one approval waiting, a payment with a write-off: the figure is what was received', async (t) => {
  const oldest = (more: Record<string, unknown>) => ({
    kind: 'single',
    id: 'APR-1',
    schemaName: 'Payment',
    name: 'PAY-2001',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    snapshotValid: true,
    requestedBy: 'sample-agent',
    requestReason: '',
    requestedAt: '2026-06-02T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: { name: 'PAY-2001', paymentType: 'Receive' },
    overview: {
      kind: 'payment',
      documents: 1,
      postedCount: 0,
      byType: [],
      total: { amount: '1000.00', currency: 'USD' },
      parties: { first: 'Green Fig (sample)', more: 0 },
      dateRange: { from: null, to: null },
      ...more,
    },
  });
  const payment = {
    paymentType: 'Receive',
    moved: '971.00',
    writtenOff: '29.00',
    settled: '1000.00',
  };
  const read = async (more: Record<string, unknown>) => {
    const h = await home({ approvals: 1, oldest: oldest(more) });
    const said = textOf(h.card('approval')!).replace(/\s+/g, ' ');
    h.page.unmount();
    return said;
  };
  const off = await read({ payment });
  t.ok(off.includes('971.00'), `what was received: ${off}`);
  t.ok(
    off.includes('1,000.00 is settled, of which 29.00 is written off.'),
    'the rest in words'
  );
  t.ok(
    off.indexOf('971.00') < off.indexOf('1,000.00'),
    'the movement comes first'
  );
  const plain = await read({});
  t.ok(plain.includes('1,000.00'), 'without a write-off: the amount');
  t.notOk(plain.includes('written off'), 'and nothing more');
  t.end();
});

test('keys shown at a web address: Home says it until it is read, and again for a later one', async (t) => {
  ses();
  const g = globalThis as Any;
  const kept = new Map<string, string>();
  const before = g.window.localStorage;
  g.window.localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  };
  const first = { at: '2026-12-30T08:05:00.000Z', company: 'main' };
  const later = { at: '2026-12-31T09:10:00.000Z', company: 'second' };
  const said = async (o: Setup) => {
    const h = await home({ others: true, ...o });
    const text = () => h.page.byTest('home-keys-shown').map(flat).join(' ');
    return { h, text };
  };
  const none = await said({});
  t.equal(none.text(), '', 'none shown: nothing said');
  none.h.page.unmount();
  const one = await said({ keysShown: [first] });
  t.ok(
    /Keys for Sample Trading \(sample\) were shown at this web address/.test(
      one.text()
    ),
    one.text()
  );
  await one.h.page.click('home-keys-shown-dismiss');
  await settle();
  t.equal(one.text(), '', 'read: gone');
  t.deepEqual(one.h.focused, ['#needs-you-heading'], 'and the focus goes on');
  one.h.page.unmount();
  const again = await said({ keysShown: [first] });
  t.equal(again.text(), '', 'and stays gone in this browser');
  again.h.page.unmount();
  const next = await said({ keysShown: [later, first] });
  t.ok(next.text().includes('Second Shop (sample)'), 'a later one is said');
  t.notOk(next.text().includes('Sample Trading'), 'without the one read');
  next.h.page.unmount();
  kept.clear();
  const other = await said({ keysShown: [later, first] });
  t.ok(
    /Second Shop.*Sample Trading/.test(other.text()),
    'another browser: both, the newest first'
  );
  t.deepEqual([...kept.keys()], [], 'nothing is kept by reading alone');
  await other.h.page.click('home-keys-shown-dismiss');
  await settle();
  t.equal(other.text(), '', 'one Dismiss for both');
  other.h.page.unmount();
  const both = await said({ keysShown: [later, first] });
  t.equal(both.text(), '', 'and none of them comes back');
  both.h.page.unmount();
  g.window.localStorage = before;
  t.end();
});
