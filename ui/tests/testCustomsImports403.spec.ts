/**
 * Issue 403: the page Imports and one declaration's own page, on synthetic
 * declarations (ui/gallery/sample/customsImports.ts), the server mocked.
 */
import path from 'path';
import test from 'tape';
import {
  IMPORT_ASKS,
  IMPORT_CANCELLED,
  IMPORT_DONE,
  IMPORT_LEFT,
  IMPORT_PART,
  IMPORT_REVIEW,
  IMPORTS,
} from '../gallery/sample/customsImports';
import {
  LISTED_IMPORTS,
  ONLY_ON_BILLS,
} from '../gallery/sample/vatListImports';
import {
  groupedImports,
  importStates,
  importSteps,
} from '../src/lib/customsImports';
import type { ImportRow } from '../src/lib/customsImports';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
let before: GlobalsBefore | null = null;
let shared: typeof import('../src/lib/session') | null = null;
function ses(lang: Lang = 'en') {
  if (!shared) {
    before = globalsNow();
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
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  shared.signIn('synthetic-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(shared.session, { lang });
}
const asked: Any[] = [];
async function show(rows: ImportRow[], one?: string, lang?: Lang) {
  ses(lang);
  asked.length = 0;
  return mountPage(
    path.join(pages, one ? 'CustomsImportDetail.vue' : 'CustomsImports.vue'),
    {
      route: one ? `/customs/${one}` : '/customs',
      ...(one ? { props: { name: one } } : {}),
      mocks: {
        'lib/useApi': {
          api: {
            view: async (_t: string, name: string, query: Any) => {
              asked.push([name, query]);
              return { customs: { declarations: rows } };
            },
          },
          token: () => 'synthetic-key',
          handleError: (e: Error) => e.message,
        },
      },
    }
  );
}
const flat = (n: Any) => textOf(n).replace(/\s+/g, ' ').trim();
const links = (n: Any) =>
  allNodes(n)
    .map((x) => x.props?.href)
    .filter(Boolean)
    .map(String);

test('403 ui: what an import waits for, and the first of it', (t) => {
  const is = (d: ImportRow) => importStates(d).join(' ');
  t.equal(is(IMPORT_DONE), 'done');
  t.equal(is(IMPORT_REVIEW), 'review');
  t.equal(is({ ...IMPORT_REVIEW, openApprovals: [] }), 'draft');
  t.equal(is(IMPORT_PART), 'slip');
  t.equal(is(IMPORT_ASKS), 'answer');
  t.equal(is(IMPORT_LEFT), 'entry left');
  t.equal(is(IMPORT_CANCELLED), 'cancelled');
  t.equal(is({ ...IMPORT_DONE, missing: ['IMPORT_NOT_APPROVED'] }), 'changed');
  t.equal(is({ ...IMPORT_DONE, missing: ['IMPORT_BILL_CANCELLED'] }), 'bill');
  // A later slip, entered and not asked about yet.
  const later: ImportRow = {
    ...IMPORT_PART,
    slips: [
      ...IMPORT_PART.slips,
      { ...IMPORT_PART.slips[0], name: '9', slipNo: 'S9', status: 'draft' },
    ],
  };
  t.equal(is(later), 'draft slip', 'a draft pays nothing yet');

  const steps = (d: ImportRow) =>
    importSteps(d)
      .map((s) => s.state)
      .join(' ');
  t.equal(steps(IMPORT_DONE), 'done done done done');
  t.equal(steps(IMPORT_REVIEW), 'you waits waits waits');
  t.equal(steps(IMPORT_PART), 'done done part part');
  t.equal(steps(IMPORT_ASKS), 'done done done you');
  t.equal(steps(IMPORT_LEFT), 'done waits done waits');

  const groups = groupedImports(IMPORTS);
  t.deepEqual(
    groups.map((g) => g.state),
    ['review', 'answer', 'entry', 'slip', 'done']
  );
  t.equal(
    groups.reduce((n, g) => n + g.rows.length, 0),
    IMPORTS.length,
    'each of them once'
  );
  t.end();
});

test('403 ui: the list', async (t) => {
  const page = await show(IMPORTS);
  try {
    t.deepEqual(asked, [['customs', {}]]);
    const groups = page.byTest('customs-group');
    t.deepEqual(
      groups.map((g: Any) => g.props['data-state']),
      ['review', 'answer', 'entry', 'slip', 'done']
    );
    t.match(flat(groups[0]), /Needs your review.*107000000002/);
    t.match(flat(groups[2]), /Also: Left out of a filed return/);
    t.match(flat(groups[3]), /VAT at import: 50[.,]000[.,]000/);
    t.ok(links(groups[0]).some((x) => x.endsWith('/customs/107000000002')));
  } finally {
    page.unmount();
  }
  const none = await show([]);
  try {
    t.match(flat(none.one('customs-none')), /No customs declarations yet/);
  } finally {
    none.unmount();
  }
  t.end();
});

test('403 ui: one declaration', async (t) => {
  const page = await show([IMPORT_REVIEW], IMPORT_REVIEW.declarationNo);
  try {
    t.deepEqual(asked, [['customs', { declaration: '107000000002' }]]);
    t.match(
      flat(page.one('customs-import')),
      /Customs declaration 107000000002/
    );
    t.ok(links(page.one('customs-stands')).some((x) => x.endsWith('APR-0012')));
    t.match(flat(page.one('customs-slip')), /Not approved yet/);
  } finally {
    page.unmount();
  }
  const asks = await show([IMPORT_ASKS], IMPORT_ASKS.declarationNo);
  try {
    t.match(flat(asks.one('customs-slip-place')), /doesn’t tell/);
    t.ok(
      links(asks.one('customs-stands')).some((x) =>
        x.endsWith('/vat-return?period=2026-08')
      ),
      'to the return that has to say it'
    );
  } finally {
    asks.unmount();
  }
  const part = await show([IMPORT_PART], IMPORT_PART.declarationNo);
  try {
    t.match(flat(part.one('customs-unpaid')), /33[.,]000[.,]000/);
    t.equal(part.byTest('customs-goods-row').length, 2);
  } finally {
    part.unmount();
  }
  const gone = await show([], '107000000099');
  try {
    t.equal(gone.byTest('customs-view').length, 0);
  } finally {
    gone.unmount();
  }
  for (const lang of ['vi', 'pl'] as Lang[])
    for (const d of [...IMPORTS, IMPORT_CANCELLED]) {
      const p = await show([d], d.declarationNo, lang);
      try {
        const words = flat(p.one('customs-import'));
        t.notOk(/customs\w*\.|\{\w+\}/.test(words), `${lang}: ${words}`);
      } finally {
        p.unmount();
      }
    }
  t.end();
});

test('403 ui: the purchase list with the imports adds up to the return', async (t) => {
  const list = (more: Any) => ({
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
    currency: 'VND',
    vatAccounts: ['1331'],
    rows: [],
    byRate: [],
    total: { invoices: 0, net: '0', vat: '0' },
    ...more,
  });
  const vat = async (more: Any) => {
    ses();
    return mountPage(path.join(pages, 'Vat.vue'), {
      route: '/vat?kind=purchase&from=2026-08-01&to=2026-08-31',
      mocks: {
        'lib/useApi': {
          api: { view: async () => ({ vatInvoices: list(more) }) },
          token: () => 'synthetic-key',
          handleError: (e: Error) => e.message,
        },
      },
    });
  };
  const page = await vat({ imports: LISTED_IMPORTS });
  try {
    t.equal(page.byTest('vat-imports-row').length, 2, 'also with no invoice');
    t.equal(page.byTest('vat-imports-elsewhere').length, 0);
    t.match(flat(page.byTest('vat-imports-row')[1]), /No VAT at import/);
    t.match(flat(page.one('vat-imports-on-bills')), /[-−]168[.,]000[.,]000/);
    t.match(
      flat(page.one('vat-imports-total')),
      /\[23\] and \[24\].*542[.,]000[.,]000.*47[.,]000[.,]000/
    );
  } finally {
    page.unmount();
  }
  const onlyBills = await vat({ imports: ONLY_ON_BILLS });
  try {
    t.equal(onlyBills.byTest('vat-imports-row').length, 0);
    t.match(
      flat(onlyBills.one('vat-imports-elsewhere')),
      /another return, or there is no slip yet.*See the imports/,
      'why the bill’s value is taken off with no import here'
    );
  } finally {
    onlyBills.unmount();
  }
  const without = await vat({});
  try {
    t.equal(without.byTest('vat-imports').length, 0);
    t.ok(without.one('report-empty'), 'without them it reads as before');
  } finally {
    without.unmount();
  }
  t.end();
});

test('403 ui: put back what the pages needed', (t) => {
  takeBack(t, before, shared);
});
