/**
 * Issue 349: a month that isn't ready always says why, on Month end and on
 * Home, in every language. The reasons are the server's own list
 * (agent-tools/closeReasons.ts): a new one without words fails here.
 *
 * Synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { NOT_READY } from '../../agent-tools/closeReasons';
import type { NotReady } from '../../agent-tools/closeReasons';
import {
  CHECK_READY,
  YEAR_START_ASK,
  YEAR_START_EVENED,
  YEAR_START_LATER,
  YEAR_START_LOSS,
  YEAR_START_MISSING,
  YEAR_START_SINCE,
  YEAR_START_TWICE,
} from '../gallery/sample/yearStart';
import { WRONG_LIST } from '../gallery/sample/wrongAmounts';
import { translate } from '../src/lib/i18n';
import { checkItems } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAGES = path.resolve(__dirname, '../src/pages');

/** What the check answers for each reason; a new reason needs its own. */
const BECAUSE: Record<NotReady, Partial<PeriodCloseCheck>> = {
  drafts: { drafts: { count: 1, documents: [] } },
  approvals: { openApprovals: { count: 1, approvals: [], batches: [] } },
  bank: { unreconciledBankLines: { count: 1, lines: [] } },
  trialBalance: { trialBalance: { balanced: false, totals: {} } },
  yearStart: { yearStart: YEAR_START_TWICE.yearStart },
};
const notReady = (key: NotReady): PeriodCloseCheck => ({
  ...CHECK_READY,
  ...BECAUSE[key],
  ready: false,
  notReady: [key],
});
/** A server newer than the page. */
const NEWER = {
  ...CHECK_READY,
  ready: false,
  notReady: ['somethingNew'],
} as unknown as PeriodCloseCheck;

function ses() {
  const g = globalThis as Any;
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  if (!('window' in g))
    g.window = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return (require('../src/lib/session') as typeof import('../src/lib/session'))
    .session;
}
const flat = (n: TestNode | null | undefined) =>
  n
    ? textOf(n)
        .replace(/\u2060/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';

/** The page on this answer, `lang`'s words; its nodes by data-test. */
async function shown(
  file: 'MonthEnd' | 'Home',
  check: PeriodCloseCheck,
  lang: string,
  // Home's card needs a month that has ended: September 2026.
  lockDate = file === 'Home' ? '2026-08-31' : '2026-12-31',
  isUnsure = false,
  isClosing = false
) {
  const session = ses();
  const saved = { ...session };
  forgetCompiled();
  Object.assign(session, {
    role: 'approver',
    credential: 'owner',
    name: 'Owner A (sample)',
    lang,
    company: { id: 'main', name: 'Mẫu (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'tt133',
      lockDate,
      booksStart: '2026-01-01',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      currencyWithdrawn: null,
    },
  });
  const api = new Proxy(
    {
      view: async (_: string, route: string) => {
        if (route === 'period-close') return { periodClose: check };
        if (route === 'company') return { company: session.companyView };
        throw new Error('not in this test');
      },
      listApprovals: async () => ({ approvals: [] }),
      listBatches: async () => ({ batches: [] }),
      periodLock: async () => ({
        periodLock: { lockDate, isUnsure, lastChange: null, history: [] },
      }),
    } as Record<string, unknown>,
    {
      get: (o, k: string) =>
        o[k] ??
        (async () => {
          throw new Error('not in this test');
        }),
    }
  );
  const page = await mountPage(path.join(PAGES, `${file}.vue`), {
    route:
      file === 'Home'
        ? '/'
        : `/month-end?from=${check.fromDate}&to=${check.toDate}`,
    mocks: {
      'lib/build': { checkBuild: async () => false },
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) => (e as Error).message,
      },
    },
  });
  for (let i = 0; i < 10; i++) await settle(2);
  const items = page.byTest('check-item-link').map(flat);
  const links: string[] = [];
  const notice = page.one('check-year-start');
  const walk = (n: TestNode) => {
    if (n.props?.href) links.push(String(n.props.href));
    ((n.children ?? []) as TestNode[]).forEach(walk);
  };
  if (notice) walk(notice);
  if (isClosing) {
    const typed = page.one('close-reason')?.props.onInput;
    for (const f of Array.isArray(typed) ? typed : [typed])
      if (typeof f === 'function') f({ target: { value: 'sample reason' } });
    await settle(2);
    await page.click('close-send-ask');
    await settle(2);
  }
  const out = {
    items,
    asked: flat(page.one('close-confirm-removed')),
    stays: flat(page.one('close-confirm-open')),
    ready: flat(page.one('check-ready')),
    unsure: flat(page.one('lock-unsure')),
    notice: flat(notice),
    todo: flat(page.one('year-start-do')),
    mayClose: flat(page.one('year-start-may-close')),
    review: flat(page.one('close-review-open')),
    links,
    removed: flat(page.one('check-bank-removed')),
    close: flat(
      page.byTest('needs-you-card').find((c) => c.props['data-key'] === 'close')
    ),
  };
  page.unmount();
  Object.assign(session, saved);
  forgetCompiled();
  return out;
}

