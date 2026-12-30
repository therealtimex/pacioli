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
 *    provenance, are refused as mismatched; two owner actions recording
 *    one document's identity are refused too (the verifier's D-S4-1).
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
import { knexOf } from './dbFailures';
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

test('1b. issue 457: approved before the batch of the goods was signed', async (t) => {
  const { name, approval } = await postedSale();
  const line = await lineOf(name);
  // As one that posted with a batch, under an approval that had none in it.
  await fyo.doc.getNewDoc('Batch', { name: 'L1', item: ITEM }).sync();
  await fyo.db.update('SalesInvoiceItem', { name: line.name, batch: 'L1' });
  const b = await bind(name);
  t.equal(b.ok && b.approvalRef, approval, 'binds to what it posted under');
  await fyo.db.update('AgentApproval', {
    ...{ name: approval, consumedAt: null },
    ...{ consumedBy: null, consumedByKey: null },
  });
  const cut = await bind(name);
  t.equal(!cut.ok && cut.code, 'INVOICENOW_APPROVAL_NOT_CONSUMED');
  await changeLine(name, '150.00');
  const moved = await bind(name);
  t.equal(
    !moved.ok && moved.code,
    'INVOICENOW_NOT_APPROVED',
    'an amount shows'
  );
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

  // A consumed approval and a consumed batch item: either kind counts.
  const mixed = await batchPosted('125.00');
  await fyo.db.insert('AgentApproval', {
    ...row,
    name: 'APR-9002',
    referenceName: mixed.name,
  });
  const m = await bind(mixed.name);
  t.equal(
    !m.ok && m.code,
    'INVOICENOW_APPROVAL_AMBIGUOUS',
    'a used approval and a used batch item'
  );
  t.match((!m.ok && m.text) || '', /APR-9002, APB-/, 'naming both');
  t.end();
});

test('3b. refused before the approval is read: cancelled, draft, missing, another schema', async (t) => {
  const sale = await postedSale('160.00');
  t.equal((await bind(sale.name)).ok, true, 'binds while posted');
  const req = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: sale.name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic cancellation',
    },
    TOKEN
  );
  await run('cancel_document', { schemaName: 'SalesInvoice', name: sale.name });
  t.ok(
    ((await fyo.db.get('SalesInvoice', sale.name)) as Row).cancelled,
    'the sale is cancelled through the gate'
  );
  const c = await bind(sale.name);
  t.equal(!c.ok && c.code, 'INVOICENOW_CANCELLED', 'a cancelled sale');
  const d = await bind(await draft('170.00'));
  t.equal(!d.ok && d.code, 'INVOICENOW_NOT_POSTED', 'a draft');
  const x = await bind('SINV-NOT-THERE');
  t.equal(!x.ok && x.code, 'INVOICENOW_NOT_FOUND', 'a missing invoice');
  const j = await bind(sale.name, 'JournalEntry');
  t.equal(!j.ok && j.code, 'INVOICENOW_NOT_AN_INVOICE', 'another schema');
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

  // With no approver key set the signature can't be checked, so only the
  // status check sees a used approval or batch that isn't approved.
  const pendingBatch = await batchPosted('150.00');
  await fyo.db.update('AgentApprovalBatch', {
    name: pendingBatch.batch,
    status: 'pending',
  });
  const rejected = await postedSale('155.00');
  await fyo.db.update('AgentApproval', {
    name: rejected.approval,
    status: 'rejected',
  });
  delete process.env.PACIOLI_APPROVER_TOKEN;
  try {
    const pb = await bind(pendingBatch.name);
    t.equal(
      !pb.ok && pb.code,
      'INVOICENOW_APPROVAL_TAMPERED',
      'a used batch item whose batch is pending'
    );
    t.match((!pb.ok && pb.text) || '', /not approved/, 'named as its status');
    const ra = await bind(rejected.name);
    t.equal(
      !ra.ok && ra.code,
      'INVOICENOW_APPROVAL_TAMPERED',
      'a used approval that is rejected'
    );
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
  t.end();
});

/** A replaced approver key: one this file never signed with. */
const ROTATED = 'synthetic-3b3-binding-rotated-0123456789';

