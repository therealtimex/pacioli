/**
 * Issue 398: a cashier's sign-in (TillCashier) as the company file has it,
 * and whether the owner's key signed it so, as #365 has it for approvers and
 * viewers (signInRow.ts).
 *
 * In this version an old sign-in, without a signature, still opens the till:
 * no version before this one signed them, so no owner could have made new
 * ones in time. The owner reads whose are old. Nothing signs an old row as it
 * stands, since nobody can tell whether it is still right.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { rowSignature, sameSignature } from './signInRow';

/** Before this day no version refuses an old sign-in. It only informs. */
export const OLD_CASHIERS_UNTIL = '2027-01-15';

const SIGNED_FIELDS = [
  'name',
  'fullName',
  'tokenDigest',
  'madeAt',
  'madeBy',
  'revokedAt',
  'revokedBy',
  'revokeReason',
  'keyId',
] as const;
export type StoredCashier = Record<
  typeof SIGNED_FIELDS[number] | 'signature',
  unknown
>;

/** Every cashier as it is stored, oldest first, or only the one with this id. */
export const cashierRows = async (fyo: Fyo, id?: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
    fields: [...SIGNED_FIELDS, 'signature'],
    ...(id ? { filters: { name: id } } : {}),
    orderBy: 'madeAt',
    order: 'asc',
  })) as StoredCashier[];

export const cashierSignatureOf = (token: string, row: StoredCashier) =>
  rowSignature(token, 'till-cashier-1', SIGNED_FIELDS, row);

/**
 * - `signed`: by today's key, as the row is now;
 * - `none`: no signature, as every sign-in from before this version;
 * - `earlierKey`: the row names another key than today's, so it can't be
 *   checked any more. A made-up row can say so too;
 * - `changed`: by today's key as the row says, and it doesn't fit.
 * Whoever changes a row can empty its signature as well: it reads as `none`.
 */
export type CashierSigning = 'signed' | 'none' | 'earlierKey' | 'changed';

export function cashierSigning(
  key: { token: string; id: string },
  row: StoredCashier
): CashierSigning {
  if (sameSignature(cashierSignatureOf(key.token, row), row.signature))
    return 'signed';
  if (!row.signature) return 'none';
  return row.keyId === key.id ? 'changed' : 'earlierKey';
}

export interface CashierRevoke {
  at: string;
  by: string | null;
  reason: string | null;
}

/**
 * Each cashier's revoke as the owner's acts have it, whatever the row says.
 * A made-up act can end a sign-in, but never bring one back. The first one
 * counts, so a later one can't move the time.
 */
export async function recordedCashierRevokes(
  fyo: Fyo
): Promise<Map<string, CashierRevoke>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail', 'created', 'approverId', 'reason'],
    filters: { action: 'cashier_revoke' },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  const out = new Map<string, CashierRevoke>();
  for (const { detail, created, approverId, reason } of acts) {
    const id = cashierIn(detail);
    if (id && !out.has(id))
      out.set(id, {
        at: String(created),
        by: approverId ? String(approverId) : null,
        reason: reason ? String(reason) : null,
      });
  }
  return out;
}

/**
 * The same person's sign-ins before `id`, which the owner made new one by one
 * (issue 398). For words only: it lets nobody into anything.
 */
export async function signInsBefore(
  fyo: Fyo,
  id: string
): Promise<Set<string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'cashier_create' },
  })) as { detail?: unknown }[];
  const replaced = new Map<string, string>();
  for (const { detail } of acts) {
    const [made, old] = [idIn(detail, 'cashier'), idIn(detail, 'replaces')];
    if (made && old) replaced.set(made, old);
  }
  const before = new Set<string>();
  for (
    let old = replaced.get(id);
    old && old !== id && !before.has(old);
    old = replaced.get(old)
  )
    before.add(old);
  return before;
}

const cashierIn = (detail: unknown) => idIn(detail, 'cashier');

function idIn(detail: unknown, field: 'cashier' | 'replaces'): string | null {
  try {
    const id = (JSON.parse(String(detail)) as Record<string, unknown>)[field];
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}
