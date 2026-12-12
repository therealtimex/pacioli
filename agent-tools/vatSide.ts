/**
 * core2 r183 (r179's one follow-up; Product/UX's S3 on ui r183, verifier-2's
 * S4-1 on r179): a Vietnamese invoice drafted before r179 with the other
 * side's VAT template (a sale on VAT-10-IN) saves no more, but an older
 * draft could still be sent for approval and approved, and only its submit
 * was refused: the owner saw "Approved" and nothing posted.
 *
 * Now, as a stale close or changed pricing is:
 * - request_approval and request_batch_approval refuse it (the agent's
 *   words: r179's sentence, then "Update the draft's line N to …, then ask
 *   again.");
 * - approving refuses it (the owner's words: r179's sentence, then "Reject
 *   it, and your agent drafts it again with …"), for requests made before
 *   this round;
 * - the approval carries `vatWrongSide` so the page can withhold Approve.
 * Read-only: nothing here changes the draft.
 */
import type { Doc } from 'fyo/model/doc';
import {
  Invoice,
  VatWrongSide,
  vatWrongSide,
} from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';

const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

/** The approval's mark, with the owner's sentence; null when it's fine. */
export interface VatWrongSideMark extends VatWrongSide {
  /** r179's sentence, then the owner's way out (Product/UX words-core2-r183). */
  ownerSentence: string;
}

export function vatWrongSideOf(doc: Doc): VatWrongSideMark | null {
  if (!INVOICES.includes(doc.schemaName) || doc.submitted || doc.cancelled)
    return null;
  const wrong = vatWrongSide(doc as Invoice);
  if (!wrong) return null;
  return {
    ...wrong,
    ownerSentence: `${wrong.sentence} Reject it, and your agent drafts it again with ${wrong.takes}.`,
  };
}

/** The agent's words at request: what to change, then ask again. */
export function agentVatSideWords(wrong: VatWrongSide): string {
  return `${wrong.sentence} Update the draft's line ${wrong.line} to ${wrong.takes}, then ask again.`;
}

/** request_approval: refused before an approval is spent on it. */
export function assertVatSideRequestable(doc: Doc, field: string): void {
  const wrong = vatWrongSideOf(doc);
  if (!wrong) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${agentVatSideWords(wrong)} No approval was requested.`,
    {
      field,
      schemaName: doc.schemaName,
      name: doc.name as string,
      coreCode: 'VAT_TEMPLATE_WRONG_SIDE',
      line: wrong.line,
      tax: wrong.tax,
      takes: wrong.takes,
    }
  );
}

/** Approving: refused, in the owner's words. */
export function assertVatSideApprovable(doc: Doc, field: string): void {
  const wrong = vatWrongSideOf(doc);
  if (!wrong) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${wrong.ownerSentence}`,
    {
      field,
      reason: 'VAT_TEMPLATE_WRONG_SIDE',
      coreCode: 'VAT_TEMPLATE_WRONG_SIDE',
      schemaName: doc.schemaName,
      name: doc.name as string,
      line: wrong.line,
      tax: wrong.tax,
      takes: wrong.takes,
    }
  );
}
