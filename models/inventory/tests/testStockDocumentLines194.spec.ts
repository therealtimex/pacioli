/**
 * Issue 194: a stock document's lines are checked together. Each line used
 * to be checked against the ledger alone, so two lines of 3 with 5 in stock
 * both passed and left −1.
 *
 * What one line brings in, a later line of the same document may take out;
 * a later-dated entry is compared with the whole document.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { MovementTypeEnum } from '../types';
import { getItem, getStockMovement, getStockTransfer } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const A = 'Shelf A';
const B = 'Shelf B';
const PARTY = 'Corvale Parts';
const { MaterialIssue, MaterialReceipt, MaterialTransfer, Manufacture } =
  MovementTypeEnum;
const day = (n: number) => new Date(2026, 2, n, 12);
let items = 0;

type Row = Omit<Any, 'rate'> & { quantity: number };

/** A new item, with `quantity` received at A on 1 March. */
async function stocked(
  quantity: number,
  opts: { batch?: string; serials?: string[] } = {}
): Promise<string> {
  const name = `Part ${++items}`;
  const item = getItem(name, 10, !!opts.batch, !!opts.serials);
  await fyo.doc.getNewDoc(ModelNameEnum.Item, item).sync();
  if (quantity) {
    const row = {
      item: name,
      to: A,
      quantity,
      batch: opts.batch,
      serialNumber: opts.serials?.join('\n'),
    };
    await move(MaterialReceipt, 1, [row]);
  }
  return name;
}

async function move(type: MovementTypeEnum, on: number, rows: Row[]) {
  const doc = await getStockMovement(
    type,
    day(on),
    rows.map((r) => ({ rate: 10, ...r })) as Any[],
    fyo
  );
  await doc.sync();
  await doc.submit();
  return doc;
}

async function transfer(
  schema: ModelNameEnum.Shipment | ModelNameEnum.PurchaseReceipt,
  on: number,
  rows: Row[]
) {
  const doc = await getStockTransfer(
    schema,
    PARTY,
    day(on),
    rows.map((r) => ({ rate: 10, location: A, ...r })) as Any[],
    fyo
  );
  for (const [i, { batch }] of rows.entries())
    if (batch) await (doc as Any).items[i].set('batch', batch);
  await doc.sync();
  await doc.submit();
  return doc;
}

const held = async (item: string, location = A, batch?: string) =>
  (await fyo.db.getStockQuantity(
    item,
    location,
    undefined,
    undefined,
    batch
  )) ?? 0;

/** Refused for too little stock; and nothing of it is in the stock ledger. */
async function refused(
  t: test.Test,
  send: () => Promise<unknown>,
  item: string,
  left: number,
  what: string
) {
  let said = 'it posted';
  try {
    await send();
  } catch (e) {
    said = (e as Error).message;
  }
  t.match(said, /Insufficient Quantity/, `${what}: refused`);
  t.equal(await held(item), left, `${what}: ${left} still there`);
}

/**
 * The same for a cancel. The check itself is asked: since issue 281 the
 * cancel names the later documents to cancel first, where that helps.
 */
async function refusedCancel(
  t: test.Test,
  doc: Doc,
  item: string,
  left: number,
  what: string
) {
  await refused(t, () => (doc as Any).assertEnoughLeft(), item, left, what);
  const cancelled = await doc.cancel().then(
    () => true,
    () => false
  );
  t.notOk(cancelled, `${what}: the cancel too`);
  t.equal(await held(item), left, `${what}: nothing was cancelled`);
}

test('setup', async (t) => {
  for (const name of [A, B])
    await fyo.doc.getNewDoc(ModelNameEnum.Location, { name }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
    .sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Location, A));
});

