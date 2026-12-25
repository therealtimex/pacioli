/**
 * Issue 120, task gstn piece 2: the owner confirms the customer's GST
 * registration number for older sales on lic's page, in the same act as the
 * UEN (POST /api/approvals/settings `invoiceNowLegacyIdentity`, member
 * `gstRegistrationNumber`), on a synthetic Singapore company.
 *
 * 1. Older documents (approved and posted before in2a: no `invoiceNow`
 *    block signed, no legal snapshot stored) of one party, a sale, a
 *    customer-accounting (SRCA-S) sale and a purchase: before, no GST
 *    number reaches the InvoiceNow file input, and the SRCA-S sale is
 *    refused for it.
 * 2. Confirmed with a UEN and a GST number in one call: the sales' snapshot
 *    has `gstRegistrationNumber`, their posting content signs it as
 *    `invoiceNow.partyGstRegistrationNumber`, the file input carries it
 *    (IBT-048) and the SRCA-S sale is no longer refused; the purchase's
 *    snapshot has no GST number. Two owner actions, one per snapshot text,
 *    and every document still binds as `confirmed-later`.
 * 2b. (sweep 5) get_invoicenow_stored_data then reads that number, and its
 *    description says it is signed at posting or confirmed later.
 * 3. Without a GST number: the snapshot text and the single owner action
 *    are as before gstn.
 * 4. Refused, nothing written: a GST number for an individual; a GST number
 *    with only purchases.
 * 5. The view's `gstNumber`: the party's number with sales listed; null with
 *    only purchases.
 *
 * All names, numbers and identifiers are made up.
 */
import type { DocValueMap } from 'fyo/core/types';
import {
  invoiceNowContent,
  parseSnapshotGstNumber,
} from 'models/baseModels/Invoice/invoiceNow';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_ACTION } from '../selfApproval';
import { invoiceNowBindingOf } from '../sgInvoiceNow/binding';
import { invoiceNowDocumentOf } from '../sgInvoiceNow/document';
import { getInvoiceNowStoredData } from '../tools/invoiceNowStored';
import { triedTwice } from './triedTwice360';
import { handleViewRequest } from '../viewHttp';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-gstn-confirm-approver-0123456789';
const AGENT_TOKEN = 'synthetic-gstn-confirm-agent-0123456789';
const PARTY = 'Synthetic Gstn Confirm Partner';
const ONLY_BUY = 'Synthetic Gstn Confirm Supplier';
const PLAIN = 'Synthetic Gstn Confirm Plain';
const ITEM = 'Synthetic gstn confirm service';
const PEPPOL = '0195:SGUEN202612345A';
const PARTY_GST_NOW = 'M81234567Y';
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const before: Record<string, string | undefined> = {};

const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      ...args,
      agentId: 'synthetic-agent',
      reason: 'Synthetic gstn confirm test',
      idempotencyKey: `gstn-confirm-${++seq}`,
    })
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
      reason: 'Checked synthetic invoice',
    },
    TOKEN
  );
}

type Kind = 'sales' | 'purchase';
const schemaOf = (k: Kind) =>
  k === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice';

/**
 * As code before in2a ran it (testSgInvoiceNowBinding120's
 * postedBeforeIn2a): the invoice schema had no
 * partyLegalRegistrationSnapshot field, so the signed content had no
 * `invoiceNow` block and posting kept no snapshot. Drafted, approved and
 * posted through the real tools and gate.
 */
async function postedBeforeIn2a(
  kind: Kind,
  party: string,
  rate: string,
  tax: string
) {
  const schemaName = schemaOf(kind);
  const full = fyo.schemaMap[schemaName]!;
  const old = {
    ...full,
    fields: full.fields.filter(
      (f) => f.fieldname !== 'partyLegalRegistrationSnapshot'
    ),
  };
  const handler = fyo.doc;
  const getNewDoc = handler.getNewDoc;
  handler.getNewDoc = function (sn, data, cacheDoc, schema, ...rest) {
    return getNewDoc.call(
      this,
      sn,
      data,
      cacheDoc,
      sn === schemaName ? old : schema,
      ...rest
    );
  };
  let name: string | undefined;
  try {
    name = (
      await run(
        kind === 'sales'
          ? 'create_draft_sales_invoice'
          : 'create_draft_purchase_invoice',
        {
          party,
          ...(kind === 'sales'
            ? { receivableAccount: 'Debtors' }
            : { payableAccount: 'Creditors' }),
          date: '2026-03-10',
          items: [{ item: ITEM, quantity: 1, rate, tax }],
        }
      )
    ).name as string;
    await approve(schemaName, name);
    await run('submit_document', { schemaName, name });
    return name;
  } finally {
    handler.getNewDoc = getNewDoc;
    if (name) handler.removeFromCache(schemaName, name);
  }
}

