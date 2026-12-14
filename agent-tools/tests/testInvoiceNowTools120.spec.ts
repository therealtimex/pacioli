/** Synthetic InvoiceNow write/read/approval and owner-only legacy path. */
import test from 'tape';
import { rejects } from 'assert';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { decideApproval } from '../approvals';
import { approvalsPostingGate } from '../postingGate';
import { handleApprovalsRequest } from '../approverHttp';
import { postingContent, contentHashOf } from 'models/posting/postingContent';
import { markInvoiceNowPrepared } from 'models/baseModels/Invoice/invoiceNow';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-in2a-tools-approver-0123456789';
const AGENT_TOKEN = 'synthetic-in2a-tools-agent-0123456789';
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>; // Existing tool results are heterogeneous.
const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(
      fyo,
      tool,
      tool.startsWith('get_') || tool.startsWith('list_')
        ? args
        : {
            ...args,
            agentId: 'synthetic-agent',
            reason: 'Synthetic InvoiceNow test',
            idempotencyKey: `in2a-tools-${++seq}`,
          }
    )
  ).result as Row;
async function approve(schemaName: string, name: string) {
  const req = await run('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic identity',
    },
    TOKEN
  );
  return req.approval.id as string;
}
const sale = () =>
  run('create_draft_sales_invoice', {
    party: 'Synthetic Buyer',
    receivableAccount: 'Debtors',
    date: '2026-03-10',
    items: [
      { item: 'Synthetic service', quantity: 1, rate: '100.00', tax: null },
    ],
  });
const purchase = (extra: Row = {}) =>
  run('create_draft_purchase_invoice', {
    party: 'Synthetic Buyer',
    payableAccount: 'Creditors',
    date: '2026-03-10',
    items: [
      { item: 'Synthetic service', quantity: 1, rate: '100.00', tax: null },
    ],
    ...extra,
  });
