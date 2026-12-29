/**
 * Issue 245 round 2 (task dw2): the Amounts box on an invoice with a discount
 * off the whole invoice and on a payment with a write-off, as the approval,
 * batch, document page and own-draft panel show it (DocumentContent).
 *
 * Display only: the figures are read off the document's own signed totals
 * with exact scaled decimals, never recomputed from a percentage, and any
 * case that isn't exact falls back to the discount as entered with no
 * arithmetic (LEAD-OK-plan.md amendments 1-3). Synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { documentView, hasWriteOff } from '../src/lib/view';
import type { DocumentAmounts } from '../src/lib/view';
import { session } from '../src/lib/session';
import en from '../src/locales/en';
import vi from '../src/locales/vi';
import pl from '../src/locales/pl';
import { renderSfc } from './sfc';

type Doc = Record<string, unknown>;
const view = (c: Doc, currency = 'VND') =>
  documentView(c as never, currency, 'en');
const amounts = (c: Doc, currency = 'VND') =>
  view(c, currency).amounts as DocumentAmounts | null;
const fieldKeys = (c: Doc) => view(c).fields.map(([k]) => k);
/** Rows as [key, figure, total?] for short assertions. */
const rows = (a: DocumentAmounts | null) =>
  (a?.rows ?? []).map((r) => [
    r.key,
    r.amount ?? `${r.percent}%`,
    ...(r.params ? [r.params] : []),
    ...(r.total ? ['total'] : []),
  ]);

/** Product/UX's APR-0034: 100,000 of lines, 5,000 off before tax, VAT 10%. */
const SALE: Doc = {
  schemaName: 'SalesInvoice',
  name: 'SINV-SYN-245',
  party: 'Synthetic Buyer',
  date: '2026-12-15',
  account: 'Debtors',
  currency: 'VND',
  exchangeRate: '1',
  isReturn: false,
  discountAmount: '5000.00',
  discountPercent: '0',
  discountAfterTax: false,
  redeemLoyaltyPoints: false,
  items: [
    {
      item: 'Synthetic service',
      account: 'Sales',
      quantity: '1',
      rate: '100000.00',
      amount: '100000.00',
      tax: 'VAT-10',
      itemDiscountAmount: '0.00',
      itemDiscountPercent: '0',
    },
  ],
  taxes: [{ account: 'VAT out', rate: '10', amount: '9500.00' }],
  netTotal: '100000.00',
  grandTotal: '104500.00',
  baseGrandTotal: '104500.00',
};
const WORKED_SALE = [
  ['amounts.lines', '100000.00'],
  ['amounts.discountBefore', '-5000.00'],
  ['amounts.beforeTax', '95000.00'],
  ['amounts.tax', '9500.00'],
  ['amounts.total', '104500.00', 'total'],
];

test('245 r2: an invoice 5,000 off the whole invoice before tax, worked out from its signed totals', (t) => {
  const a = amounts(SALE);
  t.equal(a?.worked, true, 'worked out');
  t.deepEqual(rows(a), WORKED_SALE, 'lines, discount, before tax, tax, total');
  const keys = fieldKeys(SALE);
  t.notOk(keys.includes('field.netTotal'), 'Net total moved into the box');
  t.notOk(keys.includes('field.grandTotal'), 'Grand total moved into the box');
  const usd = {
    ...SALE,
    currency: 'USD',
    exchangeRate: '25000',
    baseGrandTotal: '2612500000.00',
  };
  t.ok(
    view(usd).fields.some(([k]) => k === 'field.baseGrandTotal'),
    'a foreign invoice keeps its company-currency total in the grid'
  );
  t.end();
});

test('245 r2: a percentage stays a percentage in the label; the amount is the totals', (t) => {
  const pct = { ...SALE, discountAmount: '0.00', discountPercent: '5' };
  const a = amounts(pct);
  t.equal(a?.worked, true);
  t.deepEqual(rows(a), [
    ['amounts.lines', '100000.00'],
    ['amounts.discountBeforePercent', '-5000.00', { percent: '5' }],
    ['amounts.beforeTax', '95000.00'],
    ['amounts.tax', '9500.00'],
    ['amounts.total', '104500.00', 'total'],
  ]);
  t.end();
});

test('245 r2: the document page payload (discount block, line discount objects) reads the same', (t) => {
  const page: Doc = {
    ...SALE,
    discountAmount: undefined,
    discountPercent: undefined,
    discountAfterTax: undefined,
    redeemLoyaltyPoints: undefined,
    discount: {
      percent: '5',
      afterTax: false,
      applied: '5000.00',
      account: 'Discounts',
    },
    items: [{ item: 'Synthetic service', amount: '100000.00' }],
  };
  t.deepEqual(rows(amounts(page)), [
    ['amounts.lines', '100000.00'],
    ['amounts.discountBeforePercent', '-5000.00', { percent: '5' }],
    ['amounts.beforeTax', '95000.00'],
    ['amounts.tax', '9500.00'],
    ['amounts.total', '104500.00', 'total'],
  ]);
  const byAmount = {
    ...page,
    discount: { amount: '5000.00', afterTax: false },
  };
  t.deepEqual(rows(amounts(byAmount)), WORKED_SALE, 'amount mode');
  t.end();
});

test('245 r2: a credit note keeps every row signed, so the column adds up as printed', (t) => {
  const note = {
    ...SALE,
    name: 'CN-SYN-245',
    isReturn: true,
    returnAgainst: 'SINV-SYN-245',
    netTotal: '-100000.00',
    taxes: [{ account: 'VAT out', rate: '10', amount: '-9500.00' }],
    grandTotal: '-104500.00',
    baseGrandTotal: '-104500.00',
  };
  t.deepEqual(rows(amounts(note)), [
    ['amounts.lines', '-100000.00'],
    ['amounts.discountBefore', '5000.00'],
    ['amounts.beforeTax', '-95000.00'],
    ['amounts.tax', '-9500.00'],
    ['amounts.total', '-104500.00', 'total'],
  ]);
  t.end();
});

