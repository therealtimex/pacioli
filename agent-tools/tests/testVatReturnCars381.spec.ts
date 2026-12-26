/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: the VAT return asks whether there is a passenger car over 1.6
 * billion đồng on a bill, and changes no figure. Synthetic companies.
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { formatUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { assetBills } from '../vatCarBills';
import { Any, closeAll, make } from './vatCompany287';

const M = 1_000_000;
type Line = [
  account: string,
  net: number,
  tax: string | null,
  quantity?: number,
  /** Percent off the line. */
  discount?: number
];

const company = async (
  type: string,
  more: { asset?: string; method?: string } = {}
) => {
  const c = await make(
    type,
    {
      vatMethod: {
        method: more.method ?? 'deduction',
        effectiveFrom: '2026-01-01',
      },
    },
    false
  );
  const { fyo } = c;
  for (const [name, details] of [
    ['Assets 1332', [['1332', 10]]],
    ['Assets 8', [['1332', 8]]],
    [
      'Limit in the cost',
      [
        ['1332', 8],
        ['211x', 2],
      ],
    ],
    [
      'Import',
      [
        ['1332', 10],
        ['33312', -10],
      ],
    ],
    [
      'Import with duty',
      [
        ['1332', 10],
        ['211x', 5],
        ['3333', -5],
        ['33312', -10],
      ],
    ],
    ['Held', [['1388', 10, '1332']]],
    ['All in the cost', [['211x', 10]]],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([code, rate, later]) => ({
          account: c.acc(code === '211x' ? more.asset ?? '2111' : code),
          rate,
          ...(later ? { payment_account: c.acc(later) } : {}),
        })),
      } as Any)
      .sync();
  const buy = async (lines: Line[], set: Any = {}) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      account: c.acc('331'),
      date: dateFromISO('2026-08-05'),
      items: lines.map(([account, net, tax, quantity = 1, off = 0]) => ({
        item: 'Dịch vụ',
        quantity,
        rate: fyo.pesa(net),
        tax,
        account: c.acc(account),
        ...(off ? { itemDiscountPercent: off } : {}),
      })),
      ...set,
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const giveBack = async (bill: Any, date: string, quantity?: number) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO(date);
    if (quantity) await note.items[0].set('quantity', -quantity);
    await note.sync();
    await note.submit();
    return note;
  };
  const read = async (period = '2026-08', input: Any = {}) => {
    const ret = (
      await invokeAgentTool(fyo, 'get_vat_return', { period, ...input })
    ).result as Any;
    const issue = ret.issues.find((i: Any) => i.code === 'BILLS_CAR_LIMIT');
    return {
      issue,
      bills: (issue?.bills ?? []).map((b: Any) => [
        b.invoice,
        Number(b.net),
        Number(b.vat),
      ]) as [string, number, number][],
      line: (id: string) =>
        Number(ret.indicators.find((x: Any) => x.id === id).value),
    };
  };
  return { ...c, buy, giveBack, read };
};

test('issue 381: the example, on 1331 and on 1332', async (t) => {
  const c = await company('tt133');
  const a = await c.buy([['2111', 2000 * M, 'VAT-10-IN']]);
  const b = await c.buy([['2111', 2000 * M, 'Assets 1332']]);
  const { issue, bills, line } = await c.read();
  t.deepEqual(bills, [
    [a.name, 2000 * M, 40 * M],
    [b.name, 2000 * M, 40 * M],
  ]);
  t.deepEqual(issue.documents, [a.name, b.name], 'both bills are named');
  t.equal(line('24'), 400 * M);
  t.equal(line('25'), 400 * M, '[25] is not changed');
  t.match(issue.message, /passenger car with up to 9 seats/);
  t.match(issue.message, /2000000000(\.00)? before VAT, up to 40000000/);
  t.match(issue.message, /once the owner has answered on the VAT return page/);
  t.match(issue.message, /Only they can answer/);
  // The accountant's entry moves the VAT into the price: [25] stays, so does
  // the question.
  const entry = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-06'),
    accounts: [
      { account: c.acc('2111'), debit: c.fyo.pesa(40 * M) },
      { account: c.acc('1332'), credit: c.fyo.pesa(40 * M) },
    ],
  } as Any) as Any;
  await entry.sync();
  await entry.submit();
  const after = await c.read();
  t.equal(after.line('25'), 400 * M);
  t.equal(after.bills.length, 2);
  t.end();
});

