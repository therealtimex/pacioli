/**
 * #87 3c (lead r170): the approver key replaced, in the company's log.
 *
 * At each start, every open company compares the id of the approver key it
 * starts with (`keyIdFor`: a hash, never the key) with the id it last ran
 * with, kept in the `ApproverKey` single. On a change, one ApproverAction
 * is recorded, `approver_key_replaced` by `system` (Pacioli), with the two
 * ids only, and the stored id moves on. The same key again records nothing.
 *
 * Nothing stored yet (a company file from before this): the last id is the
 * newest decision's `keyId` (single or batch), so a key changed before the
 * first start that stores one is still recorded. Only a decision today's
 * key doesn't call `invalid` counts (milestone v0.4.4 note 2): one naming
 * another open company's key (a row copied from its file) or failing under
 * the key it names says nothing about this company's last key. A file with
 * no such decision and nothing stored only stores the id. A company made
 * while Pacioli runs stores its id when it is made (server/approverKeys.ts).
 *
 * The key and any token fragment are never read into the record, the
 * reason, the console or a file; the ids are already on every decision.
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  AGENT_APPROVAL,
  approvalSignatureCheck,
  getApproval,
  keyIdFor,
} from './approvals';
import { batchSignatureCheck, getBatch } from './batches';
import { recordApproverAction } from './selfApproval';
import { KEY_REPLACED } from './signInRow';

export { KEY_REPLACED };

export const APPROVER_KEY = 'ApproverKey';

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

/**
 * The newest decision's key id (single or batch) that `token` doesn't call
 * `invalid`, or null.
 */
async function newestDecisionKeyId(
  fyo: Fyo,
  token: string
): Promise<string | null> {
  // Undecided rows (decidedAt null) sort last in SQLite's descending order;
  // a decided row from before keyId has none and is passed.
  const newest = async (
    schemaName: string,
    trusted: (name: string) => Promise<boolean>
  ) => {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'keyId', 'decidedAt'],
      orderBy: 'decidedAt',
      order: 'desc',
      limit: 50,
    })) as { name: string; keyId: string | null; decidedAt: string | null }[];
    for (const r of rows) {
      if (r.keyId && r.decidedAt && (await trusted(r.name))) return r;
    }
    return undefined;
  };
  const found = [
    await newest(AGENT_APPROVAL, async (name) => {
      const a = await getApproval(fyo, name);
      return Boolean(a) && approvalSignatureCheck(token, a!) !== 'invalid';
    }),
    await newest('AgentApprovalBatch', async (name) => {
      const b = await getBatch(fyo, name);
      return Boolean(b) && batchSignatureCheck(token, b!) !== 'invalid';
    }),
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
  const last = stored ?? (await newestDecisionKeyId(fyo, key));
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