test('Month end asks to check a closing date that may not have been taken', async (t) => {
  for (const { code } of LANGUAGES) {
    const of = async (isUnsure: boolean) =>
      (await shown('MonthEnd', CHECK_READY, code, '2026-05-31', isUnsure))
        .unsure;
    t.equal(
      await of(true),
      translate(code, 'close.lockUnsure'),
      `${code}: beside the date in force`
    );
    t.equal(await of(false), '', `${code}: nothing where both say the same`);
  }
  t.end();
});

test('issue 349: every reason has words on Month end and on Home', async (t) => {
  for (const { code } of LANGUAGES) {
    const w = (key: string, v = {}) => translate(code, key, v);
    for (const key of NOT_READY) {
      const m = await shown('MonthEnd', notReady(key), code);
      t.deepEqual(
        m.items,
        [w(`close.item.${key}`, { count: 1 })],
        `${code}, ${key}: Month end names it, and nothing else`
      );
      t.equal(
        m.ready,
        w('close.notReady', {
          from: m.ready.match(/[\d./-]{8,10}/g)?.[0] ?? '',
          to: m.ready.match(/[\d./-]{8,10}/g)?.[1] ?? '',
          count: 1,
        }),
        `${code}, ${key}: one is open`
      );
      const h = await shown('Home', notReady(key), code);
      const one = new Intl.PluralRules(code).select(1);
      const words = ['trialBalance', 'yearStart'].includes(key)
        ? w(`home.close.item.${key}`)
        : w(`home.close.item.${key}.${one}`, { count: 1 });
      t.ok(
        h.close.includes(words),
        `${code}, ${key}: Home says "${words}": ${h.close}`
      );
    }
    const m = await shown('MonthEnd', NEWER, code);
    t.deepEqual(m.items, [w('close.item.unnamed')], `${code}: a newer reason`);
    const h = await shown('Home', NEWER, code);
    t.ok(
      h.close.includes(w('home.close.item.unnamed')),
      `${code}: at Home too`
    );
  }
  t.end();
});

test('issue 349: not ready is never without an open item', (t) => {
  for (const key of NOT_READY)
    t.deepEqual(
      checkItems(notReady(key))
        .filter((i) => !i.ok)
        .map((i) => i.key),
      [key]
    );
  t.deepEqual(
    checkItems({ ...CHECK_READY, ready: false })
      .filter((i) => !i.ok)
      .map((i) => i.key),
    ['unnamed'],
    'not even when the check gives none'
  );
  t.deepEqual(
    checkItems({
      ...notReady('drafts'),
      notReady: ['drafts', 'somethingNew' as NotReady],
    })
      .filter((i) => !i.ok)
      .map((i) => i.key),
    ['drafts', 'unnamed'],
    'a reason without a name, beside one that has one'
  );
  t.ok(
    checkItems(CHECK_READY).every((i) => i.ok),
    'none when it is ready'
  );
  t.end();
});