const owner = (identity: Row) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        invoiceNowLegacyIdentity: identity,
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Checked the original invoices',
      },
    },
    { getFyo: () => fyo }
  );

const view = async (party: string) =>
  (
    (
      await handleViewRequest(
        {
          method: 'GET',
          route: 'invoicenow-older-identity',
          headers: { authorization: `Bearer ${TOKEN}` },
          query: { party },
        },
        { getFyo: () => fyo }
      )
    ).payload as Row
  ).olderIdentity as Row;

const snapshotOf = async (schemaName: string, name: string) =>
  ((await fyo.db.get(schemaName, name)) as Row)
    .partyLegalRegistrationSnapshot as string | null;

async function contentOf(schemaName: string, name: string) {
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  return (await invoiceNowContent(doc)) as Row;
}

/** The mapper's input (strict mode) and the codes of the refusals it carries. */
async function fileOf(schemaName: string, name: string) {
  const loaded = await invoiceNowDocumentOf(fyo, schemaName, name, {
    strict: true,
  });
  const file = loaded.file as Row;
  return {
    file,
    refused: ((file.refusals ?? []) as Row[]).map((r) => r.code as string),
  };
}

const legacyActions = async () =>
  (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['name', 'detail'],
    filters: { action: 'confirm_invoicenow_legacy_identity' },
  })) as Row[];

const n: Record<string, string> = {};

test('setup: a GST-registered Singapore company, older documents of three parties', async (t) => {
  for (const k of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'])
    before[k] = process.env[k];
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic Gstn Confirm Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    taxId: '202612345A',
  } as DocValueMap);
  for (const name of [PARTY, ONLY_BUY, PLAIN])
    await run('create_party', { name, role: 'Both', taxId: PARTY_GST_NOW });
  await run('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await run('set_company_peppol_id', { peppolId: PEPPOL });

  n.sale = await postedBeforeIn2a('sales', PARTY, '1500.00', 'SR');
  n.ca = await postedBeforeIn2a('sales', PARTY, '12000.00', 'SRCA-S');
  n.buy = await postedBeforeIn2a('purchase', PARTY, '600.00', 'TX');
  n.onlyBuy = await postedBeforeIn2a('purchase', ONLY_BUY, '700.00', 'TX');
  n.plainSale = await postedBeforeIn2a('sales', PLAIN, '800.00', 'SR');
  n.plainBuy = await postedBeforeIn2a('purchase', PLAIN, '900.00', 'TX');
  for (const [schemaName, name] of [
    ['SalesInvoice', n.sale],
    ['SalesInvoice', n.ca],
    ['PurchaseInvoice', n.buy],
  ])
    t.equal(
      await snapshotOf(schemaName, name),
      null,
      `${name}: no legal snapshot (before in2a)`
    );
  t.end();
});

test('1. before: no GST number reaches the file input; the SRCA-S sale is refused for it', async (t) => {
  const sale = await fileOf('SalesInvoice', n.sale);
  t.equal(
    sale.file?.partyGstRegistrationNumber ?? null,
    null,
    'the older sale has no IBT-048 input'
  );
  const ca = await fileOf('SalesInvoice', n.ca);
  t.ok(
    ca.refused.includes('INVOICENOW_CUSTOMER_ACCOUNTING'),
    'the older SRCA-S sale is refused as customer accounting without a signed number'
  );
  t.end();
});

test('5. the view: the party’s GST number with sales listed, null with only purchases', async (t) => {
  const v = await view(PARTY);
  t.deepEqual(
    (v.documents as Row[]).map((d) => d.name).sort(),
    [n.sale, n.ca, n.buy].sort(),
    'the three older documents listed'
  );
  t.equal(v.gstNumber, PARTY_GST_NOW, 'the party’s number now, for reference');
  const only = await view(ONLY_BUY);
  t.deepEqual(only.party.sides, ['purchase']);
  t.equal(only.gstNumber, null, 'only purchases: no GST slot');
  t.end();
});

