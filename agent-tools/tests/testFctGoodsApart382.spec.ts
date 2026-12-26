/**
 * Issue 382: goods and services of one foreign contractor under prices of
 * their own. The figures are finance-architect's (PLAN-382-v2), in đồng.
 */
import {
  goodsApartFor,
  savedGoodsApart,
} from 'models/regionalModels/vn/fctReturnChoices';
import test from 'tape';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { GOODS_APART_RATES, goodsIn, partTax } from '../fct/goodsApart';
import { billGoods } from '../fct/billGoods';
import { goodsPaid } from '../fct/goodsPaid';
import { withReturnReason } from 'tests/helpers';
import { dateFromISO } from '../money';
import {
  codes,
  company,
  drafting,
  MIXED,
  returns,
  row,
  vnd,
} from './fctGoods382Kit';
import { Any, closeAll } from './vatCompany287';

const d = (n: number) => parseUnits(String(n))!;
const n = (v: Units) => Number(formatUnits(v, 0));
const SERVICES = { vat: 5, cit: 5 };

test('382: the taxes of each part', (t) => {
  for (const [name, goods, services, includes, vat, cit, receives] of [
    [
      'price with the taxes',
      3_000_000,
      1_000_000,
      true,
      50_000,
      80_000,
      3_870_000,
    ],
    [
      'price without them',
      3_000_000,
      1_000_000,
      false,
      55_556,
      85_859,
      4_000_000,
    ],
    ['more services', 3_000_000, 2_000_000, true, 100_000, 130_000, 4_770_000],
    [
      'more services, without',
      3_000_000,
      2_000_000,
      false,
      111_111,
      141_414,
      5_000_000,
    ],
  ] as const) {
    const terms = { priceIncludesTax: includes, treatyCitReliefPercent: 0 };
    const g = partTax(d(goods), GOODS_APART_RATES, terms);
    const s = partTax(d(services), SERVICES, terms);
    // A price before the taxes is what the contractor gets.
    const got = includes
      ? g.base + s.base - (g.vat + g.cit + s.vat + s.cit)
      : d(goods + services);
    t.deepEqual(
      [n(g.vat + s.vat), n(g.cit + s.cit), n(got)],
      [vat, cit, receives],
      name
    );
    t.equal(g.vat, ZERO, `${name}: no VAT on the goods`);
  }
  const half = partTax(d(3_000_000), GOODS_APART_RATES, {
    priceIncludesTax: true,
    treatyCitReliefPercent: 50,
  });
  t.deepEqual(
    [n(half.citBeforeRelief), n(half.relief), n(half.cit)],
    [30_000, 15_000, 15_000],
    'the treaty relief is on the goods too'
  );
  t.end();
});

test('382: the goods in each payment add up to the bill’s', (t) => {
  const bill = { goods: d(3_000_000), total: d(4_000_000), step: d(1) };
  t.equal(n(goodsIn(bill, ZERO, bill.total)), 3_000_000, 'paid at once');
  t.equal(n(goodsIn(bill, ZERO, d(1_000_000))), 750_000, 'a quarter');
  for (const parts of [
    [1, 3_999_999],
    [1_333_333, 1_333_333, 1_333_334],
    [7, 11, 13, 3_999_969],
  ]) {
    let before = ZERO;
    let sum = ZERO;
    for (const x of parts) {
      const goods = goodsIn(bill, before, d(x));
      t.ok(goods >= ZERO && goods <= d(x), `${x}: no more than is paid`);
      t.equal(goods % d(1), ZERO, `${x}: whole đồng`);
      sum += goods;
      before += d(x);
    }
    t.equal(sum, bill.goods, `${parts.join(' + ')}: all of the goods`);
  }
  t.equal(
    goodsIn(bill, bill.total, d(500_000)),
    ZERO,
    'beyond the bill, nothing is for its goods'
  );
  t.equal(
    goodsIn({ goods: ZERO, total: ZERO, step: d(1) }, ZERO, d(5)),
    ZERO,
    'no bill'
  );
  t.equal(
    n(goodsIn({ goods: d(4), total: d(4), step: d(1) }, ZERO, d(4))),
    4,
    'goods alone'
  );
  t.end();
});

