import fs from 'fs';
import path from 'path';
import test from 'tape';

import { approvalStaleWords, entryLines } from '../src/lib/incomeDistribution';
import type { DistributionStale } from '../../agent-tools/viewTypes';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import { citReturnCsv } from '../src/lib/citReturn';
import { coopRefusalWords } from '../src/lib/coopRefusal';
import * as download from '../src/lib/download';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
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
/** All of the income from members: 70 and 0. */
const DISTRIBUTION = {
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  preview: true,
  incomeAfterTax: '70000000',
  fromMembers: '70000000',
  fromOthers: '0',
  basis: {
    revenue: '200000000',
    sharedCosts: '0',
    incomeTax: '0',
    beforeTax: { members: '70000000', others: '0', fund: '0' },
    afterTax: { members: '70000000', others: '0', fund: '0' },
    notSeparable: false,
  },
  funds: [],
  fromMembersLeft: '70000000',
  fromOthersLeft: '0',
  fromMembersByUse: '70000000',
  fromMembersByCapital: '0',
  fromOthersByUse: '0',
  fromOthersByCapital: '0',
  useShare: 10000,
  externalBasis: 'capital',
  useMeasure: 'sales',
  totalUse: '100000000',
  totalCapitalDays: '0',
  members: [],
  words: [],
  notes: [],
  fallbacks: [],
  notCounted: [],
  outsideAgreement: [],
  entriesNotInUse: [],
};
const entry = (status: string) => ({
  name: 'JV-0040',
  date: '2027-01-15',
  status,
  approval: null,
  stale: null,
});
const year = (entries: Any[] = [], refused = false): Any => ({
  candidates: [],
  questions: null,
  interest: null,
  answers: [],
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  years: [{ year: '2026', fromDate: '2026-01-01', toDate: '2026-12-31' }],
  inProgress: false,
  currency: 'VND',
  note: '',
  distribution: refused ? null : DISTRIBUTION,
  refusal: refused
    ? { code: 'DISTRIBUTION_NOTHING', message: 'nothing' }
    : null,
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
/** What to do is read before why (Product/UX, co1 ask 1). */
const actFirst = (page: Page) => {
  const all = flat(page.one('dist-check'));
  const act = all.indexOf(read(page).act);
  return act > 0 && act < all.indexOf(read(page).fact);
};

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
      t.ok(actFirst(page), `${lang}: what to do, then why`);
      t.equal(
        flat(page.one('dist-check-done')),
        said(lang, 'done').replace('{year}', '2026'),
        `${lang}: a year the accountant’s entry finished: not this one too`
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
      t.equal(
        !!page.one('dist-check-done'),
        role !== 'viewer',
        `${what}: the finished year, to who decides`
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
      t.equal(
        flat(page.one('dist-check-done')),
        said(lang, 'done').replace('{year}', '2026'),
        `${lang}: a year the accountant’s entry finished`
      );
      t.ok(actFirst(page), `${lang}: what to do, then why`);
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

test('265: the page says it wherever there is a split, and only there', async (t) => {
  const see = async (
    row: Any,
    lang: Lang = 'en',
    role: 'approver' | 'viewer' = 'approver'
  ) => {
    const page = await mount('IncomeDistribution', row, lang, role);
    try {
      return {
        preview: flat(
          page.one('dist-preview') ?? page.one('dist-check-preview')
        ),
        split: !!page.one('dist-check'),
        fact: read(page).fact,
        act: read(page).act,
        own: flat(page.one('dist-entry-own')),
      };
    } finally {
      page.unmount();
    }
  };
  for (const lang of LANGS) {
    const base = {
      preview: words(lang)['dist.preview'],
      split: true,
      fact: said(lang, 'fact'),
    };
    t.deepEqual(
      await see(year(), lang),
      {
        ...base,
        act: said(lang, 'page'),
        own: `${said(lang, 'own')} ${words(lang)['dist.named.none']}`,
      },
      `${lang}: no entry yet: check first; the accountant’s own entry isn’t known`
    );
    t.deepEqual(
      await see(year([entry('posted')]), lang),
      { ...base, act: said(lang, 'posted', 'JV-0040'), own: '' },
      `${lang}: posted: before members are paid, and no “don’t approve”`
    );
    t.deepEqual(
      await see(year([], true), lang),
      { preview: base.preview, split: false, fact: '', act: '', own: '' },
      `${lang}: a refused year: the preview alone, no split is claimed`
    );
  }
  t.equal(
    (await see(year([entry('draft')]))).act,
    said('en', 'page'),
    'a draft only: not posted'
  );
  t.equal(
    (await see(year([entry('posted')], true))).act,
    said('en', 'posted', 'JV-0040'),
    'the year refuses now, but its entry was split: said'
  );
  for (const row of [year(), year([entry('posted')])]) {
    const v = await see(row, 'en', 'viewer');
    t.deepEqual(
      [v.fact, v.act, v.own],
      [said('en', 'fact'), '', ''],
      'a viewer: the fact alone'
    );
  }
  t.end();
});

test('265: a distribution split the old way never has the new note as its own', async (t) => {
  const outOfDate = { ...SPLIT, outOfDate: true };
  for (const [name, row] of [
    ['ApprovalDetail', approval({ distributionSplit: outOfDate })],
    [
      'BatchDetail',
      batch({
        distributionSplits: [
          { schemaName: 'JournalEntry', name: 'JV-0042', ...outOfDate },
        ],
      }),
    ],
  ] as const) {
    const page = await mount(name, row, 'en');
    try {
      t.equal(page.one('dist-check'), null, `${name}: not the note`);
    } finally {
      page.unmount();
    }
  }
  const refused = (code: string) => ({
    kind: 'refused',
    why: '',
    fact: { what: 'refused', code },
  });
  const moved = { kind: 'changed', why: '', fact: { what: 'split' } };
  const differences = [
    { kind: 'fund', name: 'Quỹ (synthetic)', was: '14000000', now: '6500000' },
    { kind: 'member', name: 'A (synthetic)', was: '56000000', now: '63500000' },
  ];
  for (const lang of LANGS)
    for (const [stale, rows, key] of [
      [moved, differences, 'postedSplit'],
      [refused('DISTRIBUTION_SPLIT_CORRECTED'), [], 'postedSplit'],
      [refused('DISTRIBUTION_NOT_KNOWN'), [], 'postedNotKnown'],
    ] as const) {
      const page = await mount(
        'IncomeDistribution',
        year([{ ...entry('posted'), stale, differences: rows }]),
        lang
      );
      try {
        const line = flat(page.one('dist-entry'));
        const last = words(lang)[`dist.entry.${key}`].split('. ').pop()!;
        t.ok(line.includes(last), `${lang}, ${key}: it stays as it is`);
        if (key === 'postedSplit')
          t.ok(line.includes(words(lang)['dist.fact.split']), 'and why');
        t.deepEqual(
          page.byTest('dist-difference').map((r) => flat(r).split(' (')[0]),
          rows.map((r) => r.name.split(' (')[0]),
          `${lang}, ${key}: a row for each fund and member that differs`
        );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('265: the note lists what the rules leave open, and fewer when the year can’t be separated', async (t) => {
  const all = ['management', 'produce', 'loss', 'tax', 'exempt'];
  const whole = { ...SPLIT, notSeparable: true };
  for (const lang of LANGS)
    for (const [what, name, row, fact, points] of [
      ['one', 'ApprovalDetail', approval(), 'fact', all],
      ['a batch', 'BatchDetail', batch(), 'fact', all],
      ['the page', 'IncomeDistribution', year(), 'fact', all],
      [
        'one, whole',
        'ApprovalDetail',
        approval({ distributionSplit: whole }),
        'factNotSeparable',
        all.slice(3),
      ],
      [
        'a batch, whole',
        'BatchDetail',
        batch({
          distributionSplits: [
            { schemaName: 'JournalEntry', name: 'JV-0042', ...whole },
          ],
        }),
        'factNotSeparable',
        all.slice(3),
      ],
      [
        'the page, whole',
        'IncomeDistribution',
        { ...year(), notSeparable: true },
        'factNotSeparable',
        all.slice(3),
      ],
    ] as const) {
      const page = await mount(name, row, lang);
      try {
        const list = page.one('dist-check-points');
        t.equal(read(page).fact, said(lang, fact), `${lang}, ${what}`);
        t.equal(
          flat(list).replace(/ /g, ''),
          points
            .map((p) => said(lang, `point.${p}`))
            .join('')
            .replace(/ /g, ''),
          `${lang}, ${what}: ${points.length} points`
        );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('265: a posted distribution split the old way: it stays, and the accountant decides', async (t) => {
  const see = async (row: Any, lang: Lang, role?: 'viewer') => {
    const page = await mount('IncomeDistribution', row, lang, role);
    try {
      return flat(page.one('dist-check-old-split'));
    } finally {
      page.unmount();
    }
  };
  const stale = (what: string) => ({
    kind: 'changed',
    why: '',
    fact: { what },
  });
  for (const lang of LANGS)
    t.equal(
      await see(year([{ ...entry('posted'), stale: stale('split') }]), lang),
      said(lang, 'postedOldSplit', 'JV-0040'),
      lang
    );
  for (const [row, what] of [
    [year([entry('posted')]), 'posted and right'],
    [year([{ ...entry('posted'), stale: stale('fund') }]), 'the books moved'],
    [year([{ ...entry('draft'), stale: stale('split') }]), 'only a draft'],
  ] as const)
    t.equal(await see(row, 'en'), '', what);
  t.end();
});

test('265: the page names entries’ income from members that is in nobody’s use', async (t) => {
  const PARTY = 'Thành viên B (synthetic)';
  const r = year();
  r.distribution = {
    ...DISTRIBUTION,
    entriesNotInUse: [
      {
        party: PARTY,
        invoices: [
          {
            schemaName: 'JournalEntry',
            name: 'JV-1007',
            date: '2026-06-10',
            amount: '50000000',
          },
        ],
      },
    ],
  };
  for (const lang of LANGS) {
    const page = await mount('IncomeDistribution', r, lang);
    try {
      const said = flat(page.one('dist-not-in-use'));
      for (const part of [words(lang)['dist.notInUse'], PARTY, 'JV-1007'])
        t.ok(said.includes(part), `${lang}: ${part}`);
    } finally {
      page.unmount();
    }
  }
  const none = await mount('IncomeDistribution', year(), 'en');
  t.equal(flat(none.one('dist-not-in-use')), '', 'nothing to name');
  none.unmount();
  t.end();
});

test('265: the page names members’ invoices outside their written agreement', async (t) => {
  const PARTY = 'Thành viên B (synthetic)';
  const row = (agreements: Any[], nothingIn: string[]) => {
    const r = year();
    r.distribution = {
      ...DISTRIBUTION,
      fallbacks: [{ code: 'OUTSIDE_AGREEMENT', amount: '1000000' }],
      outsideAgreement: [
        {
          party: PARTY,
          invoices: [
            {
              schemaName: 'PurchaseInvoice',
              name: 'PINV-1001',
              date: '2026-03-10',
              amount: '1000000',
            },
          ],
          agreements,
          nothingIn,
        },
      ],
    };
    return r;
  };
  for (const lang of LANGS)
    for (const [agreement, key] of [
      [{ began: '2026-04-01', ended: '' }, 'from'],
      [{ began: '2026-04-01', ended: '2026-06-30' }, 'fromTo'],
      [null, 'nothing'],
    ] as const) {
      const w = words(lang);
      const page = await mount(
        'IncomeDistribution',
        agreement ? row([agreement], []) : row([], ['2026']),
        lang
      );
      try {
        const list = flat(page.one('dist-outside-agreement'));
        for (const part of [
          PARTY,
          'PINV-1001',
          w[`dist.outsideAgreement.${key}`].split('{')[0].trim(),
        ])
          t.ok(list.includes(part), `${lang}, ${key}: ${part}`);
        t.notOk(/[{}]/.test(list), `${lang}, ${key}: every value filled in`);
        t.ok(
          flat(page.one('dist-fallback')).startsWith(
            w['dist.fb.OUTSIDE_AGREEMENT'].split('{')[0]
          ),
          `${lang}: how much`
        );
        t.equal(page.one('dist-not-counted'), null, 'not as no member');
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('265: a sale to a member: the agreement it counts under, or that none is recorded; Approve stays', async (t) => {
  const PARTY = 'Thành viên A (synthetic)';
  const sale = { party: PARTY, date: '2026-05-10' };
  for (const lang of LANGS) {
    const w = words(lang);
    for (const agreement of [
      { began: '2026-01-01', ended: null },
      { began: '2026-01-01', ended: '2026-12-31' },
      null,
    ]) {
      const page = await mount(
        'ApprovalDetail',
        approval({
          distributionSplit: undefined,
          memberAgreement: { ...sale, agreement },
        }),
        lang
      );
      try {
        const [there, missing] = [
          flat(page.one('member-agreement')),
          flat(page.one('member-agreement-missing')),
        ];
        const what = `${lang}: ${JSON.stringify(agreement)}`;
        if (agreement) {
          t.ok(there.includes(PARTY), what);
          t.equal(missing, '', 'and no warning');
        } else {
          t.ok(missing.includes(PARTY), what);
          t.ok(missing.includes(w['review.memberAgreement.rule']), 'the rule');
          t.equal(there, '');
        }
        t.notOk((there + missing).includes('SINV-9'), 'a sale: no other named');
        t.notOk(/[{}]/.test(there + missing), 'every value filled in');
        t.equal(page.one('approve')?.props.disabled, false, 'Approve stays');
      } finally {
        page.unmount();
      }
    }
    // A journal entry's income: by the member, or it doesn't say whose.
    for (const [income, party, agreement, key] of [
      ['party', PARTY, { began: '2026-01-01', ended: null }, 'incomeFrom'],
      [
        'party',
        PARTY,
        { began: '2026-01-01', ended: '2026-12-31' },
        'incomeFromTo',
      ],
      ['party', PARTY, null, 'rule'],
      ['nobody', '', null, 'nobodyThen'],
      ['several', `${PARTY}, B`, null, 'severalThen'],
    ] as const) {
      const facts = { party, date: sale.date, income };
      const note = await mount(
        'ApprovalDetail',
        approval({
          distributionSplit: undefined,
          memberAgreement: { ...facts, agreement },
        }),
        lang
      );
      try {
        const said =
          flat(note.one('member-agreement')) +
          flat(note.one('member-agreement-missing'));
        const start = w[`review.memberAgreement.${key}`].split('{')[0];
        t.ok(said.includes(start), `${lang} ${income}: ${said}`);
        t.ok(said.includes(party), 'names who');
        t.notOk(/[{}]/.test(said));
      } finally {
        note.unmount();
      }
      if (agreement) continue;
      const many = await mount(
        'BatchDetail',
        batch({
          distributionSplits: undefined,
          memberAgreementsMissing: [
            { schemaName: 'JournalEntry', name: 'JV-7', ...facts },
          ],
        }),
        lang
      );
      try {
        const said = flat(many.one('member-agreement-missing'));
        t.ok(said.startsWith('JV-7: ') && said.includes(party), said);
        t.ok(said.includes(w[`review.memberAgreement.${key}`]));
      } finally {
        many.unmount();
      }
    }
    // Nothing in writing that year: said so, and never as an agreement.
    const nothing = { party: PARTY, date: sale.date, nothingIn: '2026' };
    const filled = (key: string) =>
      w[`review.memberAgreement.${key}`]
        .replace('{name}', 'SINV-7')
        .replace('{party}', PARTY)
        .replace('{year}', '2026');
    for (const [page, row, key] of [
      [
        'ApprovalDetail',
        approval({
          distributionSplit: undefined,
          memberAgreement: { ...nothing, agreement: null },
        }),
        'nothing',
      ],
      [
        'BatchDetail',
        batch({
          distributionSplits: undefined,
          memberAgreementsMissing: [
            { schemaName: 'SalesInvoice', name: 'SINV-7', ...nothing },
          ],
        }),
        'nothingFor',
      ],
    ] as const) {
      const shown = await mount(page, row, lang);
      try {
        const said = flat(shown.one('member-agreement-missing'));
        t.ok(said.startsWith(filled(key)), `${lang} ${page}: ${said}`);
        t.equal(shown.one('member-agreement'), null, 'no agreement shown');
      } finally {
        shown.unmount();
      }
    }
    // A credit note says which sale it goes by.
    for (const agreement of [{ began: '2026-01-01', ended: null }, null]) {
      const note = await mount(
        'ApprovalDetail',
        approval({
          distributionSplit: undefined,
          memberAgreement: { ...sale, original: 'SINV-9', agreement },
        }),
        lang
      );
      try {
        const said =
          flat(note.one('member-agreement')) +
          flat(note.one('member-agreement-missing'));
        t.ok(said.includes('SINV-9'), `${lang}: ${said}`);
        t.notOk(/[{}]/.test(said));
      } finally {
        note.unmount();
      }
    }
    const page = await mount(
      'BatchDetail',
      batch({
        distributionSplits: undefined,
        memberAgreementsMissing: ['SINV-1001', 'SINV-1002'].map((name, i) => ({
          schemaName: 'SalesInvoice',
          name,
          ...sale,
          ...(i ? { original: 'SINV-9' } : {}),
        })),
      }),
      lang
    );
    try {
      const notes = page.byTest('member-agreement-missing').map((n) => flat(n));
      t.equal(notes.length, 2, `${lang}: each sale of the batch`);
      t.deepEqual(
        notes.map((n) => n.includes('SINV-9')),
        [false, true],
        'and the sale a credit note goes by'
      );
      t.ok(notes[1].includes('SINV-1002') && notes[1].includes(PARTY));
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('265: a line says what it is for, only when it is set', async (t) => {
  const purposes = [
    'member-goods',
    'member-services',
    'member-produce',
    'member-brokering',
    'member-loan',
    'others',
    'fund',
  ];
  for (const lang of LANGS) {
    useSession(lang, 'approver');
    for (const [row, want] of [
      ...purposes.map((p) => [
        { cooperativePurpose: p },
        words(lang)[`dims.purpose.${p}`],
      ]),
      [{ cooperativePurpose: 'a-later-one' }, 'a-later-one'],
      [{ cooperativePurpose: '' }, ''],
      [{}, ''],
    ] as [Record<string, string>, string][]) {
      const part = await mountPage(
        path.resolve(pages, '../components/LineDimensions.vue'),
        { props: { row } }
      );
      try {
        t.equal(
          flat(part.one('line-purpose')),
          want,
          `${lang}: ${row.cooperativePurpose ?? 'none'}`
        );
        t.equal(!!part.one('line-dimensions'), !!want, 'no empty line');
      } finally {
        part.unmount();
      }
    }
  }
  t.end();
});

test('265: the page names whose invoices don’t count as with members, and what the register says', async (t) => {
  const PARTY = 'Thành viên B (synthetic)';
  const bill = (n: number) => ({
    schemaName: 'SalesInvoice',
    name: `SINV-${n}`,
    date: '2026-05-10',
    amount: '1000000',
  });
  const row = (membership: Any[], count = 1) => {
    const r = year();
    r.distribution = {
      ...DISTRIBUTION,
      fallbacks: [{ code: 'NOT_MEMBER_THAT_DAY', amount: `${count}000000` }],
      notCounted: [
        {
          party: PARTY,
          invoices: Array.from({ length: count }, (_, i) => bill(1001 + i)),
          membership,
        },
      ],
    };
    return r;
  };
  const see = async (r: Any, lang: Lang, role?: 'viewer') => {
    const page = await mount('IncomeDistribution', r, lang, role);
    try {
      return {
        note: flat(page.one('dist-fallback')),
        list: flat(page.one('dist-not-counted')),
        fix: flat(page.one('dist-not-counted-fix')),
      };
    } finally {
      page.unmount();
    }
  };
  const left = [
    { kind: 'official', from: '2026-01-01' },
    { kind: 'left', from: '2026-05-01' },
  ];
  for (const lang of LANGS) {
    const w = words(lang);
    const got = await see(row(left), lang);
    t.ok(
      got.note.startsWith(w['dist.fb.NOT_MEMBER_THAT_DAY'].split('{')[0]),
      `${lang}: how much`
    );
    for (const part of [
      PARTY,
      'SINV-1001',
      w['coop.memberKind.official'],
      w['dist.notCounted.left'].split('{')[0].trim(),
      w['dist.notCounted.fix'],
      w['dist.notCounted.link'],
    ])
      t.ok(got.list.includes(part), `${lang}: ${part}`);
    t.notOk(/[{}]/.test(got.list), `${lang}: every value filled in`);
  }
  const viewer = await see(row(left), 'en', 'viewer');
  t.ok(viewer.list.includes(PARTY), 'a viewer reads who');
  t.equal(viewer.fix, '', 'but isn’t told to correct the register');
  t.ok(
    (await see(row([]), 'en')).list.includes('not recorded as a member'),
    'never in the register'
  );
  const many = (await see(row(left, 7), 'en')).list;
  t.ok(many.includes('SINV-1005') && !many.includes('SINV-1006'), 'five named');
  t.ok(many.includes('2 more, '), many);
  t.deepEqual(
    await see(year(), 'en'),
    { note: '', list: '', fix: '' },
    'nothing left out: nothing said'
  );

  // A draft or a posted entry that differs only for this says so.
  const stale: DistributionStale = {
    kind: 'changed',
    why: '',
    fact: { what: 'membership', parties: [PARTY] },
  };
  for (const lang of LANGS) {
    const w = words(lang);
    const tr = (key: string, p?: Record<string, string | number>) =>
      translate(lang, key, p);
    const money = (v: string) => v;
    const day = (v: string) => v;
    const lines = entryLines(
      {
        fiscalYear: '2026',
        toDate: '2026-12-31',
        entries: [
          { ...entry('posted'), stale },
          { ...entry('draft'), name: 'JV-0041', stale },
        ],
      } as Any,
      tr,
      money,
      day,
      true
    );
    const lead = (key: string) => w[key].split('{date}')[1].split('{fact}')[0];
    t.ok(lines[0].text.includes(lead('dist.entry.postedSplit')), lines[0].text);
    t.ok(lines[1].text.includes(lead('dist.entry.staleSplit')), lines[1].text);
    for (const l of lines) t.ok(l.text.includes(PARTY), `${lang}: who`);
    const a = approvalStaleWords(
      { ...stale, fiscalYear: '2026' },
      tr,
      money,
      day
    );
    const fact = tr('dist.fact.membership', { parties: PARTY });
    t.equal(a.text, tr('dist.approval.staleSplit', { fact }), lang);
    t.equal(a.textApproved, tr('dist.approval.staleSplitApproved', { fact }));
  }
  t.end();
});

test('265: the owner names the accountant’s entry on the page, and takes it back', async (t) => {
  const candidates = [
    {
      entry: 'JV-0042',
      date: '2027-02-01',
      amount: '70000000.00',
      to: ['3388', '4181'],
      late: false,
    },
    {
      entry: 'JV-0045',
      date: '2028-02-12',
      amount: '12500000.00',
      to: ['353'],
      late: true,
    },
  ];
  const named = {
    ...entry('posted'),
    named: { change: 'APA-7', by: 'Chủ nhiệm (synthetic)', reason: 'Đã chia' },
  };
  let row: Any = { ...year([{ ...entry('draft') }]), candidates };
  let fail: ApiError | null = null;
  const sent: Any[] = [];
  const open = async (lang: Lang, role: 'approver' | 'viewer' = 'approver') => {
    useSession(lang, role);
    const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
      route: '/income-distribution?year=2026',
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({ incomeDistribution: row }),
            setApprovalSettings: async (_: string, body: Any) => {
              sent.push(body);
              if (fail) throw fail;
              row = body.distributionEntry
                ? year([named])
                : { ...year(), candidates };
              return { settings: {}, changed: true, actionId: 'APA-7' };
            },
          },
          token: () => 'synthetic-token',
          handleError: (e: unknown) => String(e),
        },
      },
    });
    await settle(8);
    return page;
  };
  type On = Record<string, ((e: unknown) => unknown) | undefined>;
  const submit = async (page: Page) => {
    const on = page.one('dist-named-form')!.props as On;
    await on.onSubmit!({ preventDefault: () => undefined });
    await settle(8);
  };
  const type = (page: Page, id: string, value: string) => {
    const on = page.one(id)!.props as On;
    (on.onChange ?? on.onInput)!({ target: { value } });
  };
  for (const lang of LANGS) {
    const w = words(lang);
    row = { ...year([{ ...entry('draft') }]), candidates };
    sent.length = 0;
    const page = await open(lang);
    try {
      t.equal(
        flat(page.one('dist-entry-own')),
        said(lang, 'own'),
        `${lang}: said beside a draft too`
      );
      await page.click('dist-named-name');
      await submit(page);
      t.equal(sent.length, 0, 'nothing sent without an entry and a reason');
      const list = flat(page.one('dist-named-entry'));
      t.ok(list.includes('3388, 4181'), `${lang}: where the money went`);
      t.equal(
        list.includes(
          w['dist.named.optionLate'].split('{to}')[1].replace(/^ · /, '')
        ),
        true,
        `${lang}: one from a later year says so`
      );
      t.equal(page.byTest('field-error').length, 2, 'both said');
      type(page, 'dist-named-reason', 'Đã chia');
      await submit(page);
      t.equal(sent.length, 0, 'nor with a reason and no entry');
      type(page, 'dist-named-entry', 'JV-0042');
      type(page, 'dist-named-reason', ' Đã chia ');
      await settle(4);
      fail = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'English', {
        reason: 'DISTRIBUTION_POSTED',
        posted: ['JV-0040'],
      } as Any);
      await submit(page);
      await settle(4);
      t.ok(
        flat(page.one('dist-named-error')).startsWith(
          w['coop.refusal.DISTRIBUTION_POSTED'].replace('{entries}', 'JV-0040')
        ),
        `${lang}: a refusal in the page’s language`
      );
      fail = null;
      await submit(page);
      await settle(8);
      t.deepEqual(
        [sent[1].distributionEntry, sent[1].reason, sent[1].approverKind],
        [{ fiscalYear: '2026', entry: 'JV-0042' }, 'Đã chia', 'human'],
        `${lang}: sent as the owner’s`
      );
      t.ok(
        flat(page.one('dist-named-notice')).includes('JV-0042'),
        `${lang}: said when saved`
      );
      t.equal(read(page).act, said(lang, 'named', 'JV-0040'), `${lang}: done`);
      t.ok(flat(page.one('dist-named-who')).includes('Đã chia'));
      t.notOk(page.one('dist-entry-own'), 'the hint has gone');

      await page.click('dist-named-withdraw');
      type(page, 'dist-named-reason', 'Nhầm');
      await settle(4);
      await submit(page);
      await settle(8);
      t.deepEqual(sent[2].withdrawDistributionEntry, { change: 'APA-7' });
      t.ok(page.one('dist-named-name'), `${lang}: it can be named again`);
    } finally {
      page.unmount();
    }
  }
  row = year([named]);
  const viewer = await open('en', 'viewer');
  try {
    t.ok(viewer.one('dist-named-who'), 'a viewer reads who said so');
    t.notOk(viewer.one('dist-named-withdraw'), 'and can’t take it back');
  } finally {
    viewer.unmount();
  }
  row = { ...year(), candidates };
  const reader = await open('en', 'viewer');
  try {
    t.notOk(reader.one('dist-named'), 'nor name one');
  } finally {
    reader.unmount();
  }
  t.end();
});

test('265: why an entry can’t be the year’s distribution, in each language', (t) => {
  for (const lang of LANGS) {
    const said = coopRefusalWords(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'Server English', {
        reason: 'DISTRIBUTION_ENTRY_UNFIT',
        entry: 'JV-1003',
        yearEnd: '2026-12-31',
      }),
      (key, params) => translate(lang, key, params),
      { day: (d) => d, num: String }
    );
    t.ok(
      said?.startsWith('JV-1003 ') &&
        said.includes('2026') &&
        !/[{}]|Server English/.test(said),
      `${lang}: ${String(said)}`
    );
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
      t.equal(
        page.byTest('cit-return-b4-cash').length,
        1,
        `${lang}: on [B4] only`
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

test('265: the page names nothing for the owner, even the only entry it could be', async (t) => {
  useSession('en', 'approver');
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/DistributionEntryNamed.vue'),
    {
      route: '/income-distribution',
      props: {
        owner: true,
        page: {
          ...year(),
          candidates: [
            {
              entry: 'JV-0042',
              date: '2027-02-01',
              amount: '1.00',
              to: ['353'],
              late: false,
            },
          ],
        },
      },
    }
  );
  try {
    await page.click('dist-named-name');
    t.equal(
      page.one('dist-named-entry')!.props.modelValue ??
        page.one('dist-named-entry')!.props.value,
      '',
      'the owner chooses'
    );
    t.ok(page.one('dist-named-several'), 'and is told which of several');
  } finally {
    page.unmount();
  }
  t.end();
});

test('270: a cooperative’s return names the exempt fund income beside C2', async (t) => {
  const { CIT_RETURN_PAYABLE } = await import('../gallery/sample/citReturn');
  const sheet = path.resolve(__dirname, '../src/components/CitReturnSheet.vue');
  const note = words('en')['citReturn.c2.fund'];
  const coop = {
    ...CIT_RETURN_PAYABLE,
    notFilled: CIT_RETURN_PAYABLE.notFilled.map((n) =>
      n.id === 'C2' ? { ...n, note } : n
    ),
  };
  for (const lang of LANGS) {
    useSession(lang, 'approver');
    for (const ret of [coop, CIT_RETURN_PAYABLE]) {
      const page = await mountPage(sheet, {
        route: '/cit-return',
        props: { ret },
      });
      try {
        const own = page.where('data-ids', 'C2');
        if (ret === coop) {
          t.equal(own.length, 1, `${lang}: C2 on a line of its own`);
          t.ok(
            textOf(own[0]).includes(words(lang)['citReturn.c2.fund']),
            `${lang}: the sentence beside it`
          );
        } else {
          t.equal(own.length, 0, `${lang}: C2 with the others elsewhere`);
          t.notOk(page.one('cit-return-c2-fund'), `${lang}: nothing said`);
        }
      } finally {
        page.unmount();
      }
    }
  }
  const noted = (c: typeof coop) =>
    citReturnCsv(c)
      .split('\r\n')
      .filter((l) => l.startsWith('note,C2,')).length;
  t.deepEqual([noted(coop), noted(CIT_RETURN_PAYABLE)], [1, 0], 'the CSV');
  t.ok(
    citReturnCsv(coop).includes(note.replace(/"/g, '""')),
    'the CSV: the sentence itself'
  );
  t.end();
});

test('269: a cooperative’s statement says the rule it follows, in the owner’s language', async (t) => {
  const file = path.resolve(
    __dirname,
    '../src/components/CooperativeStatementNote.vue'
  );
  for (const lang of LANGS) {
    useSession(lang, 'viewer');
    for (const [data, there] of [
      [{ cooperativeNote: 'English' }, true],
      [{ total: '0' }, false],
      [null, false],
    ] as const) {
      const page = await mountPage(file, { route: '/', props: { data } });
      try {
        const note = page.one('cooperative-statement-note');
        t.equal(
          flat(note),
          there ? words(lang)['statement.cooperative'] : '',
          `${lang}: ${there ? 'said' : 'nothing'}`
        );
      } finally {
        page.unmount();
      }
    }
  }
  for (const name of [
    'BalanceSheet',
    'ProfitAndLoss',
    'CashFlow',
    'ChangesInEquity',
    'StatutoryForms',
  ])
    t.equal(
      fs
        .readFileSync(path.join(pages, `${name}.vue`), 'utf8')
        .split('<CooperativeStatementNote ').length,
      2,
      `${name}: above its figures`
    );
  t.end();
});

test('269: Statutory forms: the warning comes before Save as PDF, even while the form loads', async (t) => {
  const summary = {
    id: 'VN-B01a-DNN',
    country: 'Vietnam',
    name: { local: 'Mẫu B01a-DNN', en: 'Form B01a-DNN' },
    basis: 'Thông tư 133/2016/TT-BTC',
    kind: 'position',
    status: 'preview',
    statusNote: null,
    applies: true,
    columns: [],
  };
  for (const lang of LANGS)
    for (const said of [true, false]) {
      useSession(lang, 'approver');
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: '/forms?form=VN-B01a-DNN&from=2026-01-01&to=2026-12-31',
        mocks: {
          'lib/useApi': {
            api: {
              view: (_: string, name: string) =>
                name === 'statutory-forms'
                  ? Promise.resolve({
                      statutoryForms: {
                        count: 1,
                        forms: [summary],
                        organizationType: said ? 'cooperative' : 'tt133',
                        ...(said ? { cooperativeNote: 'English' } : {}),
                      },
                    })
                  : new Promise(() => undefined),
            },
            token: () => 'synthetic-token',
            handleError: String,
          },
        },
      });
      try {
        await settle(8);
        const nodes = allNodes(page.root);
        const pdf = nodes.indexOf(page.one('form-pdf')!);
        const note = page.one('cooperative-statement-note');
        t.ok(pdf > 0, `${lang}: Save as PDF is there while it loads`);
        if (said)
          t.ok(
            !!note && nodes.indexOf(note) < pdf,
            `${lang}: the warning before it`
          );
        else t.notOk(note, `${lang}: nothing to a company`);
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('cleanup: the session and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
