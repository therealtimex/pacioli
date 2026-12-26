/**
 * Issue 398: what the owner, the approver and the agent read about cashiers'
 * sign-ins that the owner's key hasn't signed. It informs: in this version
 * nothing here lets anybody in or keeps anybody out.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  CashierRevoke,
  CashierSigning,
  StoredCashier,
  cashierRows,
  cashierSigning,
  recordedCashierRevokes,
} from './cashierRow';
import { ownerKey } from './signInSignature';
import type { SessionSignIn } from './viewTypes';

export interface CashierState {
  id: string;
  fullName: string;
  madeAt: string | null;
  madeBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  /** Null without an approver key: nothing can be told then. */
  signing: CashierSigning | null;
  /** Their session that isn't posted yet. */
  openSession: string | null;
  /** It is closed, and only the owner has to do something: approve or post. */
  sessionWaits: boolean;
}

const text = (v: unknown) => (v ? String(v) : null);
/** As an ISO time; a damaged one as it stands, so that the page still opens. */
const isoOf = (v: unknown) => {
  if (!v) return null;
  const date = new Date(v as string);
  return Number.isNaN(date.getTime()) ? String(v) : date.toISOString();
};

/** Every cashier, oldest first: never a digest or a signature. */
export async function cashierStates(fyo: Fyo): Promise<CashierState[]> {
  const rows = await cashierRows(fyo);
  if (!rows.length) return [];
  const revokes = await recordedCashierRevokes(fyo);
  const sessions = await unpostedByCashier(fyo);
  const key = ownerKey(fyo);
  return rows.map((row) => {
    const id = String(row.name);
    return {
      id,
      fullName: String(row.fullName ?? ''),
      madeAt: isoOf(row.madeAt),
      madeBy: text(row.madeBy),
      ...revokeOf(row, revokes.get(id)),
      signing: key && cashierSigning(key, row),
      openSession: sessions.get(id)?.name ?? null,
      sessionWaits: sessions.get(id)?.waits ?? false,
    };
  });
}

/** The row's own revoke; else the one that the owner's acts record. */
function revokeOf(row: StoredCashier, recorded?: CashierRevoke) {
  if (row.revokedAt || !recorded)
    return {
      revokedAt: isoOf(row.revokedAt),
      revokedBy: text(row.revokedBy),
      revokeReason: text(row.revokeReason),
    };
  return {
    revokedAt: isoOf(recorded.at),
    revokedBy: recorded.by,
    revokeReason: recorded.reason,
  };
}

const isUnposted = (status: unknown) =>
  status !== 'posted' && status !== 'closed';

/** Rejected isn't one of them: its closing has to be counted again. */
const WAITS = ['closingRequested', 'approved'];

async function unpostedByCashier(
  fyo: Fyo
): Promise<Map<string, { name: string; waits: boolean }>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name', 'status', 'cashierLogin'],
    orderBy: 'openedAt',
    order: 'asc',
  })) as Record<string, unknown>[];
  return new Map(
    rows
      .filter((s) => s.cashierLogin && isUnposted(s.status))
      .map((s) => [
        String(s.cashierLogin),
        { name: String(s.name), waits: WAITS.includes(String(s.status)) },
      ])
  );
}

/** The live cashiers whose sign-in the owner should make new. */
export async function cashiersToMakeNew(
  fyo: Fyo
): Promise<{ id: string; fullName: string }[]> {
  return (await cashierStates(fyo))
    .filter((c) => !c.revokedAt && c.signing && c.signing !== 'signed')
    .map(({ id, fullName }) => ({ id, fullName }));
}

/** For a session that waits: worked out when read, in no signed content. */
export async function sessionSignIn(
  fyo: Fyo,
  session: Record<string, unknown>
): Promise<SessionSignIn | null> {
  const id = text(session.cashierLogin);
  if (!id || !isUnposted(session.status)) return null;
  const [row] = await cashierRows(fyo, id);
  const fullName = text(row?.fullName) ?? text(session.cashier);
  const as = (why: SessionSignIn['why']) => ({ cashier: id, fullName, why });
  if (!row) return as('unknown');
  const key = ownerKey(fyo);
  const signing = key && cashierSigning(key, row);
  if (signing === 'changed') return as('changed');
  const recorded = (await recordedCashierRevokes(fyo)).get(id)?.at;
  // The earliest: a time moved later in the row must not calm this down.
  const revoked = [row.revokedAt, recorded]
    .filter(Boolean)
    .map((at) => new Date(at as string).getTime());
  const opened = new Date(session.openedAt as string).getTime();
  // A time that can't be read counts as before.
  if (revoked.some((at) => !(at >= opened))) return as('revokedBefore');
  return signing && signing !== 'signed' ? as(signing) : null;
}

/** The same as a view has it: `openedWith`, or nothing. */
export async function openedWithOf(
  fyo: Fyo,
  session: string,
  stored?: Record<string, unknown>
): Promise<{ openedWith?: SessionSignIn }> {
  const [row] = stored
    ? [stored]
    : ((await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
        fields: ['cashier', 'cashierLogin', 'status', 'openedAt'],
        filters: { name: session },
      })) as Record<string, unknown>[]);
  const openedWith = row ? await sessionSignIn(fyo, row) : null;
  return openedWith ? { openedWith } : {};
}