test('382: what of a bill is for goods', async (t) => {
  const c = await company();
  const of = async (doc: Any, named?: string[]) => {
    const b = (await billGoods(c.fyo, doc.name, named))!;
    return [n(b.goods), n(b.total), b.lines.length, b.imported.length];
  };
  const mixed = await c.bill([
    ['Import', 3_000_000],
    [null, 1_000_000],
  ]);
  t.deepEqual(
    await of(mixed),
    [3_000_000, 4_000_000, 1, 1],
    'VAT on imports shows goods, and isn’t the contractor’s'
  );
  t.deepEqual(
    await of(mixed, [mixed.items[1].name]),
    [4_000_000, 4_000_000, 2, 1],
    'the owner named the other line too'
  );
  const exempt = await c.bill([
    [null, 3_000_000],
    [null, 1_000_000],
  ]);
  t.deepEqual(await of(exempt), [0, 4_000_000, 0, 0], 'nothing shows goods');
  t.deepEqual(
    await of(exempt, [exempt.items[0].name, 'not on it']),
    [3_000_000, 4_000_000, 1, 0],
    'goods exempt from import VAT: the owner’s word'
  );
  const duty = await c.bill([
    ['Duty in the cost', 3_000_000],
    [null, 1_000_000],
  ]);
  t.deepEqual(await of(duty), [0, 4_000_000, 0, 0], 'a duty alone isn’t VAT');
  const charged = await c.bill([
    [null, 1_100_000],
    ['VAT-10-IN', 1_000_000],
  ]);
  t.deepEqual(
    await of(charged, [charged.items[0].name]),
    [1_100_000, 2_200_000, 1, 0],
    'VAT the contractor charges is a part of its line'
  );
  await c.fyo.singles.AccountingSettings!.setAndSync('enableDiscounting', true);
  const less = await c.bill(
    [
      ['Import', 3_000_000],
      [null, 1_000_000],
    ],
    { setDiscountAmount: true, discountAmount: c.fyo.pesa(400_000) }
  );
  t.deepEqual(
    await of(less),
    [2_700_000, 3_600_000, 1, 1],
    'a discount on the bill is on all its lines'
  );
  const thirds = await c.bill([
    ['Import', 1_000_000],
    [null, 2_000_000],
  ]);
  t.equal(
    (await billGoods(c.fyo, thirds.name))!.goods % d(1),
    ZERO,
    'whole đồng'
  );
  await mixed.cancel();
  t.equal(await billGoods(c.fyo, mixed.name), null, 'not one cancelled');
  t.equal(
    await billGoods(c.fyo, 'PINV-none'),
    null,
    'nor one that isn’t there'
  );
  await closeAll();
});

test('382: the owner’s answer in force', async (t) => {
  const c = await company();
  const { fyo } = c;
  const says = async (bill: string, party = 'Contractor') => {
    const a = goodsApartFor(await savedGoodsApart(fyo), party, bill);
    return a && [a.apart, a.bill, a.goods.join()];
  };
  t.deepEqual(await savedGoodsApart(fyo), [], 'nobody has said');
  await c.answer({ party: 'Contractor', bill: null, goods: [], apart: true });
  t.deepEqual(await says('A'), [true, null, ''], 'for all their bills');
  t.equal(await says('A', 'NCC'), null, 'for them only');
  await c.answer({
    party: 'Contractor',
    bill: 'A',
    goods: ['row1', 'row2'],
    apart: true,
  });
  await c.answer({ party: 'Contractor', bill: 'B', goods: [], apart: false });
  t.deepEqual(await says('A'), [true, 'A', 'row1,row2'], 'the bill’s wins');
  t.deepEqual(await says('B'), [false, 'B', ''], 'a no as well');
  t.deepEqual(await says('C'), [true, null, ''], 'the others as before');
  await c.answer({ party: 'Contractor', bill: 'A', goods: [], apart: null });
  t.deepEqual(await says('A'), [true, null, ''], 'taken back');
  await c.answer({ party: 'Contractor', bill: null, goods: [], apart: null });
  t.equal(await says('A'), null, 'all of it');
  t.deepEqual(await says('B'), [false, 'B', ''], 'but not a bill’s');
  const before = await savedGoodsApart(fyo);
  for (const bad of ['', 'null', '{', '[]', '{"apart":true}', '{"party":""}'])
    await c.answer(bad || ' ');
  t.deepEqual(await savedGoodsApart(fyo), before, 'what can’t be read is none');
  await closeAll();
});

