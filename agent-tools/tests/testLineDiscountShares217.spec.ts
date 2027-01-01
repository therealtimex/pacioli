/**
 * Issue 217: a discount on one line of an invoice stays with that line's
 * business line. Each line here has its own revenue account, so the ledger
 * says what each share must be: no second way of working a discount out.
 * Synthetic data only.
 */
import { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { VN_CHART } from 'tests/vietnam';
import { handleApprovalsRequest } from '../approverHttp';
import {
  accountCodes,
  businessLineShares,
  revenueVouchers,
} from '../books/revenue';
import { invokeAgentTool } from '../invoke';

pinClock('2027-08-20T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-shares-217-0123456789';
const CUSTOMER = 'Khách Thử (synthetic)';
/** Item → its business line and its own revenue account. */
const ITEMS: Record<string, [string, string]> = {
  Áo: ['Quần áo', '5111'],
  Bánh: ['Bánh ngọt', '5112'],
  Sửa: ['Sửa đồ', '5113'],
  'Không ngành': ['', '5118'],
};
const LINE: Record<string, string> = {
  '5111': 'Quần áo',
  '5112': 'Bánh ngọt',
  '5113': 'Sửa đồ',
  '5118': '(chưa phân ngành nghề)',
};

async function company(t: test.Test, type = 'household') {
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.teardown(() => {
    if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = was;
  });
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Hộ Thử 217',
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2027-01-01',
      fiscalYearEnd: '2027-12-31',
      chartOfAccounts: VN_CHART,
      organizationType: type,
    },
    fyo
  );
  t.teardown(() => fyo.close());
  await fyo.singles.AccountingSettings!.setAndSync('enableDiscounting', true);
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  for (const [name, [businessLine, account]] of Object.entries(ITEMS))
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(1000),
        for: 'Sales',
        itemType: 'Service',
        incomeAccount: await leaf(fyo, account),
        ...(businessLine ? { businessLine } : {}),
      })
      .sync();
  return fyo;
}
const leaf = async (fyo: Fyo, code: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: code },
    })) as { name: string }[]
  )[0].name;

interface L {
  item: string;
  rate: number;
  quantity?: number;
  percent?: number;
  /** A discount per unit. */
  off?: number;
  tax?: string;
}
async function sell(fyo: Fyo, date: string, lines: L[], extra: Any = {}) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    account: await leaf(fyo, '131'),
    date,
    ...extra,
    items: lines.map((l) => ({
      item: l.item,
      quantity: l.quantity ?? 1,
      rate: fyo.pesa(l.rate),
      ...(l.tax ? { tax: l.tax } : {}),
      ...(l.percent ? { itemDiscountPercent: l.percent } : {}),
      ...(l.off
        ? { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(l.off) }
        : {}),
    })),
  });
  await inv.sync();
  await inv.submit();
  return inv.name!;
}
async function giveBack(fyo: Fyo, sale: string, date: string, only?: string) {
  const inv = (await fyo.doc.getDoc('SalesInvoice', sale)) as Invoice;
  const back = (await inv.getReturnDoc()) as Any;
  if (only)
    for (const row of [...back.items])
      if (row.item !== only) await back.remove('items', row.idx);
  await back.setMultiple({ date, returnReason: 'thử' });
  await back.sync();
  await back.submit();
  return back.name as string;
}

/** Each business line's revenue in the ledger, by its own account. */
async function inLedger(fyo: Fyo, name: string) {
  const code = await accountCodes(fyo);
  const out: Record<string, number> = {};
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name },
  })) as { account: string; debit: string; credit: string }[]) {
    const line = LINE[code(r.account) ?? ''];
    if (!line) continue;
    out[line] = (out[line] ?? 0) + Number(r.credit) - Number(r.debit);
  }
  return sorted(out);
}
const sorted = (o: Record<string, number>) =>
  Object.entries(o)
    .filter(([, v]) => v !== 0)
    .sort(([a], [b]) => a.localeCompare(b));
async function shared(fyo: Fyo, name: string) {
  const vouchers = (
    await revenueVouchers(fyo, '2027-01-01', '2027-12-31')
  ).filter((v) => v.referenceName === name);
  const shares = await businessLineShares(fyo, vouchers);
  const out: Record<string, number> = {};
  for (const v of vouchers)
    for (const s of shares.get(v)!)
      out[s.line] = (out[s.line] ?? 0) + s.net.float;
  return {
    lines: sorted(out),
    voucher: vouchers.reduce((a, v) => a + v.net.float, 0),
  };
}

