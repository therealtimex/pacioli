/**
 * Issue 414 U3.2b: with passkeys on, an approver who signs in with a password
 * counts only once the owner's passkey stands behind them as they are now.
 *
 * The proof is a change the owner's device confirmed (core-dev D1): its row
 * keeps the passkey's statement, and the statement holds `does`, every act
 * that the route recorded, as it was tried before the device signed and
 * checked again when it was made (passkeyChanges.ts). One kind of act
 * confirms (core-dev D3): `people_confirmed`, whose `people` are the persons'
 * values at that moment. Any confirmed change that verifies counts.
 *
 * It is checked as a decision that isn't posted yet (core-dev D2): the
 * passkey has to be usable when it signed and never revoked since. So after a
 * revoke, everybody it confirmed waits again.
 *
 * ApproverChange is one of the tables that a what-if copy leaves out: there,
 * everybody waits. Nobody signs in to a what-if copy.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { OWNER } from './approvalRuleShape';
import type { PasskeyChain } from './passkeyChain';
import { readPasskeys } from './passkeys';
import { ownerSigned } from './passkeyVersion';
import type { ChangeStatement } from './passkeyStatements';
import { canonical } from './store';

/** As signInUsers.ts keeps a digest's digest (hex): this file is read by it. */
const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/** The act that confirms, and the change route that records it alone. */
export const PEOPLE_CONFIRMED = 'people_confirmed';
export const confirmRoute = (signIn: string) =>
  `POST /api/users/${signIn}/passkey-confirm`;

/** One person as the owner's passkey confirmed them. */
export interface ConfirmedPerson {
  /** The account's row: a new passphrase makes another. */
  user: string;
  signIn: string;
  kind: string;
  fullName: string;
  /** SHA-256 of the password's digest, as `user_confirm` keeps it. */
  secret: string;
  /** The company key's: a copy under another key confirms nobody. */
  keyId: string;
}

/** What binds a confirm to an account as it is now. */
export const personKey = (p: {
  user: unknown;
  signIn: unknown;
  secret: unknown;
  keyId: unknown;
}) => [p.user, p.signIn, p.secret, p.keyId].map(String).join('\n');

/** The same from the account's row. */
export const accountKey = (row: {
  name: unknown;
  signIn: unknown;
  secretHash: unknown;
  keyId: unknown;
}) =>
  personKey({
    user: row.name,
    signIn: row.signIn,
    secret: sha256(String(row.secretHash)),
    keyId: row.keyId,
  });

interface ChangeRowSigned {
  name: string;
  route: string;
  new: string;
  status: string;
  passkey: string | null;
  passkeyStatement: string | null;
  passkeyAssertion: string | null;
}

function peopleOf(statement: ChangeStatement): ConfirmedPerson[] {
  const out: ConfirmedPerson[] = [];
  for (const act of statement.does ?? [])
    if (act?.action === PEOPLE_CONFIRMED) {
      const people = (act.detail as { people?: unknown }).people;
      if (Array.isArray(people))
        for (const p of people as ConfirmedPerson[])
          if (p && typeof p === 'object' && p.user && p.signIn && p.secret)
            out.push(p);
    }
  return out;
}

/** The changes whose confirmation was recorded to the end (passkey_change). */
async function finished(fyo: Fyo): Promise<Set<string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'passkey_change' },
  })) as { detail: unknown }[];
  const out = new Set<string>();
  for (const a of acts)
    try {
      const change = (JSON.parse(String(a.detail)) as { change?: unknown })
        .change;
      if (typeof change === 'string') out.add(change);
    } catch {
      // Not one of ours.
    }
  return out;
}

/**
 * Who the owner's passkey confirmed, as `personKey`s, with each one's kind.
 * Read through `lastRead` by its callers: again after every write. A row
 * whose statement isn't exactly what its own columns say, or whose passkey
 * isn't the owner's, usable then and not revoked, confirms nobody. Nor does
 * one whose confirmation wasn't recorded to the end: while it is being
 * confirmed, its row says so already, and the request it runs again would
 * find itself done.
 */
export async function confirmedByPasskey(
  fyo: Fyo
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const { person } of await confirmations(fyo))
    out.set(personKey(person), String(person.kind));
  return out;
}

/**
 * Each person the owner's passkey confirmed, with that passkey (its
 * credential id, as the statement names it):
 * revoked, it confirms them no more (core-dev D2), so the revoke names them
 * first. The same checks as `confirmedByPasskey`.
 */
/**
 * The chain as signed actions have it: a fork and a row's revoke aside.
 * core-dev's S4s: any other trouble (OTHER_SETTINGS, REVOKE_DAMAGED) still
 * leaves nobody confirmed; `link()` refuses such a chain, so nothing is
 * settled there and nothing has to lapse. And a passkey added after a fork
 * point counts neither before nor after its settle: those it confirmed wait
 * rather than lapse, and post nothing without a usable passkey's confirmation.
 */
function looseChain(read: PasskeyChain): PasskeyChain {
  const signed = read.signedRevokes;
  if (!signed) return read;
  return {
    ...read,
    broken: read.broken.filter((b) => b !== 'FORK'),
    passkeys: new Map(
      [...read.passkeys].map(([id, p]) => [
        id,
        { ...p, revokedAt: signed.get(id) ?? null },
      ])
    ),
  };
}

export async function confirmations(
  fyo: Fyo,
  /**
   * Issue 414 U3.2b (the Lead's one rule, core-dev's K3, 339177b3's F): who
   * was confirmed, by the signed confirm rows of every passkey that no signed
   * action took away: also at a fork, and with a revoke in its row alone.
   * Only for what lapses; deciding takes a passkey usable now.
   */
  loose = false,
  /** The chain as read already; a spec gives one at a fork (core-dev's K3). */
  given?: PasskeyChain
): Promise<{ person: ConfirmedPerson; passkey: string }[]> {
  const out: { person: ConfirmedPerson; passkey: string }[] = [];
  const rows = (await fyo.db.getAllRaw('ApproverChange', {
    fields: [
      'name',
      'route',
      'new',
      'status',
      'passkey',
      'passkeyStatement',
      'passkeyAssertion',
    ],
    filters: { status: 'confirmed' },
  })) as unknown as ChangeRowSigned[];
  if (!rows.length) return out;
  const read = given ?? (await readPasskeys(fyo));
  const chain = loose ? looseChain(read) : read;
  const done = await finished(fyo);
  for (const row of rows) {
    if (!done.has(row.name)) continue;
    if (!row.passkeyStatement || !row.passkeyAssertion) continue;
    let statement: ChangeStatement;
    let assertion: unknown;
    try {
      statement = JSON.parse(row.passkeyStatement) as ChangeStatement;
      assertion = JSON.parse(row.passkeyAssertion);
    } catch {
      continue;
    }
    const people = peopleOf(statement);
    if (!people.length) continue;
    // Built from the row itself: another row's statement beside it, or one
    // whose request was changed, is no longer its own.
    if (
      canonical(statement) !== row.passkeyStatement ||
      statement.v !== 'passkey-change-1' ||
      statement.change !== row.name ||
      statement.route !== row.route ||
      canonical(statement.new) !== row.new ||
      statement.passkey !== row.passkey ||
      statement.approverCredential !== OWNER
    )
      continue;
    if (!ownerSigned(chain, statement, assertion, statement.issuedAt, false))
      continue;
    for (const person of people)
      out.push({ person, passkey: statement.passkey });
  }
  return out;
}
