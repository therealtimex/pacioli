/**
 * Issue 359: the approval rules as the owner's pages read them
 * (GET /api/approvals/rules, server/routes/approvalRules.ts). No imports: the
 * pages use these types too.
 */

export type RuleAction = 'submit' | 'cancel' | 'confirm';

export interface RuleKind {
  /** A document type, or `any`. */
  schemaName: string;
  action: RuleAction;
  /** Payments only: money in (`receive`) or out (`pay`); absent for both. */
  paymentType?: 'pay' | 'receive';
  /**
   * Issue 375: invoices only, and only `true`: a credit note to a customer
   * or a debit note from a supplier. Absent: invoices and notes alike.
   */
  isReturn?: true;
}

export interface ApprovalRule {
  /** R1, R2, …: what a refusal and the page call it. */
  id: string;
  kinds: RuleKind[];
  /** Applies above this, in the company's currency; null: to any amount. */
  above: string | null;
  /** `owner`, and named approvers' ids. One of them has to decide. */
  approvers: string[];
  /** Adds up a party's documents within so many days; 0: each by itself. */
  together: number;
  /** Issue 360: only on the approver's own device, with their passkey. */
  passkey?: true;
  /** And that passkey must not be one that can be copied to other devices. */
  deviceBound?: true;
}

/**
 * Why the rules can't be trusted:
 * - `changed`: a version is missing, doubled, altered, or not signed with
 *   today's key although something later or earlier is;
 * - `cannot_check`: today's key verifies nothing that belongs to the rules.
 *   The key was replaced, or somebody else wrote them: Pacioli can't tell;
 * - `older`: the versions are whole, but something names one that the file
 *   doesn't have, or Pacioli last ran with one (the copy beside the file);
 * - `copy_unreadable`: the versions are whole, but that copy can't be read;
 * - `passkeys_damaged`: the owner's passkey signed them, and the passkeys can't
 *   be trusted (issue 360). Those are put right first, on their own page;
 * - `before_passkeys`: the copy of the passkeys beside the file shows some that
 *   the file lacks, so the file is probably older (issue 360). The owner may go
 *   on with it as it is, with its own rules or none (`way`: `goOn`);
 * - `unknown_rule`: the head is whole, but this version of Pacioli doesn't
 *   know all it asks for.
 */
export type UnverifiedWhy =
  | 'changed'
  | 'cannot_check'
  | 'older'
  | 'copy_unreadable'
  | 'passkeys_damaged'
  | 'before_passkeys'
  | 'unknown_rule';

/**
 * What the owner can do about it: `choose` which rules apply, `passkey`: the
 * same, with their passkey; `goOn` with an older file without rules;
 * `update` Pacioli; put the `passkeys` right. `newestFile`: this company has
 * passkeys and this file none, so nobody can confirm anything in it.
 */
export type WayOn =
  | 'choose'
  | 'passkey'
  | 'goOn'
  | 'update'
  | 'passkeys'
  | 'newestFile';

/**
 * `set`: saved in the ordinary way; `revoke`: a person's sign-in was revoked,
 * the rules are as before; else why the owner had to confirm.
 */
export type VersionCause = 'set' | 'revoke' | UnverifiedWhy;

/** A version is always meant by its number and its hash. */
export interface VersionRef {
  version: number;
  hash: string;
}
/** Where a confirmed version's rules came from. */
export type Took =
  | { from: 'file' | 'copy'; version: number; hash: string }
  | {
      from: 'typed';
    };

/**
 * A named approver's sign-in against what the version signed: the `same`;
 * `changed` (another name or token under this id); `revoked`, by the version
 * or the sign-in; or it is `gone`. `ends`: the owner's confirmation ends it.
 */
export type SignInState = 'same' | 'changed' | 'revoked' | 'gone' | 'ends';

export interface NamedPerson {
  id: string;
  name: string;
  signIn: SignInState;
  /**
   * Whether today's key signed the sign-in as it is now. Not with a key
   * replaced since, nor from before sign-ins were signed: then nothing can
   * tell whether a revoke of it was taken out.
   */
  checked: boolean;
  revokedAt: string | null;
}

/** A version the owner may confirm. */
export interface OfferedVersion extends VersionRef {
  /** The company file, or the copy that Pacioli last ran with. */
  from: 'file' | 'copy';
  rules: ApprovalRule[];
  /** Whom it names, and whether their sign-in is still that one. */
  people: NamedPerson[];
  /** Who it says set it, and when: checked only if `checked`. */
  setBy: string;
  setAt: string;
  /** Signed with today's key. */
  checked: boolean;
}

/** A decision of an older Pacioli, which didn't know of the rules. */
export interface ApprovedWithoutRules {
  kind: 'approval' | 'batch';
  id: string;
  /** The document; null for a batch. */
  schemaName: string | null;
  name: string | null;
  approverId: string;
  decidedAt: string;
  /** Its signature says so; if not, only that no version is named. */
  checked: boolean;
}

