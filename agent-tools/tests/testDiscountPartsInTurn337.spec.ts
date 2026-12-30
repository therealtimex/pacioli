/**
 * Issue 337: a receipt has one item on two lines at two discounts, debit notes
 * took units of both off its bill, and the supplier bills those again. At
 * average cost each line of the new bill then takes its units from the same
 * stock in turn: the second one finds only what the first one left there.
 *
 * What is asked here is only that the units left cost no less than the
 * cheapest and no more than the dearest price they were ever billed at. How
 * the difference is shared between them and those sold isn't settled here.
 *
 * All figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const BILL = 'PurchaseInvoice';
const PRICE = 100_000;
/** What a unit costs with its 10 % VAT, which this company can't deduct. */
const cost = (off: number) => (PRICE * (100 - off) * 1.1) / 100;

for (const [came, sold, noted, soldAfter, off] of [
  [[1, 3], 1, [1, 2], 2, [0, 7]],
  [[2, 2], 2, [2, 1], 1, [0, 7]],
  [[1, 3], 3, [1, 1], 0, [10, 4]],
])
  test(`${String(came)} came, ${String(noted)} billed again`, async (t) => {
    const g = await goods('MovingAverage', 'household');
    const item = await g.item();
    const [units, again, discounts] = [came, noted, off] as number[][];
    const receipt = await g.receive(
      units.map((quantity) => ({ item, quantity, rate: PRICE })),
      '2026-11-01'
    );
    await g.ship(item, '2026-11-02', sold as number);
    const billed = (date: string, quantities: number[], offs: number[]) =>
      g.post(
        BILL,
        {
          party: 'NCC',
          date: day(date),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        quantities.map((quantity, i) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate: PRICE,
          tax: VAT,
          itemDiscountPercent: offs[i],
        }))
      );
    const bill = await billed('2026-11-03', units, discounts);
    const { name } = (await g.write('create_draft_credit_note', {
      invoiceType: BILL,
      invoice: bill.name,
      returnReason: 'lập lại',
      date: '2026-11-04',
      lines: again.map((quantity, i) => ({ item, line: i + 1, quantity })),
    })) as Any;
    await (await g.fyo.doc.getDoc(BILL, name)).submit();
    if (soldAfter) await g.ship(item, '2026-11-05', soldAfter as number);
    // One and two per cent more off than before.
    const less = discounts.map((d, i) => d + i + 1);
    await billed('2026-11-06', again, less);

    const left = units[0] + units[1] - (sold as number) - (soldAfter as number);
    const each = (await g.worth(item)) / left;
    const prices = [...discounts, ...less].map(cost);
    t.ok(
      each >= Math.min(...prices) - 1 && each <= Math.max(...prices) + 1,
      `${left} left at ${each}, billed at ${prices.join(', ')}`
    );
    await g.ties(t, 'after the new bill');
  });

test('close', closeAll);
