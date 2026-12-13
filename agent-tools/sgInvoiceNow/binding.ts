/**
 * #120 InvoiceNow 3b-3 (3b plan §2.2): how an InvoiceNow file is bound to
 * the approved, posted document it is prepared from. Read-only: it writes
 * nothing, sends nothing and uses no network (decision A).
 *
 * invoiceNowBindingOf reads, in order:
 * 1. The consumed posting approval: a submit approval, or a batch item,
 *    for the document, marked consumed when it posted. Exactly one.
 * 2. That it's authentic, as the approvals view and the posting gate check
 *    it (approvals.ts describeApproval, findCurrentApproval; batches.ts
 *    batchIntegrityProblem): the snapshot hashes to its contentHash, the
 *    decision signature is not `invalid` under today's approver key (an
 *    earlier key, or none recorded, can't be checked: the gate checked it
 *    when the document posted, and the check is returned), and for a batch
 *    item the batch's signature and hash.
 * 3. The content: the document's posting content now, from a fresh load.
 *    - `signed`: contentMatches holds (the core's own rule, older shapes
 *      included).
 *    - `confirmed-later`: the approval was signed before in2a (its snapshot
 *      has no `invoiceNow` block), the stored legal-identity snapshot
 *      carries the owner's later confirmation (provenance kind
 *      `confirmed-later`, invoiceNowLegacy.ts), and the content now without
 *      its `invoiceNow` key matches the approval. in2a's only change to
 *      posting content was adding that key (postingContent.ts), so the
 *      content without it is what code before in2a produced.
 *    - Anything else is refused: the posted document no longer matches what
 *      was approved.
 *
 * Also: pinnedInputsOf, the live inputs a file version pins (the lead's L8),
 * and preparationFingerprintOf, what the prepare tool re-verifies inside its
 * transaction (3b plan §2.3 step 5), read from stored rows.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { isSingaporeCompany } from 'regional/sg';
import {
  AGENT_APPROVAL,
  approvalSignatureCheck,
  approverToken,
  contentHashOf,
  contentMatches,
  getApproval,
  listApprovalRecords,
  postingContent,
  SignatureCheck,
  snapshotValid,
} from '../approvals';
import {
  AGENT_APPROVAL_BATCH_ITEM,
  batchIntegrityProblem,
  BatchItem,
  batchSignatureCheck,
  BATCH_ITEM_ID,
  getBatch,
  getBatchItem,
  getBatchItems,
} from '../batches';

export type InvoiceNowSchema = 'SalesInvoice' | 'PurchaseInvoice';

export type InvoiceNowBindingCode =
  | 'INVOICENOW_NOT_SINGAPORE'
  | 'INVOICENOW_NOT_AN_INVOICE'
  | 'INVOICENOW_NOT_FOUND'
  | 'INVOICENOW_NOT_POSTED'
  | 'INVOICENOW_CANCELLED'
  | 'INVOICENOW_NOT_APPROVED'
  | 'INVOICENOW_APPROVAL_NOT_CONSUMED'
  | 'INVOICENOW_APPROVAL_AMBIGUOUS'
  | 'INVOICENOW_APPROVAL_TAMPERED'
  | 'INVOICENOW_IDENTITY_NOT_CONFIRMED'
  | 'INVOICENOW_APPROVAL_MISMATCH';

export interface InvoiceNowBound {
  ok: true;
  /** An approval id (APR-…) or a batch item id (APB-…-nnnnn). */
  approvalRef: string;
  approvalKind: 'approval' | 'batchItem';
  /** The hash stored on the approval or batch item. */
  approvalContentHash: string;
  /** The document's posting content hash now (`invoiceNow` included). */
  documentContentHash: string;
  identitySource: 'signed' | 'confirmed-later';
  /** The owner's later confirmation, with `confirmed-later` only. */
  confirmed?: { confirmedAt: string; confirmedBy: string; reason: string };
  /**
   * The decision signature under today's approver key (for a batch item,
   * the batch's): `valid`, or `earlierKey` / `noKey` (can't be checked
   * today; the gate checked it at posting). Null with no approver key set.
   */
  signatureCheck: Exclude<SignatureCheck, 'invalid'> | null;
}