test('4. refused, nothing written: a GST number for an individual, or with only purchases', async (t) => {
  const actions = (await legacyActions()).length;
  const individual = await owner({
    party: PARTY,
    legalRegistrationNumber: null,
    isIndividual: true,
    gstRegistrationNumber: 'M21234567K',
    documents: [{ schemaName: 'SalesInvoice', name: n.sale }],
  });
  t.equal(individual.status, 400, JSON.stringify(individual.payload));
  t.match(
    String((individual.payload as Row).details?.field),
    /gstRegistrationNumber$/,
    'on the GST number'
  );
  const purchasesOnly = await owner({
    party: ONLY_BUY,
    legalRegistrationNumber: '202698765B',
    isIndividual: false,
    gstRegistrationNumber: 'M21234567K',
    documents: [{ schemaName: 'PurchaseInvoice', name: n.onlyBuy }],
  });
  t.equal(purchasesOnly.status, 400, JSON.stringify(purchasesOnly.payload));
  t.match(
    String((purchasesOnly.payload as Row).details?.field),
    /gstRegistrationNumber$/,
    'on the GST number'
  );
  t.equal(await snapshotOf('SalesInvoice', n.sale), null, 'the sale untouched');
  t.equal(
    await snapshotOf('PurchaseInvoice', n.onlyBuy),
    null,
    'the purchase untouched'
  );
  t.equal((await legacyActions()).length, actions, 'no owner action');
  t.end();
});

test('2. confirmed with a UEN and a GST number: the sales carry it, signed and filed; the purchase not', async (t) => {
  const seen = new Set((await legacyActions()).map((a) => a.name as string));
  const r = await owner({
    party: PARTY,
    legalRegistrationNumber: '202698765B',
    isIndividual: false,
    gstRegistrationNumber: ' m21234567k ',
    documents: [
      { schemaName: 'SalesInvoice', name: n.sale },
      { schemaName: 'SalesInvoice', name: n.ca },
      { schemaName: 'PurchaseInvoice', name: n.buy },
    ],
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 400));
  const req = (r.payload as Row).invoiceNowLegacyIdentityRequest as Row;
  t.equal(req.gstRegistrationNumber, 'M21234567K', 'trimmed and uppercased');
  t.equal(req.actionIds?.length, 2, 'two owner actions');
  t.equal(req.actionId, req.actionIds[0], 'actionId is the first');

  for (const name of [n.sale, n.ca]) {
    const raw = await snapshotOf('SalesInvoice', name);
    const parsed = JSON.parse(String(raw)) as Row;
    t.equal(parseSnapshotGstNumber(raw), 'M21234567K', `${name}: stored`);
    t.equal(parsed.legalRegistrationNumber, '202698765B', `${name}: the UEN`);
    t.equal(parsed.provenance?.kind, 'confirmed-later', `${name}: provenance`);
    t.equal(
      (await contentOf('SalesInvoice', name)).invoiceNow
        ?.partyGstRegistrationNumber,
      'M21234567K',
      `${name}: in the posting content`
    );
  }
  const buyRaw = await snapshotOf('PurchaseInvoice', n.buy);
  t.equal(parseSnapshotGstNumber(buyRaw), null, 'the purchase: no GST number');
  t.equal(
    (JSON.parse(String(buyRaw)) as Row).legalRegistrationNumber,
    '202698765B',
    'the purchase: the UEN'
  );

  const actions = (await legacyActions()).filter(
    (a) => !seen.has(a.name as string)
  );
  t.equal(actions.length, 2, 'two actions stored');
  const details = actions.map((a) => JSON.parse(String(a.detail)) as Row);
  const salesAction = details.find((d) =>
    (d.before as Row[]).every((b) => b.schemaName === 'SalesInvoice')
  );
  const buyAction = details.find((d) =>
    (d.before as Row[]).every((b) => b.schemaName === 'PurchaseInvoice')
  );
  t.deepEqual(
    (salesAction?.before as Row[] | undefined)?.map((b) => b.name).sort(),
    [n.sale, n.ca].sort(),
    'the sales action lists the sales'
  );
  t.equal(
    salesAction?.after?.partyLegalRegistrationSnapshot,
    await snapshotOf('SalesInvoice', n.sale),
    'and records their text'
  );
  t.deepEqual(
    (buyAction?.before as Row[] | undefined)?.map((b) => b.name),
    [n.buy],
    'the purchase action lists the purchase'
  );
  t.equal(
    buyAction?.after?.partyLegalRegistrationSnapshot,
    buyRaw,
    'and records its text'
  );

  for (const [schemaName, name] of [
    ['SalesInvoice', n.sale],
    ['SalesInvoice', n.ca],
    ['PurchaseInvoice', n.buy],
  ]) {
    const b = (await invoiceNowBindingOf(fyo, schemaName, name)) as Row;
    t.equal(
      `${String(b.ok)} ${String(b.identitySource)}`,
      'true confirmed-later',
      `${name} binds as confirmed-later (${String(b.code ?? '')})`
    );
  }

  const sale = await fileOf('SalesInvoice', n.sale);
  t.equal(
    sale.file?.partyGstRegistrationNumber,
    'M21234567K',
    'the sale’s file input carries IBT-048'
  );
  const ca = await fileOf('SalesInvoice', n.ca);
  t.notOk(
    ca.refused.includes('INVOICENOW_CUSTOMER_ACCOUNTING'),
    'the SRCA-S sale is no longer refused for it'
  );
  t.equal(
    ca.file?.partyGstRegistrationNumber,
    'M21234567K',
    'and carries the number'
  );
  t.deepEqual((await view(PARTY)).documents, [], 'nothing left to confirm');
  t.end();
});

