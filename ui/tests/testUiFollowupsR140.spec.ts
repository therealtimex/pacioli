/**
 * ui r140 (lead, team/lead/handoffs/ui-r140-followups.md): today's
 * follow-ups, rendered with the server mocked, on synthetic data only
 * (shared rule 9: every token here is a stand-in).
 * - 2: "Try again" app-wide, never "Retry".
 * - 3: words: the role badge's vi/pl key; pl "the rest" not "Reszta";
 *   handleError's words without "(CODE)".
 * - 4: the till: a long name wraps (TillReceipt, SalesList); TillSectionCard
 *   reads nothing itself; PayFields' id prefix; Till.vue's stale comment.
 * - 5: #90 at 390: focus after a release is saved, opened and cancelled;
 *   "1 release draft: 600.00"; an open draft isn't "Waiting for approval".
 * - 6: the document page's order in its own state words and colours: a
 *   draft is a plain outline.
 */
import path from 'path';
import fs from 'fs';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { LONG_WORD } from '../gallery/demo';
import {
  METHODS,
  RECEIPT,
  SALES,
  SECTION,
  USD_NOTES,
} from '../gallery/sample/till';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '../..');
const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const parts = path.join(src, 'components');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
let addedNavigator = false;
let addedWindow = false;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      addedNavigator = true;
    }
    if (!('window' in g)) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      addedWindow = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    saved = { ...shared.session, decider: { ...shared.session.decider } };
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang, companyView: null });
  s.session.decider.kind = 'human';
}

const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
/** focusAfter's selectors, in order (lib/focusHeading, spied). */
let focused: string[] = [];
function mocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': {
      ...focusHeading,
      focusAfter: async (sel: string) => {
        focused.push(sel);
        return true;
      },
    },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
async function until(ok: () => boolean, rounds = 40) {
  for (let i = 0; i < rounds && !ok(); i++) await settle(2);
}
/** The classes on `n` and every element above it, up to `top`. */
function classesUp(_top: TestNode, n: TestNode): string {
  const out: string[] = [];
  for (let x: TestNode | null = n; x; x = x.parent)
    out.push(String(x.props?.class ?? ''));
  return out.join(' ');
}
/** The innermost element whose own text is `text`. */
function holding(top: TestNode, text: string): TestNode | undefined {
  return allNodes(top)
    .filter((n) => n.kind === 'element' && flat(n).includes(text))
    .pop();
}

test('ui r140 1: the true minus (U+2212) on screen; typed or plain, both read', async (t) => {
  const money = await import('../src/lib/money');
  const charts = await import('../src/lib/charts');
  const stock = await import('../src/lib/stock');
  asOwner();
  const fmt = await import('../src/lib/format');
  t.deepEqual(
    [
      money.formatAmount('-1234.5', 2, 'en'),
      money.formatAmount('-30492000.00', 0, 'vi'),
      money.formatAmount('-12345.67', 2, 'pl'),
      money.formatNumber('-3', 'en'),
      money.formatAmount('1234.5', 2, 'en'),
    ],
    ['−1,234.50', '−30.492.000', '−12\u00a0345,67', '−3', '1,234.50'],
    'formatAmount and formatNumber: "−" for a negative, in each language'
  );
  ses().session.company = {
    id: 'sample',
    name: 'Sample Co (sample)',
    currency: 'USD',
  } as Any;
  t.deepEqual(
    [fmt.amt('-480.00'), fmt.num(-30), fmt.drcr('-25.00')],
    ['−480.00', '−30', '25.00 Cr'],
    'amt and num on screen; Dr/Cr carries no sign'
  );
  ses().session.company = null;
  t.deepEqual(
    [
      stock.signedQuantity(-30),
      stock.signedQuantity(100),
      charts.compactNumber(-500000, 'en'),
    ],
    ['−30', '+100', '−500K'],
    'a stock quantity and a chart tick: "−"'
  );
  t.deepEqual(
    [
      money.toUnits('−12.50'),
      money.toUnits(' −12.50 '),
      money.toUnits('-12.50'),
      money.toUnits('−'),
    ],
    [
      money.toUnits('-12.50'),
      money.toUnits('-12.50'),
      money.toUnits('-12.50'),
      null,
    ],
    'read back: "−" and "-" the same; a sign alone is no amount'
  );
  const typed = money.toUnits('−7.25');
  t.equal(
    typed === null ? '<not read>' : money.unitsToString(typed, 2),
    '-7.25',
    'a plain value (sent, or a CSV’s) stays "-"'
  );
  const gallery = [
    read('ui/gallery/entries/patterns/money-dates.ts'),
    read('ui/gallery/entries/patterns/data-table.ts'),
  ].join('\n');
  t.ok(
    gallery.includes('the true minus “−”, never a hyphen') &&
      gallery.includes('The true minus inside a total row') &&
      gallery.includes('the true minus in it'),
    'the gallery’s true-minus words are back (pair 77 made them truthful for now)'
  );
  t.end();
});

