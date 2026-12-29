/**
 * Issue 360: the passkeys as the pages read them (agent-tools/passkeyState.ts,
 * server/routes/device.ts). No imports: the pages use these types too.
 */

export interface ApprovalAddress {
  /** `https://books.example`, as the browser says it. */
  origin: string | null;
  /** The passkeys' name: the host of it. */
  rpId: string | null;
  /** The web server's certificate, by its SHA-256 (`AB:CD:…`). */
  certificate: string | null;
  /** The one before, until the new one was used once. */
  oldCertificate: string | null;
  /** When the certificate was changed. */
  changedAt: string | null;
}

export interface PasskeyShown {
  /** `PK-…`. */
  name: string;
  /** As the browser knows it. */
  credentialId: string;
  deviceName: string;
  /** Whose sign-in: `owner`, or a named approver's (`APC-…`). */
  approverCredential: string;
  rpId: string;
  addedAt: string;
  addedWith: string;
  /** Kept by the phone's maker too, so it may be on more than one device. */
  backupEligible: boolean;
  revokedAt: string | null;
  /** Revoked by its row alone, or later there than signed. */
  halfRevoked: boolean;
  /** It approves now. */
  counts: boolean;
  /** The changes it confirmed, the newest first; twenty at most. */
  signed: { change: string; route: string; member: string; at: string }[];
  /**
   * Issue 414 U3.2b, for the owner only: the people it confirmed, who wait
   * again if it is revoked, with what they approved that isn't posted yet:
   * it lapses with the revoke (`approvals`, and their `documents`).
   */
  confirms?: {
    fullName: string;
    approvals: string[];
    documents: { schemaName: string; name: string }[];
    /**
     * 339177b3's H: another passkey confirms them as they are now, so they
     * don't wait again; what they approved lapses all the same.
     */
    staysIn?: boolean;
  }[];
}

export interface PasskeyState {
  address: ApprovalAddress;
  /** Whether a first passkey was ever registered here. */
  registered: boolean;
  /** What loosens the gate waits for a passkey now (`passkeyMode`). */
  asking: boolean;
  passkeys: PasskeyShown[];
  /** Until when the recovery code still registers one; null: no end set. */
  code: { endsAt: string | null } | null;
  /** The newest code's record was changed or taken out: none holds. */
  codeTaken: boolean;
  /** Of the last 30 days: put back from the copy, or signed out of turn. */
  events: {
    action: 'passkeys_put_back' | 'passkey_count_went_back';
    at: string;
    /** The passkey it was about, with its device. */
    deviceName: string | null;
  }[];
  /** Null: nothing is wrong. */
  damaged: {
    reason: string;
    words: string;
    /** What still tells of passkeys that are gone. */
    traces: { schemaName: string; name: string }[];
  } | null;
  /** If the chain forked: what each branch did, and who can keep one. */
  fork: {
    branches: {
      /** What the owner says stays (`kept`). */
      first: string;
      steps: {
        name: string;
        /** A recorded action; null: a passkey was added. */
        action: string | null;
        deviceName: string | null;
        at: string | null;
      }[];
    }[];
    /** The passkeys (`PK-…`) from before it: one of them signs which stays. */
    settledBy: string[];
  } | null;
  /** What the copy beside the company file has and the file lacks. */
  onlyInCopy: {
    links: number;
    since: string | null;
    canGoBack: boolean;
  } | null;
  /**
   * Somebody with the owner's key went on with this file as an older one, and
   * it still is: when, and as whom it is recorded. Null if a passkey of the
   * owner's counts in it.
   */
  wentOn: { at: string; by: string; reason: string } | null;
}

/**
 * Issue 394: what a device remembers of a company and compares the next time
 * (agent-tools/deviceSees.ts, ui/src/lib/deviceMemory.ts): hashes, numbers
 * and names; no key, code or amount.
 */
export interface DeviceSees {
  /** Which record of passkeys it is; null: none. */
  record: string | null;
  /** Its links by their hashes, the oldest first. */
  links: string[];
  /** The newest recovery code, by a hash of its public key. */
  code: { hash: string; endsAt: string | null } | null;
  rules:
    | { state: 'none' }
    | { state: 'unverified' }
    | {
        state: 'inForce';
        version: number;
        hash: string;
        /** The versions that it follows, by their hashes. */
        before: string[];
        /** Whether one of them asks for a passkey. */
        asks: boolean;
        setBy: string;
        setAt: string;
      };
  /** Which approver key signs here: its id, a hash. */
  keyId: string;
}

/** A change that waits for the passkey of whoever asked for it. */
export interface WaitingChangeView {
  change: string;
  proposedBy: string;
  route: string;
  member: string;
  reason: string;
  proposedAt: string;
  expiresAt: string;
}

/** `GET /api/approvals/passkeys`: that, on the main port, where nobody signs. */
export interface PasskeysPageView extends PasskeyState {
  changes: WaitingChangeView[];
  /** Another company open in this Pacioli has the same passkeys: a copy. */
  sameElsewhere: boolean;
  /** Null: the System admin hasn't turned it on. */
  listener: {
    host: string;
    /** Null: it isn't up. */
    port: number | null;
    problem: string | null;
    why: string | null;
    /** PEM, for the web server, which has to trust exactly this one. */
    certificate: string | null;
    fingerprint: string | null;
  } | null;
}

/** `GET /api/device`: that, for whoever signed in on this device. */
export interface DeviceState extends PasskeyState {
  /** Issue 376: a copy: passkeys are only revoked in it, for it alone. */
  passkeysInBooks: boolean;
  company: { id: string; name: string };
  who: { approverCredential: string; approverId: string };
  sees: DeviceSees;
  /** The owner only: new passkeys to let in. */
  waiting: {
    ceremony: string;
    deviceName: string;
    addedFor: string;
    approverId: string;
    /** The six digits that the other device shows. */
    check: string;
    backupEligible: boolean;
    until: string;
  }[];
  changes: WaitingChangeView[];
}
