/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325: what changes nothing that a till sale used doesn't stop its
 * session either: a newer price rule for its item, and price rules switched
 * off as a whole. A sale with a coupon keeps the coupon as it posts. Synthetic.
 */
import test from 'tape';
import { recordReturn } from '../till/tillWrites';
import { shop } from './tillPrices325';
import type { Any } from './tillPrices325';

const c = shop(__filename);

test('325, apart: setup', async (t) => {
  await c.setup();
  t.pass('a shop with a till');
});

/** What changes nothing that a sale used; and how to undo it. */
const APART: [string, (item: string) => Promise<() => Promise<unknown>>][] = [
  ...[5, 1].map((priority): [string, Any] => [
    `a newer rule for the item, priority ${priority}`,
    async (item: string) => {
      const name = await c.rule(item, 'percentage', '20', { priority });
      return () => c.write('update_pricing_rule', { name, enabled: false });
    },
  ]),
  [
    'price rules off as a whole',
    async () => {
      const set = (enablePricingRule: boolean) =>
        c.write('update_accounting_settings', { enablePricingRule });
      await set(false);
      return () => set(true);
    },
  ],
];
for (const [what, apart] of APART)
  for (const moment of ['before the count', 'after the count', 'approved'])
    test(`325: ${what}, ${moment}: a coupon sale, and one with a rule`, async (t) => {
      const { item, code } = await c.couponItem(3);
      const plain = await c.item();
      await c.rule(plain);
      const s = await c.open();
      const sales = [
        await c.sell(s, [[item, 1]], { coupon: code }),
        await c.sell(s, [[plain, 1]]),
      ];
      const undo: (() => Promise<unknown>)[] = [];
      const change = async () => {
        undo.push(await apart(item));
        if (what.startsWith('a newer')) undo.push(await apart(plain));
      };
      if (moment === 'before the count') await change();
      const batch = await c.close(s);
      if (moment === 'after the count') await change();
      if (moment !== 'approved') {
        const seen = await c.batchOf(batch);
        t.deepEqual(
          [seen.effectiveStatus, c.salesRefused(seen), seen.pricesPaid],
          ['pending', [], undefined],
          'nothing stops it, and nothing they used has changed'
        );
      }
      const decided = await c.decide(batch);
      t.equal(
        decided.status,
        200,
        JSON.stringify(decided.payload).slice(0, 300)
      );
      if (moment === 'approved') await change();
      const out = await c.post(batch);
      t.equal(out?.complete, true, out?.stoppedAt?.error);
      for (const sale of sales)
        t.deepEqual(
          await c.booked(sale),
          { total: 90000, income: 90000, posted: true },
          'at the price paid'
        );
      const used = () => c.fyo.getValue('CouponCode', code, 'used');
      t.equal(Number(await used()), 1, "the coupon's use is counted");

      // The customer brings the coupon's piece back, in the next session.
      const next = await c.open();
      const { sale: back } = (await recordReturn(c.fyo, next, {
        idempotencyKey: c.key(),
        draftedBy: 'Mai',
        returnAgainst: sales[0],
        lines: [{ item, quantity: 1 }],
        refundMethod: 'Cash',
      })) as Any;
      c.drawer.add(-90000);
      const theirs = await c.close(next);
      t.equal((await c.decide(theirs)).status, 200);
      const done = await c.post(theirs);
      t.equal(done?.complete, true, done?.stoppedAt?.error);
      t.equal((await c.booked(back.invoice)).total, -90000);
      for (const its of undo) await its();
    });

test('325, apart: cleanup', () => c.cleanup());
