import path from 'path';
import test from 'tape';
import {
  invoiceBody,
  invoiceIssues,
  invoiceSubtotal,
  journalBody,
  journalIssues,
  journalTotals,
  newInvoiceForm,
  newJournalForm,
} from '../src/lib/draftForm';
import { releaseBody, releaseIssues } from '../src/lib/restrictions';
import {
  PRICE_DECIMALS,
  priceReading,
  typedNumber,
  typedPercent,
} from '../src/lib/typedNumber';
import type { Reading } from '../src/lib/typedNumber';
import { mountSfc, renderSfc, settle, textOf } from './sfc';

const FILE = path.join(__dirname, '../src/components/TypedNumber.vue');
const PRICE = path.join(__dirname, '../src/components/TypedPrice.vue');

const NBSP = '\u00a0';
const THIN = '\u202f';
/** "=1234" read so; "group", "twoWays" … why it is asked for. */
const read = (text: string, decimals: number | Reading) => {
  const r = typedNumber(text, decimals);
  if (!r) return null;
  return 'value' in r
    ? `=${r.value}`
    : r.issue.key.replace(/^draft\.issue\.amount/, '');
};
const all = (
  t: test.Test,
  decimals: number | Reading,
  rows: Record<string, string | null>
) => {
  for (const [text, wanted] of Object.entries(rows))
    t.equal(
      read(text, decimals),
      wanted,
      `"${text}" with ${JSON.stringify(decimals)}`
    );
};

test('đồng: groups of three are thousands, whatever the mark', (t) => {
  all(t, 0, {
    '': null,
    '  ': null,
    '0': '=0',
    '500000': '=500000',
    ' 500000 ': '=500000',
    '500.000': '=500000',
    '500,000': '=500000',
    '500 000': '=500000',
    [`500${NBSP}000`]: '=500000',
    [`1${THIN}500${THIN}000`]: '=1500000',
    '1.000': '=1000',
    '12.345.678': '=12345678',
    '1,234,567,890': '=1234567890',
    '500.00': 'Whole',
    '1.5': 'Whole',
    '1,5': 'Whole',
    '0.500': 'Whole',
    '0500.000': 'Whole',
    '1234.567': 'Whole',
    '1.234.567,00': 'Whole',
    '1.234,567': 'Whole',
    '1.234,567.890': 'Format',
    '1.23.456': 'Format',
    '1..000': 'Format',
    '500.': 'Format',
    '.5': 'Format',
    '1 23 456': 'Format',
    '-500.000': 'Format',
    '5e5': 'Format',
    '500k': 'Format',
  });
  t.end();
});

test('two decimals: 1.234 is asked about', (t) => {
  all(t, 2, {
    '1000': '=1000',
    '971.35': '=971.35',
    '971,35': '=971.35',
    '1000.00': '=1000.00',
    '12.5': '=12.5',
    '1.234': 'Group',
    '1,234': 'Group',
    '500.000': 'Group',
    '1 234': '=1234',
    '1,234.50': '=1234.50',
    '1.234,50': '=1234.50',
    '1 234,5': '=1234.5',
    '1,234,567': '=1234567',
    '1.234.567,89': '=1234567.89',
    '0.500': 'Decimals',
    '971.355': 'Group',
    '1971.355': 'Decimals',
    '1.0000': 'Decimals',
    '1,234.567': 'Decimals',
    '1,234,56': 'Format',
  });
  t.end();
});

test('prices, quantities and three decimals: both readings are possible', (t) => {
  all(t, PRICE_DECIMALS, {
    '1.5': '=1.5',
    '1,5': '=1.5',
    '2': '=2',
    '0.125': '=0.125',
    '1.500': 'TwoWays',
    '1,500': 'TwoWays',
    '500.000': 'TwoWays',
    '1.500.000': '=1500000',
    '1 500': '=1500',
    '1.5000': '=1.5000',
    '1500.125': '=1500.125',
    '0.1234567': 'Decimals',
  });
  all(t, 3, { '1.234': 'TwoWays', '1.2340': '=1.234', '1234.5': '=1234.5' });
  t.deepEqual(
    ['33.335', '12,5', '5', '5,5,5', '-5', '1.000,5'].map(typedPercent),
    ['33.335', '12.5', '5', '', '', '']
  );
  // What the field says to type is then read as it says.
  for (const [text, decimals] of [
    ['1.500', PRICE_DECIMALS],
    ['12,125', PRICE_DECIMALS],
    ['1.234', 3],
    ['1.000', 3],
    ['1.234', 2],
  ] as const) {
    const r = typedNumber(text, decimals);
    const { whole, decimal } = (r && 'issue' in r && r.issue.params) || {};
    t.equal(read(String(whole), decimals), `=${text.replace(/\D/g, '')}`);
    if (decimals > 2)
      t.equal(
        Number(read(String(decimal), decimals)?.slice(1)),
        Number(text.replace(',', '.'))
      );
  }
  t.end();
});

test('a price: asked about, until a mark is said to mean something', (t) => {
  all(t, priceReading(), {
    '500.000': 'TwoWays',
    '1.500.000': '=1500000',
    '500.5': '=500.5',
  });
  all(t, priceReading({ '.': 'thousands' }), {
    '500.000': '=500000',
    '1,234': 'TwoWays',
    '500.5': '=500.5',
    '0.125': '=0.125',
    '1.234,567': '=1234.567',
    '1.500.000': '=1500000',
  });
  all(t, priceReading({ '.': 'decimal' }), {
    '500.000': '=500.000',
    '1.234': '=1.234',
    '1.234.567': '=1234567',
    '1 234': '=1234',
  });
  t.end();
});