test('ui r140 2: "Try again" app-wide, never "Retry"', (t) => {
  const en = words('en');
  t.deepEqual(
    Object.entries(en)
      .filter(([, v]) => /\bRetry\b/.test(String(v)))
      .map(([k]) => k),
    [],
    'no English words say "Retry"'
  );
  t.equal(en['app.retry'], 'Try again', 'app.retry');
  t.end();
});

test('ui r140 3: the role badge, the till’s "the rest", handleError’s words', async (t) => {
  t.deepEqual(
    [
      words('vi')['app.role.namedApprover'],
      words('pl')['app.role.namedApprover'],
    ],
    ['Người duyệt (khóa riêng)', 'Zatwierdzający (własny klucz)'],
    'the badge: khóa / klucz, as the decision words (r139)'
  );
  const pl = words('pl');
  t.equal(pl['till.pay.rest'], 'Pozostała kwota', 'pl: the rest');
  t.notOk(
    /Reszta/.test(pl['till.pay.rest']) ||
      pl['till.pay.due'].startsWith(pl['till.pay.rest']),
    'pl: not "Reszta" (the change), and not the due line’s words'
  );

  // The real handleError (its router a stand-in, as testApprovalUi #79).
  const { Module } = await import('module');
  const routerPath = require.resolve('../src/router');
  const useApiPath = require.resolve('../src/lib/useApi');
  const cachedRouter = require.cache[routerPath];
  require.cache[routerPath] = {
    id: routerPath,
    filename: routerPath,
    loaded: true,
    exports: { router: { push: async () => undefined } },
  } as unknown as NodeJS.Module;
  let real: typeof import('../src/lib/useApi');
  try {
    const m = new Module(useApiPath) as InstanceType<typeof Module> & {
      load(f: string): void;
    };
    m.filename = useApiPath;
    m.paths = (
      Module as unknown as { _nodeModulePaths(d: string): string[] }
    )._nodeModulePaths(path.dirname(useApiPath));
    m.load(useApiPath);
    real = m.exports as typeof import('../src/lib/useApi');
  } finally {
    if (cachedRouter) require.cache[routerPath] = cachedRouter;
    else delete require.cache[routerPath];
  }
  asOwner();
  const en = words('en');
  for (const [code, key] of [
    ['CASHIER_NOT_ALLOWED', 'cashiers.refused.notAllowed'],
    ['OWNER_ONLY', 'credentials.refused.ownerOnly'],
  ]) {
    const said = real.handleError(new ApiError(403, code, 'refused'));
    t.equal(said, en[key], `${code}: the words alone, no "(${code})"`);
  }
  t.end();
});

