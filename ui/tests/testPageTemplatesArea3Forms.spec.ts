/**
 * Task ga4 (G3 area 3 part 2, issue 150): the tax and form pages on the
 * Report template (docs/design.md, Page templates).
 *
 * Piece A, the Vietnam tax pages:
 * - PageHeader's one h1, back to Reports; CSV and Print (or Save as PDF) in
 *   its actions, only once there's a form;
 * - the preview an attention, first under the period bar (or the header),
 *   above the owner's figures and every figure read (lead's OK, Q2);
 * - a form's own refusal a note in the form's place, and said to a screen
 *   reader (Product/UX ga4 ask 1 S3-2);
 * - StateBlock while it reads, a failure in words without the code;
 * - Vat: the statement's bar, its Tabs, both tables, an empty period;
 * - StatutoryForms: the form chosen outside the bar; As at on change.
 *
 * The views' answers are the synthetic rig's (a VN company, July to
 * November of agent-tools/scenario.mjs), saved in fixtures/view/ga4-*.json.
 * No server.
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
function signIn(role: 'approver' | 'viewer' = 'approver') {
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
  Object.assign(session.session, {
    role,
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang: 'en',
    credential: role === 'approver' ? 'owner' : 'APC-0001',
    companyView: {
      country: 'Vietnam',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    company: { id: 'sample', name: 'Sample Tax Co.', currency: 'VND' },
  });
}

/** An API that holds, fails, or answers a view by its name; calls recorded. */
function stubApi(
  mode:
    | 'hold'
    | 'fail'
    | ((view: string, q: Record<string, unknown>) => unknown)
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
          if (mode === 'hold') return new Promise(() => undefined);
          if (mode === 'fail')
            return Promise.reject(
              new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
            );
          try {
            return Promise.resolve(mode(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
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

const h1Of = (root: TestNode) =>
  textOf(allNodes(root).find((n) => n.tag === 'h1') ?? root)
    .replace(/\s+/g, ' ')
    .trim();
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const levelOf = (n: TestNode | null | undefined) =>
  n ? String(n.props['data-level'] ?? '') : '';
/** The header's actions: the data-tests inside PageHeader. */
const headerHas = (root: TestNode, id: string) => {
  const header = allNodes(root).find((n) =>
    String(n.props.class ?? '').includes('ui-page-header')
  );
  return !!header && allNodes(header).some((n) => n.props['data-test'] === id);
};
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  await settle(6);
}
/** Typing into a text field, one whole value. */
async function type(node: TestNode | null | undefined, value: string) {
  if (!node || typeof node.props.onInput !== 'function')
    throw new Error('no input');
  (node.props.onInput as (e: unknown) => void)({ target: { value } });
  await settle(6);
}

const PAGES: {
  file: string;
  route: string;
  title: string;
  answer: (view: string) => unknown;
}[] = [
  {
    file: 'Vat.vue',
    route: '/vat?from=2026-10-01&to=2026-10-31',
    title: 'vat.title',
    answer: () => fixture('ga4-vat-sales.json'),
  },
  {
    file: 'VatReturn.vue',
    route: '/vat-return?period=2026-10',
    title: 'vatReturn.title',
    answer: () => fixture('ga4-vat-return.json'),
  },
  {
    file: 'CitQuarters.vue',
    route: '/cit-quarters?year=2026',
    title: 'citQuarters.title',
    answer: () => fixture('ga4-cit-quarters.json'),
  },
  {
    file: 'StatutoryForms.vue',
    route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
    title: 'forms.title',
    answer: (v) =>
      v === 'statutory-forms'
        ? fixture('ga4-forms.json')
        : fixture('ga4-form-b01a.json'),
  },
];

test('task ga4: each page’s title is PageHeader’s one h1, back to Reports, StateBlock loading while it reads', async (t) => {
  signIn();
  for (const p of [
    ...PAGES,
    {
      file: 'PitReturn.vue',
      route: '/pit-return?period=2026-Q3',
      title: 'pitReturn.title',
      answer: () => ({}),
    },
    {
      file: 'CitReturn.vue',
      route: '/cit-return?year=2026',
      title: 'citReturn.title',
      answer: () => ({}),
    },
  ]) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await settle(6);
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
          flat(m.one('page-back')).includes(en('nav.reports')),
        ],
        [en(p.title), 1, true],
        `${p.file}: "${en(p.title)}", back to Reports`
      );
      if (p.file !== 'PitReturn.vue')
        t.ok(stateOf(m.root).includes('loading'), `${p.file}: loading`);
      else
        t.notOk(
          stateOf(m.root).length,
          'PitReturn: nothing read, no block, until Show'
        );
    } finally {
      m.unmount();
    }
  }
});