test('382: what of each payment is for goods', async (t) => {
  const c = await company();
  const { fyo } = c;
  const entry = async (date: string, rows: Any[]) => {
    const doc = await c.add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, bill]) => ({
        account: c.acc(code),
        ...(code === '331' ? { party: 'Contractor' } : {}),
        ...(bill
          ? { referenceType: 'PurchaseInvoice', referenceName: bill }
          : {}),
        [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount)),
      })),
    });
    await doc.submit();
    return doc;
  };
  const pay = (date: string, amount: number, bill?: string) =>
    entry(date, [
      ['331', amount, bill],
      ['1121', -amount],
    ]);
  const parts = async (doc: Any) => {
    const all = await goodsPaid(fyo, new Set(['Contractor']));
    const p = all?.byDocument
      .get(`${doc.schemaName}\u0000${doc.name}`)
      ?.get('Contractor');
    return p ? [n(p.own.goods), n(p.own.named)] : null;
  };
  const mixed: [string | null, number][] = [
    ['Import', 3_000_000],
    [null, 1_000_000],
  ];
  const bill = await c.bill(mixed);
  t.equal(
    await goodsPaid(fyo, new Set(['Contractor'])),
    null,
    'nobody has said: nothing is split'
  );
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const second = await pay('2026-08-20', 1_000_000, bill.name);
  const third = await pay('2026-09-20', 2_000_000, bill.name);
  t.deepEqual(await parts(second), [750_000, 1_000_000], 'a quarter paid');
  t.deepEqual(await parts(third), [1_500_000, 2_000_000], 'then half');
  const first = await pay('2026-08-10', 1_000_000, bill.name);
  t.deepEqual(
    [await parts(first), await parts(second), await parts(third)],
    [
      [750_000, 1_000_000],
      [750_000, 1_000_000],
      [1_500_000, 2_000_000],
    ],
    'entered later, paid earlier: all of the goods, once'
  );
  const loose = await pay('2026-08-21', 500_000);
  t.equal(await parts(loose), null, 'one that names no bill has no part');

  // One bill's own answer wins; a payment for two bills has the parts of each.
  const other = await c.bill(mixed);
  await c.answer({ party: 'Contractor', bill: other.name, apart: false });
  const third2 = await c.bill(mixed);
  const both = await entry('2026-08-25', [
    ['331', 4_000_000, other.name],
    ['331', 2_000_000, third2.name],
    ['1121', -6_000_000],
  ]);
  t.deepEqual(await parts(both), [1_500_000, 6_000_000], 'by its own lines');
  await both.cancel();
  t.equal(await parts(both), null, 'cancelled: no payment');
  const again = await pay('2026-08-26', 4_000_000, third2.name);
  t.deepEqual(await parts(again), [3_000_000, 4_000_000], 'nor one before it');
  t.equal(
    await goodsPaid(fyo, new Set(['Someone else'])),
    null,
    'another contractor'
  );
  await closeAll();
});

