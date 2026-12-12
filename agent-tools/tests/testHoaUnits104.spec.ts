/**
 * #104 P3a (core-dev, team/core-dev/plan-104.md §P3a; Product/UX
 * words-104 W5 and words-p3a): a homeowners' association's units, unit
 * owners, unit ledger and kind, on a synthetic association ("Birch Lane
 * Owners Association", made up; shared rule 9).
 *
 * - update_hoa_settings: the kind (Form 1120-H Item A), no default;
 * - create_property_unit / record_unit_owner: shares from 0% to 100%, no
 *   two unit owners from one date; activeUnitsOn and unitOwnerOn (the
 *   contract P3b reads);
 * - an invoice naming a unit bills its unit owner on the invoice date
 *   (UNIT_NO_OWNER, UNIT_OWNER_MISMATCH);
 * - get_unit_ledger: both owners' rows after a sale, with their dates;
 *   the tie to 1110;
 * - a company on another chart has no units (NOT_AN_ASSOCIATION).
 */
import { Fyo } from 'fyo';
import { activeUnitsOn, unitOwnerOn } from 'models/hoa/units';
import {
  contentHashOf,
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { handleApprovalsRequest, VIEWER_VIEWS } from '../approverHttp';
import { handleViewRequest } from '../viewHttp';
import { check, coverage, shapeOfExport } from './typeShape';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-hoa-units-104-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `units-${tool}-${++seq}`,
    agentId: 'hoa-units-agent',
    reason: 'the association month',
    ...input,
  });
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (e) {
    const err = e as AgentToolError;
    return {
      code: err.code,
      reason: (err.details as Any)?.reason,
      field: (err.details as Any)?.field,
      message: err.message,
    };
  }
  return null;
};
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
}

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};

const invoice = (
  party: string,
  date: string,
  rate: string,
  extra: Record<string, unknown> = {}
) => ({
  party,
  date,
  receivableAccount: acc('1110'),
  items: [{ item: 'Regular assessment', quantity: 1, rate, tax: null }],
  ...extra,
});

test('setup: an association, two unit owners, an assessment item', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Birch Lane Owners Association',
    bankName: 'Operating checking',
    organizationType: 'hoa',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
  for (const name of ['Jordan Price', 'Avery Lane'])
    await write('create_party', { name, role: 'Customer' });
  await write('create_item', {
    name: 'Regular assessment',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: acc('9100'),
    tax: null,
    rate: '400.00',
  });
  t.pass('set up');
});

test("the kind of association: none until chosen, then Item A's words", async (t) => {
  const before = await read('list_property_units', { date: '2026-01-01' });
  t.deepEqual(
    [before.associationKind, before.associationKindLabel, before.units],
    [null, null, []],
    'no default'
  );
  const set = await write('update_hoa_settings', {
    associationKind: 'condominium',
  });
  t.deepEqual(
    [set.associationKindLabel, set.changed, typeof set.auditRecord],
    ['Condominium management association', true, 'string'],
    'recorded, with its audit record'
  );
  const audit = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind'],
    filters: { name: set.auditRecord },
  })) as Any[];
  t.equal(audit[0]?.kind, 'HoaSettingsChanged', 'HoaSettingsChanged');
});