test('two lines of one item take more than there is', async (t) => {
  const kinds: [string, (item: string, n: number[]) => Promise<Doc>][] = [
    [
      'shipment',
      (item, n) =>
        transfer(
          ModelNameEnum.Shipment,
          2,
          n.map((quantity) => ({ item, quantity }))
        ),
    ],
    [
      'issue',
      (item, n) =>
        move(
          MaterialIssue,
          2,
          n.map((quantity) => ({ item, from: A, quantity }))
        ),
    ],
    [
      'transfer',
      (item, n) =>
        move(
          MaterialTransfer,
          2,
          n.map((quantity) => ({ item, from: A, to: B, quantity }))
        ),
    ],
  ];
  for (const [kind, send] of kinds) {
    const item = await stocked(5);
    await refused(
      t,
      () => send(item, [3, 3]),
      item,
      5,
      `${kind}, 3 and 3 of 5`
    );
    await send(item, [3, 2]);
    t.equal(await held(item), 0, `${kind}, 3 and 2 of 5: posts`);
    const tenths = await stocked(0.3);
    await send(tenths, [0.1, 0.2]);
    t.ok(Math.abs(await held(tenths)) < 1e-9, `${kind}, 0.1 and 0.2 of 0.3`);
  }
  const item = await stocked(5);
  const made = await stocked(0);
  const build = (n: number[]) =>
    move(Manufacture, 2, [
      ...n.map((quantity) => ({ item, from: A, quantity })),
      { item: made, to: A, quantity: 1 },
    ]);
  await refused(t, () => build([3, 3]), item, 5, 'manufacture, 3 and 3 of 5');
  await build([3, 2]);
  t.equal(await held(item), 0, 'manufacture, 3 and 2 of 5: posts');
});

test('per batch and per location', async (t) => {
  const item = await stocked(5, { batch: 'LOT-1' });
  await move(MaterialReceipt, 1, [
    { item, to: A, quantity: 5, batch: 'LOT-2' },
    { item, to: B, quantity: 5, batch: 'LOT-1' },
  ]);
  const row = (batch: string, quantity: number, from = A) => ({
    item,
    from,
    batch,
    quantity,
  });
  await refused(
    t,
    () => move(MaterialIssue, 2, [row('LOT-1', 3), row('LOT-1', 3)]),
    item,
    10,
    'one batch, 3 and 3 of 5'
  );
  await move(MaterialIssue, 2, [
    row('LOT-1', 3),
    row('LOT-2', 3),
    row('LOT-1', 3, B),
  ]);
  t.deepEqual(
    [
      await held(item, A, 'LOT-1'),
      await held(item, A, 'LOT-2'),
      await held(item, B, 'LOT-1'),
    ],
    [2, 2, 2],
    'another batch or another location is its own stock'
  );
});

test('what a line brings in, a later line may take', async (t) => {
  const item = await stocked(5);
  const out = { item, from: A, to: B, quantity: 5 };
  const back = { item, from: B, to: A, quantity: 5 };
  await move(MaterialTransfer, 2, [out, back, out]);
  t.deepEqual(
    [await held(item), await held(item, B)],
    [0, 5],
    'out, back and out again posts'
  );
  const fresh = await stocked(5);
  await move(MaterialTransfer, 2, [
    { item: fresh, from: A, to: B, quantity: 5 },
    { item: fresh, from: B, to: A, quantity: 2 },
  ]);
  t.deepEqual(
    [await held(fresh), await held(fresh, B)],
    [2, 3],
    'and stock the document itself moved there'
  );
  const late = await stocked(0);
  await refused(
    t,
    () =>
      move(Manufacture, 2, [
        { item: late, from: A, quantity: 1 },
        { item: late, to: A, quantity: 1 },
      ]),
    late,
    0,
    'taken before the line that brings it in'
  );
});

test('dated back: against every later entry, the whole document', async (t) => {
  const item = await stocked(10);
  await move(MaterialIssue, 20, [{ item, from: A, quantity: 5 }]);
  await move(MaterialReceipt, 25, [{ item, to: A, quantity: 9 }]);
  const issue = (n: number[]) =>
    move(
      MaterialIssue,
      10,
      n.map((quantity) => ({ item, from: A, quantity }))
    );
  await refused(t, () => issue([3, 3]), item, 14, '3 and 3, with 5 to spare');
  await issue([3, 2]);
  t.equal(await held(item), 9, '3 and 2 posts');
});

test('returned to the supplier', async (t) => {
  const item = await stocked(0);
  const receipt = await transfer(ModelNameEnum.PurchaseReceipt, 2, [
    { item, quantity: 3 },
    { item, quantity: 3 },
  ]);
  await move(MaterialIssue, 3, [{ item, from: A, quantity: 1 }]);
  const giveBack = async (n: number[]) => {
    const doc = (await (receipt as Any).getReturnDoc()) as Doc;
    await doc.set('date', day(4));
    await doc.set('items', []);
    for (const quantity of n)
      await doc.append('items', {
        item,
        location: A,
        quantity: -quantity,
        rate: 10,
      });
    await doc.sync();
    await doc.submit();
  };
  let said = '';
  try {
    await giveBack([3, 3]);
  } catch (e) {
    said = (e as Error).message;
  }
  t.ok(said, `3 and 3 with 5 left: refused (${said.split('\n')[0]})`);
  t.equal(await held(item), 5, 'and 5 are still there');
});