test('task ga4: a failed read is StateBlock’s error, in words without the code, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES.filter((x) => x.file !== 'StatutoryForms.vue')) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      mocks: mocks(api),
    });
    try {
      await settle(8);
      const text = flat(m.root);
      t.ok(
        stateOf(m.root).includes('error') &&
          text.includes('The server is busy.') &&
          !text.includes('UNAVAILABLE'),
        `${p.file}: the failure in words, no code`
      );
      const before = calls.length;
      await m.click('state-retry');
      t.ok(calls.length > before, `${p.file}: Try again reads again`);
    } finally {
      m.unmount();
    }
  }
});

test('issue 287: a return whose VAT method isn’t saved says so before Download and Print', async (t) => {
  signIn();
  const sample = await import('../gallery/sample/citReturn');
  const cit = (v: string) =>
    v === 'cit-return'
      ? { citReturn: sample.CIT_RETURN_PAYABLE }
      : v === 'cit-return-choices'
      ? { citReturnChoices: null, cooperativeRevenueMethodAttested: false }
      : v === 'accounts'
      ? { accounts: [] }
      : {};
  const cases: [string, string, string, string, (v: string) => unknown][] = [
    ...(['VatReturn.vue', 'CitQuarters.vue'] as const).map((file) => {
      const p = PAGES.find((x) => x.file === file)!;
      const vat = file === 'VatReturn.vue';
      return [
        file,
        p.route,
        vat ? 'vatReturn' : 'citQuarters',
        vat ? 'vat-return-print' : 'cit-quarters-print',
        p.answer,
      ] as [string, string, string, string, (v: string) => unknown];
    }),
    [
      'CitReturn.vue',
      '/cit-return?year=2026',
      'citReturn',
      'cit-return-print',
      cit,
    ],
  ];
  for (const [file, route, key, print, answer] of cases)
    for (const before of [undefined, '2026-10-15', null]) {
      const { api } = stubApi((v) => {
        const a = answer(v) as Record<string, unknown>;
        if (!a?.[key] || before === null) return a;
        return {
          ...a,
          [key]: {
            ...(a[key] as object),
            vatMethodNotSaved: { message: 'm', ...(before ? { before } : {}) },
          },
        };
      });
      const m = await mountPage(path.join(pages, file), {
        route,
        mocks: mocks(api),
      });
      try {
        await settle(10);
        t.ok(m.one(print), `${file}: Print`);
        const said = flat(m.one('vat-method-not-saved'));
        if (before === null) {
          t.equal(said, '', `${file}: saved, no line`);
          continue;
        }
        t.ok(
          m.before('vat-method-not-saved', print),
          `${file}: read before Print`
        );
        t.ok(
          headerHas(m.root, 'vat-method-not-saved'),
          `${file}: in the header`
        );
        const about = file === 'VatReturn.vue' ? 'vat' : 'cit';
        t.ok(
          said.startsWith(
            before
              ? en(`vatMethodRow.noteBefore.${about}`).replace('{date}', before)
              : en(`vatMethodRow.note.${about}`)
          ),
          said
        );
      } finally {
        m.unmount();
      }
    }
});