test('units and unit owners: shares from 0% to 100%, one owner per date', async (t) => {
  const u101 = await write('create_property_unit', {
    name: 'Unit 101',
    share: '40',
    area: '1250',
    unitOwner: { party: 'Jordan Price', fromDate: '2026-01-20' },
  });
  t.deepEqual(
    [
      u101.unit.share,
      u101.unit.area,
      u101.unit.residential,
      u101.unit.unitOwners,
    ],
    [
      '40.0000',
      '1250.00',
      true,
      [{ party: 'Jordan Price', fromDate: '2026-01-20' }],
    ],
    'Unit 101: 40%, 1,250 sq ft, used as a home, Jordan Price from 2026-01-20'
  );
  await write('create_property_unit', {
    name: 'Unit 102',
    share: '60',
    unitOwner: { party: 'Avery Lane', fromDate: '2026-01-01' },
  });
  const big = await refusal('create_property_unit', {
    name: 'Unit 103',
    share: '120',
  });
  t.deepEqual(
    big,
    {
      code: 'VALIDATION_ERROR',
      reason: 'SHARE_OUT_OF_RANGE',
      field: 'share',
      message:
        "Unit 103's share is 120%; a share is from 0% to 100%, with at most 4 decimals. Correct it. Nothing was saved.",
    },
    'SHARE_OUT_OF_RANGE (words-p3a A3)'
  );
  t.notOk(await fyo.db.exists('PropertyUnit', 'Unit 103'), 'nothing was saved');

  await write('record_unit_owner', {
    unit: 'Unit 101',
    party: 'Avery Lane',
    fromDate: '2026-02-01',
  });
  const twice = await refusal('record_unit_owner', {
    unit: 'Unit 101',
    party: 'Jordan Price',
    fromDate: '2026-02-01',
  });
  t.deepEqual(
    [twice?.reason, twice?.message],
    [
      'OWNERS_OUT_OF_ORDER',
      'Unit 101 has two unit owners from 2026-02-01 (Avery Lane and Jordan Price). Give each a different date. Nothing was saved.',
    ],
    'OWNERS_OUT_OF_ORDER'
  );
  await write('create_property_unit', { name: 'Unit 100', share: '0' });
  const off = await fyo.doc.getDoc('PropertyUnit', 'Unit 100');
  await off.setAndSync('disabled', true);
  t.deepEqual(
    await activeUnitsOn(fyo, '2026-01-10'),
    [
      { name: 'Unit 101', share: '40.0000', owner: null },
      { name: 'Unit 102', share: '60.0000', owner: 'Avery Lane' },
    ],
    'activeUnitsOn before Unit 101 has an owner; disabled Unit 100 left out'
  );
  t.deepEqual(
    [
      await unitOwnerOn(fyo, 'Unit 101', '2026-01-31'),
      await unitOwnerOn(fyo, 'Unit 101', '2026-02-01'),
    ],
    ['Jordan Price', 'Avery Lane'],
    'unitOwnerOn: the latest from-date on or before the date'
  );
  const list = await read('list_property_units', { date: '2026-02-15' });
  t.deepEqual(
    [list.units.map((u: Any) => [u.name, u.unitOwner]), list.sharesTotal],
    [
      [
        ['Unit 101', 'Avery Lane'],
        ['Unit 102', 'Avery Lane'],
      ],
      '100.0000',
    ],
    'list_property_units on 2026-02-15'
  );
});

test('an invoice naming a unit bills its unit owner on the invoice date', async (t) => {
  const early = await refusal(
    'create_draft_sales_invoice',
    invoice('Jordan Price', '2026-01-15', '400.00', {
      propertyUnit: 'Unit 101',
    })
  );
  t.deepEqual(
    [early?.reason, early?.message],
    [
      'UNIT_NO_OWNER',
      'Unit 101 has no unit owner on 2026-01-15: its first, Jordan Price, is from 2026-01-20. Record who owned it then, or date the invoice 2026-01-20 or later.',
    ],
    'UNIT_NO_OWNER (words-p3a A3)'
  );
  const sold = await refusal(
    'create_draft_sales_invoice',
    invoice('Jordan Price', '2026-03-01', '400.00', {
      propertyUnit: 'Unit 101',
    })
  );
  t.deepEqual(
    [sold?.reason, sold?.field, sold?.message],
    [
      'UNIT_OWNER_MISMATCH',
      'party',
      "Unit 101's owner on 2026-03-01 is Avery Lane, not Jordan Price. Bill Avery Lane, or, if Jordan Price owned it by then, record the change of owner on Unit 101 first.",
    ],
    'UNIT_OWNER_MISMATCH (W5)'
  );
});