/** One version for the owner's history. */
export interface RulesHistoryEntry {
  version: number | null;
  hash: string;
  rules: ApprovalRule[] | null;
  people: { id: string; name: string }[];
  setBy: string;
  setAt: string;
  cause: string;
  reason: string;
  took: Took | null;
  /**
   * `checked`: vouched for by the rules in force, or, without any, signed
   * with today's key. `unchecked`: it couldn't be checked, at the latest when
   * the owner confirmed the rules (`confirmedAt`). `setAside`: that
   * confirmation put it aside.
   */
  standing: 'checked' | 'unchecked' | 'setAside';
  confirmedAt: string | null;
}

/** Somebody with an approver's sign-in that isn't revoked. */
export interface MayBeNamed {
  id: string;
  name: string;
  /**
   * Null: a rule can name them. `changed`: not the sign-in the rules know
   * under this id; `unchecked`: not signed with today's approver key. Then
   * they need a new sign-in first.
   */
  not: 'changed' | 'unchecked' | null;
}

export interface RulesInForceView extends VersionRef {
  rules: ApprovalRule[];
  setBy: string;
  setAt: string;
  cause: VersionCause;
  confirmedHere: boolean;
  /** Whom the rules know, whether a rule still names them or not. */
  people: NamedPerson[];
}

/** What the owner chooses from when the rules can't be trusted. */
export interface RulesToConfirmView {
  why: UnverifiedWhy;
  way: WayOn;
  /** `before_passkeys`: when the first that the file lacks was made. */
  passkeysSince: string | null;
  missing: { version: number; known: boolean } | null;
  lastRan: (VersionRef & { setBy: string; setAt: string }) | null;
  offered: OfferedVersion[];
  more: number;
  /**
   * What the company file has and isn't offered: no rules at all, or versions
   * that today's key didn't sign.
   */
  file: 'none' | 'unsigned' | null;
  /** The sign-ins that the confirmation revokes, whatever is chosen. */
  endsSignIns: { id: string; name: string }[];
  /**
   * `before_passkeys`: revoked after this backup, as the newer rules' copy
   * says under today's key. Going on revokes them again, at that time.
   */
  endsAgain: { id: string; name: string; at: string }[];
  /** Those of the file's own rules that nobody can meet after that, by id. */
  cannotBeMet: string[];
  /** How many approvals by revoked sign-ins, not yet posted, lapse with it. */
  lapses: number;
  seen: string;
}

/** GET /api/approvals/rules. */
export interface RulesPageView {
  state: 'none' | 'inForce' | 'unverified';
  inForce: RulesInForceView | null;
  toConfirm: RulesToConfirmView | null;
  mayBeNamed: MayBeNamed[];
  ownerName: string | null;
  history: RulesHistoryEntry[];
  /** Approved by a Pacioli from before the rules, since there are some. */
  withoutRules: { decisions: ApprovedWithoutRules[]; more: number };
  currency: string;
  /** Whether the company sells at a till, whose sessions can't be split. */
  hasTill: boolean;
  /**
   * Issue 375: what this version counts that the rules in force didn't when
   * they were saved, until the owner saves them again; null: nothing to tell.
   */
  newlyCovered?: NewlyCovered | null;
  /** Issue 375: the accounts typed Bank or Cash, which the rules on payments read. */
  moneyAccounts?: string[];
  /**
   * Issue 360: why the owner can't change the rules here at all. It takes
   * their passkey, and none counts: `older_file`, they went on with a file
   * from before it; `no_passkey`, otherwise.
   */
  noChange: 'older_file' | 'no_passkey' | null;
}

/** Issue 375: the owner is told once what the rules count since this version. */
export interface NewlyCovered {
  since: string;
  words: string;
  /** Approved before, not posted, and now needing somebody else. */
  waiting: { requests: StoppedRequest[]; more: number };
}

/** A request the new rules would stop. */
export interface StoppedRequest {
  kind: 'approval' | 'batch';
  id: string;
  /** The document; of a batch the first it stops at. */
  schemaName: string;
  name: string;
}

/** POST /api/approvals/rules/preview: what saving would do; nothing is kept. */
export interface RulesPreview {
  /** As they would be kept. */
  rules: ApprovalRule[];
  /** False: these are the rules in force already. */
  changed: boolean;
  /** Approved and not posted, and then no longer enough. */
  wouldBlock: { requests: StoppedRequest[]; more: number };
  /** Waiting, and then nobody could approve them. */
  forNobody: { requests: StoppedRequest[]; more: number };
  /** Rules that can all apply to one document, with nobody in every list. */
  nobodyInAll: { schemaName: string; action: RuleAction; rules: string[] }[];
  /** The same over what a till session holds; null without a till. */
  tillNobodyInAll: string[] | null;
  /** What was asked for lately, had these rules applied then. */
  lookBack: {
    days: number;
    /** How many documents were looked at. */
    looked: number;
    /** There were more: only the latest were looked at. */
    cut: boolean;
    /** Documents that at least one rule would have applied to. */
    documents: number;
    byRule: { rule: string; documents: number; onlyTogether: number }[];
  };
}
