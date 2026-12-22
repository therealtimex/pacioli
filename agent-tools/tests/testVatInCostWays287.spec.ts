/**
 * Issue 287 part 2 (task wo1): bills in a foreign currency, and VAT as the
 * supplier stated it. Each bill is recorded in a company that can't deduct
 * its VAT and in one that can. What is owed, and what the bill says, are the
 * same in both; what the second has on 1331, the first has in its cost.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { vatInCostNote } from '../vatInCost';
import { Any, closeAll, PI } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const abroad = async (g: Goods) => {
  await g.fyo.doc
    .getNewDoc('Party', {
      name: 'Ngoài',
      role: 'Supplier',
      currency: 'USD',
      defaultAccount: g.acc('331'),
    })
    .sync();
};
const service = async (g: Goods, head: Any, lines: Any[], taxes?: Any[]) => {
  const b = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: day('2026-08-05'),
    account: g.acc('331'),
    ...head,
  }) as Invoice;
  for (const l of lines)
    await b.append('items', {
      item: 'Dịch vụ',
      quantity: 1,
      account: g.acc('6422'),
      tax: 'VAT-10-IN',
      ...l,
    });
  if (taxes) await b.set('taxes', taxes);
  await b.sync();
  await b.submit();
  return b;
};
const said = (b: Invoice) => [
  b.grandTotal!.float,
  b.baseGrandTotal!.float,
  b.outstandingAmount!.float,
  (b.taxes ?? []).map((r) => r.amount!.float),
];
/** Both companies, one that can't deduct first. */
const both = async <T>(run: (g: Goods) => Promise<T>) => [
  await run(await goods('FIFO', 2)),
  await run(await goods('FIFO', 3)),
];

test('a service in USD: the VAT at the bill’s rate', async (t) => {
  const [cost, deducts] = await both(async (g) => {
    await abroad(g);
    const b = await service(g, { party: 'Ngoài', exchangeRate: 25431 }, [
      { rate: 33.33 },
      { rate: 66.67, account: g.acc('6421') },
    ]);
    const gl = await g.gl(b);
    await (await g.doc(PI, b.name!)).cancel();
    return {
      said: said(b),
      gl,
      after: await g.balances('1331', '642', '331'),
    };
  });
  t.deepEqual(cost.said, deducts.said, 'the bill says the same');
  t.equal(cost.gl['331'], deducts.gl['331'], 'the same is owed');
  t.ok(deducts.gl['1331'] > 0);
  t.notOk('1331' in cost.gl, 'nothing on 1331');
  t.equal(
    cost.gl['6421'] + cost.gl['6422'],
    deducts.gl['6421'] + deducts.gl['6422'] + deducts.gl['1331'],
    'in the cost, to the đồng'
  );
  for (const x of [cost, deducts])
    t.deepEqual(x.after, { 1331: 0, 642: 0, 331: 0 }, 'cancelled: nothing');
});

test('VAT as the supplier stated it, a đồng off the rate', async (t) => {
  const [cost, deducts] = await both(async (g) => {
    const b = await service(
      g,
      {},
      [{ rate: 333333 }, { rate: 333333, account: g.acc('6421') }],
      [
        {
          account: g.acc('1331'),
          rate: 10,
          statedAmount: g.fyo.pesa(66668),
        },
      ]
    );
    return { said: said(b), gl: await g.gl(b) };
  });
  t.deepEqual(cost.said, deducts.said);
  t.equal(deducts.gl['1331'], 66668, 'posted as stated');
  t.deepEqual(
    cost.gl,
    { 331: -733334, 6421: 366667, 6422: 366667 },
    'half of it on each line'
  );
});

for (const method of METHODS)
  for (const [rate, left] of [
    // 10 at 4 USD: the bill is at 25,500. Received at the same rate, then at
    // 25,000, so the price is 20,000 lower as well.
    [102000, 0],
    [100000, 122000],
  ])
    test(`${method}: goods in USD, received at ${rate}`, async (t) => {
      const CODES = ['1561', '632', '3389', '331', '1331'];
      const run = async (taxGroup: number) => {
        const g = await goods(method, taxGroup);
        await abroad(g);
        const a = await g.item();
        const r = await g.post(
          'PurchaseReceipt',
          { party: 'Ngoài', date: day('2026-08-01') },
          [{ item: a, location: g.location, quantity: 10, rate }]
        );
        await g.ship(a, '2026-08-02', 4);
        const never = await g.balances(...CODES);
        const b = (await (
          (await g.doc('PurchaseReceipt', r.name!)) as Any
        ).getInvoice()) as Invoice;
        await b.setMultiple({
          date: day('2026-08-03'),
          exchangeRate: 25500,
          account: g.acc('331'),
        });
        for (const l of b.items as Doc[])
          await l.setMultiple({ tax: 'VAT-10-IN', rate: g.fyo.pesa(4) });
        await b.sync();
        const note = await vatInCostNote(b);
        await b.submit();
        const now = await g.balances(...CODES);
        await g.ties(t, `group ${taxGroup}`);
        await (await g.doc(PI, b.name!)).cancel();
        t.deepEqual(
          await g.balances(...CODES),
          never,
          `group ${taxGroup}: cancelled, as if never billed`
        );
        return { said: said(b), now, note };
      };
      const cost = await run(2);
      const deducts = await run(3);
      t.deepEqual(cost.said, deducts.said, 'the bill says the same');
      t.equal(cost.now['331'], deducts.now['331'], 'the same is owed');
      t.equal(deducts.now['1331'], 102000, '4 USD in all, at 25,500');
      t.equal(cost.now['1331'], 0);
      t.equal(cost.now['3389'], left);
      t.deepEqual(
        cost.note!.left.map((l) => [l.kind, Number(l.amount)]),
        left ? [['price', left]] : [],
        'and the approval names what stays there'
      );
      t.deepEqual(
        [cost.now['1561'], cost.now['632']].map(Number),
        left ? [600000, 400000] : [673200, 448800],
        'the goods with their VAT, or as received'
      );
    });

test('close', closeAll);
