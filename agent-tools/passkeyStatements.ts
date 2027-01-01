/**
 * Issue 360, part 1: what a person's passkey signs, one form for each act.
 * Nothing asks for them yet.
 *
 * Every statement can be built again from the company file, so it is never
 * believed because it is stored. `chain` is the random id that the company's
 * first passkey signed: unlike the company's own id (a folder's name) it
 * stays the same when the file moves to another computer. `company` is what
 * the device showed; it is compared while the person signs, and is only a
 * record afterwards.
 */
import type { ApprovalAction } from './approvals';

/** How long a person has, from seeing a statement to signing it. */
export const STATEMENT_MS = 2 * 60_000;

interface Common {
  chain: string;
  company: { id: string; name: string };
  /** The passkeys' name, a domain. */
  rpId: string;
  /** Whose passkey, and which. */
  approverCredential: string;
  passkey: string;
  issuedAt: string;
  expiresAt: string;
}

/** What is approved: one document as it was asked for, or a whole batch. */
type Approved =
  | { action: ApprovalAction; contentHash: string; posting: string }
  | { action: 'submit'; batchHash: string };

export type DecisionStatement = Common & {
  v: 'passkey-decision-1';
  approval: string;
  decision: 'approve';
  reason: string;
  rulesVersion: number | null;
  rulesHash: string | null;
  /** Issue 414: the browser (SIB-…) it was approved in, only if there is one. */
  approverDevice?: string;
} & Approved;

/** A cancel and a confirm store no posting, by design; a submit has to. */
export const NO_POSTING = 'none';
export function postingSigned(
  action: ApprovalAction,
  postingHash: string | null
): string | null {
  return action === 'submit' ? postingHash : NO_POSTING;
}

/**
 * Whether every document of a batch has the posting it was asked for with.
 * Only then does the batch's hash say what each of them posts: one without
 * is hashed as "none", and nothing compares what it posts.
 */
export const allPostingsStored = (items: { posting?: unknown }[]) =>
  items.length > 0 && items.every((i) => Array.isArray(i.posting));

export type ChangeStatement = Common & {
  v: 'passkey-change-1';
  /** The proposal, the owner's route and what it changes. */
  change: string;
  route: string;
  member: string;
  old: unknown;
  new: unknown;
  reason: string;
  proposedBy: string;
  /** What it records, each with before and after; null: it wasn't tried. */
  does?: { action: string; detail: Record<string, unknown> }[] | null;
  /** Rules only: the head they follow, and the SHA-256 of all of the new. */
  prevHash?: string | null;
  payloadHash?: string;
  /**
   * Issue 414 U3.2b (core-dev's D4): a request that hands out a passphrase or
   * a long key: the SHA-256 (hex) of what the company file will keep of it,
   * made when the device was asked. Never the secret itself.
   */
  secret?: string;
};

/** Issue 268: an approval taken back; what is said of each document too. */
export type WithdrawalStatement = Common & {
  v: 'passkey-withdrawal-1';
  approval: string;
  decision: 'withdraw';
  /** What the approval would have done with them. */
  action: ApprovalAction;
  documents: {
    schemaName: string;
    name: string;
    money?: 'notSent' | 'sentOther' | 'unknown';
    then: 'wait' | 'change';
  }[];
  reason: string;
  approverDevice?: string;
};

/** Issue 268: what is said later of the money of a withdrawn payment. */
export type MoneyLaterStatement = Common & {
  v: 'passkey-withdrawal-money-1';
  approval: string;
  decision: 'money';
  withdrawal: string;
  document: { schemaName: string; name: string };
  money: 'notSent' | 'sent' | 'sentOther';
  on?: string;
  payments?: { schemaName: string; name: string }[];
  approverDevice?: string;
};

/**
 * What changes who can sign is a link of one chain: `follows` is the SHA-256
 * (hex) of the statement of the link before it. So the order is signed too,
 * and rests neither on times nor on the numbers of rows.
 */
