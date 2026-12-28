/**
 * Issue 379: the goods of a debit note go back from the line that its bill's
 * line was for, also where the receipt has another price for them than the
 * note, on every trip. Pacioli drafts; what the draft posts leaves nothing
 * behind in the stock or on goods received, not yet invoiced.
 */
import test from 'tape';
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { fitting, takeOff } from 'models/inventory/notePrices';
import type { NotedPrice } from 'models/inventory/notePrices';
import { decimalsOf } from 'models/inventory/valuation';
import type { Goods } from './vatGoods287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
type At = [units: number, price: number];
const rowsOf = (doc: Any): At[] =>
  (doc.items as Any[]).map((l) => [Math.abs(l.quantity), l.rate.float]);

/** A bill's line: its discount in per cent, too. */
type Billed = [units: number, price: number, off?: number];

function shop(g: Goods, item: string) {
  let d = 1;
  const at = () => `2026-11-${String(++d).padStart(2, '0')}`;
  const get = (type: string, name: string) =>
    g.fyo.doc.getDoc(type, name, { skipDocumentCache: true });
  return {
    at,
    get,
    receive: (lines: At[]) =>
      g.receive(
        lines.map(([quantity, rate]) => ({ item, quantity, rate })),
        at()
      ),
    bill: (lines: Billed[], backReference?: string) =>
      g.post(
        BILL,
        { party: 'NCC', date: day(at()), account: g.acc('331'), backReference },
        lines.map(([quantity, rate, off]) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate,
          tax: VAT,
          ...(off ? { itemDiscountPercent: off } : {}),
        }))
      ),
    /**
     * A receipt that Pacioli makes from the bill; `only`: of the draft, what
     * has the price of that line of the bill (0 the dearer one, 1 the cheaper).
     */
    deliver: async (bill: string, only?: number) => {
      const { name } = await draftStockTransferFromInvoice(g.fyo, {
        invoiceType: BILL,
        invoice: bill,
        date: at(),
      });
      const doc = (await get(RECEIPT, name)) as Any;
      const last = doc.items.length - 1;
      if (only !== undefined && last) await doc.remove('items', 1 - only);
      for (const l of doc.items) await l.set('location', g.location);
      await doc.sync();
      await doc.submit();
      return doc;
    },
    /** A debit note for units of these lines of the bill, from 1. */
    note: async (bill: string, lines: [line: number, units: number][]) => {
      const n = (await g.write('create_draft_credit_note', {
        invoiceType: BILL,
        invoice: bill,
        date: at(),
        returnReason: 'Hàng lỗi',
        lines: lines.map(([line, quantity]) => ({ item, line, quantity })),
      })) as Any;
      await (await get(BILL, n.name)).submit();
      return n.name as string;
    },
    /** What Pacioli drafts for the note, and the units at each price. */
    draft: async (note: string) => {
      const r = (await g.write('draft_stock_return_for_note', {
        invoiceType: BILL,
        note,
        date: at(),
      })) as Any;
      const docs: Any[] = [];
      for (const x of r.drafts) docs.push(await get(RECEIPT, x.name));
      const by = docs.flatMap(rowsOf).sort((a, b) => b[1] - a[1]);
      return { docs, by };
    },
    /** A receipt typed in for the bill, at a price of its own. */
    typed: async (bill: string, [quantity, rate]: At) =>
      (
        await g.post(
          RECEIPT,
          { party: 'NCC', date: day(at()), backReference: bill },
          [{ item, location: g.location, quantity, rate }]
        )
      ).name as string,
    /** A posted return of the note, as an older version drafted it. */
    trip: (note: string, receipt: string, [units, rate]: At) =>
      g.post(
        RECEIPT,
        {
          party: 'NCC',
          date: day(at()),
          returnAgainst: receipt,
          backReference: note,
        },
        [{ item, location: g.location, quantity: -units, rate }]
      ),
    /** The stock's value, and what all documents left on 3389. */
    left: async () => {
      const all: Any[] = [];
      for (const type of [RECEIPT, BILL])
        for (const r of (await g.fyo.db.getAllRaw(type, {
          fields: ['name'],
          filters: { submitted: true, cancelled: false },
        })) as Any[])
          all.push(r);
      const open = (await g.gl(...all))['3389'] ?? 0;
      return [Math.round(await g.worth(item)), Math.round(open)];
    },
  };
}
type Shop = ReturnType<typeof shop>;

