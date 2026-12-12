/**
 * #111 P5 (core2 r185): a Vietnamese profit remittance at the approval
 * steps (models/regionalModels/vn/profitRemittance.ts holds the rule).
 * - request_approval and request_batch_approval refuse one not yet paid
 *   whose conditions fail, as the core refuses it at submit ("No approval
 *   was requested.");
 * - the approval carries `remittancePaidEarly` (the lead's policy: paid
 *   already, it posts, with the warning) and `remittanceNote` (Product/UX
 *   PU3's once-a-year warning). Approve stays available for both.
 * Read-only.
 */
import type { Doc } from 'fyo/model/doc';
import {
  remittanceCheck,
  remittanceNote,
  RemittancePaidEarly,
} from 'models/regionalModels/vn/profitRemittance';
import { AgentToolError } from './errors';

/** The refusals' sentences, or null when it may be requested. */
export async function remittanceRefusedWords(
  doc: Doc
): Promise<{ words: string; reasons: string[] } | null> {
  const { refusals } = await remittanceCheck(doc);
  if (!refusals.length) return null;
  return {
    words: refusals.map((r) => r.sentence).join(' '),
    reasons: refusals.map((r) => r.reason),
  };
}

export async function assertRemittanceRequestable(
  doc: Doc,
  field: string
): Promise<void> {
  const refused = await remittanceRefusedWords(doc);
  if (!refused) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${refused.words} No approval was requested.`,
    {
      field,
      schemaName: doc.schemaName,
      name: doc.name as string,
      coreCode: refused.reasons[0],
      reasons: refused.reasons,
    }
  );
}

/** The approval card's marks; both null for any other document. */
export async function remittanceMarks(doc: Doc): Promise<{
  remittancePaidEarly: RemittancePaidEarly | null;
  remittanceNote: string | null;
}> {
  if (doc.submitted || doc.cancelled)
    return { remittancePaidEarly: null, remittanceNote: null };
  return {
    remittancePaidEarly: (await remittanceCheck(doc)).paidEarly,
    remittanceNote: await remittanceNote(doc),
  };
}