test('a receipt with two lines, cancelled', async (t) => {
  const item = await stocked(0);
  const two = [
    { item, quantity: 3 },
    { item, quantity: 3 },
  ];
  const receipt = await transfer(ModelNameEnum.PurchaseReceipt, 2, two);
  const used = await move(MaterialIssue, 3, [{ item, from: A, quantity: 1 }]);
  await refusedCancel(t, receipt, item, 5, 'one unit used since');
  await used.cancel();
  await (await fyo.doc.getDoc(receipt.schemaName, receipt.name!)).cancel();
  t.equal(await held(item), 0, 'that undone, it cancels');

  const kit = await stocked(5);
  const trip = await move(MaterialTransfer, 2, [
    { item: kit, from: A, to: B, quantity: 5 },
    { item: kit, from: B, to: A, quantity: 5 },
  ]);
  await trip.cancel();
  t.deepEqual(
    [await held(kit), await held(kit, B)],
    [5, 0],
    'there and back, cancelled: as before it'
  );

  // B holds 2 and the first line takes 5 back from it: the second line's 3,
  // posted after it, come back as well.
  const partly = await move(MaterialTransfer, 2, [
    { item: kit, from: A, to: B, quantity: 5 },
    { item: kit, from: B, to: A, quantity: 3 },
  ]);
  t.deepEqual([await held(kit), await held(kit, B)], [3, 2]);
  await partly.cancel();
  t.deepEqual(
    [await held(kit), await held(kit, B)],
    [5, 0],
    'there and partly back, cancelled: as before it'
  );
});

test('serial numbers', async (t) => {
  const serials = ['S194-1', 'S194-2'];
  const item = await stocked(2, { serials });
  const line = (serialNumber: string) => ({
    item,
    from: A,
    quantity: 1,
    serialNumber,
  });
  await refused(
    t,
    () => move(MaterialIssue, 2, [line('S194-1'), line('S194-1')]),
    item,
    2,
    'one serial number on two lines'
  );
  await move(MaterialIssue, 2, [line('S194-1'), line('S194-2')]);
  t.equal(await held(item), 0, 'one each: posts');

  const own = await stocked(0, { serials: [] });
  const receipt = await move(MaterialReceipt, 2, [
    { item: own, to: A, quantity: 1, serialNumber: 'S194-3' },
  ]);
  await move(MaterialIssue, 3, [
    { item: own, from: A, quantity: 1, serialNumber: 'S194-3' },
  ]);
  await refusedCancel(t, receipt, own, 0, 'its receipt, once used');
});

test('cancelled: each batch, whatever else is in stock', async (t) => {
  const item = await stocked(5, { batch: 'LOT-3' });
  const receipt = await move(MaterialReceipt, 1, [
    { item, to: A, quantity: 5, batch: 'LOT-4' },
  ]);
  const gone = await move(MaterialIssue, 2, [
    { item, from: A, quantity: 5, batch: 'LOT-4' },
  ]);
  await refusedCancel(t, receipt, item, 5, 'its batch has gone out');
  await gone.cancel();
  await (await fyo.doc.getDoc(receipt.schemaName, receipt.name!)).cancel();
  t.deepEqual(
    [await held(item, A, 'LOT-3'), await held(item, A, 'LOT-4')],
    [5, 0],
    'with all of it there, it cancels'
  );
});

