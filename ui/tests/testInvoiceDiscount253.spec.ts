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
import { discounted, withDiscountWords } from '../src/lib/invoiceDiscount';
import type { DiscountForm } from '../src/lib/invoiceDiscount';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 253, on made-up data only, the API mocked: a discount on the whole
 * invoice, before tax, on the owner's New invoice page.
 * 1. The checks before saving, what it takes off, and what is sent.
 * 2. The page: a button; pressed, one field. On a sale anywhere, on a
 *    supplier's bill in Vietnam only.
 * 3. Discounts off, or a foreign contractor's bill: said when the button is
 *    pressed, before a number, with the lines as they were.
 * 4. The server's refusals at the field, in words.
 * 5. The words in en, vi and pl.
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
function asOwner(
  lang: Lang,
  country: string,
  discounts: boolean,
  currency = 'VND'
) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Paper Co (sample)',
      currency,
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: view(country, discounts, currency),
  });
}
const view = (country: string, enableDiscounting: boolean, currency = 'VND') =>
  ({
    companyName: 'Sample Paper Co (sample)',
    currency,
    currencyDecimals: currency === 'VND' ? 0 : 2,
    country,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    organizationType: 'tt133',
    settings: { enableDiscounting },
    accounts: [],
    taxTemplates: [{ name: 'VAT-8-IN' }, { name: 'VAT-10-IN' }],
  } as Any);

/** What the server knows, what it was asked, and what the next save does. */
const server = {
  company: null as Any,
  contractors: [] as string[],
  asked: [] as string[],
  sent: [] as Any[],
  refuseWith: null as ApiError | null,
};
async function onPage(
  side: 'sales' | 'purchase',
  use: (p: Awaited<ReturnType<typeof mountPage>>) => Promise<void>
) {
  Object.assign(server, { asked: [], sent: [], refuseWith: null });
  const p = await mountPage(path.join(pages, 'NewInvoice.vue'), {
    route: `/new/${side}-invoice`,
    props: { side },
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async (_tk: string, name: string) => {
            server.asked.push(name);
            if (name === 'company') return { company: server.company };
            if (name === 'foreign-contractors')
              return {
                foreignContractors: {
                  contractors: server.contractors.map((party) => ({ party })),
                },
              };
            return {};
          },
          createDraft: async (_tk: string, kind: string, body: Any) => {
            server.sent.push(body);
            if (server.refuseWith) throw server.refuseWith;
            return { kind, replayed: false, draft: { name: 'PINV-1001' } };
          },
        },
        token: () => TOKEN,
        handleError: (e: unknown) => String(e),
      },
    },
  });
  try {
    await settle(6);
    await use(p);
  } finally {
    server.refuseWith = null;
    p.unmount();
  }
}
type Page = Parameters<Parameters<typeof onPage>[1]>[0];
const call = async (n: TestNode | undefined, on: string, e: unknown) => {
  const h = n?.props[on];
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') await (f as (x: unknown) => unknown)(e);
  await settle(4);
};
const EVENT = { preventDefault() {}, stopImmediatePropagation() {} };
const press = (p: Page, id: string) => call(p.byTest(id)[0], 'onClick', EVENT);
const type = (p: Page, id: string, value: string, at = 0) =>
  call(p.byTest(id)[at], 'onInput', { target: { value } });
const pick = (p: Page, id: string, value: string, at = 0) =>
  call(p.byTest(id)[at], 'onChange', { target: { value } });
const save = (p: Page) =>
  call(
    allNodes(p.root).find((n) => n.tag === 'form'),
    'onSubmit',
    EVENT
  );
