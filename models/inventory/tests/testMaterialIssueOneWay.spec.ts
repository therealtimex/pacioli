/**
 * A material issue takes goods out of stock (found with issue 187). One with
 * a To location on a line used to post: the goods arrived there, while the
 * ledger took their value off stock in hand, so the two no longer agreed.
 * Refused at posting; a document posted before stays, and can be cancelled.
 * The same for a material receipt with a From location: 4 at 10 each moved
 * between two places added 40 to the ledger and nothing to the stock.
 *
 * All names and figures are made up (shared rule 9).
 */
import { getStockValueTieTool } from 'agent-tools/tools/stock';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { StockMovement } from '../StockMovement';
import { oneWayMovements } from '../stockReads';
import { MovementTypeEnum } from '../types';
import { getItem, getStockMovement } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const A = 'Bay A';
const B = 'Bay B';
const FLOUR = 'Flour';
const SUGAR = 'Sugar';
const { MaterialIssue, MaterialReceipt, MaterialTransfer } = MovementTypeEnum;
const day = (n: number) => new Date(2026, 2, n, 12);

async function draft(type: MovementTypeEnum, on: number, rows: Any[]) {
  const doc = await getStockMovement(
    type,
    day(on),
    rows.map((r) => ({ rate: 10, ...r })),
    fyo
  );
  await doc.sync();
  return doc;
}

const held = async (item: string, location: string) =>
  (await fyo.db.getStockQuantity(item, location)) ?? 0;

const said = (doing: Promise<unknown>) =>
  doing.then(
    () => 'posted',
    (e) => (e as Error).message
  );

const entriesOf = async (schemaName: string, name: string) =>
  (
    await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { referenceName: name },
    })
  ).length;

test('setup', async (t) => {
  for (const name of [A, B])
    await fyo.doc.getNewDoc(ModelNameEnum.Location, { name }).sync();
  for (const name of [FLOUR, SUGAR])
    await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(name, 10)).sync();
  const receipt = await draft(MaterialReceipt, 1, [
    { item: FLOUR, to: A, quantity: 20 },
    { item: SUGAR, to: A, quantity: 20 },
  ]);
  await receipt.submit();
  t.equal(await held(SUGAR, A), 20);
});

test('an issue with a To location', async (t) => {
  const issue = await draft(MaterialIssue, 2, [
    { item: FLOUR, from: A, quantity: 2 },
    { item: SUGAR, from: A, to: B, quantity: 3 },
  ]);
  t.ok(issue.name, 'the draft saves');
  const words = await said(issue.submit());
  t.match(words, /^Line 2 \(Sugar\)/, 'refused at posting, naming the line');
  t.match(words, /To location, Bay B/, 'and the location');
  t.deepEqual(
    [
      await held(FLOUR, A),
      await held(SUGAR, A),
      await held(SUGAR, B),
      await entriesOf('AccountingLedgerEntry', issue.name!),
    ],
    [20, 20, 0, 0],
    'nothing of it posted'
  );

  const again = (await fyo.doc.getDoc(issue.schemaName, issue.name!, {
    skipDocumentCache: true,
  })) as StockMovement;
  await again.items![1].set('toLocation', null);
  await again.sync();
  t.equal(await said(again.submit()), 'posted', 'without it, it posts');
  t.equal(await held(SUGAR, A), 17, 'and the goods are out');

  const move = await draft(MaterialTransfer, 3, [
    { item: SUGAR, from: A, to: B, quantity: 3 },
  ]);
  t.equal(await said(move.submit()), 'posted', 'a transfer moves them');
  t.equal(await held(SUGAR, B), 3);
});

test('a receipt with a From location', async (t) => {
  const before = [await held(FLOUR, A), await held(FLOUR, B)];
  const receipt = await draft(MaterialReceipt, 4, [
    { item: SUGAR, to: A, quantity: 1 },
    { item: FLOUR, from: A, to: B, quantity: 4 },
  ]);
  const words = await said(receipt.submit());
  t.match(words, /^Line 2 \(Flour\)/, 'refused at posting, naming the line');
  t.match(words, /From location, Bay A/, 'and the location');
  t.deepEqual(
    [
      await held(FLOUR, A),
      await held(FLOUR, B),
      await entriesOf('AccountingLedgerEntry', receipt.name!),
    ],
    [...before, 0],
    'nothing of it posted'
  );
});

test('ones posted before are left alone, listed, and can be cancelled', async (t) => {
  const check = StockMovement.prototype.assertOneWay;
  StockMovement.prototype.assertOneWay = () => undefined;
  const old = [
    await draft(MaterialIssue, 4, [
      { item: FLOUR, from: A, quantity: 1 },
      { item: FLOUR, from: A, to: B, quantity: 4 },
    ]),
    await draft(MaterialReceipt, 5, [
      { item: SUGAR, from: A, to: B, quantity: 2 },
    ]),
  ];
  try {
    for (const doc of old) await doc.submit();
  } finally {
    StockMovement.prototype.assertOneWay = check;
  }
  t.equal(await held(FLOUR, B), 4, 'as v0.4.28 posted it');
  const tie = () =>
    getStockValueTieTool.run({ fyo } as Any, {
      asOf: '2026-03-31',
    }) as Promise<Any>;
  const { ties, difference, oneWayMovements: listed } = await tie();
  t.deepEqual(
    [ties, Number(difference)],
    [false, 20],
    'the ledger is 40 short by the issue and 20 over by the receipt'
  );
  const [issue, receipt] = old.map((doc) => doc.name);
  t.deepEqual(
    listed,
    [
      {
        name: issue,
        date: '2026-03-04',
        movementType: 'MaterialIssue',
        line: 2,
        item: FLOUR,
        quantity: 4,
        fromLocation: A,
        toLocation: B,
      },
      {
        name: receipt,
        date: '2026-03-05',
        movementType: 'MaterialReceipt',
        line: 1,
        item: SUGAR,
        quantity: 2,
        fromLocation: A,
        toLocation: B,
      },
    ],
    'both are listed, not the transfer nor the issue that only takes out'
  );
  t.deepEqual(
    (await oneWayMovements(fyo, '2026-03-04')).map((m) => m.name),
    [issue],
    'as at the day asked'
  );
  for (const doc of old) {
    const stored = await fyo.doc.getDoc(doc.schemaName, doc.name!, {
      skipDocumentCache: true,
    });
    await stored.cancel();
  }
  t.deepEqual(
    [await held(FLOUR, A), await held(FLOUR, B)],
    [18, 0],
    'cancelled: the goods are back'
  );
  const after = await tie();
  t.deepEqual(
    [after.ties, after.oneWayMovements],
    [true, undefined],
    'stock and the ledger agree, and nothing is listed'
  );
});

closeTestFyo(fyo, __filename);
