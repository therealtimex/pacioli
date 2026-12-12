import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  cautionFor,
  checkWords,
  percent2,
  proportionRows,
  sourceWords,
  statusOf,
  unattributedWords,
} from '../src/lib/distributionChecks';
import type { DistributionCheck } from '../src/lib/distributionChecks';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r156b (issue 101 part 3; Product/UX r203b S3-2, a release condition),
 * on synthetic data only, with the API mocked: a shareholder distribution's
 * checks on its approval page (`approval.distributionChecks`, agent r203b2,
 * stored at the request; display only).
 * 1. The words from each check's figures (en, vi, pl), and the tool's own
 *    words for a check or a shape this page doesn't know.
 * 2. Percentages to 2 places, rounded half up from the exact digits.
 * 3. The page: "For your tax preparer" under the ledger rows: each check,
 *    its status, each shareholder's figures, the wages caution, the rule; none on an
 *    approval without the field.
 * 4. Every new word in en, vi and pl, with the same placeholders.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string | number>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? String(p[n]) : x));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const within = (outer: TestNode | null | undefined, test: string) =>
  outer ? allNodes(outer).filter((n) => n.props['data-test'] === test) : [];
async function until(ok: () => boolean) {
  for (let i = 0; i < 60 && !ok(); i++) await settle(2);
}
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const tr = (lang: Lang) => (k: string, p?: Record<string, string | number>) =>
  fillIn(words(lang), k, p ?? {});
const shownIn = (lang: Lang) => ({
  amt: (v: string) => `<${v}>`,
  day: (iso: string) => `[${iso}]`,
  lang,
});

/* ---- the checks, as agent r203b2 stores them (synthetic) ---- */
const PROPORTION: DistributionCheck = {
  check: 'proportion',
  status: 'listed',
  words:
    'After this one, the fiscal year’s distributions (2026-01-01 to 2026-12-31) are …',
  source: 'IRC §1361(b)(1)(D) (one class of stock); …',
  details: {
    year: '2026-01-01',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    shareholders: [
      {
        party: 'Avery Sample',
        distributions: '6000.00',
        distributionPercent: '85.7143',
        sharePercent: '60.0000',
        difference: '25.7143',
      },
      {
        party: 'Blake Sample',
        distributions: '1000.00',
        distributionPercent: '14.2857',
        sharePercent: '40.0000',
        difference: '-25.7143',
      },
    ],
  },
};
const WAGES_NO_PAYROLL: DistributionCheck = {
  check: 'wages',
  status: 'listed',
  words: 'No wages were paid in 2026: no payroll run is in the books. …',
  source: 'Form 1120-S instructions, line 7, Caution',
  details: {
    year: 2026,
    noPayroll: true,
    shareholders: [{ party: 'Blake Sample', payrollCode: null, wages: null }],
  },
};
const AAA_NO_OPENING: DistributionCheck = {
  check: 'aaa',
  status: 'unknown',
  words:
    'Whether this goes beyond the accumulated adjustments account (AAA) can’t be told: the opening AAA for fiscal year 2026 isn’t stated. The preparer checks.',
  source: 'Form 1120-S instructions, Schedule M-2, column (a)',
  details: {
    year: '2026-01-01',
    aaa: null,
    after: null,
    why: 'the opening AAA for fiscal year 2026 isn’t stated.',
    toState: { setting: 'sCorpOpeningAAA', fiscalYear: '2026' },
  },
};
const wages = (o: Partial<DistributionCheck> & { row?: Any }) => ({
  ...WAGES_NO_PAYROLL,
  ...o,
  details: {
    year: 2026,
    noPayroll: false,
    shareholders: [o.row],
    ...(o.details ?? {}),
  },
});
const aaa = (status: string, d: Record<string, unknown>) => ({
  ...AAA_NO_OPENING,
  status,
  words: `tool words (${status})`,
  details: { year: '2026-01-01', ...d },
});