const postAll = async (docs: Any[]) => {
  for (const x of docs) await x.submit();
};

for (const method of METHODS)
  for (const kind of ['tt133', 'household'] as const) {
    const open = async () => {
      const g = await goods(method, kind);
      return { g, s: shop(g, await g.item()) };
    };
    const named = `${method}, ${kind}`;
    /** What a unit cost: with its VAT where it can't be deducted. */
    const cost = (price: number, off = 0) =>
      Math.round(price * (1 - off / 100) * (kind === 'household' ? 1.1 : 1));

    test(`the receipt is made from the bill (${named})`, async (t) => {
      for (const off of [0, 10])
        for (const parts of [undefined, [0, 1], [1, 0]])
          for (const noted of [
            [
              [1, 2],
              [2, 2],
            ],
            [[1, 2]],
            [[2, 2]],
          ] as [number, number][][]) {
            const { g, s } = await open();
            const prices = [90000, 80000];
            const bill = await s.bill(prices.map((p) => [4, p, off]));
            // The second delivery is drafted with what hasn't come.
            for (const only of parts ?? [undefined])
              await s.deliver(bill.name!, only);
            const label = `off ${off}, ${JSON.stringify(parts ?? 'one')}, ${
              noted.length === 2 ? 'both' : `line ${noted[0][0]}`
            }`;
            const note = await s.note(bill.name!, noted);
            const { docs, by } = await s.draft(note);
            t.deepEqual(
              by,
              noted.map(([l, n]) => [n, cost(prices[l - 1], off)]),
              `${label}: each goes back at what its line cost`
            );
            await postAll(docs);
            const stays = prices.reduce(
              (sum, p, i) =>
                sum +
                cost(p, off) *
                  (4 - (noted.find(([l]) => l === i + 1)?.[1] ?? 0)),
              0
            );
            t.deepEqual(await s.left(), [stays, 0], `${label}: nothing is off`);
            await closeAll();
          }
      t.end();
    });

    test(`the receipt was first (${named})`, async (t) => {
      const both: [number, number][] = [
        [1, 2],
        [2, 2],
      ];
      const try1 = async (
        label: string,
        came: At[],
        billed: Billed[],
        noted: [number, number][],
        expected: At[]
      ) => {
        const { s } = await open();
        const receipt = await s.receive(came);
        const bill = await s.bill(billed, receipt.name);
        const { by, docs } = await s.draft(await s.note(bill.name!, noted));
        t.deepEqual(by, expected, label);
        await postAll(docs);
        await closeAll();
      };
      const came: At[] = [
        [4, 90000],
        [4, 80000],
      ];
      const right: At[] = [
        [2, 90000],
        [2, 80000],
      ];
      const at = (a: number, b: number, off = 0): Billed[] => [
        [4, a, off],
        [4, b, off],
      ];
      await try1('the same prices', came, at(90000, 80000), both, right);
      await try1('a discount', came, at(90000, 80000, 10), both, right);
      await try1('a dearer bill', came, at(95000, 85000), both, right);
      await try1(
        "a dearer bill, one price as the receipt's other line",
        came,
        at(100000, 90000),
        [[2, 2]],
        [[2, 80000]]
      );
      await try1(
        'the bill has them in another order',
        came,
        at(80000, 90000),
        [[1, 2]],
        [[2, 80000]]
      );
      await try1(
        'other prices in another order: nobody can tell, so as before',
        came,
        at(85000, 95000),
        [[1, 2]],
        [[2, 80000]]
      );
      await try1(
        'other prices for other numbers: as before',
        [
          [5, 90000],
          [3, 80000],
        ],
        at(95000, 85000),
        [[1, 2]],
        [[2, 80000]]
      );
      t.end();
    });

    test(`one price with two discounts (${named})`, async (t) => {
      for (const line of [1, 2]) {
        const { s } = await open();
        const bill = await s.bill([
          [4, 100000, 10],
          [4, 100000, 20],
        ]);
        await s.deliver(bill.name!);
        const { by, docs } = await s.draft(
          await s.note(bill.name!, [[line, 2]])
        );
        t.deepEqual(by, [[2, cost(100000, line * 10)]], `line ${line}`);
        await postAll(docs);
        t.equal((await s.left())[1], 0, `line ${line}: nothing stays on 3389`);
        await closeAll();
      }
      t.end();
    });

    test(`one price with two discounts, in two deliveries (${named})`, async (t) => {
      // The bill's lines differ only by what they cost; each receipt has one.
      for (const [line, only] of [
        [1, 0],
        [2, 0],
        [1, 1],
        [2, 1],
      ]) {
        const { s } = await open();
        const bill = await s.bill([
          [5, 100000],
          [5, 100000, 10],
        ]);
        await s.deliver(bill.name!, only);
        await s.deliver(bill.name!);
        const { docs, by } = await s.draft(
          await s.note(bill.name!, [[line, 2]])
        );
        t.deepEqual(
          by,
          [[2, cost(100000, line === 1 ? 0 : 10)]],
          `line ${line}`
        );
        for (const d of docs) await d.submit();
        t.equal((await s.left())[1], 0, 'nothing stays on 3389');
        await closeAll();
      }
      t.end();
    });

    if (kind === 'tt133')
      test(`the receipt was first, at what is left after the discount (${named})`, async (t) => {
        for (const [line, price] of [
          [1, 90000],
          [2, 80000],
        ]) {
          const { s } = await open();
          const receipt = await s.receive([
            [5, 90000],
            [5, 80000],
          ]);
          const bill = await s.bill(
            [
              [4, 100000, 10],
              [5, 100000, 20],
            ],
            receipt.name
          );
          const { by } = await s.draft(await s.note(bill.name!, [[line, 2]]));
          t.deepEqual(by, [[2, price]], `line ${line}`);
          await closeAll();
        }
        t.end();
      });

    if (kind === 'tt133')
      test(`the receipt was first, at the bill's prices before the discount (${named})`, async (t) => {
        // 100,000 less 10% is 90,000, which the receipt has for the other line.
        const { s } = await open();
        const receipt = await s.receive([
          [5, 100000],
          [5, 90000],
        ]);
        const bill = await s.bill(
          [
            [4, 100000, 10],
            [5, 90000, 10],
          ],
          receipt.name
        );
        const { by } = await s.draft(await s.note(bill.name!, [[1, 2]]));
        t.deepEqual(by, [[2, 100000]], 'the dearer ones');
        await closeAll();
        t.end();
      });

    if (kind === 'tt133')
      test(`what a unit of it cost is the price of the bill's other line (${named})`, async (t) => {
        // 100,000 less 10% came in at 90,000; the bill has 90,000 for the other
        // one, which came in at 95,000.
        const { s } = await open();
        const receipt = await s.receive([
          [4, 90000],
          [5, 95000],
        ]);
        const bill = await s.bill(
          [
            [4, 100000, 10],
            [5, 90000],
          ],
          receipt.name
        );
        const { by } = await s.draft(await s.note(bill.name!, [[1, 2]]));
        t.deepEqual(by, [[2, 90000]], 'at its own price');
        await closeAll();
        t.end();
      });

    test(`two lines at one price, and what they cost is rounded (${named})`, async (t) => {
      // 6 and 5 at 33,333 less 7%: for a unit they are a little apart.
      const { s } = await open();
      const bill = await s.bill([
        [6, 33333, 7],
        [2, 33333],
        [5, 33333, 7],
      ]);
      const receipt = await s.deliver(bill.name!);
      const at =
        (dear: boolean) =>
        (n: number, [units, rate]: At) =>
          rate > cost(32000) === dear ? n + units : n;
      const { docs, by } = await s.draft(
        await s.note(bill.name!, [
          [1, 6],
          [2, 1],
          [3, 4],
        ])
      );
      t.equal(rowsOf(receipt).length, 3, 'three lines');
      t.equal(by.reduce(at(true), 0), 1, 'one of the dear ones');
      t.equal(by.reduce(at(false), 0), 10, 'and ten of the others');
      await postAll(docs);
      t.ok(Math.abs((await s.left())[1]) < 3, 'only a rounding on 3389');
      await closeAll();
      t.end();
    });

    test(`one price on the bill, another on each receipt: the last goods (${named})`, async (t) => {
      const { s } = await open();
      const bill = await s.bill([[10, 100000]]);
      const receipts: string[] = [];
      for (const [units, rate] of [
        [6, 100000],
        [4, 110000],
      ])
        receipts.push(await s.typed(bill.name!, [units, rate]));
      const { docs } = await s.draft(await s.note(bill.name!, [[1, 5]]));
      t.deepEqual(
        docs.map((d) => [d.returnAgainst, rowsOf(d)]),
        [
          [receipts[1], [[4, 110000]]],
          [receipts[0], [[1, 100000]]],
        ],
        'no line of the bill says which: the last receipt first'
      );
      await closeAll();
      t.end();
    });

    test(`the goods go back in more than one trip (${named})`, async (t) => {
      const start = async (
        f: (s: Shop, receipt: string, note: string) => Any
      ) => {
        const { s } = await open();
        const receipt = await s.receive([
          [4, 90000],
          [4, 80000],
        ]);
        const bill = await s.bill(
          [
            [4, 90000],
            [4, 80000],
          ],
          receipt.name
        );
        const note = await s.note(bill.name!, [
          [1, 2],
          [2, 2],
        ]);
        await f(s, receipt.name!, note);
        await closeAll();
      };
      const cases: [label: string, went: At[], waits: At[]][] = [
        ['the dearer ones first', [[2, 90000]], [[2, 80000]]],
        ['the cheaper ones first', [[2, 80000]], [[2, 90000]]],
        [
          'one of the dearer ones',
          [[1, 90000]],
          [
            [1, 90000],
            [2, 80000],
          ],
        ],
        [
          'one of each',
          [
            [1, 80000],
            [1, 90000],
          ],
          [
            [1, 90000],
            [1, 80000],
          ],
        ],
        [
          'three, more than the note has at that price',
          [[3, 80000]],
          [[1, 90000]],
        ],
      ];
      for (const [label, went, waits] of cases)
        await start(async (s, receipt, note) => {
          for (const x of went) await s.trip(note, receipt, x);
          const { by, docs } = await s.draft(note);
          t.deepEqual(by, waits, `${label}: the draft has those that wait`);
          await postAll(docs);
          if (went.every(([n]) => n < 3))
            t.equal((await s.left())[1], 0, `${label}: nothing stays on 3389`);
        });
      t.end();
    });

    test(`a wrong one posted before (${named})`, async (t) => {
      const { s } = await open();
      const off = 10;
      const bill = await s.bill([
        [4, 90000, off],
        [4, 80000, off],
      ]);
      const receipt = await s.deliver(bill.name!);
      const note = await s.note(bill.name!, [
        [1, 2],
        [2, 2],
      ]);
      const low = cost(80000, off);
      const wrong = await s.trip(note, receipt.name, [4, low]);
      t.notEqual((await s.left())[1], 0, 'an amount stays on 3389');
      await (await s.get(RECEIPT, wrong.name!)).cancel();
      const { by, docs } = await s.draft(note);
      t.deepEqual(
        by,
        [
          [2, cost(90000, off)],
          [2, low],
        ],
        'cancelled, it is drafted again as it should have been'
      );
      await postAll(docs);
      t.deepEqual(
        await s.left(),
        [2 * cost(90000, off) + 2 * low, 0],
        'and nothing is off'
      );
      await closeAll();
      t.end();
    });
  }