interface Link extends Common {
  follows: string;
}

/**
 * The first passkey signs itself, the chain and the recovery code's key. It
 * follows nothing, or the NextChainStatement that named it.
 */
export interface FirstPasskeyStatement extends Common {
  v: 'passkey-first-1';
  follows: string | null;
  publicKey: string;
  algorithm: number;
  recoveryKey: string;
  /**
   * The version of the approval rules in force then, or null. It and those
   * below it are from before the passkeys; any other one needs the owner's
   * passkey (`unsignedByOwner`). Nothing else in the file could say so: who
   * writes there writes the times and the numbers too.
   */
  rules: { version: number; hash: string } | null;
}

/** A passkey that counts adds another one; `newPasskey` is that one's id. */
export interface AddedPasskeyStatement extends Link {
  v: 'passkey-added-1';
  newPasskey: string;
  publicKey: string;
  algorithm: number;
  /** Whose the new one is: `owner`, or a named approver's sign-in. */
  addedFor: string;
}

/**
 * A passkey that counts ends its chain in this company file and names the
 * first passkey of the next one: for a copy that is used as a company of its
 * own. The new passkey signs a FirstPasskeyStatement too, as every first one.
 */
export interface NextChainStatement extends Link {
  v: 'passkey-chain-1';
  nextChain: string;
  newPasskey: string;
  publicKey: string;
  algorithm: number;
  /** Issue 414 U3.2b: what lapses with it, as for a revoke. */
  lapses?: string[];
}

/** An owner's passkey that counts ends another one, or itself. */
export interface RevokedPasskeyStatement extends Link {
  v: 'passkey-revoked-1';
  revoked: string;
  /**
   * Issue 414 U3.2b: the approvals that lapse with it (peopleLapse.ts), as the
   * device was shown them. Another list when it is made: refused.
   */
  lapses?: string[];
}

/**
 * Two links follow the same one, and a passkey from before them says which
 * branch stays. It follows the last link of that branch.
 */
export interface SettledForkStatement extends Link {
  v: 'passkey-fork-settled-1';
  /** The link that the branches follow. */
  forkAt: string;
  /** The first link of the branch that stays, and of each other one. */
  kept: string;
  setAside: string[];
}

/** A passkey that counts makes the next recovery code. */
export interface NewCodeStatement extends Link {
  v: 'recovery-code-1';
  recoveryKey: string;
  /** The code before it, and when it stopped working. */
  endedKey: string;
  endedAt: string;
}

/**
 * Signed with the code itself (recoveryCode.ts), not by a passkey: the one
 * thing that a code can do.
 */
export interface RecoveredPasskeyStatement {
  v: 'passkey-recovered-1';
  follows: string;
  /** The public key of the code that signs this. */
  recoveryKey: string;
  chain: string;
  rpId: string;
  newPasskey: string;
  publicKey: string;
  algorithm: number;
  /** SHA-256 of what was asked of the new passkey's device. */
  registrationHash: string;
  at: string;
}

/**
 * What a new passkey's device is asked when it makes the key. It lets nobody
 * in; the statement after it does, or the code's own signature.
 */
export interface RegistrationStatement
  extends Omit<Common, 'approverCredential' | 'passkey'> {
  v: 'passkey-registration-1';
  addedFor: string;
  deviceName: string;
}

/** Until when a statement made now can be signed. */
export const statementTimes = (now: Date) => ({
  issuedAt: now.toISOString(),
  expiresAt: new Date(now.getTime() + STATEMENT_MS).toISOString(),
});

/** Whether `at` is in the statement's time: the decision's, not the posting's. */
export function signedInTime(
  { issuedAt, expiresAt }: Pick<Common, 'issuedAt' | 'expiresAt'>,
  at: string
): boolean {
  const [from, to, then] = [issuedAt, expiresAt, at].map(Date.parse);
  return from <= then && then <= to && to - from === STATEMENT_MS;
}
