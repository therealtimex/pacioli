/**
 * #65 P2 (lead r121; plan-65 §2–§3): the till's rules for a cashier's
 * sign-in. The credential is P1's (`authorizeTill`); these are the rules a
 * till route or view applies with it.
 *
 * - **A cashier acts only in a session they opened** (its `cashierLogin` is
 *   their id). Another session, its writes, its view and its receipts: 403,
 *   `details.reason` TILL_SESSION_NOT_YOURS (the till's page code
 *   SESSION_NOT_YOURS).
 * - **The approver in a cashier's session** may close or discard (one left
 *   open, a revoked cashier's), never price, sell or return:
 *   TILL_SESSION_CASHIER_ONLY (SESSION_CASHIER_ONLY). So every sale and
 *   return in a cashier's session is that cashier's.
 * - **Who acted is the server's for a cashier** (`TillActor`): the body's
 *   openedBy / draftedBy / discardedBy / closedBy are ignored. The session
 *   records `cashierLogin` (open) and `closedByLogin` (close), the free
 *   text its fullName, and the till's call log `till:cashier:<id>`.
 * - The approver's own free text stays as before (owner-run tills).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { TillCredential } from '../approverHttp';
import { AgentToolError } from '../errors';

/** The cashier acting (null: the approver). */
export type TillActor = { login: string; fullName: string } | null;

export const actorOf = (cred: TillCredential): TillActor =>
  cred.kind === 'cashier'
    ? { login: cred.cashier.id, fullName: cred.cashier.fullName }
    : null;

/** A till write the approver may not make in a cashier's session. */
export type TillOp =
  | 'open'
  | 'price'
  | 'sale'
  | 'return'
  | 'discard'
  | 'close-preview'
  | 'close';
const CASHIER_ONLY: readonly TillOp[] = ['price', 'sale', 'return'];

/** The cashier sign-in that opened `session` (null: owner-run; undefined: no such session). */
export async function sessionLogin(
  fyo: Fyo,
  session: string
): Promise<string | null | undefined> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['cashierLogin'],
    filters: { name: session },
  })) as { cashierLogin?: unknown }[];
  if (!row) return undefined;
  return (row.cashierLogin as string) || null;
}

export const notYours = (session: string) =>
  new AgentToolError(
    'FORBIDDEN',
    `Till session ${session} was opened by another cashier: a cashier works only in a session they opened.`,
    { reason: 'TILL_SESSION_NOT_YOURS', session }
  );

/**
 * Whether `cred` may make `op` in `session`; throws the till's refusal. An
 * unknown session passes (the write answers SESSION_NOT_FOUND).
 */
export async function assertTillAccess(
  fyo: Fyo,
  cred: TillCredential,
  op: TillOp,
  session: string | null
): Promise<void> {
  if (op === 'open' || !session) return;
  const login = await sessionLogin(fyo, session);
  if (login === undefined) return;
  if (cred.kind === 'cashier') {
    if (login !== cred.cashier.id) throw notYours(session);
    return;
  }
  if (login && CASHIER_ONLY.includes(op))
    throw new AgentToolError(
      'FORBIDDEN',
      `Till session ${session} is a cashier's (${login}): only that cashier sells or takes returns in it. The approver may close it, or discard a sale in it.`,
      { reason: 'TILL_SESSION_CASHIER_ONLY', session, cashierLogin: login }
    );
}

/** A view of one session (or a receipt of its sale): a cashier's own only. */
export async function assertSessionVisible(
  fyo: Fyo,
  cred: TillCredential,
  session: string | null
): Promise<void> {
  if (cred.kind !== 'cashier' || !session) return;
  const login = await sessionLogin(fyo, session);
  if (login !== undefined && login !== cred.cashier.id) throw notYours(session);
}

/**
 * #65 P2 (lead r122b): what a cashier may return. Only a till sale: a
 * sales invoice with a `tillSession` (this company's: one company per
 * file) that isn't itself a return. Any till session's, not only theirs:
 * a customer brings a receipt to whoever is at the till.
 * - `posted`: posted and not cancelled, returnable;
 * - `own-unposted`: a sale of their own session not posted yet (the till's
 *   own words say to discard it instead);
 * - null: anything else (a non-till invoice, a draft or cancelled one, a
 *   return, an unknown name), answered as an unknown name, so a till
 *   sign-in learns nothing of the company's other sales.
 * The approver's rule is unchanged: any posted, uncancelled sales invoice.
 */
export async function cashierReturnSource(
  fyo: Fyo,
  login: string,
  invoice: string
): Promise<'posted' | 'own-unposted' | null> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['submitted', 'cancelled', 'tillSession', 'returnAgainst'],
    filters: { name: invoice },
  })) as Record<string, unknown>[];
  if (!row || !row.tillSession || row.returnAgainst) return null;
  if (Number(row.cancelled)) return null;
  if (Number(row.submitted)) return 'posted';
  return (await sessionLogin(fyo, String(row.tillSession))) === login
    ? 'own-unposted'
    : null;
}
