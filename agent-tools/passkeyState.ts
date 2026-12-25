/**
 * Issue 360: what the pages show of a company's passkeys: which there are,
 * which count, and what is wrong with them. It reads only, and says nothing
 * that opens anything: a public key and a name are no secret.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { ApprovalAddress, approvalAddress } from './approvalAddress';
import { usable } from './passkeyChain';
import { lackedLinks, passkeyRepair } from './passkeyCopy';
import { damagedWords, damageOf, readPasskeys } from './passkeys';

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
}

export interface PasskeyState {
  address: ApprovalAddress;
  /** Whether a first passkey was ever registered here. */
  registered: boolean;
  passkeys: PasskeyShown[];
  /** Until when the recovery code still registers one; null: no end set. */
  code: { endsAt: string | null } | null;
  /** Null: nothing is wrong. */
  damaged: {
    reason: string;
    words: string;
    /** What still tells of passkeys that are gone. */
    traces: { schemaName: string; name: string }[];
  } | null;
  /** Which branch to keep, if the chain forked. */
  fork: { first: string; head: string }[] | null;
  /** What the copy beside the company file has and the file lacks. */
  onlyInCopy: {
    links: number;
    since: string | null;
    canGoBack: boolean;
  } | null;
}

export async function passkeyState(
  fyo: Fyo,
  now = new Date()
): Promise<PasskeyState> {
  const chain = await readPasskeys(fyo);
  const { damaged, traces } = await damageOf(fyo, chain);
  const labels = new Map(
    (
      await fyo.db.getAllRaw(ModelNameEnum.ApproverPasskey, {
        fields: ['name', 'deviceName', 'backupEligible'],
      })
    ).map((r) => [String(r.name), r])
  );
  const lacked = await lackedLinks(fyo);
  const at = now.toISOString();
  return {
    address: await approvalAddress(fyo),
    registered: chain.id !== null,
    passkeys: [...chain.passkeys.values()]
      .map((p) => ({
        name: p.name,
        credentialId: p.credentialId,
        deviceName: String(labels.get(p.name)?.deviceName ?? ''),
        approverCredential: p.approverCredential,
        rpId: p.rpId,
        addedAt: p.addedAt,
        addedWith: p.addedWith,
        backupEligible: !!labels.get(p.name)?.backupEligible,
        revokedAt: p.revokedAt ?? null,
        halfRevoked: chain.halfRevoked.includes(p.name),
        counts: !chain.broken.length && !!usable(chain, p.credentialId, at),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
    code: chain.code && !chain.codeTaken ? { endsAt: chain.code.endsAt } : null,
    damaged: damaged
      ? { reason: damaged, words: damagedWords(damaged), traces }
      : null,
    fork: chain.fork?.branches ?? null,
    onlyInCopy: lacked && {
      links: lacked.links.length,
      since: lacked.since,
      canGoBack: (await passkeyRepair(fyo)).chain !== null,
    },
  };
}
