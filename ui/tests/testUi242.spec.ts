import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import {
  invoiceBody,
  invoiceIssues,
  newInvoiceForm,
} from '../src/lib/draftForm';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task vn10 (issue 242), on synthetic data only, with the API mocked: on
 * "New invoice", the purchase side of a Vietnamese company has two optional
 * inputs, the series and the number of the seller's VAT invoice, after the
 * supplier and the date and before the payable account (Product/UX: where
 * issue 238's supplier's bill number sits on other forms).
 * 1. The lib: both or neither, said before saving; sent trimmed, on the
 *    purchase side only, and only when given (the core normalizes them).
 * 2. The page: shown for a Vietnamese purchase only, in that place.
 * 3. Saved with them; one without the other is said at the empty one; the
 *    core's "already in the books" (409, details.document) at the number.
 * 4. The words in en, vi and pl.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses(), taken back at the end. */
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
function asOwner(lang: Lang, country: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Paper Co (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Paper Co (sample)',
      currency: 'VND',
      country,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'tt133',
      accounts: [],
      taxTemplates: [],
    },
  });
  return s.session;
}

/** What createDraft got, and what the next one does. */
const sent: Any[] = [];
let refuseWith: ApiError | null = null;
const page = (side: 'sales' | 'purchase') =>
  mountPage(path.join(pages, 'NewInvoice.vue'), {
    route: `/new/${side}-invoice`,
    props: { side },
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async () => ({}),
          createDraft: async (_tk: string, kind: string, body: Any) => {
            sent.push(body);
            if (refuseWith) throw refuseWith;
            return { kind, replayed: false, draft: { name: 'PINV-1001' } };
          },
        },
        token: () => TOKEN,
        handleError: (e: unknown) => String(e),
      },
    },
  });
const setValue = async (n: TestNode | undefined, v: string) => {
  for (const key of ['onInput', 'onChange']) {
    const h = n?.props[key];
    const fs = (Array.isArray(h) ? h : [h]).filter(
      (f) => typeof f === 'function'
    );
    for (const f of fs)
      (f as (x: unknown) => unknown)({ target: { value: v } });
    if (fs.length) break;
  }
  await settle();
};
/** The form filled but for the VAT invoice, then saved. */
async function fillAndSave(
  p: Awaited<ReturnType<typeof page>>,
  series: string,
  number: string
) {
  const line = p.byTest('inv-line')[0];
  const at = (id: string) =>
    allNodes(line).find((n) => n.props['data-test'] === id);
  await setValue(at('inv-item'), 'Sample paper (synthetic)');
  await setValue(at('inv-rate'), '300000');
  await setValue(p.byTest('inv-party')[0], 'Sample Seller (synthetic)');
  await setValue(p.byTest('inv-series')[0], series);
  await setValue(p.byTest('inv-number')[0], number);
  const f = allNodes(p.root).find((n) => n.tag === 'form')!;
  await (f.props.onSubmit as (e: unknown) => Promise<void>)({
    preventDefault() {},
  });
  await settle(4);
}

test('issue 242 1: the lib: both or neither; sent trimmed, on a purchase only, when given', (t) => {
  const form = newInvoiceForm('2026-07-03');
  form.party = 'Sample Seller (synthetic)';
  form.items[0] = { ...form.items[0], item: 'Paper', rate: '1' };
  const pair = (series: string, number: string) =>
    invoiceIssues({
      ...form,
      invoiceSeries: series,
      invoiceNumber: number,
    }).map((i) => `${i.field} ${i.key}`);
  t.deepEqual(
    [
      pair('', ''),
      pair(' 1C26TKK ', '100'),
      pair('C26TKK', ' '),
      pair('', '7'),
    ],
    [
      [],
      [],
      ['invoiceNumber draft.issue.vatInvoicePair'],
      ['invoiceSeries draft.issue.vatInvoicePair'],
    ],
    'neither or both pass; one alone is asked for the other, at it'
  );
  const body = (side: 'sales' | 'purchase', series: string, number: string) => {
    const b = invoiceBody(
      { ...form, invoiceSeries: series, invoiceNumber: number },
      side,
      'Lan',
      'inv-key-0242'
    );
    return [b.invoiceSeries ?? null, b.invoiceNumber ?? null];
  };
  t.deepEqual(
    [
      body('purchase', ' 1c26tkk ', ' 0000100 '),
      body('purchase', '', ''),
      body('sales', '1C26TKK', '100'),
    ],
    [
      ['1c26tkk', '0000100'],
      [null, null],
      [null, null],
    ],
    'trimmed and sent on a purchase (the core normalizes); none when empty, none on a sale'
  );
  const plain = invoiceBody(form, 'purchase', 'Lan', 'inv-key-0242');
  t.deepEqual(
    Object.keys(plain).sort(),
    ['date', 'draftedBy', 'idempotencyKey', 'items', 'party'],
    'a bill without them sends what it sent before'
  );
  t.end();
});

