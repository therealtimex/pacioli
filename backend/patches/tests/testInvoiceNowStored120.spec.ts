/** Synthetic old rows; real SQLite transaction, no ledger writes. */
import test from 'tape';
import { rejects } from 'assert';
import { DatabaseManager } from 'backend/database/manager';
import invoiceNowStored from '../invoiceNowStored';
import { classifyLegacyTaxId } from 'models/baseModels/Invoice/invoiceNow';
async function database() {
  const dm = new DatabaseManager();
  await dm._connect(':memory:', 'sg');
  const k = dm.db!.knex!;
  for (const name of ['SalesInvoice', 'PurchaseInvoice']) {
    await k.schema.createTable(name, (t) => {
      t.string('name').primary();
      t.boolean('submitted');
      t.boolean('cancelled');
      t.string('documentUuid');
      t.string('partyLegalRegistrationSnapshot');
    });
    await k(name).insert([
      { name: 'posted', submitted: 1, cancelled: 0 },
      { name: 'cancelled', submitted: 1, cancelled: 1 },
      { name: 'draft', submitted: 0, cancelled: 0 },
      {
        name: 'existing',
        submitted: 1,
        cancelled: 0,
        documentUuid: '11111111-1111-4111-8111-111111111111',
      },
    ]);
  }
  await k.schema.createTable('UOM', (t) => {
    t.string('name').primary();
    t.string('uneceCode');
  });
  await k('UOM').insert([
    { name: 'Unit' },
    { name: 'Kg' },
    { name: 'Hour', uneceCode: 'HUR' },
  ]);
  await k.schema.createTable('Party', (t) => {
    t.string('name');
    t.string('taxId');
    t.string('legalRegistrationNumber');
  });
  await k('Party').insert([
    { name: 'Synthetic UEN candidate', taxId: '202612345A' },
    { name: 'Synthetic GST only', taxId: 'M91234567X' },
    { name: 'Synthetic unknown', taxId: 'unsure' },
  ]);
  return dm;
}
test('InvoiceNow migration assigns only missing posted UUIDs, including cancelled; no guessed identity; rerun fixed', async (t) => {
  const dm = await database();
  const k = dm.db!.knex!;
  try {
    const parties = await k('Party').select();
    await invoiceNowStored.execute(dm);
    const first: Record<string, unknown>[] = [];
    for (const name of ['SalesInvoice', 'PurchaseInvoice']) {
      const rows = await k(name).select().orderBy('name');
      t.ok(
        rows.find((r) => r.name === 'posted')!.documentUuid,
        `${name}: posted UUID`
      );
      t.ok(
        rows.find((r) => r.name === 'cancelled')!.documentUuid,
        `${name}: cancelled UUID`
      );
      t.notOk(
        rows.find((r) => r.name === 'draft')!.documentUuid,
        `${name}: draft unchanged`
      );
      t.equal(
        rows.find((r) => r.name === 'existing')!.documentUuid,
        '11111111-1111-4111-8111-111111111111',
        `${name}: preserve existing`
      );
      t.ok(
        rows.every((r) => r.partyLegalRegistrationSnapshot === null),
        `${name}: no invented historical identity`
      );
      first.push(...rows);
    }
    t.equal(
      new Set(first.filter((r) => r.documentUuid).map((r) => r.documentUuid))
        .size,
      5,
      'new UUIDs unique across sales and purchases'
    );
    t.deepEqual(
      await k('Party').select(),
      parties,
      'legacy taxId and unconfirmed identity untouched'
    );
    t.deepEqual(
      await k('UOM').select().orderBy('name'),
      [
        { name: 'Hour', uneceCode: 'HUR' },
        { name: 'Kg', uneceCode: null },
        { name: 'Unit', uneceCode: 'C62' },
      ],
      'only Unit inferred'
    );
    await k('UOM').where({ name: 'Unit' }).update({ uneceCode: 'EA' });
    await invoiceNowStored.execute(dm);
    const again = [
      ...(await k('SalesInvoice').select().orderBy('name')),
      ...(await k('PurchaseInvoice').select().orderBy('name')),
    ];
    t.deepEqual(again, first, 'repeat does not regenerate any UUID');
    t.equal(
      (await k('UOM').where({ name: 'Unit' }).first()).uneceCode,
      'EA',
      'repeat preserves explicit Unit code'
    );
  } finally {
    await dm.db!.close();
  }
  t.end();
});
test('InvoiceNow migration failure rolls back earlier writes and refuses opening', async (t) => {
  const dm = await database();
  const k = dm.db!.knex!;
  try {
    await k.raw(
      "CREATE TRIGGER synthetic_in2a_failure BEFORE UPDATE ON PurchaseInvoice BEGIN SELECT RAISE(ABORT, 'synthetic patch failure'); END"
    );
    await rejects(invoiceNowStored.execute(dm), /synthetic patch failure/);
    t.equal(
      (await k('SalesInvoice').where({ name: 'posted' }).first()).documentUuid,
      null,
      'sales writes rolled back'
    );
    t.equal(
      (await k('UOM').where({ name: 'Unit' }).first()).uneceCode,
      null,
      'unit untouched'
    );
    t.equal(
      invoiceNowStored.refuseOpenOnFailure,
      true,
      'manager must propagate failure'
    );
  } finally {
    await dm.db!.close();
  }
  t.end();
});
test('legacy number classification is advisory, not a migration', (t) => {
  for (const [number, kind] of [
    [null, 'empty'],
    ['', 'empty'],
    ['M2-1234567-K', 'gst-only'],
    ['m91234567x', 'gst-only'],
    ['202612345A', 'uen-candidate'],
    ['53499999V', 'uen-candidate'],
    ['T18LL7777F', 'uen-candidate'],
    ['OVERSEAS-123', 'review'],
    ['MALAYSIA-123', 'review'],
    ['not sure', 'review'],
  ])
    t.equal(classifyLegacyTaxId(number), kind, String(number));
  t.end();
});