test('382: a debit note changes what is paid after it', async (t) => {
  // 3,000,000 of goods and 1,000,000 of services; 1,000,000 paid before.
  for (const [what, line, item, goods] of [
    ['goods go back', 0, 'Máy', 1_250_000],
    ['services are taken off', 1, 'Máy', 2_000_000],
    // Rather too much tax than too little.
    ['one item for both: as goods', 1, 'Dịch vụ', 1_250_000],
  ] as const) {
    const c = await company();
    await c.answer({ party: 'Contractor', bill: null, apart: true });
    if (item === 'Máy')
      await c.add('Item', {
        name: item,
        for: 'Purchases',
        unit: 'Unit',
        expenseAccount: c.acc('6422'),
        incomeAccount: c.acc('5111'),
      });
    const bill = await c.bill([
      ['Import', 1_000_000, item, 3],
      [null, 1_000_000],
    ]);
    const pay = async (date: string, amount: number) => {
      const doc = await c.add('JournalEntry', {
        entryType: 'Journal Entry',
        date: dateFromISO(date),
        accounts: [
          {
            account: c.acc('331'),
            party: 'Contractor',
            debit: c.fyo.pesa(amount),
            referenceType: 'PurchaseInvoice',
            referenceName: bill.name,
          },
          { account: c.acc('1121'), credit: c.fyo.pesa(amount) },
        ],
      });
      await doc.submit();
      return doc;
    };
    const early = await pay('2026-08-10', 1_000_000);
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO('2026-08-15');
    note.items = [note.items[line]];
    await note.items[0].set('quantity', -1);
    await note.sync();
    await note.submit();
    const late = await pay('2026-08-20', 2_000_000);
    const all = (await goodsPaid(c.fyo, new Set(['Contractor'])))!.byDocument;
    const of = (doc: Any) =>
      n(all.get(`JournalEntry\u0000${doc.name}`)!.get('Contractor')!.own.goods);
    t.equal(of(early), 750_000, `${what}: what was paid before stays`);
    t.equal(of(late), goods, `${what}: the rest is by what is left`);
    await closeAll();
  }
});

test('382: goods have a row of their own on the return', async (t) => {
  const c = await returns();
  const bill = await c.bill(MIXED);
  const doc = await c.entry('2026-08-20', [
    ['331', 4_000_000, bill.name],
    ['1121', -3_870_000],
    ['33311', -50_000],
    ['3334', -80_000],
  ]);
  const before = (await c.month()).contractors[0];
  t.deepEqual(
    row(before),
    [3_870_000, 4_000_000, 200_000, 0, 200_000, 400_000],
    'nobody has said: one rate for the whole, as before'
  );
  t.notOk(before.goods, 'and one row');
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const r = await c.month();
  const [x] = r.contractors;
  t.deepEqual(
    row(x),
    [900_000, 1_000_000, 50_000, 0, 50_000, 100_000],
    'the services'
  );
  t.deepEqual(
    row(x.goods),
    [2_970_000, 3_000_000, 0, 0, 30_000, 30_000],
    'the goods: no VAT, and 1%'
  );
  t.deepEqual([x.goods.columns['8'], x.goods.columns['11']], [0, 1], 'rates');
  t.deepEqual(codes(r), [], 'nothing to ask');
  const one = await c.month('2026-08', {
    payment: { schemaName: 'JournalEntry', name: doc.name },
  });
  t.deepEqual(
    [row(one.contractors[0]), row(one.contractors[0].goods)],
    [row(x), row(x.goods)],
    'the return for that one payment'
  );
  await c.choose();
  const { fctInput } = await c.read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [fctInput.base23, fctInput.vat24].map(vnd),
    [1_000_000, 50_000],
    'the VAT return: [23] and [24] have the services only'
  );
  await closeAll();
});

