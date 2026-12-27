/**
 * Task ga4 (G3 area 3 part 2, issue 150), piece B: the US forms, payroll
 * taxes, donors, donor restrictions and the GST register on the Report
 * template (docs/design.md, Page templates).
 *
 * - PageHeader's one h1, back to Reports; CSV and Print only with a form;
 * - the preview an attention above the figures; a refusal a note, said in
 *   a status line;
 * - every row that applies on change stays mounted through its read
 *   (Product/UX ga4 ask 4: the US forms' Year, the restrictions' As of and
 *   Status, the GST bar and Tabs, the payroll Quarter / Year);
 * - PayrollTaxes' Quarter / Year are Tabs, Show the one primary;
 * - DonorRestrictions' Add in the header, for the owner only;
 * - the GST register's issues one item per problem, each invoice once,
 *   the company's own first (Product/UX ask 4 S2-1).
 *
 * The views' answers are the synthetic rigs' (US companies of each type,
 * an India company; scenario 2026-10 and 2026-11 and hand-made payroll),
 * saved in fixtures/view/ga4-*.json. No server.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const fixture = (file: string): Any =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, 'fixtures/view', file), 'utf8')
  );
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
function signIn(
  country: 'United States' | 'India',
  role: 'approver' | 'viewer' = 'approver',
  more: Record<string, unknown> = {}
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
  }
  const currency = country === 'India' ? 'INR' : 'USD';
  Object.assign(session.session, {
    role,
    name: 'Owner (sample)',
    cashier: null,
    lang: 'en',
    credential: role === 'approver' ? 'owner' : 'APC-0001',
    companyView: {
      country,
      currency,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      ...more,
    },
    company: { id: 'sample', name: 'Sample Co. (sample)', currency },
  });
}

/** An API answering a view by its name (or holding it); calls recorded. */
function stubApi(
  answer: (view: string, q: Record<string, unknown>) => unknown
) {
  const calls: [string, string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([String(name), view, q]);
          try {
            return Promise.resolve(answer(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
const HOLD = () => new Promise(() => undefined);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
});

test('setup: the pages and their parts compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const h1s = (root: TestNode) => allNodes(root).filter((n) => n.tag === 'h1');
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';
const headerOf = (root: TestNode) =>
  allNodes(root).find((n) =>
    String(n.props.class ?? '').includes('ui-page-header')
  );
const headerHas = (root: TestNode, id: string) => {
  const h = headerOf(root);
  return !!h && allNodes(h).some((n) => n.props['data-test'] === id);
};
const byId = (root: TestNode, id: string) =>
  allNodes(root).find((n) => n.props.id === id);
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  await settle(6);
}
async function type(node: TestNode | null | undefined, value: string) {
  if (!node || typeof node.props.onInput !== 'function')
    throw new Error('no input');
  (node.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(6);
}

const US_FORMS = [
  {
    file: 'ScheduleC.vue',
    route: '/schedule-c?year=2026',
    slug: 'schedule-c',
    view: 'schedule-c-summary',
    title: 'scheduleC.title',
    answer: () => fixture('ga4-schedule-c.json'),
    yearTo: '2025',
  },
  {
    file: 'Form1120.vue',
    route: '/form-1120?taxYear=2025',
    slug: 'form-1120',
    view: 'form-1120-summary',
    title: 'f1120.title',
    answer: () => fixture('ga4-form-1120.json'),
    yearTo: '2026',
  },
];

test('task ga4 B: each US form: PageHeader’s one h1, back to Reports, the preview an attention above the summary, CSV and Print in the header', async (t) => {
  signIn('United States');
  for (const p of US_FORMS) {
    const { api } = stubApi(() => p.answer());
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await settle(10);
      t.deepEqual(
        [
          h1s(m.root).length,
          flat(h1s(m.root)[0]),
          flat(m.one('page-back')).includes(en('nav.reports')),
          levelOf(m.one(`${p.slug}-preview`)),
          m.before(`${p.slug}-period`, `${p.slug}-preview`),
          m.before(`${p.slug}-preview`, 'state-block'),
          headerHas(m.root, 'csv') && headerHas(m.root, `${p.slug}-print`),
          flat(m.one(`${p.slug}-said`)),
        ],
        [1, en(p.title), true, 'attention', true, true, true, ''],
        `${p.file}: the header, the year row, the preview, the summary; nothing said`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga4 B: a US form’s refusal is a note in its place, the same words in a status line, and no CSV or Print', async (t) => {
  signIn('United States');
  const { api } = stubApi(() => {
    throw new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'Not a sole proprietor.',
      {
        reason: 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR',
      }
    );
  });
  const m = await mountPage(path.join(pages, 'ScheduleC.vue'), {
    route: '/schedule-c?year=2026',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    const note = m.one('schedule-c-refused');
    t.equal(levelOf(note), 'note', 'a note');
    t.ok(flat(note).length > 0, 'in words');
    t.deepEqual(
      [m.one('schedule-c-said')?.props.role, flat(m.one('schedule-c-said'))],
      ['status', flat(note)],
      'said in a status line'
    );
    t.notOk(headerHas(m.root, 'csv'), 'no CSV or Print');
  } finally {
    m.unmount();
  }
});

test('task ga4 B: every row that applies on change stays mounted through its read, above the block', async (t) => {
  // The US forms' Year.
  signIn('United States');
  for (const p of US_FORMS) {
    let reads = 0;
    // Issue 177: the Schedule C page's self-employment tax section has its
    // own read; only the form's own reads are counted here.
    const { api } = stubApi((v) =>
      !v || v === 'schedule-se-preview' || ++reads > 1 ? HOLD() : p.answer()
    );
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await settle(10);
      const before = byId(m.root, `${p.slug}-year`);
      await choose(m.root, `${p.slug}-year`, p.yearTo);
      t.deepEqual(
        [
          reads,
          byId(m.root, `${p.slug}-year`) === before,
          stateOf(m.root)[0],
          m.before(`${p.slug}-year`, 'state-block'),
        ],
        [2, true, 'loading', true],
        `${p.file}: a new year reads; the same Year select stays, above the skeleton`
      );
    } finally {
      m.unmount();
    }
  }

  // DonorRestrictions' As of and Status.
  signIn('United States', 'approver', { reportingPack: 'us-nonprofit' });
  {
    let reads = 0;
    const { api } = stubApi((v) =>
      v === 'donor-restrictions' && ++reads > 1
        ? HOLD()
        : fixture('ga4-restrictions.json')
    );
    const m = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
      route: '/restrictions',
      mocks: mocks(api),
    });
    try {
      await settle(10);
      const asOf = () =>
        allNodes(m.root).find((n) => n.props.id === 'restrictions-asof');
      const was = asOf();
      await type(was, '2026-11-30');
      t.deepEqual(
        [
          m.route().query.asOf,
          asOf() === was,
          stateOf(m.root)[0],
          m.before('restrictions-asof', 'state-block'),
        ],
        ['2026-11-30', true, 'loading', true],
        'Restrictions: a whole As of reads; the same field stays, above the skeleton'
      );
      const status = byId(m.root, 'restrictions-status');
      await choose(m.root, 'restrictions-status', 'all');
      t.deepEqual(
        [
          m.route().query.status,
          byId(m.root, 'restrictions-status') === status,
        ],
        ['all', true],
        'Restrictions: a new Status; the same select stays'
      );
    } finally {
      m.unmount();
    }
  }

  // The GST register's bar and Tabs.
  signIn('India');
  {
    let reads = 0;
    const { api } = stubApi((v) =>
      v && ++reads === 1 ? fixture('ga4-gst-sales.json') : HOLD()
    );
    const m = await mountPage(path.join(pages, 'GstRegister.vue'), {
      route: '/gst?from=2026-10-01&to=2026-11-30',
      mocks: mocks(api),
    });
    try {
      await settle(10);
      const to = () =>
        allNodes(m.root).find((n) => n.props['data-test'] === 'to');
      const was = to();
      await type(was, '2026-11-15');
      t.deepEqual(
        [
          reads,
          to() === was,
          stateOf(m.root)[0],
          m.before('to', 'state-block'),
        ],
        [2, true, 'loading', true],
        'GST: a new To reads; the same field stays, above the skeleton'
      );
      const tab = byId(m.root, 'gst-kind-purchase');
      await m.clickWhere('id', 'gst-kind-purchase');
      t.deepEqual(
        [m.route().query.kind, byId(m.root, 'gst-kind-purchase') === tab],
        ['purchase', true],
        'GST: Purchases; the same tab stays'
      );
    } finally {
      m.unmount();
    }
  }

  // PayrollTaxes' Quarter / Year.
  signIn('United States');
  {
    const { api } = stubApi((v) =>
      v === 'form-941'
        ? fixture('ga4-941.json')
        : v === 'deposit-schedule'
        ? fixture('ga4-deposit-schedule.json')
        : v === 'payroll-liabilities'
        ? fixture('ga4-payroll-liabilities.json')
        : HOLD()
    );
    const m = await mountPage(path.join(pages, 'PayrollTaxes.vue'), {
      route: '/payroll-taxes?year=2026&quarter=3',
      mocks: mocks(api),
    });
    try {
      await settle(10);
      const tab = byId(m.root, 'payroll-taxes-part-year');
      await m.clickWhere('id', 'payroll-taxes-part-year');
      t.deepEqual(
        [
          m.route().query.part,
          byId(m.root, 'payroll-taxes-part-year') === tab,
          !!m.one('payroll-taxes-form'),
          stateOf(m.root)[0],
        ],
        ['year', true, true, 'loading'],
        'Payroll: Year; the same tab and the form stay while the year reads'
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga4 B: PayrollTaxes: Quarter / Year are Tabs over a panel of the form and the read; Show the one primary; 72 rem', async (t) => {
  signIn('United States');
  const { api } = stubApi((v) =>
    v === 'form-941'
      ? fixture('ga4-941.json')
      : v === 'deposit-schedule'
      ? fixture('ga4-deposit-schedule.json')
      : fixture('ga4-payroll-liabilities.json')
  );
  const m = await mountPage(path.join(pages, 'PayrollTaxes.vue'), {
    route: '/payroll-taxes?year=2026&quarter=3',
    mocks: mocks(api),
  });
  try {
    await settle(12);
    const tabs = allNodes(m.root).filter((n) => n.props.role === 'tab');
    t.deepEqual(
      tabs.map((n) => [n.props.id, n.props['aria-selected']]),
      [
        ['payroll-taxes-part-quarter', true],
        ['payroll-taxes-part-year', false],
      ],
      'two tabs, Quarter chosen'
    );
    const panel = byId(m.root, 'payroll-taxes-panel');
    t.ok(
      panel?.props.role === 'tabpanel' &&
        allNodes(panel).some(
          (n) => n.props['data-test'] === 'payroll-taxes-form'
        ) &&
        allNodes(panel).some((n) => n.props['data-test'] === 'state-block'),
      'the panel holds the form and the read'
    );
    const primaries = allNodes(m.root).filter(
      (n) => n.tag === 'button' && n.props['data-variant'] === 'primary'
    );
    t.deepEqual(
      primaries.map((n) => n.props['data-test']),
      ['payroll-taxes-show'],
      'Show is the one primary'
    );
    t.equal(levelOf(m.one('payroll-taxes-preview')), 'attention');
    t.ok(
      m.before('payroll-taxes-preview', 'payroll-taxes-part'),
      'the preview first under the header'
    );
    t.ok(headerHas(m.root, 'csv'), 'CSV in the header once shown');
    const nav = await import('../src/lib/nav');
    t.equal(nav.PAGE_WIDTHS['payroll-taxes'], '72');
  } finally {
    m.unmount();
  }
});

test('task ga4 B: DonorRestrictions: Add a restriction in the header for the owner only', async (t) => {
  for (const role of ['approver', 'viewer'] as const) {
    signIn('United States', role, { reportingPack: 'us-nonprofit' });
    const { api } = stubApi(() => fixture('ga4-restrictions.json'));
    const m = await mountPage(path.join(pages, 'DonorRestrictions.vue'), {
      route: '/restrictions',
      mocks: mocks(api),
    });
    try {
      await settle(10);
      t.deepEqual(
        [
          headerHas(m.root, 'restriction-add'),
          m.byTest('restriction-add').length,
        ],
        role === 'approver' ? [true, 1] : [false, 0],
        `${role}: ${role === 'approver' ? 'Add in the header' : 'no Add'}`
      );
      t.equal(flat(h1s(m.root)[0]), en('restrictions.title'));
    } finally {
      m.unmount();
    }
  }
});

test('task ga4 B (Product/UX ask 4 S2-1): the GST register’s issues: one item per problem, each invoice once, the company’s own first', async (t) => {
  signIn('India');
  const base = fixture('ga4-gst-sales.json');
  const place = (invoice: string) => ({
    invoice,
    code: 'PLACE_OF_SUPPLY_UNKNOWN',
    message: 'synthetic',
  });
  const issues = [
    place('SINV-1001'),
    place('SINV-1001'), // a second line of the same invoice
    ...Array.from({ length: 9 }, (_, i) => place(`SINV-10${10 + i}`)),
    { invoice: '', code: 'COMPANY_STATE_UNKNOWN', message: 'synthetic' },
  ];
  const { api } = stubApi(() => ({
    gstRegister: { ...base.gstRegister, issues },
  }));
  const m = await mountPage(path.join(pages, 'GstRegister.vue'), {
    route: '/gst?from=2026-10-01&to=2026-11-30',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    const items = m.byTest('gst-issue');
    t.deepEqual(
      items.map((n) => n.props['data-code']),
      ['COMPANY_STATE_UNKNOWN', 'PLACE_OF_SUPPLY_UNKNOWN'],
      'two items, the company’s own first'
    );
    const links = (n: TestNode) =>
      allNodes(n)
        .filter((x) =>
          ['gst-issue-invoice', 'invoice-name'].includes(
            String(x.props['data-test'])
          )
        )
        .map((x) => flat(x));
    t.deepEqual(links(items[0]), [], 'the company’s problem: no link');
    t.ok(!flat(items[0]).startsWith('–'), 'no dash in front');
    t.deepEqual(
      links(items[1]),
      ['SINV-1001', 'SINV-1010', 'SINV-1011', 'SINV-1012', 'SINV-1013'],
      'the first five of ten invoices, each once, in order'
    );
    (m.one('invoice-names-toggle')!.props.onClick as () => void)();
    await settle(2);
    t.equal(m.byTest('invoice-names-row').length, 10, 'then all ten');
    t.equal(
      flat(items[1]).split(en('gst.issue.PLACE_OF_SUPPLY_UNKNOWN')).length - 1,
      1,
      'the sentence once'
    );
    t.equal(levelOf(m.one('gst-issues')), 'attention', 'an attention');
    t.ok(m.before('gst-issues', 'gst-table'), 'above the table');
    t.equal(levelOf(m.one('gst-company')), 'note', 'the company line: a note');
    t.ok(headerHas(m.root, 'csv'), 'CSV in the header');
  } finally {
    m.unmount();
  }
});
