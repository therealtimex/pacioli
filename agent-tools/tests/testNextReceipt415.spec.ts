/**
 * Issue 415: a bill has one item at two prices and is delivered in parts. The
 * next receipt is drafted with what hasn't come, at its own price, whichever
 * line came first; also after a receipt is cancelled or goods went back.
 */
import test from 'tape';
import {
  draftStockTransferFromInvoice,
  StockLinkError,
} from 'models/inventory/stockLinks';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
/** Units by line of the bill, from 0. */
type Units = Record<number, number>;

for (const method of METHODS)
  for (const kind of ['tt133', 'household'] as const) {
    const start = async (
      billed: [units: number, price: number, off?: number][],
      batches: string[] = []
    ) => {
      const g = await goods(method, kind);
      const item = await g.item();
      if (batches.length)
        await (
          await g.fyo.doc.getDoc('Item', item)
        ).setAndSync('hasBatch', true);
      for (const batch of batches)
        await g.fyo.doc.getNewDoc('Batch', { batch }).sync();
      let d = 1;
      const at = () => `2026-11-${String(++d).padStart(2, '0')}`;
      const bill = await g.post(
        BILL,
        { party: 'NCC', date: day(at()), account: g.acc('331') },
        billed.map(([quantity, rate, off], i) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate,
          tax: VAT,
          ...(batches.length ? { batch: batches[i] } : {}),
          ...(off ? { itemDiscountPercent: off } : {}),
        }))
      );
      const vat = kind === 'household' ? 1.1 : 1;
      const costs = billed.map(([, p, off = 0]) =>
        Math.round(p * (1 - off / 100) * vat)
      );
      const draft = async () => {
        const { name } = await draftStockTransferFromInvoice(g.fyo, {
          invoiceType: BILL,
          invoice: bill.name!,
          date: at(),
          location: g.location,
        });
        return (await g.fyo.doc.getDoc(RECEIPT, name)) as Any;
      };
      const rows = (doc: Any) =>
        (doc.items as Any[]).map((l) => [l.quantity, Math.round(l.rate.float)]);
      return {
        g,
        item,
        at,
        bill,
        costs,
        draft,
        rows,
        /** What the next draft has; it's thrown away. */
        next: async () => {
          const doc = await draft();
          const has = rows(doc);
          await doc.delete();
          return has;
        },
        /** Those units come, on a receipt drafted from the bill. */
        come: async (units: Units) => {
          const doc = await draft();
          for (let i = doc.items.length - 1; i >= 0; i--) {
            const line = costs.indexOf(Math.round(doc.items[i].rate.float));
            if (units[line]) await doc.items[i].set('quantity', units[line]);
            else await doc.remove('items', i);
          }
          await doc.sync();
          await doc.submit();
          return doc;
        },
        open: async () => {
          const all: Any[] = [];
          for (const type of [RECEIPT, BILL])
            for (const r of (await g.fyo.db.getAllRaw(type, {
              fields: ['name'],
              filters: { submitted: true, cancelled: false },
            })) as Any[])
              all.push(r);
          return Math.round((await g.gl(...all))['3389'] ?? 0);
        },
      };
    };
    const named = `${method}, ${kind}`;

    test(`what hasn't come is drafted at its price (${named})`, async (t) => {
      for (const off of [0, 10])
        for (const [came, left] of [
          [{ 0: 4 }, { 1: 4 }],
          [{ 1: 4 }, { 0: 4 }],
          [{ 1: 1 }, { 0: 4, 1: 3 }],
          [
            { 0: 1, 1: 3 },
            { 0: 3, 1: 1 },
          ],
        ] as [Units, Units][]) {
          const s = await start([
            [4, 90000, off],
            [4, 80000, off],
          ]);
          await s.come(came);
          const label = `off ${off}, ${JSON.stringify(came)} came`;
          const expected = Object.entries(left).map(([i, n]) => [
            n,
            s.costs[Number(i)],
          ]);
          t.deepEqual(await s.next(), expected, `${label}: the rest`);
          await (await s.draft()).submit();
          t.equal(await s.open(), 0, `${label}: nothing stays on 3389`);
          try {
            await s.draft();
            t.fail(`${label}: nothing is left to receive`);
          } catch (e) {
            t.ok(e instanceof StockLinkError, `${label}: all came`);
          }
          await closeAll();
        }
      t.end();
    });

    test(`cancelled, or gone back (${named})`, async (t) => {
      const s = await start([
        [4, 90000],
        [4, 80000],
      ]);
      const [a, b] = s.costs;
      const first = await s.come({ 1: 4 });
      const second = await s.come({ 0: 2 });
      t.deepEqual(await s.next(), [[2, a]], 'both came in part');
      await second.cancel();
      t.deepEqual(await s.next(), [[4, a]], 'the second is cancelled');
      // A return of that receipt has the bill, too: they can come again.
      await s.g.post(
        RECEIPT,
        {
          party: 'NCC',
          date: day(s.at()),
          returnAgainst: first.name,
          backReference: s.bill.name,
        },
        [{ item: s.item, location: s.g.location, quantity: -1, rate: b }]
      );
      t.deepEqual(
        await s.next(),
        [
          [4, a],
          [1, b],
        ],
        'one went back, to come again'
      );
      await closeAll();
      t.end();
    });

    test(`as before where the price can't tell (${named})`, async (t) => {
      // At a price of its own: off the lines in their order.
      const s = await start([
        [4, 90000],
        [4, 80000],
      ]);
      const [a, b] = s.costs;
      const doc = await s.draft();
      await doc.remove('items', 1);
      await doc.items[0].set('rate', s.g.fyo.pesa(12345));
      await doc.items[0].set('quantity', 3);
      await doc.sync();
      await doc.submit();
      t.deepEqual(
        await s.next(),
        [
          [1, a],
          [4, b],
        ],
        'another price: off the first line'
      );
      await closeAll();
      // One price only.
      const one = await start([
        [4, 90000],
        [3, 90000],
      ]);
      // Two of each line, as both have the price.
      await one.come({ 0: 2 });
      const has = await one.next();
      t.equal(
        has.reduce((n, [q]) => n + q, 0),
        3,
        'one price: what is left in all'
      );
      await closeAll();
      t.end();
    });

    test(`one line without a price (${named})`, async (t) => {
      for (const [came, left] of [
        [{ 1: 2 }, 0],
        [{ 0: 4 }, 1],
      ] as [Units, number][]) {
        const s = await start([
          [4, 90000],
          [2, 0],
        ]);
        await s.come(came);
        t.deepEqual(
          await s.next(),
          [[left ? 2 : 4, s.costs[left]]],
          `line ${left + 1} is to come`
        );
        await closeAll();
      }
      t.end();
    });

    // The bill has the prices of the receipt that it was made from, but what a
    // unit cost on one made from the bill: 90,200 is both, on different lines.
    test(`made from a receipt, with a line more (${named})`, async (t) => {
      for (const isAuto of [false, true]) {
        const g = await goods(method, kind);
        const item = await g.item();
        const off = kind === 'household' ? 18000 : 9800;
        const [more, came] = [100000, 90200];
        const receipt = await g.receive(
          [{ item, quantity: 5, rate: came }],
          '2026-11-02'
        );
        // An automatic receipt takes only as many as are in stock.
        await g.receive([{ item, quantity: 20, rate: 50000 }], '2026-11-03');
        if (isAuto)
          await (
            await g.fyo.doc.getDoc('Defaults')
          ).setAndSync('purchaseReceiptLocation', g.location);
        const line = { item, account: g.acc('3389'), tax: VAT };
        const bill = await g.post(
          BILL,
          {
            party: 'NCC',
            date: day('2026-11-04'),
            account: g.acc('331'),
            backReference: receipt.name,
            ...(isAuto ? { makeAutoStockTransfer: true } : {}),
          },
          [
            {
              ...line,
              quantity: 10,
              rate: more,
              setItemDiscountAmount: true,
              itemDiscountAmount: off,
            },
            { ...line, quantity: 5, rate: came },
          ]
        );
        if (!isAuto)
          await draftStockTransferFromInvoice(g.fyo, {
            invoiceType: BILL,
            invoice: bill.name!,
            date: '2026-11-05',
            location: g.location,
          });
        const made = (await g.fyo.db.getAllRaw(RECEIPT, {
          fields: ['name', 'submitted'],
          filters: { backReference: bill.name! },
        })) as Any[];
        t.equal(made.length, 1, `${isAuto ? 'automatic' : 'drafted'}: one`);
        t.equal(Boolean(made[0].submitted), isAuto, 'posted at once or not');
        const doc = (await g.fyo.doc.getDoc(RECEIPT, made[0].name)) as Any;
        const at = new Map<number, number>();
        for (const l of doc.items as Any[])
          at.set(l.rate.float, (at.get(l.rate.float) ?? 0) + l.quantity);
        t.deepEqual(
          [...at],
          [[90200, 10]],
          'the ten that never came, and none of the five'
        );
        await closeAll();
      }
      t.end();
    });

    test(`its batches (${named})`, async (t) => {
      const s = await start(
        [
          [4, 90000],
          [4, 80000],
          [4, 80000],
        ],
        ['Lô 1', 'Lô 2', 'Lô 3']
      );
      const doc = await s.draft();
      for (const i of [1, 0]) await doc.remove('items', i);
      await doc.items[0].set('quantity', 3);
      await doc.sync();
      await doc.submit();
      const rest = await s.draft();
      t.deepEqual(
        (rest.items as Any[]).map((l) => [l.quantity, l.batch]),
        [
          [4, 'Lô 1'],
          [4, 'Lô 2'],
          [1, 'Lô 3'],
        ],
        'three of the last batch came'
      );
      await closeAll();
      t.end();
    });
  }
