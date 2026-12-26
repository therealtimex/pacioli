import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import type { SettingsView } from '../../agent-tools/viewTypes';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import {
  fillRowReason,
  openRow,
  rowHasChange,
  rowOpen,
  saveRow,
} from './settingsRowDriver';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task set3 (issue 142; Product/UX's settings audit §2 and sketch answer):
 * Settings in nine groups, synthetic data only, the API mocked (the view's
 * own spec: agent-tools/tests/testSettingsView):
 * 1. The groups in order; Tax only for Vietnam; the log last.
 * 2. What the agent sets, read only, from GET /api/view/settings: Selling,
 *    Stock (fixed once stock moved), Accounts, people; none without the view.
 * 3. Tax: the CIT choices row for a Vietnamese company, never a household's
 *    (S2-2); a household's tax status row.
 * 4. Approvals: who approves, books closed up to.
 * 5. Second approver (Q3): On/Off radios; nothing changed, no confirmation;
 *    Cancel goes back to the open row, the reason kept, focus on Save; Yes
 *    saves, the row says it; a refusal keeps the row open.
 * 6. The purchase order sign-off: None / above an amount; a bad amount at
 *    its field, the row open; then the confirmation.
 * 7. set1 FU 7: the time zone and type rows say one line closed.
 * 8. The words, in en, vi and pl.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';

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
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
const pick = (n: TestNode | null | undefined) =>
  (n?.props.onChange as (() => void) | undefined)?.();

const VIEW: SettingsView = {
  selling: {
    partialPayments: true,
    paymentTerms: { salesDays: 30, purchaseDays: null },
    pricing: {
      pricingRules: true,
      coupons: false,
      discounting: true,
      discountAccount: 'Discounts Allowed',
    },
    numbering: [
      { schemaName: 'SalesInvoice', prefix: 'SINV-', nextName: 'SINV-1043' },
      { schemaName: 'JournalEntry', prefix: 'JV-', nextName: 'JV-0077' },
    ],
    tills: 1,
  },
  stock: {
    valuationMethod: 'MovingAverage',
    fixed: true,
    defaultLocation: 'Main Store',
    stockInHand: 'Stock In Hand',
    stockReceivedButNotBilled: 'Stock Received But Not Billed',
    costOfGoodsSold: 'Cost of Goods Sold',
  },
  accounts: {
    exchangeGain: 'Exchange Gain',
    exchangeLoss: 'Exchange Loss',
    exchangeRevaluation: null,
    writeOff: 'Write Off',
    roundOff: 'Rounded Off',
    discount: 'Discounts Allowed',
  },
  payroll: { mappings: ['Monthly'] },
  approvals: {
    ownerApproverName: 'Sample Owner',
    namedApprovers: 2,
    lockDate: '2026-10-31',
  },
  agentKey: {
    agentKeyRequired: true,
    because: ['agent_key_always'],
    keptOn: false,
    stored: 'on',
  },
};

type Co = 'vn' | 'household' | 'us';
function signIn(lang: Lang, co: Co) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-142',
      name: 'Synthetic 142',
      currency: co === 'us' ? 'USD' : 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'fallback',
    },
    companyView: {
      companyName: 'Synthetic 142',
      currency: co === 'us' ? 'USD' : 'VND',
      country: co === 'us' ? 'United States' : 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType:
        co === 'vn' ? 'tt133' : co === 'household' ? 'household' : null,
    },
  });
}

