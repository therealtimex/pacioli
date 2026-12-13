/**
 * #120 InvoiceNow 3b-3: the binding of a file to the approved, posted
 * document (agent-tools/sgInvoiceNow/binding.ts), on a synthetic Singapore
 * company with the real approval gate. Invoices post through the normal
 * path: create_draft_sales_invoice (or create_draft_credit_note),
 * request_approval, the approver's signed decision, submit_document.
 *
 * 1. Signed: a posted invoice, a posted credit note and a batch-approved
 *    invoice bind as `signed`, with their refs and hashes.
 * 2. Mismatch: a posted line amount changed by a direct row update.
 * 3. Not approved: the approval row removed; an approval never marked used
 *    has its own code; two marked used are ambiguous.
 * 4. Tampered: a snapshot that doesn't hash to its contentHash; an invalid
 *    signature; a batch whose items no longer hash to its batch hash.
 * 5. The lead's test (a): an invoice approved and posted before in2a (its
 *    approval signed over the content without `invoiceNow`, its legal
 *    snapshot null) is refused until the owner confirms its identity, then
 *    binds as `confirmed-later` with the confirmation's fields.
 * 6. The lead's test (b): that document with a line amount changed, and
 *    another with a legal number written directly without the owner's
 *    provenance, are refused as mismatched.
 * 7. The fingerprint names a moved snapshot, Peppol ID and unit code.
 * 8. A US company is refused, as slice 1's tool refuses.
 *
 * All names, numbers and identifiers are made up.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import {
  contentHashOf,
  contentMatches,
  decideApproval,
  getApproval,
  postingContent,
} from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  invoiceNowBindingOf,
  InvoiceNowBound,
  invoiceNowFingerprintMoves,
  pinnedInputsOf,
  preparationFingerprintOf,
  withoutInvoiceNow,
} from '../sgInvoiceNow/binding';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-3b3-binding-approver-0123456789';
const AGENT_TOKEN = 'synthetic-3b3-binding-agent-0123456789';
const BUYER = 'Synthetic Binding Buyer';
const ITEM = 'Synthetic binding service';
const PEPPOL = '0195:SGUEN202612345A';
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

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
            reason: 'Synthetic InvoiceNow binding test',
            idempotencyKey: `3b3-binding-${++seq}`,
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
      reason: 'Checked synthetic invoice',
    },
    TOKEN
  );
  return req.approval.id as string;
}

const draft = async (rate = '100.00') =>
  (
    await run('create_draft_sales_invoice', {
      party: BUYER,
      receivableAccount: 'Debtors',
      date: '2026-03-10',
      items: [{ item: ITEM, quantity: 1, rate, tax: null }],
    })
  ).name as string;

/** A sales invoice posted through the normal approval path. */
async function postedSale(rate = '100.00') {
  const name = await draft(rate);
  const approval = await approve('SalesInvoice', name);
  await run('submit_document', { schemaName: 'SalesInvoice', name });
  return { name, approval };
}

/** A sales invoice posted under a one-document batch approval. */
async function batchPosted(rate: string) {
  const name = await draft(rate);
  const req = await run('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Checked synthetic batch',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (decided.status !== 200) throw new Error('batch not approved');
  await run('submit_document', { schemaName: 'SalesInvoice', name });
  return { name, batch: req.batch.id as string };
}

const bind = (name: string, schemaName = 'SalesInvoice') =>
  invoiceNowBindingOf(fyo, schemaName, name);

async function lineOf(name: string) {
  return (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['name', 'amount', 'rate'],
      filters: { parent: name },
    })) as Row[]
  )[0];
}

/** A direct row update of a posted line's rate and amount. */
async function changeLine(name: string, amount: string) {
  const line = await lineOf(name);
  await fyo.db.update('SalesInvoiceItem', {
    name: line.name,
    rate: amount,
    amount,
  });
}