test('issue 349: the year start, what is wrong and what to do', async (t) => {
  const twice = await shown('MonthEnd', YEAR_START_TWICE, 'en');
  for (const s of [
    'JV-1003, JV-1007',
    '990,000',
    '490,000',
    '500,000 has to go back',
  ])
    t.ok(twice.notice.includes(s), `it says ${s}`);
  t.deepEqual(
    twice.links.map((l) =>
      decodeURIComponent(l).split('/').slice(-2).join('/')
    ),
    ['JournalEntry/JV-1003', 'JournalEntry/JV-1007'],
    'the entries are links'
  );
  t.ok(
    /^If the financial statements of the year that starts on 2027-01-01 are filed.*accountant first.*Otherwise ask your agent/.test(
      twice.todo
    ),
    `the accountant first: ${twice.todo}`
  );
  t.notOk(/reopened/.test(twice.todo), 'January isn’t closed');
  t.ok(
    /reopened/.test(
      (await shown('MonthEnd', YEAR_START_TWICE, 'en', '2027-01-31')).todo
    ),
    'closed: reopen first'
  );

  const loss = await shown('MonthEnd', YEAR_START_LOSS, 'en');
  t.ok(
    /moved a loss of 300,000 .* is a loss of 450,000\. A loss of 150,000 still has to go to 4211\./.test(
      loss.notice
    ),
    loss.notice
  );

  const row = YEAR_START_LOSS.yearStart!.onToDate![0];
  for (const [right, moved, stillToMove, says] of [
    [
      '-600000',
      '-200000',
      '-400000',
      'A loss of 400,000 still has to go to 4211.',
    ],
    [
      '-600000',
      '-900000',
      '300000',
      'A loss of 300,000 has to go back to 4212.',
    ],
    [
      '-600000',
      '600000',
      '-1200000',
      'A loss of 1,200,000 still has to go to 4211.',
    ],
    ['600000', '200000', '400000', '400,000 still has to go to 4211.'],
    ['600000', '900000', '-300000', '300,000 has to go back to 4212.'],
    ['0', '100000', '-100000', '100,000 has to go back to 4212.'],
    ['0', '-100000', '100000', 'A loss of 100,000 has to go back to 4212.'],
  ]) {
    const m = await shown(
      'MonthEnd',
      {
        ...YEAR_START_LOSS,
        yearStart: {
          missing: [],
          onToDate: [{ ...row, right, moved, stillToMove }],
        },
      },
      'en'
    );
    t.ok(m.notice.includes(`. ${says}`), `${moved} for ${right}: ${says}`);
  }

  for (const [check, what] of [
    [YEAR_START_SINCE, 'set right after this period by JV-1012'],
    [YEAR_START_LATER, 'The start of a later year has set it right'],
  ] as const) {
    const m = await shown('MonthEnd', check, 'en');
    t.ok(m.notice.includes(what), what);
    t.equal(m.todo, '', 'nothing to draft');
    t.ok(
      /^Needs review before closing .* To review: 1\.$/.test(m.ready),
      m.ready
    );
    t.deepEqual(
      [m.items, m.review, m.mayClose],
      [
        [translate('en', 'close.item.yearStartSince')],
        'Review it',
        'If you have checked this period’s figures, you can choose “Close anyway”.',
      ],
      'to review, and it may be closed'
    );
    const home = (await shown('Home', check, 'en')).close;
    t.ok(/1 ?item to review/.test(home), home);
    t.ok(
      home.includes('To review: last year’s result on 4211, corrected later')
    );
    t.equal(
      (await shown('MonthEnd', check, 'en', '2027-01-31')).mayClose,
      '',
      'closed already: no such invitation'
    );
    const more = {
      ...check,
      ...BECAUSE.drafts,
      notReady: ['drafts', 'yearStart'],
    };
    const both = await shown('MonthEnd', more as PeriodCloseCheck, 'en');
    t.ok(/^Not ready to close .* Open: 2\.$/.test(both.ready), both.ready);
    t.deepEqual(
      [both.mayClose, both.items.length],
      ['', 2],
      'with a draft open too: not ready, each by its name'
    );
    t.ok(/not the profit\. If you have handed in/.test(m.notice));
    t.notOk(/has to go/.test(m.notice), 'nothing left to move');
  }
  t.end();
});

