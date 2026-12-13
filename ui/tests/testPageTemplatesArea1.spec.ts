/**
 * Task ga1 (G3 area 1, issue 131): the approvals and documents pages on
 * their templates (docs/design.md, Page templates).
 *
 * - The title is PageHeader's h1, from the address, so it shows while the
 *   page loads (an order: its number alone, lead Q3).
 * - Loading and a failed read are StateBlock's; Try again reads again.
 * - Back goes where the page was opened from, named by that page, or by
 *   the record for one record (Product/UX ga1 S2-1); else the page's list.
 * - The document, quote, order and e-invoice pages are 72 rem.
 *
 * Synthetic only: no server, the API stubbed.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { allNodes, forgetCompiled, mountPage, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

let session: typeof import('../src/lib/session') | null = null;
function signIn() {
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
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/**
 * An API whose every call waits forever (`hold`) or fails (`fail`), and
 * counts the calls.
 */
function stubApi(mode: 'hold' | 'fail') {
  const calls: string[] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          calls.push(`${String(name)} ${String(args[1] ?? '')}`);
          return mode === 'hold'
            ? new Promise(() => undefined)
            : Promise.reject(
                new ApiError(503, 'UNAVAILABLE', 'The server is busy.')
              );
        };
      },
    }
  );
  return { api, calls };
}
/**
 * G3, ga1 follow-up 3: where PageHeader and StateBlock ask focus to go.
 * lib/focusHeading's focusAfterIfStill decides whether focus is still where
 * the action left it (its own spec); here each request is recorded.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusAsked: unknown[][] = [];
const focusMock = () => ({
  'lib/focusHeading': {
    ...realFocus,
    focusAfterIfStill: async (...args: unknown[]) => {
      focusAsked.push(args);
      return true;
    },
  },
});

// The pages and their parts compile afresh here, bound to the stand-in above
// (a part compiled by an earlier spec keeps the real module).
test('setup: the pages and their parts compile afresh, bound to the focus stand-in', (t) => {
  forgetCompiled();
  t.end();
});

const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? e.message : String(e),
  },
  ...focusMock(),
});

const h1Of = (root: TestNode) =>
  textOf(allNodes(root).find((n) => n.tag === 'h1') ?? root)
    .replace(/\s+/g, ' ')
    .trim();
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));

/** Each page, its address and props, and its title from the address. */
const PAGES: {
  file: string;
  route: string;
  props: Record<string, unknown>;
  title: () => string;
  reads: boolean;
}[] = [
  {
    file: 'DocumentPage.vue',
    route: '/doc/SalesInvoice/SINV-1036',
    props: { schemaName: 'SalesInvoice', name: 'SINV-1036' },
    // Product/UX ga1 as-built S3-1: an invoice may be a credit note, which
    // the address can't tell: its number alone until it loads.
    title: () => 'SINV-1036',
    reads: true,
  },
  {
    file: 'QuoteDetail.vue',
    route: '/quotes/SQUOT-1001',
    props: { name: 'SQUOT-1001' },
    title: () => `${en('quotes.heading')} SQUOT-1001`,
    reads: true,
  },
  {
    file: 'OrderDetail.vue',
    route: '/orders/SO-1001',
    props: { name: 'SO-1001' },
    title: () => 'SO-1001',
    reads: true,
  },
  {
    file: 'EInvoice.vue',
    route: '/einvoices/SINV-1001',
    props: { invoice: 'SINV-1001' },
    title: () => `${en('einv.heading')} SINV-1001`,
    reads: true,
  },
  {
    file: 'ApprovalDetail.vue',
    route: '/a/APR-0098',
    props: { id: 'APR-0098' },
    title: () => en('single.title', { id: 'APR-0098' }),
    reads: true,
  },
  {
    file: 'BatchDetail.vue',
    route: '/a/APB-0001',
    props: { id: 'APB-0001' },
    title: () => en('batch.title', { id: 'APB-0001' }),
    reads: true,
  },
  {
    file: 'ApprovalList.vue',
    route: '/approvals',
    props: {},
    title: () => en('list.title'),
    reads: true,
  },
  {
    file: 'NewInvoice.vue',
    route: '/new/sales-invoice',
    props: { side: 'sales' },
    title: () => en('draft.sales.title'),
    reads: false,
  },
  {
    file: 'NewJournalEntry.vue',
    route: '/new/journal-entry',
    props: {},
    title: () => en('draft.title.journalEntry'),
    reads: false,
  },
];