/** 1,000.00 of lines, 3% off one line (30.00), VAT 23% (pl-shaped). */
const MIXED: Doc = {
  ...SALE,
  name: 'SINV-SYN-MIX',
  currency: 'PLN',
  items: [
    {
      item: 'Line A',
      amount: '1000.00',
      itemDiscountAmount: '0.00',
      itemDiscountPercent: '3',
    },
  ],
  netTotal: '1000.00',
  discountAmount: '50.00',
  taxes: [{ account: 'VAT', rate: '23', amount: '211.60' }],
  grandTotal: '1131.60',
  baseGrandTotal: '1131.60',
};

test('245 r2 amendment 1: lines and an amount off the whole invoice: split exactly, the whole-invoice discount named', (t) => {
  t.deepEqual(rows(amounts(MIXED, 'PLN')), [
    ['amounts.lines', '1000.00'],
    ['amounts.discountsLines', '-30.00'],
    ['amounts.discountBefore', '-50.00'],
    ['amounts.beforeTax', '920.00'],
    ['amounts.tax', '211.60'],
    ['amounts.total', '1131.60', 'total'],
  ]);
  t.end();
});

test('245 r2 amendment 1: lines and a percentage off the whole invoice: one row, the percentage in its label, never split', (t) => {
  const mixedPct = {
    ...MIXED,
    discountAmount: '0.00',
    discountPercent: '5',
    taxes: [{ account: 'VAT', rate: '23', amount: '211.95' }],
    grandTotal: '1133.45',
  };
  const a = amounts(mixedPct, 'PLN');
  t.deepEqual(rows(a), [
    ['amounts.lines', '1000.00'],
    ['amounts.discountsBothPercent', '-78.50', { percent: '5' }],
    ['amounts.beforeTax', '921.50'],
    ['amounts.tax', '211.95'],
    ['amounts.total', '1133.45', 'total'],
  ]);
  t.notOk(
    a?.rows.some((r) => r.key === 'amounts.discountBefore'),
    'no whole-invoice amount made up from the percentage'
  );
  t.end();
});

const asEntered = (a: DocumentAmounts | null) =>
  a !== null && a.worked === false;

test('245 r2: a split that is not exact falls back to as entered', (t) => {
  // The lines say they have a discount, but the totals carry only the
  // invoice's: no line part to show.
  const noLinePart = { ...MIXED, grandTotal: '1161.60' }; // D = 50.00
  t.ok(asEntered(amounts(noLinePart, 'PLN')), 'line part 0');
  // The totals carry less than the whole-invoice amount alone.
  const otherSign = { ...MIXED, grandTotal: '1171.60' }; // D = 40.00
  t.ok(asEntered(amounts(otherSign, 'PLN')), 'line part of the other sign');
  t.end();
});

test('245 r2: an amount the totals disagree with falls back to as entered; Net and Grand total stay', (t) => {
  const off = { ...SALE, grandTotal: '105500.00' }; // D = 4,000, A = 5,000
  const a = amounts(off);
  t.ok(asEntered(a), 'as entered');
  t.deepEqual(
    rows(a),
    [['amounts.discountBefore', '5000.00']],
    'the signed amount, no arithmetic'
  );
  const keys = fieldKeys(off);
  t.ok(
    keys.includes('field.netTotal') && keys.includes('field.grandTotal'),
    'fields kept'
  );
  t.end();
});

test('245 r2: totals carrying no discount (or one of the wrong sign) fall back to as entered', (t) => {
  const none = { ...SALE, grandTotal: '109500.00' }; // D = 0
  t.ok(asEntered(amounts(none)), 'D = 0');
  const wrong = { ...SALE, grandTotal: '110500.00' }; // D = -1,000
  t.ok(asEntered(amounts(wrong)), 'D below 0 on an invoice');
  t.end();
});

test('245 r2: after tax falls back to as entered, after-tax label', (t) => {
  const after = { ...SALE, discountAfterTax: true };
  t.deepEqual(rows(amounts(after)), [['amounts.discountAfter', '5000.00']]);
  t.ok(asEntered(amounts(after)));
  const pct = { ...after, discountAmount: '0', discountPercent: '5' };
  t.deepEqual(rows(amounts(pct)), [['amounts.discountAfter', '5%']]);
  const page = {
    ...SALE,
    discountAmount: undefined,
    discount: { percent: '5', afterTax: true },
  };
  t.deepEqual(rows(amounts(page)), [['amounts.discountAfter', '5%']], 'page');
  t.end();
});

test('245 r2 amendment 2: points in either direction, on either surface, fall back to as entered', (t) => {
  for (const [label, extra] of [
    ['redeemed (snapshot)', { redeemLoyaltyPoints: true, loyaltyPoints: '10' }],
    [
      'given back (snapshot)',
      { isReturn: true, returnedPointsValue: '100.00' },
    ],
    ['redeemed (page)', { loyaltyRedemption: { points: 10, value: '100.00' } }],
    ['given back (page)', { loyaltyReturned: { points: 10, value: '100.00' } }],
  ] as [string, Doc][]) {
    const a = amounts({ ...SALE, ...extra });
    t.ok(asEntered(a), label);
    t.equal(a?.fallback, 'points', `${label}: because of the points`);
    t.deepEqual(
      rows(a),
      [['amounts.discountBefore', '5000.00']],
      `${label}: no arithmetic`
    );
  }
  t.end();
});

