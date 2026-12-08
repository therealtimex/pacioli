/**
 * #87 3c (lead r170): the approver key replaced, in the company's log.
 *
 * At each start, every open company compares the id of the approver key it
 * starts with (`keyIdFor`: a hash, never the key) with the id it last ran
 * with, kept in the `ApproverKey` single. On a change, one ApproverAction
 * is recorded, `approver_key_replaced` by `system` (Pacioli), with the two
 * ids only, and the stored id moves on. The same key again records nothing.
 *
 * Nothing stored yet (a company file from before this, or one set up since
 * the last start): the last id is the newest decision's `keyId` (single or
 * batch), so a key changed before the first start that stores one is still
 * recorded. A file with no decision and nothing stored only stores the id.
 *
 * The key and any token fragment are never read into the record, the
 * reason, the console or a file; the ids are already on every decision.
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { AGENT_APPROVAL, keyIdFor } from './approvals';
import { recordApproverAction } from './selfApproval';

export const APPROVER_KEY = 'ApproverKey';
export const KEY_REPLACED = 'approver_key_replaced';

/** Who recorded it: Pacioli itself, not an approver. */
export const SYSTEM_APPROVER = 'pacioli';

const KEY_REPLACED_REASON =
  'Pacioli started with a different approver key from the one it last ran with. Approvals decided with the earlier key post nothing until they are asked for again and approved.';

/** The id stored in `ApproverKey`, or null. */
async function storedKeyId(fyo: Fyo): Promise<string | null> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'keyId',
    parent: APPROVER_KEY,
  });
  const value = rows[0]?.value;
  return typeof value === 'string' && value ? value : null;
}

/** The newest decision's key id (single or batch), or null. */
async function newestDecisionKeyId(fyo: Fyo): Promise<string | null> {
  // Undecided rows (decidedAt null) sort last in SQLite's descending order;
  // a decided row from before keyId has none and is passed.
  const newest = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['keyId', 'decidedAt'],
        orderBy: 'decidedAt',
        order: 'desc',
        limit: 50,
      })) as { keyId: string | null; decidedAt: string | null }[]
    ).find((r) => r.keyId && r.decidedAt);
  const found = [
    await newest(AGENT_APPROVAL),
    await newest('AgentApprovalBatch'),
  ].filter((r) => r?.keyId && r.decidedAt) as {
    keyId: string;
    decidedAt: string;
  }[];
  found.sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt)));
  return found[0]?.keyId ?? null;
}

/**
 * Compares `token`'s key id with the last one and records a replacement.
 * Returns the recorded action's id, or null when nothing was recorded.
 */
export async function noteApproverKey(
  fyo: Fyo,
  token: string | null | undefined
): Promise<string | null> {
  const key = token?.trim();
  if (!key) return null;
  const keyId = keyIdFor(key);
  const stored = await storedKeyId(fyo);
  if (stored === keyId) return null;
  const last = stored ?? (await newestDecisionKeyId(fyo));
  return withDbTransaction(fyo, async () => {
    const id =
      last && last !== keyId
        ? await recordApproverAction(fyo, {
            action: KEY_REPLACED,
            approverId: SYSTEM_APPROVER,
            approverKind: 'system',
            reason: KEY_REPLACED_REASON,
            detail: { from: last, to: keyId },
          })
        : null;
    const single = await fyo.doc.getDoc(APPROVER_KEY);
    await single.set('keyId', keyId);
    await single.sync();
    return id;
  });
}