const owner = (body: Row) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${TOKEN}` },
      body,
    },
    { getFyo: () => fyo }
  );

/**
 * As code before in2a ran it: SalesInvoice had no
 * partyLegalRegistrationSnapshot field, so its posting content had no
 * `invoiceNow` block (invoiceNowContent returns nothing without the field)
 * and posting kept no legal snapshot. Every SalesInvoice built in the
 * window (the draft, the request's, the decision's and the gate's loads)
 * gets that schema; the draft, the request, the signed decision and the
 * posting run through the real tools and gate. After it, the column reads
 * null, as in2a's migration leaves it, and the UUID is set, as the
 * migration fills it; the window's cached instance is dropped.
 */
async function postedBeforeIn2a(rate: string) {
  const full = fyo.schemaMap.SalesInvoice!;
  const before = {
    ...full,
    fields: full.fields.filter(
      (f) => f.fieldname !== 'partyLegalRegistrationSnapshot'
    ),
  };
  const handler = fyo.doc;
  const getNewDoc = handler.getNewDoc;
  handler.getNewDoc = function (schemaName, data, cacheDoc, schema, ...rest) {
    return getNewDoc.call(
      this,
      schemaName,
      data,
      cacheDoc,
      schemaName === 'SalesInvoice' ? before : schema,
      ...rest
    );
  };
  let posted: { name: string; approval: string } | undefined;
  try {
    posted = await postedSale(rate);
    return posted;
  } finally {
    handler.getNewDoc = getNewDoc;
    if (posted) handler.removeFromCache('SalesInvoice', posted.name);
  }
}

test('setup: a GST-registered Singapore company with a buyer, an item, a Peppol ID and a unit code', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic Binding Pte Ltd',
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
  await run('create_party', { name: BUYER, role: 'Customer' });
  await run('set_party_legal_identity', {
    party: BUYER,
    legalRegistrationNumber: '202698765B',
    isIndividual: false,
  });
  await run('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await run('set_company_peppol_id', { peppolId: PEPPOL });
  t.equal(
    ((await fyo.db.get('UOM', 'Unit')) as Row).uneceCode,
    'C62',
    'Unit is C62'
  );
  t.end();
});

test('1. signed: a posted invoice, a credit note and a batch item bind as signed, with refs and hashes', async (t) => {
  const { name, approval } = await postedSale();
  const b = await bind(name);
  const a = (await getApproval(fyo, approval))!;
  const fresh = await fyo.doc.getDoc('SalesInvoice', name, {
    skipDocumentCache: true,
  });
  t.deepEqual(
    b,
    {
      ok: true,
      approvalRef: approval,
      approvalKind: 'approval',
      approvalContentHash: a.contentHash,
      documentContentHash: contentHashOf(postingContent(fresh)),
      signatureCheck: 'valid',
      identitySource: 'signed',
    },
    'the invoice binds as signed'
  );
  t.ok(a.consumedAt, 'its approval was marked used by the submit');
  t.deepEqual(
    (postingContent(fresh).invoiceNow as Row).partyLegalIdentity,
    { legalRegistrationNumber: '202698765B', isIndividual: false },
    'the signed identity is in the content'
  );

  const note = await run('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: name,
    date: '2026-03-12',
    returnReason: 'Synthetic service not delivered',
  });
  const noteName = (note.name ?? note.creditNote?.name) as string;
  const noteApproval = await approve('SalesInvoice', noteName);
  await run('submit_document', { schemaName: 'SalesInvoice', name: noteName });
  const nb = (await bind(noteName)) as InvoiceNowBound;
  t.equal(nb.ok, true, 'the credit note binds');
  t.equal(nb.identitySource, 'signed', 'as signed');
  t.equal(nb.approvalRef, noteApproval, 'to its own approval');
  t.equal(
    nb.approvalContentHash,
    (await getApproval(fyo, noteApproval))!.contentHash,
    'with its stored hash'
  );

  const batched = await draft('120.00');
  const req = await run('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: batched }],
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Checked synthetic batch',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'the batch is approved');
  await run('submit_document', { schemaName: 'SalesInvoice', name: batched });
  const bb = (await bind(batched)) as InvoiceNowBound;
  t.equal(bb.ok, true, 'the batch-approved invoice binds');
  t.equal(bb.approvalKind, 'batchItem', 'to a batch item');
  t.match(bb.approvalRef, /^APB-\d+-\d+$/, 'named by its item id');
  t.equal(bb.identitySource, 'signed', 'as signed');
  t.equal(bb.signatureCheck, 'valid', 'the batch signature verifies');
  t.end();
});

test('2. mismatch: a posted line amount changed by a direct row update', async (t) => {
  const { name } = await postedSale();
  t.equal((await bind(name)).ok, true, 'binds before the change');
  await changeLine(name, '150.00');
  const b = await bind(name);
  t.equal(b.ok, false, 'refused after');
  if (!b.ok) {
    t.equal(b.code, 'INVOICENOW_APPROVAL_MISMATCH', 'as mismatched');
    t.match(b.text, /credit note/, 'with the way out');
  }
  t.end();
});

test('3. not approved, not marked used, and ambiguous', async (t) => {
  const gone = await postedSale();
  await fyo.db.delete('AgentApproval', gone.approval);
  const b = await bind(gone.name);
  t.equal(!b.ok && b.code, 'INVOICENOW_NOT_APPROVED', 'no approval row');

  const unused = await postedSale();
  await fyo.db.update('AgentApproval', {
    name: unused.approval,
    consumedAt: null,
    consumedBy: null,
    consumedByKey: null,
  });
  const u = await bind(unused.name);
  t.equal(
    !u.ok && u.code,
    'INVOICENOW_APPROVAL_NOT_CONSUMED',
    'an approval never marked used has its own code'
  );
  t.match(
    (!u.ok && u.text) || '',
    /same idempotency key/,
    'it says to finish the submit with its idempotency key'
  );

  const twice = await postedSale();
  const row = (await fyo.db.get('AgentApproval', twice.approval)) as Row;
  await fyo.db.insert('AgentApproval', { ...row, name: 'APR-9001' });
  const w = await bind(twice.name);
  t.equal(
    !w.ok && w.code,
    'INVOICENOW_APPROVAL_AMBIGUOUS',
    'two used approvals'
  );
  t.end();
});

test('4. tampered: a snapshot not hashing to its hash, an invalid signature, a broken batch', async (t) => {
  const snap = await postedSale();
  const a = (await getApproval(fyo, snap.approval))!;
  await fyo.db.update('AgentApproval', {
    name: snap.approval,
    snapshot: JSON.stringify({ ...a.snapshot, netTotal: '1.00' }),
  });
  const s = await bind(snap.name);
  t.equal(!s.ok && s.code, 'INVOICENOW_APPROVAL_TAMPERED', 'snapshot changed');

  const sig = await postedSale();
  await fyo.db.update('AgentApproval', {
    name: sig.approval,
    signature: 'f'.repeat(64),
  });
  const g = await bind(sig.name);
  t.equal(!g.ok && g.code, 'INVOICENOW_APPROVAL_TAMPERED', 'signature invalid');
  t.match((!g.ok && g.text) || '', /signature/, 'named as the signature');

  const hash = await batchPosted('130.00');
  await fyo.db.update('AgentApprovalBatch', {
    name: hash.batch,
    batchHash: '0'.repeat(64),
  });
  const bb = await bind(hash.name);
  t.equal(!bb.ok && bb.code, 'INVOICENOW_APPROVAL_TAMPERED', 'batch hash');

  // The batch's signature covers its hash, not an item's snapshot: only
  // the batch's integrity check sees this one.
  const item = await batchPosted('140.00');
  const row = (
    (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: ['name', 'snapshot'],
      filters: { batch: item.batch },
    })) as Row[]
  )[0];
  await fyo.db.update('AgentApprovalBatchItem', {
    name: row.name,
    snapshot: JSON.stringify({ ...JSON.parse(row.snapshot), netTotal: '1.00' }),
  });
  const bi = await bind(item.name);
  t.equal(
    !bi.ok && bi.code,
    'INVOICENOW_APPROVAL_TAMPERED',
    'a batch item’s snapshot'
  );
  t.match((!bi.ok && bi.text) || '', /does not hash/, 'named as the content');
  t.end();
});

const legacy: Record<string, { name: string; approval: string }> = {};

test('5. the lead’s test (a): approved and posted before in2a, confirmed later, binds as confirmed-later', async (t) => {
  legacy.one = await postedBeforeIn2a('210.00');
  legacy.two = await postedBeforeIn2a('220.00');
  const { name, approval } = legacy.one;
  const a = (await getApproval(fyo, approval))!;
  const row = (await fyo.db.get('SalesInvoice', name)) as Row;
  const fresh = await fyo.doc.getDoc('SalesInvoice', name, {
    skipDocumentCache: true,
  });
  const current = postingContent(fresh);
  t.notOk(
    'invoiceNow' in a.snapshot,
    'the approval was signed without a block'
  );
  t.equal(a.contentHash, contentHashOf(a.snapshot), 'over that content');
  t.ok(a.consumedAt, 'and used by the real submit');
  t.equal(row.partyLegalRegistrationSnapshot, null, 'the snapshot is null');
  t.ok(row.documentUuid, 'the UUID is set');
  t.deepEqual(
    current.invoiceNow,
    { partyLegalIdentity: null },
    'today’s content has a block'
  );
  t.notOk(contentMatches(a, current), 'so contentMatches alone refuses it');
  t.ok(
    contentMatches(a, withoutInvoiceNow(current)),
    'and without the block it is the content signed'
  );

  const before = await bind(name);
  t.equal(
    !before.ok && before.code,
    'INVOICENOW_IDENTITY_NOT_CONFIRMED',
    'before confirmation: refused, the owner confirms first'
  );

  const confirmed = await owner({
    invoiceNowLegacyIdentity: {
      party: BUYER,
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
      documents: [{ schemaName: 'SalesInvoice', name }],
    },
    approverId: 'synthetic-owner',
    approverKind: 'human',
    reason: 'Confirmed number on original paper',
  });
  t.equal(confirmed.status, 200, 'the owner confirms through the route');
  const stored = JSON.parse(
    ((await fyo.db.get('SalesInvoice', name)) as Row)
      .partyLegalRegistrationSnapshot
  );
  const b = await bind(name);
  t.deepEqual(
    b,
    {
      ok: true,
      approvalRef: approval,
      approvalKind: 'approval',
      approvalContentHash: a.contentHash,
      documentContentHash: contentHashOf(
        postingContent(
          await fyo.doc.getDoc('SalesInvoice', name, {
            skipDocumentCache: true,
          })
        )
      ),
      signatureCheck: 'valid',
      identitySource: 'confirmed-later',
      confirmed: {
        confirmedAt: stored.provenance.confirmedAt,
        confirmedBy: 'synthetic-owner',
        reason: 'Confirmed number on original paper',
      },
    },
    'after confirmation: confirmed-later, with the confirmation’s fields'
  );
  t.end();
});

test('6. the lead’s test (b): the legacy document with any other change is refused', async (t) => {
  await changeLine(legacy.one.name, '999.00');
  const one = await bind(legacy.one.name);
  t.equal(
    !one.ok && one.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a confirmed legacy invoice with a line amount changed'
  );
  await fyo.db.update('SalesInvoice', {
    name: legacy.two.name,
    partyLegalRegistrationSnapshot: JSON.stringify({
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
    }),
  });
  const two = await bind(legacy.two.name);
  t.equal(
    !two.ok && two.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a legal number written directly, without the owner’s provenance'
  );
  t.end();
});

test('7. the fingerprint names a moved snapshot, Peppol ID and unit code', async (t) => {
  const { name } = await postedSale('300.00');
  const binding = (await bind(name)) as InvoiceNowBound;
  const pinned = await pinnedInputsOf(fyo, ['Unit']);
  t.deepEqual(
    pinned,
    {
      seller: {
        name: 'Synthetic Binding Pte Ltd',
        uen: '202612345A',
        gstNumber: 'M91234567X',
        peppolId: PEPPOL,
      },
      unitCodes: { Unit: 'C62' },
    },
    'the pinned inputs'
  );
  const fp = () =>
    preparationFingerprintOf(fyo, 'SalesInvoice', name, binding, pinned);
  const first = await fp();
  t.deepEqual(
    { seller: first.seller, unitCodes: first.unitCodes },
    pinned,
    'taken at build, it equals the pinned values'
  );
  t.equal(
    first.documentContentHash,
    binding.documentContentHash,
    'and the hash'
  );
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    [],
    'nothing moved'
  );

  const raw = ((await fyo.db.get('SalesInvoice', name)) as Row)
    .partyLegalRegistrationSnapshot as string;
  await fyo.db.update('SalesInvoice', {
    name,
    partyLegalRegistrationSnapshot: ` ${raw}`,
  });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['partyLegalRegistrationSnapshot'],
    'the snapshot text, alone (its identity, and so the content, the same)'
  );
  await fyo.db.update('SalesInvoice', {
    name,
    partyLegalRegistrationSnapshot: raw,
  });
  await run('set_company_peppol_id', { peppolId: '0195:SGUEN202600001Z' });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['seller.peppolId'],
    'the Peppol ID'
  );
  await run('set_company_peppol_id', { peppolId: PEPPOL });
  await fyo.db.update('UOM', { name: 'Unit', uneceCode: 'H87' });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['unitCode:Unit'],
    'the unit code'
  );
  await fyo.db.update('UOM', { name: 'Unit', uneceCode: 'C62' });
  await fyo.db.update('AgentApproval', {
    name: binding.approvalRef,
    consumedAt: '2026-03-11T00:00:00.000Z',
  });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['approval.consumedAt'],
    'the approval’s consumedAt'
  );
  t.end();
});

test('close the Singapore company', async (t) => {
  await fyo.close();
  t.end();
});

test('8. a US company is refused, as slice 1’s tool refuses', async (t) => {
  const us: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      companyName: 'Synthetic Binding US Inc',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    us
  );
  const b = await invoiceNowBindingOf(us, 'SalesInvoice', 'SINV-1001');
  t.equal(!b.ok && b.code, 'INVOICENOW_NOT_SINGAPORE', 'refused');
  t.match(
    (!b.ok && b.text) || '',
    /isn't set up as a Singapore company \(its country is United States\)/,
    'in slice 1’s words'
  );
  await us.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});
