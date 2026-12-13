/**
 * Spike 04 / WP1.4: the TT133 trial balance (Bảng cân đối số phát sinh) and
 * the VAT invoice lists (Bảng kê hóa đơn bán ra / mua vào) give the ledger's
 * totals exactly. Synthetic company and figures (rule 9).
 *
 * January is the opening; the report period is February 2026.
 */
import type { DocValueMap } from 'fyo/core/types';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  getTrialBalanceTT133,
  TrialBalanceRow,
} from 'reports/vn/trialBalanceTT133';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const FEB = { fromDate: '2026-02-01', toDate: '2026-02-28' };
const A = (code: string, name: string) => `${code} - ${name}`;
const BANK = '1121-01 - Ngân hàng A - VND';
const AR = A('131', 'Phải thu của khách hàng');
const AP = A('331', 'Phải trả cho người bán');
const CAPITAL = A('4111', 'Vốn góp của chủ sở hữu');
const RETAINED = A('4212', 'Lợi nhuận sau thuế chưa phân phối năm nay');
const CIT = A('3334', 'Thuế thu nhập doanh nghiệp');
const OUTPUT_VAT = A('33311', 'Thuế GTGT đầu ra');
const INPUT_VAT = A('1331', 'Thuế GTGT được khấu trừ của hàng hóa, dịch vụ');

type Row = Record<string, unknown>;

async function journal(day: string, accounts: Row[]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
  await je.sync();
  await je.submit();
  return je;
}

type Line = { item: string; rate: number; quantity: number; tax?: string };

async function invoice(
  kind: 'sales' | 'purchase',
  day: string,
  party: string,
  lines: Line[],
  extra: Row = {}
) {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: sales ? AR : AP,
      date: parseCalendarDate(day),
      ...extra,
      items: lines.map((l) => ({
        item: l.item,
        rate: fyo.pesa(l.rate),
        quantity: l.quantity,
        tax: l.tax ?? null,
      })),
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Live ledger rows dated in [from, to]: Σ debit, Σ credit, by account. */
async function ledger(from: string, to: string, filters: Row = {}) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'date', 'debit', 'credit', 'referenceType'],
    filters: { reverted: false, ...filters },
  })) as { account: string; date: string; debit: string; credit: string }[];
  const inRange = rows.filter((r) => {
    const d = String(r.date).slice(0, 10);
    return d >= from && d <= to;
  });
  const sum = (pick: (r: typeof rows[number]) => string, account?: string) =>
    inRange
      .filter((r) => !account || r.account === account)
      .reduce((a, r) => a.add(pick(r)), fyo.pesa(0) as Money);
  return {
    debit: (account?: string) => sum((r) => r.debit, account),
    credit: (account?: string) => sum((r) => r.credit, account),
  };
}

const by = (rows: TrialBalanceRow[], code: string) =>
  rows.find((r) => r.accountNumber === code)!;
const cols = (r: TrialBalanceRow) => [
  r.openingDebit,
  r.openingCredit,
  r.periodDebit,
  r.periodCredit,
  r.closingDebit,
  r.closingCredit,
];

let cancelled = '';
let creditNote = '';
let mixed = '';

