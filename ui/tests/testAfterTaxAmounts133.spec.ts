/**
 * Issue 133: the Amounts box of an invoice whose discount is after tax. The
 * totals take the discount off as it posts; the server says whether that is
 * without the tax in it or, on an invoice from before issue 122, all of it.
 * Made-up figures: 2 at 437,000, VAT 10%, 10% off after tax.
 */
import path from 'path';
import test from 'tape';
import { documentView } from '../src/lib/view';
import { renderSfc } from './sfc';
import en from '../src/locales/en';
import vi from '../src/locales/vi';
import pl from '../src/locales/pl';

type Doc = Record<string, unknown>;
const line = {
  item: 'Sample goods',
  quantity: '2',
  rate: '437000.00',
  amount: '874000.00',
  itemDiscountAmount: '0.00',
  itemDiscountPercent: '0',
};
const SALE: Doc = {
  schemaName: 'SalesInvoice',
  name: 'SINV-SYN-133',
  party: 'Sample Buyer',
  currency: 'VND',
  isReturn: false,
  discountAfterTax: true,
  discountAmount: '0.00',
  discountPercent: '10',
  items: [line],
  netTotal: '874000.00',
  taxes: [{ account: '33311', rate: '10', amount: '78660.00' }],
  grandTotal: '865260.00',
};
/** The same sale as posted before issue 122: the tax on the full price. */
const OLD: Doc = {
  ...SALE,
  taxes: [{ account: '33311', rate: '10', amount: '87400.00' }],
};
/** 50,000 off, and one of two back. */
const AMOUNT: Doc = {
  ...SALE,
  discountPercent: '0',
  discountAmount: '50000.00',
  taxes: [{ account: '33311', rate: '10', amount: '82855.00' }],
  grandTotal: '911400.00',
};
const NOTE: Doc = {
  ...AMOUNT,
  isReturn: true,
  discountAmount: '25000.00',
  items: [{ ...line, quantity: '-1', amount: '-437000.00' }],
  netTotal: '-437000.00',
  taxes: [{ account: '33311', rate: '10', amount: '-41427.00' }],
  grandTotal: '-455700.00',
};
const word = (way?: string, rest?: true) =>
  (way ? { tax: way, ...(rest ? { rest } : {}) } : undefined) as never;
const box = (c: Doc, way?: string, rest?: true) =>
  documentView(c as never, 'VND', 'en', word(way, rest)).amounts!;
const rows = (c: Doc, way?: string, rest?: true) =>
  box(c, way, rest).rows.map((r) => [
    r.key,
    r.amount === undefined ? r.percent : Number(r.amount),
    ...(r.params ? [r.params] : []),
  ]);

test('133: worked out: the discount without the tax in it', (t) => {
  t.deepEqual(rows(SALE, 'less'), [
    ['amounts.lines', 874000],
    ['amounts.discountAfterLessPercent', -87400, { percent: '10' }],
    ['amounts.beforeTax', 786600],
    ['amounts.tax', 78660],
    ['amounts.total', 865260],
  ]);
  t.deepEqual(rows(NOTE, 'less'), [
    ['amounts.lines', -437000],
    ['amounts.discountAfterLess', 22727, { amount: '25000.00' }],
    ['amounts.beforeTax', -414273],
    ['amounts.tax', -41427],
    ['amounts.total', -455700],
  ]);
  t.notOk(box(SALE, 'less').taxOnFull);
  t.end();
});

test('133: an invoice from before issue 122: all of the discount, and its tax is on the full price', (t) => {
  t.deepEqual(rows(OLD, 'full')[1], ['amounts.discountAfterFull', -96140]);
  t.equal(box(OLD, 'full').taxOnFull, true);
  const none = {
    ...AMOUNT,
    taxes: [],
    grandTotal: '824000.00',
  };
  t.deepEqual(rows(none, 'none')[1], ['amounts.discountAfterFull', -50000]);
  t.notOk(box(none, 'none').taxOnFull, 'no tax: nothing said of it');
  t.end();
});

test('133: discounts on the lines, or on both: one row for all of them', (t) => {
  const own = { ...line, itemDiscountPercent: '10' };
  const lines = { ...SALE, discountPercent: '0', items: [own] };
  t.equal(rows(lines, 'less')[1][0], 'amounts.discountsAfterLess');
  t.deepEqual(rows(lines, 'less')[1][1], -87400);
  const both = { ...SALE, items: [own] };
  t.equal(rows(both, 'less')[1][0], 'amounts.discountsAfterLess');
  t.end();
});

test('133: a note that takes the rest never shows the invoice’s terms as its own', (t) => {
  // Its field has the invoice's 50,000; it gives back what is left.
  const last = { ...NOTE, discountAmount: '50000.00' };
  t.deepEqual(rows(last, 'less', true)[1], [
    'amounts.discountsAfterLess',
    22727,
  ]);
  const old = {
    ...last,
    taxes: [{ account: '33311', rate: '10', amount: '-43700.00' }],
  };
  t.deepEqual(rows(old, 'full', true)[1], ['amounts.discountAfterFull', 25000]);
  t.equal(box(old, 'full', true).taxOnFull, true);
  const points = { ...last, returnedPointsValue: '100.00' };
  t.equal(box(points, 'less', true), null, 'with points: no box');
  t.end();
});

test('133: as entered, with no arithmetic and no alarm, when it can’t be told', (t) => {
  const cases: [string, Doc, string | undefined][] = [
    ['the server doesn’t say', SALE, undefined],
    ['a word it doesn’t know', SALE, 'other'],
    [
      'totals that take nothing off',
      { ...SALE, grandTotal: '952660.00' },
      'less',
    ],
    ['more than was entered', { ...AMOUNT, grandTotal: '900000.00' }, 'less'],
    ['not all of it, on an old one', AMOUNT, 'full'],
    ['points', { ...SALE, redeemLoyaltyPoints: true }, 'less'],
    ['a figure that can’t be read', { ...SALE, grandTotal: 'n/a' }, 'less'],
  ];
  for (const [what, c, way] of cases) {
    const a = box(c, way);
    t.deepEqual(
      [a.worked, a.unchecked, a.rows.length, a.rows[0].key],
      [false, false, 1, 'amounts.discountAfter'],
      what
    );
  }
  t.end();
});

test('133: the document page has the word in its own answer', (t) => {
  const page = {
    ...SALE,
    discountPercent: undefined,
    discountAmount: undefined,
    discount: { percent: '10', afterTax: true, applied: '96140.00' },
    afterTaxDiscount: { tax: 'less' },
  };
  t.equal(rows(page)[1][0], 'amounts.discountAfterLessPercent');
  t.end();
});

test('133: the words, in three languages, in the box', async (t) => {
  const file = path.resolve(__dirname, '../src/components/DocumentContent.vue');
  const show = (snapshot: Doc, way: string) =>
    renderSfc(file, {
      snapshot,
      afterTaxDiscount: word(way),
      onApproval: true,
    });
  const html = await show(NOTE, 'less');
  t.match(
    html,
    /Discount of [^<]*25[,.]000[^<]* after tax, less the tax in it/
  );
  t.notOk(/tax-on-full/.test(html));
  t.match(
    await show(OLD, 'full'),
    /The tax is on the price before this discount\./
  );
  for (const { messages } of [en, vi, pl]) {
    const words = messages as Record<string, string>;
    t.ok(words['amounts.discountAfterLess'].includes('{amount}'));
    t.ok(words['amounts.discountAfterLessPercent'].includes('{percent}%'));
  }
  t.end();
});
