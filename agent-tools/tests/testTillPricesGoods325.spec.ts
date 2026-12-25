/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325 with goods from stock: they leave after their sale has posted, and
 * that must not give the sale the new price either (issue 384). Ten pieces
 * bought at 60,000, sold at 100,000 less 10%. Synthetic.
 */
import test from 'tape';
import type { Test } from 'tape';
import { recordReturn } from '../till/tillWrites';
import { shop } from './tillPrices325';
import type { Any } from './tillPrices325';

for (const method of ['FIFO', 'MovingAverage']) {
  const c = shop(`${__filename}-${method}`);
  const says = (what: string) => `325, goods, ${method}: ${what}`;
  const toFive = (name: string) =>
    c.write('update_pricing_rule', {
      name,
      discount: { kind: 'percentage', value: '5' },
    });

  test(says('setup'), async (t) => {
    await c.setup();
    await c.fyo.singles.InventorySettings!.setAndSync(
      'valuationMethod',
      method
    );
    t.pass('a shop with a till and a stock room');
  });

  /** The pieces left of `item`, and what they cost. */
  const left = async (item: string) => {
    const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity'],
      filters: { item },
    })) as Any[];
    return rows.reduce((a: number, r) => a + Number(r.quantity), 0);
  };
  /** What the goods of a sale or return cost, as its shipment posted it. */
  const cost = async (invoice: string) => {
    const [shipment] = (await c.fyo.db.getAllRaw('Shipment', {
      fields: ['name', 'submitted'],
      filters: { backReference: invoice },
    })) as Any[];
    if (!shipment?.submitted) return null;
    const rows = (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: shipment.name },
    })) as Any[];
    return rows
      .filter((r) => String(r.account).startsWith('632'))
      .reduce((a: number, r) => a + Number(r.debit) - Number(r.credit), 0);
  };
  /** The posted line, as the file has it now. */
  const line = async (invoice: string) => {
    const doc = (await c.fyo.doc.getDoc('SalesInvoice', invoice, {
      skipDocumentCache: true,
    })) as Any;
    const [its] = doc.items;
    return [its.quantity, its.rate.float, its.itemDiscountPercent];
  };
  async function posts(t: Test, batch: string) {
    const d = await c.decide(batch);
    t.equal(d.status, 200, JSON.stringify(d.payload).slice(0, 300));
    const out = await c.post(batch);
    t.equal(out?.complete, true, out?.stoppedAt?.error);
  }
  const giveBack = async (session: string, sale: string, item: string) => {
    const { sale: back } = (await recordReturn(c.fyo, session, {
      idempotencyKey: c.key(),
      draftedBy: 'Mai',
      returnAgainst: sale,
      lines: [{ item, quantity: 1 }],
      refundMethod: 'Cash',
    })) as Any;
    return back.invoice as string;
  };

  test(says('sold, the rule changed, posted, given back'), async (t) => {
    const item = await c.goods(10);
    const rule = await c.rule(item);
    const s = await c.open();
    const sale = await c.sell(s, [[item, 2]]);
    const as = await line(sale);
    await toFive(rule);
    const batch = await c.close(s);
    const seen = await c.batchOf(batch);
    t.deepEqual(
      [seen.pricesPaid?.map((p: Any) => p.sales), c.salesRefused(seen)],
      [[[sale]], []],
      'its approver is told, and nothing stops it'
    );
    await posts(t, batch);
    t.deepEqual(await c.booked(sale), {
      total: 180000,
      income: 180000,
      posted: true,
    });
    t.deepEqual(await line(sale), as, 'its line, after its goods have left');
    t.deepEqual([await left(item), await cost(sale)], [8, 120000]);

    // One piece, then the other: each at the price paid.
    const next = await c.open();
    const first = await giveBack(next, sale, item);
    c.drawer.add(-90000);
    const second = await giveBack(next, sale, item);
    c.drawer.add(-90000);
    await posts(t, await c.close(next));
    for (const back of [first, second]) {
      t.equal((await c.booked(back)).total, -90000, 'what was paid');
      t.equal(await cost(back), -60000, 'what the piece had cost');
    }
    t.equal(await left(item), 10, 'all are back');
    t.deepEqual(await line(sale), as, 'and its line is as it was');
  });

  test(says('a coupon switched off after the sale'), async (t) => {
    const item = await c.goods(10);
    const rule = await c.rule(item, 'percentage', '10', { couponOnly: true });
    const code = `HANG${method}`.toUpperCase();
    await c.write('create_coupon_code', {
      code,
      name: code,
      pricingRule: rule,
      validFrom: '2026-01-01',
      validTo: '2099-12-31',
      maximumUse: 1,
    });
    const s = await c.open();
    const sale = await c.sell(s, [[item, 1]], { coupon: code });
    const as = await line(sale);
    await c.write('update_coupon_code', { code, enabled: false });
    await posts(t, await c.close(s));
    t.equal((await c.booked(sale)).total, 90000);
    t.deepEqual(await line(sale), as);
    t.deepEqual([await left(item), await cost(sale)], [9, 60000]);
  });

  test(says('its batch stops before the goods, then posts on'), async (t) => {
    const item = await c.goods(1);
    const rule = await c.rule(item);
    const s = await c.open();
    const sale = await c.sell(s, [[item, 1]]);
    const as = await line(sale);
    const batch = await c.close(s);
    t.equal((await c.decide(batch)).status, 200);
    await c.moveGoods(item, -1);
    const stopped = await c.post(batch);
    t.equal(stopped?.complete, false, 'the piece is gone');
    t.deepEqual(
      [(await c.booked(sale)).posted, await cost(sale)],
      [true, null],
      'the sale has posted, its goods have not left'
    );
    await toFive(rule);
    await c.moveGoods(item, 1);
    const out = await c.post(batch);
    t.equal(out?.complete, true, out?.stoppedAt?.error);
    t.equal((await c.booked(sale)).total, 90000);
    t.deepEqual(await line(sale), as, 'the price paid');
    t.deepEqual([await left(item), await cost(sale)], [0, 60000]);
  });

  test(says('cleanup'), () => c.cleanup());
}