test('issue 349: ready, with something to read first', async (t) => {
  const review = 'Read the notice on Month end';
  for (const [check, what] of [
    [YEAR_START_MISSING, 'wasn’t moved from 4212 to 4211'],
    [YEAR_START_ASK, 'was moved by JV-1009'],
    [{ ...CHECK_READY, wrongAmounts: WRONG_LIST }, ''],
  ] as const) {
    const m = await shown('MonthEnd', check, 'en');
    t.deepEqual(m.items, [], 'nothing is open');
    t.ok(m.notice.includes(what), what || 'the goods have their own notice');
    t.ok((await shown('Home', check, 'en')).close.includes(review), review);
  }
  const home = (await shown('Home', CHECK_READY, 'en')).close;
  t.ok(/is ready to close/.test(home) && !home.includes(review), home);
  t.equal((await shown('MonthEnd', CHECK_READY, 'en')).notice, '');

  const later: PeriodCloseCheck = {
    ...YEAR_START_MISSING,
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
  };
  t.equal(
    (await shown('MonthEnd', later, 'en')).notice,
    '',
    'a year that begins after the month isn’t this month’s'
  );
  t.end();
});

test('issue 349: what is left to move, when a part of it is explained', async (t) => {
  const evened = await shown('MonthEnd', YEAR_START_EVENED, 'en');
  t.ok(
    evened.notice.includes(
      'JV-1021 moved a loss of 200,000 from 4212 to 4211. This also evened out another year’s start; for this year’s start alone, 300,000 was moved. The right amount is 400,000. 100,000 still has to go to 4211.'
    ),
    evened.notice
  );
  t.ok(
    /^Not ready to close .* Open: 1\.$/.test(evened.ready),
    'one of the two is still to correct: not the corrected-later state'
  );
  t.ok(
    evened.todo.includes('the year start of 2028-01-01') &&
      !evened.todo.includes('2027-01-01'),
    `the draft is for that start alone: ${evened.todo}`
  );
  t.equal(evened.mayClose, '');

  const row = YEAR_START_TWICE.yearStart!.onToDate![0];
  const part: PeriodCloseCheck = {
    ...YEAR_START_TWICE,
    yearStart: {
      missing: [],
      onToDate: [
        {
          ...row,
          stillToMove: '-200000',
          byMoved: '-300000',
          by: [{ name: 'JV-1015', date: '2027-02-10', amount: '-300000' }],
        },
      ],
    },
  };
  const m = await shown('MonthEnd', part, 'en');
  t.ok(
    m.notice.includes(
      'After this period, JV-1015 moved a loss of 300,000 from 4212 to 4211. 200,000 has to go back to 4212.'
    ),
    m.notice
  );
  t.equal(m.links.length, 3, 'that entry is a link too');
  t.ok(
    /reopened/.test((await shown('MonthEnd', part, 'en', '2027-01-01')).todo),
    'closed to exactly the start’s day: reopen first'
  );
  t.end();
});

test('issue 349: an entry to ask about, only while it is of use', async (t) => {
  const entries = [{ name: 'JV-1009', date: '2027-03-10', amount: '50000' }];
  const at = async (
    month: [string, string],
    yearStart: Partial<NonNullable<PeriodCloseCheck['yearStart']>>,
    more: Partial<PeriodCloseCheck> = {}
  ) => {
    const check: PeriodCloseCheck = {
      ...CHECK_READY,
      ...more,
      fromDate: month[0],
      toDate: month[1],
      yearStart: { missing: [], ...yearStart },
    };
    const m = await shown('MonthEnd', check, 'en');
    const home = (await shown('Home', check, 'en')).close;
    return [
      m.notice.includes('JV-1009'),
      /is ready to close/.test(home),
      m.todo !== '',
    ];
  };
  const [feb, mar, apr] = [
    ['2027-02-01', '2027-02-28'],
    ['2027-03-01', '2027-03-31'],
    ['2027-04-01', '2027-04-30'],
  ] as [string, string][];
  const also = { alsoMoved: [{ date: '2027-01-01', entries }] };
  t.deepEqual(
    [await at(feb, also), await at(mar, also), await at(apr, also)],
    [
      [false, true, false],
      [true, false, false],
      [false, true, false],
    ],
    'beside a right start: in its own month alone'
  );
  const ask = { askAccountant: [{ date: '2027-01-01', entries }] };
  t.deepEqual(
    [await at(feb, ask), await at(mar, ask), await at(apr, ask)],
    [
      [false, true, false],
      [true, false, false],
      [true, false, false],
    ],
    'the start still open: from its day on'
  );
  t.deepEqual(
    await at(
      feb,
      { ...ask, onToDate: YEAR_START_TWICE.yearStart!.onToDate },
      { ready: false, notReady: ['yearStart'] }
    ),
    [true, false, false],
    'and when that start blocks: asked first, nothing to draft yet'
  );
  t.end();
});

