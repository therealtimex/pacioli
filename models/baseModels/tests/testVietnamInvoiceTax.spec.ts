/**
 * Spike 04 r2, lead decisions 2–4 and item 9: Vietnamese invoices.
 * - VAT per rate, rounded per rate; VAT as printed (stated), within one
 *   đồng per line; never recomputed on re-sync (a payment).
 * - An invoice-level discount before tax is refused; line discounts reduce
 *   the line's account (no discount row).
 * - A credit note does not copy the e-invoice series and number, nor the
 *   stated VAT.
 * Synthetic company and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { postingContentHash } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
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

test('9: a credit note has its own series and number, and no stated VAT', async (t) => {
  const inv = await submit(
    draft('sales', [{ rate: 1234567, tax: 'VAT-10-OUT' }], {
      invoiceSeries: '1C26TMT',
      invoiceNumber: '00000042',
      taxes: [{ account: OUT, rate: 10, statedAmount: fyo.pesa(123456) }],
    })
  );
  const ret = (await inv.getReturnDoc())!;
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

test('2: an invoice-level discount before tax is refused', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ enableDiscounting: true });
  await refused(
    t,
    draft('sales', [{ rate: 1000000, tax: 'VAT-10-OUT' }], {
      discountPercent: 10,
    }),
    'VN_INVOICE_DISCOUNT_BEFORE_TAX',
    '10% off the invoice'
  );
  await refused(
    t,
    draft('sales', [{ rate: 1000000, tax: 'VAT-10-OUT' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(50000),
    }),
    'VN_INVOICE_DISCOUNT_BEFORE_TAX',
    '50,000 off the invoice'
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

test('cleanup', async () => {
  await fyo.close();
});