test('382: a price before the taxes, and a treaty', async (t) => {
  const c = await returns({
    fctPriceIncludesTax: 'excludes',
    fctTreatyCitReliefPercent: 50,
  });
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const bill = await c.bill(MIXED);
  await c.entry('2026-08-20', [
    ['331', 4_000_000, bill.name],
    ['1121', -4_000_000],
  ]);
  const r = await c.month();
  const [x] = r.contractors;
  // 1,000,000 / 0.9 = 1,111,111; 3,000,000 / 0.99 = 3,030,303.
  t.deepEqual(
    row(x).slice(0, 3),
    [1_000_000, 1_111_111, 55_556],
    'the services, grossed up by their rates'
  );
  t.deepEqual(
    row(x.goods).slice(0, 3),
    [3_000_000, 3_030_303, 0],
    'the goods by theirs'
  );
  t.equal(
    row(x.goods)[3] + row(x.goods)[4],
    30_303,
    'the relief is taken off the goods’ tax too'
  );
  t.ok(Math.abs(row(x.goods)[4] - 15_152) <= 1, 'half of it');
  t.deepEqual(
    ['9', '12', '13'].map((k) => Number(r.totals[k])),
    [2, 3, 4].map((i) => row(x)[i] + row(x.goods)[i]),
    'the totals have both rows'
  );
  await closeAll();
});

test('382: what can’t be split is taxed in full, and said', async (t) => {
  const c = await returns();
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const bill = await c.bill(MIXED);
  const loose = await c.entry('2026-08-20', [
    ['331', 4_000_000],
    ['1121', -3_600_000],
    ['33311', -200_000],
    ['3334', -200_000],
  ]);
  const r = await c.month();
  t.deepEqual(
    row(r.contractors[0]),
    [3_600_000, 4_000_000, 200_000, 0, 200_000, 400_000],
    'names no bill: in full'
  );
  t.notOk(r.contractors[0].goods, 'no row for goods');
  const issue = r.issues.find((x: Any) => x.code === 'FCT_GOODS_NO_BILL');
  t.deepEqual(issue?.entries, [loose.name], 'which entry');
  await loose.cancel();
  // The tax in an entry of its own, linked to the payment that names the bill.
  const pay = await c.entry('2026-08-21', [
    ['331', 3_870_000, bill.name],
    ['1121', -3_870_000],
  ]);
  const tax = await c.entry('2026-08-25', [
    ['331', 130_000],
    ['33311', -50_000],
    ['3334', -80_000],
  ]);
  t.deepEqual(codes(await c.month()), ['FCT_GOODS_NO_BILL'], 'not linked yet');
  await c.link(tax, pay);
  const linked = await c.month();
  t.deepEqual(codes(linked), [], 'linked: nothing to ask');
  t.deepEqual(
    [row(linked.contractors[0]), row(linked.contractors[0].goods)],
    [
      [900_000, 1_000_000, 50_000, 0, 50_000, 100_000],
      [2_970_000, 3_000_000, 0, 0, 30_000, 30_000],
    ],
    'the same figures as in one entry'
  );
  await closeAll();
});

test('382: the unsplit rate and the answer can’t both hold', async (t) => {
  const c = await returns({ fctCitLine: 'servicesWithGoodsUnsplit' });
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const bill = await c.bill(MIXED);
  await c.entry('2026-08-20', [
    ['331', 4_000_000, bill.name],
    ['1121', -4_000_000],
  ]);
  const r = await c.month();
  t.deepEqual(codes(r), ['FCT_GOODS_UNSPLIT_RATE'], 'said');
  t.notOk(r.contractors[0].goods, 'and not split');
  t.equal(row(r.contractors[0])[1], 4_000_000, 'the whole at that rate');
  await closeAll();
});

test('382: a payment and its tax for two different bills', async (t) => {
  const c = await returns();
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const bill = await c.bill(MIXED);
  const other = await c.bill(MIXED);
  const pay = await c.entry('2026-08-21', [
    ['331', 3_870_000, bill.name],
    ['1121', -3_870_000],
  ]);
  const tax = await c.entry('2026-08-25', [
    ['331', 130_000, other.name],
    ['33311', -50_000],
    ['3334', -80_000],
  ]);
  t.ok((await c.month()).contractors[0].goods, 'not linked: each by its own');
  await c.link(tax, pay);
  const r = await c.month();
  t.deepEqual(codes(r), ['FCT_GOODS_TWO_BILLS'], 'said');
  t.notOk(r.contractors[0].goods, 'neither is split');
  t.equal(row(r.contractors[0])[1], 4_000_000, 'the whole for services');
  await closeAll();
});

