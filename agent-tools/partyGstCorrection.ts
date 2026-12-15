/**
 * Task gn1 (issue 120, LEAD-OK-plan.md): the owner corrects, or removes, a
 * Singapore party's GST registration number (Party.taxId) after it has
 * posted invoices. The agent's set_party_gst_registration_number refuses
 * that (its lock, unchanged); a wrong number would otherwise be signed
 * again on every credit note and new invoice.
 *
 * Owner surface only: POST /api/approvals/settings
 * `partyGstRegistrationCorrection {party, from, to}` (authorizeOwner, a
 * reason required). In one transaction: Party.taxId, one ApproverAction
 * `correct_party_gst_registration_number`, and an AuditRecord
 * `PartyGstChanged` (the agent tool's kind) with before and after.
 *
 * Nothing posted is rewritten. A posted sale keeps the number it was
 * issued with in its signed snapshot (invoiceNow.ts legalSnapshotFormula);
 * the way out for one is a credit note and a new invoice, which then sign
 * the corrected number. The action's detail names those sales
 * (`signedSales`), so the record says which issued documents still carry
 * the old number.
 *
 * Also the read for the owner's page (`partyGstCorrectionOf`): what
 * changes and what doesn't, before the owner confirms.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import {
  parseSnapshotGstNumber,
  SRCA_S_CODE,
  text,
} from 'models/baseModels/Invoice/invoiceNow';
import { withDbTransaction } from 'models/dbTransaction';
import { postedInvoicesOf } from 'models/regionalModels/in/gstinLock';
import { ModelNameEnum } from 'models/types';
import { isSingaporeCompany } from 'regional/sg';
import { listApprovalRecords } from './approvals';
import { AgentToolError, fieldError } from './errors';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import { sgIdentifierLooksRight, sgIdentifierStored } from './sgIdentifiers';
import { SG_PARTY_GST_NUMBER_SHAPE, sameGstNumber } from './tools/sgParty';

export const CORRECT_PARTY_GST_ACTION = 'correct_party_gst_registration_number';
/** How many of the sales issued with the number the read lists. */
export const PARTY_GST_CORRECTION_LIMIT = 200;

const NOTHING = 'Nothing was changed.';

export interface PartyGstCorrectionInput {
  party: string;
  /** The number the owner saw on record (case, spaces and dashes ignored). */
  from: string;
  /** The right number, or null to remove it. */
  to: string | null;
}

export interface IssuedSale {
  name: string;
  date: string | null;
  total: string;
  currency: string | null;
  isReturn: boolean;
  /** An InvoiceNow file was prepared from it. */
  invoiceNowPrepared: boolean;
}

export interface PartyGstCorrectionView {
  party: { name: string; gstRegistrationNumber: string | null };
  postedInvoices: { sales: number; purchase: number; count: number };
  /** Posted sales signed with the number on record, newest first (≤ 200; Product/UX gn1: the recent ones are re-issued first). */
  issuedWithNumber: IssuedSale[];
  issuedWithNumberCount: number;
  /** Draft sales with an approval that the change makes stale. */
  approvedDrafts: number;
  /** Posted sales with no number kept: their reprint reads the party's. */
  reprintFromParty: number;
  /** Posted sales invoices (not notes) with an SRCA-S line: the F5 flags them once the number is removed. */
  customerAccountingSales: number;
}

type Row = Record<string, unknown>;

function refuseNotSingapore(fyo: Fyo): never {
  const country = fyo.singles.AccountingSettings?.country as string | undefined;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `A party's GST registration number is corrected here only for a company in Singapore; this company is in ${
      country || 'an unknown country'
    }. ${NOTHING}`,
    { field: 'party', reason: 'NOT_SINGAPORE' }
  );
}

async function partyNumber(fyo: Fyo, party: string): Promise<string | null> {
  if (!(await fyo.db.exists(ModelNameEnum.Party, party)))
    throw fieldError(
      'party',
      `${party} isn't a party in these books. ${NOTHING}`,
      'NOT_FOUND'
    );
  return text(await fyo.getValue(ModelNameEnum.Party, party, 'taxId'));
}

const dateOf = (v: unknown): string | null =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : text(v)?.slice(0, 10) ?? null;

/** Posted, not cancelled sales of `party`, newest first. */
async function postedSales(fyo: Fyo, party: string): Promise<Row[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      'name',
      'date',
      'grandTotal',
      'currency',
      'returnAgainst',
      'partyLegalRegistrationSnapshot',
      'invoiceNowPreparedAt',
      'invoiceNowPreparedBy',
      'invoiceNowGstAtPreparation',
    ],
    filters: { party, submitted: true, cancelled: false },
    orderBy: 'date',
    order: 'desc',
  })) as Row[];
  // The same date: the later number first, so the order is always the same.
  const key = (r: Row) => `${dateOf(r.date) ?? ''}\u0000${String(r.name)}`;
  return rows.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}

/** The posted sales whose signed number is `number`, newest first. */
function issuedWith(rows: Row[], number: string | null): Row[] {
  if (!number) return [];
  return rows.filter((r) => {
    const signed = parseSnapshotGstNumber(r.partyLegalRegistrationSnapshot);
    return signed !== null && sameGstNumber(signed, number);
  });
}

const issuedSale = (r: Row): IssuedSale => ({
  name: String(r.name),
  date: dateOf(r.date),
  total: String(r.grandTotal ?? '0'),
  currency: text(r.currency),
  isReturn: !!text(r.returnAgainst),
  invoiceNowPrepared: !!(
    r.invoiceNowPreparedAt ||
    r.invoiceNowPreparedBy ||
    r.invoiceNowGstAtPreparation
  ),
});

