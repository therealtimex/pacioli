/**
 * #53 (lead core-task r50/r52), the schema step: purchase order sign-off.
 *
 * - `AccountingSettings.purchaseOrderApprovalAbove`: a Currency field (the
 *   company currency), not required, no default; empty means never. In
 *   every country (it is an app schema).
 * - `AgentApproval.action` gains `confirm` beside `submit` and `cancel`;
 *   `submit` stays the default.
 *
 * Nothing reads the fields in this commit. The names are checked against
 * the Doc's own properties (a clash breaks every company's migration), a
 * company writes and reads the threshold back (and clears it), and an
 * approval row stored with `confirm` reads back.
 *
 * Synthetic company and figures (rule 9).
 */
import { Doc } from 'fyo/model/doc';
import Observable from 'fyo/utils/observable';
import { ModelNameEnum } from 'models/types';
import { getSchemas } from 'schemas';
import regionalSchemas from 'schemas/regional';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

// Every regional country (lead r55 1), as testLinkCycles does.
const COUNTRIES = ['', ...Object.keys(regionalSchemas)];

test('the schemas: the threshold in every country, a Currency field, not required, no default', (t) => {
  for (const country of COUNTRIES) {
    const schemas = getSchemas(country, []);
    const field = schemas.AccountingSettings?.fields.find(
      (f) => f.fieldname === 'purchaseOrderApprovalAbove'
    ) as Any;
    t.deepEqual(
      [
        field?.fieldtype,
        Boolean(field?.required),
        field?.default ?? null,
        Boolean(field?.readOnly),
      ],
      ['Currency', false, null, false],
      `${country || 'no country'}: purchaseOrderApprovalAbove`
    );
  }
  t.end();
});

test('the approval action: submit, cancel and confirm; submit the default', (t) => {
  const action = getSchemas('', []).AgentApproval?.fields.find(
    (f) => f.fieldname === 'action'
  ) as Any;
  t.deepEqual(
    [
      action?.fieldtype,
      (action?.options ?? []).map((o: Any) => o.value),
      action?.default,
    ],
    ['Select', ['submit', 'cancel', 'confirm'], 'submit'],
    'AgentApproval.action'
  );
  t.end();
});

test('the name: once in AccountingSettings, and not a Doc property', (t) => {
  for (const country of COUNTRIES) {
    const names = (
      getSchemas(country, []).AccountingSettings?.fields ?? []
    ).map((f) => f.fieldname);
    t.equal(
      names.filter((n) => n === 'purchaseOrderApprovalAbove').length,
      1,
      `${country || 'no country'}: once (no duplicate column)`
    );
  }
  t.notOk('purchaseOrderApprovalAbove' in Doc.prototype, 'not a Doc property');
  t.end();
});

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

test('a company: the threshold is empty, written and read back, then cleared', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const empty = settings.purchaseOrderApprovalAbove as Any;
  t.ok(
    empty === undefined || empty === null || empty.isZero?.(),
    'a new company: no threshold (never)'
  );

  await settings.set('purchaseOrderApprovalAbove', fyo.pesa(30000));
  await settings.sync();
  fyo.doc.docs = new Observable();
  const again = await fyo.doc.getDoc(
    ModelNameEnum.AccountingSettings,
    undefined,
    {
      skipDocumentCache: true,
    }
  );
  t.equal(
    (again.purchaseOrderApprovalAbove as Any)?.float,
    30000,
    'written and read back from an empty cache'
  );

  // A Single keeps its SingleValue row on set(null) (fyo); clearing
  // deletes it, as for the other optional settings.
  await fyo.db.delete(
    ModelNameEnum.AccountingSettings,
    'purchaseOrderApprovalAbove'
  );
  fyo.doc.docs = new Observable();
  const cleared = await fyo.doc.getDoc(
    ModelNameEnum.AccountingSettings,
    undefined,
    { skipDocumentCache: true }
  );
  const value = cleared.purchaseOrderApprovalAbove as Any;
  t.ok(
    value === undefined || value === null || value.isZero?.(),
    'cleared: never again'
  );
});

test('an approval row with action confirm reads back; submit stays the default', async (t) => {
  const rows = [
    { name: 'APR-9001', action: 'confirm' },
    { name: 'APR-9002', action: undefined },
  ];
  for (const r of rows) {
    await fyo.doc
      .getNewDoc(
        'AgentApproval',
        {
          name: r.name,
          referenceType: 'PurchaseOrder',
          referenceName: 'PO-SCHEMA-1',
          ...(r.action ? { action: r.action } : {}),
          status: 'pending',
          contentHash: '0'.repeat(64),
          snapshot: '{}',
          requestedBy: 'schema-test',
          requestReason: 'schema',
          requestKey: `schema-${r.name}`,
        },
        false
      )
      .sync();
  }
  const stored = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name', 'action'],
    filters: { name: ['in', ['APR-9001', 'APR-9002']] },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.deepEqual(
    stored.map((r) => [r.name, r.action]),
    [
      ['APR-9001', 'confirm'],
      ['APR-9002', 'submit'],
    ],
    'confirm is stored as given; a row without one is submit'
  );
});

closeTestFyo(fyo, __filename);