test('382: the return for one of two payments', async (t) => {
  const c = await returns();
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const docs = [];
  for (const day of ['20', '27']) {
    const bill = await c.bill(MIXED);
    docs.push(
      await c.entry(`2026-08-${day}`, [
        ['331', 4_000_000, bill.name],
        ['1121', -3_870_000],
        ['33311', -50_000],
        ['3334', -80_000],
      ])
    );
  }
  // A third, whose tax is in an entry that nothing explains.
  const bill = await c.bill(MIXED);
  await c.entry('2026-08-28', [
    ['331', 3_870_000, bill.name],
    ['1121', -3_870_000],
  ]);
  await c.entry('2026-08-29', [
    ['331', 130_000, bill.name],
    ['33311', -50_000],
    ['3334', -80_000],
  ]);
  const r = await c.month('2026-08', {
    payment: { schemaName: 'JournalEntry', name: docs[1].name },
  });
  const [x] = r.contractors;
  t.deepEqual(
    [row(x), row(x?.goods)],
    [
      [900_000, 1_000_000, 50_000, 0, 50_000, 100_000],
      [2_970_000, 3_000_000, 0, 0, 30_000, 30_000],
    ],
    'its entry holds exactly the tax on both parts'
  );
  await closeAll();
});

test('382: a bill in dollars, paid in two parts', async (t) => {
  const c = await returns();
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  await c.fyo.doc
    .getDoc('Party', 'Contractor')
    .then((p: Any) => p.setAndSync('currency', 'USD'));
  // 300 of goods and 100 of services, at 25,000.
  const bill = await c.bill(
    [
      ['Import', 300],
      [null, 100],
    ],
    { currency: 'USD', exchangeRate: 25_000 }
  );
  const pay = async (date: string, usd: number, rate: number) => {
    const doc = await c.add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: [
        {
          account: c.acc('331'),
          party: 'Contractor',
          foreignDebit: usd,
          exchangeRate: rate,
          referenceType: 'PurchaseInvoice',
          referenceName: bill.name,
        },
        { account: c.acc('1121'), credit: c.fyo.pesa(usd * rate) },
      ],
    });
    await doc.submit();
    return doc;
  };
  await pay('2026-08-20', 100, 25_000);
  await pay('2026-09-20', 300, 25_000);
  const goods = [];
  for (const period of ['2026-08', '2026-09']) {
    const [x] = (await c.month(period)).contractors;
    goods.push([row(x)[1], row(x.goods)[1]]);
  }
  t.deepEqual(
    goods,
    [
      [625_000, 1_875_000],
      [1_875_000, 5_625_000],
    ],
    'three quarters of each, in đồng'
  );
  await closeAll();
});

test('382: a bill in dollars and cents, paid in parts', async (t) => {
  for (const [name, lines, paid, wanted] of [
    [
      'goods alone: no services in any part',
      [['Import', 100.5]],
      [50.25, 50.25],
      [1_256_250, 1_256_250],
    ],
    [
      'three parts of goods and services',
      [
        ['Import', 300.3],
        [null, 100.1],
      ],
      [0.4, 100.4, 299.6],
      [7_500, 1_882_500, 5_617_500],
    ],
  ] as [string, [string | null, number][], number[], number[]][]) {
    const c = await returns();
    await c.answer({ party: 'Contractor', bill: null, apart: true });
    await c.fyo.doc
      .getDoc('Party', 'Contractor')
      .then((p: Any) => p.setAndSync('currency', 'USD'));
    const bill = await c.bill(lines, { currency: 'USD', exchangeRate: 25_000 });
    const months = ['2026-08', '2026-09', '2026-10'].slice(0, paid.length);
    for (const [i, usd] of paid.entries()) {
      const doc = await c.add('JournalEntry', {
        entryType: 'Journal Entry',
        date: dateFromISO(`${months[i]}-20`),
        accounts: [
          {
            account: c.acc('331'),
            party: 'Contractor',
            foreignDebit: usd,
            exchangeRate: 25_000,
            referenceType: 'PurchaseInvoice',
            referenceName: bill.name,
          },
          { account: c.acc('1121'), credit: c.fyo.pesa(usd * 25_000) },
        ],
      });
      await doc.submit();
    }
    const got = [];
    for (const [i, period] of months.entries()) {
      const [x] = (await c.month(period)).contractors;
      const goods = x.goods ? row(x.goods)[1] : row(x)[1];
      const all = paid[i] * 25_000;
      got.push(goods);
      t.ok(goods <= all, `${name}, ${period}: no more goods than was paid`);
    }
    t.deepEqual(got, wanted, name);
    await closeAll();
  }
});