export interface InvoiceNowNotBound {
  ok: false;
  code: InvoiceNowBindingCode;
  text: string;
}

export type InvoiceNowBinding = InvoiceNowBound | InvoiceNowNotBound;

const refuse = (
  code: InvoiceNowBindingCode,
  text: string
): InvoiceNowNotBound => ({ ok: false, code, text });

const has = (o: unknown, key: string) =>
  !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, key);

/** Posting content without in2a's `invoiceNow` key: what code before in2a produced. */
export function withoutInvoiceNow(
  content: Record<string, unknown>
): Record<string, unknown> {
  const { invoiceNow: _dropped, ...rest } = content;
  return rest;
}

/** The provenance the owner's later confirmation stored, or null. */
function confirmedLaterOf(raw: unknown): InvoiceNowBound['confirmed'] | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as { provenance?: Record<string, unknown> };
    const p = parsed?.provenance;
    if (!p || p.kind !== 'confirmed-later') return null;
    return {
      confirmedAt: String(p.confirmedAt ?? ''),
      confirmedBy: String(p.confirmedBy ?? ''),
      reason: String(p.reason ?? ''),
    };
  } catch {
    return null;
  }
}

interface Candidate {
  ref: string;
  kind: InvoiceNowBound['approvalKind'];
  contentHash: string;
  snapshot: Record<string, unknown>;
}