test('setup: a VN company with January opening activity and February business', async (t) => {
  await setupVietnam(fyo);
  await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-01',
    name: 'Ngân hàng A - VND',
  });
  for (const [name, role, taxId] of [
    ['Khách hàng A', 'Customer', '0100000001'],
    ['Khách hàng B', 'Customer', '0100000002'],
    ['Nhà cung cấp C', 'Supplier', '0100000003'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role, taxId }).sync();
  }

  for (const name of ['Dịch vụ tư vấn', 'Phần mềm', 'Sách']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(1000),
        unit: 'Unit',
        for: 'Both',
        itemType: 'Service',
        incomeAccount: A('5113', 'Doanh thu cung cấp dịch vụ'),
        expenseAccount: A('6422', 'Chi phí quản lý doanh nghiệp'),
      })
      .sync();
  }

  // January (the opening of the February report).
  await journal('2026-01-02', [
    { account: BANK, debit: fyo.pesa(500000000) },
    { account: CAPITAL, credit: fyo.pesa(500000000) },
  ]);
  await journal('2026-01-05', [
    { account: RETAINED, debit: fyo.pesa(20000000) },
    { account: BANK, credit: fyo.pesa(20000000) },
  ]);
  const january = await invoice('sales', '2026-01-20', 'Khách hàng A', [
    { item: 'Dịch vụ tư vấn', rate: 10000000, quantity: 2, tax: 'VAT-10-OUT' },
  ]);

  // February.
  await journal('2026-02-03', [
    { account: CIT, debit: fyo.pesa(5000000) },
    { account: BANK, credit: fyo.pesa(5000000) },
  ]);
  mixed = (
    await invoice('sales', '2026-02-10', 'Khách hàng B', [
      { item: 'Dịch vụ tư vấn', rate: 3333333, quantity: 1, tax: 'VAT-10-OUT' },
      { item: 'Phần mềm', rate: 1111111, quantity: 1, tax: 'VAT-8-OUT' },
      { item: 'Sách', rate: 200000, quantity: 3, tax: 'VAT-KCT-OUT' },
    ])
  ).name!;
  // Tax 1.5 at 10% and 0.5 at 5%: rounded per rate (r2), 2 + 1 = 3 posted.
  await invoice(
    'sales',
    '2026-02-11',
    'Khách hàng B',
    [
      { item: 'Dịch vụ tư vấn', rate: 15, quantity: 1, tax: 'VAT-10-OUT' },
      { item: 'Phần mềm', rate: 10, quantity: 1, tax: 'VAT-5-OUT' },
    ],
    { invoiceSeries: '1C26TMT', invoiceNumber: '00000007' }
  );
  const ret = (withReturnReason(await january.getReturnDoc()))!;
  ret.date = parseCalendarDate('2026-02-15');
  ret.items![0].quantity = -1;
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  creditNote = ret.name!;

  await invoice(
    'purchase',
    '2026-02-12',
    'Nhà cung cấp C',
    [
      { item: 'Phần mềm', rate: 4000000, quantity: 1, tax: 'VAT-8-IN' },
      { item: 'Sách', rate: 150000, quantity: 2, tax: 'VAT-KCT-IN' },
    ],
    {
      invoiceSeries: '1C26TAA',
      invoiceNumber: '00001234',
      invoiceDate: parseCalendarDate('2026-02-11'),
    }
  );
  const wrong = await invoice('purchase', '2026-02-20', 'Nhà cung cấp C', [
    { item: 'Phần mềm', rate: 9000000, quantity: 1, tax: 'VAT-10-IN' },
  ]);
  await wrong.cancel();
  cancelled = wrong.name!;

  // March: after the period.
  await invoice('sales', '2026-03-02', 'Khách hàng A', [
    { item: 'Dịch vụ tư vấn', rate: 7000000, quantity: 1, tax: 'VAT-10-OUT' },
  ]);
  t.ok(
    mixed && creditNote && cancelled,
    `${mixed}, ${creditNote}, ${cancelled}`
  );
});

test('CĐSPS: totals equal the ledger exactly', async (t) => {
  const tb = await getTrialBalanceTT133(fyo, FEB);
  const feb = await ledger(FEB.fromDate, FEB.toDate);
  t.equal(tb.currency, 'VND');
  t.equal(tb.totals.periodDebit, feb.debit().round(0), 'period debit = ledger');
  t.equal(
    tb.totals.periodCredit,
    feb.credit().round(0),
    'period credit = ledger'
  );
  t.equal(
    tb.totals.openingDebit,
    tb.totals.openingCredit,
    `opening Dr = Cr (${tb.totals.openingDebit})`
  );
  t.equal(
    tb.totals.closingDebit,
    tb.totals.closingCredit,
    `closing Dr = Cr (${tb.totals.closingDebit})`
  );

  const before = await ledger('0000-01-01', '2026-01-31');
  const upTo = await ledger('0000-01-01', FEB.toDate);
  let checked = 0;
  for (const row of tb.rows.filter((r) => !r.isGroup)) {
    const opening = before.debit(row.account).sub(before.credit(row.account));
    const closing = upTo.debit(row.account).sub(upTo.credit(row.account));
    const net = (d: string, c: string) => fyo.pesa(d).sub(c);
    t.ok(
      net(row.openingDebit, row.openingCredit).eq(opening) &&
        net(row.closingDebit, row.closingCredit).eq(closing) &&
        fyo.pesa(row.periodDebit).eq(feb.debit(row.account)) &&
        fyo.pesa(row.periodCredit).eq(feb.credit(row.account)),
      `${row.accountNumber ?? row.account}: ${cols(row).join(' ')}`
    );
    checked += 1;
  }

  t.ok(checked > 8, `${checked} leaf rows match the ledger`);
});