test('382: the drafted payment withholds the tax of each part', async (t) => {
  for (const [name, terms, vat, cit, paid, goods, services] of [
    [
      'price with the taxes',
      {},
      50_000,
      80_000,
      3_870_000,
      [2_970_000, 3_000_000, 0, 0, 30_000, 30_000],
      [900_000, 1_000_000, 50_000, 0, 50_000, 100_000],
    ],
    [
      'price without them',
      { fctPriceIncludesTax: 'excludes', fctBorneTaxAccount: '6422' },
      55_556,
      85_859,
      4_000_000,
      [3_000_000, 3_030_303, 0, 0, 30_303, 30_303],
      [1_000_000, 1_111_111, 55_556, 0, 55_556, 111_112],
    ],
  ] as const) {
    const c = await returns();
    const party = (await c.fyo.doc.getDoc('Party', 'Contractor')) as Any;
    await party.setMultiple({
      ...terms,
      ...('fctBorneTaxAccount' in terms
        ? { fctBorneTaxAccount: c.acc('6422') }
        : {}),
    });
    await party.sync();
    const pay = drafting(c);
    await c.answer({ party: 'Contractor', bill: null, apart: true });
    const bill = await c.bill(MIXED);
    const out = await pay(bill, '2026-08-20', 4_000_000);
    t.deepEqual(
      [out.fct.vat, out.fct.cit, out.fct.paid, out.fct.goods.settled].map(vnd),
      [vat, cit, paid, 3_000_000],
      name
    );
    const words = out.fct.summary.join(' ');
    t.match(words, /Goods: 3,000,000.*No VAT\. CIT 1%/, `${name}: said`);
    t.match(words, /Services: 1,000,000.*VAT 5%/, `${name}: the services too`);
    const doc = await out.post();
    t.match(
      String(doc.userRemark),
      /3\.000\.000 là tiền hàng hóa có giá r/,
      `${name}: the approver reads it on the entry`
    );
    const r = await c.month();
    const [x] = r.contractors;
    t.deepEqual(
      [row(x.goods), row(x)],
      [goods, services],
      `${name}: the return has the same`
    );
    t.notOk(
      r.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'),
      `${name}: and the books agree with it`
    );
    const again = await c.read('create_draft_payment', out.input);
    t.deepEqual(
      [again.fct.vat, again.fct.cit].map(vnd),
      [vat, cit],
      `${name}: asked again, the same answer`
    );
    await closeAll();
  }
});