test('issue 381: which bills it asks about', async (t) => {
  const c = await company('tt133');
  const cases: [string, Line[], [number, number] | null][] = [
    ['exactly the limit', [['2111', 1600 * M, 'VAT-10-IN']], null],
    [
      'ten thousand over it',
      [['2111', 1600 * M + 10_000, 'VAT-10-IN']],
      [1600 * M + 10_000, 1000],
    ],
    ['a leased asset', [['2112', 2000 * M, 'VAT-10-IN']], [2000 * M, 40 * M]],
    ['being bought', [['2411', 2000 * M, 'VAT-10-IN']], [2000 * M, 40 * M]],
    ['under construction', [['2412', 2000 * M, 'VAT-10-IN']], null],
    ['a right to use land', [['2113', 2000 * M, 'VAT-10-IN']], null],
    ['a service', [['6422', 2000 * M, 'VAT-10-IN']], null],
    ['no tax', [['2111', 2000 * M, null]], null],
    ['at 0%', [['2111', 2000 * M, 'VAT-0-IN']], null],
    [
      'two cars under the limit: it asks, as the lines do not say',
      [
        ['2111', 1000 * M, 'VAT-10-IN'],
        ['2111', 1000 * M, 'VAT-10-IN'],
      ],
      [2000 * M, 40 * M],
    ],
    [
      'beside a service: only the asset counts',
      [
        ['2111', 1700 * M, 'VAT-10-IN'],
        ['6422', 900 * M, 'VAT-8-IN'],
      ],
      [1700 * M, 10 * M],
    ],
    [
      'an asset below, a service that makes the bill larger',
      [
        ['2111', 1000 * M, 'VAT-10-IN'],
        ['6422', 900 * M, 'VAT-10-IN'],
      ],
      null,
    ],
    [
      'a registration fee at 0% is not in the price',
      [
        ['2111', 2000 * M, 'VAT-10-IN'],
        ['2111', 240 * M, 'VAT-0-IN'],
      ],
      [2000 * M, 40 * M],
    ],
    [
      'nor one without tax',
      [
        ['2111', 1590 * M, 'VAT-10-IN'],
        ['2111', 191 * M, null],
      ],
      null,
    ],
    ['at 8%', [['2111', 2000 * M, 'Assets 8']], [2000 * M, 32 * M]],
    [
      'the VAT over the limit is in the cost already',
      [['2111', 2000 * M, 'Limit in the cost']],
      null,
    ],
    [
      'a part of it is in the cost, not enough',
      [['2111', 3200 * M, 'Limit in the cost']],
      [3200 * M, 96 * M],
    ],
    ['an import', [['2111', 2000 * M, 'Import']], [2000 * M, 40 * M]],
    [
      'an import with duty in the cost',
      [['2111', 2000 * M, 'Import with duty']],
      [2000 * M, 40 * M],
    ],
    [
      'VAT held until it is paid',
      [['2111', 2000 * M, 'Held']],
      [2000 * M, 40 * M],
    ],
    ['all of it in the cost', [['2111', 2000 * M, 'All in the cost']], null],
  ];
  const wanted: [string, string, [number, number] | null][] = [];
  for (const [what, lines, expected] of cases)
    wanted.push([what, (await c.buy(lines)).name, expected]);
  const { bills } = await c.read();
  for (const [what, name, expected] of wanted) {
    const got = bills.find(([invoice]) => invoice === name);
    t.deepEqual(got ? got.slice(1) : null, expected, what);
  }
  t.end();
});

test('issue 381: debit notes, discounts and other periods', async (t) => {
  const c = await company('tt133');
  const whole = await c.buy([['2111', 2000 * M, 'VAT-10-IN']]);
  await c.giveBack(whole, '2026-08-20');
  t.deepEqual((await c.read()).bills, [], 'given back in the same month');

  const cheaper = await c.buy([['2111', 200 * M, 'VAT-10-IN', 10]]);
  await c.giveBack(cheaper, '2026-08-20', 1);
  t.deepEqual(
    (await c.read()).bills,
    [[cheaper.name, 1800 * M, 20 * M]],
    'what is left of it'
  );

  await c.fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: c.acc('515'),
  });
  const [less, below] = [
    await c.buy([['2111', 2000 * M, 'VAT-10-IN', 1, 10]]),
    await c.buy([['2111', 2000 * M, 'VAT-10-IN', 1, 25]]),
  ];
  t.equal(less.grandTotal.float, 1980 * M, 'the discount is on the bill');
  const discounted = (await c.read()).bills;
  t.deepEqual(
    discounted.find(([name]) => name === less.name),
    [less.name, 1800 * M, 20 * M],
    'the price after a discount'
  );
  t.notOk(
    discounted.some(([name]) => name === below.name),
    'a discount that brings it below the limit'
  );

  const later = await c.buy([['2111', 2000 * M, 'VAT-10-IN']], {
    date: dateFromISO('2026-09-03'),
  });
  await c.giveBack(later, '2026-10-02');
  t.deepEqual((await c.read('2026-09')).bills, [
    [later.name, 2000 * M, 40 * M],
  ]);
  t.deepEqual(
    (await c.read('2026-10')).bills,
    [],
    'a debit note alone asks nothing'
  );
  t.deepEqual(
    (await c.read('2026-Q3')).bills.map(([name]) => name).sort(),
    [cheaper.name, less.name, later.name].sort(),
    'a quarter has both months'
  );
  t.end();
});

