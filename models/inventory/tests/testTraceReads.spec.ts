/**
 * Pacioli (#20): where each batch and serial number is
 * (models/inventory/traceReads.ts), from the stock ledger as at a date.
 *
 * A batch LB-001 of Lens: 10 received into Bay A, 4 moved to Bay B, 1
 * issued from Bay B. Serial numbers SN-01 and SN-02 of Scope: both received
 * into Bay A; SN-01 shipped, SN-02 moved to Bay B.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { stockValueTie } from 'models/inventory/stockReads';
import {
  batchesOf,
  batchWhere,
  serialsOf,
  serialWhere,
} from 'models/inventory/traceReads';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);
const day = (d: string) => new Date(`${d}T00:00:00`);

async function post(schemaName: string, values: Any, items: Any[]): Promise<Doc> {
  const doc = fyo.doc.getNewDoc(schemaName, values);
  for (const i of items) await doc.append('items', { ...i });
  await doc.sync();
  await doc.submit();
  return doc;
}

test('trace: setup', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  await settings.set('enableBatches', true);
  await settings.set('enableSerialNumber', true);
  await settings.sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Item, { name: 'Lens', rate: 20, trackItem: true, hasBatch: true }).sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Item, { name: 'Scope', rate: 300, trackItem: true, hasSerialNumber: true }).sync();
  for (const name of ['Bay A', 'Bay B']) {
    await fyo.doc.getNewDoc(ModelNameEnum.Location, { name }).sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Trace Customer', role: 'Customer' }).sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Trace Supplier', role: 'Supplier' }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Batch, { name: 'LB-001', item: 'Lens', expiryDate: day('2027-01-31'), manufactureDate: day('2026-01-10') })
    .sync();
  t.pass('items, locations, a batch');
});

test('trace: the movements', async (t) => {
  await post('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-02-02') }, [
    { item: 'Lens', toLocation: 'Bay A', quantity: 10, rate: 20, batch: 'LB-001' },
  ]);
  await post('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-02-03') }, [
    { item: 'Scope', toLocation: 'Bay A', quantity: 2, rate: 300, serialNumber: 'SN-01\nSN-02' },
  ]);
  await post('StockMovement', { movementType: 'MaterialTransfer', date: day('2026-02-05') }, [
    { item: 'Lens', fromLocation: 'Bay A', toLocation: 'Bay B', quantity: 4, rate: 20, batch: 'LB-001' },
  ]);
  await post('StockMovement', { movementType: 'MaterialIssue', date: day('2026-02-07') }, [
    { item: 'Lens', fromLocation: 'Bay B', quantity: 1, rate: 20, batch: 'LB-001' },
  ]);
  await post('Shipment', { party: 'Trace Customer', date: day('2026-02-10') }, [
    { item: 'Scope', location: 'Bay A', quantity: 1, rate: 500, serialNumber: 'SN-01' },
  ]);
  await post('StockMovement', { movementType: 'MaterialTransfer', date: day('2026-02-12') }, [
    { item: 'Scope', fromLocation: 'Bay A', toLocation: 'Bay B', quantity: 1, rate: 300, serialNumber: 'SN-02' },
  ]);
  t.pass('posted');
});

test('trace: where the batch is', async (t) => {
  const now = await batchWhere(fyo, { batch: 'LB-001' });
  t.deepEqual(
    [now?.item, now?.expiryDate, now?.locations.map((l) => [l.location, l.quantity, l.value.round(2)]), now?.quantity],
    ['Lens', '2027-01-31', [['Bay A', 6, '120.00'], ['Bay B', 3, '60.00']], 9],
    'LB-001: 6 in Bay A, 3 in Bay B (20 each)'
  );
  t.deepEqual(
    now?.movements.map((m) => [m.date, m.referenceType, m.location, m.quantity]),
    [
      ['2026-02-02', 'StockMovement', 'Bay A', 10],
      ['2026-02-05', 'StockMovement', 'Bay A', -4],
      ['2026-02-05', 'StockMovement', 'Bay B', 4],
      ['2026-02-07', 'StockMovement', 'Bay B', -1],
    ],
    'its movements, in order'
  );
  const before = await batchWhere(fyo, { batch: 'LB-001', asOf: '2026-02-04' });
  t.deepEqual(before?.locations.map((l) => [l.location, l.quantity]), [['Bay A', 10]], 'as at 4 February: all 10 in Bay A');
  t.equal((await batchesOf(fyo, { item: 'Lens' })).length, 1, "the item's batches");
  t.equal(await batchWhere(fyo, { batch: 'NO-SUCH' }), null, 'an unknown batch: null');
});

test('trace: where each serial number is', async (t) => {
  const one = await serialWhere(fyo, { serialNumber: 'SN-01' });
  t.deepEqual(
    [one?.status, one?.location, one?.inStock, one?.consistent],
    ['Delivered', null, false, true],
    'SN-01: shipped, Delivered, not in stock'
  );
  const two = await serialWhere(fyo, { serialNumber: 'SN-02' });
  t.deepEqual(
    [two?.status, two?.location, two?.inStock, two?.consistent],
    ['Active', 'Bay B', true, true],
    'SN-02: Active, in Bay B'
  );
  t.deepEqual(
    two?.movements.map((m) => [m.date, m.location, m.quantity]),
    [
      ['2026-02-03', 'Bay A', 1],
      ['2026-02-12', 'Bay A', -1],
      ['2026-02-12', 'Bay B', 1],
    ],
    "SN-02's movements"
  );
  t.equal((await serialWhere(fyo, { serialNumber: 'SN-01', asOf: '2026-02-05' }))?.location, 'Bay A', 'SN-01 as at 5 February: Bay A');
  t.deepEqual(
    (await serialsOf(fyo, { item: 'Scope' })).map((s) => [s.serialNumber, s.location]),
    [['SN-01', null], ['SN-02', 'Bay B']],
    "the item's serial numbers"
  );
});

test('trace: a serial-numbered purchase return takes the unit out (verifier-2 r24)', async (t) => {
  const pr = await post('PurchaseReceipt', { party: 'Trace Supplier', date: day('2026-03-02') }, [
    { item: 'Scope', location: 'Bay A', quantity: 1, rate: 300, serialNumber: 'SN-03' },
  ]);
  t.deepEqual(
    [(await serialWhere(fyo, { serialNumber: 'SN-03' }))?.location, (await serialWhere(fyo, { serialNumber: 'SN-03' }))?.status],
    ['Bay A', 'Active'],
    'received: SN-03 in Bay A, Active'
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ret = (await (pr as any).getReturnDoc()) as Doc;
  await ret.set('date', day('2026-03-05'));
  await ret.sync();
  await ret.submit();
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, { fields: ['quantity'], filters: { referenceName: ret.name! } })) as { quantity: number }[];
  t.deepEqual(entries.map((e) => Number(e.quantity)), [-1], 'the return writes −1 (it wrote +1)');
  const back = await serialWhere(fyo, { serialNumber: 'SN-03' });
  t.deepEqual([back?.location, back?.inStock, back?.status, back?.consistent], [null, false, 'Delivered', true], 'returned: not in stock, Delivered, consistent');
  t.ok((await stockValueTie(fyo, '2026-03-31')).ties, 'the tie holds');
  await (ret as Doc).cancel();
  const again = await serialWhere(fyo, { serialNumber: 'SN-03' });
  t.deepEqual([again?.location, again?.status, again?.consistent], ['Bay A', 'Active', true], 'the return cancelled: back in Bay A, Active');
  t.ok((await stockValueTie(fyo, '2026-03-31')).ties, 'the tie holds');
});

closeTestFyo(fyo, __filename);