test('382: too much was withheld before the answer', async (t) => {
  const c = await returns();
  const pay = drafting(c);
  const bill = await c.bill(MIXED);
  const first = await pay(bill, '2026-08-20', 4_000_000);
  const doc = await first.post();
  const said = async () =>
    (await c.month()).issues.find((i: Any) => i.code === 'LEDGER_DIFFERS')
      ?.message;
  t.equal(await said(), undefined, 'nobody has said: it agrees');
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  t.match(
    String(await said()),
    /For Contractor, more is withheld .* cancel it and enter it again/,
    'the way back is in the notice'
  );
  await doc.cancel();
  const again = await pay(bill, '2026-08-20', 3_720_931);
  t.ok(
    Math.abs(vnd(again.fct.paid) - vnd(first.fct.paid)) <= 1,
    `the bank’s amount stays: ${again.fct.paid}`
  );
  await again.post();
  t.equal(await said(), undefined, 'and it agrees again');
  // Too little by hand isn't that.
  await c.entry('2026-08-25', [
    ['331', 100_000, bill.name],
    ['1121', -100_000],
  ]);
  t.match(String(await said()), /differs from the return/, 'too little');
  t.notOk(/enter it again/.test(String(await said())), 'has no such advice');
  t.notOk(/that is rounding/.test(String(await said())), 'nor is it rounding');
  await closeAll();
  // Nor is too much when no answer changed the tax.
  const other = await returns();
  await other.entry('2026-08-20', [
    ['331', 1_000_000],
    ['33311', -60_000],
    ['3334', -50_000],
    ['1121', -890_000],
  ]);
  const words = (await other.month()).issues.find(
    (i: Any) => i.code === 'LEDGER_DIFFERS'
  )?.message;
  t.match(String(words), /60,000|60000/, 'too much by hand');
  t.notOk(/enter it again/.test(String(words)), 'has no such advice either');
  await closeAll();
});

test('382: drafts for parts of a bill add up', async (t) => {
  const c = await returns();
  const pay = drafting(c);
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const bill = await c.bill(MIXED);
  let goods = 0;
  for (const [day, amount] of [
    ['10', 1_333_333],
    ['11', 1_333_333],
    ['12', 1_333_334],
  ] as const) {
    const out = await pay(bill, `2026-08-${day}`, amount);
    goods += vnd(out.fct.goods.settled);
    await out.post();
  }
  t.equal(goods, 3_000_000, 'all of the goods, once');
  const r = await c.month();
  t.equal(row(r.contractors[0].goods)[1], 3_000_000, 'on the return too');
  const said = String(
    r.issues.find((i: Any) => i.code === 'LEDGER_DIFFERS')?.message
  );
  t.match(said, /50001/, 'three taxes rounded for themselves: 1 đồng more');
  t.match(said, /For Contractor, that is rounding/, 'said to be that');
  t.notOk(/enter it again/.test(said), 'and nothing to cancel');
  await closeAll();
});

test('382: a draft when nobody has said, or the answer is no', async (t) => {
  const c = await returns();
  const pay = drafting(c);
  const bill = await c.bill(MIXED);
  const unsaid = await pay(bill, '2026-08-20', 4_000_000);
  const says = (out: Any) =>
    out.fct.summary.filter((x: string) =>
      /imported goods|aren't split/.test(x)
    );
  t.deepEqual(
    [unsaid.fct.vat, unsaid.fct.cit].map(vnd),
    [200_000, 200_000],
    'one rate for the whole'
  );
  t.equal(says(unsaid).length, 1, 'it says what the answer is worth');
  t.match(says(unsaid)[0], /270,000 less/, 'in đồng');
  const plain = await c.bill([[null, 4_000_000]]);
  t.deepEqual(
    says(await pay(plain, '2026-08-20', 4_000_000)),
    [],
    'nothing imported: nothing to ask'
  );
  await c.answer({ party: 'Contractor', bill: null, apart: false });
  t.deepEqual(says(await pay(bill, '2026-08-21', 4_000_000)), [], 'no is no');
  await c.answer({ party: 'Contractor', bill: null, apart: true });
  const party = (await c.fyo.doc.getDoc('Party', 'Contractor')) as Any;
  await party.setAndSync('fctCitLine', 'servicesWithGoodsUnsplit');
  const both = await pay(bill, '2026-08-22', 4_000_000);
  t.notOk(both.fct.goods, 'with the unsplit rate: not split');
  t.match(says(both)[0], /aren't split/, 'and said');
  await closeAll();
});
