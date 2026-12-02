/**
 * #52 (lead core-task r43), the schema step: India exports.
 *
 * - `SalesInvoice.gstExport` (WPAY / WOPAY / empty), India only.
 * - `AccountingSettings.defaultExportType` and `exportLuts` (child
 *   `ExportLut`: arn, fromDate, toDate), India only.
 * - `ShippingBill`, a non-posting record of its own linked to its invoice
 *   (the invoice doesn't link back), India only: a whole new regional
 *   schema (a stub whose name isn't an app schema is added as it is).
 *
 * The names are checked against the base meta fields and the Doc's own
 * properties (a clash breaks every company's migration, or a doc's set),
 * and a company is set up and each new field written and read back, the
 * shipping bill from an empty doc cache too.
 *
 * Synthetic company, party and figures (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import Observable from 'fyo/utils/observable';
import { ModelNameEnum } from 'models/types';
import { getSchemas } from 'schemas';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const NEW_FIELDS: [string, string[]][] = [
  ['SalesInvoice', ['gstExport']],
  ['AccountingSettings', ['defaultExportType', 'exportLuts']],
  ['ExportLut', ['arn', 'fromDate', 'toDate']],
  [
    'ShippingBill',
    [
      'salesInvoice',
      'portCode',
      'billNumber',
      'billDate',
      'fobValue',
      'customsRate',
      'enteredBy',
      'agentId',
    ],
  ],
];

test('the schemas: India has them; no other country does', (t) => {
  const india = getSchemas('in', []);
  for (const [schema, fields] of NEW_FIELDS) {
    const names = (india[schema]?.fields ?? []).map((f) => f.fieldname);
    t.ok(
      fields.every((f) => names.includes(f)),
      `India: ${schema} has ${fields.join(', ')}`
    );
  }
  t.equal(
    india.ShippingBill?.isSubmittable ?? false,
    false,
    'ShippingBill is not submittable (it posts nothing)'
  );
  t.equal(india.ExportLut?.isChild, true, 'ExportLut is a child table');
  t.equal(
    india.AccountingSettings?.fields.find((f) => f.fieldname === 'exportLuts')
      ?.fieldtype,
    'Table',
    'AccountingSettings.exportLuts is a table of ExportLut'
  );
  t.deepEqual(
    (
      india.SalesInvoice?.fields.find((f) => f.fieldname === 'gstExport') as Any
    )?.options?.map((o: Any) => o.value),
    ['WPAY', 'WOPAY'],
    "gstExport's values are the portal's codes, WPAY and WOPAY (empty: not an export)"
  );
  t.notOk(
    (india.SalesInvoice?.fields ?? []).some(
      (f) => (f as Any).target === 'ShippingBill'
    ),
    "the invoice doesn't link to its shipping bill (no Link cycle)"
  );
  t.notOk(
    india.PurchaseInvoice?.fields.some((f) => f.fieldname === 'gstExport'),
    'a purchase invoice has no gstExport'
  );

  for (const country of ['-', 'us', 'vn', 'ch']) {
    const map = getSchemas(country, []);
    t.ok(
      !map.ShippingBill &&
        !map.ExportLut &&
        !map.SalesInvoice?.fields.some((f) => f.fieldname === 'gstExport') &&
        !map.AccountingSettings?.fields.some((f) =>
          ['defaultExportType', 'exportLuts'].includes(f.fieldname)
        ),
      `${country}: none of them`
    );
  }
  t.end();
});

test("the names: each once in its schema, and none a Doc property (fyo's meta fields, getters, methods)", (t) => {
  const india = getSchemas('in', []);
  for (const [schema, fields] of NEW_FIELDS) {
    const names = (india[schema]?.fields ?? []).map((f) => f.fieldname);
    for (const f of fields) {
      t.equal(
        names.filter((n) => n === f).length,
        1,
        `${schema}.${f} once (no duplicate column)`
      );
      t.notOk(f in Doc.prototype, `${schema}.${f} is not a Doc property`);
    }
  }
  // Every field of the two new schemas, meta fields included: once each,
  // and none of their own a Doc property.
  for (const schema of ['ExportLut', 'ShippingBill']) {
    const names = (india[schema]?.fields ?? []).map((f) => f.fieldname);
    const twice = names.filter((n, i) => names.indexOf(n) !== i);
    t.deepEqual(
      twice,
      [],
      `${schema}: no field twice (${names.length} fields)`
    );
    const own = names.filter((n) => n !== 'name' && n in Doc.prototype);
    t.deepEqual(own, [], `${schema}: no field named like a Doc property`);
  }
  t.end();
});

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

/** The columns exist: selecting them fails ("no such column") otherwise. */
const selects = async (table: string, fields: string[]) => {
  try {
    await fyo.db.getAllRaw(table, { fields, limit: 1 });
    return 'ok';
  } catch (e) {
    return String((e as Error).message);
  }
};

