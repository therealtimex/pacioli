/**
 * Issue 459: goods that went back to the supplier with no debit note yet: what Month end
 * names for them is what their debit note comes to, by the bill's line at the
 * price they came at. Where the bill's lines can't tell, it says "average".
 */
import { waitingNotes } from 'models/inventory/waitingNotes';
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
/** Units, price, and a discount in percent. */
type Line = [number, number, number?];
type Case = {
  what: string;
  came: Line[];
  gone: Line;
  bill: Line[];
  /** What the bill has for them, without VAT; and whose debit note it is. */
  net: number;
  line?: number;
  /** Came later, on a goods receipt of its own, for the rest of the bill. */
  rest?: Line;
  /** Gone before the bill: its prices show that they aren't on it. */
  isLeftOff?: true;
};
const CASES: Case[] = [
  {
    what: 'the bill has another price',
    came: [[8, 80000]],
    gone: [2, 80000],
    bill: [[8, 90000]],
    ...{ net: 180000, line: 1 },
  },
  {
    what: 'several prices, more to come',
    came: [[8, 60000]],
    gone: [1, 60000],
    bill: [
      [8, 60000],
      [9, 80000],
      [6, 100000],
    ],
    ...{ net: 60000, line: 1 },
  },
  {
    what: 'two prices came, the dearer goes back',
    came: [
      [8, 60000],
      [3, 80000],
    ],
    gone: [1, 80000],
    bill: [
      [8, 60000],
      [3, 80000],
    ],
    ...{ net: 80000, line: 2 },
  },
  {
    what: 'neither line has their price',
    came: [[8, 80000]],
    gone: [2, 80000],
    bill: [
      [4, 90000],
      [4, 100000],
    ],
    net: 190000,
  },
  {
    what: 'a new price, and others to come at the old one',
    came: [[10, 100000]],
    gone: [4, 100000],
    bill: [
      [10, 105000],
      [7, 100000],
    ],
    // 1,750,000 for 17.
    net: 1750000 * (4 / 17),
  },
  {
    what: 'the same, and those have come at another price',
    came: [[5, 80000]],
    gone: [5, 80000],
    bill: [
      [5, 84000],
      [3, 80000],
    ],
    // 660,000 for 8.
    net: 412500,
    rest: [3, 84000],
  },
  {
    what: 'two prices came, all billed, and others to come at a third',
    came: [
      [5, 80000],
      [5, 90000],
    ],
    gone: [2, 80000],
    bill: [
      [5, 80000],
      [5, 90000],
      [2, 95000],
    ],
    ...{ net: 160000, line: 1 },
  },
  {
    what: 'the same with fewer on the bill at their price',
    came: [
      [5, 80000],
      [5, 90000],
    ],
    gone: [2, 80000],
    bill: [
      [3, 80000],
      [5, 90000],
      [2, 95000],
    ],
    // 880,000 for 10.
    net: 176000,
    isLeftOff: true,
  },
  {
    what: 'more at their price than came, and as many at a new one',
    came: [[4, 100000]],
    gone: [1, 100000],
    bill: [
      [4, 110000],
      [6, 100000],
    ],
    // 1,040,000 for 10: they can be on either line.
    net: 104000,
  },
  {
    what: 'the same with fewer at the new price than came',
    came: [[4, 100000]],
    gone: [1, 100000],
    bill: [
      [3, 110000],
      [6, 100000],
    ],
    ...{ net: 100000, line: 2 },
  },
  {
    what: 'the same, and the goods receipt has that price too',
    came: [
      [4, 100000],
      [4, 110000],
    ],
    gone: [1, 100000],
    bill: [
      [4, 110000],
      [6, 100000],
    ],
    ...{ net: 100000, line: 2 },
  },
  {
    what: 'another price typed on the goods return',
    came: [[8, 80000]],
    gone: [2, 90000],
    bill: [
      [8, 80000],
      [7, 90000],
    ],
    ...{ net: 160000, line: 1 },
  },
  {
    what: 'on two lines at their price',
    came: [
      [2, 100000],
      [6, 100000],
    ],
    gone: [6, 100000],
    bill: [
      [2, 100000],
      [6, 100000],
      [7, 80000],
    ],
    ...{ net: 600000, line: 2 },
  },
  {
    what: 'one price, and a discount on one line',
    came: [[8, 80000]],
    gone: [2, 80000],
    bill: [
      [4, 80000],
      [4, 80000, 10],
    ],
    net: 152000,
  },
];

for (const kind of ['tt133', 'household', 'no VAT'] as const)
  for (const method of ['FIFO', 'MovingAverage'] as const)
    for (const isBefore of [true, false])
      test(`owed by line: ${kind}, ${method}, back ${
        isBefore ? 'before' : 'after'
      } the bill`, async (t) => {
        for (const { what, came, gone, bill, net, line, ...more } of CASES) {
          // Back after the bill, three of the five are named, as in v0.4.87.
          if (more.rest && !isBefore) continue;
          const isTaxed = kind !== 'no VAT';
          const g: Any = await goods(method, isTaxed ? kind : 'household');
          const item = await g.item();
          const receipt = await g.receive(
            came.map(([quantity, rate]) => ({ item, quantity, rate })),
            '2026-08-01'
          );
          const back = (date: string) =>
            g.sendBack(receipt, item, date, gone[0], gone[1]);
          if (isBefore) await back('2026-08-02');
          const doc = await g.post(
            PI,
            {
              ...{ party: 'NCC', date: day('2026-08-05') },
              ...{ account: g.acc('331'), backReference: receipt.name },
            },
            bill.map(([quantity, rate, off]) => ({
              ...{ item, quantity, rate, account: g.acc('3389') },
              ...(isTaxed ? { tax: VAT } : {}),
              ...(off ? { itemDiscountPercent: off } : {}),
            }))
          );
          if (!isBefore) await back('2026-08-06');
          if (more.rest) {
            const [quantity, rate] = more.rest;
            const its = { date: day('2026-08-07'), backReference: doc.name };
            await g.post('PurchaseReceipt', { party: 'NCC', ...its }, [
              { item, quantity, rate, location: g.location },
            ]);
          }
          const owed = Math.round(isTaxed ? net * 1.1 : net);
          const { backs }: Any = await waitingNotes(g.fyo, '2026-12-31');
          t.deepEqual(
            backs.map((b: Any) => [
              ...[b.amount.float, b.owed.float, !!b.isAverage],
            ]),
            isBefore && more.isLeftOff
              ? []
              : [[kind === 'household' ? owed : Math.round(net), owed, !line]],
            what
          );
          if (line) {
            const { name } = await g.write('create_draft_credit_note', {
              ...{ invoiceType: PI, invoice: doc.name, returnReason: 'x' },
              ...{
                date: '2026-08-10',
                lines: [{ line, item, quantity: gone[0] }],
              },
            });
            const note = (await g.fyo.doc.getDoc(PI, name)) as Any;
            t.equal(
              Math.abs(note.grandTotal.float),
              backs[0]?.owed.float,
              `${what}: as its debit note`
            );
          }
          await closeAll();
        }
        t.end();
      });