/** The settings routes, the core's answers (synthetic). */
function server(
  co: Co,
  o: {
    view?: SettingsView | null;
    second?: boolean;
    refuse?: { code: string; details?: Any } | null;
    association?: Any;
  } = {}
) {
  const sent: Any[] = [];
  const focus: string[] = [];
  let second = o.second ?? false;
  let threshold: string | null = null;
  const settings = () => ({
    requireSecondApprover: second,
    purchaseOrderApprovalAbove: threshold,
    timeZone: 'UTC',
    timeZoneSource: 'fallback',
    thisFiscalYearStart: '2026-01-01',
    einvoice: null,
    ownerApproverName: 'Sample Owner',
    agentDraftsFor: 'owner',
    ...(o.association ? { association: o.association } : {}),
    organizationType:
      co === 'vn' ? 'tt133' : co === 'household' ? 'household' : null,
    organizationTypes:
      co === 'us'
        ? []
        : [
            {
              value: 'tt133',
              label: 'Small or medium enterprise',
              available: true,
              chartOfAccounts: 'TT133',
            },
            {
              value: 'tt99',
              label: 'Enterprise',
              available: true,
              chartOfAccounts: 'TT99',
            },
          ],
    ...(co === 'household'
      ? {
          householdTaxStatus: {
            asOf: '2026-11-30',
            status: 'revenuePercent',
            effectiveFrom: '2026-01-01',
          },
        }
      : {}),
    // As the server sends it for any Vietnamese company (a household too).
    ...(co !== 'us'
      ? {
          citReturnChoices: {
            nonDeductibleAccounts: ['811 - Chi phí khác'],
            interestAccounts: [],
            interestIncomeAccounts: [],
            years: {
              '2024': { rate: '20', priorYearInQ1: null },
              '2025': { rate: '17', priorYearInQ1: null },
            },
          },
        }
      : {}),
  });
  const api = {
    view: async (_tk: string, route: string) => {
      if (route === 'settings') {
        if (o.view === null) throw new ApiError(404, 'NOT_FOUND', 'old server');
        return { settingsView: o.view ?? VIEW };
      }
      if (route === 'card-clearing')
        return { methods: [], method: null, clearing: null };
      throw new Error(`no view ${route}`);
    },
    credentials: async () => ({ credentials: [] }),
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(422, r.code, 'Synthetic server words', r.details);
      }
      if ('requireSecondApprover' in body) second = body.requireSecondApprover;
      if ('purchaseOrderApprovalAbove' in body)
        threshold = body.purchaseOrderApprovalAbove;
      return { settings: settings(), changed: true, actionId: 'APA-0142' };
    },
  };
  return {
    sent,
    focus,
    mocks: {
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focus.push(sel);
          return true;
        },
      },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
async function settingsPage(mocks: Any) {
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks,
  });
  await settle(10);
  return page;
}
const groups = (page: Any): string[] =>
  allNodes(page.root)
    .map((n) => n.props?.['data-group'])
    .filter((x): x is string => typeof x === 'string');
const rowsOf = (page: Any, group: string): string[] =>
  allNodes(page.where('data-group', group)[0])
    .map((n) => n.props?.['data-row'])
    .filter((x): x is string => typeof x === 'string');
const row = (page: Any, r: string) => page.where('data-row', r)[0] ?? null;
const inRow = (page: Any, r: string, test: string): TestNode | null => {
  const n = row(page, r);
  return n
    ? allNodes(n).find((x) => x.props['data-test'] === test) ?? null
    : null;
};
const valueOf = (page: Any, r: string) => flat(inRow(page, r, 'setting-value'));

test('set3 1: the nine groups in order; Tax only for Vietnam; the log last', async (t) => {
  signIn('en', 'vn');
  const vn = await settingsPage(server('vn').mocks);
  try {
    t.deepEqual(
      groups(vn),
      [
        'company',
        'tax',
        'approvals',
        // Issue 241: Lenders, for the owner even before a lender is saved.
        'lenders',
        'selling',
        'stock',
        'accounts',
        'people',
        // Issue 376: the books, or a copy.
        'file',
        // Issue 362: the backups and their room.
        'backups',
        'log',
      ],
      'Vietnam: Company, Tax, Approvals, Lenders, Selling, Stock, Accounts, people, this company file, backups, the log (no owners’ register: no Owners group)'
    );
    t.deepEqual(
      rowsOf(vn, 'approvals'),
      [
        'who-approves',
        // Issue 359: a page of its own.
        'approval-rules',
        'passkeys',
        // Issue 361: a page of its own too.
        'books-check',
        // Issue 310: whom the agent may ask.
        'asking',
        'second-approver',
        'drafts-for',
        'po-threshold',
        'books-closed',
      ],
      'Approvals: who approves, the rules, the passkeys, changes outside Pacioli, whom the agent may ask, second approver, whom the agent drafts for, the sign-off, books closed'
    );
  } finally {
    vn.unmount();
  }
  signIn('en', 'us');
  const us = await settingsPage(server('us').mocks);
  try {
    t.notOk(groups(us).includes('tax'), 'the United States: no Tax group');
  } finally {
    us.unmount();
  }
  t.end();
});

