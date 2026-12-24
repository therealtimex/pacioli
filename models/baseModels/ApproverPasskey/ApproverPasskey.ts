/**
 * Issue 360: the tables of the passkeys. A passkey, a proposed change and a
 * challenge are written once. Afterwards only what is named here can change,
 * so a row can't be turned into another person's or another key's.
 *
 * As with the other guards this holds for writes through `fyo.db`. Whoever
 * writes the file itself is met by the proofs in the rows: each passkey is
 * signed by one before it (agent-tools/passkeyStatements.ts).
 */
import { Doc } from 'fyo/model/doc';
import { ControlRecordImmutableError } from '../ControlFindingAnswer/ControlFindingAnswer';

/** What an update may name beside the row, and what fyo sets itself. */
const ALWAYS = ['name', 'modified', 'modifiedBy'];

export function guardPasskeyWrite(
  schemaName: string,
  mayChange: string[],
  mayDelete = false
) {
  const allowed = new Set([...ALWAYS, ...mayChange]);
  return (op: string, payload: unknown) => {
    if (op === 'insert' || (mayDelete && op.startsWith('delete'))) return;
    const other =
      op === 'update'
        ? Object.keys(payload as object).filter((f) => !allowed.has(f))
        : [];
    if (op === 'update' && !other.length) return;
    throw new ControlRecordImmutableError(
      `Refused to ${op} a ${schemaName}` +
        (other.length ? ` (${other.join(', ')})` : '') +
        `: only ${mayChange.join(', ')} can change. Nothing was written.`
    );
  };
}

/** A revoked passkey stays: what it signed has to be checkable. */
export class ApproverPasskey extends Doc {
  static guardWrite = guardPasskeyWrite('ApproverPasskey', [
    'signCount',
    'backupState',
    'revokedAt',
    'revokedBy',
  ]);
}

/** A change that waits for the owner's passkey, and what became of it. */
export class ApproverChange extends Doc {
  static guardWrite = guardPasskeyWrite('ApproverChange', [
    'status',
    'decidedAt',
    'passkey',
    'passkeyStatement',
    'passkeyAssertion',
  ]);
}

/** Used once. Old ones are cleared away, as nothing refers to them. */
export class PasskeyChallenge extends Doc {
  static guardWrite = guardPasskeyWrite('PasskeyChallenge', ['usedAt'], true);
}