test('ui r156b 1: each check in the session’s words from its figures; the tool’s words when the check or its shape isn’t known', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    const s = shownIn(lang);
    const say = (c: DistributionCheck) => checkWords(c, T, s);
    t.deepEqual(
      [
        say(PROPORTION),
        say({ ...PROPORTION, status: 'clear' }),
        say(WAGES_NO_PAYROLL),
        say(
          wages({
            status: 'listed',
            row: { party: 'Blake Sample', payrollCode: 'E002', wages: '0.00' },
          })
        ),
        say(
          wages({
            status: 'clear',
            row: {
              party: 'Blake Sample',
              payrollCode: 'E002',
              wages: '52000.00',
            },
          })
        ),
        say(
          wages({
            status: 'unknown',
            row: { party: 'Blake Sample', payrollCode: null, wages: null },
            details: {
              toState: {
                setting: 'shareholderPayrollCode',
                party: 'Blake Sample',
              },
            },
          })
        ),
        say(
          wages({
            status: 'unknown',
            row: { party: 'Blake Sample', payrollCode: 'E002', wages: null },
          })
        ),
        say(aaa('listed', { aaa: '500.00', after: '0.00', beyond: '700.00' })),
        say(aaa('clear', { aaa: '9000.00', after: '8000.00', beyond: '0.00' })),
        say(AAA_NO_OPENING),
      ],
      [
        T('distChecks.proportion.listed', {
          from: '[2026-01-01]',
          to: '[2026-12-31]',
        }),
        T('distChecks.proportion.clear', {
          from: '[2026-01-01]',
          to: '[2026-12-31]',
        }),
        T('distChecks.wages.noPayroll', { year: 2026, party: 'Blake Sample' }),
        T('distChecks.wages.none', {
          year: 2026,
          party: 'Blake Sample',
          code: 'E002',
        }),
        T('distChecks.wages.paid', {
          year: 2026,
          party: 'Blake Sample',
          code: 'E002',
          wages: '<52000.00>',
        }),
        // ui r185 (Product/UX r156b S4 2): Settings' card named, a link on
        // the page.
        T('distChecks.wages.noCodeLinked', {
          year: 2026,
          party: 'Blake Sample',
          card: T('distChecks.wages.cardLink'),
        }),
        T('distChecks.wages.unread', {
          year: 2026,
          party: 'Blake Sample',
          code: 'E002',
        }),
        T('distChecks.aaa.listed', {
          from: '[2026-01-01]',
          aaa: '<500.00>',
          beyond: '<700.00>', // verifier-2 r120 S3-1: not the AAA's figure
        }),
        T('distChecks.aaa.clear', {
          from: '[2026-01-01]',
          aaa: '<9000.00>',
          after: '<8000.00>',
        }),
        T('distChecks.aaa.noOpening', { from: '[2026-01-01]' }),
      ],
      `${lang}: proportion, wages (five cases), aaa (three) from their figures`
    );
    const other = aaa('unknown', {
      aaa: null,
      after: null,
      why: 'no figures yet',
    });
    t.equal(
      say(other),
      lang === 'en'
        ? other.words
        : T('distChecks.aaa.unknown', { from: '[2026-01-01]' }),
      `${lang}: an AAA unknown for another reason: en the tool’s words (its reason), else ours`
    );
    t.deepEqual(
      [
        say({ ...PROPORTION, check: 'basis', words: 'tool: basis' }),
        say({ ...PROPORTION, status: 'pending', words: 'tool: pending' }),
        say({
          ...PROPORTION,
          details: { ...PROPORTION.details, shareholders: [] },
          words: 'tool: no rows',
        }),
        say({
          ...WAGES_NO_PAYROLL,
          details: { year: '2026' },
          words: 'tool: year text',
        }),
        say(aaa('listed', { aaa: '1.00', after: '0.00' })),
        say({ ...PROPORTION, details: null, words: 'tool: no details' }),
      ],
      [
        'tool: basis',
        'tool: pending',
        'tool: no rows',
        'tool: year text',
        'tool words (listed)',
        'tool: no details',
      ],
      `${lang}: a check, a status or a shape not known: the tool’s words`
    );
    t.deepEqual(
      ['proportion', 'wages', 'aaa', 'basis'].map((c) =>
        sourceWords({ ...PROPORTION, check: c, source: 'tool source' }, T)
      ),
      [
        T('distChecks.source.proportion'),
        T('distChecks.source.wages'),
        T('distChecks.source.aaa'),
        'tool source',
      ],
      `${lang}: the rule in the session’s words; the tool’s for another check`
    );
  }
  t.deepEqual(
    ['listed', 'clear', 'unknown', 'ok', ''].map((status) =>
      statusOf({ ...PROPORTION, status })
    ),
    ['listed', 'clear', 'unknown', null, null],
    'the three statuses; any other: none'
  );
  t.deepEqual(
    [
      cautionFor(WAGES_NO_PAYROLL),
      cautionFor({ ...WAGES_NO_PAYROLL, status: 'unknown' }),
      cautionFor({ ...WAGES_NO_PAYROLL, status: 'clear' }),
      cautionFor(PROPORTION),
      cautionFor(AAA_NO_OPENING),
    ],
    [true, true, false, false, false],
    'the wages caution: under wages listed or unknown, not clear, not on the others'
  );
  t.end();
});

