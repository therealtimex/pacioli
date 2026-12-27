/**
 * Issue 319: what the approver reads about costs paid in advance, and what
 * "New purchase invoice" offers for them. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { fixedAssetHints, fixedAssetTax } from '../src/lib/lineAccount';
import { needsLooking } from '../src/lib/assets';
import type { AllocationsView } from '../src/lib/assets';
import { incomeAhead } from '../src/lib/revenueTax';
import { session } from '../src/lib/session';
import { REVENUE_TAX_Q4 } from '../gallery/sample/revenueTax';
import { renderSfc } from './sfc';

const file = path.resolve(
  __dirname,
  '../src/components/PaidInAdvanceNotice.vue'
);
const words = { en: 'It says so.', vi: 'Nói vậy.', pl: 'Tak mówi.' };
const month = {
  schedule: 'S1',
  amount: '1000000.00',
  source: { schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
  words: {
    en: 'It spreads PINV-1001.',
    vi: 'Từ PINV-1001.',
    pl: 'Z PINV-1001.',
  },
  sourceApproval: {
    approverId: 'Owner',
    decidedAt: '2026-01-06T03:00:00.000Z',
    requestReason: 'Insurance, <b>12</b> months',
    draftedBy: null as string | null,
  },
};
const said = async (
  props: Record<string, unknown>,
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return await renderSfc(file, props);
  } finally {
    session.lang = was;
  }
};

test('issue 319: a bill, in each language', async (t) => {
  const lines = [
    { account: '242', lines: [1], amount: '1', currency: 'VND', words },
  ];
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.ok((await said({ lines }, lang)).includes(words[lang]), lang);
  t.notOk((await said({ lines })).includes('paid-in-advance-month'));
  t.equal((await said({})).replace(/<!--.*?-->/g, ''), '', 'nothing to say');
});

test('issue 319: a month, the bill and whose words the reason is', async (t) => {
  const html = await said({ months: [month] });
  t.match(html, /PINV-1001/);
  t.match(html, /was approved by Owner/);
  t.match(html, /The agent’s reason then:/);
  t.ok(html.includes('&lt;b&gt;12&lt;/b&gt;'), 'the reason is text, no markup');
  t.doesNotMatch(html, /paid-in-advance-earlier/);
  const own = await said({
    months: [
      {
        ...month,
        sourceApproval: { ...month.sourceApproval, draftedBy: 'Lan' },
      },
    ],
  });
  t.match(own, /Lan’s reason then:/, 'a person’s request isn’t the agent’s');
  const other = { schemaName: 'PurchaseInvoice', name: 'PINV-2002' };
  const batch = await said({
    months: ['JV-1', 'JV-2', 'JV-3'].map((name, i) => ({
      ...month,
      schemaName: 'JournalEntry',
      name,
      ...(i === 1 ? { source: other } : {}),
    })),
  });
  const count = (s: string) => batch.split(s).length - 1;
  t.deepEqual(
    [count('paid-in-advance-month'), count('paid-in-advance-reason')],
    [3, 2],
    'every entry, and each bill’s approval once'
  );
  t.ok(
    ['JV-1', 'JV-2', 'JV-3', 'PINV-2002'].every((x) => batch.includes(x)),
    'each is named'
  );
  const earlier = await said({ months: [{ ...month, earlierYear: words }] });
  t.match(earlier, /paid-in-advance-earlier/);
});

test('issue 319: months booked for what is returned', async (t) => {
  const source = { schemaName: 'SalesInvoice', name: 'SINV-1001' };
  const text = 'S1: after SINV-1001 and SINV-1002.';
  const returned = [
    { schedule: 'S1', source, words: { ...words, en: text } },
    { schedule: 'S2', source, words },
  ];
  const html = await said({ returned });
  t.equal(html.split('paid-in-advance-returned').length - 1, 2, 'one each');
  t.match(html, /Months booked for what was returned/);
  t.match(html, /data-level="attention"/);
  t.equal(html.split('<router-link').length - 1, 1, 'the invoice is a link');
  const after = await said({
    returned: [{ ...returned[0], returns: ['SINV-1002'] }],
  });
  t.equal(
    after.split('<router-link').length - 1,
    2,
    'and the return, once posted'
  );
  const batch = await said({
    returned: [{ ...returned[1], schemaName: 'SalesInvoice', name: 'SINV-9' }],
  });
  t.match(batch, /SINV-9/, 'in a batch, which document');
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.ok((await said({ returned }, lang)).includes(words[lang]), lang);
});

test('issue 319: a linked entry’s schedule that goes on after a return', async (t) => {
  const source = { schemaName: 'SalesInvoice', name: 'SINV-1001' };
  const linked = {
    schedule: 'S1',
    source,
    entry: 'JV-7',
    words: { ...words, en: 'JV-7 moved income of SINV-1001.' },
  };
  const html = await said({ returned: [linked] });
  t.match(html, /What is returned is still being spread/);
  t.match(html, /data-level="attention"/);
  t.equal(html.split('<router-link').length - 1, 2, 'the entry is a link, too');
  const { entry: _, ...own } = linked;
  t.match(
    await said({ returned: [linked, own] }),
    /Months booked for what was returned/,
    'beside months of its own, their title'
  );
  for (const [lang, title] of [
    ['vi', 'Phần được trả lại vẫn đang được phân bổ'],
    ['pl', 'To, co zwrócono, jest nadal rozkładane'],
  ] as const)
    t.ok((await said({ returned: [linked] }, lang)).includes(title), lang);
});

test('issue 319: a line on such an account, on the form', (t) => {
  const [prepaid] = [['242 - Trả trước']];
  t.deepEqual(fixedAssetHints([], prepaid[0], prepaid), [
    { key: 'draft.lineAccount.prepaid' },
  ]);
  const taxes = ['VAT-10-IN', 'VAT-10-IN-TSCD'];
  const line = { account: prepaid[0], tax: 'VAT-10-IN' };
  t.equal(fixedAssetTax(line, taxes, prepaid), null, 'no fixed asset’s tax');
  t.equal(
    fixedAssetTax({ ...line, account: '2111' }, taxes, prepaid),
    taxes[1]
  );
  t.end();
});

test('issue 319: a bill without a schedule needs looking at', (t) => {
  const view = { billsWithoutSchedule: [] } as unknown as AllocationsView;
  t.notOk(needsLooking(view));
  view.billsWithoutSchedule = [{ name: 'PINV-1001', account: '242', words }];
  t.ok(needsLooking(view));
  t.end();
});

const AHEAD = {
  entry: 'JV-1001',
  words: [
    {
      en: 'It was on invoice SINV-1001.',
      vi: 'Trên hóa đơn SINV-1001.',
      pl: 'W fakturze SINV-1001.',
    },
  ],
  documents: [
    { schemaName: 'JournalEntry', name: 'JV-1001' },
    { schemaName: 'SalesInvoice', name: 'SINV-1001' },
  ],
};

test('issue 319: tax on revenue, the open question is beside the totals', async (t) => {
  const card = path.resolve(__dirname, '../src/components/RevenueTaxCard.vue');
  const Q4 = REVENUE_TAX_Q4.spans[0];
  const other = { line: null, year: null, revenue: '700000.00' };
  const draw = (toSort: unknown[]) =>
    renderSfc(card, { span: { ...Q4, tax: { ...Q4.tax!, toSort } } });
  const html = await draw([
    other,
    { ...other, revenue: '1000000.00', spread: AHEAD },
    {
      ...other,
      revenue: '500000.00',
      spread: { ...AHEAD, entry: 'JV-1002' },
    },
  ]);
  t.match(html, /1,500,000 of income paid ahead still needs a tax review/);
  t.ok(
    html.indexOf('revenue-tax-ahead') < html.indexOf('revenue-tax-table'),
    'before the table'
  );
  t.match(html, /id="income-ahead-JV-1001"/, 'where the button goes');
  t.match(html, /It was on invoice/);
  t.doesNotMatch(await draw([other]), /revenue-tax-ahead/);
});

test('issue 319: what is ahead, and going to it', (t) => {
  t.equal(incomeAhead([{ revenue: '1' }]), null);
  t.equal(
    incomeAhead([
      { revenue: '5' },
      { revenue: '1000000.00', spread: AHEAD },
      { revenue: '-400000.00', spread: AHEAD },
    ])?.amount,
    '600000'
  );
  t.end();
});