test('issue 381: a purchase line posts to its item’s account or a fixed asset’s, in Vietnam', async (t) => {
  const account = (name: string, parentAccount: string | null) => ({
    name,
    parentAccount,
    rootType: 'Asset',
    accountType: null,
  });
  const car = '2111 - TSCĐ hữu hình';
  for (const [country, side, shown] of [
    ['Vietnam', 'purchase', 1],
    ['Vietnam', 'sales', 0],
    ['Singapore', 'purchase', 0],
  ] as const) {
    asOwner('en', country);
    Object.assign(ses().session.companyView as Any, {
      accounts: [account('211 - TSCĐ', null), account(car, '211 - TSCĐ')],
      taxTemplates: [{ name: 'VAT-10-IN' }, { name: 'VAT-10-IN-TSCD' }],
    });
    const p = await page(side);
    try {
      await settle(6);
      t.equal(p.byTest('inv-line-account').length, shown, `${country} ${side}`);
      if (!shown) continue;
      const help = () => textOf(p.byTest('inv-line-account-help')[0]);
      t.ok(/choose its account/.test(help()), 'says what it is for');
      await setValue(p.byTest('inv-line-account')[0], car);
      await setValue(p.byTest('inv-tax')[0], 'VAT-10-IN');
      t.ok(/isn’t a cost all at once/.test(help()), 'what choosing one means');
      const note = p.byTest('inv-tax-asset')[0];
      t.ok(/VAT-10-IN-TSCD/.test(textOf(note)), 'said at the tax');
      t.equal(
        p.byTest('inv-tax')[0].props['aria-describedby'],
        note.props.id,
        'and read with it'
      );
      const order = allNodes(p.root).map((n) => n.props['data-test']);
      t.ok(
        order.indexOf('inv-line-account') < order.indexOf('inv-tax'),
        'the account comes before the tax'
      );
      sent.length = 0;
      refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'refused', {
        issues: [
          {
            field: 'items[0].account',
            code: 'LINE_ACCOUNT_STOCK_ITEM',
            message: 'for the agent',
          },
        ],
      });
      await fillAndSave(p, '', '');
      t.equal(sent[0].items[0].account, car, 'sent');
      t.ok(
        /kept in stock/.test(textOf(p.root)) &&
          !/for the agent/.test(textOf(p.root)),
        'a refusal at the line, in words'
      );
    } finally {
      refuseWith = null;
      p.unmount();
    }
  }
  t.end();
});

test('issue 242 2: the page: a Vietnamese purchase only, after the supplier and the date, before the account', async (t) => {
  for (const [country, side, shown] of [
    ['Vietnam', 'purchase', true],
    ['Vietnam', 'sales', false],
    ['Singapore', 'purchase', false],
  ] as const) {
    asOwner('en', country);
    const p = await page(side);
    try {
      await settle(6);
      t.deepEqual(
        ['inv-vat-invoice', 'inv-series', 'inv-number'].map(
          (id) => p.byTest(id).length
        ),
        shown ? [1, 1, 1] : [0, 0, 0],
        `${country} ${side}: ${shown ? 'shown' : 'none'}`
      );
      if (!shown) continue;
      const order = allNodes(p.root)
        .map((n) => n.props['data-test'])
        .filter((id) =>
          [
            'inv-party',
            'inv-date',
            'inv-series',
            'inv-number',
            'inv-account',
          ].includes(String(id))
        );
      t.deepEqual(
        order,
        ['inv-party', 'inv-date', 'inv-series', 'inv-number', 'inv-account'],
        'in that order'
      );
      const help = p.byTest('inv-vat-invoice')[0];
      t.ok(
        textOf(help).includes('C26TAA') &&
          ['inv-series', 'inv-number'].every(
            (id) =>
              p.byTest(id)[0].props['aria-describedby'] ===
              'inv-vat-invoice-help'
          ),
        'with its help, read with both inputs'
      );
      // Product/UX S4: level from 640 px, a wrapped label or an error
      // under one field: labels, inputs and errors share the grid's rows.
      const cls = (n: TestNode | undefined) => String(n?.props.class ?? '');
      const row = (id: string) =>
        /sm:row-start-(\d)/.exec(cls(p.byTest(id)[0]))?.[1] ?? null;
      const labels = allNodes(p.byTest('inv-vat-invoice')[0]).filter(
        (n) => n.tag === 'label'
      );
      t.deepEqual(
        [
          row('inv-series'),
          row('inv-number'),
          labels.map((n) => /sm:row-start-1/.test(cls(n))),
          p
            .where('data-field', 'invoiceSeries')
            .concat(p.where('data-field', 'invoiceNumber'))
            .filter((n: TestNode) => n.tag === 'div')
            .map((n: TestNode) => cls(n)),
        ],
        ['2', '2', [true, true], ['contents', 'contents']],
        'both inputs on one row, both labels on the row above'
      );
    } finally {
      p.unmount();
    }
  }
  t.end();
});

