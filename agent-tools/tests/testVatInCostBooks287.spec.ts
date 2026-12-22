/**
 * Issues 287, 221 (task wo1): what reads a cost that has the supplier's VAT, or
 * a discount, in it. The stock books of Circulars 58 and 152 (S2c-DNSN,
 * S2d-HKD) price what goes out from what came in with the bill's change; a
 * prepaid cost and a fixed asset are at what was posted, VAT included.
 *
 * By hand: 10 units at 100,000, 4 sold. With 10% VAT in the cost each is
 * 110,000: in 1,100,000, out 440,000, left 660,000. With 10% off, 90,000: in
 * 900,000, out 360,000, left 540,000.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { Any, closeAll, LINE, make, PI, status, group } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };
const n = (v: unknown) => (v === '' ? null : Number(v));
/** S2c-DNSN's rows as [document, in, out, on hand], by value. */
const stockBook = async (g: Goods, period = AUGUST) => {
  const b = await g.read('get_accounting_book', {
    book: 'VN-S2c-DNSN',
    ...period,
  });
  return {
    ties: b.checks.every((c: Any) => c.ties),
    rows: b.sections.flatMap((s: Any) =>
      s.rows.map((r: Any) => [
        r.reference?.referenceName ?? r.kind,
        n(r.cells.inQuantity),
        n(r.cells.inValue),
        n(r.cells.outValue),
        n(r.cells.balanceValue),
      ])
    ),
  };
};

const BILLS = {
  VAT: { line: {}, each: 110000 },
  discount: { line: { tax: null, itemDiscountPercent: 10 }, each: 90000 },
};
for (const method of METHODS)
  for (const kind of ['VAT', 'discount'] as const)
    test(`${method}, ${kind}: S2c-DNSN has it in what came in`, async (t) => {
      const { line, each } = BILLS[kind];
      const g = await goods(method, kind === 'VAT' ? 2 : 4);
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-08-01'
      );
      const bill = await g.billOf(r, '2026-08-02', { [a]: line });
      const sold: Doc = await g.ship(a, '2026-08-03', 4);
      const { rows, ties } = await stockBook(g);
      t.deepEqual(rows, [
        ['opening', null, null, null, 0],
        [r.name, 10, 1000000, null, 1000000],
        [bill.name, null, 10 * each - 1000000, null, 10 * each],
        [sold.name, null, null, 4 * each, 6 * each],
        ['total', 10, 10 * each, 4 * each, null],
        ['priceDifference', null, null, 0, null],
        ['closing', null, null, null, 6 * each],
      ]);
      t.ok(ties, 'the stock accounts’ balance');
      t.equal((await g.balances('1561'))['1561'], 6 * each);
    });

for (const method of METHODS)
  test(`${method}: the bill comes a month after its goods`, async (t) => {
    const g = await goods(method);
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-08-01'
    );
    await g.ship(a, '2026-08-20', 4);
    const bill = await g.billOf(r, '2026-09-02', { [a]: {} });
    await g.ship(a, '2026-09-03', 6);
    const { rows, ties } = await stockBook(g, {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
    t.deepEqual(
      rows.filter((x: unknown[]) => x[0] !== 'opening').map((x: Any) => x[2]),
      [60000, null, 60000, null, null],
      `${bill.name}: the part of the goods still there`
    );
    t.equal(rows[rows.length - 1][4], 0, 'nothing left, at nothing');
    t.ok(ties);
  });

test('a household: S2d-HKD and its settlement say the same', async (t) => {
  for (const [line, each] of [
    [{}, 110000],
    [{ itemDiscountPercent: 20 }, 88000],
  ] as const) {
    const g = await goods('FIFO', 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-08-01'
    );
    await g.billOf(r, '2026-08-02', { [a]: line });
    await g.ship(a, '2026-08-03', 4);
    const book = await g.read('get_accounting_book', {
      book: 'VN-S2d-HKD',
      ...AUGUST,
    });
    const [s] = book.sections;
    const totals = [10 * each, 4 * each, 6 * each];
    t.deepEqual([s.debit, s.credit, s.closing].map(Number), totals, 'S2d');
    const x = await g.read('get_household_income_settlement', { year: 2026 });
    const row = x.sectionB.rows.find((b: Any) => b.item === a);
    t.deepEqual(
      [row.in, row.out, row.closing].map(Number),
      totals,
      'the settlement'
    );
  }
});

for (const [name, open] of [
  ['group 2', () => make('micro', group(2), false)],
  ['a household', () => make('household', status('taxableIncome'), false)],
] as const)
  test(`${name}: a prepaid cost and a fixed asset, VAT included`, async (t) => {
    const c = await open();
    const on = async (account: string, rate: string) => {
      const b = c.fyo.doc.getNewDoc(PI, {
        party: 'NCC',
        date: day('2026-08-01'),
        account: c.acc('331'),
      });
      await b.append('items', {
        ...LINE,
        rate: Number(rate),
        account: c.acc(account),
      });
      await b.sync();
      await b.submit();
      return b.name as string;
    };
    const prepaid = await on('242', '12000000');
    const s = await c.write('create_allocation_schedule', {
      code: 'CPTT',
      kind: 'Prepaid Expense',
      sourceType: PI,
      sourceName: prepaid,
      balanceAccount: c.acc('242'),
      targetAccount: c.acc('6422'),
      months: 12,
    });
    t.deepEqual(
      [s.total, s.monthly].map(Number),
      [13200000, 1100000],
      'spread at what was posted'
    );
    await on('2111', '36000000');
    const asset = (code: string, cost: string) =>
      c.write('create_fixed_asset', {
        code,
        name: 'Máy',
        inServiceDate: '2026-08-01',
        cost,
        usefulLifeMonths: 36,
        assetAccount: c.acc('2111'),
        accumulatedDepreciationAccount: c.acc('2141'),
        depreciationExpenseAccount: c.acc('6422'),
      });
    await asset('TS', '39600000');
    const register = await c.read('get_fixed_asset_register', {
      asOf: '2026-08-31',
    });
    t.ok(register.ledger.ties, 'the register at the price with VAT ties');
  });

test('close', closeAll);