test('ui r140 4: a long name wraps in the receipt and the sales list', async (t) => {
  asOwner();
  const receipt = await mountPage(path.join(parts, 'till/TillReceipt.vue'), {
    props: {
      receipt: {
        ...RECEIPT,
        company: { ...(RECEIPT as Any).company, name: LONG_WORD },
        customer: LONG_WORD,
        lines: [
          { ...(RECEIPT as Any).lines[0], itemName: LONG_WORD },
          ...(RECEIPT as Any).lines.slice(1),
        ],
      },
    },
    mocks: mocks({}),
  });
  const r = holding(receipt.root, LONG_WORD);
  t.ok(r, 'the receipt shows the long name');
  const longOnes = allNodes(receipt.root).filter(
    (n) =>
      n.kind === 'element' &&
      (n.children ?? []).some(
        (c) =>
          (c as TestNode).kind === 'text' &&
          textOf(c as TestNode).includes(LONG_WORD)
      )
  );
  t.ok(longOnes.length >= 2, `the company and the item (${longOnes.length})`);
  t.deepEqual(
    longOnes
      .filter((n) => !/\bwrap-anywhere\b/.test(classesUp(receipt.root, n)))
      .map((n) => flat(n).slice(0, 30)),
    [],
    'each wraps inside the word (wrap-anywhere), so 390 and 560 don’t scroll sideways'
  );
  receipt.unmount();

  const list = await mountPage(path.join(parts, 'till/SalesList.vue'), {
    props: {
      sales: [{ ...SALES[0], customer: LONG_WORD }, ...SALES.slice(1)],
      currency: 'USD',
      open: true,
    },
    mocks: mocks({}),
  });
  const cell = holding(list.root, LONG_WORD);
  t.ok(
    cell && /\bwrap-anywhere\b/.test(classesUp(list.root, cell)),
    'the sales list’s customer wraps inside the word'
  );
  list.unmount();
  t.end();
});

test('ui r140 4: PayFields takes an id prefix; the till keeps its own', async (t) => {
  asOwner();
  const props = {
    methods: METHODS.slice(0, 2),
    paid: {},
    priced: true,
    quickFor: null,
    quick: [],
    quickDisabled: false,
    others: [],
    status: null,
    currency: 'USD',
    canSell: true,
    sending: false,
  };
  const ids = async (extra: Record<string, unknown>) => {
    const p = await mountPage(path.join(parts, 'till/PayFields.vue'), {
      props: { ...props, ...extra },
      mocks: mocks({}),
    });
    const out = {
      inputs: p.byTest('till-pay').map((n) => String(n.props.id)),
      labels: allNodes(p.root)
        .filter((n) => n.props?.for !== undefined)
        .map((n) => String(n.props.for)),
    };
    p.unmount();
    return out;
  };
  t.deepEqual(
    await ids({}),
    {
      inputs: ['till-pay-0', 'till-pay-1'],
      labels: ['till-pay-0', 'till-pay-1'],
    },
    'not given: till-pay-<i>, as the till focuses'
  );
  t.deepEqual(
    await ids({ idPrefix: 'gallery-split' }),
    {
      inputs: ['gallery-split-0', 'gallery-split-1'],
      labels: ['gallery-split-0', 'gallery-split-1'],
    },
    'given: <prefix>-<i>, so two on one page don’t share an id'
  );
  t.end();
});

test('ui r140 4: TillSectionCard reads nothing itself; its callers pass the notes', async (t) => {
  asOwner();
  const asked: string[] = [];
  const card = await mountPage(path.join(parts, 'till/TillSectionCard.vue'), {
    props: { section: SECTION, source: 'stored' },
    mocks: mocks({
      view: async (_tk: unknown, name: string) => {
        asked.push(name);
        return { tills: [] };
      },
    }),
  });
  await settle(4);
  t.ok(flat(card.root).length > 0, 'it renders');
  t.deepEqual(asked, [], 'no tills view read from the card');
  card.unmount();
  t.notOk(
    /lib\/useApi/.test(read('ui/src/components/till/TillSectionCard.vue')),
    'no lib/useApi import: the gallery can build it'
  );
  for (const p of ['BatchDetail', 'TillSession', 'TillClose']) {
    const s = read(`ui/src/pages/${p}.vue`);
    const tag = s.slice(
      s.indexOf('<TillSectionCard'),
      s.indexOf('/>', s.indexOf('<TillSectionCard'))
    );
    t.ok(/:denominations=/.test(tag), `${p} passes the till’s notes`);
  }
  t.notOk(
    /#97 item 2: the phone's pay bar[^]*?\*\/\s*\.till-pct/.test(
      read('ui/src/pages/Till.vue')
    ),
    'Till.vue: the stale pay-bar comment is gone (the rule is in PayBar.vue)'
  );
  t.ok(USD_NOTES.length > 0, 'the gallery has notes to pass');
  t.end();
});