test('CĐSPS: rolled up to the parents, net on one side', async (t) => {
  const { rows } = await getTrialBalanceTT133(fyo, FEB);
  const codes = rows.map((r) => r.accountNumber);
  t.ok(
    codes.indexOf('112') < codes.indexOf('1121') &&
      codes.indexOf('1121') < codes.indexOf('1121-01'),
    'each parent right before its children'
  );
  t.deepEqual(
    ['112', '1121', '1121-01'].map((c) => by(rows, c).level),
    [1, 2, 3],
    'levels 1, 2, 3'
  );
  t.deepEqual(
    cols(by(rows, '1121')),
    cols(by(rows, '1121-01')),
    '1121 = its one child'
  );
  t.deepEqual(
    cols(by(rows, '421')),
    ['20000000', '0', '0', '0', '20000000', '0'],
    '421 shows a debit (a loss carried)'
  );

  // 333: 33311 credit (output VAT) and 3334 debit (CIT paid ahead).
  const vat = by(rows, '33311');
  const cit = by(rows, '3334');
  const parent = by(rows, '333');
  const closing = fyo
    .pesa(vat.closingDebit)
    .sub(vat.closingCredit)
    .add(cit.closingDebit)
    .sub(cit.closingCredit);
  t.ok(
    fyo.pesa(cit.closingDebit).isPositive() &&
      fyo.pesa(vat.closingCredit).isPositive(),
    `children on opposite sides: 3334 Dr ${cit.closingDebit}, 33311 Cr ${vat.closingCredit}`
  );
  t.deepEqual(
    [parent.closingDebit, parent.closingCredit],
    closing.isNegative()
      ? ['0', closing.neg().round(0)]
      : [closing.round(0), '0'],
    `333 shows the net only: ${parent.closingDebit} / ${parent.closingCredit}`
  );
  t.ok(
    rows.every(
      (r) =>
        fyo.pesa(r.openingDebit).isZero() || fyo.pesa(r.openingCredit).isZero()
    ) &&
      rows.every(
        (r) =>
          fyo.pesa(r.closingDebit).isZero() ||
          fyo.pesa(r.closingCredit).isZero()
      ),
    'no row shows both a debit and a credit balance'
  );
  t.equal(by(rows, '1561'), undefined, 'accounts with nothing are left out');
  t.ok(
    (await getTrialBalanceTT133(fyo, { ...FEB, includeZero: true })).rows.some(
      (r) => r.accountNumber === '1561'
    ),
    '… unless includeZero'
  );
});

test('CĐSPS: rows in code order across the chart, each parent before its children', async (t) => {
  for (const includeZero of [false, true]) {
    const { rows } = await getTrialBalanceTT133(fyo, { ...FEB, includeZero });
    const label = includeZero ? 'whole chart' : 'accounts with activity';
    const codes = rows.map((r) => r.accountNumber ?? r.account);
    const top = rows.filter((r) => r.level === 1).map((r) => r.accountNumber);
    // Under the roots Tài sản, Nợ phải trả, Vốn chủ sở hữu, Chi phí: by
    // name, 642 came before 331 before 112.
    const at = ['112', '331', '421', '642'].map((c) => codes.indexOf(c));
    t.ok(
      at[0] >= 0 && at.every((x, i) => i === 0 || at[i - 1] < x),
      `${label}: 112, 331, 421, 642 in that order (${at.join(', ')})`
    );
    t.deepEqual(top, [...top].sort(), `${label}: level-1 rows in code order`);
    t.deepEqual(codes, [...codes].sort(), `${label}: every row in code order`);
    const parentOk = rows.every((r, i) => {
      if (r.level === 1) {
        return true;
      }

      // The nearest row above at the level above is the parent.
      const above = rows
        .slice(0, i)
        .reverse()
        .find((p) => p.level === r.level - 1);
      return above?.account === r.parentAccount;
    });
    t.ok(parentOk, `${label}: each row sits under its parent`);
  }
});