test('task ga1: each page’s title is PageHeader’s h1, from the address, while it loads', async (t) => {
  signIn();
  for (const p of PAGES) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      t.deepEqual(
        [
          h1Of(m.root),
          allNodes(m.root).filter((n) => n.tag === 'h1').length,
          p.reads ? stateOf(m.root) : [],
        ],
        [p.title(), 1, p.reads ? ['loading'] : []],
        `${p.file}: "${p.title()}" while loading${
          p.reads ? ', StateBlock loading' : ''
        }`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga1: a failed read is StateBlock’s error, and Try again reads again', async (t) => {
  signIn();
  for (const p of PAGES.filter((x) => x.reads)) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const before = calls.length;
      const words = textOf(
        allNodes(m.root).find((n) => n.props['data-state'] === 'error')!
      );
      await m.click('state-retry');
      await waitFor(() => calls.length > before);
      t.deepEqual(
        [
          h1Of(m.root),
          words.includes('The server is busy.'),
          calls.length > before,
        ],
        [p.title(), true, true],
        `${p.file}: the title stays, the failure in words, Try again reads again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('G3 ga1 follow-up 3: when Try again fails again, StateBlock puts focus on its new Try again (each page’s @retry returns its read)', async (t) => {
  signIn();
  for (const p of PAGES.filter((x) => x.reads)) {
    const { api, calls } = stubApi('fail');
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: mocks(api),
    });
    try {
      await waitFor(() => stateOf(m.root).includes('error'));
      const block = allNodes(m.root).find(
        (n) => n.props.class === 'ui-state' && n.props['data-state'] === 'error'
      )!;
      const uid = String(block.props.id);
      focusAsked.length = 0;
      const before = calls.length;
      await m.click('state-retry');
      await waitFor(() => focusAsked.length > 0 && calls.length > before);
      t.deepEqual(
        [/^ui-state-\d+$/.test(uid), focusAsked[0].slice(0, 2)],
        [true, [`#${uid}-retry`, `#${uid}`]],
        `${p.file}: read again, failed again: focus on the new Try again, while it is still in the block`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga1 (Product/UX ga1 S2-1): back goes where the page was opened from, named by that page or record; else its list', async (t) => {
  signIn();
  const backOf = (m: { byTest: (id: string) => TestNode[] }) => {
    const link = m.byTest('page-back')[0];
    if (!link) return null;
    const href =
      allNodes(link).find((n) => n.props.href)?.props.href ?? link.props.href;
    return [String(href), textOf(link).replace(/\s+/g, ' ').trim()];
  };
  const cases: [
    string,
    string,
    Record<string, unknown>,
    string,
    string[] | null
  ][] = [
    // From an approval: the approval, by its id.
    [
      'DocumentPage.vue',
      '/a/APR-0098',
      { schemaName: 'SalesInvoice', name: 'SINV-1036' },
      '/doc/SalesInvoice/SINV-1036',
      ['/a/APR-0098', '← APR-0098'],
    ],
    // From an invoice (maybe a credit note: S3-1): its number alone.
    [
      'DocumentPage.vue',
      '/doc/SalesInvoice/SINV-1001',
      { schemaName: 'SalesInvoice', name: 'SINV-1036' },
      '/doc/SalesInvoice/SINV-1036',
      ['/doc/SalesInvoice/SINV-1001', '← SINV-1001'],
    ],
    // From another document: that document, by its type and number.
    [
      'DocumentPage.vue',
      '/doc/JournalEntry/JV-0007',
      { schemaName: 'SalesInvoice', name: 'SINV-1036' },
      '/doc/SalesInvoice/SINV-1036',
      ['/doc/JournalEntry/JV-0007', `← ${en('docType.JournalEntry')} JV-0007`],
    ],
    // From the general ledger: the ledger, by its title, with its query.
    [
      'DocumentPage.vue',
      '/gl?account=1100',
      { schemaName: 'SalesInvoice', name: 'SINV-1036' },
      '/doc/SalesInvoice/SINV-1036',
      ['/gl?account=1100', `← ${en('gl.title')}`],
    ],
    // From a document's History: the approval goes back to it.
    [
      'ApprovalDetail.vue',
      '/doc/SalesInvoice/SINV-1036',
      { id: 'APR-0098' },
      '/a/APR-0098',
      ['/doc/SalesInvoice/SINV-1036', '← SINV-1036'],
    ],
    // From the inbox on page 2: back to page 2.
    [
      'BatchDetail.vue',
      '/approvals?status=decided&page=2',
      { id: 'APB-0001' },
      '/a/APB-0001',
      ['/approvals?status=decided&page=2', `← ${en('list.title')}`],
    ],
    // From an order: its number alone.
    [
      'QuoteDetail.vue',
      '/orders/SO-1001',
      { name: 'SQUOT-1001' },
      '/quotes/SQUOT-1001',
      ['/orders/SO-1001', '← SO-1001'],
    ],
    // From a form: never back to the form; the quote's list instead.
    [
      'QuoteDetail.vue',
      '/new/sales-invoice',
      { name: 'SQUOT-1001' },
      '/quotes/SQUOT-1001',
      ['/quotes', `← ${en('quotes.back')}`],
    ],
    // Opened directly: the list (an approval: Approvals), or none.
    [
      'ApprovalDetail.vue',
      '/a/APR-0098',
      { id: 'APR-0098' },
      '',
      ['/approvals', `← ${en('app.back')}`],
    ],
    [
      'EInvoice.vue',
      '/einvoices/SINV-1',
      { invoice: 'SINV-1' },
      '',
      ['/einvoices', `← ${en('einv.back')}`],
    ],
    [
      'OrderDetail.vue',
      '/orders/SO-1001',
      { name: 'SO-1001' },
      '',
      ['/orders', `← ${en('orders.back')}`],
    ],
    [
      'DocumentPage.vue',
      '/doc/SalesInvoice/SINV-1',
      { schemaName: 'SalesInvoice', name: 'SINV-1' },
      '',
      null,
    ],
  ];
  for (const [file, from, props, to, want] of cases) {
    const { api } = stubApi('hold');
    const m = await mountPage(path.join(pages, file), {
      route: from,
      props,
      mocks: mocks(api),
    });
    try {
      if (to) {
        // The app's hash history keeps the previous address as `back`; the
        // tests' memory history keeps no state, so it is set as the hash
        // history would.
        (m.router.options.history as Any).state = { back: from };
        await m.push(to);
      }
      t.deepEqual(
        backOf(m),
        want,
        `${file} opened from ${to ? from : 'outside'}: ${JSON.stringify(want)}`
      );
    } finally {
      m.unmount();
    }
  }
  t.deepEqual(
    [en('quotes.back'), en('orders.back')].map((w) => w.startsWith('←')),
    [false, false],
    'the back words carry no arrow: PageHeader draws it'
  );
});

test('task ga1: the document, quote, order and e-invoice pages are 72 rem (the Document template)', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const nav = require('../src/lib/nav') as typeof import('../src/lib/nav');
  const w = nav.PAGE_WIDTHS as Record<string, string>;
  t.deepEqual(
    [
      w.document,
      w.quote,
      w.order,
      w.einvoice,
      w.detail,
      w.list,
      w['new-journal-entry'],
      w['new-sales-invoice'],
    ],
    ['72', '72', '72', '72', '72', '72', '48', '48']
  );
  t.end();
});

test('task ga1: quote and order "never posts" are notes (no box), and the approval pages’ decision sits beside only from 960 px of content', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const src = (f: string) => fs.readFileSync(path.join(pages, f), 'utf8');
  t.deepEqual(
    [
      /<Notice\s+level="note"\s+data-test="quote-never-posts"/.test(
        src('QuoteDetail.vue')
      ),
      /<Notice\s+level="note"\s+data-test="order-never-posts"/.test(
        src('OrderDetail.vue')
      ),
      /<ReviewLayout fit="content">/.test(src('ApprovalDetail.vue')),
      /<ReviewLayout fit="content">/.test(src('BatchDetail.vue')),
      /<ReviewLayout/.test(src('OrderDetail.vue')),
      /<ReviewLayout/.test(src('EInvoice.vue')),
    ],
    [true, true, true, true, false, false],
    'notes for never-posts; fit=content on approvals; no side grid on pages with no aside (Product/UX ga1 S3-1)'
  );
  t.end();
});

