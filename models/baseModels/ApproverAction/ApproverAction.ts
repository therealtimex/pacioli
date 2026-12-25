/**
 * What an approver did, written once. A revoked passkey, a new recovery code
 * and a settled fork are such rows (issue 360), so taking one out would bring
 * back what it ended. No row is changed, renamed or deleted through `fyo.db`.
 *
 * Only putting a damaged row back may take that one out
 * (agent-tools/passkeyCopy.ts), and it keeps what stood there in its record.
 */
import { Doc } from 'fyo/model/doc';
import { PASSKEY_REPAIR } from '../ApproverPasskey/ApproverPasskey';
import { ControlRecordImmutableError } from '../ControlFindingAnswer/ControlFindingAnswer';

export class ApproverAction extends Doc {
  static guardWrite(op: string, _payload: unknown, permit?: unknown) {
    if (op === 'insert') return;
    if (op === 'delete' && permit === PASSKEY_REPAIR) return;
    throw new ControlRecordImmutableError(
      `Refused to ${op} an ApproverAction: what an approver did is recorded once. Nothing was written.`
    );
  }
}