test('cancelled: each serial number, at every later date', async (t) => {
  const item = await stocked(1, { serials: ['S194-4'] });
  const numbers = ['S194-5', 'S194-6'];
  const receipt = await move(MaterialReceipt, 1, [
    { item, to: A, quantity: 2, serialNumber: numbers.join('\n') },
  ]);
  const line = { item, quantity: 1, serialNumber: 'S194-6' };
  const away = await move(MaterialTransfer, 3, [{ ...line, from: A, to: B }]);
  await refusedCancel(t, receipt, item, 2, 'one of its two has left');
  const back = await move(MaterialTransfer, 5, [{ ...line, from: B, to: A }]);
  await refusedCancel(t, receipt, item, 3, 'it left and came back');
  await refusedCancel(t, away, item, 3, 'the trip out, before back');
  await back.cancel();
  await (await fyo.doc.getDoc(away.schemaName, away.name!)).cancel();
  await (await fyo.doc.getDoc(receipt.schemaName, receipt.name!)).cancel();
  t.equal(await held(item), 1, 'nothing taken since: it cancels');
});

/** As v0.4.26 cancelled it: no check of what is left (issues 194, 281). */
const cancelUnchecked = async (doc: Doc) => {
  doc.beforeCancel = () => Promise.resolve();
  await doc.cancel();
};

test('cancelled below zero: the amount counts what the cancel takes', async (t) => {
  const item = await stocked(0);
  const receive = (on: number, quantity: number) =>
    transfer(ModelNameEnum.PurchaseReceipt, on, [{ item, quantity }]);
  const first = await receive(1, 5);
  const other = await receive(2, 3);
  await move(MaterialIssue, 4, [{ item, from: A, quantity: 5 }]);
  await cancelUnchecked(first);
  t.equal(await held(item), -2, 'as v0.4.26 left it');
  let said = '';
  try {
    await other.cancel();
  } catch (e) {
    said = (e as Error).message;
  }
  t.match(
    said,
    /receipt of 5 that is missing, dated before 2026-03-04/,
    '2 short now, 5 without it'
  );
  await receive(3, 5);
  await (await fyo.doc.getDoc(other.schemaName, other.name!)).cancel();
  t.equal(await held(item), 0, 'those 5 received, it cancels');
});

test('cancelled: a batch an earlier version left below zero', async (t) => {
  const item = await stocked(9, { batch: 'LOT-5' });
  const batch = 'LOT-6';
  const receive = (on: number, quantity: number) =>
    transfer(ModelNameEnum.PurchaseReceipt, on, [{ item, quantity, batch }]);
  const again = async (doc: Doc) =>
    await (await fyo.doc.getDoc(doc.schemaName, doc.name!)).cancel();
  const first = await receive(1, 5);
  // Nothing in all: there and back, of a batch that is below zero then.
  const trip = await move(MaterialTransfer, 3, [
    { item, from: A, to: B, quantity: 1, batch },
    { item, from: B, to: A, quantity: 1, batch },
  ]);
  const gone = await move(MaterialIssue, 4, [
    { item, from: A, quantity: 5, batch },
  ]);
  const other = await receive(6, 3);
  const returned = (await (other as Any).getReturnDoc()) as Doc;
  await returned.set('date', day(7));
  await returned.sync();
  await returned.submit();
  await cancelUnchecked(first);
  t.equal(await held(item, A, batch), -5, 'as v0.4.26 left it');

  await returned.cancel();
  t.equal(await held(item, A, batch), -2, 'a return to the supplier undone');
  // Enough is left for it; issue 281 asks for the issue that took its goods
  // to go before it.
  await (trip as Any).assertEnoughLeft();
  const why = await again(trip).then(
    () => 'cancelled',
    (e) => (e as Error).message
  );
  t.ok(why.includes(`First cancel StockMovement ${gone.name!} (`), why);
  await cancelUnchecked(trip);
  t.equal(await held(item, A, batch), -2, 'there and back undone');
  let said = '';
  try {
    await other.cancel();
  } catch (e) {
    said = (e as Error).message;
  }
  t.match(
    said,
    /batch LOT-6, went below zero in Shelf A on 2026-03-04/,
    'since when'
  );
  t.match(
    said,
    /receipt of 5 that is missing, dated 2026-03-04 or earlier/,
    'and how'
  );
  t.equal(await held(item, A, batch), -2, 'nothing was cancelled');

  const missing = await receive(4, 5);
  await again(other);
  t.equal(await held(item, A, batch), 0, 'that received, it cancels');
  await refusedCancel(t, missing, item, 9, 'not the one now needed');
  await gone.cancel();
  t.equal(await held(item, A, batch), 5, 'what took it out always cancels');
  await again(missing);
  t.equal(await held(item, A, batch), 0, 'and then the receipt');
});

closeTestFyo(fyo, __filename);