test('task ga1 (Product/UX ga1 S3-3): Print’s buttons in the header, its results full width under it, one state', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs') as typeof import('fs');
  const parts = (f: string) => {
    const src = fs.readFileSync(path.join(pages, f), 'utf8');
    const header = src.slice(
      src.indexOf('<PageHeader'),
      src.indexOf('</PageHeader>')
    );
    const after = src.slice(src.indexOf('</PageHeader>'));
    return [
      /<PrintButton\s+part="buttons"\s+:state="printing"/.test(header),
      /part="results"/.test(header),
      /<PrintButton\s+v-if="[^"]*printHasResults\(printing\)"\s+part="results"\s+:state="printing"/.test(
        after
      ),
    ];
  };
  t.deepEqual(
    [parts('DocumentPage.vue'), parts('OrderDetail.vue')],
    [
      [true, false, true],
      [true, false, true],
    ],
    'the document and order pages: buttons in PageHeader, results after it, sharing `printing`'
  );
  t.end();
});

/** A click on PageHeader's back link, with a stand-in event. */
async function clickBack(
  m: { byTest: (id: string) => TestNode[] },
  extra: Record<string, unknown> = {}
) {
  const link = m.byTest('page-back')[0];
  let prevented = false;
  const e = { button: 0, preventDefault: () => (prevented = true), ...extra };
  (link.props.onClick as (e: unknown) => void)(e);
  await new Promise((r) => setTimeout(r, 20));
  return prevented;
}