test('245 r2 amendment 2: both an amount and a percentage set: both as entered, no arithmetic', (t) => {
  const both = { ...SALE, discountPercent: '5' };
  const a = amounts(both);
  t.ok(asEntered(a));
  t.deepEqual(rows(a), [
    ['amounts.discountBefore', '5000.00'],
    ['amounts.discountBefore', '5%'],
  ]);
  t.end();
});

test('245 r2 amendment 2: an unparseable or missing figure falls back to as entered', (t) => {
  for (const [label, extra] of [
    ['grand total text', { grandTotal: 'n/a' }],
    ['grand total missing', { grandTotal: undefined }],
    ['net total empty', { netTotal: '' }],
    ['a tax amount null', { taxes: [{ account: 'VAT out', amount: null }] }],
    ['finer than 12 places', { netTotal: '100000.0000000000001' }],
  ] as [string, Doc][]) {
    t.ok(asEntered(amounts({ ...SALE, ...extra })), label);
  }
  t.end();
});

test('245 r2 amendment 3: extra precision is kept exactly, never rounded', (t) => {
  const fine = {
    ...SALE,
    netTotal: '100.005',
    discountAmount: '5.001',
    taxes: [{ account: 'VAT out', amount: '9.5' }],
    grandTotal: '104.504',
  };
  t.deepEqual(rows(amounts(fine, 'USD')), [
    ['amounts.lines', '100.005'],
    ['amounts.discountBefore', '-5.001'],
    ['amounts.beforeTax', '95.004'],
    ['amounts.tax', '9.50'],
    ['amounts.total', '104.504', 'total'],
  ]);
  t.end();
});

test('245 r2: no box without any discount; the fields as before', (t) => {
  const plain = { ...SALE, discountAmount: '0.00', grandTotal: '109500.00' };
  t.equal(amounts(plain), null, 'no discount');
  t.deepEqual(
    fieldKeys(plain).filter(
      (k) => k === 'field.netTotal' || k === 'field.grandTotal'
    ),
    ['field.netTotal', 'field.grandTotal'],
    'Net and Grand total in the grid'
  );
  const page = {
    ...SALE,
    discountAmount: undefined,
    discountPercent: undefined,
  };
  t.equal(amounts(page), null, 'page without a discount block');
  t.end();
});

test('245 r2: the derived ledger lines, totals and partial note are unchanged by the box', (t) => {
  const v = view(SALE);
  t.equal(v.partial, 'partial.discount', 'partial note kept');
  t.deepEqual(
    v.lines.map((l) => [l.account, l.debit, l.credit]),
    [
      ['Debtors', '104500.00', '0.00'],
      ['Sales', '0.00', '100000.00'],
      ['VAT out', '0.00', '9500.00'],
    ],
    'lines as before'
  );
  t.end();
});

test('245 r2: a cancel request shows the box of the document it cancels', (t) => {
  const a = amounts({ action: 'cancel', document: SALE });
  t.deepEqual(rows(a), WORKED_SALE);
  t.end();
});

/** Product/UX's APR-0035: 110,000 settled, 1,000 written off. */
const RECEIPT: Doc = {
  schemaName: 'Payment',
  name: 'PAY-SYN-245',
  party: 'Synthetic Buyer',
  paymentType: 'Receive',
  date: '2026-12-16',
  account: 'Debtors',
  paymentAccount: 'Bank',
  paymentMethod: 'Bank',
  amount: '110000.00',
  writeoff: '1000.00',
  for: [
    {
      referenceType: 'SalesInvoice',
      referenceName: 'SINV-SYN-245',
      amount: '110000.00',
    },
  ],
  taxes: [],
};

test('245 r2: a receipt with a write-off: debt settled, written off, money received', (t) => {
  const a = amounts(RECEIPT);
  t.equal(a?.worked, true);
  t.deepEqual(rows(a), [
    ['amounts.settled', '110000.00'],
    ['amounts.writtenOff', '-1000.00'],
    ['amounts.received', '109000.00', 'total'],
  ]);
  const keys = fieldKeys(RECEIPT);
  t.notOk(keys.includes('field.amount'), 'Amount moved into the box');
  t.notOk(keys.includes('field.writeoff'), 'Write-off moved into the box');
  t.equal(view(RECEIPT).partial, 'partial.writeoff', 'partial note kept');
  t.end();
});

test('245 r2: money out mirrors it: money paid out', (t) => {
  const pay = {
    ...RECEIPT,
    paymentType: 'Pay',
    account: 'Bank',
    paymentAccount: 'Creditors',
  };
  t.deepEqual(rows(amounts(pay)), [
    ['amounts.settled', '110000.00'],
    ['amounts.writtenOff', '-1000.00'],
    ['amounts.paidOut', '109000.00', 'total'],
  ]);
  t.end();
});

test('245 r2: payment tax rows move tax, not money: not in the money row', (t) => {
  const taxed = {
    ...RECEIPT,
    taxes: [{ account: 'VAT out', amount: '500.00' }],
  };
  t.deepEqual(rows(amounts(taxed)).at(-1), [
    'amounts.received',
    '109000.00',
    'total',
  ]);
  t.end();
});

test('245 r2: a foreign payment: the same figures as its Amount, exact', (t) => {
  const usd = {
    ...RECEIPT,
    currency: 'USD',
    exchangeRate: '25000',
    amount: '110.005',
    writeoff: '1.5',
  };
  t.deepEqual(rows(amounts(usd)), [
    ['amounts.settled', '110.005'],
    ['amounts.writtenOff', '-1.50'],
    ['amounts.received', '108.505', 'total'],
  ]);
  t.end();
});

