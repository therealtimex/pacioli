/**
 * Issue 359: the owner's signature on a named approver's or viewer's sign-in
 * (an ApproverCredential row): an HMAC with the approver key over whose it
 * is, the digest of its token, who made it and when, and, once revoked, by
 * whom and when. Written when the owner makes the sign-in and again when
 * they revoke it, so neither can be changed in the file unseen.
 *
 * Only a sign-in that today's key verifies can be named in an approval rule
 * for the first time. One made before Pacioli signed them, or before the key
 * was replaced, can't be: the owner makes that person a new one. Nothing
 * signs the old rows, since nobody can tell whether they are still right.
 *
 * What this can't tell: a revoked sign-in put back as it was before, with
 * the signature it had then, from an older copy of the file. Once a rule has
 * named the person, the rules' own signed list says so (approvalRules.ts).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { keyIdFor, requireApproverToken } from './approvals';
import { AgentToolError } from './errors';
import { canonical } from './store';

const SIGNED_FIELDS = [
  'name',
  'credentialKind',
  'fullName',
  'tokenDigest',
  'madeAt',
  'madeBy',
  'revokedAt',
  'revokedBy',
  'keyId',
] as const;
export type SignInRow = Record<
  typeof SIGNED_FIELDS[number] | 'signature',
  unknown
>;

/** Every sign-in as it is stored, or only the one with this id. */
export const signInRows = async (fyo: Fyo, id?: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: [...SIGNED_FIELDS, 'signature'],
    ...(id ? { filters: { name: id } } : {}),
    orderBy: 'name',
    order: 'asc',
  })) as SignInRow[];

/** Over the values as stored, what is empty left out. */
function signatureOf(token: string, row: SignInRow): string {
  const signed: Record<string, unknown> = { v: 'sign-in-1' };
  for (const f of SIGNED_FIELDS) signed[f] = row[f] ?? undefined;
  return createHmac('sha256', token).update(canonical(signed)).digest('hex');
}

/** Whether today's key signed this row as it is now. */
export function signInVerifies(token: string, row: SignInRow): boolean {
  const { signature } = row;
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature))
    return false;
  return timingSafeEqual(
    Buffer.from(signatureOf(token, row), 'hex'),
    Buffer.from(signature, 'hex')
  );
}

/**
 * Signs the row as it is stored: the owner has just made or revoked it, in
 * this transaction. Without an approver key it stays unsigned, and then no
 * rule can name it.
 */
export async function signSignIn(fyo: Fyo, id: string): Promise<void> {
  let token: string;
  try {
    token = requireApproverToken(fyo);
  } catch (error) {
    if (
      error instanceof AgentToolError &&
      error.code === 'APPROVER_SURFACE_DISABLED'
    )
      return;
    throw error;
  }
  const [row] = await signInRows(fyo, id);
  const keyId = keyIdFor(token);
  const doc = await fyo.doc.getDoc(ModelNameEnum.ApproverCredential, id, {
    skipDocumentCache: true,
  });
  await doc.setMultiple({
    keyId,
    signature: signatureOf(token, { ...row, keyId }),
  });
  await doc.sync();
}