test('task ga1 (Product/UX ga1 as-built S2-1): back to where the page was opened from steps back in the history', async (t) => {
  signIn();
  // inbox page 2 → APR-0098 → its document → Back → APR-0098 → Back → inbox.
  const { api } = stubApi('hold');
  const inbox = '/approvals?status=decided&page=2';
  const m = await mountPage(path.join(pages, 'DocumentPage.vue'), {
    route: inbox,
    props: { schemaName: 'SalesInvoice', name: 'SINV-1034' },
    mocks: mocks(api),
  });
  const hist = m.router.options.history as Any;
  try {
    hist.state = { back: inbox };
    await m.push('/a/APR-0098');
    hist.state = { back: '/a/APR-0098' };
    await m.push('/doc/SalesInvoice/SINV-1034');
    const before = hist.location;
    t.deepEqual(
      [before, await clickBack(m), m.router.currentRoute.value.fullPath],
      ['/doc/SalesInvoice/SINV-1034', true, '/a/APR-0098'],
      'Back on the document steps back to the approval (no new page)'
    );
    m.router.back();
    await new Promise((r) => setTimeout(r, 20));
    t.equal(
      m.router.currentRoute.value.fullPath,
      inbox,
      'and the step before it is the inbox on page 2: the chain is kept'
    );
  } finally {
    m.unmount();
  }
});

test('G3 ga1 follow-up 3 (Product/UX ga1 ask 3 S4): Back from one document to another moves focus to the title, keeping the page where it is', async (t) => {
  signIn();
  const { api } = stubApi('hold');
  const m = await mountPage(path.join(pages, 'DocumentPage.vue'), {
    route: '/doc/SalesInvoice/SINV-1001',
    props: { schemaName: 'SalesInvoice', name: 'SINV-1036' },
    mocks: mocks(api),
  });
  const hist = m.router.options.history as Any;
  try {
    hist.state = { back: '/doc/SalesInvoice/SINV-1001' };
    await m.push('/doc/SalesInvoice/SINV-1036');
    focusAsked.length = 0;
    t.deepEqual(
      [await clickBack(m), m.router.currentRoute.value.fullPath, focusAsked],
      [
        true,
        '/doc/SalesInvoice/SINV-1001',
        [['main h1', '[data-test="page-back"]', { preventScroll: true }]],
      ],
      'a step back, then the title, while focus is still on the link (the same page stays on screen)'
    );
  } finally {
    m.unmount();
  }
});

test('task ga1 (S2-1): a fallback back link is an ordinary link; a new-tab click is left to the browser', async (t) => {
  signIn();
  const { api } = stubApi('hold');
  const m = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/a/APR-0098',
    props: { id: 'APR-0098' },
    mocks: mocks(api),
  });
  try {
    focusAsked.length = 0;
    t.deepEqual(
      [
        await clickBack(m),
        m.router.currentRoute.value.fullPath,
        focusAsked.length,
      ],
      [true, '/approvals', 1],
      'opened directly: the fallback goes to Approvals as a new page (nothing before it to step back to)'
    );
  } finally {
    m.unmount();
  }
  const m2 = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/approvals',
    props: { id: 'APR-0098' },
    mocks: mocks(stubApi('hold').api),
  });
  try {
    (m2.router.options.history as Any).state = { back: '/approvals' };
    await m2.push('/a/APR-0098');
    t.deepEqual(
      [
        await clickBack(m2, { metaKey: true }),
        await clickBack(m2, { ctrlKey: true }),
        await clickBack(m2, { button: 1 }),
        m2.router.currentRoute.value.fullPath,
      ],
      [false, false, false, '/a/APR-0098'],
      '⌘-click, Ctrl-click or a middle click: left to the browser (a new tab)'
    );
  } finally {
    m2.unmount();
  }
});