test('245 r2: a payment without a write-off, or an unreadable one: no box, fields as before', (t) => {
  for (const writeoff of ['0.00', undefined, null, 'n/a']) {
    const p = { ...RECEIPT, writeoff };
    t.equal(amounts(p), null, `writeoff ${String(writeoff)}`);
  }
  const plain = { ...RECEIPT, writeoff: '0.00' };
  t.ok(fieldKeys(plain).includes('field.amount'), 'Amount in the grid');
  t.ok(
    amounts({ ...RECEIPT, paymentType: 'Internal' }) === null,
    'unknown direction: no box'
  );
  t.end();
});

const KEYS = [
  'amounts.title',
  'amounts.lines',
  'amounts.discountBefore',
  'amounts.discountBeforePercent',
  'amounts.discountAfter',
  'amounts.discountsLines',
  'amounts.discountsBothPercent',
  'amounts.beforeTax',
  'amounts.tax',
  'amounts.total',
  'amounts.settled',
  'amounts.writtenOff',
  'amounts.received',
  'amounts.paidOut',
  'amounts.workedOut',
  'amounts.asEntered',
];

test('245 r2: every word in en, vi and pl; percent keys take {percent}', (t) => {
  for (const [lang, pack] of [
    ['en', en],
    ['vi', vi],
    ['pl', pl],
  ] as [string, { messages: Record<string, string> }][]) {
    for (const k of KEYS) {
      const s = pack.messages[k];
      t.ok(typeof s === 'string' && s.trim(), `${lang} ${k}`);
      if (k.endsWith('Percent'))
        t.ok(s.includes('{percent}'), `${lang} ${k} {percent}`);
    }
  }
  t.equal(en.messages['amounts.received'], 'Money received');
  t.equal(vi.messages['amounts.received'], 'Thực thu');
  t.equal(vi.messages['amounts.paidOut'], 'Thực chi');
  t.end();
});

