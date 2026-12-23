/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 301: which part of a bill belongs to goods that left in a later
 * financial year, and which units those are in their lot. Read-only.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { yearMovePlan } from 'models/inventory/yearMove';
import { closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const OFF = { tax: null, itemDiscountPercent: 10 };
const planOf = async (g: Goods, receipt: Doc, bill: Doc) => {
  const p = await yearMovePlan(g.fyo, receipt.name!, bill.name!);
  return (
    p && {
      date: p.date,
      amount: p.amount.float,
      years: p.years.map((y) => [
        y.date,
        y.parts.map((x) => [
          x.outflow,
          x.location,
          x.units,
          x.after,
          x.amount.float,
          x.to.account,
        ]),
      ]),
      left: p.left.map((x) => [x.outflow, x.why, x.amount.float]),
    }
  );
};

for (const m of METHODS) {
  const start = async (quantity = 10, calendarYear = true) => {
    const g = await goods(m);
    // As made, its year is July to June.
    if (calendarYear)
      await (
        await g.fyo.doc.getDoc('AccountingSettings')
      ).setAndSync({
        fiscalYearStart: day('2026-01-01'),
        fiscalYearEnd: day('2026-12-31'),
      });
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity, rate: 100000 }],
      '2026-12-01'
    );
    return { g, a, r, cogs: g.acc('632') };
  };

  test(`#301 ${m}: only what left in a later year`, async (t) => {
    const { g, a, r, cogs } = await start(20);
    await g.ship(a, '2026-12-10', 3);
    await g.ship(a, '2026-12-31', 2);
    const s1 = await g.ship(a, '2027-01-05', 4);
    const used = await g.issue(a, '2027-01-03', 1);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    t.deepEqual(await planOf(g, r, bill), {
      date: '2026-12-30',
      amount: -50000,
      years: [
        [
          '2027-01-03',
          [
            [used.name, g.location, 1, 2, -10000, g.acc('6422')],
            [s1.name, g.location, 4, 3, -40000, cogs],
          ],
        ],
      ],
      left: [],
    });
  });

  test(`#301 ${m}: nothing to move`, async (t) => {
    const { g, a, r } = await start();
    await g.ship(a, '2026-12-10', 3);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    t.equal(await planOf(g, r, bill), null, 'all of it left in its own year');
    // Sold in January after the bill was entered: the sale has its price.
    await g.ship(a, '2027-01-05', 4);
    t.equal(await planOf(g, r, bill), null);
  });

  test(`#301 ${m}: a year from July to June`, async (t) => {
    const { g, a, r } = await start(10, false);
    await g.ship(a, '2027-01-05', 4);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    t.equal(await planOf(g, r, bill), null, 'January is in the same year');
  });

  test(`#301 ${m}: a household is taxed by the calendar year`, async (t) => {
    const g = await goods(m, 'household');
    await (
      await g.fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({
      fiscalYearStart: day('2026-07-01'),
      fiscalYearEnd: day('2027-06-30'),
    });
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    await g.ship(a, '2027-01-05', 4);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    const p = await yearMovePlan(g.fyo, r.name!, bill.name!);
    t.deepEqual(
      p?.years.map((y) => y.date),
      ['2027-01-05'],
      'whatever year its books have'
    );
  });

  test(`#301 ${m}: the first day of all its goods`, async (t) => {
    const g = await goods(m);
    await (
      await g.fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({
      fiscalYearStart: day('2026-01-01'),
      fiscalYearEnd: day('2026-12-31'),
    });
    const [a, b] = [await g.item(), await g.item()];
    const r = await g.receive(
      [a, b].map((item) => ({ item, quantity: 10, rate: 100000 })),
      '2026-12-02'
    );
    await g.ship(b, '2027-01-04', 2);
    await g.ship(a, '2027-01-06', 3);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF, [b]: OFF });
    const p = await yearMovePlan(g.fyo, r.name!, bill.name!);
    t.deepEqual(
      p?.years.map((y) => [y.date, y.parts.length]),
      [['2027-01-04', 2]]
    );
  });

  test(`#301 ${m}: two bills of one receipt, one sale`, async (t) => {
    const { g, a, r, cogs } = await start();
    const s = await g.ship(a, '2027-01-05', 8);
    const one = await g.billOf(r, '2026-12-29', {
      [a]: { ...OFF, quantity: 5 },
    });
    // The tools draft one bill per receipt; the books may hold two.
    const two = await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        account: g.acc('331'),
        date: day('2026-12-30'),
        backReference: r.name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          quantity: 5,
          rate: 100000,
          itemDiscountPercent: 10,
        },
      ]
    );
    t.deepEqual(
      [(await planOf(g, r, one))?.years, (await planOf(g, r, two))?.years],
      [
        // 2 of the 10 are left, with the first bill's part. The second is for
        // the others, which were sold (issue 346).
        [['2027-01-05', [[s.name, g.location, 3, 0, -30000, cogs]]]],
        [['2027-01-05', [[s.name, g.location, 5, 3, -50000, cogs]]]],
      ],
      'each has its own units of the sale'
    );
  });

  test(`#301 ${m}: moved in December, sold from there in January`, async (t) => {
    const { g, a, r, cogs } = await start();
    await g.move(a, '2026-12-20', 6);
    const s = await g.ship(a, '2027-01-05', 2, 'Kho 2');
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    t.deepEqual((await planOf(g, r, bill))?.years, [
      ['2027-01-05', [[s.name, 'Kho 2', 2, 0, -20000, cogs]]],
    ]);
  });

  test(`#301 ${m}: moved or made into others in January: named`, async (t) => {
    const { g, a, r } = await start();
    const product = await g.item();
    await g.move(a, '2027-01-04', 6);
    const s = await g.ship(a, '2027-01-05', 2, 'Kho 2');
    const make = await g.post(
      'StockMovement',
      { movementType: 'Manufacture', date: day('2027-01-06') },
      [
        { item: a, fromLocation: g.location, quantity: 1, rate: 100000 },
        { item: product, toLocation: g.location, quantity: 1, rate: 100000 },
      ]
    );
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    t.deepEqual(await planOf(g, r, bill), {
      date: '2026-12-30',
      amount: 0,
      years: [],
      left: [
        [s.name, 'moved', -20000],
        [make.name, 'made', -10000],
      ],
    });
  });

  test(`#301 ${m}: VAT that can't be deducted, the other way`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const s = await g.ship(a, '2027-01-05', 4);
    const bill = await g.billOf(r, '2026-12-30', { [a]: {} });
    t.deepEqual((await planOf(g, r, bill))?.years, [
      ['2027-01-05', [[s.name, g.location, 4, 0, 40000, g.acc('632')]]],
    ]);
  });
}

test('close', closeAll);