test('CĐSPS: a cancelled invoice is left out, with its reversal', async (t) => {
  const { rows } = await getTrialBalanceTT133(fyo, FEB);
  const ap = by(rows, '331');
  const purchases = (await ledger(FEB.fromDate, FEB.toDate)).credit(AP);
  t.equal(ap.periodCredit, purchases.round(0), '331 period = live rows only');
  const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: { referenceName: cancelled },
  })) as Row[];
  t.ok(all.length >= 4, `${cancelled} has ${all.length} reverted rows`);
});

test('VAT list, sales: by invoice and rate, totals = 33311 movement', async (t) => {
  const list = await getVatInvoiceList(fyo, { ...FEB, kind: 'sales' });
  const feb = await ledger(FEB.fromDate, FEB.toDate, {
    referenceType: ModelNameEnum.SalesInvoice,
  });
  const vat = feb.credit(OUTPUT_VAT).sub(feb.debit(OUTPUT_VAT));
  const gross = feb.debit(AR).sub(feb.credit(AR));
  t.deepEqual(list.vatAccounts, [OUTPUT_VAT], 'VAT read from 33311');
  t.equal(list.total.vat, vat.round(0), `VAT ${list.total.vat} = ledger`);
  t.equal(
    list.total.net,
    gross.sub(vat).round(0),
    `net ${list.total.net} = 131 movement − VAT`
  );
  t.equal(list.total.invoices, 3, 'three invoices (March left out)');

  const mine = list.rows
    .filter((r) => r.invoice === mixed)
    .map((r) => [r.rate, r.net, r.vat]);
  t.deepEqual(
    mine,
    [
      ['10', '3333333', '333333'],
      ['8', '1111111', '88889'],
      ['KCT', '600000', '0'],
    ],
    'mixed invoice: one row per rate'
  );

  const small = list.rows.filter((r) => r.invoiceNumber === '00000007');
  t.deepEqual(
    small.map((r) => [r.rate, r.net, r.vat, r.invoiceSeries, r.taxId]),
    [
      ['10', '15', '2', '1C26TMT', '0100000002'],
      ['5', '10', '1', '1C26TMT', '0100000002'],
    ],
    'VAT per rate, as posted: 1.5 → 2 and 0.5 → 1'
  );

  const note = list.rows.filter((r) => r.invoice === creditNote);
  t.deepEqual(
    note.map((r) => [r.rate, r.net, r.vat, r.isReturn, r.taxId]),
    [['10', '-10000000', '-1000000', true, '0100000001']],
    'the credit note counts negative'
  );

  t.deepEqual(
    list.byRate.map((r) => r.rate),
    ['10', '8', '5', 'KCT'],
    'totals per category, in order'
  );
  const sum = (key: 'net' | 'vat') =>
    list.byRate.reduce((a, r) => a.add(r[key]), fyo.pesa(0)).round(0);
  t.deepEqual(
    [sum('net'), sum('vat')],
    [list.total.net, list.total.vat],
    'categories add up to the total'
  );
});

test('VAT list, purchases: totals = 1331 movement; cancelled left out', async (t) => {
  const list = await getVatInvoiceList(fyo, { ...FEB, kind: 'purchase' });
  const feb = await ledger(FEB.fromDate, FEB.toDate, {
    referenceType: ModelNameEnum.PurchaseInvoice,
  });
  const vat = feb.debit(INPUT_VAT).sub(feb.credit(INPUT_VAT));
  t.deepEqual(list.vatAccounts, [INPUT_VAT], 'VAT read from 1331');
  t.equal(list.total.vat, vat.round(0), `VAT ${list.total.vat} = ledger`);
  t.equal(
    list.total.net,
    feb.credit(AP).sub(feb.debit(AP)).sub(vat).round(0),
    'net = 331 movement − VAT'
  );
  t.deepEqual(
    list.rows.map((r) => [
      r.rate,
      r.net,
      r.vat,
      r.invoiceSeries,
      r.invoiceNumber,
      r.invoiceDate,
      r.taxId,
    ]),
    [
      [
        '8',
        '4000000',
        '320000',
        '1C26TAA',
        '00001234',
        '2026-02-11',
        '0100000003',
      ],
      ['KCT', '300000', '0', '1C26TAA', '00001234', '2026-02-11', '0100000003'],
    ],
    'one invoice, two rates, with its series, number and date'
  );
  t.notOk(
    list.rows.some((r) => r.invoice === cancelled),
    'the cancelled invoice is not listed'
  );
});