test('task ga1 (Product/UX ga1 as-built S3-4): a record that isn’t there is said in words, with no Try again; other failures lose their code', async (t) => {
  signIn();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ps =
    require('../src/lib/pageState') as typeof import('../src/lib/pageState');
  t.deepEqual(
    [
      ps.recordState(
        false,
        'NOT_FOUND: name: SalesInvoice "SINV-9999" does not exist'
      ),
      ps.recordState(false, 'UNAVAILABLE: The server is busy.'),
      ps.recordState(false, ''),
      ps.recordState(true, 'UNAVAILABLE: x'),
      ps.errorWords('UNAVAILABLE: The server is busy.'),
      ps.errorWords('Không kết nối được máy chủ.'),
    ],
    [
      'empty',
      'error',
      'loading',
      'ready',
      'The server is busy.',
      'Không kết nối được máy chủ.',
    ],
    'NOT_FOUND → empty; any other → error without the code'
  );
  for (const p of PAGES.filter(
    (x) => x.reads && x.file !== 'ApprovalList.vue'
  )) {
    const api = new Proxy(
      {},
      {
        get: (_t, name) =>
          name === 'then'
            ? undefined
            : () =>
                Promise.reject(
                  new ApiError(
                    404,
                    'NOT_FOUND',
                    'name: "X-9999" does not exist'
                  )
                ),
      }
    );
    const m = await mountPage(path.join(pages, p.file), {
      route: p.route,
      props: p.props,
      mocks: {
        ...focusMock(),
        'lib/useApi': {
          api,
          token: () => 'synthetic-token',
          handleError: (e: unknown) =>
            e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
        },
      },
    });
    try {
      await waitFor(() => stateOf(m.root).includes('empty'));
      t.deepEqual(
        [
          stateOf(m.root),
          textOf(m.byTest('not-found')[0] ?? m.root).trim(),
          m.byTest('state-retry').length,
          textOf(m.root).includes('NOT_FOUND'),
          h1Of(m.root),
        ],
        [['empty'], en('page.notFound'), 0, false, p.title()],
        `${p.file}: not found in words, no Try again, the title kept`
      );
    } finally {
      m.unmount();
    }
  }
});

test('task ga1 (Product/UX ga1 as-built S3-2, S3-3, S3-5, S4-1, S4-2): source pins', (t) => {
  const src = (f: string) => fs.readFileSync(f, 'utf8');
  const comp = path.resolve(__dirname, '../src/components');
  const print = src(path.join(comp, 'PrintButton.vue'));
  t.ok(
    print.includes(`:class="part === 'buttons' ? 'contents' : 'space-y-2'"`),
    'Print results are a block with their own spacing (only the buttons are contents)'
  );
  for (const f of ['ApprovalDetail.vue', 'BatchDetail.vue'])
    t.match(
      src(path.join(pages, f)),
      /<div v-if="(approval|batch)" class="space-y-4">/,
      `${f}: blockers and the review 16 px apart`
    );
  for (const f of [
    'ApprovalDetail.vue',
    'BatchDetail.vue',
    'DocumentPage.vue',
    'QuoteDetail.vue',
    'OrderDetail.vue',
    'EInvoice.vue',
  ])
    t.deepEqual(
      [
        /<StateBlock[^>]*\s@retry="[\w.]+"/.test(src(path.join(pages, f))),
        /retryThenFocus|backClick/.test(src(path.join(pages, f))),
      ],
      [true, false],
      `${f}: Try again is the page's load; StateBlock moves focus, PageHeader steps back (G3, ga1 follow-up 3)`
    );
  t.ok(
    src(path.join(comp, 'DocumentContent.vue')).includes(
      "'tnum whitespace-nowrap'"
    ),
    'a figure in the facts never breaks at its separators'
  );
  const order = src(path.join(pages, 'OrderDetail.vue'));
  t.ok(
    /class="overflow-x-auto"\s+role="region"\s+tabindex="0"\s+:aria-label="t\('doc.items'\)"/.test(
      order
    ),
    'the order lines box is named and takes focus'
  );
  t.ok(
    /async function clearFilters\(\)[\s\S]*?\.focus\(\)/.test(
      src(path.join(pages, 'ApprovalList.vue'))
    ),
    'Clear filters moves focus'
  );
  t.end();
});

test('teardown: the pages compiled here, bound to the focus stand-in, are forgotten', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