const CASES: [string, L[], Any?][] = [
  [
    '50 % off one line',
    [
      { item: 'Áo', rate: 100_000_000, percent: 50 },
      { item: 'Sửa', rate: 100_000_000 },
    ],
  ],
  [
    'an amount off each unit of one line',
    [
      { item: 'Áo', rate: 300_000, quantity: 7, off: 40_001 },
      { item: 'Sửa', rate: 1_234_567 },
    ],
  ],
  [
    'both kinds of discount, and lines with none',
    [
      { item: 'Áo', rate: 999_999, percent: 33 },
      { item: 'Bánh', rate: 50_000, quantity: 3, off: 12_345 },
      { item: 'Sửa', rate: 700_001 },
      { item: 'Không ngành', rate: 10_007 },
    ],
  ],
  [
    'a line’s discount, then 10 % off the whole invoice',
    [
      { item: 'Áo', rate: 10_000_000, percent: 40 },
      { item: 'Sửa', rate: 4_000_003 },
    ],
    { discountPercent: 10 },
  ],
  [
    'a line’s discount, then an amount off the whole invoice',
    [
      { item: 'Áo', rate: 10_000_000, off: 1_000_000 },
      { item: 'Bánh', rate: 777_777 },
      { item: 'Sửa', rate: 4_000_003, percent: 5 },
    ],
    { setDiscountAmount: true, discountAmount: 1_400_001 },
  ],
  [
    'only the whole invoice',
    [
      { item: 'Áo', rate: 10_000_000 },
      { item: 'Sửa', rate: 4_000_000 },
    ],
    { discountPercent: 10 },
  ],
  [
    'a line given away',
    [
      { item: 'Sửa', rate: 4_000_000 },
      { item: 'Áo', rate: 10_000_000, percent: 100 },
    ],
  ],
  [
    'VAT at two rates',
    [
      { item: 'Áo', rate: 1_000_003, percent: 15, tax: 'VAT-10-OUT' },
      { item: 'Sửa', rate: 2_000_001, tax: 'VAT-5-OUT' },
    ],
    { discountPercent: 3 },
  ],
];

test('issue 217: each share is what the line posted: sales, their returns and part returns', async (t) => {
  const fyo = await company(t);
  for (const [what, lines, extra] of CASES) {
    const more = { ...(extra ?? {}) };
    if (more.discountAmount)
      more.discountAmount = fyo.pesa(more.discountAmount);
    const part = await sell(fyo, '2027-05-05', lines, more);
    const whole = await sell(fyo, '2027-05-05', lines, more);
    for (const [doc, name] of [
      ['sale', whole],
      ['return', await giveBack(fyo, whole, '2027-06-06')],
      ['part return', await giveBack(fyo, part, '2027-06-07', 'Sửa')],
    ]) {
      const want = await inLedger(fyo, name);
      const got = await shared(fyo, name);
      t.ok(want.length, `${what}, ${doc}: it posted revenue`);
      t.deepEqual(got.lines, want, `${what}, ${doc}: as its accounts`);
      t.equal(
        got.lines.reduce((a, [, v]) => a + v, 0),
        got.voucher,
        `${what}, ${doc}: they add up to the ledger’s revenue`
      );
    }
  }
  t.end();
});

test('issue 217: random invoices, many discounts at once, to the đồng', async (t) => {
  const fyo = await company(t);
  let seed = 217;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 2147483648) * n);
  };
  const wrong: unknown[] = [];
  let discounted = 0;
  for (let k = 0; k < 40; k++) {
    const lines = Object.keys(ITEMS)
      .slice(rnd(2), 3 + rnd(2))
      .map((item): L => {
        const rate = 1000 + rnd(9_000_000);
        const how = rnd(3);
        return {
          item,
          rate,
          quantity: 1 + rnd(4),
          ...(how === 1 ? { percent: 1 + rnd(90) } : {}),
          ...(how === 2 ? { off: 1 + rnd(rate - 1) } : {}),
        };
      });
    if (lines.some((l) => l.percent || l.off)) discounted++;
    const how = rnd(3);
    const name = await sell(
      fyo,
      '2027-05-05',
      lines,
      how === 1 ? { discountPercent: 1 + rnd(50) } : {}
    );
    const docs = [name];
    if (k % 3 === 0) docs.push(await giveBack(fyo, name, '2027-06-06'));
    for (const doc of docs) {
      const want = await inLedger(fyo, doc);
      const got = await shared(fyo, doc);
      if (JSON.stringify(want) !== JSON.stringify(got.lines))
        wrong.push({ lines, how, want, got });
    }
  }
  t.ok(discounted > 20, `${discounted} with a line discount`);
  t.deepEqual(wrong, [], 'every share is its account’s');
  t.end();
});

