/**
 * Issue 360: the tables of the passkeys. A passkey, a proposed change and a
 * challenge are written once. Afterwards only what is named here can change,
 * so a row can't be turned into another person's or another key's.
 *
 * What goes one way (a revoke, a challenge that was used, a decided change)
 * isn't in an ordinary update at all: the guard doesn't see the old row, so
 * it couldn't tell a revoke from its undoing. `fyo.db.updateOneWay` sets
 * these where the field is still empty, or the count still lower, and says
 * whether it did.
 *
 * As with the other guards this holds for writes through `fyo.db`. Whoever
 * writes the file itself is met by the proofs in the rows: each passkey is
 * signed by one before it (agent-tools/passkeyStatements.ts).
 */
import { Doc } from 'fyo/model/doc';
import { ControlRecordImmutableError } from '../ControlFindingAnswer/ControlFindingAnswer';

/** What an update may name beside the row, and what fyo sets itself. */
const ALWAYS = ['name', 'modified', 'modifiedBy'];

/**
 * What only putting a damaged row back has (agent-tools/passkeyCopy.ts): it
 * may take the damaged one out, of this table and of ApproverAction. What goes
 * in is checked as every link. Nothing else may import it; a test looks.
 */
export const PASSKEY_REPAIR = Symbol('passkey repair');

export function guardPasskeyWrite(
  schemaName: string,
  mayChange: string[],
  /** Set later, by `updateOneWay` alone: a new row has none of it. */
  later: string[],
  mayDelete = false
) {
  const allowed = new Set([...ALWAYS, ...mayChange]);
  return (op: string, payload: unknown, permit?: unknown) => {
    if (mayDelete && op.startsWith('delete')) return;
    if (
      op === 'delete' &&
      permit === PASSKEY_REPAIR &&
      schemaName === 'ApproverPasskey'
    )
      return;
    const given = Object.entries(payload as object)
      .filter(([f, v]) => (op === 'insert' ? later.includes(f) && v : true))
      .map(([f]) => f);
    const other =
      op === 'insert'
        ? given
        : op === 'update'
        ? given.filter((f) => !allowed.has(f))
        : [];
    if ((op === 'update' || op === 'insert') && !other.length) return;
    throw new ControlRecordImmutableError(
      `Refused to ${op} a ${schemaName}` +
        (other.length ? ` (${other.join(', ')})` : '') +
        `: ${
          mayChange.length
            ? `only ${mayChange.join(', ')} can change`
            : 'nothing in it changes this way'
        }. Nothing was written.`
    );
  };
}

/** A revoked passkey stays: what it signed has to be checkable. */
export class ApproverPasskey extends Doc {
  static guardWrite = guardPasskeyWrite(
    'ApproverPasskey',
    ['backupState'],
    ['revokedAt', 'revokedBy']
  );
  static oneWay = { revokedAt: ['revokedBy'], signCount: ['backupState'] };
}

/** A change that waits for the owner's passkey, and what became of it. */
export class ApproverChange extends Doc {
  static guardWrite = guardPasskeyWrite(
    'ApproverChange',
    [],
    ['decidedAt', 'passkey', 'passkeyStatement', 'passkeyAssertion']
  );
  static oneWay = {
    decidedAt: ['status', 'passkey', 'passkeyStatement', 'passkeyAssertion'],
  };
}

/**
 * Used once, and cleared away later. So nothing that is checked afterwards
 * may need this row: the random bytes are in what was signed, and the rest of
 * the challenge is the statement's hash (`checkStoredAssertion`).
 */
export class PasskeyChallenge extends Doc {
  static guardWrite = guardPasskeyWrite(
    'PasskeyChallenge',
    [],
    ['usedAt'],
    true
  );
  static oneWay = { usedAt: [] as string[] };
}
