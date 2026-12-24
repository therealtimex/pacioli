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
  /** Rules only: the head they follow, and the SHA-256 of all of the new. */
  prevHash?: string | null;
  payloadHash?: string;
};

/** The first passkey signs itself, the chain and the recovery code's key. */
export interface FirstPasskeyStatement extends Common {
  v: 'passkey-first-1';
  publicKey: string;
  algorithm: number;
  recoveryKey: string;
}

/** A passkey that counts adds another one; `newPasskey` is that one's id. */
export interface AddedPasskeyStatement extends Common {
  v: 'passkey-added-1';
  newPasskey: string;
  publicKey: string;
  algorithm: number;
  /** Whose the new one is: `owner`, or a named approver's sign-in. */
  addedFor: string;
}

/** A passkey that counts makes the next recovery code. */
export interface NewCodeStatement extends Common {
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
  chain: string;
  rpId: string;
  newPasskey: string;
  publicKey: string;
  algorithm: number;
  /** SHA-256 of what was asked of the new passkey's device. */
  registrationHash: string;
  at: string;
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
