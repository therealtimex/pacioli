/**
 * A closed order's "left" column: only what can still be invoiced from it,
 * never what is no longer expected.
 */
import test from 'tape';
import { closedLeft, closedLeftKey } from '../src/lib/orders';
import type { OrderView } from '../src/lib/orders';
import en from '../src/locales/en';
import pl from '../src/locales/pl';
import vi from '../src/locales/vi';

const order = (schemaName: string, units: number) =>
  ({
    schemaName,
    deliveredNotInvoiced: units
      ? { goods: [{ orderItem: 'a', item: 'Tea', units }], services: [] }
      : undefined,
  } as unknown as OrderView);

test('a closed order: what is left to invoice, per line', (t) => {
  for (const [schema, some, none] of [
    ['SalesOrder', 'invoice', 'noInvoice'],
    ['PurchaseOrder', 'bill', 'noBill'],
  ]) {
    const four = order(schema, 4);
    t.equal(closedLeft(four, 'a'), 4);
    t.equal(closedLeft(four, 'b'), 0, 'another line has nothing');
    t.equal(closedLeft(order(schema, 0), 'a'), 0);
    t.equal(closedLeftKey(four, 'a'), `orders.closedLeft.${some}`);
    t.equal(closedLeftKey(four, 'b'), `orders.closedLeft.${none}`);
    for (const words of [en, vi, pl] as unknown as Record<string, unknown>[]) {
      const flat = JSON.stringify(words);
      t.ok(flat.includes(`orders.closedLeft.${some}`));
      t.ok(flat.includes(`orders.closedLeft.${none}`));
    }
  }
  t.end();
});
