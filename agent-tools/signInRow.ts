/**
 * A named approver's or viewer's sign-in as the company file has it, and
 * whether the owner's key signed it so (issues 359 and 365). Its own file,
 * as everything that lets a person in needs it and nothing else.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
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

/**
 * The owner's signature on a stored row, over the values as stored, what is
 * empty left out. `v` says what kind of row it is, so that the signature of
 * one kind (a cashier's, cashierRow.ts) never fits another.
 */
export function rowSignature(
  token: string,
  v: string,
  fields: readonly string[],
  row: Record<string, unknown>
): string {
  const signed: Record<string, unknown> = { v };
  for (const f of fields) signed[f] = row[f] ?? undefined;
  return createHmac('sha256', token).update(canonical(signed)).digest('hex');
}

/** Whether `signature`, as a row has it, is the one `expected`. */
export function sameSignature(expected: string, signature: unknown): boolean {
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature))
    return false;
  return timingSafeEqual(
    Buffer.from(expected, 'hex'),
    Buffer.from(signature, 'hex')
  );
}

export const signatureOf = (token: string, row: SignInRow): string =>
  rowSignature(token, 'sign-in-1', SIGNED_FIELDS, row);

/** Whether today's key signed this row as it is now. */
export const signInVerifies = (token: string, row: SignInRow): boolean =>
  sameSignature(signatureOf(token, row), row.signature);

/** The act with which Pacioli records that the approver key was replaced. */
export const KEY_REPLACED = 'approver_key_replaced';
/**
 * When Pacioli recorded that the key with this id was replaced, the last time;
 * null if it didn't.
 */
export async function keyReplacedAt(
  fyo: Fyo,
  keyId: unknown
): Promise<string | null> {
  if (typeof keyId !== 'string' || !keyId) return null;
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail', 'created'],
    filters: { action: KEY_REPLACED },
    orderBy: 'created',
    order: 'desc',
  })) as { detail: unknown; created: unknown }[];
  const act = acts.find((a) => inDetail(a.detail, 'from') === keyId);
  return act ? String(act.created) : null;
}

const REVOKE = 'credential_revoke';
/**
 * When each sign-in was revoked, as the owner's acts say it, whatever its row
 * says. A made-up act can end a sign-in, but never bring one back. The first
 * one counts, so a later one can't move the time.
 */
export async function recordedRevokes(fyo: Fyo): Promise<Map<string, string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail', 'created'],
    filters: { action: REVOKE },
    orderBy: 'created',
    order: 'asc',
  })) as { detail: unknown; created: unknown }[];
  const out = new Map<string, string>();
  for (const { detail, created } of acts) {
    const id = inDetail(detail, 'credential');
    if (id && !out.has(id)) out.set(id, String(created));
  }
  return out;
}

function inDetail(detail: unknown, field: string): string | null {
  try {
    const value = (JSON.parse(String(detail)) as Record<string, unknown>)[
      field
    ];
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}