test('what was read is what is checked, added up and sent', (t) => {
  const j = newJournalForm('2026-12-30');
  j.lines[0] = { ...j.lines[0], account: 'Cash', debit: '1.500.000' };
  j.lines[1] = { ...j.lines[1], account: 'Sales', credit: '1 500 000' };
  t.deepEqual(journalIssues(j, 0), []);
  t.equal(journalTotals(j.lines, 0).debit, '1500000.00');
  t.deepEqual(
    (journalBody(j, 'Lan', 'k', 0).lines as object[]).map((l) => ({
      ...{ debit: null, credit: null },
      ...l,
    })),
    [
      { account: 'Cash', debit: '1500000', credit: null },
      { account: 'Sales', debit: null, credit: '1500000' },
    ]
  );
  j.lines[0].debit = '1.500';
  t.deepEqual(
    journalIssues(j, 2).map((i) => `${i.field} ${i.key ?? ''}`),
    ['lines[0].debit draft.issue.amountGroup']
  );

  const f = newInvoiceForm('2026-12-30');
  f.party = 'Sample Café';
  f.items[0] = {
    ...f.items[0],
    ...{ item: 'Paper', quantity: '1,5', rate: '1.000.000' },
  };
  f.discount = { value: '50.000', as: 'amount' };
  t.deepEqual(invoiceIssues(f, 0), []);
  t.equal(invoiceSubtotal(f), '1500000.00');
  const sent = invoiceBody(f, 'sales', 'Lan', 'k', 0);
  const [line] = sent.items as { quantity: string; rate: string }[];
  t.deepEqual(
    [line.quantity, line.rate, sent.discountAmount],
    ['1.5', '1000000', '50000']
  );
  f.items[0].quantity = '1.500';
  f.items[0].rate = '500.000';
  f.discount = null;
  t.deepEqual(
    invoiceIssues(f, 0).map((i) => `${i.field} ${i.key ?? ''}`),
    [
      'items[0].quantity draft.issue.amountTwoWays',
      'items[0].rate draft.issue.priceTwoWays',
    ]
  );
  t.equal(invoiceSubtotal(f), '0.00', 'nothing is shown of a guess');
  f.items[0].quantity = '1';
  f.items[1] = { ...f.items[0], item: 'Ink', rate: '20.000' };
  const prices = (means: 'thousands' | 'decimal') => {
    f.priceMarks = { '.': means };
    t.deepEqual(invoiceIssues(f, 0), [], 'one answer for both lines');
    const { items } = invoiceBody(f, 'sales', 'Lan', 'k', 0);
    return (items as { rate: string }[]).map((l) => Number(l.rate));
  };
  t.deepEqual(prices('thousands'), [500000, 20000]);
  t.equal(invoiceSubtotal(f), '520000.00');
  t.deepEqual(prices('decimal'), [500, 20]);
  t.equal(newInvoiceForm('x').priceMarks, undefined, 'the next one asks');

  const r = {
    ...{ restriction: 'Grant', amount: '1,234.50' },
    ...{ date: '2026-12-30', remark: '' },
  };
  t.deepEqual(releaseIssues(r, '2000.00', 2), []);
  t.equal(releaseBody(r, 'Lan', 'k', 2).amount, '1234.50');
  t.equal(
    releaseIssues({ ...r, amount: '1,234' }, '2000.00', 2)[0].key,
    'draft.issue.amountGroup'
  );
  t.end();
});

test('the field says what it was read as', async (t) => {
  const said = async (
    text: string,
    decimals: number,
    currency: string | null
  ) =>
    (await renderSfc(FILE, { text, how: decimals, currency }))
      .replace(/<[^>]*>/g, '')
      .trim();
  t.equal(await said('500.000', 0, 'VND'), 'Read as 500,000 VND');
  t.equal(await said('500', 0, 'VND'), 'Read as 500 VND');
  t.equal(await said('1.234', 2, 'USD'), '', 'not yet known');
  t.equal(await said('', 0, 'VND'), '');
  t.equal(await said('2', PRICE_DECIMALS, null), '', 'a plain quantity');
  t.equal(await said('1,5', PRICE_DECIMALS, null), 'Read as 1.5');
  t.end();
});

test('the question at a price, its two answers, and the way back', async (t) => {
  const asked: unknown[] = [];
  const page = (marks: object, text = '500.000') =>
    mountSfc(PRICE, {
      ...{ text, marks, currency: 'VND', field: 'p' },
      onAnswer: (m: unknown) => asked.push(m),
    });
  const words = (p: ReturnType<typeof page>, id: string) => {
    const n = p.byTest(id);
    return n && textOf(n).trim();
  };
  const open = page({ ',': 'decimal' });
  t.deepEqual(
    [words(open, 'price-whole'), words(open, 'price-small')],
    ['500,000 VND', '500 VND']
  );
  t.equal(words(open, 'typed-read'), null, 'nothing is read yet');
  open.click('price-whole');
  open.click('price-small');
  await settle();
  t.deepEqual(asked.splice(0), [
    { ',': 'decimal', '.': 'thousands' },
    { ',': 'decimal', '.': 'decimal' },
  ]);
  const done = page({ '.': 'thousands' });
  t.equal(words(done, 'typed-read'), 'Read as 500,000 VND');
  t.equal(words(done, 'price-which'), null, 'not asked again');
  done.click('price-change');
  await settle();
  t.deepEqual(asked.splice(0), [{ '.': undefined }]);
  t.ok(page({ '.': 'thousands' }, '1,234').byTest('price-which'));
  const clear = page({}, '1.500.000');
  t.equal(words(clear, 'typed-read'), 'Read as 1,500,000 VND');
  t.equal(words(clear, 'price-change'), null, 'nothing was answered');
  t.end();
});