test('issue 242 3: saved with them; one alone asked for the other; already in the books, at the number', async (t) => {
  asOwner('en', 'Vietnam');
  let p = await page('purchase');
  try {
    await settle(6);
    sent.length = 0;
    await fillAndSave(p, ' 1c26tkk ', '0000100');
    t.deepEqual(
      sent.map((b) => [b.invoiceSeries, b.invoiceNumber]),
      [['1c26tkk', '0000100']],
      'sent with the bill'
    );
  } finally {
    p.unmount();
  }

  p = await page('purchase');
  try {
    await settle(6);
    sent.length = 0;
    await fillAndSave(p, 'C26TKK', '');
    const field = p.where('data-field', 'invoiceNumber')[0];
    t.deepEqual(
      [
        sent.length,
        textOf(field).includes(translate('en', 'draft.issue.vatInvoicePair')),
      ],
      [0, true],
      'the series alone: nothing sent, the number asked for at it'
    );
  } finally {
    p.unmount();
  }

  p = await page('purchase');
  try {
    await settle(6);
    refuseWith = new ApiError(409, 'CONFLICT', 'server words', {
      field: 'invoiceNumber',
      document: 'PINV-1007',
    });
    await fillAndSave(p, 'C26TKK', '100');
    const field = p.where('data-field', 'invoiceNumber')[0];
    t.ok(
      textOf(field).includes(
        translate('en', 'draft.issue.vatInvoiceInBooks', {
          document: 'PINV-1007',
        })
      ) && !textOf(p.root).includes('server words'),
      `in the owner’s words, at the number: ${textOf(field)
        .replace(/\s+/g, ' ')
        .slice(0, 120)}`
    );
  } finally {
    refuseWith = null;
    p.unmount();
  }

  // Verifier S4: only that CONFLICT (at the number) is "in the books".
  p = await page('purchase');
  try {
    await settle(6);
    refuseWith = new ApiError(409, 'CONFLICT', 'server words', {
      field: 'name',
      document: 'PINV-1007',
    });
    await fillAndSave(p, 'C26TKK', '100');
    const field = p.where('data-field', 'invoiceNumber')[0];
    t.notOk(
      textOf(field).includes(
        translate('en', 'draft.issue.vatInvoiceInBooks', {
          document: 'PINV-1007',
        })
      ),
      'another 409 naming a document: not said as the VAT invoice in the books'
    );
  } finally {
    refuseWith = null;
    p.unmount();
  }
  t.end();
});

test('issue 242 4: the words in en, vi and pl', (t) => {
  const keys = [
    'draft.purchase.invoiceSeries',
    'draft.purchase.invoiceNumber',
    'draft.purchase.vatInvoiceHelp',
    'draft.issue.vatInvoicePair',
    'draft.issue.vatInvoiceInBooks',
  ];
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      keys.filter((k) => translate(lang, k) === k),
      [],
      `${lang}: all five`
    );
  t.ok(
    translate('vi', 'draft.issue.vatInvoiceInBooks', {
      document: 'PINV-1007',
    }).includes('PINV-1007'),
    'the bill in the books is named'
  );
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