test('set3 2: what the agent sets, read only, from the view; without it, those rows are left out, not the page', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    signIn(lang, 'vn');
    const page = await settingsPage(server('vn').mocks);
    try {
      t.deepEqual(
        rowsOf(page, 'selling').slice(0, 5),
        [
          'part-payments',
          'payment-terms',
          'document-numbers',
          'pricing',
          'till',
        ],
        `${lang}: Selling’s agent rows (a till: its row)`
      );
      const agentRows = [
        'part-payments',
        'payment-terms',
        'document-numbers',
        'pricing',
        'till',
        'stock-valuation',
        'stock-location',
        'stock-accounts',
        'exchange-accounts',
        'discount-account',
        'writeoff-accounts',
        'payroll-mapping',
      ];
      t.deepEqual(
        agentRows.filter((r) => !row(page, r)),
        [],
        `${lang}: every agent row shows`
      );
      t.deepEqual(
        agentRows.filter(
          (r) =>
            rowHasChange(page, `set-${r}`) ||
            allNodes(row(page, r)).some(
              (n) => n.props['data-test'] === 'setting-change'
            )
        ),
        [],
        `${lang}: none has Change`
      );
      const numbers = allNodes(row(page, 'document-numbers'))
        .filter((n) => n.props['data-test'] === 'numbering-line')
        .map(flat);
      t.deepEqual(
        numbers,
        [
          fillIn(m, 'settings.agentSet.numbers.line', {
            type: m['docType.SalesInvoice'] ?? 'SalesInvoice',
            name: 'SINV-1043',
          }),
          fillIn(m, 'settings.agentSet.numbers.line', {
            type: m['docType.JournalEntry'] ?? 'JournalEntry',
            name: 'JV-0077',
          }),
        ],
        `${lang}: document numbers, one per line, sales invoices first, the type in words`
      );
      t.ok(
        inRow(page, 'stock-valuation', 'setting-fixed'),
        `${lang}: the valuation is fixed once stock has moved`
      );
      t.ok(
        valueOf(page, 'stock-valuation').includes(
          m['settings.agentSet.stock.movingAverage']
        ),
        `${lang}: the valuation in words`
      );
      t.ok(
        valueOf(page, 'part-payments').length > 0 &&
          valueOf(page, 'stock-location') === 'Main Store',
        `${lang}: the values as stored`
      );
    } finally {
      page.unmount();
    }
  }
  signIn('en', 'vn');
  const old = await settingsPage(server('vn', { view: null }).mocks);
  try {
    t.deepEqual(
      [
        groups(old).includes('stock'),
        groups(old).includes('accounts'),
        groups(old).includes('selling'),
        groups(old).includes('people'),
        !!row(old, 'second-approver'),
      ],
      [false, false, true, true, true],
      'an older server (no view): no Stock or Accounts, the rest of the page'
    );
    t.notOk(row(old, 'who-approves'), 'no "who approves" without the view');
  } finally {
    old.unmount();
  }
  t.end();
});

test('set3 3: Tax: the CIT choices row for a Vietnamese company, never a household’s (Product/UX S2-2)', async (t) => {
  const m = words('en');
  signIn('en', 'vn');
  const vn = await settingsPage(server('vn').mocks);
  try {
    t.deepEqual(rowsOf(vn, 'tax'), ['cit-choices'], 'a company: the CIT row');
    t.ok(
      valueOf(vn, 'cit-choices').includes(
        fillIn(m, 'settings.cit.rate', { year: '2025', rate: '17' })
      ),
      'the latest year’s rate'
    );
    t.ok(inRow(vn, 'cit-choices', 'setting-open'), 'Open: the CIT return page');
  } finally {
    vn.unmount();
  }
  signIn('en', 'household');
  const hh = await settingsPage(server('household').mocks);
  try {
    t.deepEqual(
      rowsOf(hh, 'tax'),
      ['household-tax-status'],
      'a household: its tax status, no CIT row'
    );
    t.ok(
      rowHasChange(hh, 'household-tax-status'),
      'the owner changes the status here'
    );
  } finally {
    hh.unmount();
  }
  t.end();
});