test('which prices are one: the bound', async (t) => {
  const { fyo } = await goods('FIFO', 'tt133');
  const fits = (each: number[], units: number[], price: number, of: number) =>
    fitting(fyo, { each, units }, price, of);
  const least = 10 ** -decimalsOf(fyo);
  t.deepEqual(fits([100], [1], 100 + least, 1), [100], 'the smallest amount');
  t.deepEqual(fits([100], [1], 100 + 2 * least, 1), [], 'not two of them');
  t.deepEqual(fits([100], [4], 100 + least / 2, 4), [], 'less for more units');
  t.deepEqual(fits([100, 100], [2, 0], 100, 1), [100], 'no line without units');
  t.deepEqual(fits([100], [2], 100, 0), [], 'nor for one');
  t.deepEqual(
    fits([100, 100 + 1.4 * least], [0.5, 0.5], 100 + 0.7 * least, 1),
    [],
    'two that are further apart than a rounding'
  );
  await closeAll();
  t.end();
});

test('an earlier trip: off those at their first price, then the second, then the rest', (t) => {
  const those = (): NotedPrice[] =>
    [100, 90, 80].map((price) => ({
      units: 2,
      price,
      cost: price,
      billed: [],
    }));
  const left = (units: number) => {
    const its = those();
    takeOff(its, units, (x, by) => x.price === (by ? 90 : 80));
    return its.map((x) => x.units);
  };
  t.deepEqual(left(1), [2, 2, 1]);
  t.deepEqual(left(3), [2, 1, 0]);
  t.deepEqual(left(5), [1, 0, 0]);
  t.end();
});