test('2b. sweep 5 (the sweep 4a verifier’s S3-1): get_invoicenow_stored_data reads the number the owner confirmed later, and its description says so', async (t) => {
  // The sale was posted before Pacioli kept the number; test 2 confirmed it.
  const read = (
    await invokeAgentTool(fyo, 'get_invoicenow_stored_data', {
      schemaName: 'SalesInvoice',
      name: n.sale,
    })
  ).result as Row;
  t.equal(
    read.invoice?.partyGstRegistrationNumber,
    'M21234567K',
    'the stored-data read gives the confirmed number, not null'
  );
  const d = getInvoiceNowStoredData.description;
  // Mutation caught: the clause back to "as signed at posting" alone.
  t.ok(
    d.includes(
      'partyGstRegistrationNumber, the customer GST registration number as signed at posting, or confirmed later by the owner with its UEN (null when there is none: the party had none, or the sale was posted before it was recorded and none was confirmed later; never read from the party now)'
    ),
    'the description: signed at posting, or confirmed later by the owner; null only when neither'
  );
  t.deepEqual(
    [...d.matchAll(/signed at posting(?!, or confirmed later by the owner)/g)],
    [],
    'no “signed at posting” without “or confirmed later by the owner”'
  );
  t.end();
});

test('3. without a GST number: one action and the snapshot as before gstn', async (t) => {
  const seen = new Set((await legacyActions()).map((a) => a.name as string));
  const plain = {
    party: PLAIN,
    legalRegistrationNumber: '202611111C',
    isIndividual: false,
    gstRegistrationNumber: null,
    documents: [
      { schemaName: 'SalesInvoice', name: n.plainSale },
      { schemaName: 'PurchaseInvoice', name: n.plainBuy },
    ],
  };
  // Issue 360: with passkeys, what the owner's device shows and signs.
  const [one, two] = await triedTwice(fyo, () => owner(plain));
  t.equal(one.length, 1);
  t.deepEqual(one, two, 'the same each time, so it can be confirmed');
  t.match(JSON.stringify(one), /2026-01-02T03:04:05.678Z/, 'the time signed');
  const r = await owner({
    ...plain,
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 400));
  const req = (r.payload as Row).invoiceNowLegacyIdentityRequest as Row;
  t.notOk('gstRegistrationNumber' in req, 'no GST number in the answer');
  t.equal(req.actionIds?.length, 1, 'one owner action');
  const sale = await snapshotOf('SalesInvoice', n.plainSale);
  const buy = await snapshotOf('PurchaseInvoice', n.plainBuy);
  t.equal(sale, buy, 'both documents carry the same text');
  t.deepEqual(
    Object.keys(JSON.parse(String(sale)) as Row),
    ['legalRegistrationNumber', 'isIndividual', 'provenance'],
    'the snapshot’s keys as before gstn'
  );
  t.equal(
    (await contentOf('SalesInvoice', n.plainSale)).invoiceNow
      ?.partyGstRegistrationNumber,
    undefined,
    'no GST key in the content'
  );
  const actions = (await legacyActions()).filter(
    (a) => !seen.has(a.name as string)
  );
  t.equal(actions.length, 1, 'one action stored');
  t.deepEqual(
    ((JSON.parse(String(actions[0].detail)) as Row).before as Row[])
      .map((b) => b.name)
      .sort(),
    [n.plainSale, n.plainBuy].sort(),
    'listing both documents'
  );
  for (const [schemaName, name] of [
    ['SalesInvoice', n.plainSale],
    ['PurchaseInvoice', n.plainBuy],
  ]) {
    const b = (await invoiceNowBindingOf(fyo, schemaName, name)) as Row;
    t.equal(b.identitySource, 'confirmed-later', `${name} binds`);
  }
  t.end();
});

test('close', async (t) => {
  for (const [k, v] of Object.entries(before))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  await fyo.close();
  t.end();
});