test('an Indian company: the columns and the two tables exist', async (t) => {
  t.equal(
    await selects('SalesInvoice', ['name', 'gstExport']),
    'ok',
    'SalesInvoice.gstExport'
  );
  t.equal(
    await selects('ExportLut', [
      'name',
      'arn',
      'fromDate',
      'toDate',
      'parent',
      'parentFieldname',
    ]),
    'ok',
    'ExportLut, a child table'
  );
  t.equal(
    await selects('ShippingBill', [
      'name',
      'salesInvoice',
      'portCode',
      'billNumber',
      'billDate',
      'fobValue',
      'customsRate',
      'enteredBy',
      'agentId',
      'created',
      'createdBy',
      'modified',
      'modifiedBy',
    ]),
    'ok',
    'ShippingBill, with the base meta columns once'
  );
});

test('the LUTs and the default export type are written and read back', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.set('defaultExportType', 'WOPAY');
  await settings.set('exportLuts', [
    { arn: 'AD0000000000001', fromDate: '2025-04-01', toDate: '2026-03-31' },
    { arn: 'AD0000000000002', fromDate: '2026-04-01', toDate: '2027-03-31' },
  ]);
  await settings.sync();
  fyo.doc.docs = new Observable();
  const again = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  t.equal(again.defaultExportType, 'WOPAY', 'defaultExportType');
  t.deepEqual(
    ((again.exportLuts ?? []) as Doc[])
      .map((l) => [
        l.arn,
        toCalendarDate(l.fromDate as Date),
        toCalendarDate(l.toDate as Date),
      ])
      .sort(),
    [
      ['AD0000000000001', '2025-04-01', '2026-03-31'],
      ['AD0000000000002', '2026-04-01', '2027-03-31'],
    ],
    'two LUTs, one per financial year'
  );
});

let invoice = '';
test('an invoice keeps gstExport; posted, a shipping bill links to it and loads from an empty cache', async (t) => {
  const address = fyo.doc.getNewDoc(ModelNameEnum.Address, {
    addressLine1: '1 Example Street',
    city: 'Springfield',
    country: 'United States',
  });
  await address.sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Overseas Buyer Ltd',
      role: 'Customer',
      address: address.name,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Export Widget',
      rate: fyo.pesa(100),
      for: 'Sales',
    })
    .sync();
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Overseas Buyer Ltd',
    account: 'Debtors',
    date: parseCalendarDate('2026-06-15'),
    gstExport: 'WOPAY',
    items: [
      {
        item: 'Export Widget',
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'IGST-0',
      },
    ],
  });
  await inv.runFormulas();
  await inv.sync();
  invoice = inv.name!;
  const raw = (await fyo.db.get(
    ModelNameEnum.SalesInvoice,
    invoice,
    'gstExport'
  )) as Any;
  t.equal(raw.gstExport, 'WOPAY', 'stored on the invoice');
  // A bill needs a posted invoice (lead r45/r46).
  await inv.submit();

  const bill = fyo.doc.getNewDoc('ShippingBill', {
    salesInvoice: invoice,
    portCode: 'INXXX1',
    billNumber: 'SB-0001',
    billDate: parseCalendarDate('2026-06-18'),
    fobValue: fyo.pesa(200),
    customsRate: 83.25,
  });
  // Who entered it is the model's to set (#52 step 2): an agent tool marks
  // its write.
  (bill as unknown as { markAgentWrite(id: string): void }).markAgentWrite(
    'agent-test'
  );
  await bill.sync();
  t.ok(bill.name, `a shipping bill saved (${bill.name})`);

  // A restart: nothing cached. The bill links to the invoice, the invoice
  // doesn't link back, so loading either from cold ends.
  fyo.doc.docs = new Observable();
  const loaded = await fyo.doc.getDoc('ShippingBill', bill.name!);
  t.deepEqual(
    [
      loaded.salesInvoice,
      loaded.portCode,
      loaded.billNumber,
      loaded.customsRate,
      loaded.enteredBy,
      loaded.agentId,
    ],
    [invoice, 'INXXX1', 'SB-0001', 83.25, 'Agent', 'agent-test'],
    'read back from an empty cache'
  );
  t.equal((loaded.fobValue as Any).float, 200, 'the FOB value');
  fyo.doc.docs = new Observable();
  const inv2 = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice);
  t.equal(inv2.gstExport, 'WOPAY', 'the invoice loads from an empty cache too');
});

closeTestFyo(fyo, __filename);
