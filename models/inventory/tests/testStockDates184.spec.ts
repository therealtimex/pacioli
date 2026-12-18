/**
 * Issue 184. A stock document's date is stored as its day, so books opened
 * on a computer further west don't read it a day early. Rows saved before
 * keep their stored moment and the order they had within a day, so nothing
 * they cost changes.
 *
 * The spec sets its own time zones (process.env.TZ, put back after each).
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { StockBalance } from 'reports/inventory/StockBalance';
import { StockLedger } from 'reports/inventory/StockLedger';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { storedCalendarDate } from 'utils/dates';
import { getExistingActiveSerialNumbersForItem } from '../helpers';
import { latestFirst } from '../invoiceReturnStock';
import { inStockOrder, STOCK_DATES_BY_DAY } from '../stockOrder';
import { ValuationMethod } from '../types';
import { stockQuantityAround, valuedEntries } from '../valuation';
import { getItem, getStockTransfer } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const LA = 'America/Los_Angeles';
const HCM = 'Asia/Ho_Chi_Minh';
const ZONES = [LA, 'UTC', HCM];
const SHOP = 'Shop';
const PARTY = 'Reno Supply';
const SLE = ModelNameEnum.StockLedgerEntry;
const { Shipment, PurchaseReceipt } = ModelNameEnum;
/** 10 January 2026 at this hour, local. */
const at = (hour = 0, day = 10) => new Date(2026, 0, day, hour);

async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

type Books = {
  fyo: Fyo;
  knex: Any;
  post: (type: Any, date: Date, quantity: number, rate?: number) => Any;
  /** Stored costs, in the order posted. */
  costs: () => Promise<number[]>;
};

