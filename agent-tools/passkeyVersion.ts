/**
 * Issue 360, part 5: whether a version of the approval rules may follow the
 * one before it. Where that one asks for a passkey anywhere, only the owner's
 * passkey changes the rules: the approver key signs every version, and
 * whoever can read it could otherwise take the rule away.
 *
 * As a decision (passkeyDecision.ts), the statement is built again from the
 * version's row and has to be the stored one, letter by letter. It names the
 * version before by its hash, and by `payloadHash` everything that this one
 * says, so a column that is added later is covered too.
 *
 * One kind needs no passkey: a revoke, exactly as `recordRevoke` writes it. A
 * rule is met only by people who aren't revoked, so it only refuses more, and
 * a lost sign-in never waits for a device.
 */
import { OWNER } from './approvalRuleShape';
import { checkStoredAssertion } from './passkeyCheck';
import { PasskeyChain, usable, usableThen } from './passkeyChain';
import type { PasskeyColumns } from './passkeyDecision';
import { ChangeStatement, signedInTime } from './passkeyStatements';
import type { ApprovalRule } from './ruleViewTypes';
import { canonical } from './store';

/** The rules, as a change names what it changes. */
export const RULES_MEMBER = 'rules';

/** What a version's row says, each as it is stored. */
export interface VersionToCheck extends PasskeyColumns {
  version: unknown;
  rules: unknown;
  people: unknown;
  prevHash: unknown;
  cause: unknown;
  reason: unknown;
  took: unknown;
  setAside: unknown;
  setAt: unknown;
}

/** What the owner's device shows and signs of the next version. */
export interface VersionToSign {
  old: ApprovalRule[] | null;
  new: ApprovalRule[];
  reason: string;
  prevHash: string | null;
  payloadHash: string;
}

const listIn = (json: unknown): Record<string, unknown>[] | null => {
  try {
    const v = JSON.parse(String(json ?? '[]')) as unknown;
    return Array.isArray(v) ? (v as Record<string, unknown>[]) : null;
  } catch {
    return null;
  }
};

/** Also when this Pacioli can't read the rest of it. */
export const asksForPasskey = (v: Pick<VersionToCheck, 'rules'>): boolean =>
  listIn(v.rules)?.some((r) => !!r?.passkey) ?? true;

export const namesPasskey = (v: PasskeyColumns) =>
  !!(v.passkey || v.passkeyStatement || v.passkeyAssertion);

/** Whether `v` only revokes one person's sign-in, and says nothing else. */
export function isPlainRevoke(v: VersionToCheck, before: VersionToCheck) {
  if (
    v.cause !== 'revoke' ||
    (v.took ?? null) !== null ||
    namesPasskey(v) ||
    v.version !== Number(before.version) + 1 ||
    v.rules !== before.rules ||
    (v.setAside ?? null) !== (before.setAside ?? null)
  )
    return false;
  const [had, has] = [listIn(before.people), listIn(v.people)];
  if (!had || !has || had.length !== has.length) return false;
  const changed = has.filter((p, i) => canonical(p) !== canonical(had[i]));
  if (changed.length !== 1) return false;
  const { revokedAt, ...person } = changed[0];
  return (
    typeof revokedAt === 'string' &&
    canonical(person) === canonical(had[has.indexOf(changed[0])])
  );
}

/** Whether the owner's passkey signed exactly this version after `before`. */
export function signedByOwner(
  chain: PasskeyChain,
  v: VersionToCheck,
  before: Pick<VersionToCheck, 'rules'> | null,
  payloadHash: string
): boolean {
  const { passkey, passkeyStatement, passkeyAssertion } = v;
  const setAt = String(v.setAt);
  if (!passkey || !passkeyStatement || !passkeyAssertion) return false;
  let said: ChangeStatement;
  let assertion: unknown;
  let statement: ChangeStatement;
  try {
    said = JSON.parse(passkeyStatement) as ChangeStatement;
    assertion = JSON.parse(passkeyAssertion);
    statement = {
      v: 'passkey-change-1',
      chain: said.chain,
      company: said.company,
      rpId: said.rpId,
      approverCredential: OWNER,
      passkey,
      issuedAt: setAt,
      expiresAt: said.expiresAt,
      change: said.change,
      route: said.route,
      member: RULES_MEMBER,
      old: before && JSON.parse(String(before.rules)),
      new: JSON.parse(String(v.rules)),
      reason: String(v.reason),
      proposedBy: said.proposedBy,
      prevHash: v.prevHash as string | null,
      payloadHash,
    };
    if (canonical(statement) !== passkeyStatement) return false;
  } catch {
    return false;
  }
  return ownerSigned(chain, statement, assertion, setAt, true);
}

/**
 * What a version of the rules and a person's confirm (issue 414 U3.2b) both
 * check once their statement is built again (core-dev D1): the owner's
 * passkey, its chain and name, the time, and the assertion. `then`: it stands
 * for good, so a passkey of a chain before this one counts until this one
 * started. Else, as a decision that isn't posted yet (core-dev D2): usable at
 * `at`, and never revoked since, for "signed before the revoke" can't be told.
 */
export function ownerSigned(
  chain: PasskeyChain,
  statement: ChangeStatement,
  assertion: unknown,
  at: string,
  then: boolean
): boolean {
  const key = (then ? usableThen : usable)(chain, statement.passkey, at);
  return (
    !!key &&
    key.approverCredential === OWNER &&
    key.chain === statement.chain &&
    key.rpId === statement.rpId &&
    (then || !key.revokedAt) &&
    signedInTime(statement, at) &&
    checkStoredAssertion(assertion, { key, statement, rpId: key.rpId }).ok
  );
}
