/**
 * Issue 359: the owner's signature on a named approver's or viewer's sign-in
 * (an ApproverCredential row): an HMAC with the approver key over whose it
 * is, the digest of its token, who made it and when, and, once revoked, by
 * whom and when. Written when the owner makes the sign-in and again when
 * they revoke it, so neither can be changed in the file unseen.
 *
 * Issue 365: only a sign-in that today's key verifies counts at all. One made
 * before Pacioli signed them, or before the key was replaced, doesn't: the
 * owner makes that person a new one. Nothing signs the old rows, since nobody
 * can tell whether they are still right.
 *
 * What this can't tell: a revoked sign-in put back as it was before, with
 * the signature it had then, from an older copy of the file. Once a rule has
 * named the person, the rules' own signed list says so (approvalRules.ts).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { keyIdFor, requireApproverToken } from './approvals';
import { cashierRows, cashierSignatureOf, cashierSigning } from './cashierRow';
import { AgentToolError } from './errors';
import { signInRows, signatureOf } from './signInRow';

/**
 * Signs the row as it is stored: the owner has just made or revoked it, in
 * this transaction. Without an approver key it stays unsigned, and then it
 * lets nobody in.
 */
export async function signSignIn(fyo: Fyo, id: string): Promise<void> {
  const key = ownerKey(fyo);
  if (!key) return;
  const [row] = await signInRows(fyo, id);
  await store(fyo, ModelNameEnum.ApproverCredential, id, {
    keyId: key.id,
    signature: signatureOf(key.token, { ...row, keyId: key.id }),
  });
}

/**
 * Whether today's key signed this cashier's row as it is. Asked before a
 * revoke changes the row: only one that was right is signed again. Another
 * keeps what it has, so that its session that still waits goes on saying so.
 */
export async function isCashierSigned(fyo: Fyo, id: string): Promise<boolean> {
  const key = ownerKey(fyo);
  const [row] = await cashierRows(fyo, id);
  return !!key && !!row && cashierSigning(key, row) === 'signed';
}

/** Issue 398: the same for a cashier's sign-in (a TillCashier row). */
export async function signCashier(fyo: Fyo, id: string): Promise<void> {
  const key = ownerKey(fyo);
  if (!key) return;
  const [row] = await cashierRows(fyo, id);
  await store(fyo, ModelNameEnum.TillCashier, id, {
    keyId: key.id,
    signature: cashierSignatureOf(key.token, { ...row, keyId: key.id }),
  });
}

/** Today's approver key of this company and its id; null when none is set. */
export function ownerKey(fyo: Fyo): { token: string; id: string } | null {
  try {
    const token = requireApproverToken(fyo);
    return { token, id: keyIdFor(token) };
  } catch (error) {
    if (
      error instanceof AgentToolError &&
      error.code === 'APPROVER_SURFACE_DISABLED'
    )
      return null;
    throw error;
  }
}

async function store(
  fyo: Fyo,
  schemaName: string,
  id: string,
  signed: { keyId: string; signature: string }
): Promise<void> {
  const doc = await fyo.doc.getDoc(schemaName, id, { skipDocumentCache: true });
  await doc.setMultiple(signed);
  await doc.sync();
}