test('VAT list: an invoice-level discount is spread over the rates by base', async (t) => {
  // core-verify r1 §5.1. Before tax (#122) it is spread into each line's
  // VAT base; after tax it comes off the total and its tax-exclusive part
  // off the VAT base. Either way the list's net is the base each rate's VAT
  // was charged on, spread 1 : 3.
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: A('6421', 'Chi phí bán hàng'),
  });
  const lines = [
    { item: 'Dịch vụ tư vấn', rate: 1000000, quantity: 1, tax: 'VAT-10-OUT' },
    { item: 'Phần mềm', rate: 3000000, quantity: 1, tax: 'VAT-8-OUT' },
  ];
  const before = await invoice('sales', '2026-04-10', 'Khách hàng A', lines, {
    discountPercent: 10,
  });
  const beforeList = await getVatInvoiceList(fyo, {
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
    kind: 'sales',
  });
  t.deepEqual(
    beforeList.rows
      .filter((r) => r.invoice === before.name)
      .map((r) => [r.rate, r.net, r.vat]),
    [
      ['10', '900000', '90000'],
      ['8', '2700000', '216000'],
    ],
    'before tax (#122): VAT on 900,000 and 2,700,000, listed so'
  );

  const inv = await invoice('sales', '2026-04-10', 'Khách hàng A', lines, {
    discountPercent: 10,
    discountAfterTax: true,
  });
  const list = await getVatInvoiceList(fyo, {
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
    kind: 'sales',
  });
  const mine = list.rows.filter((r) => r.invoice === inv.name);
  t.deepEqual(
    mine.map((r) => [r.rate, r.vat]),
    [
      ['10', '90000'],
      ['8', '216000'],
    ],
    'after tax (#122): 10% off 1,100,000 and 3,240,000 holds 100,000 and 300,000 before VAT: VAT 90,000 and 216,000'
  );
  const [net10, net8] = mine.map((r) => fyo.pesa(r.net));
  t.ok(
    net10.mul(3).sub(net8).abs().lte(3),
    `the discount spread 1 : 3 (${String(mine[0].net)} / ${String(
      mine[1].net
    )})`
  );
  const apr = await ledger('2026-04-01', '2026-04-30', {
    referenceType: ModelNameEnum.SalesInvoice,
  });
  const vat = apr.credit(OUTPUT_VAT).sub(apr.debit(OUTPUT_VAT));
  t.deepEqual(
    [list.total.net, list.total.vat],
    [apr.debit(AR).sub(apr.credit(AR)).sub(vat).round(0), vat.round(0)],
    'totals still equal the ledger'
  );
  await settings.setAndSync({ enableDiscounting: false });
});

test('refused: bad dates or kind', async (t) => {
  for (const [input, label] of [
    [{ fromDate: '2026-02', toDate: '2026-02-28' }, 'a month'],
    [{ fromDate: '2026-03-01', toDate: '2026-02-28' }, 'from after to'],
  ] as const) {
    try {
      await getTrialBalanceTT133(fyo, input);
      t.fail(label);
    } catch (error) {
      t.ok(String(error), `${label}: ${String(error)}`);
    }
  }

  try {
    await getVatInvoiceList(fyo, {
      ...FEB,
      kind: 'other' as 'sales',
    });
    t.fail('kind');
  } catch (error) {
    t.match(
      String(error),
      /sales or purchase/,
      'kind must be sales or purchase'
    );
  }
});

test('cleanup', async () => {
  await fyo.close();
});