const file = path.resolve(__dirname, '../src/components/DocumentContent.vue');
const text = async (
  snapshot: Doc,
  lang: typeof session.lang,
  currency = 'VND'
) => {
  const was = { lang: session.lang, company: session.company };
  session.lang = lang;
  session.company = { ...(session.company ?? {}), currency } as never;
  try {
    return (await renderSfc(file, { snapshot, lines: false }))
      .replace(/<!--[^]*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was.lang;
    session.company = was.company;
  }
};

test('245 r2: rendered, en: the box in order with its caption; Net total no longer in the grid', async (t) => {
  const s = await text(SALE, 'en');
  const order = [
    'Amounts',
    'Lines, before discount',
    '100,000',
    'Discount on the whole invoice, before tax',
    '−5,000',
    'Total before tax',
    '95,000',
    'Tax',
    '9,500',
    'Total',
    '104,500',
    'Worked out from this document',
  ];
  let at = -1;
  for (const w of order) {
    const next = s.indexOf(w, at + 1);
    t.ok(next > at, `"${w}" in order`);
    at = next;
  }
  t.notOk(s.includes('Net total:'), 'Net total not in the grid');
  t.end();
});

test('245 r2: rendered, vi and pl: a receipt and a payment out', async (t) => {
  const vi1 = await text(RECEIPT, 'vi');
  t.ok(
    /Số nợ được thanh toán.*110\.000.*Xóa nợ.*−1\.000.*Thực thu.*109\.000/.test(
      vi1
    ),
    vi1
  );
  const pl1 = await text({ ...RECEIPT, paymentType: 'Pay' }, 'pl');
  t.ok(/Faktycznie zapłacono/.test(pl1), pl1);
  const asIs = await text({ ...SALE, discountAfterTax: true }, 'en');
  t.ok(
    asIs.includes('Discount on the whole invoice, after tax') &&
      asIs.includes('The discount as entered on the document.') &&
      asIs.includes('Net total:'),
    'as entered: one row, caption, fields kept'
  );
  const none = await text(
    { ...SALE, discountAmount: '0', grandTotal: '109500.00' },
    'en'
  );
  t.notOk(none.includes('Amounts'), 'no box without a discount');
  t.end();
});

const card = path.resolve(
  __dirname,
  '../src/components/PaymentSettlesCard.vue'
);
const settle = (paymentPosted: boolean) => ({
  schemaName: 'SalesInvoice',
  name: 'SINV-SYN-245',
  party: 'Synthetic Buyer',
  date: '2026-12-15',
  grandTotal: '110000.00',
  currency: 'VND',
  status: 'Submitted',
  paymentPosted,
  outstandingNow: '110000.00',
  thisPayment: '110000.00',
  outstandingAfter: '0.00',
  overpayment: null,
});
const cardText = async (
  props: Record<string, unknown>,
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(card, props))
      .replace(/<!--[^]*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};

test('416: an approved payment of more than is owed says that it can’t post', async (t) => {
  const over = { ...settle(false), overpayment: '10000.00' };
  for (const [lang, owed, next] of [
    ['en', 'Pays 10,000 VND more than is owed', 'it can’t post. Have your'],
    ['vi', 'Trả nhiều hơn số nợ 10.000 VND', 'không ghi sổ được'],
    ['pl', 'Płaci o 10 000 VND więcej', 'nie da się jej zaksięgować'],
  ] as const) {
    const plain = (s: string) => s.replace(/\s/g, ' ');
    const said = plain(
      await cardText({ settles: [over], approved: true }, lang)
    );
    t.ok(said.includes(owed) && said.includes(next), said);
    const waiting = plain(await cardText({ settles: [over] }, lang));
    t.ok(waiting.includes(owed) && !waiting.includes(next), 'only when it is');
    const note = { ...over, isReturn: true };
    t.notOk(
      plain(await cardText({ settles: [note], approved: true }, lang)).includes(
        next
      ),
      'not for a refund'
    );
  }
  t.end();
});

test('245 r2 (Product/UX dw2-1 S2-1, lead amendment 4): "Settled" on the payment card only with a write-off', async (t) => {
  for (const posted of [false, true]) {
    const off = await cardText({ settles: [settle(posted)], writtenOff: true });
    t.ok(
      off.includes('Settled 110,000'),
      `write-off, posted ${posted}: ${off}`
    );
    t.notOk(off.includes('This payment'), 'not "This payment"');
    const plain = await cardText({ settles: [settle(posted)] });
    t.ok(plain.includes('This payment 110,000'), `no write-off: unchanged`);
    t.notOk(plain.includes('Settled'), 'no "Settled"');
  }
  t.ok(
    (
      await cardText({ settles: [settle(false)], writtenOff: true }, 'vi')
    ).includes('Số tất toán'),
    'vi'
  );
  t.ok(
    (
      await cardText({ settles: [settle(false)], writtenOff: true }, 'pl')
    ).includes('Rozliczono'),
    'pl'
  );
  t.end();
});

test('245 r2: hasWriteOff reads the signed write-off, receipt and money out alike', (t) => {
  t.equal(hasWriteOff(RECEIPT as never), true, 'receipt');
  t.equal(
    hasWriteOff({ ...RECEIPT, paymentType: 'Pay' } as never),
    true,
    'money out'
  );
  t.equal(
    hasWriteOff({ action: 'cancel', document: RECEIPT } as never),
    true,
    'a cancel request'
  );
  for (const writeoff of ['0.00', '', null, undefined, 'n/a'])
    t.equal(
      hasWriteOff({ ...RECEIPT, writeoff } as never),
      false,
      `writeoff ${String(writeoff)}`
    );
  t.equal(hasWriteOff(undefined), false, 'no snapshot');
  t.end();
});

test('245 r2 (Product/UX dw2-1 S2-3): unchecked only for both, unreadable and mismatch', (t) => {
  const cases: [string, Doc, string, boolean][] = [
    ['both', { ...SALE, discountPercent: '5' }, 'both', true],
    ['unreadable', { ...SALE, grandTotal: 'n/a' }, 'unreadable', true],
    ['mismatch', { ...SALE, grandTotal: '105500.00' }, 'mismatch', true],
    ['after tax', { ...SALE, discountAfterTax: true }, 'afterTax', false],
    ['points', { ...SALE, redeemLoyaltyPoints: true }, 'points', false],
  ];
  for (const [label, doc, fallback, unchecked] of cases) {
    const a = amounts(doc);
    t.equal(a?.fallback, fallback, `${label}: fallback`);
    t.equal(a?.unchecked, unchecked, `${label}: unchecked ${unchecked}`);
  }
  const worked = amounts(SALE);
  t.equal(worked?.fallback, null, 'worked: no fallback');
  t.equal(worked?.unchecked, false, 'worked: not unchecked');
  t.equal(amounts(RECEIPT)?.unchecked, false, 'payment: not unchecked');
  t.end();
});

test('245 r2 (Product/UX dw2-1 S2-3): the attention line points to signed rows only on an approval', async (t) => {
  const off = { ...SALE, grandTotal: '105500.00' };
  const render = async (props: Record<string, unknown>) => {
    const was = { lang: session.lang, company: session.company };
    session.lang = 'en';
    session.company = { ...(session.company ?? {}), currency: 'VND' } as never;
    try {
      return (await renderSfc(file, { snapshot: off, lines: false, ...props }))
        .replace(/<!--[^]*?-->/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ');
    } finally {
      session.lang = was.lang;
      session.company = was.company;
    }
  };
  const signed = await render({ onApproval: true });
  t.ok(
    signed.includes(en.messages['amounts.uncheckedSigned']),
    'approval: totals and signed ledger rows'
  );
  const draft = await render({});
  t.ok(draft.includes(en.messages['amounts.unchecked']), 'draft: totals');
  t.notOk(draft.includes('signed ledger rows'), 'draft: no signed rows');
  const calm = await render({ snapshot: { ...SALE, discountAfterTax: true } });
  t.notOk(calm.includes('can’t be checked'), 'after tax: no attention line');
  t.end();
});

test('245 r2 amendment 1, document page: line discounts beside the whole-invoice amount split the same', (t) => {
  const page: Doc = {
    ...MIXED,
    discountAmount: undefined,
    discountPercent: undefined,
    discountAfterTax: undefined,
    discount: { amount: '50.00', afterTax: false },
    items: [
      {
        item: 'Line A',
        amount: '1000.00',
        discount: { percent: 3 },
        discountedAmount: '970.00',
      },
    ],
  };
  t.deepEqual(rows(amounts(page, 'PLN')), [
    ['amounts.lines', '1000.00'],
    ['amounts.discountsLines', '-30.00'],
    ['amounts.discountBefore', '-50.00'],
    ['amounts.beforeTax', '920.00'],
    ['amounts.tax', '211.60'],
    ['amounts.total', '1131.60', 'total'],
  ]);
  t.end();
});

test('245 r2 amendment 2: an unreadable discount field is shown as written, unchecked', (t) => {
  for (const [extra, row] of [
    [{ discountAmount: 'n/a' }, ['amounts.discountBefore', 'n/a']],
    [
      { discountAmount: '0', discountPercent: 'five' },
      ['amounts.discountBefore', 'five%'],
    ],
  ] as [Doc, string[]][]) {
    const a = amounts({ ...SALE, ...extra });
    t.equal(a?.fallback, 'unreadable', JSON.stringify(extra));
    t.equal(a?.unchecked, true);
    t.deepEqual(rows(a), [row], 'as written, no arithmetic');
  }
  t.end();
});

test('245 r2: a percentage whose totals carry no discount is not worked out', (t) => {
  const pct = {
    ...SALE,
    discountAmount: '0',
    discountPercent: '5',
    grandTotal: '109500.00',
  };
  const a = amounts(pct);
  t.equal(a?.fallback, 'mismatch', 'D = 0: mismatch');
  t.deepEqual(rows(a), [['amounts.discountBefore', '5%']]);
  t.end();
});

/* ---- Task ac1 (#253): discounts on the lines alone ---- */

/**
 * As the core makes it (USD, tax 7.25%): 3 at 33.33 with 7.5% off (7.49925,
 * rounded to 7.50) and one at 9.99 with nothing off.
 */
const LINES: Doc = {
  ...SALE,
  name: 'SINV-SYN-253',
  currency: 'USD',
  discountAmount: '0.00',
  items: [
    {
      item: 'Beans (sample)',
      quantity: '3',
      rate: '33.33',
      amount: '99.99',
      itemDiscountAmount: '0.00',
      itemDiscountPercent: '7.5',
    },
    {
      item: 'Filters (sample)',
      quantity: '1',
      rate: '9.99',
      amount: '9.99',
      itemDiscountAmount: '0.00',
      itemDiscountPercent: '0',
    },
  ],
  taxes: [{ account: 'Tax', rate: '7.25', amount: '7.43' }],
  netTotal: '109.98',
  grandTotal: '109.91',
  baseGrandTotal: '109.91',
};
const LINES_WORKED = [
  ['amounts.lines', '109.98'],
  ['amounts.discountsLines', '-7.50'],
  ['amounts.beforeTax', '102.48'],
  ['amounts.tax', '7.43'],
  ['amounts.total', '109.91', 'total'],
];
/** The same as the document page's answer gives it. */
const LINES_PAGE: Doc = {
  ...LINES,
  discountAmount: undefined,
  discountPercent: undefined,
  discountAfterTax: undefined,
  items: [
    {
      item: 'Beans (sample)',
      quantity: 3,
      amount: '99.99',
      discount: { percent: 7.5 },
      discountedAmount: '92.49075',
    },
    { item: 'Filters (sample)', quantity: 1, amount: '9.99' },
  ],
};
const line = (o: Doc) => ({
  item: 'Beans (sample)',
  quantity: '2',
  rate: '50.00',
  amount: '100.00',
  itemDiscountAmount: '0.00',
  itemDiscountPercent: '0',
  ...o,
});

test('ac1 (issue 253): discounts on the lines alone get the box, from the invoice’s own figures, on an approval and on its page', (t) => {
  t.deepEqual(rows(amounts(LINES, 'USD')), LINES_WORKED, 'the approval');
  t.deepEqual(rows(amounts(LINES_PAGE, 'USD')), LINES_WORKED, 'the page');
  t.notOk(
    fieldKeys(LINES).some((k) =>
      ['field.netTotal', 'field.grandTotal'].includes(k)
    ),
    'Net and Grand total move into the box'
  );
  t.deepEqual(
    rows(amounts({ ...LINES, schemaName: 'PurchaseInvoice' }, 'USD')),
    LINES_WORKED,
    'a bill too'
  );
  const back = {
    ...LINES,
    isReturn: true,
    items: [
      line({
        quantity: '-2',
        amount: '-66.66',
        itemDiscountAmount: '1.11',
      }),
    ],
    taxes: [{ account: 'Tax', amount: '-4.67' }],
    netTotal: '-66.66',
    grandTotal: '-69.11',
  };
  t.deepEqual(
    rows(amounts(back, 'USD')),
    [
      ['amounts.lines', '-66.66'],
      ['amounts.discountsLines', '2.22'],
      ['amounts.beforeTax', '-64.44'],
      ['amounts.tax', '-4.67'],
      ['amounts.total', '-69.11', 'total'],
    ],
    'a credit note: 1.11 off each of the 2 that come back, signed'
  );
  t.end();
});

const TWO: Doc = { ...LINES, taxes: [], netTotal: '100.00' };
test('ac1 (issue 253): a line holding an amount and a percentage: right when the total takes one of them, never picked by the page', (t) => {
  const items = [
    line({ itemDiscountAmount: '3.00', itemDiscountPercent: '10' }),
  ];
  for (const [grandTotal, off] of [
    ['94.00', '-6.00'],
    ['90.00', '-10.00'],
  ])
    t.deepEqual(
      rows(amounts({ ...TWO, items, grandTotal }, 'USD'))[1],
      ['amounts.discountsLines', off],
      `the total takes ${off}`
    );
  const neither = amounts({ ...TWO, items, grandTotal: '92.00' }, 'USD');
  t.deepEqual(
    [neither?.fallback, neither?.unchecked, rows(neither)],
    [
      'both',
      true,
      [
        ['amounts.lineDiscountEach', '3.00', { item: 'Beans (sample)' }],
        ['amounts.lineDiscount', '10%', { item: 'Beans (sample)' }],
      ],
    ],
    'neither: both as entered, and said that it can’t be checked'
  );
  const many = Array.from({ length: 40 }, (_, i) =>
    line({
      itemDiscountAmount: `1.${String(i + 10)}`,
      itemDiscountPercent: '7',
    })
  );
  t.equal(
    amounts({ ...TWO, items: many, netTotal: '4000.00', grandTotal: '3.00' })
      ?.fallback,
    'both',
    'forty of them: not tried for ever'
  );
  t.end();
});

test('ac1 (issue 253): what can’t be checked is shown as entered; totals that take no discount give no box', (t) => {
  const pct = [line({ itemDiscountPercent: '10' })];
  const read = (o: Doc) => {
    const a = amounts({ ...TWO, items: pct, grandTotal: '90.00', ...o }, 'USD');
    return a && [a.worked, a.fallback, a.unchecked];
  };
  t.deepEqual(read({}), [true, null, false], '10% off 100.00 is 90.00');
  t.deepEqual(read({ grandTotal: '89.99' }), [true, null, false], 'a cent');
  t.deepEqual(read({ grandTotal: '89.98' }), [false, 'mismatch', true], 'two');
  t.deepEqual(
    read({ grandTotal: '110.00' }),
    [false, 'mismatch', true],
    'the totals add instead'
  );
  t.deepEqual(
    read({ currency: 'VND', grandTotal: '89.00' }),
    [true, null, false],
    'đồng: one đồng a line'
  );
  t.deepEqual(
    read({ discountAfterTax: true }),
    [false, 'afterTax', false],
    'after tax: expected, not marked'
  );
  t.equal(
    amounts({ ...LINES_PAGE, lineDiscountsAfterTax: true }, 'USD')?.fallback,
    'afterTax',
    'the page’s answer says it too'
  );
  t.deepEqual(
    read({ redeemLoyaltyPoints: true }),
    [false, 'points', false],
    'points: likewise'
  );
  for (const o of [
    { grandTotal: 'n/a' },
    { netTotal: '' },
    { taxes: [{ account: 'Tax', amount: null }] },
    { items: [line({ itemDiscountPercent: 'ten' })] },
    { items: [line({ itemDiscountAmount: '5.00', quantity: null })] },
  ])
    t.deepEqual(
      read(o),
      [false, 'unreadable', true],
      `unreadable: ${JSON.stringify(o)}`
    );
  t.equal(
    read({ grandTotal: '100.00' }),
    null,
    'discounting is off: no discount is given, so none is shown'
  );
  t.equal(read({ items: [line({})] }), null, 'no line has one');
  t.end();
});

const broken = (o: Doc, currency = 'USD') =>
  view(o, currency).lineDiscounts?.map(
    (l) => l && [l.percent, l.each, l.off, l.net]
  ) ?? null;
const cents = (v: unknown) => Math.round(Number(v) * 100);
/** Each line’s own figures add up to the box’s, to the unit. */
function addsUp(t: test.Test, o: Doc, name: string) {
  const v = view(o, 'USD');
  const items = o.items as Doc[];
  const sum = (f: (i: number) => unknown) =>
    items.reduce((x, _, i) => x + cents(f(i)), 0);
  const box = (k: string) =>
    cents(v.amounts?.rows.find((r) => r.key === k)?.amount ?? 0);
  const l = v.lineDiscounts ?? [];
  t.equal(
    sum((i) => l[i]?.off ?? 0),
    box('amounts.discountsLines'),
    `${name}: the discounts add up to the box’s`
  );
  t.equal(
    sum((i) => l[i]?.net ?? items[i].amount),
    box('amounts.beforeTax') - box('amounts.discountBefore'),
    `${name}: the lines after them add up to what they leave`
  );
}
/** Real documents’ figures, as the core made them (USD, tax 7.25%). */
const bill = (
  lines: [string, string, string, string][],
  netTotal: string,
  tax: string,
  grandTotal: string,
  o: Doc = {}
): Doc => ({
  ...LINES,
  items: lines.map(([quantity, amount, each, percent], i) => ({
    item: `Item ${i + 1} (sample)`,
    quantity,
    amount,
    itemDiscountAmount: each,
    itemDiscountPercent: percent,
  })),
  netTotal,
  taxes: [{ account: 'Tax', amount: tax }],
  grandTotal,
  ...o,
});

test('ac1 (issue 253, Product/UX S2): each discounted line says its discount and what it leaves, adding up to the box to the unit', (t) => {
  t.deepEqual(
    broken(LINES),
    [['7.5', null, '-7.50', '92.49'], null],
    'a percentage; the line without one says nothing'
  );
  t.deepEqual(broken(LINES_PAGE), broken(LINES), 'the page: the same');
  t.deepEqual(
    broken({ ...LINES, items: [...(LINES.items as Doc[])].reverse() }),
    [null, ['7.5', null, '-7.50', '92.49']],
    'on its own line, whichever comes first'
  );
  addsUp(t, LINES, 'a percentage');
  const amount = bill(
    [
      ['3', '99.99', '1.11', '0'],
      ['7', '69.93', '0.00', '3'],
    ],
    '169.92',
    '11.93',
    '176.42'
  );
  t.deepEqual(
    broken(amount),
    [
      [null, '1.11', '-3.33', '96.66'],
      ['3', null, '-2.10', '67.83'],
    ],
    'an amount off each unit, and a percentage'
  );
  addsUp(t, amount, 'an amount');
  // The price entered with its tax in it: 100.00, 49.99 and 10.00.
  const taxed = bill(
    [
      ['3', '93.24', '0.00', '10'],
      ['2', '66.66', '1.05', '0'],
      ['1', '9.32', '0.00', '0'],
    ],
    '169.22',
    '11.44',
    '169.24'
  );
  t.deepEqual(
    broken(taxed),
    [['10', null, '-9.32', '83.92'], [null, '1.05', '-2.10', '64.56'], null],
    'tax included in the price'
  );
  addsUp(t, taxed, 'tax included');
  const back = bill(
    [['-2', '-66.66', '0.00', '7.5']],
    '-66.66',
    '-4.47',
    '-66.13',
    { isReturn: true }
  );
  t.deepEqual(broken(back), [['7.5', null, '5.00', '-61.66']], 'signed');
  addsUp(t, back, 'a credit note');
  t.end();
});

test('ac1 (issue 253): lines discounted under a discount off the whole invoice say theirs too', (t) => {
  const whole = bill(
    [
      ['3', '99.99', '0.00', '7.5'],
      ['1', '50.00', '0.00', '0'],
    ],
    '149.99',
    '9.97',
    '147.46',
    { discountAmount: '5.00' }
  );
  t.deepEqual(broken(whole), [['7.5', null, '-7.50', '92.49'], null]);
  addsUp(t, whole, 'and an amount off it all');
  const percent = bill(
    [
      ['3', '99.99', '0.00', '7.5'],
      ['7', '69.93', '1.11', '0'],
      ['1', '50.00', '0.00', '0'],
    ],
    '219.92',
    '14.39',
    '212.90',
    { discountPercent: '3' }
  );
  t.deepEqual(
    broken(percent),
    [['7.5', null, '-7.50', '92.49'], [null, '1.11', '-7.77', '62.16'], null],
    '3% of the rest makes up the box’s one figure'
  );
  t.deepEqual(
    broken({ ...percent, taxes: [{ account: 'Tax', amount: '14.40' }] }),
    [['7.5', null, null, null], [null, '1.11', null, null], null],
    'a cent apart: only what was entered'
  );
  t.end();
});

test('ac1 (issue 253): a line’s figures are never worked out when they don’t add up', (t) => {
  const both = (grandTotal: string) =>
    broken({
      ...TWO,
      items: [line({ itemDiscountAmount: '3.00', itemDiscountPercent: '10' })],
      grandTotal,
    });
  t.deepEqual(both('94.00'), [[null, '3.00', '-6.00', '94.00']], 'the amount');
  t.deepEqual(both('90.00'), [['10', null, '-10.00', '90.00']], 'the percent');
  t.deepEqual(both('92.00'), [['10', '3.00', null, null]], 'neither: both');
  t.deepEqual(both('100.00'), null, 'discounting is off: nothing');
  // 3.00 each or 10%, on two alike: 16.00 either way round.
  const two = {
    ...TWO,
    netTotal: '200.00',
    items: [1, 2].map(() =>
      line({ itemDiscountAmount: '3.00', itemDiscountPercent: '10' })
    ),
    grandTotal: '184.00',
  };
  t.equal(view(two, 'USD').amounts?.worked, true, 'the box still adds up');
  t.deepEqual(
    broken(two),
    [
      ['10', '3.00', null, null],
      ['10', '3.00', null, null],
    ],
    'which line takes which isn’t known, so it isn’t said'
  );
  t.deepEqual(
    broken({ ...LINES, grandTotal: '109.92' }),
    [['7.5', null, null, null], null],
    'a cent apart: the box says its own sum, the line only what was entered'
  );
  t.deepEqual(
    broken({ ...LINES, discountAfterTax: true }),
    [['7.5', null, null, null], null],
    'after tax: as entered'
  );
  t.deepEqual(
    broken({ ...LINES, items: (LINES.items as Doc[]).slice(0, 1) }),
    [['7.5', null, null, null]],
    'the lines don’t make up the total before discount'
  );
  t.end();
});

test('ac1 (issue 253): the item table’s words, in every language', async (t) => {
  const doc = bill(
    [
      ['3', '99.99', '1.11', '0'],
      ['7', '69.93', '0.00', '3'],
    ],
    '169.92',
    '11.93',
    '176.42'
  );
  for (const [lang, want] of [
    [
      'en',
      [
        '99.99 Discount 1.11 off each unit: −3.33 After discount: 96.66',
        '69.93 Discount 3%: −2.10 After discount: 67.83',
      ],
    ],
    [
      'vi',
      [
        '99,99 Chiết khấu 1,11 trên mỗi đơn vị: −3,33 Sau chiết khấu: 96,66',
        '69,93 Chiết khấu 3%: −2,10 Sau chiết khấu: 67,83',
      ],
    ],
    [
      'pl',
      [
        '99,99 Rabat 1,11 na jednostkę: −3,33 Po rabacie: 96,66',
        '69,93 Rabat 3%: −2,10 Po rabacie: 67,83',
      ],
    ],
  ] as [typeof session.lang, string[]][]) {
    const said = await text(doc, lang, 'USD');
    for (const w of want) t.ok(said.includes(w), `${lang}: ${w}`);
  }
  t.end();
});

test('ac1 (issue 253): a line’s discount as entered, said in every language', async (t) => {
  const was = session.lang;
  const mixed = {
    ...TWO,
    grandTotal: '50.00',
    items: [
      line({ itemDiscountPercent: '7.5' }),
      line({ item: 'Filters (sample)', itemDiscountAmount: '1.10' }),
    ],
  };
  try {
    for (const [lang, want] of [
      [
        'en',
        [
          'Beans (sample): discount',
          '7.5%',
          'Filters (sample): discount on each unit',
          '1.10',
        ],
      ],
      [
        'vi',
        [
          'Beans (sample): chiết khấu',
          '7,5%',
          'Filters (sample): chiết khấu trên mỗi đơn vị',
          '1,10',
        ],
      ],
      [
        'pl',
        [
          'Beans (sample): rabat',
          '7,5%',
          'Filters (sample): rabat na jednostkę',
          '1,10',
        ],
      ],
    ] as [typeof session.lang, string[]][]) {
      session.lang = lang;
      const html = await renderSfc(
        path.resolve(__dirname, '../src/components/DocumentContent.vue'),
        { snapshot: { ...mixed, currency: 'USD' }, lines: false }
      );
      const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      t.ok(
        want.every((x) => text.includes(x)),
        `${lang}: ${text.slice(
          text.indexOf(want[0]),
          text.indexOf(want[0]) + 140
        )}`
      );
      t.notOk(/\{\w+\}/.test(text), `${lang}: every placeholder filled`);
    }
  } finally {
    session.lang = was;
  }
  t.end();
});
