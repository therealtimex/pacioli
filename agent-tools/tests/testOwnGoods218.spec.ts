/**
 * Issue 218, step 2: a stock document is costed from its own goods'
 * entries only. So a stock entry that can't be read (a damaged company
 * file) stops only its own goods: other goods are shipped and posted as
 * before. It is still named where an owner or their agent looks: the
 * stock value tie, the stock balance and the stock ledger refuse and name
 * it, and so does any document with those goods. Nothing is posted.
 *
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import { MovementTypeEnum } from 'models/inventory/types';
import { getItem, getStockMovement } from 'models/inventory/tests/helpers';
import { getStockTransfer } from 'models/inventory/tests/helpers';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const BAY = 'Bay A';
const PARTY = 'Corvale Grains';
const day = (n: number) => new Date(2026, 2, n, 12);
const said = (doing: Promise<unknown>) =>
  doing.then(
    () => 'done',
    (e) => `${(e as Error).name}: ${(e as Error).message}`
  );

/** The knex instance under fyo.db (as testDiscardDraft does). */
async function knexOf(): Promise<Any> {
  const proto = DatabaseManager.prototype as Any;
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

const shipment = async (item: string, quantity: number) =>
  (await getStockTransfer(
    ModelNameEnum.Shipment,
    PARTY,
    day(5),
    [{ item, location: BAY, quantity, rate: 20 }],
    fyo
  )) as Any;

const entriesOf = async (name: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'quantity', 'value'],
    filters: { referenceName: name },
  })) as { item: string; quantity: number; value: string }[];

let entry = '';
const damaged = (text: string) =>
  text.includes(`Stock entry ${entry} (Millet in ${BAY}`) &&
  text.includes('"1.2.3"') &&
  text.includes('nothing was changed');

test('two goods received, one entry damaged', async (t) => {
  await fyo.doc.getNewDoc('Location', { name: BAY }).sync();
  await fyo.doc.getNewDoc('Party', { name: PARTY, role: 'Both' }).sync();
  for (const [name, rate] of [
    ['Teff', 10],
    ['Millet', 7],
  ] as const) {
    await fyo.doc.getNewDoc('Item', getItem(name, 10)).sync();
    const doc = (await getStockMovement(
      MovementTypeEnum.MaterialReceipt,
      day(1),
      [{ item: name, to: BAY, quantity: 10, rate }],
      fyo
    )) as Any;
    await doc.sync();
    await doc.submit();
  }
  const [millet] = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['name'],
    filters: { item: 'Millet' },
  })) as { name: string }[];
  entry = millet.name;
  // Not a number pesa can read: a company file damaged outside Pacioli.
  await (await knexOf())('StockLedgerEntry')
    .where({ name: entry })
    .update({ value: '1.2.3' });
  t.end();
});

test("other goods aren't stopped by it", async (t) => {
  const doc = await shipment('Teff', 4);
  t.equal(await said(doc.sync()), 'done', 'saved');
  t.equal(await said(doc.submit()), 'done', 'posted');
  t.deepEqual(
    (await entriesOf(doc.name)).map((e) => [e.item, e.quantity, +e.value]),
    [['Teff', -4, -40]],
    'at its cost, 4 at 10'
  );
  t.end();
});

test('its own goods are, and the entry is named', async (t) => {
  const doc = await shipment('Millet', 2);
  const saving = await said(doc.sync());
  t.ok(damaged(saving), `saving refused: ${saving}`);
  t.notOk(saving.startsWith('ValidationError'), 'not a rule of the books');
  t.equal(doc.submitted, false, 'not posted');
  t.equal(
    (
      await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: ['name'],
        filters: { item: 'Millet' },
      })
    ).length,
    1,
    'no entry for Millet but the damaged one'
  );
  t.end();
});

test('where an owner or their agent looks', async (t) => {
  for (const [tool, input] of [
    ['get_stock_value_tie', { asOf: '2026-12-31' }],
    ['get_stock_balance', { asOf: '2026-12-31' }],
    ['get_stock_ledger', { fromDate: '2026-01-01', toDate: '2026-12-31' }],
  ] as const) {
    const out = await invokeAgentTool(fyo, tool, input).then(
      () => ({ code: 'answered', message: '' }),
      (e) => ({ code: (e as Any).code, message: (e as Error).message })
    );
    t.equal(out.code, 'EXECUTION_ERROR', `${tool} refuses`);
    t.ok(damaged(out.message), `${tool} names it: ${out.message}`);
  }
  t.end();
});

test('repaired, its goods go out again at their cost', async (t) => {
  await (await knexOf())('StockLedgerEntry')
    .where({ name: entry })
    .update({ value: '70.00000000000' });
  const doc = await shipment('Millet', 2);
  t.equal(await said(doc.sync()), 'done', 'saved');
  t.equal(await said(doc.submit()), 'done', 'posted');
  t.deepEqual(
    (await entriesOf(doc.name)).map((e) => [e.item, e.quantity, +e.value]),
    [['Millet', -2, -14]],
    '2 at 7'
  );
  const tie = await invokeAgentTool(fyo, 'get_stock_value_tie', {
    asOf: '2026-12-31',
  });
  t.equal((tie.result as Any).ties, true, 'the stock value ties');
  t.end();
});

test('close', async () => closeTestFyo(fyo, __filename));
