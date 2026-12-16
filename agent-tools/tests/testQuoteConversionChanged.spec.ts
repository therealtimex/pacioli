/**
 * Issue 190: an invoice made from a quote keeps the quote's quantities.
 *
 * A quote line in another unit was copied as "2 Crate" and the factor taken
 * from the item again, so a conversion changed since gave the customer
 * another quantity at the same total, with nothing said. Pinned: changed,
 * removed and not changed, up to posting and its shipment; an order made from the quote;
 * a price in boxes of 12 that doesn't divide. And an order line given at
 * 0.00, which was saved at the item's rate.
 */
import test from 'tape';
import { Any, company, enteredAs, line } from './stockUnitsCompany';

test('an invoice and an order from a quote, after the conversion changed', async (t) => {
  const c = await company();
  try {
    await c.write('create_unit', { name: 'Crate', whole: true });
    let n = 0;
    for (const [unit, holds, rate, perUnit] of [
      ['Kg', 4, '40.00', 80],
      ['Unit', 12, '100.00', 200],
    ] as [string, number, string, number][])
      for (const [change, factor] of [
        ['as it was', holds],
        ['ten times as many', holds * 10],
        ['half as many', holds / 2],
        ['removed', null],
      ] as [string, number | null][]) {
        const item = `Good ${++n}`;
        const what = `2 crates of ${holds} ${unit}, conversion ${change}`;
        await c.item(item, unit);
        const units = (f: number | null) =>
          c.write('set_item_units', {
            item,
            conversions: f ? [{ unit: 'Crate', factor: f }] : [],
          });
        await units(holds);
        const quote = await c.write('create_draft_quote', {
          party: 'Buyer',
          date: '2026-03-04',
          items: [line(item, { quantity: 2, unit: 'Crate', rate })],
        });
        await units(factor);
        const made = await c.write('convert_quote_to_invoice', {
          quote: quote.name,
          date: '2026-03-05',
        });
        const { name } = made.invoice;
        const as = [[2 * holds, unit, 2, 'Crate', holds]];
        t.deepEqual(
          [
            await enteredAs(c.fyo, 'SalesInvoiceItem', name),
            Number(made.invoice.grandTotal),
            made.totalsDiffer,
          ],
          [as, perUnit, []],
          `${what}: invoiced as quoted`
        );
        await c.post('SalesInvoice', name);
        t.deepEqual(
          await enteredAs(c.fyo, 'SalesInvoiceItem', name),
          as,
          'and posted so'
        );
        const shipment = await c.write('draft_shipment_from_invoice', {
          invoice: name,
          date: '2026-03-06',
          location: 'Dock',
        });
        const [[moved]] = await enteredAs(c.fyo, 'ShipmentItem', shipment.name);
        t.equal(moved, 2 * holds, 'and that many are left to ship');
        const { order } = await c.write('convert_quote_to_order', {
          quote: quote.name,
          date: '2026-03-05',
        });
        const read = (await c.order(order?.name ?? order)).order;
        t.deepEqual(
          [read.lines[0].quantity, Number(read.grandTotal)],
          [2 * holds, perUnit],
          'an order from it: the same'
        );
      }
  } finally {
    await c.fyo.close();
  }
});

test('an order line given at 0.00 stays at 0.00', async (t) => {
  const c = await company();
  try {
    await c.item('Gift', 'Kg');
    await c.item('Bolt', 'Unit');
    const total = async (name: string) => {
      const { order } = await c.order(name);
      return [order.lines.map((l: Any) => l.rate), order.grandTotal];
    };
    for (const side of ['sales', 'purchase']) {
      const { name } = await c.write(`create_draft_${side}_order`, {
        party: side === 'sales' ? 'Buyer' : 'Maker',
        date: '2026-03-04',
        items: [line('Gift', { quantity: 5, rate: '0.00' }), line('Bolt')],
      });
      const free = [['0.00', '10.00'], '200.00'];
      t.deepEqual(await total(name), free, `${side}: 5 at 0.00, 20 at 10.00`);
      await c.write('confirm_order', { order: name });
      t.deepEqual(await total(name), free, 'confirmed so');
      await c.item(`Extra ${side}`, 'Kg');
      await c.write('amend_order', {
        order: name,
        lines: [
          { item: `Extra ${side}`, quantity: 3, rate: '0.00', tax: null },
        ],
      });
      t.deepEqual(
        await total(name),
        [['0.00', '10.00', '0.00'], '200.00'],
        'a line added at 0.00'
      );
    }
    // A line that names no rate still takes its item's, as the form needs.
    const doc = c.fyo.doc.getNewDoc('SalesOrder', {
      party: 'Buyer',
      date: new Date('2026-03-04'),
    }) as Any;
    await doc.append('items', { item: 'Bolt', transferQuantity: 2 });
    await doc.append('items', {
      item: 'Gift',
      transferQuantity: 2,
      rate: c.fyo.pesa(0),
    });
    await doc.sync();
    t.deepEqual(
      await total(doc.name),
      [['10.00', '0.00'], '20.00'],
      'none given: 10.00; 0.00 given: 0.00'
    );
    const quote = await c.write('create_draft_quote', {
      party: 'Buyer',
      date: '2026-03-04',
      items: [line('Gift', { quantity: 5, rate: '0.00' })],
    });
    const { order } = await c.write('convert_quote_to_order', {
      quote: quote.name,
      date: '2026-03-05',
    });
    t.deepEqual(
      await total(order?.name ?? order),
      [['0.00'], '0.00'],
      'quoted at 0.00, ordered at 0.00'
    );
  } finally {
    await c.fyo.close();
  }
});