const RESTRICTION = {
  name: 'Stage lights fund (sample)',
  purpose: 'Stage lights',
  kind: 'Purpose',
  availableFrom: null,
  donor: 'Sample Donor',
  longLivedAssets: false,
  disabled: false,
  contributed: '5000.00',
  released: '1000.00',
  other: '0.00',
  left: '4000.00',
  due: false,
  pendingReleases: { count: 1, amount: '600.00' },
  entries: [],
};

test('ui r140 5: #90 the release draft line, and no "Waiting for approval" on a draft', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang);
    const card = await mountPage(path.join(parts, 'RestrictionCard.vue'), {
      props: { restriction: RESTRICTION, currency: 'USD' },
      mocks: mocks({}),
    });
    const line = flat(card.one('restriction-pending'));
    const waiting = {
      en: 'Waiting for approval',
      vi: 'Đang chờ duyệt',
      pl: 'Czeka na zatwierdzenie',
    }[lang];
    t.notOk(
      line.includes(waiting),
      `${lang}: an open release draft isn't "${waiting}" (nobody may have asked) (${line})`
    );
    t.ok(line.length > 0, `${lang}: the line is there`);
    if (lang === 'en')
      t.ok(
        line.includes('1 release draft: 600.00'),
        `en: "1 release draft: 600.00" (${line})`
      );
    card.unmount();
  }
  const en = words('en');
  t.notEqual(
    en['restrictions.pendingTitle'],
    'Waiting for approval',
    'the badge’s words'
  );
  t.equal(en['restrictions.pending.one'], '{count} release draft: {amount}');
  t.equal(en['restrictions.pending.other'], '{count} release drafts: {amount}');
  t.end();
});

test('ui r140 5: #90 at 390: focus on Amount, back to Release, then on the saved notice', async (t) => {
  asOwner();
  focused = [];
  const form = await mountPage(path.join(parts, 'RestrictionRelease.vue'), {
    props: {
      restriction: RESTRICTION,
      currency: 'USD',
      send: async () => ({ draft: { name: 'JV-0001', amount: '600.00' } }),
    },
    mocks: mocks({}),
  });
  await until(() => focused.length > 0);
  const amountId = String(form.one('release-amount')?.props.id ?? '<none>');
  t.deepEqual(focused, [`#${amountId}`], 'opened: focus on Amount');
  form.unmount();

  // The page: open, cancel (focus back on Release), open, save (the notice).
  const view = {
    asOf: '2026-12-09',
    status: 'open',
    currency: 'USD',
    restrictions: [RESTRICTION],
    totals: {
      contributed: '5000.00',
      released: '1000.00',
      other: '0.00',
      left: '4000.00',
    },
  };
  ses().session.companyView = {
    reportingPack: 'us-nonprofit',
    currency: 'USD',
  } as Any;
  focused = [];
  const page = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
    route: '/restrictions',
    mocks: mocks({
      view: async () => view,
      createDraft: async () => ({
        draft: { name: 'JV-0001', amount: '600.00' },
      }),
    }),
  });
  await until(() => page.byTest('restriction-release').length > 0);
  const release = page.one('restriction-release');
  const releaseId = String(release?.props.id ?? '<none>');
  t.ok(release?.props.id, 'the card’s Release has an id to come back to');
  await page.click('restriction-release');
  await until(() => page.byTest('release-cancel').length > 0);
  focused = [];
  await page.click('release-cancel');
  await until(() => focused.length > 0);
  t.deepEqual(focused, [`#${releaseId}`], 'Cancel: focus back on Release');
  await page.click('restriction-release');
  await until(() => page.byTest('release-amount').length > 0);
  const amount = page.one('release-amount');
  (amount?.props.onInput as ((e: unknown) => void) | undefined)?.({
    target: { value: '600.00' },
  });
  await settle(2);
  focused = [];
  const formNode = page.one('release-form');
  await (formNode?.props.onSubmit as (e: unknown) => unknown)?.({
    preventDefault() {},
  });
  await until(
    () => page.byTest('release-saved').length > 0 && focused.length > 0
  );
  t.ok(page.one('release-saved'), 'saved');
  t.ok(
    focused.includes('[data-test="release-saved"]'),
    `saved: focus on the notice, not left on the page’s body (${focused.join(
      ', '
    )})`
  );
  page.unmount();
  ses().session.companyView = null;
  t.end();
});