test('issue 217: discounting switched off later, and a discount after tax', async (t) => {
  const fyo = await company(t);
  const lines: L[] = [
    { item: 'Áo', rate: 100_000, percent: 50 },
    { item: 'Sửa', rate: 100_000 },
  ];
  const settings = fyo.singles.AccountingSettings!;
  const on = await sell(fyo, '2027-05-05', lines);
  await settings.setAndSync('enableDiscounting', false);
  t.deepEqual(
    (await shared(fyo, on)).lines,
    [
      ['Quần áo', 50_000],
      ['Sửa đồ', 100_000],
    ],
    'a posted invoice keeps the discounting it posted with'
  );
  await settings.setAndSync('enableDiscounting', true);

  const taxed: L[] = [
    { item: 'Áo', rate: 100_000, percent: 50, tax: 'VAT-10-OUT' },
    { item: 'Sửa', rate: 100_000, tax: 'VAT-10-OUT' },
  ];
  // Posted to a cost: the revenue accounts hold the full amounts.
  await settings.setAndSync('discountAccount', await leaf(fyo, '635'));
  const outside = await sell(fyo, '2027-05-06', taxed, {
    discountAfterTax: true,
  });
  t.deepEqual(
    (await shared(fyo, outside)).lines,
    await inLedger(fyo, outside),
    'the discount is on 635: each line’s full amount'
  );
  t.deepEqual(
    (await shared(fyo, outside)).lines,
    [
      ['Quần áo', 100_000],
      ['Sửa đồ', 100_000],
    ],
    'by hand'
  );
  // Posted to a revenue account: it comes off the line it was given on.
  await settings.setAndSync('discountAccount', await leaf(fyo, '5118'));
  const inside = await sell(fyo, '2027-05-07', taxed, {
    discountAfterTax: true,
  });
  t.deepEqual(
    (await shared(fyo, inside)).lines,
    [
      ['Quần áo', 50_000],
      ['Sửa đồ', 100_000],
    ],
    'the discount is on 5118: off the line it was given on'
  );
  const back = await giveBack(fyo, inside, '2027-06-07');
  t.deepEqual(
    (await shared(fyo, back)).lines,
    [
      ['Quần áo', -50_000],
      ['Sửa đồ', -100_000],
    ],
    'and its return the same'
  );
  t.end();
});

async function settings(t: test.Test, fyo: Fyo, body: Any) {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ Thử',
        approverKind: 'human',
        reason: 'thử',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(r.status, 200, Object.keys(body)[0]);
}
const read = async (fyo: Fyo, tool: string, args: Any) => {
  const r = (await invokeAgentTool(fyo, tool, args)) as Any;
  return r.result ?? r.data ?? r;
};

test('issue 217: the household’s books and its tax', async (t) => {
  const fyo = await company(t);
  await settings(t, fyo, {
    householdTaxStatus: {
      status: 'revenuePercent',
      effectiveFrom: '2027-01-01',
    },
  });
  await settings(t, fyo, {
    householdTaxSetup: {
      year: 2027,
      lines: [
        { businessLine: 'Quần áo', sectorGroup: 'goods' },
        { businessLine: 'Sửa đồ', sectorGroup: 'services' },
      ],
    },
  });
  await sell(fyo, '2027-05-05', [
    { item: 'Áo', rate: 1_000_000_000, percent: 50 },
    { item: 'Sửa', rate: 1_000_000_000 },
  ]);
  const q2 = await read(fyo, 'get_household_tax', { quarter: '2027-Q2' });
  t.deepEqual(
    q2.groups.map((g: Any) => [g.group, Number(g.revenue), Number(g.vat)]),
    [
      ['goods', 500_000_000, 5_000_000],
      ['services', 1_000_000_000, 50_000_000],
    ],
    'VAT: 1 % of 500 m and 5 % of 1 bn, not 750 m each'
  );
  t.equal(Number(q2.totals.vat), 55_000_000, 'the quarter’s VAT');
  const book = await read(fyo, 'get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2027-04-01',
    toDate: '2027-06-30',
  });
  t.deepEqual(
    book.sections
      .flatMap((s: Any) => s.rows)
      .filter((r: Any) => r.kind === 'groupTotal' || r.kind === 'groupVat')
      .map((r: Any) => Number(r.cells.amount)),
    [500_000_000, 5_000_000, 1_000_000_000, 50_000_000],
    'S2a-HKD: each group’s revenue and VAT'
  );
  t.end();
});