test('task ga4: the preview is an attention, first under the bar or the header, above every figure; CSV and Print in the header with a form', async (t) => {
  signIn();
  const cases: [string, string, string, string, string][] = [
    // file, route, preview, the first figure's part, print
    [
      'VatReturn.vue',
      '/vat-return?period=2026-10',
      'vat-return-preview',
      'vat-return-sheet',
      'vat-return-print',
    ],
    [
      'CitQuarters.vue',
      '/cit-quarters?year=2026',
      'cit-quarters-preview',
      'cit-quarters-form',
      'cit-quarters-print',
    ],
  ];
  for (const [file, route, preview, first, print] of cases) {
    const p = PAGES.find((x) => x.file === file)!;
    const { api } = stubApi((v) => p.answer(v));
    const m = await mountPage(path.join(pages, file), {
      route,
      mocks: mocks(api),
    });
    try {
      await settle(10);
      t.equal(levelOf(m.one(preview)), 'attention', `${file}: an attention`);
      t.equal(
        flat(m.one(preview)),
        en('vatReturn.preview'),
        `${file}: its words`
      );
      t.ok(m.before(preview, first), `${file}: above ${first}`);
      t.ok(
        headerHas(m.root, 'csv') && headerHas(m.root, print),
        `${file}: CSV and Print in the header`
      );
    } finally {
      m.unmount();
    }
  }
  // VatReturn: the period bar, then the preview, before anything else.
  const { api } = stubApi(() => fixture('ga4-vat-return.json'));
  const m = await mountPage(path.join(pages, 'VatReturn.vue'), {
    route: '/vat-return?period=2026-10',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    t.ok(
      m.before('page-back', 'vat-return-period') &&
        m.before('vat-return-period', 'vat-return-preview'),
      'VatReturn: header, the period bar, then the preview'
    );
  } finally {
    m.unmount();
  }
});

test('task ga4: a form’s own refusal is a note in its place, said to a screen reader, with no CSV or Print', async (t) => {
  signIn();
  const { api } = stubApi(() => {
    throw new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'Before the form’s first period.',
      { reason: 'VAT_RETURN_FORM_NOT_VERIFIED' }
    );
  });
  const m = await mountPage(path.join(pages, 'VatReturn.vue'), {
    route: '/vat-return?period=2026-05',
    mocks: mocks(api),
  });
  try {
    await settle(10);
    const note = m.one('vat-return-refused');
    t.equal(levelOf(note), 'note', 'a note');
    t.ok(flat(note).length > 0, 'in words');
    const said = m.one('vat-return-said');
    t.deepEqual(
      [said?.props.role, flat(said)],
      ['status', flat(note)],
      'the same words in a status line, for a screen reader'
    );
    t.notOk(
      headerHas(m.root, 'csv') || headerHas(m.root, 'vat-return-print'),
      'no CSV or Print'
    );
    t.ok(
      m.before('vat-return-preview', 'vat-return-refused'),
      'the preview first'
    );
  } finally {
    m.unmount();
  }
  // With a return, the status line is empty.
  const ok = stubApi(() => fixture('ga4-vat-return.json'));
  const r = await mountPage(path.join(pages, 'VatReturn.vue'), {
    route: '/vat-return?period=2026-10',
    mocks: mocks(ok.api),
  });
  try {
    await settle(10);
    t.equal(flat(r.one('vat-return-said')), '', 'with a return: nothing said');
  } finally {
    r.unmount();
  }
});

test('task ga4: Vat: the statement’s bar, its Tabs, both tables; a period with no invoice said in words', async (t) => {
  signIn();
  const { api, calls } = stubApi(() => fixture('ga4-vat-sales.json'));
  const m = await mountPage(path.join(pages, 'Vat.vue'), {
    route: '/vat?from=2026-10-01&to=2026-10-31',
    mocks: mocks(api),
  });
  const answer = fixture('ga4-vat-sales.json').vatInvoices;
  try {
    await settle(10);
    t.ok(m.one('statement-bar'), 'StatementBar');
    t.ok(m.before('statement-bar', 'vat-rates'), 'the bar above the tables');
    t.deepEqual(
      // Issue 361: the notice's own read isn't one of a view.
      calls
        .filter((c) => c[1])
        .map((c) => [c[1], c[2].kind, c[2].from, c[2].to]),
      [['vat-invoices', 'sales', '2026-10-01', '2026-10-31']],
      'one read, of the period and kind'
    );
    t.equal(
      m.byTest('vat-row').length,
      answer.rows.length,
      'every invoice, one row each'
    );
    t.equal(levelOf(m.one('vat-accounts')), 'note', 'the VAT accounts: a note');
    const panel = allNodes(m.root).find((n) => n.props.id === 'vat-panel');
    t.equal(panel?.props.role, 'tabpanel', 'the tables are the tab’s panel');
  } finally {
    m.unmount();
  }
  // Verifier A-v1 item 1: the list is one kind's invoices, so the empty
  // state names the kind, never "nothing posted".
  for (const [k, key] of [
    ['sales', 'vat.emptySales'],
    ['purchase', 'vat.emptyPurchase'],
  ] as const) {
    const empty = stubApi(() => ({
      vatInvoices: {
        ...answer,
        kind: k,
        rows: [],
        byRate: [],
        total: { invoices: 0, net: '0', vat: '0' },
      },
    }));
    const e = await mountPage(path.join(pages, 'Vat.vue'), {
      route: `/vat?kind=${k}&from=2026-05-01&to=2026-05-31`,
      mocks: mocks(empty.api),
    });
    try {
      await settle(10);
      t.equal(
        flat(e.one('report-empty')),
        en(key, { from: '2026-05-01', to: '2026-05-31' }),
        `${k}: no ${k} invoices from … to …`
      );
      t.notOk(
        flat(e.root).includes(
          en('report.emptyPeriod', { from: '2026-05-01', to: '2026-05-31' })
        ),
        `${k}: never "nothing posted"`
      );
      t.notOk(e.one('vat-rates'), `${k}: no table of zeros`);
    } finally {
      e.unmount();
    }
  }
});