test('set3 4: Approvals: who approves, books closed up to', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    signIn(lang, 'vn');
    const page = await settingsPage(server('vn').mocks);
    try {
      t.ok(
        valueOf(page, 'who-approves').includes('Sample Owner') &&
          valueOf(page, 'who-approves').includes('2'),
        `${lang}: you and the two named approvers (${valueOf(
          page,
          'who-approves'
        )})`
      );
      t.equal(
        valueOf(page, 'books-closed'),
        '2026-10-31',
        `${lang}: closed up to`
      );
      t.ok(
        flat(row(page, 'books-closed')).includes(m['settings.lock.open']),
        `${lang}: Month end opens`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('set3 5 (Q3): second approver: radios; nothing changed, no confirmation; Cancel back to the row; Yes saves; a refusal keeps it open', async (t) => {
  const m = words('en');
  signIn('en', 'vn');
  const s = server('vn');
  const page = await settingsPage(s.mocks);
  try {
    t.equal(page.text('second-state'), m['settings.off'], 'off');
    await openRow(page, 'second-approver');
    t.deepEqual(
      [page.one('second-on')?.props.type, page.one('second-off')?.props.type],
      ['radio', 'radio'],
      'On and Off, radios (no Switch)'
    );
    fillRowReason(page, 'second-approver', 'Synthetic: no change');
    await saveRow(page, 'second-approver');
    t.deepEqual(
      [
        s.sent.length,
        !!page.one('settings-confirm'),
        rowOpen(page, 'second-approver'),
      ],
      [0, false, true],
      'nothing changed: no confirmation, nothing sent, the row open'
    );
    t.ok(
      flat(page.where('id', 'second-approver-error')[0]).includes(
        m['settings.second.same']
      ),
      'and it says so'
    );
    pick(page.one('second-on'));
    await settle();
    fillRowReason(page, 'second-approver', 'Synthetic: two people');
    await saveRow(page, 'second-approver');
    t.ok(page.one('settings-confirm'), 'a change: the confirmation');
    t.notOk(page.one('settings-confirm-reason'), 'no second reason box');
    await page.click('settings-cancel');
    await settle();
    t.deepEqual(
      [
        !!page.one('settings-confirm'),
        rowOpen(page, 'second-approver'),
        page.where('id', 'second-approver-reason')[0]?.props.value,
        s.focus.at(-1),
        s.sent.length,
      ],
      [
        false,
        true,
        'Synthetic: two people',
        '[data-row=second-approver] [data-test=setting-save]',
        0,
      ],
      'Cancel: back to the open row, the reason kept, focus on Save, nothing sent'
    );
    await saveRow(page, 'second-approver');
    await page.click('settings-send');
    await settle(8);
    t.deepEqual(
      [
        s.sent.map((b) => [b.requireSecondApprover, b.reason]),
        rowOpen(page, 'second-approver'),
        page.text('second-state'),
      ],
      [[[true, 'Synthetic: two people']], false, m['settings.on']],
      'Yes: sent with the row’s reason; the row closes, now On'
    );
    t.ok(
      flat(page.where('id', 'second-approver-saved')[0]).includes(
        fillIn(m, 'settings.changed', {
          state: m['settings.on'],
          id: 'APA-0142',
        })
      ),
      'Saved, in the row, with the record'
    );
  } finally {
    page.unmount();
  }
  const r = server('vn', {
    refuse: { code: 'BUSINESS_RULE_VIOLATION', details: {} },
  });
  const refused = await settingsPage(r.mocks);
  try {
    await openRow(refused, 'second-approver');
    pick(refused.one('second-on'));
    await settle();
    fillRowReason(refused, 'second-approver', 'Synthetic: refused');
    await saveRow(refused, 'second-approver');
    await refused.click('settings-send');
    await settle(8);
    t.deepEqual(
      [
        !!refused.one('settings-confirm'),
        rowOpen(refused, 'second-approver'),
        flat(refused.where('id', 'second-approver-error')[0]).includes(
          'Synthetic server words'
        ),
      ],
      [false, true, true],
      'a refusal: the confirmation closes, the row stays open and says why'
    );
  } finally {
    refused.unmount();
  }
  t.end();
});

test('set3 6: the purchase order sign-off: None or above an amount; a bad amount at its field, the row open', async (t) => {
  const m = words('en');
  signIn('en', 'vn');
  const s = server('vn');
  const page = await settingsPage(s.mocks);
  try {
    t.equal(
      page.text('threshold-state'),
      m['settings.threshold.none'].charAt(0).toUpperCase() +
        m['settings.threshold.none'].slice(1),
      'none yet'
    );
    await openRow(page, 'po-threshold');
    t.notOk(page.one('threshold-amount'), 'None chosen: no amount field');
    pick(page.one('threshold-above'));
    await settle();
    fill(page.one('threshold-amount'), 'abc');
    fillRowReason(page, 'po-threshold', 'Synthetic: big orders');
    await saveRow(page, 'po-threshold');
    t.deepEqual(
      [
        s.sent.length,
        rowOpen(page, 'po-threshold'),
        flat(page.where('id', 'threshold-issue')[0]),
        flat(page.where('id', 'po-threshold-error')[0]),
        !!page.one('settings-confirm'),
      ],
      [0, true, m['settings.threshold.badAmount'], '', false],
      'a bad amount: at its field, the row open, no box, nothing sent'
    );
    fill(page.one('threshold-amount'), '500');
    await saveRow(page, 'po-threshold');
    t.ok(page.one('settings-confirm'), 'then the confirmation');
    await page.click('settings-send');
    await settle(8);
    t.deepEqual(
      [
        s.sent.map((b) => b.purchaseOrderApprovalAbove),
        rowOpen(page, 'po-threshold'),
      ],
      [['500'], false],
      'sent; the row closes'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('set3 7 (set1 FU 7): the time zone and type rows say one line closed; the rest in the open row', async (t) => {
  const m = words('en');
  signIn('en', 'vn');
  const page = await settingsPage(server('vn').mocks);
  try {
    t.deepEqual(
      [
        !!page.one('org-type-short'),
        !!page.one('org-type-what'),
        !!page.one('zone-source'),
        !!page.one('zone-what'),
      ],
      [true, false, true, false],
      'closed: one line each'
    );
    t.equal(flat(page.one('org-type-short')), m['settings.orgType.short']);
    await openRow(page, 'org-type');
    t.ok(page.one('org-type-what'), 'open: what the type decides');
    await openRow(page, 'zone');
    t.ok(page.one('zone-what'), 'open: what the zone does');
  } finally {
    page.unmount();
  }
  t.end();
});

test('set3 9 (P3, Product/UX S2-1, S3-1): an association’s kind and late fees are change rows in Owners and members; ?focus= opens each, focus on the choice in force', async (t) => {
  signIn('en', 'us');
  const m = words('en');
  const association = {
    associationKind: 'condominium',
    associationKindLabel: 'Condominium management association',
    lateFeeRule: null,
    lateFeeItems: ['Late fee'],
  };
  const s = server('us', { association });
  const page = await settingsPage(s.mocks);
  try {
    t.deepEqual(
      rowsOf(page, 'owners').filter((r) =>
        ['association', 'late-fee', 'units'].includes(r)
      ),
      ['association', 'late-fee', 'units'],
      'the kind, late fees, then units'
    );
    t.deepEqual(
      [
        valueOf(page, 'association'),
        valueOf(page, 'late-fee'),
        !!inRow(page, 'association', 'setting-change'),
        !!inRow(page, 'late-fee', 'setting-change'),
        page.byTest('association-settings').length +
          page.byTest('late-fee-form').length,
      ],
      [
        m['settings.association.kind.condominium'],
        m['lateFee.none'],
        true,
        true,
        0,
      ],
      'each says what is in force, with Change; no always-open forms'
    );
  } finally {
    page.unmount();
  }
  for (const [focus, base, name] of [
    ['late-fee', 'late-fee', 'late-fee-mode'],
    ['association', 'association', 'association-kind'],
  ] as const) {
    const s2 = server('us', { association });
    const p = await mountPage(path.join(pages, 'Settings.vue'), {
      route: `/settings?focus=${focus}`,
      mocks: s2.mocks,
    });
    await settle(10);
    try {
      t.deepEqual(
        [rowOpen(p, base), s2.focus.at(-1)],
        [true, `#${base}-edit input[type=radio][name="${name}"]:checked`],
        `?focus=${focus}: the row opens, focus on the choice in force (S3-1)`
      );
    } finally {
      p.unmount();
    }
  }
  t.end();
});

test('set3 10 (verifier P2 S4-2): a named approver reads whom the agent drafts for as “a named approver (id)”, not a bare id (the sign-ins aren’t read for them)', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    signIn(lang, 'vn');
    const m = words(lang);
    const page = await mountPage(
      path.join(pages, '../components/DraftsForRow.vue'),
      {
        route: '/settings',
        props: {
          draftsFor: 'APC-0002',
          requireSecondApprover: true,
          credentials: [],
          owner: false,
          reload: async () => true,
        },
        mocks: server('vn').mocks,
      }
    );
    await settle(4);
    try {
      t.equal(
        flat(page.byTest('setting-value')[0]),
        fillIn(m, 'credentials.draftsFor.is', {
          who: fillIn(m, 'settings.draftsFor.named', { id: 'APC-0002' }),
        }),
        `${lang}: said as a named approver, with the id`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('set3 8: the words, in en, vi and pl', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) =>
    /^settings\.(group|agentSet|who|lock|owners|cit|household|draftsFor)\.|^settings\.(second|threshold)\.(short|same|onChoice|offChoice|noneChoice|aboveChoice|zeroHelpRow)$|^settings\.(zone|orgType)\.short$|^credentials\.draftsFor\.moved|^household\.taxStatusChange/.test(
      k
    )
  );
  t.ok(keys.length > 60, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const missing = keys.filter((k) => {
      if (/\.(one|other)$/.test(k)) {
        const base = k.replace(/\.(one|other)$/, '');
        return !(`${base}.other` in m);
      }
      return !(k in m);
    });
    t.deepEqual(missing, [], `${lang}: every word`);
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