test("the unit's ledger: both owners after the sale; the tie to 1110", async (t) => {
  const names: string[] = [];
  for (const [party, date, rate, unit] of [
    ['Jordan Price', '2026-01-25', '400.00', 'Unit 101'],
    ['Jordan Price', '2026-01-28', '100.00', 'Unit 101'],
    ['Avery Lane', '2026-03-01', '400.00', 'Unit 101'],
    ['Avery Lane', '2026-03-01', '600.00', 'Unit 102'],
    ['Avery Lane', '2026-03-05', '50.00', null],
  ] as const)
    names.push(
      (
        await write(
          'create_draft_sales_invoice',
          invoice(party, date, rate, unit ? { propertyUnit: unit } : {})
        )
      ).name
    );
  await post(names.map((name) => ({ schemaName: 'SalesInvoice', name })));
  await write('update_accounting_settings', { enablePartialPayment: true });
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: names[0],
    amount: '150.00',
    date: '2026-02-10',
    cashAccount: acc('1021'),
    paymentMethod: 'Cash',
  });
  const advance = fyo.doc.getNewDoc('Payment', {
    paymentType: 'Receive',
    party: 'Avery Lane',
    date: '2026-03-20',
    account: acc('1110'),
    paymentAccount: acc('1021'),
    paymentMethod: 'Cash',
    amount: fyo.pesa(250),
  });
  await advance.sync();
  await post([
    { schemaName: 'Payment', name: pay.payment.name },
    { schemaName: 'Payment', name: advance.name! },
  ]);

  // A credit note after the sale keeps the owner it credits (Jordan
  // Price), though Avery Lane owns the unit by then.
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: names[1],
    date: '2026-03-10',
  });
  await post([{ schemaName: 'SalesInvoice', name: note.name }]);
  const ledger = await read('get_unit_ledger', { unit: 'Unit 101' });
  t.deepEqual(
    ledger.lines.map((l: Any) => [
      l.date,
      l.unitOwner,
      l.unitOwnerFrom,
      l.unitOwnerUntil,
      l.billed,
      l.paid,
      l.outstanding,
    ]),
    [
      [
        '2026-01-25',
        'Jordan Price',
        '2026-01-20',
        '2026-01-31',
        '400.00',
        '150.00',
        '250.00',
      ],
      // Credited in full by the note below: nothing paid on it.
      [
        '2026-01-28',
        'Jordan Price',
        '2026-01-20',
        '2026-01-31',
        '100.00',
        '0.00',
        '0.00',
      ],
      [
        '2026-03-01',
        'Avery Lane',
        '2026-02-01',
        null,
        '400.00',
        '0.00',
        '400.00',
      ],
      // After the sale, the note keeps the owner it credits.
      [
        '2026-03-10',
        'Jordan Price',
        '2026-01-20',
        '2026-01-31',
        '-100.00',
        '0.00',
        '0.00',
      ],
    ],
    "both unit owners' rows with their dates (words-p3a A4); the credit note after the sale keeps Jordan Price"
  );
  t.equal(ledger.outstanding, '650.00', 'the unit owes 650');
  t.deepEqual(
    ledger.tie,
    [
      {
        words: `Units' outstanding 1,250.00 + invoices that name no unit 50.00 − receipts not yet applied 250.00 = 1,050.00, the balance of ${acc(
          '1110'
        )}.`,
        account: acc('1110'),
        unitsOutstanding: '1250.00',
        noUnitOutstanding: '50.00',
        unappliedReceipts: '250.00',
        balance: '1050.00',
        ties: true,
      },
    ],
    'the tie: units + no unit − unapplied = 1110'
  );
});