test('task ga4: StatutoryForms: the form chosen outside the bar; As at on change; CSV and PDF in the header, PDF for an approver only', async (t) => {
  for (const role of ['approver', 'viewer'] as const) {
    signIn(role);
    const { api, calls } = stubApi((v) =>
      v === 'statutory-forms'
        ? fixture('ga4-forms.json')
        : fixture('ga4-form-b01a.json')
    );
    const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
      mocks: mocks(api),
    });
    try {
      await settle(12);
      const bar = m.one('form-bar');
      t.ok(bar, `${role}: the statement’s bar`);
      t.notOk(
        allNodes(bar!).some((n) => n.props['data-test'] === 'form-choice'),
        `${role}: the form chosen isn't in the bar`
      );
      t.ok(
        m.before('form-choice', 'form-bar'),
        `${role}: the form, then the bar`
      );
      t.ok(headerHas(m.root, 'csv'), `${role}: CSV in the header`);
      t.equal(
        headerHas(m.root, 'form-pdf'),
        role === 'approver',
        `${role}: Save as PDF ${
          role === 'approver' ? 'in the header' : 'not offered'
        }`
      );
      t.equal(
        levelOf(m.one('form-preview')),
        'attention',
        `${role}: preview an attention`
      );
      t.ok(m.before('form-preview', 'form-lines'), `${role}: above the lines`);
      if (role === 'approver') {
        const date = allNodes(bar!).find(
          (n) => n.props['data-test'] === 'bar-date'
        );
        const reads = () =>
          calls.filter((c) => c[1] === 'statutory-form').length;
        const before = reads();
        await type(date, '2026-10');
        t.equal(reads(), before, 'half a date: no read');
        await type(date, '2026-10-31');
        t.deepEqual(
          [
            m.route().query.to,
            reads(),
            calls.filter((c) => c[1] === 'statutory-form').pop()![2].asOf,
          ],
          ['2026-10-31', before + 1, '2026-10-31'],
          'a whole date: into the address, one read as at that day'
        );
      }
    } finally {
      m.unmount();
    }
  }
});

test('task ga4 (Product/UX ask 2 S2-1): a new As at keeps the form choice and the bar while the list reads again; a failed re-read is the error', async (t) => {
  signIn();
  let lists = 0;
  let second: 'hold' | 'fail' = 'hold';
  const { api } = stubApi((v) => {
    if (v === 'statutory-forms') {
      lists += 1;
      if (lists === 1) return fixture('ga4-forms.json');
      if (second === 'hold') return new Promise(() => undefined);
      throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
    }
    return fixture('ga4-form-b01a.json');
  });
  for (const mode of ['hold', 'fail'] as const) {
    second = mode;
    lists = 0;
    const m = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B01a-DNN&to=2026-11-30',
      mocks: mocks(api),
    });
    try {
      await settle(12);
      const dateOf = () =>
        allNodes(m.root).find((n) => n.props['data-test'] === 'bar-date');
      await type(dateOf(), '2026-10-31');
      t.equal(lists, 2, `${mode}: the list read again for the new date`);
      if (mode === 'hold')
        t.deepEqual(
          [
            !!m.one('form-choice'),
            !!m.one('form-bar'),
            !!dateOf(),
            stateOf(m.root)[0],
          ],
          [true, true, true, 'ready'],
          'while it reads: the choice, the bar and the date typed stay'
        );
      else
        t.ok(
          stateOf(m.root)[0] === 'error' &&
            flat(m.root).includes('The server is busy.'),
          'a failed re-read: the error, in words'
        );
    } finally {
      m.unmount();
    }
  }
});
