/**
 * Issues 195, 196 (found by task vn10's verifier, its repro taken as it is):
 * after a return of the sale is cancelled, or after one shared by the rule
 * before, the last units of a line still take what is left of its share.
 * Sale: X 2 units, Y 2 units, Z 1 unit, 100,000 each (or 100.00), 1,001 off
 * the whole (10.01): X's share is 401 (4.01), odd.
 * R1 = 1 X; R2 = 1 Y; cancel R2; R3 = the last X (Y and Z still out);
 * R4 = all that is left. X should get back 401 in all (200 + 201), and every
 * account be at 0. A control runs the same without the cancel.
 * Synthetic (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import {
  closingTest as test,
  returnsCompany,
  sharedAsBefore,
} from './returnsWithin';

/* eslint-disable @typescript-eslint/no-explicit-any */
test('a cancelled return in between: the last units of a line take what is left', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    const unit = country === 'Vietnam' ? 1 : 0.01;
    for (const cancel of [false, true]) {
      const sale = await c.post(
        [
          { item: 'One', quantity: 2, rate: 100 * k },
          { item: 'Two', quantity: 2, rate: 100 * k },
          { item: 'Three', quantity: 1, rate: 100 * k },
        ],
        { amount: 1001 * unit }
      );
      const shares = (await sale.wholeDiscountByLine()).shares.map(String);
      const r1 = await c.postReturn(sale, [1, 0, 0]);
      const r2 = await c.postReturn(sale, [0, 1, 0]);
      const b1 = (await r1.postedBases()).map((b) => b.float);
      if (cancel) await r2.cancel();
      const r3 = await c.postReturn(sale, cancel ? [1, 0, 0] : [1, 0, 0]);
      const r4 = await c.postReturn(sale, null);
      const docs = [sale, r1, ...(cancel ? [] : [r2]), r3, r4];
      const xShares = [r1, r3].map((r) => r.discountAmount!.float);
      const open = await c.open(docs.map((d) => d.name!));
      clearPostedReadingCaches();
      const r1again = (await c.fyo.doc.getDoc(r1.schemaName, r1.name, {
        skipDocumentCache: true,
      } as any)) as Invoice;
      const b1again = (await r1again.postedBases()).map((b) => b.float);
      t.deepEqual(
        { xShares, open },
        { xShares: country === 'Vietnam' ? [201, 200] : [2.01, 2.0], open: [] },
        `${country}, ${
          cancel ? 'R2 cancelled' : 'no cancel (control)'
        }: shares by line ${shares}; X back in two (R1 ${xShares[0]}, R3 ${
          xShares[1]
        }); open ${open.join('; ') || 'none'}; splits ${[r1, r3, r4].map(
          (r) => r.returnDiscountSplit ?? '-'
        )}`
      );
      t.deepEqual(
        b1again,
        b1,
        `${country}, ${cancel ? 'cancelled' : 'control'}: R1 reads as it posted`
      );
    }
    await c.fyo.close();
  }
});

test('a posted return reads as it posted after another return of the sale is cancelled', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    const unit = country === 'Vietnam' ? 1 : 0.01;
    // X 2 at 100, Y 2 at 300, Z 1 at 100; 1,001 off: X 223, Y 667, Z 111.
    const sale = await c.post(
      [
        { item: 'One', quantity: 2, rate: 100 * k },
        { item: 'Two', quantity: 2, rate: 300 * k },
        { item: 'Three', quantity: 1, rate: 100 * k },
      ],
      { amount: 1001 * unit }
    );
    const r1 = await c.postReturn(sale, [1, 0, 0]);
    const r3 = await c.postReturn(sale, [1, 1, 0]); // the last X, and one Y
    const r2 = await c.postReturn(sale, [0, 0, 1]);
    const posted = (await r3.postedBases()).map((b) => b.float);
    const sharesThen = (await r3.returnDiscountShares(sale)).map(String);
    await r2.cancel();
    clearPostedReadingCaches();
    const again = (await c.fyo.doc.getDoc(r3.schemaName, r3.name, {
      skipDocumentCache: true,
    } as any)) as Invoice;
    const now = (await again.postedBases()).map((b) => b.float);
    const sharesNow = (await again.returnDiscountShares(sale)).map(String);
    t.deepEqual(
      { bases: now, shares: sharesNow },
      { bases: posted, shares: sharesThen },
      `${country}: ${r3.name} (last X + 1 Y) after ${r2.name} is cancelled: bases ${posted} -> ${now}, shares ${sharesThen} -> ${sharesNow}`
    );
    await c.fyo.close();
  }
});

test('after a return shared by the rule before, the last units of a line take what is left', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    const unit = country === 'Vietnam' ? 1 : 0.01;
    // The same sale: X's share is 401. One X back by the rule before (201,
    // as its goods' part), then the last X: 200, what is left.
    const sale = await c.post(
      [
        { item: 'One', quantity: 2, rate: 100 * k },
        { item: 'Two', quantity: 2, rate: 100 * k },
        { item: 'Three', quantity: 1, rate: 100 * k },
      ],
      { amount: 1001 * unit }
    );
    const old = await sharedAsBefore(() => c.postReturn(sale, [1, 0, 0]));
    const last = await c.postReturn(sale, [1, 1, 0]);
    const rest = await c.postReturn(sale, null);
    // The old one gave 200 for X by prices; it counts as its goods' part,
    // 201 of 401. What it put between the lines' accounts stays (PLAN-195,
    // item 7); nothing stays on the customer's.
    const open = await c.open([sale, old, last, rest].map((d) => d.name!));
    t.deepEqual(
      [
        old.returnDiscountSplit ?? null,
        (await last.returnDiscountShares(sale)).map(Number)[0],
        open.filter((o) => o.startsWith(`${sale.account!} `)),
      ],
      [null, 200, []],
      `${country}: the old one unmarked, the last X takes 200 of 401`
    );
    await c.fyo.close();
  }
});