test('the unit is in the approved content (core-verify r106 S2-1)', async (t) => {
  const approve = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const stale = async (f: () => Promise<unknown>) =>
    f().then(
      () => null,
      (e) => (e as AgentToolError).code
    );
  const draft = async () =>
    (
      await write(
        'create_draft_sales_invoice',
        invoice('Avery Lane', '2026-03-10', '100.00', {
          propertyUnit: 'Unit 101',
        })
      )
    ).name as string;
  // The probe: Avery Lane owns both units; the unit changes, the party doesn't.
  const moveTo102 = async (name: string) =>
    (await fyo.doc.getDoc('SalesInvoice', name)).setAndSync(
      'propertyUnit',
      'Unit 102'
    );

  const a = await draft();
  const reqA = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: a,
  });
  t.equal(
    reqA.approval.snapshot.propertyUnit,
    'Unit 101',
    'the snapshot names the unit'
  );
  await moveTo102(a);
  t.equal(
    await stale(() =>
      decideApproval(fyo, reqA.approval.id, approve, APPROVER_TOKEN)
    ),
    'APPROVAL_STALE',
    'Unit 101 → Unit 102 before the decision: stale at approve'
  );

  const b = await draft();
  const reqB = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: b,
  });
  await decideApproval(fyo, reqB.approval.id, approve, APPROVER_TOKEN);
  await moveTo102(b);
  t.equal(
    await stale(() =>
      write('submit_document', { schemaName: 'SalesInvoice', name: b })
    ),
    'APPROVAL_STALE',
    'Unit 101 → Unit 102 after approval: stale at submit'
  );

  const c = await draft();
  const reqC = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: c,
  });
  const moved = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: c,
    party: 'Avery Lane',
    date: '2026-03-10',
    items: [
      { item: 'Regular assessment', quantity: 1, rate: '100.00', tax: null },
    ],
    propertyUnit: 'Unit 102',
  });
  const kept = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: c,
    party: 'Avery Lane',
    date: '2026-03-10',
    items: [
      { item: 'Regular assessment', quantity: 2, rate: '100.00', tax: null },
    ],
  });
  t.deepEqual(
    [
      moved.approvalsInvalidated,
      (await fyo.doc.getDoc('SalesInvoice', c)).propertyUnit,
      kept.changed,
    ],
    [[reqC.approval.id], 'Unit 102', true],
    'update_draft_invoice changes the unit (S4-1), invalidating the approval; left out, the unit is kept'
  );

  await write('create_party', {
    name: 'Harbor Roofing',
    role: 'Supplier',
    defaultAccount: acc('2010'),
  });
  await write('create_item', {
    name: 'Roof inspection',
    for: 'Purchases',
    itemType: 'Service',
    rate: '300.00',
    tax: null,
    incomeAccount: acc('4110'),
    expenseAccount: acc('9100'),
  });
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Harbor Roofing',
    date: '2026-03-10',
    items: [
      { item: 'Roof inspection', quantity: 1, rate: '300.00', tax: null },
    ],
  });
  const onBill = await refusal('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: bill.name,
    party: 'Harbor Roofing',
    date: '2026-03-10',
    items: [
      { item: 'Roof inspection', quantity: 1, rate: '300.00', tax: null },
    ],
    propertyUnit: 'Unit 101',
  });
  t.deepEqual(
    [onBill?.code, onBill?.field],
    ['VALIDATION_ERROR', 'propertyUnit'],
    `a purchase invoice has no unit: refused, not ignored (${String(
      onBill?.message
    )})`
  );

  const none = await write(
    'create_draft_sales_invoice',
    invoice('Avery Lane', '2026-03-10', '100.00')
  );
  const reqN = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: none.name,
  });
  const doc = await fyo.doc.getDoc('SalesInvoice', none.name);
  t.deepEqual(
    [
      'propertyUnit' in reqN.approval.snapshot,
      'propertyUnit' in postingContent(doc),
      contentHashOf(postingContent(doc)) === postingContentHash(doc),
    ],
    [false, false, true],
    'an invoice with no unit has no propertyUnit key: it hashes as before P3a'
  );
  // core-verify r107 S4-1: so propertyUnit can never become a shaped field
  // unnoticed (a shaped field is dropped when the snapshot lacks it).
  await (
    await fyo.doc.getDoc('SalesInvoice', none.name)
  ).setAndSync('propertyUnit', 'Unit 101');
  t.equal(
    await stale(() =>
      decideApproval(fyo, reqN.approval.id, approve, APPROVER_TOKEN)
    ),
    'APPROVAL_STALE',
    'a unit set after a no-unit request reads stale'
  );
});