test('setup InvoiceNow tools', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic Tools Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await run('create_party', {
    name: 'Synthetic Buyer',
    role: 'Both',
    taxId: 'M91234567X',
  });
  await run('create_item', {
    name: 'Synthetic service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  t.end();
});
test('master data setters audited and readable; taxId not moved; only Unit default inferred', async (t) => {
  const identity = await run('set_party_legal_identity', {
    party: 'Synthetic Buyer',
    legalRegistrationNumber: '202612345A',
    isIndividual: false,
  });
  t.ok(identity.auditRecord, 'identity audited');
  t.equal(
    ((await fyo.db.get('Party', 'Synthetic Buyer')) as Row).taxId,
    'M91234567X',
    'GST number untouched'
  );
  t.ok(
    (await run('set_company_peppol_id', { peppolId: '0195:SGUEN202612345A' }))
      .auditRecord,
    'Peppol setting audited'
  );
  t.ok(
    (await run('set_unit_unece_code', { unit: 'Kg', uneceCode: 'kgm' }))
      .auditRecord,
    'unit code audited'
  );
  const stored = await run('get_invoicenow_stored_data', {
    party: 'Synthetic Buyer',
  });
  t.equal(stored.peppolId, '0195:SGUEN202612345A');
  t.equal(stored.parties[0].legacyTaxIdClassification, 'gst-only');
  t.equal(stored.parties[0].legalRegistrationNumber, '202612345A');
  const units = await run('list_units');
  t.equal(units.units.find((u: Row) => u.name === 'Kg').uneceCode, 'KGM');
  t.equal(units.units.find((u: Row) => u.name === 'Unit').uneceCode, 'C62');
  t.equal(units.units.find((u: Row) => u.name === 'Hour').uneceCode, null);
  await run('set_company_peppol_id', { peppolId: null });
  await (await fyo.doc.getDoc('AccountingSettings')).load();
  t.equal(
    (await run('get_invoicenow_stored_data')).peppolId,
    null,
    'Peppol clear persists after reload'
  );
  await run('set_company_peppol_id', { peppolId: '0195:SGUEN202612345A' });
  await run('set_unit_unece_code', { unit: 'Kg', uneceCode: null });
  t.equal(
    ((await fyo.db.get('UOM', 'Kg')) as Row).uneceCode,
    null,
    'non-Unit code can clear'
  );
  await run('set_unit_unece_code', { unit: 'Kg', uneceCode: 'KGM' });

  await rejects(
    run('set_company_peppol_id', { peppolId: 'missing-scheme' }),
    /scheme 0195/i
  );
  // inf0 (in2a follow-up): IMDA's form is 0195:SGUEN/SGUXN/SGGST + number.
  for (const bare of ['0195:202612345A', '202612345A']) {
    await rejects(
      run('set_company_peppol_id', { peppolId: bare }),
      (err: Error) =>
        err.message.includes('202612345A is a UEN, not a Peppol ID') &&
        !err.message.includes('0195:202612345A is') &&
        err.message.includes('0195:SGUEN202612345A'),
      `a bare UEN (${bare}) is refused with the right form`
    );
  }
  for (const wrong of [
    '9915:SGUEN202612345A',
    '0195:SGXYZ202612345A',
    '0195:SGUEN',
  ]) {
    await rejects(
      run('set_company_peppol_id', { peppolId: wrong }),
      /scheme 0195/,
      `${wrong} is refused`
    );
  }
  t.equal(
    (await run('get_invoicenow_stored_data')).peppolId,
    '0195:SGUEN202612345A',
    'a refused ID leaves the stored one'
  );
  for (const ok of ['0195:SGUXN12345678', '0195:sggstM91234567X']) {
    await run('set_company_peppol_id', { peppolId: ok });
    t.equal(
      (await run('get_invoicenow_stored_data')).peppolId,
      ok.toUpperCase(),
      `${ok} is accepted, in capitals`
    );
  }
  await run('set_company_peppol_id', { peppolId: '0195:SGUEN202612345A' });
  await rejects(
    run('set_unit_unece_code', { unit: 'Kg', uneceCode: '?' }),
    /UN\/ECE/i
  );
  t.end();
});
test('legal identity drift invalidates approval, gate still refuses unapproved posting', async (t) => {
  const s = await sale();
  await rejects(
    run('submit_document', { schemaName: 'SalesInvoice', name: s.name }),
    /approv/i
  );
  await approve('SalesInvoice', s.name);
  await run('set_party_legal_identity', {
    party: 'Synthetic Buyer',
    legalRegistrationNumber: '202698765B',
    isIndividual: false,
  });
  await rejects(
    run('submit_document', { schemaName: 'SalesInvoice', name: s.name }),
    /changed|stale/i
  );
  t.notOk(
    ((await fyo.db.get('SalesInvoice', s.name)) as Row).submitted,
    'stale approval posts nothing'
  );
  t.notOk(
    ((await fyo.db.get('SalesInvoice', s.name)) as Row).documentUuid,
    'failed posting leaves no UUID'
  );
  await approve('SalesInvoice', s.name);
  await run('submit_document', { schemaName: 'SalesInvoice', name: s.name });
  const doc = (await fyo.doc.getDoc('SalesInvoice', s.name)) as Invoice;
  const uuid = doc.documentUuid;
  const snapshot = doc.partyLegalRegistrationSnapshot;
  await run('set_party_legal_identity', {
    party: 'Synthetic Buyer',
    legalRegistrationNumber: null,
    isIndividual: true,
  });
  await doc.sync();
  t.equal(
    doc.partyLegalRegistrationSnapshot,
    snapshot,
    'later individual flag cannot rewrite posted identity'
  );
  t.equal(doc.documentUuid, uuid, 'posted UUID unchanged');
  const stored = await run('get_invoicenow_stored_data', {
    schemaName: 'SalesInvoice',
    name: s.name,
  });
  t.equal(stored.invoice.documentUuid, uuid, 'read tool UUID');
  t.end();
});
test('purchase receipt provenance is stored and signed, changes stale an approval', async (t) => {
  const p = await purchase({
    receivedByPeppol: true,
    supplierDocumentUuid: '12345678-1234-4234-8234-123456789abc',
  });
  const doc = await fyo.doc.getDoc('PurchaseInvoice', p.name);
  t.deepEqual((postingContent(doc).invoiceNow as Row).receivedByPeppol, true);
  const id = await approve('PurchaseInvoice', p.name);
  await doc.setAndSync(
    'supplierDocumentUuid',
    '12345678-1234-4234-8234-123456789def'
  );
  const check = await run('get_approval', { id });
  t.notEqual(check.effectiveStatus, 'approved', 'supplier UUID signed');
  await rejects(
    run('submit_document', { schemaName: 'PurchaseInvoice', name: p.name }),
    /changed|stale/i
  );
  await approve('PurchaseInvoice', p.name);
  await run('submit_document', { schemaName: 'PurchaseInvoice', name: p.name });
  const stored = await run('get_invoicenow_stored_data', {
    schemaName: 'PurchaseInvoice',
    name: p.name,
  });
  t.equal(stored.invoice.receivedByPeppol, true);
  t.equal(
    stored.invoice.supplierDocumentUuid,
    '12345678-1234-4234-8234-123456789def'
  );
  await rejects(purchase({ supplierDocumentUuid: 'not-a-uuid' }), /UUID/i);
  const saleForUpdate = await sale();
  await rejects(
    run('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: saleForUpdate.name,
      party: 'Synthetic Buyer',
      date: '2026-03-10',
      receivedByPeppol: true,
      items: [
        { item: 'Synthetic service', quantity: 1, rate: '100.00', tax: null },
      ],
    }),
    /Peppol|Unknown field/i
  );
  t.end();
});
test('owner-only later confirmation is authenticated, atomic and audited without touching approvals or ledger', async (t) => {
  const s = await sale();
  await approve('SalesInvoice', s.name);
  await run('submit_document', { schemaName: 'SalesInvoice', name: s.name });
  await fyo.db.update('SalesInvoice', {
    name: s.name,
    partyLegalRegistrationSnapshot: null,
  });
  const ledger = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['*'],
  });
  const approvals = await fyo.db.getAllRaw('AgentApproval', { fields: ['*'] });
  const body = {
    invoiceNowLegacyIdentity: {
      party: 'Synthetic Buyer',
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
      documents: [{ schemaName: 'SalesInvoice', name: s.name }],
    },
    approverId: 'synthetic-owner',
    approverKind: 'human',
    reason: 'Confirmed number on original paper',
  };
  const request = (token: string, content: Row = body) =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        headers: { authorization: `Bearer ${token}` },
        body: content,
      },
      { getFyo: () => fyo }
    );
  const denied = await request(AGENT_TOKEN);
  t.ok(denied.status >= 400, 'agent credential cannot confirm');
  t.equal(
    ((await fyo.db.get('SalesInvoice', s.name)) as Row)
      .partyLegalRegistrationSnapshot,
    null,
    'denied write leaves null'
  );
  const bad = await request(TOKEN, {
    ...body,
    invoiceNowLegacyIdentity: {
      ...body.invoiceNowLegacyIdentity,
      documents: [
        ...body.invoiceNowLegacyIdentity.documents,
        { schemaName: 'SalesInvoice', name: 'missing-synthetic-invoice' },
      ],
    },
  });
  t.ok(bad.status >= 400, 'bad batch refused');
  t.equal(
    ((await fyo.db.get('SalesInvoice', s.name)) as Row)
      .partyLegalRegistrationSnapshot,
    null,
    'all-or-nothing confirmation'
  );
  const good = await request(TOKEN);
  t.equal(good.status, 200, JSON.stringify(good.payload).slice(0, 200));
  const summary = good.payload as Row;
  const confirmationAction = summary.invoiceNowLegacyIdentityRequest
    .actionId as string;
  t.equal(summary.changed, true, 'aggregate says historical identity changed');
  t.equal(
    summary.actionId,
    confirmationAction,
    'aggregate names the confirmation action'
  );
  t.deepEqual(
    summary.actionIds,
    [confirmationAction],
    'aggregate includes the confirmation audit action'
  );

  const row = (await fyo.db.get('SalesInvoice', s.name)) as Row;
  const snapshot = JSON.parse(row.partyLegalRegistrationSnapshot);
  t.equal(snapshot.legalRegistrationNumber, '202612345A');
  t.equal(snapshot.provenance.confirmedBy, 'synthetic-owner');
  t.equal(snapshot.provenance.kind, 'confirmed-later');
  t.deepEqual(
    await fyo.db.getAllRaw('AgentApproval', { fields: ['*'] }),
    approvals,
    'signed approvals unchanged'
  );
  t.deepEqual(
    await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['*'] }),
    ledger,
    'ledger unchanged'
  );
  t.ok(
    (
      (await fyo.db.getAllRaw('ApproverAction', {
        fields: ['action'],
      })) as Row[]
    ).some((a) => a.action === 'confirm_invoicenow_legacy_identity'),
    'owner audit action'
  );
  const again = await request(TOKEN);
  t.ok(again.status >= 400, 'existing identity cannot be overwritten');
  const fresh = (await fyo.doc.getDoc('SalesInvoice', s.name)) as Invoice;
  const hash = contentHashOf(postingContent(fresh));
  await markInvoiceNowPrepared(
    fyo,
    'SalesInvoice',
    s.name,
    'synthetic-preparer'
  );
  t.equal(
    contentHashOf(postingContent(fresh)),
    hash,
    'preparation marker not an editable signed input'
  );
  t.end();
});
test('close InvoiceNow tools', async (t) => {
  await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});