/** Every batch item of the document, as stored. */
async function batchItemsOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<BatchItem[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['name'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { name: string }[];
  const items: BatchItem[] = [];
  for (const { name: id } of rows) {
    const item = await getBatchItem(fyo, id);
    if (item) items.push(item);
  }
  return items.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The document's binding to the approval it was posted under (3b plan
 * §2.2), or why there is none. Never throws for a refusal.
 */
export async function invoiceNowBindingOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<InvoiceNowBinding> {
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue(
      ModelNameEnum.AccountingSettings,
      'country'
    )) as string | undefined;
    return refuse(
      'INVOICENOW_NOT_SINGAPORE',
      `InvoiceNow is Singapore's, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't prepare InvoiceNow files for it.`
    );
  }
  if (
    schemaName !== ModelNameEnum.SalesInvoice &&
    schemaName !== ModelNameEnum.PurchaseInvoice
  )
    return refuse(
      'INVOICENOW_NOT_AN_INVOICE',
      `${schemaName} ${name}: InvoiceNow files are prepared only from sales and purchase invoices.`
    );
  if (!(await fyo.db.exists(schemaName, name)))
    return refuse(
      'INVOICENOW_NOT_FOUND',
      `${schemaName} ${name} does not exist.`
    );
  const row = (await fyo.db.get(schemaName, name)) as Record<string, unknown>;
  if (row.cancelled)
    return refuse(
      'INVOICENOW_CANCELLED',
      `${schemaName} ${name} is cancelled, so no InvoiceNow file is prepared from it.`
    );
  if (!row.submitted)
    return refuse(
      'INVOICENOW_NOT_POSTED',
      `${schemaName} ${name} is a draft. An InvoiceNow file is prepared only from a posted invoice.`
    );

  // 1. The consumed posting approval.
  const approvals = await listApprovalRecords(fyo, {
    schemaName,
    name,
    action: 'submit',
  });
  const items = await batchItemsOf(fyo, schemaName, name);
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  const current = postingContent(doc);
  const legacyCurrent = withoutInvoiceNow(current);
  const consumed: Candidate[] = [
    ...approvals
      .filter((a) => a.consumedAt)
      .map((a) => ({
        ref: a.id,
        kind: 'approval' as const,
        contentHash: a.contentHash,
        snapshot: a.snapshot,
      })),
    ...items
      .filter((i) => i.consumedAt)
      .map((i) => ({
        ref: i.id,
        kind: 'batchItem' as const,
        contentHash: i.contentHash,
        snapshot: i.snapshot,
      })),
  ];
  if (consumed.length > 1)
    return refuse(
      'INVOICENOW_APPROVAL_AMBIGUOUS',
      `${schemaName} ${name} has ${
        consumed.length
      } posting approvals marked used (${consumed
        .map((c) => c.ref)
        .join(
          ', '
        )}); a posted invoice has one, so Pacioli can't tell which it was posted under. No file is prepared.`
    );
  if (!consumed.length) {
    // An approved match never marked used: a submit stopped between the
    // posting and marking its approval used (approvals.ts markConsumed).
    const matches = (c: {
      contentHash: string;
      snapshot: Record<string, unknown>;
    }) => contentMatches(c, current) || contentMatches(c, legacyCurrent);
    const unused = approvals.find(
      (a) => a.status === 'approved' && matches(a)
    )?.id;
    let unusedItem: string | undefined;
    for (const i of items) {
      if (unused || unusedItem || !matches(i)) continue;
      if ((await getBatch(fyo, i.batch))?.status === 'approved')
        unusedItem = i.id;
    }
    if (unused || unusedItem)
      return refuse(
        'INVOICENOW_APPROVAL_NOT_CONSUMED',
        `${schemaName} ${name} was posted, but its approval ${
          unused ?? unusedItem
        } was never marked used: the submit stopped before it finished. Finish it by calling the same submit (${
          unused ? 'submit_document' : 'submit_document or submit_batch'
        }) again with the same idempotency key it was first called with; then prepare the file.`
      );
    return refuse(
      'INVOICENOW_NOT_APPROVED',
      `${schemaName} ${name} has no recorded posting approval (it was imported as posted, or posted before approvals were recorded). An InvoiceNow file is prepared only from an invoice posted under an approval. No file is prepared.`
    );
  }
  const found = consumed[0];

  // 2. Authentic.
  const token = approverToken();
  const tampered = (why: string) =>
    refuse(
      'INVOICENOW_APPROVAL_TAMPERED',
      `${schemaName} ${name}: its posting approval ${found.ref} ${why} (written outside Pacioli, or changed since). No file is prepared.`
    );
  let signatureCheck: SignatureCheck | null = null;
  if (found.kind === 'approval') {
    const a = (await getApproval(fyo, found.ref))!;
    if (!snapshotValid(a))
      return tampered('stores content that does not hash to its content hash');
    if (a.status !== 'approved' || !a.decidedAt)
      return tampered(`is marked used but is ${a.status}, not approved`);
    signatureCheck = token ? approvalSignatureCheck(token, a) : null;
  } else {
    const item = (await getBatchItem(fyo, found.ref))!;
    const batch = await getBatch(fyo, item.batch);
    if (!batch) return tampered(`names batch ${item.batch}, which is missing`);
    const problem = batchIntegrityProblem(
      batch,
      await getBatchItems(fyo, batch.id)
    );
    if (problem) return tampered(`is in batch ${batch.id}, and ${problem}`);
    if (batch.status !== 'approved' || !batch.decidedAt)
      return tampered(
        `is marked used but its batch ${batch.id} is ${batch.status}, not approved`
      );
    signatureCheck = token ? batchSignatureCheck(token, batch) : null;
  }
  if (signatureCheck === 'invalid')
    return tampered(
      'has a decision signature that does not verify under the approver key it names'
    );

  // 3. The content.
  const bound = {
    ok: true as const,
    approvalRef: found.ref,
    approvalKind: found.kind,
    approvalContentHash: found.contentHash,
    documentContentHash: contentHashOf(current),
    signatureCheck,
  };
  if (contentMatches(found, current))
    return { ...bound, identitySource: 'signed' };
  const signedBeforeIn2a = !has(found.snapshot, 'invoiceNow');
  if (signedBeforeIn2a && contentMatches(found, legacyCurrent)) {
    const confirmed = confirmedLaterOf(row.partyLegalRegistrationSnapshot);
    if (confirmed)
      return { ...bound, identitySource: 'confirmed-later', confirmed };
    if (!row.partyLegalRegistrationSnapshot)
      return refuse(
        'INVOICENOW_IDENTITY_NOT_CONFIRMED',
        `${schemaName} ${name} was approved before Pacioli kept the customer's legal identity, and it has none recorded. The owner confirms the legal registration number used on it (Settings, older InvoiceNow identities); then prepare the file.`
      );
  }
  return refuse(
    'INVOICENOW_APPROVAL_MISMATCH',
    `${schemaName} ${name} no longer matches what approval ${
      found.ref
    } covers: the approval is for content ${found.contentHash.slice(
      0,
      12
    )}…, the posted invoice now is ${bound.documentContentHash.slice(
      0,
      12
    )}… (a posted row was changed outside Pacioli). No file is prepared; the invoice is corrected with a credit note and a new invoice.`
  );
}