const httpAuth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const view = async (f: Fyo, route: string, query: Record<string, string>) =>
  (await handleViewRequest(
    { method: 'GET', route, query, params: {}, headers: httpAuth } as Any,
    { getFyo: () => f }
  )) as { status: number; payload: Any };
const approvals = async (
  f: Fyo,
  method: 'GET' | 'POST',
  where: { action?: string; id?: string },
  body: Record<string, unknown> = {}
) =>
  (await handleApprovalsRequest(
    {
      method,
      ...where,
      query: {},
      body:
        method === 'POST'
          ? {
              ...body,
              approverId: 'Owner (synthetic)',
              approverKind: 'human',
              reason: 'the association settings (synthetic)',
            }
          : {},
      headers: httpAuth,
    } as Any,
    { getFyo: () => f }
  )) as { status: number; payload: Any };
const shapeErrors = (value: unknown, type: string) => {
  const errs: string[] = [];
  check(
    JSON.parse(JSON.stringify(value)),
    shapeOfExport('agent-tools/viewTypes.ts', type),
    type,
    errs,
    coverage()
  );
  return errs;
};

test('core r138 (#104 P6): the units, a unit ledger and the kind over HTTP', async (t) => {
  const units = await view(fyo, 'property-units', { date: '2026-03-10' });
  t.deepEqual(
    [
      units.status,
      shapeErrors(units.payload.propertyUnits, 'PropertyUnitsAnswer'),
    ],
    [200, []],
    'GET /api/view/property-units matches its view type'
  );
  t.deepEqual(
    JSON.parse(JSON.stringify(units.payload.propertyUnits)),
    await read('list_property_units', { date: '2026-03-10' }),
    "list_property_units' answer"
  );
  const withDisabled = await view(fyo, 'property-units', {
    date: '2026-03-10',
    includeDisabled: 'true',
  });
  const names = (v: Any) =>
    v.payload.propertyUnits.units.map((u: Any) => u.name);
  t.deepEqual(
    [
      names(units).includes('Unit 100'),
      names(withDisabled).includes('Unit 100'),
    ],
    [false, true],
    'includeDisabled=true adds the disabled Unit 100'
  );
  const ledger = await view(fyo, 'unit-ledger', { unit: 'Unit 101' });
  t.deepEqual(
    [ledger.status, shapeErrors(ledger.payload.unitLedger, 'UnitLedgerAnswer')],
    [200, []],
    'GET /api/view/unit-ledger matches its view type'
  );
  t.deepEqual(
    JSON.parse(JSON.stringify(ledger.payload.unitLedger)),
    await read('get_unit_ledger', { unit: 'Unit 101' }),
    "get_unit_ledger's answer"
  );
  t.deepEqual(
    ['funds', 'property-units', 'unit-ledger'].map((r) => VIEWER_VIEWS.has(r)),
    [true, true, true],
    'a viewer sign-in (the board) reads them'
  );

  const made = await approvals(
    fyo,
    'POST',
    { id: 'property-units' },
    {
      action: 'create',
      name: 'Unit 104',
      share: '0',
      area: '900',
      unitOwner: { party: 'Avery Lane', fromDate: '2026-01-01' },
    }
  );
  const sold = await approvals(
    fyo,
    'POST',
    { id: 'property-units' },
    {
      action: 'owner',
      unit: 'Unit 104',
      party: 'Jordan Price',
      fromDate: '2026-06-01',
    }
  );
  const after = await read('list_property_units', { date: '2026-06-01' });
  t.deepEqual(
    [
      made.status,
      sold.status,
      after.units.find((u: Any) => u.name === 'Unit 104')?.unitOwners,
      after.units.find((u: Any) => u.name === 'Unit 104')?.unitOwner,
    ],
    [
      200,
      200,
      [
        { party: 'Avery Lane', fromDate: '2026-01-01' },
        { party: 'Jordan Price', fromDate: '2026-06-01' },
      ],
      'Jordan Price',
    ],
    'POST /api/approvals/property-units: the owner creates a unit and records a new unit owner'
  );

  const got = await approvals(fyo, 'GET', { action: 'settings' });
  t.deepEqual(
    got.payload.settings.association,
    {
      associationKind: 'condominium',
      associationKindLabel: 'Condominium management association',
    },
    'GET /api/approvals/settings: association'
  );
  const set = await approvals(
    fyo,
    'POST',
    { action: 'settings' },
    { associationKind: 'residential' }
  );
  const again = await approvals(
    fyo,
    'POST',
    { action: 'settings' },
    { associationKind: 'residential' }
  );
  t.deepEqual(
    [
      set.payload.associationKindRequest.changed,
      typeof set.payload.associationKindRequest.actionId,
      set.payload.actionIds.includes(
        set.payload.associationKindRequest.actionId
      ),
      set.payload.settings.association.associationKindLabel,
      again.payload.associationKindRequest.changed,
      again.payload.associationKindRequest.actionId,
      await read('list_property_units', {}).then((r) => r.associationKind),
    ],
    [
      true,
      'string',
      true,
      'Residential real estate management association',
      false,
      null,
      'residential',
    ],
    "POST associationKind: the owner's action, recorded; the same again changes nothing"
  );
  await approvals(
    fyo,
    'POST',
    { action: 'settings' },
    { associationKind: 'condominium' }
  );
});