/** The read for the owner's page: what a correction changes, and what it doesn't. */
export async function partyGstCorrectionOf(
  fyo: Fyo,
  party: string
): Promise<PartyGstCorrectionView> {
  if (!isSingaporeCompany(fyo)) refuseNotSingapore(fyo);
  const number = await partyNumber(fyo, party);
  const n = await postedInvoicesOf(fyo, party);
  const sales = await postedSales(fyo, party);
  const issued = issuedWith(sales, number);

  const drafts = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: { party, submitted: false, cancelled: false },
  })) as Row[];
  let approvedDrafts = 0;
  for (const d of drafts) {
    const approved = await listApprovalRecords(fyo, {
      schemaName: ModelNameEnum.SalesInvoice,
      name: String(d.name),
      status: 'approved',
    });
    if (approved.length) approvedDrafts += 1;
  }

  const srcaS = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
        fields: ['parent'],
        filters: { tax: SRCA_S_CODE },
      })) as Row[]
    ).map((r) => String(r.parent))
  );

  return {
    party: { name: party, gstRegistrationNumber: number },
    postedInvoices: { ...n, count: n.sales + n.purchase },
    issuedWithNumber: issued
      .slice(0, PARTY_GST_CORRECTION_LIMIT)
      .map(issuedSale),
    issuedWithNumberCount: issued.length,
    approvedDrafts,
    reprintFromParty: sales.filter(
      (r) => parseSnapshotGstNumber(r.partyLegalRegistrationSnapshot) === null
    ).length,
    customerAccountingSales: sales.filter(
      (r) => !text(r.returnAgainst) && srcaS.has(String(r.name))
    ).length,
  };
}

export interface PartyGstCorrectionResult {
  party: string;
  before: { taxId: string | null };
  after: { taxId: string | null };
  changed: true;
  actionId: string;
  auditRecord: string;
  /** Posted sales issued with the old number; they keep it. */
  signedSales: string[];
  warning: { code: string; text: string } | null;
}

/** The owner's correction (or removal) of a party's GST registration number. */
export async function correctPartyGstRegistrationNumber(
  fyo: Fyo,
  input: PartyGstCorrectionInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<PartyGstCorrectionResult> {
  if (!isSingaporeCompany(fyo)) refuseNotSingapore(fyo);
  let to: string | null = null;
  if (input.to !== null) {
    to = text(input.to)?.toUpperCase() ?? null;
    if (!to)
      throw fieldError(
        'to',
        `Type the right GST registration number, or choose to remove it. ${NOTHING}`
      );
  }
  const before = await partyNumber(fyo, input.party);
  if (before === null)
    throw fieldError(
      'from',
      `${input.party} has no GST registration number on record, so there is nothing to correct. Adding one is the agent's (set_party_gst_registration_number). ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'PARTY_HAS_NO_GST_NUMBER' }
    );
  if (!sameGstNumber(input.from, before))
    throw fieldError(
      'from',
      `The number on record for ${input.party} is now ${before}, not ${input.from}: it changed after you read it. Check it again. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'PARTY_GST_NUMBER_MOVED', gstRegistrationNumber: before }
    );
  if (to !== null && sameGstNumber(to, before))
    throw fieldError(
      'to',
      `${before} is already the number on record for ${input.party}. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'PARTY_GST_NUMBER_SAME' }
    );

  const shaped = sgIdentifierStored('gstRegistrationNumber', to);
  const warning =
    shaped !== null && !sgIdentifierLooksRight(shaped)
      ? {
          code: SG_PARTY_GST_NUMBER_SHAPE,
          text: "Saved, but this doesn't look like a GST registration number: it is usually the party's UEN, or a number such as M21234567K. Check it against the party's GST registration.",
        }
      : null;

  return withDbTransaction(fyo, async () => {
    const n = await postedInvoicesOf(fyo, input.party);
    const signedSales = issuedWith(
      await postedSales(fyo, input.party),
      before
    ).map((r) => String(r.name));
    const doc = await fyo.doc.getDoc(ModelNameEnum.Party, input.party, {
      skipDocumentCache: true,
    });
    await doc.set('taxId', to);
    try {
      await doc.sync();
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      throw fieldError('to', err.message);
    }
    const actionId = await recordApproverAction(fyo, {
      action: CORRECT_PARTY_GST_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        party: input.party,
        before: { taxId: before },
        after: { taxId: to },
        postedInvoices: { ...n, count: n.sales + n.purchase },
        signedSales,
      },
    });
    // The agent tool's audit kind, so the party's history reads the same
    // whoever changed the number; tied to the owner's action, not a call.
    const auditRecord = `approver-action:${actionId}#${input.party}`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: auditRecord,
        run: `approver-action:${actionId}`,
        source: CORRECT_PARTY_GST_ACTION,
        kind: 'PartyGstChanged',
        referenceType: APPROVER_ACTION,
        referenceName: actionId,
        targetType: ModelNameEnum.Party,
        targetName: input.party,
        before: JSON.stringify({ taxId: before }),
        after: JSON.stringify({ taxId: to }),
        note: `${CORRECT_PARTY_GST_ACTION} by ${who.approverId} (owner): ${who.reason}`,
      })
      .sync();
    return {
      party: input.party,
      before: { taxId: before },
      after: { taxId: to },
      changed: true as const,
      actionId,
      auditRecord,
      signedSales,
      warning,
    };
  });
}
