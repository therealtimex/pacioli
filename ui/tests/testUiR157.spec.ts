import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  cardRefusal,
  methodLabel,
  methodState,
  methodWords,
  payoutBanks,
  payoutBody,
  payoutIssues,
  waitingDays,
} from '../src/lib/cardClearing';
import type { Clearing } from '../src/lib/cardClearing';
import { VIEWER_PAGES } from '../src/lib/credentials';
import { allNodes, mountPage, settle, textOf } from './sfc';
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r157 (issue 74 U1; agent r203c's routes, agent-tools/VIEW.md "Card
 * clearing (#74)"), on synthetic data only, with the API mocked:
 * 1. The lib: the days still waiting, the payout's field checks and body,
 *    every refusal in words by details.reason (en/vi/pl, no codes).
 * 2. The page: the balance, what can still be paid out, the oldest's age,
 *    the waiting days oldest first, the drafted payouts; no method; several.
 * 3. Draft the payout: asked at the fields first, nothing sent; the body;
 *    the notice with the approval and, with a second approver required,
 *    who decides; a refusal in words.
 * 4. A viewer reads the page: no payout form, no bank or settings read.
 * 5. The day: the company's today, not the process's (HCM, LA).
 * 6. Settings: the switch (on only): a reason first; the body; the answer
 *    in words from its fields; the refusals.
 * 7. Every new word in en, vi and pl with the same placeholders.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const D = (lang: Lang, iso: string) =>
  lang === 'pl' ? iso.split('-').reverse().join('.') : iso;
const M = (lang: Lang, v: string) => (lang === 'en' ? v : v.replace('.', ','));
/** A link's address (a router-link renders an <a>). */
const hrefOf = (n: TestNode | null | undefined) =>
  n
    ? String([n, ...allNodes(n)].find((x) => x.props.href)?.props.href ?? '')
    : '';
const CODES =
  /[A-Z]{3,}_[A-Z_]{3,}|VALIDATION_ERROR|BUSINESS_RULE|cardClearing\.|bankLine|draftedBy/;

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function signIn(
  lang: Lang,
  o: {
    who?: 'owner' | 'viewer' | 'approver';
    zone?: string;
    type?: string;
  } = {}
) {
  const s = ses();
  if (o.who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'CRED-0002');
  else if (o.who === 'approver')
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'CRED-0003');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Card Shop (sample)',
      currency: 'USD',
      timeZone: o.zone ?? 'America/Los_Angeles',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Card Shop (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: o.type ?? 'c-corp',
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const tr = (lang: Lang) => (k: string, p?: Record<string, string | number>) =>
  fillIn(
    words(lang),
    k,
    Object.fromEntries(Object.entries(p ?? {}).map(([a, b]) => [a, String(b)]))
  );
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function choose(n: TestNode | null | undefined, value: string) {
  for (const f of [n?.props.onChange].flat())
    if (typeof f === 'function')
      (f as (e: unknown) => void)({ target: { value } });
  await settle(6);
}
async function submit(page: Any, test: string) {
  for (const h of [page.one(test)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}

const CLEARING: Clearing = {
  clearingAccount: 'Card Clearing',
  asOf: '2026-12-10',
  balance: '100.00',
  days: [
    { date: '2026-11-28', taken: '40.00', waiting: '0.00' },
    { date: '2026-12-01', taken: '30.00', waiting: '30.00' },
    { date: '2026-12-03', taken: '50.00', waiting: '50.00' },
    { date: '2026-12-08', taken: '20.00', waiting: '20.00' },
  ],
  oldestWaiting: '2026-12-01',
  oldestWaitingDays: 9,
  draftPayouts: [{ name: 'JV-0101', date: '2026-12-09', gross: '12.00' }],
  availableForPayout: '88.00',
};
const LINES = [
  {
    name: 'BSL-0001',
    statement: 'BST-1',
    account: 'Bank',
    date: '2026-12-09',
    currency: 'USD',
    amount: '75.00',
    foreignAmount: null,
    direction: 'in',
    description: 'Card processor payout',
    reference: 'PO-1',
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
  },
  {
    name: 'BSL-0002',
    statement: 'BST-1',
    account: 'Bank',
    date: '2026-12-09',
    currency: 'USD',
    amount: '-15.00',
    foreignAmount: null,
    direction: 'out',
    description: 'Rent',
    reference: null,
    status: 'Unreconciled',
    payment: null,
    journalEntry: null,
  },
];

/** The card-clearing routes as agent r203c answers them, with state. */
function server(
  o: {
    methods?: { name: string; account: string | null }[];
    /** ui r156c: the bank view's accounts. */
    banks?: Any[];
    /** ui r157b: the card-clearing view as agent r204 answers it. */
    cardView?: (params: Any) => Any;
    second?: boolean;
    refuse?: { status: number; code: string; details: Any } | null;
  } = {}
) {
  const reads: [string, Any][] = [];
  const sent: [string, Any][] = [];
  const methods = o.methods ?? [{ name: 'Card', account: 'Card Clearing' }];
  const api = {
    view: async (_tk: string, route: string, params: Any = {}) => {
      reads.push([route, params]);
      if (route === 'card-clearing' && o.cardView) return o.cardView(params);
      if (route === 'card-clearing') {
        const method =
          params.method ?? (methods.length === 1 ? methods[0].name : null);
        return {
          methods,
          method,
          clearing: method
            ? { ...CLEARING, asOf: params.asOf ?? CLEARING.asOf }
            : null,
        };
      }
      if (route === 'bank')
        return {
          count: 2,
          accounts: o.banks ?? [
            { account: 'Bank', currency: 'USD', foreign: false },
            { account: 'Euro Bank', currency: 'EUR', foreign: true },
          ],
        };
      if (route === 'bank/lines')
        return { count: 2, total: 2, truncated: false, lines: LINES };
      throw new Error(`no view ${route}`);
    },
    approvalSettings: async () => {
      reads.push(['approvalSettings', {}]);
      return {
        settings: {
          requireSecondApprover: !!o.second,
          purchaseOrderApprovalAbove: null,
          timeZone: 'America/Los_Angeles',
          timeZoneSource: 'set',
        },
      };
    },
    approverActions: async () => ({ actions: [] }),
    draftCardPayout: async (_tk: string, body: Any) => {
      sent.push(['payout', body]);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(r.status, r.code, 'server words', r.details);
      }
      return {
        draftedBy: body.draftedBy,
        payout: {
          name: 'JV-0102',
          payout: {
            clearingAccount: 'Card Clearing',
            bankAccount: 'Bank',
            feeAccount: 'Merchant Fees',
            date: '2026-12-09',
            net: '75.00',
            fees: body.fees ?? '0.00',
            gross: body.fees ? '78.00' : '75.00',
            balanceBefore: '100.00',
            balanceAfter: '22.00',
            bankLine: body.bankLine,
          },
        },
        approval: {
          kind: 'approval',
          created: true,
          approval: { id: 'APR-0042', status: 'pending' },
        },
        replayed: false,
      };
    },
    setCardClearing: async (_tk: string, body: Any) => {
      sent.push(['switch', body]);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(r.status, r.code, 'server words', r.details);
      }
      return {
        cardClearing: {
          on: true,
          method: {
            name: body.cardClearing.method ?? 'Card',
            account: 'Card Clearing',
            created: true,
            onClearing: true,
          },
          clearingAccount: {
            name: 'Card Clearing',
            accountNumber: null,
            created: true,
          },
          feeAccount: {
            name: 'Merchant Fees',
            accountNumber: null,
            created: false,
          },
          notes: ['server note'],
        },
        till: null,
        auditRecord: 'AUD-1',
      };
    },
  };
  return {
    reads,
    sent,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
async function cardPage(mocks: Any, route = '/card-clearing?asOf=2026-12-10') {
  const page = await mountPage(path.join(pages, 'CardClearing.vue'), {
    route,
    mocks,
  });
  await settle(8);
  return page;
}
const todayIn = (zone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const REFUSALS: {
  name: string;
  details: Any;
  key: string;
  params: (lang: Lang) => Record<string, string>;
}[] = [
  {
    name: 'PAYOUT_ABOVE_CLEARING',
    details: {
      field: 'net',
      reason: 'PAYOUT_ABOVE_CLEARING',
      clearingAccount: 'Card Clearing',
      lowest: '60.00',
      lowestOn: '2026-12-09',
      date: '2026-12-09',
      gross: '200.00',
      balance: '100.00',
      drafted: '0.00',
      available: '60.00',
    },
    key: 'cardClearing.refused.aboveClearing',
    params: (l) => ({
      gross: M(l, '200.00'),
      date: D(l, '2026-12-09'),
      account: 'Card Clearing',
      available: M(l, '60.00'),
      balance: M(l, '100.00'),
      lowest: M(l, '60.00'),
      lowestOn: D(l, '2026-12-09'),
    }),
  },
  {
    name: 'PAYOUT_ABOVE_CLEARING with drafted payouts',
    details: {
      reason: 'PAYOUT_ABOVE_CLEARING',
      clearingAccount: 'Card Clearing',
      lowest: '100.00',
      lowestOn: '2026-12-10',
      date: '2026-12-09',
      gross: '200.00',
      balance: '100.00',
      drafted: '12.00',
      available: '88.00',
    },
    // ui r185 (words-r185 W4c): the lowest is the balance: not said again.
    key: 'cardClearing.refused.aboveClearingDraftedFlat',
    params: (l) => ({
      gross: M(l, '200.00'),
      date: D(l, '2026-12-09'),
      account: 'Card Clearing',
      available: M(l, '88.00'),
      balance: M(l, '100.00'),
      lowest: M(l, '100.00'),
      lowestOn: D(l, '2026-12-10'),
      drafted: M(l, '12.00'),
    }),
  },
  {
    name: 'BANK_LINE_NOT_OPEN',
    details: {
      field: 'bankLine',
      reason: 'BANK_LINE_NOT_OPEN',
      status: 'Reconciled',
    },
    key: 'cardClearing.refused.lineNotOpen',
    params: (l) => ({ status: words(l)['cardClearing.line.reconciled'] }),
  },
  {
    name: 'NOT_A_CARD_METHOD (agent r202)',
    details: {
      field: 'cardClearing.method',
      reason: 'NOT_A_CARD_METHOD',
      method: 'Bank',
    },
    key: 'cardClearing.refused.notCard',
    params: () => ({ method: 'Bank' }),
  },
  {
    name: 'METHOD_IN_OPEN_SESSION',
    details: {
      field: 'paymentMethods',
      reason: 'METHOD_IN_OPEN_SESSION',
      method: 'Card',
      sessions: ['POS-0003', 'POS-0004'],
    },
    key: 'cardClearing.refused.methodInSession',
    params: () => ({ method: 'Card', sessions: 'POS-0003, POS-0004' }),
  },
  {
    name: 'TILL_SESSION_OPEN',
    details: {
      field: 'till',
      reason: 'TILL_SESSION_OPEN',
      session: 'POS-0003',
    },
    key: 'cardClearing.refused.tillOpen',
    params: () => ({ session: 'POS-0003' }),
  },
  ...(
    [
      ['ACCOUNT_CLOSED', 'accountClosed'],
      ['NOT_A_CLEARING_ACCOUNT', 'notClearing'],
      ['NOT_A_FEE_ACCOUNT', 'notFee'],
      ['PARENT_HAS_POSTINGS', 'parentHasPostings'],
      ['PARENT_IS_CLEARING', 'parentIsClearing'],
      ['CHART_UNKNOWN', 'chartUnknown'],
    ] as const
  ).map(([reason, key]) => ({
    name: reason,
    details: { field: 'cardClearing', reason, account: '1131 Card Clearing' },
    key: `cardClearing.refused.${key}`,
    params: () => ({ account: '1131 Card Clearing' }),
  })),
];

test('ui r157 1: the lib: days still waiting, the payout’s checks and body, every refusal in words', async (t) => {
  t.deepEqual(
    waitingDays(CLEARING).map((d) => d.date),
    ['2026-12-01', '2026-12-03', '2026-12-08'],
    'a day paid out in full is not waiting; oldest first'
  );
  t.deepEqual(
    [
      payoutIssues({ bankLine: '', fees: '', remark: '' }),
      payoutIssues({ bankLine: 'BSL-1', fees: '3,00', remark: '' }),
      payoutIssues({ bankLine: 'BSL-1', fees: '-3', remark: '' }),
      payoutIssues({ bankLine: 'BSL-1', fees: ' 3.5 ', remark: '' }),
    ],
    [['bankLine'], ['fees'], ['fees'], []],
    'a line first; fees a plain amount, never negative'
  );
  t.deepEqual(
    [
      payoutBody(
        'Card',
        { bankLine: 'BSL-1', fees: '', remark: ' ' },
        'Sam',
        'cp-123456789'
      ),
      payoutBody(
        'Card',
        { bankLine: 'BSL-1', fees: '0.00', remark: '' },
        'Sam',
        'cp-123456789'
      ),
      payoutBody(
        'Card (B)',
        { bankLine: 'BSL-1', fees: '3.00', remark: ' Nov ' },
        'Sam',
        'cp-123456789'
      ),
    ],
    [
      {
        method: 'Card',
        bankLine: 'BSL-1',
        draftedBy: 'Sam',
        idempotencyKey: 'cp-123456789',
      },
      {
        method: 'Card',
        bankLine: 'BSL-1',
        draftedBy: 'Sam',
        idempotencyKey: 'cp-123456789',
      },
      {
        method: 'Card (B)',
        bankLine: 'BSL-1',
        fees: '3.00',
        remark: 'Nov',
        draftedBy: 'Sam',
        idempotencyKey: 'cp-123456789',
      },
    ],
    'the body: no fees when none, the note trimmed, never a reason or a feeAccount'
  );
  const { session } = ses();
  for (const lang of LANGS) {
    signIn(lang);
    const fmt = await import('../src/lib/format');
    for (const r of REFUSALS) {
      const said = cardRefusal(
        new ApiError(409, 'CONFLICT', 'server words', r.details),
        tr(lang),
        (d) => fmt.day(d),
        (v) => fmt.amt(v),
        {}
      );
      t.equal(
        said,
        fillIn(words(lang), r.key, r.params(lang)),
        `${lang} ${r.name}`
      );
      t.notOk(CODES.test(said ?? ''), `${lang} ${r.name}: no code`);
    }
  }
  t.equal(
    cardRefusal(
      new ApiError(400, 'VALIDATION_ERROR', 'x', { reason: 'SOMETHING_NEW' }),
      tr('en'),
      (d) => d,
      (v) => v
    ),
    null,
    'an unknown reason: null (the server’s words then)'
  );
  void session;
  t.end();
});

test('ui r157 2: the page: balance, what can still be paid out, the oldest’s age, the days, the drafted payouts', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const { mocks } = server();
    const page = await cardPage(mocks);
    try {
      t.deepEqual(
        [
          flat(page.one('card-clearing-balance')),
          flat(page.one('card-clearing-available')),
          flat(page.one('card-clearing-oldest')),
        ],
        [
          M(lang, '100.00'),
          M(lang, '88.00'),
          fillIn(m, 'cardClearing.oldest', {
            date: D(lang, '2026-12-01'),
            days: '9',
          }),
        ],
        `${lang}: the summary`
      );
      t.deepEqual(
        page
          .byTest('card-clearing-day')
          .map((n) => flat(allNodes(n).find((x) => x.tag === 'td'))),
        ['2026-12-01', '2026-12-03', '2026-12-08'].map((d) => D(lang, d)),
        `${lang}: the days still waiting, oldest first; a day paid out is not listed`
      );
      t.ok(
        flat(page.one('card-clearing-drafted')).startsWith('JV-0101'),
        `${lang}: the drafted payout`
      );
      t.notOk(
        CODES.test(flat(page.one('card-clearing'))),
        `${lang}: no API names`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  const none = await cardPage(server({ methods: [] }).mocks);
  try {
    t.deepEqual(
      [
        // Task ga5: the why is StateBlock's empty title, its way out the
        // description (card-clearing-turn-on).
        `${flat(none.one('card-clearing-none'))} ${flat(
          none.one('card-clearing-turn-on')
        )}`,
        !!none.one('card-clearing-summary'),
      ],
      [words('en')['cardClearing.none'], false],
      'no card method: says so, points to Settings'
    );
  } finally {
    none.unmount();
  }
  const several = server({
    methods: [
      { name: 'Card', account: 'Card Clearing' },
      { name: 'Card (Processor B)', account: 'Card Clearing B' },
    ],
  });
  const many = await cardPage(several.mocks);
  try {
    t.deepEqual(
      [
        !!many.one('card-clearing-method'),
        !!many.one('card-clearing-pick'),
        !!many.one('card-clearing-summary'),
      ],
      [true, true, false],
      'several methods: choose one first'
    );
    await choose(many.one('card-clearing-method'), 'Card (Processor B)');
    t.deepEqual(
      [
        many.route().query.method,
        several.reads.filter((r) => r[0] === 'card-clearing').pop()?.[1].method,
      ],
      ['Card (Processor B)', 'Card (Processor B)'],
      'the method chosen goes in the address and the read'
    );
  } finally {
    many.unmount();
  }
  t.end();
});

test('ui r157 3: draft the payout: the fields first; the body; the notice and the approval; a refusal in words', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const s = server({ second: true });
    const page = await cardPage(s.mocks);
    try {
      await choose(page.one('card-payout-bank'), 'Bank');
      t.deepEqual(
        page.byTest('card-payout-line-BSL-0001').length +
          page.byTest('card-payout-line-BSL-0002').length,
        1,
        `${lang}: money-in lines only`
      );
      t.notOk(
        flat(page.one('card-payout-bank')).includes('Euro Bank'),
        `${lang}: a foreign bank account isn’t offered`
      );
      fill(page.one('card-payout-fees'), '3,00');
      await submit(page, 'card-payout-form');
      const form = flat(page.one('card-payout-form'));
      t.deepEqual(
        [
          form.includes(m['cardClearing.payout.lineMissing']),
          form.includes(m['cardClearing.payout.feesBad']),
          s.sent.length,
        ],
        [true, true, 0],
        `${lang}: asked at the fields; nothing sent`
      );
      await choose(page.one('card-payout-line-BSL-0001'), 'BSL-0001');
      fill(page.one('card-payout-fees'), '3.00');
      fill(page.one('card-payout-remark'), 'Synthetic payout');
      await submit(page, 'card-payout-form');
      const body = s.sent[0]?.[1] ?? {};
      t.deepEqual(
        [
          body.method,
          body.bankLine,
          body.fees,
          body.remark,
          body.draftedBy,
          /^cp-/.test(body.idempotencyKey),
          'reason' in body,
        ],
        [
          'Card',
          'BSL-0001',
          '3.00',
          'Synthetic payout',
          'Sample Owner',
          true,
          false,
        ],
        `${lang}: the body`
      );
      const done = flat(page.one('card-payout-done'));
      t.ok(
        done.startsWith(
          fillIn(m, 'cardClearing.payout.done', {
            name: 'JV-0102',
            gross: M(lang, '78.00'),
            account: 'Card Clearing',
            net: M(lang, '75.00'),
            bank: 'Bank',
            fees: M(lang, '3.00'),
            date: D(lang, '2026-12-09'),
          })
        ) &&
          done.includes(
            fillIn(m, 'cardClearing.payout.waits', { id: 'APR-0042' })
          ),
        `${lang}: the notice: ${done.slice(0, 80)}`
      );
      t.deepEqual(
        [
          /\/a\/APR-0042$/.test(hrefOf(page.one('card-payout-approval'))),
          flat(page.one('card-payout-second')),
        ],
        [true, m['cardClearing.payout.second']],
        `${lang}: the approval’s page; a second approver decides`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  const r = REFUSALS[0];
  const s = server({
    refuse: { status: 409, code: 'CONFLICT', details: r.details },
  });
  const page = await cardPage(s.mocks);
  try {
    await choose(page.one('card-payout-bank'), 'Bank');
    await choose(page.one('card-payout-line-BSL-0001'), 'BSL-0001');
    await submit(page, 'card-payout-form');
    t.equal(
      flat(page.one('card-payout-refused')),
      fillIn(words('en'), r.key, r.params('en')),
      'the refusal in words, under the form'
    );
    t.notOk(page.one('card-payout-second'), 'no notice after a refusal');
  } finally {
    page.unmount();
  }
  const one = server({ second: false });
  const p2 = await cardPage(one.mocks);
  try {
    await choose(p2.one('card-payout-bank'), 'Bank');
    await choose(p2.one('card-payout-line-BSL-0001'), 'BSL-0001');
    await submit(p2, 'card-payout-form');
    t.deepEqual(
      [
        !!p2.one('card-payout-done'),
        !!p2.one('card-payout-second'),
        'fees' in (one.sent[0]?.[1] ?? {}),
      ],
      [true, false, false],
      'no second approver required: no such line; no fees: none sent'
    );
  } finally {
    p2.unmount();
  }
  t.end();
});

test('ui r157 4: a viewer reads the page: no payout form, no bank or settings read', async (t) => {
  signIn('en', { who: 'viewer' });
  const s = server();
  const page = await cardPage(s.mocks);
  try {
    t.deepEqual(
      [
        !!page.one('card-clearing-summary'),
        !!page.one('card-payout'),
        s.reads.map((r) => r[0]),
        VIEWER_PAGES.has('card-clearing'),
      ],
      [true, false, ['card-clearing'], true],
      'the summary only; card-clearing is a viewer’s page'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r157 5: the day the page opens on is the company’s today, not the process’s', async (t) => {
  for (const zone of ['Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
    signIn('en', { zone });
    const s = server();
    const page = await cardPage(s.mocks, '/card-clearing');
    try {
      const shown = page.one('card-clearing-asof');
      t.deepEqual(
        [
          shown?.props.modelValue ?? shown?.props.value,
          s.reads.find((r) => r[0] === 'card-clearing')?.[1].asOf,
        ],
        [todayIn(zone), undefined],
        `${zone} (process ${
          process.env.TZ ?? 'local'
        }): the field shows ${todayIn(zone)}; the server takes its own today`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r157 6: Settings: card clearing, a change row (task set3 P3): a reason first; the body; the answer in words; the refusals', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    const s = server({ methods: [] });
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: s.mocks,
    });
    await settle(8);
    try {
      t.equal(
        flat(page.one('card-clearing-methods-none')),
        m['cardClearing.settings.noMethods'],
        `${lang}: no card method yet`
      );
      await openRow(page, 'card-clearing');
      await saveRow(page, 'card-clearing');
      t.deepEqual(
        [
          flat(page.where('id', 'card-clearing-edit')[0]).includes(
            m['decide.needReason']
          ),
          s.sent.length,
        ],
        [true, 0],
        `${lang}: a reason first; nothing sent`
      );
      fillRowReason(page, 'card-clearing', 'Synthetic: card terminal');
      await saveRow(page, 'card-clearing');
      await settle(8);
      t.deepEqual(
        s.sent[0]?.[1],
        {
          cardClearing: { on: true },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: card terminal',
        },
        `${lang}: on, for "Card" (no method sent), the owner’s act`
      );
      t.notOk(rowOpen(page, 'card-clearing'), `${lang}: saved: the row closes`);
      // task set3 P3b (Product/UX P3a): one sentence, what is now true;
      // what was made or reused stays in the log and the agent's answer.
      t.equal(
        flat(page.where('id', 'card-clearing-saved')[0]),
        fillIn(m, 'settings.cardClearing.on', {
          method: m['cardClearing.cardName'],
        }),
        `${lang}: the saved line: on for Card, one sentence, not the server’s English notes`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  const s = server({
    methods: [],
    refuse: {
      status: 400,
      code: 'VALIDATION_ERROR',
      details: REFUSALS[3].details,
    },
  });
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: s.mocks,
  });
  await settle(8);
  try {
    await openRow(page, 'card-clearing');
    fill(page.one('card-clearing-method-name'), ' Bank ');
    fillRowReason(page, 'card-clearing', 'Synthetic');
    await saveRow(page, 'card-clearing');
    await settle(8);
    t.deepEqual(
      [
        s.sent[0]?.[1].cardClearing,
        flat(page.where('id', 'card-clearing-error')[0]).includes(
          fillIn(words('en'), REFUSALS[3].key, { method: 'Bank' })
        ),
        rowOpen(page, 'card-clearing'),
      ],
      [{ on: true, method: 'Bank' }, true, true],
      'a named method is sent trimmed; "Bank" refused in words in the open row (agent r202)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r157 7: every new word in en, vi and pl, with the same placeholders', (t) => {
  const keys = Object.keys(words('en')).filter(
    (k) => k.startsWith('cardClearing.') || k === 'nav.cardClearing'
  );
  t.equal(
    keys.length,
    83,
    'eighty-three words (r157b: +6, −2; ui r156c: +5; ui r185: +6; vn12: +1)'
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

/* ---- ui r157b (agent r204): where each card method stands ---- */
const ON = {
  name: 'Card',
  account: 'Card Clearing',
  onClearing: true,
  clearingAccount: 'Card Clearing',
  note: null,
};
const NEVER = {
  name: 'Card',
  account: 'Bank',
  onClearing: false,
  clearingAccount: null,
  note: 'server note: never',
};
const NO_ACCOUNT = {
  name: 'Card (Processor C)',
  account: null,
  onClearing: false,
  clearingAccount: null,
  note: 'server note: no account',
};
const MOVED = {
  name: 'Card (Processor B)',
  account: 'Bank',
  onClearing: false,
  clearingAccount: 'Card Clearing (Card (Processor B))',
  note: 'server note: moved',
};
/** As agent r204 answers: the named method, else the only one on clearing. */
const r204 = (methods: Any[]) => (params: Any) => {
  const on = methods.filter((m) => m.onClearing);
  const named = params.method
    ? methods.find((m) => m.name === params.method)
    : on.length === 1
    ? on[0]
    : null;
  return {
    methods,
    method: named?.name ?? null,
    clearing:
      named && named.onClearing
        ? { ...CLEARING, clearingAccount: named.account }
        : null,
    note: named && !named.onClearing ? named.note : null,
  };
};

test('ui r157 8 (r157b, agent r204): a method’s state from its fields, in the session’s words', (t) => {
  t.deepEqual(
    [ON, NEVER, NO_ACCOUNT, MOVED].map(methodState),
    ['on', 'never', 'noAccount', 'moved'],
    'on clearing; never switched on; no account; moved off its clearing account'
  );
  t.deepEqual(
    [
      methodState({ name: 'Card', account: 'Card Clearing' }),
      methodState({ name: 'Card', account: null }),
    ],
    ['on', 'noAccount'],
    'an answer from before r204: an account is on clearing, none is not'
  );
  for (const lang of LANGS) {
    const T = tr(lang);
    t.deepEqual(
      [ON, NEVER, NO_ACCOUNT, MOVED].map((x) => methodWords(x, T)),
      [
        T('cardClearing.state.on', {
          method: T('cardClearing.cardName'),
          account: 'Card Clearing',
        }),
        T('cardClearing.state.never', {
          method: T('cardClearing.cardName'),
          account: 'Bank',
        }),
        T('cardClearing.state.noAccount', { method: 'Card (Processor C)' }),
        T('cardClearing.state.moved', {
          method: 'Card (Processor B)',
          account: 'Bank',
          clearing: 'Card Clearing (Card (Processor B))',
        }),
      ],
      `${lang}: each state in words, never the server’s English note`
    );
  }
  t.end();
});

test('ui r157 9 (r157b): the page says why there is no summary: the method not on clearing, none on it, or one to choose; drafted payouts say how they post', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const T = tr(lang);
    signIn(lang);
    const one = await cardPage(server({ cardView: r204([NEVER]) }).mocks);
    try {
      t.deepEqual(
        [
          // Task ga5: the why is StateBlock's empty title, then its way out.
          `${flat(one.one('card-clearing-off'))}${flat(
            one.one('card-clearing-turn-on')
          )}`,
          hrefOf(one.one('card-clearing-settings-link')),
          !!one.one('card-clearing-summary'),
          !!one.one('card-payout'),
          !!one.one('card-clearing-pick'),
          !!one.one('card-clearing-none'),
          /server note/.test(flat(one.root)),
        ],
        [
          `${T('cardClearing.state.never', {
            method: T('cardClearing.cardName'),
            account: 'Bank',
            // two paragraphs: the test's text joins them with no space
          })}${T('cardClearing.turnOn')} ${T('cardClearing.inSettings')}`,
          '/settings?focus=card-clearing',
          false,
          false,
          false,
          false,
          false,
        ],
        `${lang}: the only method, never on clearing: why, then “The owner turns card clearing on in Settings.”, linked for the owner (ui r156c); no summary, no payout form`
      );
    } finally {
      one.unmount();
    }
    const none = await cardPage(
      server({ cardView: r204([NO_ACCOUNT, MOVED]) }).mocks
    );
    try {
      t.deepEqual(
        [
          flat(none.one('card-clearing-none-on')).startsWith(
            m['cardClearing.noneOn']
          ),
          none.byTest('card-clearing-state').map(flat),
          none.byTest('card-clearing-turn-on').map(flat),
          !!none.one('card-clearing-pick'),
        ],
        [
          true,
          [
            T('cardClearing.state.noAccount', { method: 'Card (Processor C)' }),
            T('cardClearing.state.moved', {
              method: 'Card (Processor B)',
              account: 'Bank',
              clearing: 'Card Clearing (Card (Processor B))',
            }),
          ],
          [`${T('cardClearing.turnOn')} ${T('cardClearing.inSettings')}`],
          false,
        ],
        `${lang}: none on clearing: each method’s state, and where they are turned on said once, after the list (Product/UX r157b S4-1)`
      );
    } finally {
      none.unmount();
    }
    const chosen = await cardPage(
      server({ cardView: r204([ON, MOVED]) }).mocks,
      '/card-clearing?asOf=2026-12-10&method=Card%20(Processor%20B)'
    );
    try {
      t.deepEqual(
        [
          `${flat(chosen.one('card-clearing-off'))}${flat(
            chosen.one('card-clearing-turn-on')
          )}`,
          !!chosen.one('card-clearing-summary'),
        ],
        [
          `${T('cardClearing.state.moved', {
            method: 'Card (Processor B)',
            account: 'Bank',
            clearing: 'Card Clearing (Card (Processor B))',
          })}${T('cardClearing.turnOn')} ${T('cardClearing.inSettings')}`,
          false,
        ],
        `${lang}: a chosen method moved off clearing: why, then where it is turned on; no summary`
      );
    } finally {
      chosen.unmount();
    }
    const two = await cardPage(
      server({
        cardView: r204([
          ON,
          { ...MOVED, onClearing: true, account: MOVED.clearingAccount },
        ]),
      }).mocks
    );
    try {
      t.deepEqual(
        [
          flat(two.one('card-clearing-pick')),
          !!two.one('card-clearing-off'),
          !!two.one('card-clearing-none-on'),
        ],
        [m['cardClearing.pickMethod'], false, false],
        `${lang}: two on clearing, none named: choose one`
      );
    } finally {
      two.unmount();
    }
    const default1 = await cardPage(
      server({ cardView: r204([ON, MOVED]) }).mocks
    );
    try {
      t.deepEqual(
        [
          !!default1.one('card-clearing-summary'),
          flat(default1.one('card-clearing-drafted-help')),
        ],
        [true, m['cardClearing.draftedHelp']],
        `${lang}: the only one on clearing is read; drafted payouts say they are approved, then posted, on their page`
      );
      t.ok(
        flat(default1.one('card-clearing-summary')).includes(
          m['cardClearing.drafted']
        ) && !/waiting for approval/.test(m['cardClearing.drafted']),
        `${lang}: the heading says not posted yet, not “waiting for approval” (verifier-2 r119 S3-1)`
      );
    } finally {
      default1.unmount();
    }
  }
  t.end();
});

test('ui r157 10 (r157b): Settings lists each card method’s state in words', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({ cardView: r204([ON, NEVER, MOVED]) });
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings',
      mocks: s.mocks,
    });
    await settle(8);
    try {
      t.deepEqual(
        page.byTest('card-clearing-method-line').map(flat),
        [
          T('cardClearing.state.on', {
            method: T('cardClearing.cardName'),
            account: 'Card Clearing',
          }),
          T('cardClearing.state.never', {
            method: T('cardClearing.cardName'),
            account: 'Bank',
          }),
          T('cardClearing.state.moved', {
            method: 'Card (Processor B)',
            account: 'Bank',
            clearing: 'Card Clearing (Card (Processor B))',
          }),
        ],
        `${lang}: on, never, moved`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r185 (sweep 479–481, words-r185 W4): Save once on; no “fees 0.00”; one figure when they are the same; each drafted payout’s next step, by who drafted it', async (t) => {
  const cases: [Any[], string, string][] = [
    [[ON], '', 'cardClearing.settings.saveOn'],
    [[NEVER], '', 'cardClearing.settings.save'],
    [[ON, MOVED], 'Card (Processor B)', 'cardClearing.settings.save'],
    [[ON, MOVED], 'Card', 'cardClearing.settings.saveOn'],
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    const T = tr(lang);
    signIn(lang);
    // (a) The Settings card: once the method is on clearing, it saves.
    for (const [methods, typed, key] of cases) {
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: server({ cardView: r204(methods) }).mocks,
      });
      await settle(8);
      try {
        // task set3 P3: the row's one Save; an open row says when saving
        // turns nothing on (it was the button's words).
        await openRow(page, 'card-clearing');
        if (typed) {
          fill(page.one('card-clearing-method-name'), typed);
          await settle(2);
        }
        t.equal(
          flat(page.one('card-clearing-already-on')),
          key === 'cardClearing.settings.saveOn'
            ? T('settings.cardClearing.alreadyOn', {
                method: m['cardClearing.cardName'],
              })
            : '',
          `${lang}: ${methods.map((x) => x.name).join(', ')}, “${
            typed || 'Card'
          }”: ${
            key === 'cardClearing.settings.saveOn'
              ? 'already on, said'
              : 'nothing said'
          }`
        );
      } finally {
        page.unmount();
      }
    }
    // (b) A payout without fees: no “fees 0.00”.
    const s = server();
    const page = await cardPage(s.mocks);
    try {
      await choose(page.one('card-payout-bank'), 'Bank');
      await choose(page.one('card-payout-line-BSL-0001'), 'BSL-0001');
      fill(page.one('card-payout-remark'), 'Synthetic payout');
      await submit(page, 'card-payout-form');
      const done = flat(page.one('card-payout-done'));
      t.ok(
        done.startsWith(
          fillIn(m, 'cardClearing.payout.doneNoFees', {
            name: 'JV-0102',
            gross: M(lang, '75.00'),
            account: 'Card Clearing',
            net: M(lang, '75.00'),
            bank: 'Bank',
            date: D(lang, '2026-12-09'),
          })
        ),
        `${lang}: no fees: none said: ${done.slice(0, 80)}`
      );
    } finally {
      page.unmount();
    }
    // (c) Above clearing: the lowest left out when it is the balance; the
    // available amount too when that is the balance as well.
    const lib = await import('../src/lib/cardClearing');
    const refuse = (d: Any) =>
      lib.cardRefusal(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server words', {
          reason: 'PAYOUT_ABOVE_CLEARING',
          gross: '150.00',
          date: '2026-12-09',
          clearingAccount: 'Card Clearing',
          lowestOn: '2026-12-09',
          ...d,
        }),
        T,
        (x) => x,
        (x) => x
      );
    const v = (k: string, d: Any) =>
      T(k, {
        gross: '150.00',
        date: '2026-12-09',
        account: 'Card Clearing',
        lowestOn: '2026-12-09',
        ...d,
      });
    const flatD = { balance: '100.00', lowest: '100.00', available: '100.00' };
    const lowD = { balance: '100.00', lowest: '60.00', available: '60.00' };
    const draftedFlat = { ...flatD, available: '88.00', drafted: '12.00' };
    const draftedLow = { ...lowD, available: '48.00', drafted: '12.00' };
    const sameLowest = {
      balance: '100.00',
      lowest: '100.00',
      available: '88.00',
    };
    t.deepEqual(
      [
        refuse(flatD),
        refuse(lowD),
        refuse(draftedFlat),
        refuse(draftedLow),
        refuse(sameLowest),
      ],
      [
        v('cardClearing.refused.aboveClearingFlat', flatD),
        v('cardClearing.refused.aboveClearing', lowD),
        v('cardClearing.refused.aboveClearingDraftedFlat', draftedFlat),
        v('cardClearing.refused.aboveClearingDrafted', draftedLow),
        v('cardClearing.refused.aboveClearing', sameLowest),
      ],
      `${lang}: one figure when the lowest and what can come out are the balance; the drafted form without the lowest when it is the balance; else as before`
    );
    // (d, e) The drafted payouts' next steps: waiting; approved, posted from
    // its page when a person drafted it, by the agent when the agent did;
    // rejected; never asked: nothing.
    const asked: string[] = [];
    const drafts = [
      {
        name: 'JV-0101',
        date: '2026-12-09',
        gross: '12.00',
        approval: {
          id: 'APR-0001',
          status: 'pending',
          effectiveStatus: 'pending',
        },
      },
      {
        name: 'JV-0102',
        date: '2026-12-09',
        gross: '13.00',
        approval: {
          id: 'APR-0002',
          status: 'approved',
          effectiveStatus: 'approved',
        },
      },
      {
        name: 'JV-0103',
        date: '2026-12-09',
        gross: '14.00',
        approval: {
          id: 'APR-0003',
          status: 'approved',
          effectiveStatus: 'approved',
        },
      },
      {
        name: 'JV-0104',
        date: '2026-12-09',
        gross: '15.00',
        approval: {
          id: 'APR-0004',
          status: 'rejected',
          effectiveStatus: 'rejected',
        },
      },
      { name: 'JV-0105', date: '2026-12-09', gross: '16.00', approval: null },
    ];
    const st = server({
      cardView: () => ({
        methods: [ON],
        method: 'Card',
        clearing: { ...CLEARING, draftPayouts: drafts },
      }),
    });
    const api = st.mocks['lib/useApi'].api as Any;
    api.getApproval = async (_tk: string, id: string) => {
      asked.push(id);
      return {
        approval: {
          id,
          status: 'approved',
          draftedBy: id === 'APR-0002' ? 'Sample Owner' : null,
        },
      };
    };
    const list = await cardPage(st.mocks);
    try {
      await settle(6);
      t.deepEqual(
        list.byTest('card-clearing-drafted').map((n) => {
          const step = allNodes(n).find(
            (x) => x.props['data-test'] === 'card-clearing-drafted-step'
          );
          return step ? [flat(step), hrefOf(step)] : null;
        }),
        [
          [m['cardClearing.payout.waiting'], '/a/APR-0001'],
          [m['cardClearing.payout.approved'], '/a/APR-0002'],
          [m['settle.waitingApproved'], '/a/APR-0003'],
          [m['settle.waitingRejected'], '/a/APR-0004'],
          null,
        ],
        `${lang}: each payout’s next step, linked to its approval`
      );
      t.deepEqual(
        asked.sort(),
        ['APR-0002', 'APR-0003'],
        `${lang}: only the approved ones’ approvals read (who drafted them)`
      );
    } finally {
      list.unmount();
    }
  }
  signIn('en');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});

test('ui r156c 11 (Product/UX r157 S3, words-r156c): “Card” in the session’s words, “(Card)” when another method has that name; display only', async (t) => {
  t.deepEqual(
    [
      methodLabel('Card', tr('en')),
      methodLabel('Card', tr('vi')),
      methodLabel('Card', tr('pl')),
      methodLabel('Card', tr('vi'), ['Card', 'Thẻ']),
      methodLabel('Card', tr('pl'), ['Card', 'Karta']),
      methodLabel('Thẻ', tr('vi'), ['Card', 'Thẻ']),
      methodLabel('Card (Processor B)', tr('vi')),
      methodLabel('Card', tr('en'), ['Card', 'Thẻ']),
    ],
    [
      'Card',
      'Thẻ',
      'Karta',
      'Thẻ (Card)',
      'Karta (Card)',
      'Thẻ',
      'Card (Processor B)',
      'Card',
    ],
    'the built-in “Card” only; “(Card)” beside a method named the same; any other name as it is'
  );
  signIn('vi');
  const T = tr('vi');
  const THE = { ...NEVER, name: 'Thẻ', note: null };
  const s = server({ cardView: r204([ON, THE]) });
  const page = await cardPage(s.mocks);
  try {
    const select = page.one('card-clearing-method');
    const options = allNodes(select!).filter(
      (n) => n.tag === 'option' && n.props.value
    );
    t.deepEqual(
      [options.map((o) => o.props.value), options.map(flat)],
      [
        ['Card', 'Thẻ'],
        ['Thẻ (Card)', 'Thẻ'],
      ],
      'vi: two rows never read the same; the values stay the names'
    );
    t.ok(
      flat(page.one('card-clearing-summary')).includes(
        T('cardClearing.on', {
          method: 'Thẻ (Card)',
          account: 'Card Clearing',
        })
      ),
      'vi: the summary heading names it so too'
    );
    t.equal(
      s.reads.filter((r) => r[0] === 'card-clearing').pop()?.[1].method,
      undefined,
      'vi: nothing sent in its place'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r156c 12 (Product/UX r157 S3, words-r156c case 2): the payout offers no card method’s clearing account; none left is said', async (t) => {
  const accounts = [
    { account: 'Bank', currency: 'USD', foreign: false },
    { account: 'Card Clearing', currency: 'USD', foreign: false },
    {
      account: 'Card Clearing (Card (Processor B))',
      currency: 'USD',
      foreign: false,
    },
    { account: 'Euro Bank', currency: 'EUR', foreign: true },
  ];
  t.deepEqual(
    [
      payoutBanks(accounts, [ON, MOVED]).map((a) => a.account),
      payoutBanks(accounts, [MOVED], 'Card Clearing').map((a) => a.account),
      payoutBanks(accounts, []).map((a) => a.account),
    ],
    [
      ['Bank'],
      ['Bank'],
      ['Bank', 'Card Clearing', 'Card Clearing (Card (Processor B))'],
    ],
    'every method’s clearing account and the one shown are left out; foreign ones as before'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    signIn(lang);
    // ON is read (the only one on clearing); MOVED names its own
    // clearing account: neither is offered.
    const both = r204([ON, MOVED]);
    const with1 = await cardPage(
      server({ banks: accounts, cardView: both }).mocks
    );
    try {
      const values = allNodes(with1.one('card-payout-bank')!)
        .filter((n) => n.tag === 'option' && n.props.value)
        .map((n) => n.props.value);
      t.deepEqual(
        [values, !!with1.one('card-payout-no-bank')],
        [['Bank'], false],
        `${lang}: the clearing account isn’t offered`
      );
    } finally {
      with1.unmount();
    }
    const none = await cardPage(
      server({
        banks: accounts.filter((a) => a.account !== 'Bank'),
        cardView: both,
      }).mocks
    );
    try {
      t.deepEqual(
        [flat(none.one('card-payout-no-bank')), !!none.one('card-payout-bank')],
        [m['cardClearing.payout.noBank'], false],
        `${lang}: no bank account left: said why, no empty list`
      );
    } finally {
      none.unmount();
    }
  }
  t.end();
});

test('ui r156c 13 (Product/UX r157b S4-2): “in Settings.” links to the card for the owner, plain for an approver; the link lands on the card', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang, { who: 'approver' });
    const page = await cardPage(server({ cardView: r204([NEVER]) }).mocks);
    try {
      t.deepEqual(
        [
          flat(page.one('card-clearing-turn-on')),
          !!page.one('card-clearing-settings-link'),
        ],
        [`${T('cardClearing.turnOn')} ${T('cardClearing.inSettings')}`, false],
        `${lang}: an approver reads the same words, with no link`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  const focused: string[] = [];
  const s = server({ cardView: r204([NEVER]) });
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings?focus=card-clearing',
    mocks: {
      ...s.mocks,
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focused.push(sel);
        },
      },
    },
  });
  await settle(8);
  try {
    t.deepEqual(
      [focused, rowOpen(page, 'card-clearing')],
      [['#card-clearing-edit :is(input, select, textarea, button)'], true],
      '?focus=card-clearing: the row opens, its method field (the first) takes focus (task set3 P3)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r180 1 (the bookkeeper’s v0.4.13 S4; verifier-2 r126 S4-1): “No card method yet” links to Settings for the owner, plain for an approver; the none-on list has no link for an approver', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    const words = `${T('cardClearing.settings.noMethods')} ${T(
      'cardClearing.turnOn'
    )} ${T('cardClearing.inSettings')}`;
    for (const who of ['owner', 'approver'] as const) {
      signIn(lang, { who });
      const page = await cardPage(server({ cardView: r204([]) }).mocks);
      try {
        t.deepEqual(
          [
            // Task ga5: StateBlock's empty title, then its way out.
            `${flat(page.one('card-clearing-none'))} ${flat(
              page.one('card-clearing-turn-on')
            )}`,
            hrefOf(page.one('card-clearing-settings-link')),
          ],
          [words, who === 'owner' ? '/settings?focus=card-clearing' : ''],
          `${lang}, ${who}: no card method: the words, Settings ${
            who === 'owner' ? 'linked' : 'plain'
          }`
        );
      } finally {
        page.unmount();
      }
    }
    signIn(lang, { who: 'approver' });
    const none = await cardPage(
      server({ cardView: r204([NO_ACCOUNT, MOVED]) }).mocks
    );
    try {
      t.deepEqual(
        [
          none.byTest('card-clearing-turn-on').map(flat),
          !!none.one('card-clearing-settings-link'),
        ],
        [
          [`${T('cardClearing.turnOn')} ${T('cardClearing.inSettings')}`],
          false,
        ],
        `${lang}: an approver’s none-on list: the same words, no link`
      );
    } finally {
      none.unmount();
    }
  }
  signIn('en');
  t.end();
});

test('set3 P3b (Product/UX P3a, card clearing): where fees post in the value; earlier takings said before Save when there are some; “already on” sends nothing; a method left on its account said as that', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    const T = tr(lang);
    signIn(lang);
    const settings = async (s: ReturnType<typeof server>) => {
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: s.mocks,
      });
      await settle(8);
      return page;
    };
    // (a) The value: each method's line, and where its fees post.
    let s = server({
      cardView: r204([{ ...ON, feeAccount: 'Merchant Fees', posted: true }]),
    });
    let page = await settings(s);
    try {
      t.equal(
        flat(page.one('card-clearing-method-line')),
        `${T('cardClearing.state.on', {
          method: m['cardClearing.cardName'],
          account: 'Card Clearing',
          clearing: 'Card Clearing',
        })} ${T('settings.cardClearing.fees', { fees: 'Merchant Fees' })}`,
        `${lang}: the value: where its takings wait, then where its fees post`
      );
      // (b) Already on: said in the row, nothing sent, the row open.
      await openRow(page, 'card-clearing');
      fillRowReason(page, 'card-clearing', 'Synthetic: again');
      await saveRow(page, 'card-clearing');
      t.deepEqual(
        [
          s.sent.length,
          // The row's error, under its "Not saved" title, as every row's.
          flat(page.where('id', 'card-clearing-error')[0]).endsWith(
            T('settings.cardClearing.alreadyOn', {
              method: m['cardClearing.cardName'],
            })
          ),
          rowOpen(page, 'card-clearing'),
          !!page.one('card-clearing-already-on'),
        ],
        [0, true, true, false],
        `${lang}: already on: said once, in the row; nothing sent; open`
      );
      // task set3 P3b v2 (Product/UX P3b S4-1): another method typed: the
      // error said for the one before goes.
      fill(page.one('card-clearing-method-name'), 'Card (Processor B)');
      await settle(4);
      t.equal(
        flat(page.where('id', 'card-clearing-error')[0]),
        '',
        `${lang}: another method typed: the error about the last one goes`
      );
    } finally {
      page.unmount();
    }
    // (c) Earlier takings: said when the method has some, or the server
    // can't tell; not when it has none, nor for a method Save would make.
    const cases: [Any, string, boolean, string][] = [
      [{ ...NEVER, posted: true }, '', true, 'takings posted'],
      [{ ...NEVER }, '', true, 'an older server (can’t tell)'],
      [{ ...NEVER, posted: false }, '', false, 'none posted'],
      [{ ...NEVER, posted: true }, 'Card (New)', false, 'a method Save makes'],
    ];
    for (const [method, typed, shown, what] of cases) {
      page = await settings(server({ cardView: r204([method]) }));
      try {
        await openRow(page, 'card-clearing');
        if (typed) {
          fill(page.one('card-clearing-method-name'), typed);
          await settle(2);
        }
        t.equal(
          flat(page.one('card-clearing-before')),
          shown ? m['cardClearing.settings.before'] : '',
          `${lang}: ${what}: ${shown ? 'said before Save' : 'nothing said'}`
        );
      } finally {
        page.unmount();
      }
    }
    // (d) The switch left an existing method on its own account.
    s = server({ cardView: r204([{ ...NEVER, name: 'Card (Processor A)' }]) });
    const api = (s.mocks['lib/useApi'] as Any).api;
    const switchOn = api.setCardClearing;
    api.setCardClearing = async (tk: string, body: Any) => {
      const out = await switchOn(tk, body);
      out.cardClearing.method = {
        name: 'Card (Processor A)',
        account: 'Bank',
        created: false,
        onClearing: false,
      };
      return out;
    };
    page = await settings(s);
    try {
      await openRow(page, 'card-clearing');
      fill(page.one('card-clearing-method-name'), 'Card (Processor A)');
      fillRowReason(page, 'card-clearing', 'Synthetic: processor A');
      await saveRow(page, 'card-clearing');
      await settle(8);
      t.equal(
        flat(page.where('id', 'card-clearing-saved')[0]),
        fillIn(m, 'cardClearing.settings.methodElsewhere', {
          method: 'Card (Processor A)',
          account: 'Bank',
          clearing: 'Card Clearing',
        }),
        `${lang}: left on its account: said as that, not “on”`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en');
  t.end();
});