test('a company on another chart has no units', async (t) => {
  const other: Fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(other, {
    country: 'United States',
    companyName: 'Pine Street Bakery',
    bankName: 'Checking',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, other);
  let said = '';
  try {
    await other.doc.getNewDoc('PropertyUnit', { name: 'Unit 1' }).sync();
  } catch (e) {
    said = String((e as Error).message);
  }
  t.ok(
    said.startsWith("Units are for a homeowners' or condo association's books"),
    `NOT_AN_ASSOCIATION: ${said}`
  );
  const tool = await invokeAgentTool(other, 'list_property_units', {}).then(
    () => null,
    (e) => (e as AgentToolError).details?.reason
  );
  t.equal(tool, 'NOT_AN_ASSOCIATION', 'list_property_units refuses it too');
  const byFund = await invokeAgentTool(other, 'get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    groupBy: 'fund',
  }).then(
    () => null,
    (e) => (e as AgentToolError).details?.field
  );
  t.equal(byFund, 'groupBy', 'no statement by fund (#104 P1b)');
  // core r138: and none over HTTP.
  const settings = await approvals(other, 'GET', { action: 'settings' });
  const kind = await approvals(
    other,
    'POST',
    { action: 'settings' },
    { associationKind: 'condominium' }
  );
  const units = await view(other, 'property-units', {});
  t.deepEqual(
    [
      'association' in settings.payload.settings,
      kind.status,
      kind.payload.details?.reason,
      kind.payload.details?.field,
      kind.payload.error,
      units.status,
    ],
    [
      false,
      422,
      'NOT_AN_ASSOCIATION',
      'associationKind',
      "The kind of association is for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
      422,
    ],
    'no association in settings; associationKind and the units view are refused'
  );
  await other.close();
});

closeTestFyo(fyo, __filename);