/* ------------------------------------------------------------------ */
/* Pinned live inputs (L8)                                              */
/* ------------------------------------------------------------------ */

export interface InvoiceNowPinnedInputs {
  seller: {
    name: string | null;
    /** AccountingSettings.taxId, the UEN in Singapore (SG5). */
    uen: string | null;
    gstNumber: string | null;
    peppolId: string | null;
  };
  /** Each unit's UN/ECE code, by unit name, sorted; null when none. */
  unitCodes: Record<string, string | null>;
}

const trimmed = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

const SELLER_FIELDS = {
  name: 'companyName',
  uen: 'taxId',
  gstNumber: 'gstRegistrationNumber',
  peppolId: 'peppolId',
} as const;

/**
 * The live values a file version pins (the lead's L8): the company's name,
 * UEN, GST registration number and Peppol ID, and each unit's UN/ECE code,
 * read from the stored rows now.
 */
export async function pinnedInputsOf(
  fyo: Fyo,
  unitNames: readonly string[]
): Promise<InvoiceNowPinnedInputs> {
  const rows = (await fyo.db.getSingleValues(
    ...Object.values(SELLER_FIELDS).map((fieldname) => ({
      fieldname,
      parent: ModelNameEnum.AccountingSettings,
    }))
  )) as { fieldname: string; value: unknown }[];
  const single = (f: string) =>
    trimmed(rows.find((r) => r.fieldname === f)?.value);
  const unitCodes: Record<string, string | null> = {};
  for (const unit of [...new Set(unitNames)].sort()) {
    const found = (await fyo.db.getAllRaw(ModelNameEnum.UOM, {
      fields: ['name', 'uneceCode'],
      filters: { name: unit },
    })) as { name: string; uneceCode?: unknown }[];
    unitCodes[unit] = trimmed(found[0]?.uneceCode);
  }
  return {
    seller: {
      name: single(SELLER_FIELDS.name),
      uen: single(SELLER_FIELDS.uen),
      gstNumber: single(SELLER_FIELDS.gstNumber),
      peppolId: single(SELLER_FIELDS.peppolId),
    },
    unitCodes,
  };
}

/* ------------------------------------------------------------------ */
/* The re-verify fingerprint (3b plan §2.3 step 5)                      */
/* ------------------------------------------------------------------ */

export interface InvoiceNowFingerprint {
  schemaName: string;
  name: string;
  submitted: boolean;
  cancelled: boolean;
  documentUuid: string | null;
  /** The stored legal-identity snapshot's raw text. */
  partyLegalRegistrationSnapshot: string | null;
  /** A fresh load's posting content hash. */
  documentContentHash: string;
  approval: {
    ref: string;
    contentHash: string | null;
    consumedAt: string | null;
  };
  /** The pinned inputs' live values: `pinned`'s units, read now. */
  seller: InvoiceNowPinnedInputs['seller'];
  unitCodes: InvoiceNowPinnedInputs['unitCodes'];
}

