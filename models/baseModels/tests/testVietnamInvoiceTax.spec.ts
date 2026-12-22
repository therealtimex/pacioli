/**
 * Spike 04 r2, lead decisions 2–4 and item 9: Vietnamese invoices.
 * - VAT per rate, rounded per rate; VAT as printed (stated), within one
 *   đồng per line; never recomputed on re-sync (a payment).
 * - Addendum: a stated VAT with a foreign basis (an invoice priced in EUR
 *   or JPY): the net and the VAT each within one đồng of the basis.
 * - An invoice-level discount before tax is spread into the lines' VAT base
 *   and netted into their account (#122; it was refused); line discounts
 *   reduce the line's account (no discount row).
 * - A credit note does not copy the e-invoice series and number, nor the
 *   stated VAT.
 * Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { CUSTOMER_RETURN_WORDS } from 'models/baseModels/Tax/wrongSide';
import { postingContentHash } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test, { Test } from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const AP = '331 - Phải trả cho người bán';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const OUT = '33311 - Thuế GTGT đầu ra';
const CASH = '1111 - Tiền Việt Nam';

type Row = Record<string, unknown>;
type Line = {
  item?: string;
  rate: number;
  quantity?: number;
  tax: string;
  itemDiscountPercent?: number;
};

function draft(
  kind: 'sales' | 'purchase',
  lines: Line[],
  extra: Row = {},
  day = '2026-03-10'
) {
  const sales = kind === 'sales';
  return fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? 'Khách hàng A' : 'Nhà cung cấp B',
      account: sales ? AR : AP,
      date: parseCalendarDate(day),
      ...extra,
      items: lines.map((l) => ({
        item: l.item ?? 'Dịch vụ',
        rate: fyo.pesa(l.rate),
        quantity: l.quantity ?? 1,
        tax: l.tax,
        itemDiscountPercent: l.itemDiscountPercent ?? 0,
      })),
    } as DocValueMap
  ) as Invoice;
}

async function submit(doc: Invoice) {
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

const taxes = (doc: Invoice) =>
  ((doc.taxes ?? []) as Doc[]).map((r) => [
    String(r.account).split(' - ')[0],
    Number(r.rate),
    (r.amount as Money).round(0),
    (r.statedAmount as Money | undefined)?.isZero()
      ? null
      : (r.statedAmount as Money | undefined)?.round(0) ?? null,
  ]);

async function ledger(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map(
      (r) =>
        `${String(r.account).split(' - ')[0]} ${fyo
          .pesa(r.debit as string)
          .sub(r.credit as string)
          .round(0)}`
    )
    .sort();
}

async function refused(t: Test, doc: Invoice, code: string, msg: string) {
  try {
    await doc.runFormulas();
    await doc.sync();
    t.fail(`${msg}: saved`);
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      code,
      `${msg}: ${code} (${String((error as Error).message).slice(0, 120)})`
    );
  }
}

test('setup', async (t) => {
  await setupVietnam(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách hàng A', role: 'Customer' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Nhà cung cấp B',
      role: 'Supplier',
    })
    .sync();
  for (const name of ['Dịch vụ', 'Phần mềm']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(1000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: SALES,
        expenseAccount: ADMIN,
      })
      .sync();
  }

  t.equal(fyo.singles.SystemSettings?.countryCode, 'vn');
});

test('3a: one tax row per rate, each rounded on its own', async (t) => {
  const inv = await submit(
    draft('sales', [
      { rate: 3703701, tax: 'VAT-10-OUT' },
      { item: 'Phần mềm', rate: 6999993, tax: 'VAT-8-OUT' },
    ])
  );
  t.deepEqual(
    taxes(inv),
    [
      ['33311', 10, '370370', null],
      ['33311', 8, '559999', null],
    ],
    '370,370.1 → 370,370 and 559,999.44 → 559,999 (one row: 930,370)'
  );
  t.deepEqual(
    await ledger(inv.name!),
    ['131 11634063', '33311 -930369', '5113 -10703694'],
    '33311 gets 930,369, as the e-invoice prints it'
  );
});

test('3b, 3c: VAT as printed, within one đồng per line', async (t) => {
  // 10% of 1,234,567 = 123,456.7 → 123,457; the e-invoice printed 123,456.
  const base = draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }]);
  await base.runFormulas();
  const computedHash = postingContentHash(base);

  const inv = draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
    taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(123456) }],
  });
  await inv.runFormulas();
  t.deepEqual(
    taxes(inv),
    [['33311', 10, '123456', '123456']],
    'the stated 123,456 is the row amount'
  );
  t.equal((inv.grandTotal as Money).round(0), '1358023', 'grand total uses it');
  t.notEqual(
    postingContentHash(inv),
    computedHash,
    'and the approval hash covers it'
  );
  await submit(inv);
  t.deepEqual(
    await ledger(inv.name!),
    ['131 1358023', '33311 -123456', '5113 -1234567'],
    'posted exactly'
  );

  // 3d: a payment re-syncs the invoice; the stated VAT stays.
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Khách hàng A',
    paymentType: 'Receive',
    date: parseCalendarDate('2026-03-15'),
    account: AR,
    paymentAccount: CASH,
    paymentMethod: 'Cash',
    amount: fyo.pesa(1358023),
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: inv.name,
        amount: fyo.pesa(1358023),
      },
    ],
  } as DocValueMap);
  await payment.sync();
  await payment.submit();
  const after = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, inv.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  t.equal(
    (after.outstandingAmount as Money).round(0),
    '0',
    'the payment was applied'
  );
  t.deepEqual(
    taxes(after),
    [['33311', 10, '123456', '123456']],
    'after the payment the stated VAT is unchanged'
  );
  t.deepEqual(
    await ledger(inv.name!),
    ['131 1358023', '33311 -123456', '5113 -1234567'],
    'and so is the ledger'
  );

  // On the VAT list, as posted.
  const list = await getVatInvoiceList(fyo, {
    fromDate: '2026-03-10',
    toDate: '2026-03-10',
    kind: 'sales',
  });
  t.deepEqual(
    list.rows
      .filter((r) => r.invoice === inv.name)
      .map((r) => [r.rate, r.net, r.vat]),
    [['10', '1234567', '123456']],
    'the VAT list shows 123,456'
  );
});

test('3b: refused out of bounds, or for a rate the invoice does not have', async (t) => {
  await refused(
    t,
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(123459) }],
    }),
    'STATED_VAT_OUT_OF_BOUNDS',
    '2 đồng off on one line'
  );
  await refused(
    t,
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      taxes: [{ account: OUT, rate: 5, statedAmount: fyo.pesa(61728) }],
    }),
    'STATED_VAT_NO_ROW',
    'a stated 5% row on a 10% invoice'
  );

  // Two lines at 10%: up to 2 đồng.
  const two = draft(
    'sales',
    [
      { rate: 1234567, tax: 'VAT-10-OUT' },
      { item: 'Phần mềm', rate: 1000005, tax: 'VAT-10-OUT' },
    ],
    { taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(223459) }] }
  );
  await submit(two);
  t.deepEqual(
    taxes(two),
    [['33311', 10, '223459', '223459']],
    'two lines: 223,457 computed, 223,459 stated (2 đồng) accepted'
  );
});

test('core-verify s04r2 R1, notes 1–2: fractions, 0% rows, duplicate rows', async (t) => {
  // R1: VND has no minor unit below the đồng.
  await refused(
    t,
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa('123456.5') }],
    }),
    'STATED_VAT_NOT_WHOLE_UNITS',
    '123,456.5 (within 1 of 123,457, but half a đồng)'
  );
  await refused(
    t,
    eurInvoice(22697, EUR({ statedAmount: fyo.pesa('2188.5') })),
    'STATED_VAT_NOT_WHOLE_UNITS',
    'with a foreign basis too: 2,188.5'
  );
  const whole = await submit(
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(123456) }],
    })
  );
  t.deepEqual(
    taxes(whole),
    [['33311', 10, '123456', '123456']],
    '123,456 still accepted'
  );

  // Note 1: a 0% row has no VAT to round.
  await refused(
    t,
    draft('sales', [{ rate: 1000000, tax: 'VAT-0-OUT' }], {
      taxes: [{ account: OUT, rate: 0, statedAmount: fyo.pesa(1) }],
    }),
    'STATED_VAT_OUT_OF_BOUNDS',
    'a stated 1 đồng on a 0% row'
  );

  // Note 2: two rows for one account and rate.
  await refused(
    t,
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      taxes: [
        { account: OUT, rate: 10, statedAmount: fyo.pesa(123456) },
        { account: OUT, rate: 10, statedAmount: fyo.pesa(123458) },
      ],
    }),
    'STATED_VAT_DUPLICATE_ROW',
    'two stated rows at 10%'
  );
});

test('9: a credit note has its own series and number, and no stated VAT', async (t) => {
  const inv = await submit(
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      invoiceSeries: '1C26TMT',
      invoiceNumber: '00000042',
      taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(123456) }],
    })
  );
  const ret = withReturnReason(await inv.getReturnDoc())!;
  t.notOk(ret.invoiceSeries, 'no series copied');
  t.notOk(ret.invoiceNumber, 'no number copied');
  ret.date = parseCalendarDate('2026-03-20');
  await submit(ret);
  t.deepEqual(
    taxes(ret),
    [['33311', 10, '-123456', null]],
    'the full return takes back exactly the stated VAT'
  );
  const both = [...(await ledger(inv.name!)), ...(await ledger(ret.name!))];
  const net = (code: string) =>
    both
      .filter((r) => r.startsWith(`${code} `))
      .reduce((a, r) => a.add(r.split(' ')[1]), fyo.pesa(0))
      .round(0);
  t.deepEqual(
    [net('131'), net('33311'), net('5113')],
    ['0', '0', '0'],
    'invoice and credit note net to 0'
  );
});

test('2 (#122): an invoice-level discount before tax is spread into the VAT base and the lines', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ enableDiscounting: true });
  const sale = await submit(
    draft(
      'sales',
      [
        { rate: 1000000, tax: 'VAT-10-OUT' },
        { item: 'Phần mềm', rate: 3000000, tax: 'VAT-8-OUT' },
      ],
      { discountPercent: 10 }
    )
  );
  t.deepEqual(
    taxes(sale),
    [
      ['33311', 10, '90000', null],
      ['33311', 8, '216000', null],
    ],
    '10% off the invoice: VAT on 900,000 at 10% and 2,700,000 at 8%'
  );
  t.deepEqual(
    await ledger(sale.name!),
    ['131 3906000', '33311 -306000', '5113 -3600000'],
    'the shares are netted into 5113, as line discounts are: no discount row'
  );

  const amount = await submit(
    draft('sales', [{ rate: 1000000, tax: 'VAT-10-OUT' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(50000),
    })
  );
  t.deepEqual(
    await ledger(amount.name!),
    ['131 1045000', '33311 -95000', '5113 -950000'],
    '50,000 off the invoice: VAT on 950,000'
  );
});

test('4: line discounts reduce the line account; no discount account needed', async (t) => {
  t.notOk(
    fyo.singles.AccountingSettings?.discountAccount,
    'the pack sets no discount account'
  );
  const sale = await submit(
    draft('sales', [
      { rate: 1000000, tax: 'VAT-10-OUT', itemDiscountPercent: 10 },
      { item: 'Phần mềm', rate: 3000000, tax: 'VAT-8-OUT' },
    ])
  );
  t.deepEqual(
    await ledger(sale.name!),
    ['131 4230000', '33311 -330000', '5113 -3900000'],
    'sales: 5113 gets 900,000 + 3,000,000; VAT on 900,000 at 10% and 3,000,000 at 8%'
  );
  const purchase = await submit(
    draft('purchase', [
      { rate: 2000000, tax: 'VAT-10-IN', itemDiscountPercent: 5 },
    ])
  );
  t.deepEqual(
    await ledger(purchase.name!),
    ['1331 190000', '331 -2090000', '6422 1900000'],
    'purchases: 6422 gets 1,900,000 (5% off 2,000,000)'
  );
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ enableDiscounting: false });
});

// Addendum to 3b: a VND invoice priced in EUR. Synthetic figures: 0.83 EUR
// at 27,345.5 VND/EUR. Net round(22,696.765) = 22,697. The supplier's VAT
// is 10% of 0.83 = 0.083 → 0.08 EUR → 2,187.64 → 2,188 đồng, far from the
// 2,270 that 10% of the VND net gives.
const IN = '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ';
const EUR = (over: Row = {}) => ({
  account: IN,
  rate: 10,
  statedAmount: fyo.pesa(2188),
  foreignNet: 0.83,
  foreignCurrency: 'EUR',
  foreignExchangeRate: 27345.5,
  ...over,
});
const eurInvoice = (net: number, tax: Row) =>
  draft('purchase', [{ rate: net, tax: 'VAT-10-IN' }], { taxes: [tax] });

test('3b addendum: stated VAT with a foreign basis', async (t) => {
  await refused(
    t,
    eurInvoice(22697, {
      account: IN,
      rate: 10,
      statedAmount: fyo.pesa(2188),
    }),
    'STATED_VAT_OUT_OF_BOUNDS',
    'without a basis the VND bound applies: 2,188 vs 2,270'
  );

  const other = eurInvoice(22697, EUR({ foreignExchangeRate: 27345.4 }));
  await other.runFormulas();
  const inv = eurInvoice(22697, EUR());
  await inv.runFormulas();
  t.deepEqual(
    taxes(inv),
    [['1331', 10, '2188', '2188']],
    'with the basis, the stated 2,188 is the row amount'
  );
  t.notEqual(
    postingContentHash(inv),
    postingContentHash(other),
    'the approval hash covers the basis (27,345.5 vs 27,345.4, both in bounds)'
  );
  await submit(inv);
  t.deepEqual(
    await ledger(inv.name!),
    ['1331 2188', '331 -24885', '6422 22697'],
    'posted exactly, in VND'
  );
  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    inv.name!,
    { skipDocumentCache: true }
  )) as Invoice;
  const row = (stored.taxes as Doc[])[0];
  t.deepEqual(
    [row.foreignNet, row.foreignCurrency, row.foreignExchangeRate],
    [0.83, 'EUR', 27345.5],
    'the basis is stored on the invoice'
  );

  // A payment re-syncs the invoice; the stated VAT and basis stay.
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Nhà cung cấp B',
    paymentType: 'Pay',
    date: parseCalendarDate('2026-03-15'),
    account: CASH,
    paymentAccount: AP,
    paymentMethod: 'Cash',
    amount: fyo.pesa(24885),
    for: [
      {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: inv.name,
        amount: fyo.pesa(24885),
      },
    ],
  } as DocValueMap);
  await payment.sync();
  await payment.submit();
  const after = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    inv.name!,
    { skipDocumentCache: true }
  )) as Invoice;
  t.deepEqual(
    [taxes(after), (after.taxes as Doc[])[0].foreignExchangeRate],
    [[['1331', 10, '2188', '2188']], 27345.5],
    'after the payment the stated VAT and basis are unchanged'
  );

  const list = await getVatInvoiceList(fyo, {
    fromDate: '2026-03-10',
    toDate: '2026-03-10',
    kind: 'purchase',
  });
  t.deepEqual(
    list.rows
      .filter((r) => r.invoice === inv.name)
      .map((r) => [r.rate, r.net, r.vat, r.foreignBasis]),
    [
      [
        '10',
        '22697',
        '2188',
        { currency: 'EUR', foreignNet: '0.83', exchangeRate: '27345.5' },
      ],
    ],
    'the VAT list shows 2,188 and its basis'
  );
  t.notOk(
    list.rows.some((r) => r.invoice !== inv.name && r.foreignBasis),
    'rows without a basis have none'
  );
});

test('3b addendum: each bound, just inside and just outside', async (t) => {
  // VAT: 2,188 ± 1.
  for (const vat of [2187, 2189]) {
    const ok = await submit(
      eurInvoice(22697, EUR({ statedAmount: fyo.pesa(vat) }))
    );
    t.deepEqual(
      taxes(ok),
      [['1331', 10, String(vat), String(vat)]],
      `VAT ${vat} accepted`
    );
  }
  for (const vat of [2186, 2190]) {
    await refused(
      t,
      eurInvoice(22697, EUR({ statedAmount: fyo.pesa(vat) })),
      'STATED_VAT_OUT_OF_BOUNDS',
      `VAT ${vat} (2 off)`
    );
  }

  // Net: 22,697 ± 1.
  for (const net of [22696, 22698]) {
    const ok = await submit(eurInvoice(net, EUR()));
    t.deepEqual(
      taxes(ok),
      [['1331', 10, '2188', '2188']],
      `net ${net} accepted`
    );
  }
  for (const net of [22695, 22699]) {
    await refused(
      t,
      eurInvoice(net, EUR()),
      'STATED_VAT_NET_OUT_OF_BOUNDS',
      `net ${net} (2 off)`
    );
  }

  // The currency's minor unit: JPY has none. 10% of 1,234 JPY = 123.4 →
  // 123 JPY at 172.6 = 21,229.8 → 21,230 đồng; net 1,234 × 172.6 = 212,988.4
  // → 212,988.
  const jpy = await submit(
    eurInvoice(
      212988,
      EUR({
        statedAmount: fyo.pesa(21230),
        foreignNet: 1234,
        foreignCurrency: 'JPY',
        foreignExchangeRate: 172.6,
      })
    )
  );
  t.deepEqual(
    taxes(jpy),
    [['1331', 10, '21230', '21230']],
    'JPY: VAT rounded to whole yen first'
  );
});

test('3b addendum: an incomplete or wrong basis is refused', async (t) => {
  await refused(
    t,
    eurInvoice(22697, EUR({ foreignCurrency: undefined })),
    'STATED_VAT_BASIS_INVALID',
    'no currency'
  );
  await refused(
    t,
    eurInvoice(22697, EUR({ foreignExchangeRate: undefined })),
    'STATED_VAT_BASIS_INVALID',
    'no rate'
  );
  await refused(
    t,
    eurInvoice(22697, EUR({ statedAmount: undefined })),
    'STATED_VAT_BASIS_INVALID',
    'a basis without a stated amount'
  );
  await refused(
    t,
    eurInvoice(22697, EUR({ foreignCurrency: 'VND' })),
    'STATED_VAT_BASIS_INVALID',
    'the company currency as the basis'
  );
});

test('3b addendum: a credit note does not copy the basis', async (t) => {
  const inv = await submit(eurInvoice(22697, EUR()));
  const ret = withReturnReason(await inv.getReturnDoc())!;
  ret.date = parseCalendarDate('2026-03-20');
  await ret.runFormulas();
  const row = (ret.taxes as Doc[])[0];
  t.deepEqual(
    [
      row.foreignNet || null,
      row.foreignCurrency || null,
      row.foreignExchangeRate || null,
    ],
    [null, null, null],
    'no basis on the credit note'
  );
  await submit(ret);
  t.deepEqual(
    taxes(ret),
    [['1331', 10, '-2188', null]],
    'the full return takes back exactly the stated VAT'
  );

  // A full credit note with its own printed VAT and basis (positive, as
  // printed): kept on the row; it must be exactly what the return takes back.
  const inv2 = await submit(eurInvoice(22697, EUR()));
  const off = withReturnReason(await inv2.getReturnDoc())!;
  off.date = parseCalendarDate('2026-03-21');
  await off.set('taxes', [EUR({ statedAmount: fyo.pesa(2187) })]);
  await refused(
    t,
    off,
    'STATED_VAT_OUT_OF_BOUNDS',
    'a full return stating 2,187 of the remaining 2,188'
  );

  const own = withReturnReason(await inv2.getReturnDoc())!;
  own.date = parseCalendarDate('2026-03-21');
  await own.set('taxes', [EUR()]);
  await submit(own);
  const ownRow = (own.taxes as Doc[])[0];
  t.deepEqual(
    [
      taxes(own),
      [ownRow.foreignNet, ownRow.foreignCurrency, ownRow.foreignExchangeRate],
      await ledger(own.name!),
    ],
    [
      [['1331', 10, '-2188', '2188']],
      [0.83, 'EUR', 27345.5],
      ['1331 -2188', '331 24885', '6422 -22697'],
    ],
    'a full return stating the remaining 2,188: kept with its basis, posts −2,188'
  );
});

// core2 r179 (the bookkeeper's v0.4.16 check; Product/UX words-core2-r179):
// each side's VAT template only.
const wrongSide = async (doc: Invoice) => {
  try {
    await doc.runFormulas();
    await doc.sync();
  } catch (error) {
    return [
      (error as { code?: string }).code,
      String((error as Error).message),
    ];
  }
  return ['saved', ''];
};

test('r179: a sales line on a purchase template, and the reverse, refused in words', async (t) => {
  t.deepEqual(
    await wrongSide(
      draft('sales', [
        { rate: 1000000, tax: 'VAT-10-OUT' },
        { rate: 1000000, tax: 'VAT-10-IN' },
      ])
    ),
    [
      'VAT_TEMPLATE_WRONG_SIDE',
      "Line 2's tax is VAT-10-IN, the purchase template (input VAT, 1331). A sales invoice takes VAT-10-OUT.",
    ]
  );
  t.deepEqual(
    await wrongSide(draft('purchase', [{ rate: 1000000, tax: 'VAT-8-OUT' }])),
    [
      'VAT_TEMPLATE_WRONG_SIDE',
      `Line 1's tax is VAT-8-OUT, the sales template (output VAT, 33311). A purchase invoice takes VAT-8-IN. ${CUSTOMER_RETURN_WORDS}`,
    ]
  );
  t.deepEqual(
    await wrongSide(draft('sales', [{ rate: 1000000, tax: 'VAT-KCT-IN' }])),
    [
      'VAT_TEMPLATE_WRONG_SIDE',
      "Line 1's tax is VAT-KCT-IN, the purchase template. A sales invoice takes VAT-KCT-OUT.",
    ],
    'KCT posts no VAT: no account in the sentence'
  );
  const [ok] = await wrongSide(
    draft('sales', [{ rate: 1000000, tax: 'VAT-KKKNT-OUT' }])
  );
  t.equal(ok, 'saved', 'its own side saves');
});

test('cleanup', async () => {
  await fyo.close();
});