test('ui r156b 2: percentages to 2 places, half up from the exact digits; a row not as the tool sends: no table', (t) => {
  t.deepEqual(
    [
      '85.7143',
      '14.2857',
      '60.0000',
      '-25.7143',
      '0.0050',
      '0.0049',
      '-0.0049',
      '-0.0050',
      '99.9950',
      '100',
      '7.5',
      'x',
      '1.23456',
    ].map(percent2),
    [
      '85.71',
      '14.29',
      '60.00',
      '-25.71',
      '0.01',
      '0.00',
      '0.00',
      '-0.01',
      '100.00',
      '100.00',
      '7.50',
      null,
      null,
    ],
    'half up, away from zero on the half; no minus on a zero; not a decimal: null'
  );
  t.equal(proportionRows(PROPORTION)?.length, 2, 'the tool’s two rows');
  t.equal(
    proportionRows(WAGES_NO_PAYROLL),
    null,
    'not the proportion check: none'
  );
  const bad = (r: Record<string, unknown>) =>
    proportionRows({
      ...PROPORTION,
      details: {
        ...PROPORTION.details,
        shareholders: [
          { ...(PROPORTION.details!.shareholders as Any[])[0], ...r },
        ],
      },
    });
  t.deepEqual(
    [
      bad({ party: '' }),
      bad({ sharePercent: 'sixty' }),
      bad({ difference: null }),
    ],
    [null, null, null],
    'a row with a missing or odd figure: no table (the words fall back too)'
  );
  t.end();
});

/* ---- the approval page ---- */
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
    name: 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample S Corp (sample)', currency: 'USD' },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    delegateId: '',
    authority: '',
  });
}

const overview = (o: Record<string, unknown>) => ({
  kind: 'batch',
  documents: 1,
  postedCount: 0,
  byType: [],
  total: null,
  parties: { first: null, more: 0 },
  dateRange: { from: null, to: null },
  ...o,
});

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
    overview: overview({
      kind: 'journal',
      total: { amount: '900.00', currency: 'USD' },
      dateRange: { from: '2026-06-04', to: '2026-06-04' },
    }),
    ...o,
  };
}

const distribution = (o: Record<string, unknown> = {}) =>
  single({
    id: 'APR-0401',
    name: 'JV-4001',
    requestReason: 'Distribution to Blake Sample (sample)',
    snapshot: {
      schemaName: 'JournalEntry',
      name: 'JV-4001',
      date: '2026-07-01',
      accounts: [
        {
          account: 'Shareholder Distributions',
          party: 'Blake Sample',
          debit: '1000.00',
          credit: '0.00',
        },
        { account: 'Bank', debit: '0.00', credit: '1000.00' },
      ],
    },
    posting: [
      {
        account: 'Shareholder Distributions',
        party: 'Blake Sample',
        debit: '1000.00',
        credit: '0.00',
      },
      { account: 'Bank', party: null, debit: '0.00', credit: '1000.00' },
    ],
    distributionChecks: [PROPORTION, WAGES_NO_PAYROLL, AAA_NO_OPENING],
    ...o,
  });

