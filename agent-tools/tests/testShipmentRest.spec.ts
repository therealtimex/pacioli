/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A shipment that is invoiced only in part: the next invoice drafted from it is
 * for the rest. left = shipped - came back - invoiced + credited units whose
 * goods came back. Every expected figure was worked out by hand first.
 */
import test from 'tape';
import { company, SI, told } from './shipmentRestCompany';
import type { Line } from './shipmentRestCompany';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';

test('the rest of a shipment: units, notes and goods back', async (t) => {
  const c = await company();
  const rest = async (steps: (x: Any, s: string) => Promise<unknown>) => {
    const x = await c.sale({});
    const s = await x.ship([[7, 1000]]);
    await steps(x, s);
    return told(x.ask(s));
  };
  t.equal(await rest((x, s) => x.invoice(s, [4])), '3 at 1000', '4 of 7');
  t.equal(
    await rest(async (x, s) => {
      await x.invoice(s, [4]);
      await x.back(s, 1);
    }),
    '2 at 1000',
    'one that was not invoiced came back'
  );
  const again = await rest(async (x, s) => {
    await x.invoice(s, [4]);
    await x.invoice(s);
  });
  t.ok(/7 of 7 are invoiced, nothing is left/.test(again), again);
  const cheaper = await rest(async (x, s) => {
    const bill = await x.invoice(s, [7]);
    await c.post(SI, await x.credit(bill, 1));
  });
  t.ok(/took 1 off, and those goods didn't come back/.test(cheaper), cheaper);
  const waiting = await rest(async (x, s) =>
    x.credit(await x.invoice(s, [4]), 1)
  );
  t.ok(/^shipment: .*Post or discard .* first/.test(waiting), waiting);
  t.equal(
    await rest(async (x, s) => c.post(SI, await x.invoice(s, [4]), 'cancel')),
    '7 at 1000',
    'a cancelled invoice counts for nothing'
  );
  const x = await c.sale({});
  const s = await x.ship([[7, 1000]]);
  await x.invoice(s, [4]);
  const undated = await told(x.ask(s, { date: undefined }));
  t.ok(/^date: Some of .* is invoiced already/.test(undated), undated);
  await closeAll();
  t.end();
});

test('a rest by weight: under 1% it asks first', async (t) => {
  const c = await company();
  const rest = async (kg: number, invoiced: number, more = {}) => {
    const x = await c.sale({ unit: 'Kg' });
    const s = await x.ship([[kg, 1000]]);
    await x.invoice(s, [invoiced]);
    return told(x.ask(s, more));
  };
  const small = await rest(7.002, 7);
  t.ok(/0\.002 are left.*less than 1%.*restIsDue/.test(small), small);
  t.equal(await rest(7.002, 7, { restIsDue: true }), '0.002 at 1000');
  // 1% of 57 is a hair more than 0.57 in floating point.
  t.equal(await rest(57, 56.43), '0.57 at 1000', 'exactly 1% is named');
  const over = await rest(6.998, 7);
  t.ok(/nothing is left/.test(over), over);
  await closeAll();
  t.end();
});

test('two prices, batches, dollars and an order', async (t) => {
  const c = await company();
  const two: Line[] = [
    [3, 1000],
    [4, 2000],
  ];
  const at = async (units: number[]) => {
    const x = await c.sale({});
    const s = await x.ship(two);
    await x.invoice(s, units);
    return told(x.ask(s));
  };
  t.equal(await at([2, 4]), '1 at 1000');
  t.equal(await at([2, 1]), '1 at 1000,3 at 2000');
  t.equal(await at([0, 3]), '3 at 1000,1 at 2000');

  const b = await c.sale({ batches: ['L1', 'L2'] });
  const batches = await b.ship([
    [5, 1000, 'L1'],
    [2, 1000, 'L2'],
  ]);
  await b.invoice(batches, [3, 2]);
  const { items } = await b.ask(batches);
  t.deepEqual(
    items.map((l: Any) => [l.quantity, l.batch]),
    [[2, 'L1']]
  );

  const d = await c.sale({ usd: true });
  const dollars = await d.ship([
    [3, 254000],
    [4, 508000],
  ]);
  await d.invoice(dollars, [2, 1]);
  const drafted = await d.ask(dollars);
  t.equal(await told(drafted), '1 at 10,3 at 20', 'each at its price');
  await c.write('discard_draft', { schemaName: SI, name: drafted.name });
  await d.invoice(dollars, undefined, { exchangeRate: '25500' });
  t.ok(/7 of 7 are invoiced/.test(await told(d.ask(dollars))), 'another rate');

  const near = await c.sale({ usd: true });
  const close = await near.ship([
    [3, 254000],
    [4, 254001],
  ]);
  await near.invoice(close, [2, 0]);
  const unsure = await told(near.ask(close));
  t.ok(/the books don't say at which of these prices/.test(unsure), unsure);

  const o = await c.sale({});
  const order = await o.order();
  const s = await o.ofOrder(order, 'shipment', 7);
  await o.invoice(s, [4]);
  await o.ofOrder(order, 'invoice', 2);
  t.equal(await told(o.ask(s)), '1 at 1000', '4 from it, 2 from its order');
  await closeAll();
  t.end();
});
