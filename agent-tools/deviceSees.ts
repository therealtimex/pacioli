/**
 * Issue 394: what a person's device compares with what it saw the last time:
 * hashes, numbers and names, nothing that opens anything. The file and the
 * copies beside it could have been put back together; the device is somewhere
 * else. It reads only, and decides nothing.
 */
import type { Fyo } from 'fyo';
import { approvalRules } from './approvalRules';
import { keyIdFor, requireApproverToken } from './approvals';
import { sha256 } from './passkeyCheck';
import { readPasskeys } from './passkeys';
import type { DeviceSees } from './passkeyViewTypes';

export async function deviceSees(fyo: Fyo): Promise<DeviceSees> {
  const { id, links, code } = await readPasskeys(fyo);
  const rules = await approvalRules(fyo);
  return {
    record: id,
    links,
    code: code && {
      hash: sha256(code.publicKey).toString('hex'),
      endsAt: code.endsAt,
    },
    rules:
      rules.state === 'inForce'
        ? {
            state: 'inForce',
            version: rules.version,
            hash: rules.hash,
            before: rules.chain
              .map((v) => v.hash)
              .filter((hash) => hash !== rules.hash),
            asks: rules.rules.some((r) => !!r.passkey),
            setBy: rules.setBy,
            setAt: rules.setAt,
          }
        : { state: rules.state },
    keyId: keyIdFor(requireApproverToken(fyo)),
  };
}