const shown = (p: Page, id: string) =>
  p.byTest(id).map((n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim());
async function fill(p: Page, party: string) {
  await type(p, 'inv-item', 'Sample paper (synthetic)');
  await type(p, 'inv-rate', '1000000');
  await type(p, 'inv-party', party);
}

test('issue 253: what it takes off, as the core works it out', (t) => {
  const off = (
    value: string,
    as: DiscountForm['as'],
    lines: string,
    decimals: number
  ) => discounted({ value, as }, lines, decimals);
  t.deepEqual(
    [
      off('5', 'percent', '1000000.00', 0),
      // 33.335 and 0.5: half up, to the currency's decimals
      off('33.335', 'percent', '100.00', 2),
      off('50', 'percent', '1.00', 0),
      off('12.5', 'percent', '1003.00', 0),
      off('50000', 'amount', '1000000.00', 0),
    ],
    [
      { off: '50000.00', left: '950000.00' },
      { off: '33.34', left: '66.66' },
      null,
      { off: '125.00', left: '878.00' },
      { off: '50000.00', left: '950000.00' },
    ]
  );
  t.deepEqual(
    [
      off('', 'percent', '100.00', 0),
      off('x', 'amount', '100.00', 0),
      off('-5', 'amount', '100.00', 0),
      off('100', 'amount', '100.00', 0),
      off('5', 'percent', '0.00', 0),
    ],
    [null, null, null, null, null],
    'nothing is said of what can’t be told'
  );
  t.end();
});

test('issue 253: said before saving, and sent only when there is one', (t) => {
  const form = (discount: DiscountForm | null, rate = '1000000') => {
    const f = newInvoiceForm('2026-07-03');
    f.party = 'Sample Seller (synthetic)';
    f.items[0] = { ...f.items[0], item: 'Paper', rate };
    return { ...f, discount };
  };
  const said = (value: string, as: DiscountForm['as'], decimals = 0) =>
    invoiceIssues(form({ value, as }), decimals).map(
      (i) => `${i.field} ${(i.key ?? '').replace('draft.', '')}`
    );
  t.deepEqual(invoiceIssues(form(null), 0), [], 'none: nothing');
  for (const good of ['5', '5,5', '5.1250', '99.9999', '0.0001'])
    t.deepEqual(said(good, 'percent'), [], `${good}%`);
  for (const bad of ['0', '100', '5.12345', '-5', 'five', '5,5,5', '.'])
    t.deepEqual(
      said(bad, 'percent'),
      ['discount discount.issue.percent'],
      `not ${bad}%`
    );
  t.deepEqual(
    [said(' ', 'percent'), said('', 'amount')],
    [['discount discount.issue.empty'], ['discount discount.issue.empty']]
  );
  t.deepEqual(
    [
      said('50000', 'amount'),
      said('50000.00', 'amount'),
      said('0.5', 'amount', 2),
      said('0.5', 'amount'),
      said('0.555', 'amount', 2),
      said('0', 'amount'),
      said('50.000,5', 'amount'),
      said('999999', 'amount'),
      said('1000000', 'amount'),
    ],
    [
      [],
      ['discount issue.amountWhole'],
      [],
      ['discount issue.amountWhole'],
      ['discount issue.amountDecimals'],
      ['discount discount.issue.amount'],
      ['discount issue.amountWhole'],
      [],
      ['discount discount.issue.tooLarge'],
    ]
  );
  const body = (d: DiscountForm | null, side: 'sales' | 'purchase') => {
    const b = invoiceBody(form(d), side, 'Lan', 'inv-key-0253', 0);
    return Object.keys(b)
      .filter((k) => /discount/i.test(k))
      .map((k) => `${k} ${String(b[k])}`);
  };
  t.deepEqual(
    [
      body(null, 'sales'),
      body({ value: ' 5 ', as: 'percent' }, 'sales'),
      body({ value: '50000', as: 'amount' }, 'purchase'),
    ],
    [[], ['discountPercent 5'], ['discountAmount 50000']]
  );
  t.end();
});

test('issue 253: the page: a button, then one field', async (t) => {
  for (const [country, side, offered] of [
    ['Vietnam', 'purchase', 1],
    ['Vietnam', 'sales', 1],
    ['Singapore', 'sales', 1],
    ['Singapore', 'purchase', 0],
    ['Poland', 'purchase', 0],
  ] as const) {
    asOwner('en', country, true);
    await onPage(side, async (p) => {
      t.deepEqual(
        [p.byTest('inv-discount-add').length, p.byTest('inv-discount').length],
        [offered, 0],
        `${country} ${side}`
      );
    });
  }

  asOwner('en', 'Vietnam', true);
  await onPage('purchase', async (p) => {
    await fill(p, 'Sample Seller (synthetic)');
    await press(p, 'inv-discount-add');
    t.equal(p.byTest('inv-discount-add').length, 0, 'the button gives way');
    t.deepEqual(shown(p, 'inv-discount-sums'), [], 'no sums before a number');
    t.equal(p.byTest('inv-subtotal').length, 0, 'one total, not two');
    t.ok(/Discount as/.test(shown(p, 'inv-discount')[0]), 'says what it is as');
    await save(p);
    t.equal(server.sent.length, 0, 'not sent empty');
    t.ok(/Give the discount, or remove it/.test(textOf(p.root)));
    await type(p, 'inv-discount-value', '5');
    t.notOk(/Give the discount, or remove it/.test(textOf(p.root)), 'answered');
    t.ok(
      /^Lines1,000,000Discount, 5%.50,000Before tax950,000$/.test(
        shown(p, 'inv-discount-sums')[0]
      ),
      'what it takes off'
    );
    await save(p);
    t.equal(server.sent[0]?.discountPercent, '5', 'sent');
  });

  await onPage('purchase', async (p) => {
    await fill(p, 'Sample Seller (synthetic)');
    await press(p, 'inv-discount-add');
    await pick(p, 'inv-discount-as', 'amount');
    await type(p, 'inv-discount-value', '1000000');
    await save(p);
    t.equal(server.sent.length, 0, 'as much as the lines: not sent');
    t.ok(
      /less than the lines before tax, 1,000,000\./.test(
        shown(p, 'inv-discount')[0]
      ),
      'names their total'
    );
    await press(p, 'inv-discount-remove');
    t.deepEqual(
      [p.byTest('inv-discount').length, p.byTest('inv-discount-add').length],
      [0, 1],
      'removed'
    );
    t.notOk(/less than the lines/.test(textOf(p.root)), 'and its words');
    await save(p);
    t.deepEqual(
      Object.keys(server.sent[0]).filter((k) => /discount/i.test(k)),
      [],
      'nothing of it sent'
    );
  });

  await onPage('purchase', async (p) => {
    await fill(p, 'Sample Seller (synthetic)');
    await press(p, 'inv-add');
    await type(p, 'inv-item', 'Sample pens (synthetic)', 1);
    await type(p, 'inv-rate', '20000', 1);
    await press(p, 'inv-discount-add');
    t.equal(p.byTest('inv-discount-rates').length, 0, 'one VAT rate');
    await pick(p, 'inv-tax', 'VAT-8-IN', 0);
    await pick(p, 'inv-tax', 'VAT-10-IN', 1);
    t.equal(p.byTest('inv-discount-rates').length, 1, 'two: compare the VAT');
  });
  t.end();
});

test('issue 253: where there can be none, it is said before a number', async (t) => {
  asOwner('en', 'Vietnam', false);
  server.company = view('Vietnam', false);
  await onPage('sales', async (p) => {
    await fill(p, 'Sample Buyer (synthetic)');
    await press(p, 'inv-discount-add');
    t.deepEqual(shown(p, 'inv-discount-why'), [
      'Discounts are off for this company. Ask your agent to switch them on before adding one.',
    ]);
    t.deepEqual(
      [p.byTest('inv-discount').length, p.byTest('inv-discount-add').length],
      [0, 1],
      'no field; the button stays'
    );
    t.equal(
      p.byTest('inv-rate')[0].props.value,
      '1000000',
      'the lines are as they were'
    );
    // The agent switches them on; the same button.
    server.company = view('Vietnam', true);
    await press(p, 'inv-discount-add');
    t.deepEqual(
      [p.byTest('inv-discount').length, p.byTest('inv-discount-why').length],
      [1, 0],
      'on now'
    );
  });

  asOwner('en', 'Vietnam', true);
  server.contractors = ['Sample Overseas Ltd (synthetic)'];
  await onPage('purchase', async (p) => {
    await fill(p, 'Sample Overseas Ltd (synthetic) ');
    await press(p, 'inv-discount-add');
    t.ok(
      /^Sample Overseas Ltd \(synthetic\) is a foreign contractor/.test(
        shown(p, 'inv-discount-why')[0]
      ),
      'a contractor'
    );
    t.equal(p.byTest('inv-discount').length, 0);
    await type(p, 'inv-party', 'Sample Seller (synthetic)');
    t.equal(p.byTest('inv-discount-why').length, 0, 'not of another one');
    await press(p, 'inv-discount-add');
    t.equal(p.byTest('inv-discount').length, 1);
  });
  await onPage('sales', async (p) => {
    await fill(p, 'Sample Overseas Ltd (synthetic)');
    await press(p, 'inv-discount-add');
    t.equal(p.byTest('inv-discount').length, 1, 'a sale to them can');
  });
  server.contractors = [];
  t.end();
});

test('issue 253: the server’s refusals, at the field and in words', async (t) => {
  asOwner('en', 'Vietnam', true);
  for (const [code, facts, words] of [
    ['DISCOUNTING_OFF', {}, /Discounts are off for this company/],
    ['DISCOUNT_ACCOUNT_MISSING', {}, /no account for discounts to post to/],
    ['DISCOUNT_CONTRACTOR_BILL', {}, /Sample Seller .* foreign contractor/],
    ['DISCOUNT_NEEDS_RECEIPT', {}, /needs their goods receipt first/],
    [
      'DISCOUNT_TOO_LARGE',
      { basis: '900000.00', discount: '950000.00' },
      /less than the lines before tax, 900,000\./,
    ],
  ] as const)
    await onPage('purchase', async (p) => {
      await fill(p, 'Sample Seller (synthetic)');
      await press(p, 'inv-discount-add');
      await type(p, 'inv-discount-value', '5');
      server.refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'refused', {
        issues: [
          {
            field: 'discountPercent',
            code,
            message: 'for the agent',
            params: facts,
          },
        ],
      });
      await save(p);
      t.equal(server.sent.length, 1);
      t.ok(words.test(shown(p, 'inv-discount')[0]), code);
      t.notOk(/for the agent/.test(textOf(p.root)), 'said once, in words');
      t.equal(p.byTest('inv-discount').length, 1, 'what was typed stays');
    });
  t.deepEqual(
    withDiscountWords(
      [
        { field: 'discountAmount', message: 'as the server says it' },
        { field: 'party', message: 'another' },
      ],
      ''
    ).map((i) => [i.field, i.message]),
    [
      ['discount', 'as the server says it'],
      ['party', 'another'],
    ],
    'one without words of ours keeps its own'
  );
  t.end();
});

test('issue 253: the words in en, vi and pl', (t) => {
  t.ok(
    translate('vi', 'draft.discount.purchase').startsWith(
      'Chiết khấu thương mại'
    ),
    'as a Vietnamese invoice says it'
  );
  for (const lang of ['en', 'vi', 'pl'] as const) {
    t.ok(
      translate(lang, 'draft.discount.contractor', { party: 'ZZ' }).includes(
        'ZZ'
      ),
      lang
    );
    t.ok(
      translate(lang, 'draft.discount.issue.tooLarge', {
        amount: '1.234',
      }).includes('1.234'),
      lang
    );
  }
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