test('ui r140 6: the document page: an order’s draft is a plain outline, in words', async (t) => {
  asOwner();
  const fixture = JSON.parse(
    read('ui/tests/fixtures/view/document-SalesInvoice-SINV-1001.json')
  );
  const shown = async (status: string) => {
    const view = {
      ...fixture,
      document: {
        ...fixture.document,
        schemaName: 'SalesOrder',
        name: 'SO-1001',
        status,
        submitted: status !== 'draft',
      },
    };
    const page = await mountPage(path.join(pages, 'DocumentPage.vue'), {
      route: '/doc/SalesOrder/SO-1001',
      props: { schemaName: 'SalesOrder', name: 'SO-1001' },
      mocks: mocks({ view: async () => view }),
    });
    await until(() => page.byTest('doc-status').length > 0);
    const b = page.one('doc-status');
    const out = { variant: String(b?.props['data-variant']), words: flat(b) };
    page.unmount();
    return out;
  };
  const en = words('en');
  t.deepEqual(
    await shown('draft'),
    { variant: 'outline', words: en['orders.status.draft'] ?? '<none>' },
    'a draft order: a plain outline, "Draft" (not green, not "draft")'
  );
  t.deepEqual(
    await shown('confirmed'),
    { variant: 'info', words: en['orders.status.confirmed'] ?? '<none>' },
    'a confirmed order: blue, as on its own page'
  );
  t.deepEqual(
    await shown('Draft'),
    { variant: 'outline', words: en['docStatus.Draft'] },
    'a draft document, as before'
  );
  t.end();
});

// ui r141 (lead, team/lead/handoffs/ui-r141-vat-return-page.md item 2):
// r140's follow-ups: verifier-2's three S3 pins (ui-verify2 r97) and
// Product/UX's three notes.
test('ui r141 follow-ups: an order’s lowercase draft keeps its notice and its DRAFT print', async (t) => {
  asOwner();
  const fixture = JSON.parse(
    read('ui/tests/fixtures/view/document-SalesInvoice-SINV-1001.json')
  );
  const page = await mountPage(path.join(pages, 'DocumentPage.vue'), {
    route: '/doc/SalesOrder/SO-1001',
    props: { schemaName: 'SalesOrder', name: 'SO-1001' },
    mocks: mocks({
      view: async () => ({
        ...fixture,
        document: {
          ...fixture.document,
          schemaName: 'SalesOrder',
          name: 'SO-1001',
          status: 'draft',
          submitted: false,
        },
      }),
    }),
  });
  await until(() => page.byTest('doc-status').length > 0);
  const en = words('en');
  t.ok(
    flat(page.root).includes(en['docPage.draft']),
    'verifier-2 r97 S3 1: the draft notice ("A draft: it has posted nothing.")'
  );
  t.ok(
    flat(page.root).includes(en['print.draft']),
    'and its PDF printed marked DRAFT ("Print the draft (PDF, marked DRAFT)")'
  );
  page.unmount();
  t.end();
});

test('ui r141 follow-ups: an amount typed with "−" is the same number, past money’s places too', async (t) => {
  const catalog = await import('../src/lib/catalog');
  const line = (rate: string) => ({
    item: 'Sample bolt',
    quantity: '3',
    rate,
    amount: '-25.00',
  });
  const entered = (liveRate: string) =>
    catalog.enteredUnits({
      approval: { contentHash: 'h', status: 'pending', current: true },
      snapshotItems: [line('-8.333333333333333')],
      live: {
        contentHash: 'h',
        items: [
          {
            ...line(liveRate),
            inUnit: {
              unit: 'box',
              quantity: 1,
              rate: '-25.00',
              conversionFactor: 3,
            },
            stockUnit: 'piece',
          },
        ],
      },
    })[0];
  t.ok(
    entered('-8.333333333333333'),
    'the same rate, written alike: the same line'
  );
  t.ok(
    entered('−8.333333333333333'),
    'verifier-2 r97 S3 2: written with the true minus, past money’s places (plainDecimal): the same'
  );
  t.notOk(entered('8.333333333333333'), 'a different sign: not the same line');
  t.end();
});