async function approvalPage(approval: Any, lang: Lang) {
  useSession(lang);
  const api = {
    getApproval: async () => ({ approval }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async () => ({ replayed: false }),
    listInbox: async (_tk: string, q: Any) => ({
      count: 0,
      total: 0,
      waitingCount: 0,
      offset: 0,
      limit: q.limit,
      requests: [],
    }),
    waitingCount: async () => 0,
  };
  const m = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: `/a/${approval.id}`,
    props: { id: approval.id },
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
  await until(() => Boolean(m.one('signed-posting')));
  return m;
}

test('ui r156b 3: the approval page: "For your tax preparer" under the ledger rows, each check in words, each shareholder’s figures, the caution and the rule', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const T = tr(lang);
    const page = await approvalPage(distribution(), lang);
    try {
      const posts = page.one('review-posts');
      const order = posts
        ? allNodes(posts)
            .map((n) => n.props['data-test'])
            .filter(
              (x) => x === 'signed-posting' || x === 'distribution-checks'
            )
        : [];
      t.deepEqual(
        order,
        ['signed-posting', 'distribution-checks'],
        `${lang}: under the ledger rows`
      );
      const box = page.one('distribution-checks');
      t.ok(
        flat(box).startsWith(m['distChecks.title']),
        `${lang}: headed "${m['distChecks.title']}"`
      );
      t.equal(
        flat(page.one('distribution-checks-intro')),
        m['distChecks.intro'],
        `${lang}: they stop nothing`
      );
      const items = within(box, 'distribution-check');
      t.deepEqual(
        items.map((i) => [
          i.props['data-check'],
          flat(within(i, 'distribution-check-status')[0]),
          flat(within(i, 'distribution-check-words')[0]),
          within(i, 'distribution-check-caution').length,
          flat(within(i, 'distribution-check-source')[0]),
        ]),
        [
          [
            'proportion',
            m['distChecks.status.listed'],
            T('distChecks.proportion.listed', {
              from: D(lang, '2026-01-01'),
              to: D(lang, '2026-12-31'),
            }),
            0,
            T('distChecks.sourceLabel', {
              source: m['distChecks.source.proportion'],
            }),
          ],
          [
            'wages',
            m['distChecks.status.listed'],
            T('distChecks.wages.noPayroll', {
              year: 2026,
              party: 'Blake Sample',
            }),
            1,
            T('distChecks.sourceLabel', {
              source: m['distChecks.source.wages'],
            }),
          ],
          [
            'aaa',
            m['distChecks.status.unknown'],
            T('distChecks.aaa.noOpening', { from: D(lang, '2026-01-01') }),
            0,
            T('distChecks.sourceLabel', { source: m['distChecks.source.aaa'] }),
          ],
        ],
        `${lang}: the three, in the session’s words, with status and rule`
      );
      const comma = lang === 'en' ? '.' : ',';
      const pp = (v: string) =>
        T('distChecks.proportion.points', { points: v });
      const sep =
        lang === 'en'
          ? ','
          : lang === 'vi'
          ? '.'
          : ''; /* pl: 4 digits ungrouped */
      t.deepEqual(
        within(box, 'distribution-check-share').map((r) =>
          [
            'share-party',
            'share-distributions',
            'share-of-distributions',
            'share-of-shares',
            'share-difference',
          ].map((x) => flat(within(r, x)[0]))
        ),
        [
          [
            'Avery Sample',
            `6${sep}000${comma}00`,
            `85${comma}71%`,
            `60${comma}00%`,
            pp(`+25${comma}71`),
          ],
          [
            'Blake Sample',
            `1${sep}000${comma}00`,
            `14${comma}29%`,
            `40${comma}00%`,
            pp(`−25${comma}71`),
          ],
        ],
        `${lang}: each shareholder’s figures: distributions, percentages to 2 places, the difference signed`
      );
      t.ok(
        flat(within(box, 'distribution-check-caution')[0]) ===
          m['distChecks.wages.caution'],
        `${lang}: the wages caution under a wages check that isn’t clear`
      );
      if (lang !== 'en')
        t.notOk(
          /The preparer checks|no payroll run is in the books|IRC §1361\(b\)\(1\)\(D\) \(one class/.test(
            flat(box)
          ),
          `${lang}: none of the tool’s English`
        );
    } finally {
      page.unmount();
    }
  }
  for (const [label, approval] of [
    [
      'another approval (no field)',
      distribution({ distributionChecks: undefined }),
    ],
    ['an empty list', distribution({ distributionChecks: [] })],
    ['null', distribution({ distributionChecks: null })],
  ] as const) {
    const page = await approvalPage(approval, 'en');
    try {
      t.equal(
        page.byTest('distribution-checks').length,
        0,
        `${label}: nothing shown`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r185 (Product/UX r156b S4 1 and 2): “this one included” only on the receiver’s row; no payroll code: Settings’ S corporation card, linked', async (t) => {
  const noCode: DistributionCheck = {
    ...WAGES_NO_PAYROLL,
    status: 'unknown',
    details: {
      year: 2026,
      shareholders: [{ party: 'Blake Sample', payrollCode: null, wages: null }],
      toState: { setting: 'shareholderPayrollCode', party: 'Blake Sample' },
    },
  };
  for (const lang of LANGS) {
    const m = words(lang);
    const T = tr(lang);
    const page = await approvalPage(
      distribution({ distributionChecks: [PROPORTION, noCode] }),
      lang
    );
    try {
      const box = page.one('distribution-checks');
      t.deepEqual(
        within(box, 'distribution-check-share').map((r) => [
          flat(within(r, 'share-party')[0]),
          flat(allNodes(r).find((n) => n.tag === 'dt')),
        ]),
        [
          ['Avery Sample', m['distChecks.proportion.others']],
          ['Blake Sample', m['distChecks.proportion.distributions']],
        ],
        `${lang}: the receiver’s row counts this one; the other’s doesn’t`
      );
      const wages = within(box, 'distribution-check').find(
        (n) => n.props['data-check'] === 'wages'
      );
      const link = within(wages, 'distribution-check-settings')[0];
      t.deepEqual(
        [
          flat(within(wages, 'distribution-check-words')[0]),
          flat(link),
          link
            ? [link, ...allNodes(link)].find((x) => x.props.href)?.props.href
            : null,
        ],
        [
          T('distChecks.wages.noCodeLinked', {
            year: 2026,
            party: 'Blake Sample',
            card: m['distChecks.wages.cardLink'],
          }),
          m['distChecks.wages.cardLink'],
          '/settings?focus=s-corp-codes',
        ],
        `${lang}: the words whole; the card a link to it`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r156b 4: every new word in en, vi and pl, with the same placeholders', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    k.startsWith('distChecks.')
  );
  t.equal(
    keys.length,
    32,
    'thirty-two words (ui r156c: +1, unattributed; ui r185: +3, −1)'
  );
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    for (const k of keys)
      t.ok(
        m[k] &&
          m[k] !== words('en')[k] &&
          holes(m[k]) === holes(words('en')[k]),
        `${lang} ${k}`
      );
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});

test('ui r156c 1 (Product/UX r206 S3): the distributions naming no shareholder, said after the proportion check when not zero', (t) => {
  const withNone = (v: unknown) => ({
    ...PROPORTION,
    details: { ...PROPORTION.details, unattributed: v },
  });
  for (const lang of LANGS) {
    const T = tr(lang);
    const s = shownIn(lang);
    const head = (status: string) =>
      T(`distChecks.proportion.${status}`, {
        from: '[2026-01-01]',
        to: '[2026-12-31]',
      });
    const none = T('distChecks.proportion.unattributed', {
      amount: '<2000.00>',
    });
    t.deepEqual(
      [
        checkWords(withNone('2000.00'), T, s),
        checkWords({ ...withNone('2000.00'), status: 'clear' }, T, s),
        checkWords(withNone('0.00'), T, s),
        checkWords(withNone('0'), T, s),
        checkWords(PROPORTION, T, s),
        checkWords(withNone('-5.00'), T, s),
        checkWords(withNone('two'), T, s),
        checkWords(withNone(2000), T, s),
      ],
      [
        `${head('listed')} ${none}`,
        `${head('clear')} ${none}`,
        head('listed'),
        head('listed'),
        head('listed'),
        head('listed'),
        head('listed'),
        head('listed'),
      ],
      `${lang}: listed and clear both say it; zero, missing (an older request) or not a plain amount: nothing`
    );
    t.equal(
      unattributedWords(withNone(' 0.50 '), T, s),
      T('distChecks.proportion.unattributed', { amount: '<0.50>' }),
      `${lang}: a part of a unit counts`
    );
  }
  t.ok(
    /16d/.test(tr('en')('distChecks.proportion.unattributed')) &&
      /Naming the shareholder on the entry counts it\./.test(
        tr('en')('distChecks.proportion.unattributed')
      ),
    'en: line 16d only, and how to count it (Product/UX S4)'
  );
  t.end();
});
