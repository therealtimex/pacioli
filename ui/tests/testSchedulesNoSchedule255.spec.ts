/**
 * issue 255: the Prepaid and deferred page names the accounts that hold a
 * balance in advance with no schedule, also when there are no schedules, in
 * the reader's language; the schedules can agree beside it. issues 282 and
 * 283: it names the schedules a cancelled or returned source changed. Month
 * end has one line that links there, apart from ready. Made-up figures.
 */
import path from 'path';
import test from 'tape';
import { day } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Lang = 'en' | 'vi' | 'pl';
const pages = path.resolve(__dirname, '../src/pages');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

const NO_SCHEDULE = {
  account: '242 - Chi phí trả trước',
  kind: 'Prepaid Expense',
  balance: '12000000.00',
  reason: 'NO_SCHEDULE',
  words: { en: '242 en words', vi: '242 vi words', pl: '242 pl words' },
};
const LATER = { ...NO_SCHEDULE, reason: 'STARTS_LATER' };
const SCHEDULE = {
  schedule: 'PB-1',
  kind: 'Deferred Revenue',
  source: null,
  openingDate: null,
  total: '6000000.00',
  startMonth: '2026-03',
  months: 6,
  monthly: '1000000.00',
  balanceAccount: '3387',
  targetAccount: '5113',
  monthsEnded: 1,
  scheduledToDate: '1000000.00',
  posted: '1000000.00',
  remaining: '5000000.00',
};
const LEDGER = [{ account: '3387', ledger: '5000000', remaining: '5000000' }];
const answer = (x: Any = {}) => ({
  asOf: '2026-03-31',
  schedules: [],
  ledger: [],
  ties: true,
  ...x,
});

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
function mocks(lang: Lang, views: Any) {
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
    role: 'approver',
    credential: 'owner',
    name: 'Owner A (sample)',
    lang,
    companyView: null,
  });
  return {
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api: {
        view: async () => views,
        periodLock: async () => ({
          periodLock: { lockDate: '2026-02-28', lastChange: null, history: [] },
        }),
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) => (e as Error).message,
    },
  };
}
const schedules = async (lang: Lang, allocations: Any) => {
  const m = await mountPage(path.join(pages, 'Schedules.vue'), {
    route: '/schedules?asOf=2026-03-31',
    mocks: mocks(lang, { allocations }),
  });
  await settle(8);
  return m;
};

test('setup: the pages compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

test('a new company: only that there are no schedules', async (t) => {
  const m = await schedules('en', answer());
  try {
    t.ok(m.one('schedules-none'), 'as before');
    for (const x of ['schedules-without', 'schedules-changed'])
      t.notOk(m.one(x), `${x}: silent`);
  } finally {
    m.unmount();
  }
});

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`a balance and no schedules at all, ${lang}`, async (t) => {
    const m = await schedules(
      lang,
      answer({ ties: false, accountsWithoutSchedule: [NO_SCHEDULE] })
    );
    try {
      const notice = flat(m.one('schedules-without'));
      t.ok(
        notice.startsWith(
          translate(lang, 'schedules.without', { date: day('2026-03-31') })
        ) && notice.includes(`242 ${lang} words`),
        `named in the reader's language: ${notice}`
      );
      t.ok(m.one('schedules-none-below'), 'and that there are no schedules');
      for (const x of [
        'schedules-ties',
        'schedules-no-tie',
        'schedules-table',
        'schedules-tie',
      ])
        t.notOk(m.one(x), `${x}: nothing to compare`);
    } finally {
      m.unmount();
    }
  });

test('beside schedules that agree, and beside some that don’t', async (t) => {
  for (const [ledger, shown, hidden] of [
    [LEDGER, 'schedules-ties', 'schedules-no-tie'],
    [
      [{ ...LEDGER[0], ledger: '4000000' }],
      'schedules-no-tie',
      'schedules-ties',
    ],
  ] as [Any, string, string][]) {
    const m = await schedules(
      'en',
      answer({
        schedules: [SCHEDULE],
        ledger,
        ties: false,
        accountsWithoutSchedule: [NO_SCHEDULE],
      })
    );
    try {
      t.ok(m.one(shown), `${shown}: the schedules' own answer`);
      t.notOk(m.one(hidden), `not ${hidden}`);
      t.ok(m.one('schedules-without'), 'and the account beside it');
      t.ok(m.one('schedules-table'), 'and the table');
    } finally {
      m.unmount();
    }
  }
});

test('one a later schedule starts from is a note, not an attention', async (t) => {
  const levelOf = async (x: Any) => {
    const m = await schedules('en', answer({ accountsWithoutSchedule: [x] }));
    try {
      return m.one('schedules-without')!.props['data-level'];
    } finally {
      m.unmount();
    }
  };
  t.deepEqual(
    [
      await levelOf(LATER),
      await levelOf(NO_SCHEDULE),
      await levelOf({ ...NO_SCHEDULE, reason: 'LATER_OTHER_AMOUNT' }),
    ],
    ['note', 'attention', 'attention']
  );
});

test('schedules a cancelled or returned source changed', async (t) => {
  const words = (s: string) => ({ en: `${s} en words`, vi: `${s} vi words` });
  const v = answer({
    sourceCancelled: [{ schedule: 'OLD', words: words('OLD') }],
    returned: [{ schedule: 'HALF', state: 'stopped', words: words('HALF') }],
  });
  for (const [lang, said] of [
    ['vi', 'vi'],
    ['pl', 'en'],
  ] as [Lang, string][]) {
    const m = await schedules(lang, v);
    try {
      t.deepEqual(
        m.byTest('schedules-changed-line').map((x) => [flat(x), x.props.lang]),
        [
          [`OLD ${said} words`, said],
          [`HALF ${said} words`, said],
        ],
        `${lang}: both are named, marked with the language they are in`
      );
    } finally {
      m.unmount();
    }
  }
});

test('Month end: one line, apart from ready, linking to the page at the day', async (t) => {
  const check = (x: Any) => ({
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    currency: 'VND',
    ready: true,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-02-28', lastChange: null, periodLocked: false },
    yearEnd: null,
    ...x,
  });
  for (const some of [true, false]) {
    const m = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2026-03-01&to=2026-03-31',
      mocks: mocks('en', {
        periodClose: check(
          some
            ? { balancesWithoutSchedule: { count: 1, accounts: [NO_SCHEDULE] } }
            : {}
        ),
      }),
    });
    try {
      await settle(8);
      t.ok(m.one('check-ready'), 'ready as before');
      if (!some) {
        t.notOk(m.one('check-no-schedule'), 'none: silent');
        continue;
      }
      t.ok(
        flat(m.one('check-no-schedule')).startsWith(
          translate('en', 'close.noSchedule', { count: '1' })
        ),
        flat(m.one('check-no-schedule'))
      );
      const to = m.one('check-no-schedule-link')!.props;
      t.ok(
        JSON.stringify(to).includes('2026-03-31') &&
          JSON.stringify(to).includes('/schedules'),
        'to the schedules as at the period’s end'
      );
    } finally {
      m.unmount();
    }
  }
});

test('teardown: the session as it was', (t) => {
  if (shared && saved) Object.assign(shared.session, saved);
  forgetCompiled();
  t.end();
});