const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(+d) ? String(v) : d.toISOString();
};

/**
 * What the prepare tool re-verifies inside its transaction (3b plan §2.3
 * step 5), read from stored rows (fyo.db), not cached documents: submitted
 * and cancelled, the UUID, the legal snapshot's raw text, a fresh load's
 * content hash, the approval row's hash and consumedAt, and the live values
 * of the inputs `pinned` names. Taken at build, it equals `pinned`; taken
 * again in the transaction, invoiceNowFingerprintMoves names what moved.
 * The latest file version's number and SHA-256 join it with the schema
 * (3b-6).
 */
export async function preparationFingerprintOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  binding: InvoiceNowBound,
  pinned: InvoiceNowPinnedInputs
): Promise<InvoiceNowFingerprint> {
  const row = (await fyo.db.get(schemaName, name)) as Record<string, unknown>;
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  const approvalSchema = BATCH_ITEM_ID.test(binding.approvalRef)
    ? AGENT_APPROVAL_BATCH_ITEM
    : AGENT_APPROVAL;
  const approval = (await fyo.db.exists(approvalSchema, binding.approvalRef))
    ? ((await fyo.db.get(approvalSchema, binding.approvalRef)) as Record<
        string,
        unknown
      >)
    : null;
  const live = await pinnedInputsOf(fyo, Object.keys(pinned.unitCodes));
  return {
    schemaName,
    name,
    submitted: !!row.submitted,
    cancelled: !!row.cancelled,
    documentUuid: trimmed(row.documentUuid),
    partyLegalRegistrationSnapshot:
      typeof row.partyLegalRegistrationSnapshot === 'string'
        ? row.partyLegalRegistrationSnapshot
        : null,
    documentContentHash: contentHashOf(postingContent(doc)),
    approval: {
      ref: binding.approvalRef,
      contentHash: approval ? trimmed(approval.contentHash) : null,
      consumedAt: approval ? iso(approval.consumedAt) : null,
    },
    seller: live.seller,
    unitCodes: live.unitCodes,
  };
}

/**
 * What moved between two fingerprints of one document, by name (the
 * revision reasons' words, 3b plan §2.5): `submitted`, `cancelled`,
 * `documentUuid`, `partyLegalRegistrationSnapshot`, `documentContentHash`,
 * `approval.ref`, `approval.contentHash`, `approval.consumedAt`,
 * `seller.name`, `seller.uen`, `seller.gstNumber`, `seller.peppolId` and
 * `unitCode:<unit>`. Empty when nothing did.
 */
export function invoiceNowFingerprintMoves(
  before: InvoiceNowFingerprint,
  after: InvoiceNowFingerprint
): string[] {
  const moved: string[] = [];
  if (before.schemaName !== after.schemaName || before.name !== after.name)
    moved.push('document');
  for (const key of [
    'submitted',
    'cancelled',
    'documentUuid',
    'partyLegalRegistrationSnapshot',
    'documentContentHash',
  ] as const)
    if (before[key] !== after[key]) moved.push(key);
  for (const key of ['ref', 'contentHash', 'consumedAt'] as const)
    if (before.approval[key] !== after.approval[key])
      moved.push(`approval.${key}`);
  for (const key of ['name', 'uen', 'gstNumber', 'peppolId'] as const)
    if (before.seller[key] !== after.seller[key]) moved.push(`seller.${key}`);
  const units = [
    ...new Set([
      ...Object.keys(before.unitCodes),
      ...Object.keys(after.unitCodes),
    ]),
  ].sort();
  for (const unit of units)
    if (before.unitCodes[unit] !== after.unitCodes[unit])
      moved.push(`unitCode:${unit}`);
  return moved;
}