/** A company in `zone` with one item, its ledger empty. */
async function books(
  zone: string,
  method: ValuationMethod,
  run: (b: Books) => Promise<void>
) {
  const was = process.env.TZ;
  process.env.TZ = zone;
  const fyo = getTestFyo();
  try {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'West Coast Test Co',
      fiscalYearStart: '2025-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.singles.InventorySettings!.setAndSync('valuationMethod', method);
    await fyo.doc.getNewDoc('Location', { name: SHOP }).sync();
    await fyo.doc.getNewDoc('Party', { name: PARTY, role: 'Both' }).sync();
    await fyo.doc.getNewDoc('Item', getItem('Widget', 9)).sync();
    await run({
      fyo,
      knex: await knexOf(fyo),
      post: async (type, date, quantity, rate = 5) => {
        const doc = await getStockTransfer(
          type,
          PARTY,
          date,
          [{ item: 'Widget', location: SHOP, quantity, rate }],
          fyo
        );
        await doc.sync();
        await doc.submit();
        return doc;
      },
      costs: async () =>
        (
          (await fyo.db.getAllRaw(SLE, {
            fields: ['name', 'value'],
            orderBy: 'name',
            order: 'asc',
          })) as { value: string }[]
        ).map((r) => Number(r.value)),
    });
  } finally {
    await fyo.close();
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

/** Gives a document and its stock entries the moment an older version kept. */
async function asBefore(b: Books, doc: Any, moment: Date) {
  const date = moment.toISOString();
  await b.knex(doc.schemaName).where({ name: doc.name }).update({ date });
  await b
    .knex(SLE)
    .where({ referenceType: doc.schemaName, referenceName: doc.name })
    .update({ date });
}
/** As if the file hadn't been updated yet, and then: it is, now. */
const notUpdated = (b: Books) =>
  b.knex('PatchRun').where({ name: STOCK_DATES_BY_DAY }).delete();
const updateNow = async (b: Books) => {
  await new Promise((r) => setTimeout(r, 5));
  const now = new Date().toISOString();
  await b.knex('PatchRun').insert({
    name: STOCK_DATES_BY_DAY,
    version: '0.37.0',
    failed: false,
    created: now,
    modified: now,
    createdBy: 'system',
    modifiedBy: 'system',
  });
  await new Promise((r) => setTimeout(r, 5));
};

for (const zone of ZONES) {
  test(`${zone}: every stock document and entry stores its day, whatever the time`, async (t) => {
    await books(zone, ValuationMethod.FIFO, async (b) => {
      const { fyo, knex, post } = b;
      const want = '2026-01-10T00:00:00.000Z';
      for (const hour of [0, 5, 12, 23]) {
        const doc = await post(PurchaseReceipt, at(hour), 2);
        const [own] = await knex(PurchaseReceipt).where({ name: doc.name });
        const [entry] = await knex(SLE).where({ referenceName: doc.name });
        t.deepEqual([own.date, entry.date], [want, want], `at ${hour}:00`);
      }
      const move = fyo.doc.getNewDoc('StockMovement', {
        date: at(18),
        movementType: 'MaterialIssue',
      }) as Any;
      await move.append('items', {
        item: 'Widget',
        fromLocation: SHOP,
        quantity: 1,
      });
      await move.sync();
      const [row] = await knex('StockMovement');
      t.equal(row.date, want, 'a stock movement at 18:00');
      const again = (await fyo.doc.getDoc('StockMovement', move.name, {
        skipDocumentCache: true,
      } as Any)) as Any;
      t.equal(again.date.getTime(), at().getTime(), 'read back: its day here');
    });
    t.end();
  });

  test(`${zone}: old entries of a day come first, in their old order, and new ones follow as posted`, async (t) => {
    await books(zone, ValuationMethod.FIFO, async (b) => {
      const { post, costs, fyo } = b;
      await notUpdated(b);
      // Posted first, at 14:00; the other is dated the day alone, so the old
      // order has it first.
      await asBefore(b, await post(PurchaseReceipt, at(14), 10, 5), at(14));
      await asBefore(b, await post(PurchaseReceipt, at(), 10, 1), at());
      await asBefore(b, await post(Shipment, at(18), 5), at(18));
      t.deepEqual(await costs(), [50, 10, -5], 'the old order: 5 at 1.00');
      const before = (await valuedEntries(fyo)).map((e) => e.name);

      await updateNow(b);
      t.deepEqual(
        (await valuedEntries(fyo)).map((e) => e.name),
        before,
        'the update changes no order'
      );
      await post(PurchaseReceipt, at(), 10, 9);
      await post(Shipment, at(), 5);
      t.deepEqual(
        (await costs()).slice(3),
        [90, -5],
        'the new shipment takes the 5 left at 1.00, not the new receipt'
      );
      await post(Shipment, at(), 10);
      await post(Shipment, at(), 10);
      t.deepEqual((await costs()).slice(5), [-50, -90], 'then the next two');
      const last = (await valuedEntries(fyo)).at(-1)!;
      t.deepEqual(
        [last.balanceQuantity, last.balanceValue.float],
        [0, 0],
        'nothing left over'
      );
      const { before: held } = await stockQuantityAround(fyo, {
        item: 'Widget',
        location: SHOP,
        date: '2026-01-10',
      });
      t.equal(held, 0, 'on hand');
    });
    t.end();
  });

  test(`${zone}: moving average, old and new on one day, and a later document dated back`, async (t) => {
    await books(zone, ValuationMethod.MovingAverage, async (b) => {
      const { post, costs, fyo } = b;
      await notUpdated(b);
      await asBefore(b, await post(PurchaseReceipt, at(), 10, 1), at());
      await asBefore(b, await post(Shipment, at(18), 5), at(18));
      await updateNow(b);
      await post(PurchaseReceipt, at(), 10, 9);
      await post(Shipment, at(), 5);
      // (5 + 90) / 15 = 6.333…, × 5
      t.deepEqual(await costs(), [10, -5, 90, -31.67], 'costs');
      const before = await costs();
      await post(PurchaseReceipt, at(0, 9), 4, 3);
      t.deepEqual(
        (await costs()).slice(0, 4),
        before,
        'a receipt dated the day before changes no cost stored'
      );
      const last = (await valuedEntries(fyo)).at(-1)!;
      t.deepEqual(
        [last.balanceQuantity, last.balanceValue.float],
        [14, 75.33],
        'and the stock is worth the sum of them'
      );
    });
    t.end();
  });

  test(`${zone}: the stock report has an entry on its day, the last day too`, async (t) => {
    await books(zone, ValuationMethod.FIFO, async (b) => {
      const { fyo, post } = b;
      await notUpdated(b);
      await asBefore(b, await post(PurchaseReceipt, at(14), 3), at(14));
      await updateNow(b);
      await post(PurchaseReceipt, at(), 4);
      await post(PurchaseReceipt, at(0, 11), 8);
      const balance = async (fromDate: string, toDate: string) => {
        const r = new StockBalance(fyo);
        r.fromDate = fromDate;
        r.toDate = toDate;
        const [row] = await r._getReportData(true);
        const of = (f: string) =>
          row.cells[r.getColumns().findIndex((c) => c.fieldname === f)]
            .rawValue;
        return [of('openingQuantity'), of('incomingQuantity')];
      };
      t.deepEqual(
        await balance('2026-01-10', '2026-01-10'),
        [0, 7],
        'the 10th'
      );
      t.deepEqual(
        await balance('2026-01-11', '2026-01-11'),
        [7, 8],
        'the 11th'
      );
      t.deepEqual(
        await balance('2026-01-01', '2026-01-09'),
        [0, 0],
        'to the 9th'
      );
      const ledger = new StockLedger(fyo);
      ledger.fromDate = '2026-01-10';
      ledger.toDate = '2026-01-10';
      const rows = await ledger._getReportData(true);
      const col = ledger.getColumns().findIndex((c) => c.fieldname === 'date');
      t.deepEqual(
        rows.map((r) => storedCalendarDate(r.cells[col].rawValue as Date)),
        ['2026-01-10', '2026-01-10'],
        'the stock ledger, that day only'
      );
    });
    t.end();
  });

  test(`${zone}: serial numbers are offered oldest first, by day and then as posted`, async (t) => {
    await books(zone, ValuationMethod.FIFO, async (b) => {
      const { fyo } = b;
      await fyo.singles.InventorySettings!.setAndSync(
        'enableSerialNumber',
        true
      );
      await fyo.doc.getNewDoc('Item', getItem('Drill', 9, false, true)).sync();
      const receive = async (serialNumber: string, date: Date) => {
        const doc = fyo.doc.getNewDoc(PurchaseReceipt, {
          party: PARTY,
          date,
        }) as Any;
        await doc.append('items', {
          item: 'Drill',
          location: SHOP,
          quantity: 1,
          rate: 5,
          serialNumber,
        });
        await doc.sync();
        await doc.submit();
        return doc;
      };
      await notUpdated(b);
      await asBefore(b, await receive('OLD-1', at()), at());
      await updateNow(b);
      await receive('NEW-1', at());
      await receive('EARLY', at(0, 9));
      t.equal(
        (await getExistingActiveSerialNumbersForItem(fyo, 'Drill', 3))
          .split('\n')
          .join(' '),
        'EARLY OLD-1 NEW-1'
      );
    });
    t.end();
  });
}

test('a draft saved in one zone and posted in another keeps its day', async (t: Test) => {
  for (const [from, to] of [
    ['UTC', LA],
    [LA, 'Pacific/Honolulu'],
    [HCM, 'UTC'],
    [HCM, LA],
    [LA, HCM],
  ])
    await books(from, ValuationMethod.FIFO, async ({ fyo, knex }) => {
      const draft = await getStockTransfer(
        PurchaseReceipt,
        PARTY,
        new Date(2026, 0, 1),
        [{ item: 'Widget', location: SHOP, quantity: 10, rate: 5 }],
        fyo
      );
      await draft.sync();
      process.env.TZ = to;
      const doc = (await fyo.doc.getDoc(PurchaseReceipt, draft.name, {
        skipDocumentCache: true,
      } as Any)) as Any;
      await doc.submit();
      const days = [
        ...(await knex(SLE)),
        ...(await knex('AccountingLedgerEntry')),
      ].map((r: Any) => storedCalendarDate(r.date));
      t.deepEqual(
        [...new Set(days)],
        ['2026-01-01'],
        `saved in ${from}, posted in ${to}: stock and ledger`
      );
    });
  t.end();
});

test('the order: by day, the old ones first, then as posted, then what is not posted yet', (t) => {
  const day = '2026-01-10T00:00:00.000Z';
  const row = (name: number | string, created?: string, more = {}) => ({
    name,
    date: day,
    created,
    ...more,
  });
  const names = (rows: Any[]) => rows.map((r) => r.name);
  const rows = [
    row('pending', undefined, { pending: true }),
    row(4, '2026-01-12T10:00:00.000Z'),
    row(3, '2026-01-12T09:00:00.000Z'),
    row(2, '2026-01-10T08:00:00.000Z'),
    row(1, '2026-01-10T09:00:00.000Z'),
    row(5, '2026-01-12T11:00:00.000Z', { date: '2026-01-09' }),
  ];
  t.deepEqual(
    names(inStockOrder(rows, '2026-01-12T09:00:00.000Z')),
    [5, 2, 1, 3, 4, 'pending'],
    'old rows stay as given; one posted at the very moment is new'
  );
  t.deepEqual(
    names(inStockOrder(rows, null)),
    [5, 4, 3, 2, 1, 'pending'],
    'a file never updated: as given'
  );
  const sources = [
    { name: 'A', date: day, created: '2026-01-12T10:00:00.000Z' },
    {
      name: 'B',
      date: '2026-01-10T08:00:00.000Z',
      created: '2026-01-10T09:00:00.000Z',
    },
    { name: 'C', date: day, created: '2026-01-12T11:00:00.000Z' },
  ];
  const was = process.env.TZ;
  process.env.TZ = LA;
  t.deepEqual(
    names(latestFirst(sources, '2026-01-12T09:00:00.000Z')),
    ['C', 'A', 'B'],
    'a return takes the latest source first'
  );
  if (was === undefined) delete process.env.TZ;
  else process.env.TZ = was;
  t.end();
});