test('ui r141 follow-ups: #90 the release draft badge is a plain outline', async (t) => {
  asOwner();
  const card = await mountPage(path.join(parts, 'RestrictionCard.vue'), {
    props: { restriction: RESTRICTION, currency: 'USD' },
    mocks: mocks({}),
  });
  const badge = allNodes(card.one('restriction-pending')!).find(
    (n) => n.props['data-variant'] !== undefined
  );
  t.deepEqual(
    [badge?.props['data-variant'], flat(badge)],
    ['outline', words('en')['restrictions.pendingTitle']],
    'verifier-2 r97 S3 3: "Draft", outlined (not info blue)'
  );
  card.unmount();
  t.end();
});

test('ui r141 follow-ups: worded refusals without "(CODE)" (Product/UX on r140)', async (t) => {
  asOwner();
  const own = await import('../src/lib/ownDraft');
  const session = ses();
  const tt = session.t;
  const cases: [string, unknown][] = [
    ['SELF_APPROVAL_REFUSED', null],
    ['PERIOD_LOCKED', { lockDate: '2026-09-30', date: '2026-09-15' }],
    ['PERIOD_LOCKED', null],
    ['OWNER_ONLY', null],
  ];
  const own_ = cases.map(([code, details]) =>
    own.refusalWords(code, details, tt)
  );
  t.deepEqual(
    own_.filter((w) => !w || /\([A-Z_]+\)/.test(w)),
    [],
    `ownDraft: the page’s Approve and post / Ask refusals in words alone (${own_.join(
      ' | '
    )})`
  );
  t.equal(
    own
      .refusalText(
        new ApiError(500, 'SOMETHING_ELSE', 'synthetic', null),
        'own.failed',
        tt
      )
      .includes('SOMETHING_ELSE: synthetic'),
    true,
    'an error without words keeps "CODE: message"'
  );
  const till = await import('../src/lib/useTillSend');
  const tillWords = [
    till.tillRefusalText(
      new ApiError(422, 'CASH_ACCOUNT_MISSING', 'synthetic', null)
    ),
    till.tillRefusalText(
      new ApiError(422, 'CUSTOMER_UNKNOWN', 'synthetic', null)
    ),
  ];
  t.deepEqual(
    tillWords.filter((w) => !w || /\([A-Z_]+\)/.test(w)),
    [],
    `useTillSend: a sale the till refuses, in words alone (${tillWords.join(
      ' | '
    )})`
  );
  t.notOk(
    /\(\$\{err\.code\}\)/.test(read('ui/src/pages/SetupCompany.vue')),
    'SetupCompany: its worded refusals end without "(CODE)"'
  );
  t.end();
});

test('ui r141 follow-ups: the till records "the 0.05 short", not "the −0.05 short"', async (t) => {
  asOwner();
  const card = await mountPage(path.join(parts, 'till/TillSectionCard.vue'), {
    props: { section: SECTION, source: 'stored' },
    mocks: mocks({}),
  });
  const line = card.text('till-section-over-short');
  t.ok(
    line.includes('records the 0.05 short'),
    `the short as an amount, its sign in "short" (${line})`
  );
  t.notOk(/[-−]0\.05/.test(line), 'no minus before it');
  card.unmount();
  const close = read('ui/src/pages/TillClose.vue');
  t.ok(
    /entryShort[^]{0,200}amount: amt\(\s*magnitude\(/.test(close),
    'the closing page’s request says it the same way'
  );
  t.end();
});

test('ui r141 follow-ups: the gallery says "Net profit −1,250.25", not a double negative', (t) => {
  const g = read('ui/gallery/entries/patterns/money-dates.ts');
  t.notOk(/Net loss/.test(g), 'no "Net loss" with a minus');
  t.ok(
    /Net profit/.test(g),
    '"Net profit", its minus the loss, as the app says it'
  );
  t.end();
});

test('ui r140: teardown', (t) => {
  if (shared && saved) {
    const { decider, ...rest } = saved as Any;
    Object.assign(shared.session, rest);
    Object.assign(shared.session.decider, decider);
  }
  if (addedNavigator) delete (globalThis as Any).navigator;
  if (addedWindow) delete (globalThis as Any).window;
  t.ok(forgetCompiled() > 0, 'the pages compiled here are forgotten');
  t.end();
});