test('issue 217: S2b-HKD, and a micro-enterprise’s S1, S2a and S3a-DNSN', async (t) => {
  const lines: L[] = [
    { item: 'Áo', rate: 100_000_000, percent: 50 },
    { item: 'Sửa', rate: 100_000_000 },
  ];
  const totals = async (fyo: Fyo, book: string, from: string, to: string) =>
    (
      await read(fyo, 'get_accounting_book', {
        book,
        fromDate: from,
        toDate: to,
      })
    ).sections
      .flatMap((s: Any) => s.rows)
      .filter((r: Any) => r.kind === 'groupTotal')
      .map((r: Any) => Number(r.cells.amount))
      .sort((a: number, b: number) => a - b);
  const all = async (fyo: Fyo, book: string) => {
    const sale = await sell(fyo, '2027-05-05', lines);
    await giveBack(fyo, sale, '2027-06-06');
    return [
      await totals(fyo, book, '2027-05-05', '2027-05-05'),
      await totals(fyo, book, '2027-06-06', '2027-06-06'),
    ];
  };
  const want = [
    [50_000_000, 100_000_000],
    [-100_000_000, -50_000_000],
  ];
  const household = await company(t);
  await settings(t, household, {
    householdTaxStatus: {
      status: 'taxableIncome',
      effectiveFrom: '2027-01-01',
    },
  });
  t.deepEqual(await all(household, 'VN-S2b-HKD'), want, 'S2b-HKD');
  for (const [vat, cit, books] of [
    ['revenuePercent', 'revenuePercent', ['VN-S1-DNSN']],
    ['revenuePercent', 'taxableIncome', ['VN-S2a-DNSN']],
    ['deduction', 'revenuePercent', ['VN-S3a-DNSN']],
  ] as const) {
    const micro = await company(t, 'micro');
    await settings(t, micro, {
      microTaxGroup: { vat, cit, effectiveFrom: '2027-01-01' },
    });
    for (const book of books)
      t.deepEqual(await all(micro, book), want, `${book}: a sale, its return`);
  }
  t.end();
});

test('issue 217: what comes later doesn’t move a posted invoice’s split', async (t) => {
  const fyo = await company(t);
  const s = fyo.singles.AccountingSettings!;
  await s.setAndSync('discountAccount', await leaf(fyo, '5118'));
  const tax = 'VAT-10-OUT';
  const before = await sell(
    fyo,
    '2027-05-05',
    [
      { item: 'Áo', rate: 10_000_003, percent: 40, tax },
      { item: 'Sửa', rate: 4_000_001, tax },
    ],
    { discountPercent: 7 }
  );
  const after = await sell(
    fyo,
    '2027-05-06',
    [
      { item: 'Áo', rate: 10_000_000, percent: 40, tax },
      { item: 'Sửa', rate: 4_000_000, tax },
    ],
    { discountAfterTax: true }
  );
  const both = async () => [
    (await shared(fyo, before)).lines,
    (await shared(fyo, after)).lines,
  ];
  const first = await both();
  const backs = [
    await giveBack(fyo, before, '2027-06-06', 'Áo'),
    await giveBack(fyo, after, '2027-06-06', 'Áo'),
  ];
  t.deepEqual(await both(), first, 'after a return');
  for (const name of backs) {
    const back = (await fyo.doc.getDoc('SalesInvoice', name)) as Any;
    await back.cancel();
  }
  t.deepEqual(await both(), first, 'after that return is cancelled');
  await s.setAndSync('discountAccount', await leaf(fyo, '635'));
  t.deepEqual(await both(), first, 'after another discount account is set');
  await s.setAndSync('discountAccount', null);
  t.deepEqual(await both(), first, 'or none');
  await s.setAndSync('enableDiscounting', false);
  t.deepEqual(await both(), first, 'or discounting is switched off');
  t.end();
});