/** `fn` run with today's approver key `key` (undefined: none set). */
async function withKey<T>(key: string | undefined, fn: () => Promise<T>) {
  if (key === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = key;
  try {
    return await fn();
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
}

test('4b. the lead’s signature rule (fail closed): valid and earlier key bind; no key and none available are refused; invalid is tampered', async (t) => {
  for (const kind of ['approval', 'batch item'] as const) {
    const post = (rate: string) =>
      kind === 'approval'
        ? postedSale(rate).then((p) => ({ name: p.name, row: p.approval }))
        : batchPosted(rate).then((p) => ({ name: p.name, row: p.batch }));
    const table = kind === 'approval' ? 'AgentApproval' : 'AgentApprovalBatch';
    const at = (n: number) => `${kind === 'approval' ? 4 : 5}${n}0.00`;

    const valid = await post(at(1));
    const v = (await bind(valid.name)) as InvoiceNowBound;
    t.equal(v.ok && v.signatureCheck, 'valid', `${kind}: valid binds`);

    const earlier = await post(at(2));
    const e = await withKey(ROTATED, () => bind(earlier.name));
    t.equal(e.ok, true, `${kind}: an earlier key binds`);
    t.equal(
      e.ok && e.signatureCheck,
      'earlierKey',
      `${kind}: and is reported as earlierKey`
    );
    t.equal(e.ok && e.identitySource, 'signed', `${kind}: as signed`);

    const noKey = await post(at(3));
    await fyo.db.update(table, { name: noKey.row, keyId: null });
    t.equal(
      ((await bind(noKey.name)) as InvoiceNowBound).signatureCheck,
      'valid',
      `${kind}: no keyId, but today’s key verifies it: valid`
    );
    const n = await withKey(ROTATED, () => bind(noKey.name));
    t.equal(
      !n.ok && n.code,
      'INVOICENOW_APPROVAL_UNVERIFIABLE',
      `${kind}: noKey is refused`
    );
    t.match(
      (!n.ok && n.text) || '',
      /records no approver key/,
      `${kind}: in words`
    );

    const none = await post(at(4));
    const z = await withKey(undefined, () => bind(none.name));
    t.equal(
      !z.ok && z.code,
      'INVOICENOW_APPROVAL_UNVERIFIABLE',
      `${kind}: no approver key available is refused`
    );
    t.match(
      (!z.ok && z.text) || '',
      /can't check the signature .* because no approver key is available, so it won't prepare a file from it/,
      `${kind}: in plain words`
    );

    const invalid = await post(at(5));
    await fyo.db.update(table, {
      name: invalid.row,
      signature: 'f'.repeat(64),
    });
    const i = await bind(invalid.name);
    t.equal(
      !i.ok && i.code,
      'INVOICENOW_APPROVAL_TAMPERED',
      `${kind}: invalid is tampered`
    );
  }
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
  t.match(
    String((confirmed.payload as Row).actionId),
    /^APA-\d+$/,
    'and the route records an owner action'
  );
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
        actionId: (confirmed.payload as Row).actionId,
      },
    },
    'after confirmation: confirmed-later, with the confirmation’s fields and its owner action'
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

/** The owner's real confirmation of a legacy invoice; its action id. */
async function confirmLegacy(name: string, number: string) {
  const r = await owner({
    invoiceNowLegacyIdentity: {
      party: BUYER,
      legalRegistrationNumber: number,
      isIndividual: false,
      documents: [{ schemaName: 'SalesInvoice', name }],
    },
    approverId: 'synthetic-owner',
    approverKind: 'human',
    reason: 'Confirmed number on original paper',
  });
  if (r.status !== 200) throw new Error('confirmation refused');
  return (r.payload as Row).actionId as string;
}

test('6b. S3-2: the later identity must be the one the owner’s action recorded', async (t) => {
  const forged = await postedBeforeIn2a('230.00');
  await fyo.db.update('SalesInvoice', {
    name: forged.name,
    partyLegalRegistrationSnapshot: JSON.stringify({
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
      provenance: {
        kind: 'confirmed-later',
        confirmedAt: '2026-12-01T00:00:00.000Z',
        confirmedBy: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Forged synthetic provenance',
      },
    }),
  });
  const f = await bind(forged.name);
  t.equal(
    !f.ok && f.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a confirmed-later provenance with no owner action'
  );
  t.match((!f.ok && f.text) || '', /no owner action/, 'said so');

  const changed = await postedBeforeIn2a('240.00');
  const actionId = await confirmLegacy(changed.name, '202612345A');
  t.equal(
    ((await bind(changed.name)) as InvoiceNowBound).confirmed?.actionId,
    actionId,
    'a real confirmation binds, with its action id'
  );
  const raw = ((await fyo.db.get('SalesInvoice', changed.name)) as Row)
    .partyLegalRegistrationSnapshot as string;
  // Another legacy invoice given that exact text directly: the owner's
  // action lists only the document it confirmed.
  const copied = await postedBeforeIn2a('235.00');
  await fyo.db.update('SalesInvoice', {
    name: copied.name,
    partyLegalRegistrationSnapshot: raw,
  });
  const cp = await bind(copied.name);
  t.equal(
    !cp.ok && cp.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a confirmed identity copied onto another invoice'
  );
  await fyo.db.update('SalesInvoice', {
    name: changed.name,
    partyLegalRegistrationSnapshot: raw.replace('202612345A', '202600000Z'),
  });
  const c = await bind(changed.name);
  t.equal(
    !c.ok && c.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a confirmed number changed directly afterwards: the action’s after-value differs'
  );

  const kind = await postedBeforeIn2a('250.00');
  const kindAction = await confirmLegacy(kind.name, '202612345A');
  const kindRaw = ((await fyo.db.get('SalesInvoice', kind.name)) as Row)
    .partyLegalRegistrationSnapshot as string;
  const otherKind = kindRaw.replace('"confirmed-later"', '"signed-at-posting"');
  const action = (await fyo.db.get('ApproverAction', kindAction)) as Row;
  const detail = JSON.parse(action.detail);
  await fyo.db.update('SalesInvoice', {
    name: kind.name,
    partyLegalRegistrationSnapshot: otherKind,
  });
  // Written past Pacioli, which refuses to change a recorded action.
  const knex = await knexOf(fyo);
  await knex('ApproverAction')
    .where({ name: kindAction })
    .update({
      detail: JSON.stringify({
        ...detail,
        after: { partyLegalRegistrationSnapshot: otherKind },
      }),
    });
  const k = await bind(kind.name);
  t.equal(
    !k.ok && k.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'a provenance of another kind, even with an action recording it'
  );
  t.end();
});

test('6c. D-S4-1: two owner actions recording one document’s identity are refused, not taken as one', async (t) => {
  const doubled = await postedBeforeIn2a('260.00');
  const actionId = await confirmLegacy(doubled.name, '202612345A');
  t.equal(
    ((await bind(doubled.name)) as InvoiceNowBound).confirmed?.actionId,
    actionId,
    'one owner action: binds, with its id'
  );
  // A second row recording exactly that confirmation, written directly.
  const row = (await fyo.db.get('ApproverAction', actionId)) as Row;
  await fyo.db.insert('ApproverAction', { ...row, name: 'APA-9001' });
  const d = await bind(doubled.name);
  t.equal(
    !d.ok && d.code,
    'INVOICENOW_APPROVAL_MISMATCH',
    'two matching owner actions: refused'
  );
  t.match(
    (!d.ok && d.text) || '',
    new RegExp(`2 owner actions \\(${actionId}, APA-9001\\) record it`),
    'naming both'
  );
  t.end();
});

test('7. the fingerprint names a moved snapshot, Peppol ID, unit code, flag, UUID and hash', async (t) => {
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
  const approvalRow = (await fyo.db.get(
    'AgentApproval',
    binding.approvalRef
  )) as Row;
  await fyo.db.update('AgentApproval', {
    name: binding.approvalRef,
    consumedAt: '2026-03-11T00:00:00.000Z',
  });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['approval.consumedAt'],
    'the approval’s consumedAt'
  );
  await fyo.db.update('AgentApproval', {
    name: binding.approvalRef,
    consumedAt: approvalRow.consumedAt,
  });
  await fyo.db.update('AgentApproval', {
    name: binding.approvalRef,
    contentHash: '0'.repeat(64),
  });
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['approval.contentHash'],
    'the approval’s content hash'
  );
  await fyo.db.update('AgentApproval', {
    name: binding.approvalRef,
    contentHash: approvalRow.contentHash,
  });
  t.deepEqual(invoiceNowFingerprintMoves(first, await fp()), [], 'restored');

  const stored = (await fyo.db.get('SalesInvoice', name)) as Row;
  for (const [field, value, moved] of [
    ['cancelled', true, 'cancelled'],
    ['submitted', false, 'submitted'],
    ['documentUuid', null, 'documentUuid'],
  ] as const) {
    await fyo.db.update('SalesInvoice', { name, [field]: value });
    t.deepEqual(
      invoiceNowFingerprintMoves(first, await fp()),
      [moved],
      `${field} set directly`
    );
    await fyo.db.update('SalesInvoice', { name, [field]: stored[field] });
  }
  t.deepEqual(invoiceNowFingerprintMoves(first, await fp()), [], 'restored');
  await changeLine(name, '301.00');
  t.deepEqual(
    invoiceNowFingerprintMoves(first, await fp()),
    ['documentContentHash'],
    'a posted line changed: the content hash'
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