test('issue 381: a foreign currency, and a contractor', async (t) => {
  const c = await company('tt133');
  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Contractor',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    } as Any)
    .sync();
  const theirs = await c.buy([['2111', 2000 * M, 'VAT-10-IN']], {
    party: 'Contractor',
  });
  const own = await c.buy([['2111', 2000 * M, 'Import']], {
    party: 'Contractor',
  });
  const { bills } = await c.read('2026-08', {
    fctContractors: [{ party: 'Contractor' }],
  });
  t.notOk(
    bills.some(([name]) => name === theirs.name),
    'VAT that the return leaves out is not deducted'
  );
  t.deepEqual(
    bills.find(([name]) => name === own.name),
    [own.name, 2000 * M, 40 * M],
    'VAT on imports is'
  );

  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Abroad',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      currency: 'USD',
    } as Any)
    .sync();
  const usd = await c.buy([['2111', 80_000, 'VAT-10-IN']], {
    party: 'Abroad',
    currency: 'USD',
    exchangeRate: 25_000,
    date: dateFromISO('2026-09-05'),
  });
  t.deepEqual((await c.read('2026-09')).bills, [[usd.name, 2000 * M, 40 * M]]);
  t.end();
});

test('issue 381: a quarter with days when VAT went into the cost', async (t) => {
  const c = await company('tt133', { method: 'direct' });
  const inCost = await c.buy([['2111', 2000 * M, 'VAT-10-IN']]);
  t.equal(inCost.vatPostedTo, 'Cost', 'it is in the cost');
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-09-01' },
  });
  const later = await c.buy([['2111', 2000 * M, 'VAT-10-IN']], {
    date: dateFromISO('2026-09-05'),
  });
  const { bills, line } = await c.read('2026-Q3');
  t.equal(line('25'), 200 * M, 'only the later one is deducted');
  t.deepEqual(
    bills,
    [[later.name, 2000 * M, 40 * M]],
    'and only that one is asked about'
  );
  t.end();
});

test('issue 381: the chart of Circular 99', async (t) => {
  const c = await company('tt99', { asset: '211' });
  const car = await c.buy([['211', 2000 * M, 'VAT-10-IN']]);
  const lease = await c.buy([['212', 2000 * M, 'VAT-10-IN']]);
  const land = await c.buy([['213', 2000 * M, 'VAT-10-IN']]);
  const names = (await c.read()).bills.map(([name]) => name);
  t.ok(names.includes(car.name));
  t.ok(names.includes(lease.name));
  t.notOk(names.includes(land.name), 'not an intangible asset');
  t.end();
});

test('issue 381: the lines on fixed assets, one by one', async (t) => {
  const c = await company('tt133');
  await c.fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: c.acc('515'),
  });
  const bill = await c.buy([
    ['2111', 2000 * M, 'VAT-10-IN', 1, 5],
    ['2111', 1500 * M, 'VAT-10-IN', 2],
    ['6422', 10 * M, 'VAT-10-IN'],
  ]);
  const note = await c.giveBack(bill, '2026-08-20');
  const list = await getVatInvoiceList(c.fyo, {
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  } as Any);
  const found = await assetBills(c.fyo, list, []);
  const of = (name: string) => found.find((b) => b.document === name)!;
  const said = (x: bigint) => Number(formatUnits(x)) / M;
  const lines = of(bill.name).lines.map((l) => [
    l.line,
    l.quantity,
    said(l.net),
    said(l.vat),
    l.rate,
  ]);
  t.deepEqual(lines, [
    [bill.items[0].name, 1, 1900, 190, 10],
    [bill.items[1].name, 2, 3000, 300, 10],
  ]);
  t.equal(of(bill.name).bill, bill.name);
  t.notOk(of(bill.name).owed);
  t.equal(of(note.name).bill, bill.name, 'a debit note is its bill’s');
  t.ok(of(note.name).isReturn);
  t.equal(said(of(note.name).lines[0].net), -1900);
  t.equal(said(of(note.name).lines[0].vat), -190);
});

test('issue 381: any account under 211, whatever its number', async (t) => {
  const c = await company('tt133');
  const { parentAccount } = (await c.doc('Account', c.acc('2111'))) as Any;
  const asked: string[] = [];
  for (const [i, accountNumber] of ['21118', '2428', '9001'].entries()) {
    await c.fyo.doc
      .getNewDoc('Account', {
        name: `Xe ${accountNumber}`,
        rootType: 'Asset',
        parentAccount,
        accountNumber,
      })
      .sync();
    const { documents } = await c.write('import_purchase_invoices', {
      layout: 'vat-list',
      account: accountNumber,
      content: [
        'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái',
        `1C26TAA,${
          i + 1
        },05/08/2026,0109990009,NCC,2000000000,10%,200000000,VND,Gốc`,
      ].join('\n'),
    });
    const name = documents[0].name as string;
    await (await c.doc('PurchaseInvoice', name)).submit();
    asked.push(name);
  }
  t.deepEqual(
    (await c.read()).bills.map(([name]) => name),
    asked
  );
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
  t.end();
});