test('issue 497: a bank line taken out is named, with who and why', async (t) => {
  const line = {
    name: 'BSL-sample',
    account: '1121 - Sample Bank',
    date: '2027-01-05',
    amount: '600000.00',
    currency: 'VND',
    foreignAmount: null,
    description: 'Paid in',
    removedAt: null,
    removedBy: 'sample-agent',
    reason: 'typed wrongly',
    auditRecord: 'sample',
  };
  const check = (count: number, closed: boolean, earlier: number) => ({
    ...CHECK_READY,
    ready: !count,
    ...(count ? { notReady: ['bank' as const] } : {}),
    removedBankLines: {
      count,
      lines: [{ ...line, closed }],
      earlier: Array.from({ length: earlier }, () => ({
        ...line,
        date: '2026-12-05',
      })),
      earlierCount: earlier,
      ...(earlier ? { earlierNotListed: 7 } : {}),
    },
  });
  t.deepEqual(
    checkItems(check(1, false, 0))
      .filter((i) => !i.ok)
      .map((i) => i.key),
    ['bankRemoved'],
    'not as a line to match, and not as something unnamed'
  );
  t.deepEqual(
    checkItems(check(0, true, 1)).filter((i) => !i.ok),
    [],
    'closed: nothing is open'
  );
  for (const { code } of LANGUAGES) {
    const w = (key: string, v = {}) => translate(code, key, v);
    const m = await shown('MonthEnd', check(1, false, 1), code);
    t.deepEqual(m.items, [w('close.item.bankRemoved', { count: 1 })], code);
    const words = w('close.removed.by', {
      who: 'sample-agent',
      reason: 'typed wrongly',
    });
    t.equal(m.removed.split(words).length, 3, `${code}: both lines`);
    t.ok(
      m.removed.includes(w('close.removed.earlier')),
      `${code}: the earlier`
    );
    t.ok(m.removed.includes(w('close.removed.more', { count: 7 })), code);
    t.notOk(m.removed.includes(w('close.removed.closed')), code);
    const closed = await shown('MonthEnd', check(0, true, 0), code);
    t.deepEqual(closed.items, [], `${code}: closed`);
    t.ok(closed.removed.includes(w('close.removed.closed')), code);
    t.notOk(closed.removed.includes(w('close.removed.earlier')), code);
    // Closing this month closes the earlier one too: said where it's decided.
    const last = '2026-11-30';
    const asked = (earlier: number) =>
      shown('MonthEnd', check(0, true, earlier), code, last, false, true);
    t.equal(
      (await asked(2)).asked,
      w('close.removed.confirm', { count: 2 }),
      `${code}: at the decision`
    );
    t.equal((await asked(0)).asked, '', `${code}: and only then`);
    // Drafts and approvals are spoken of only where there are any.
    for (const [open, key] of [
      [check(1, false, 0), 'close.confirm.stillOpenOnly'],
      [notReady('bank'), 'close.confirm.stillOpenOnly'],
      [notReady('drafts'), 'close.confirm.stillOpen'],
      [notReady('approvals'), 'close.confirm.stillOpen'],
    ] as [PeriodCloseCheck, string][]) {
      const { stays } = await shown('MonthEnd', open, code, last, false, true);
      const words = w(key, { count: 1 });
      t.ok(stays.startsWith(words + w('close.confirm.openList')), stays);
    }
    const one = new Intl.PluralRules(code).select(1);
    const h = await shown('Home', check(1, false, 0), code);
    t.ok(
      h.close.includes(w(`home.close.item.bankRemoved.${one}`, { count: 1 })),
      `${code}: Home: ${h.close}`
    );
  }
  t.end();
});
