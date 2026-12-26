/**
 * Pacioli (issue 308): one thing that the owner was told, or that was there
 * before they wanted to be told. A row stays, and stays about that thing; only
 * what is said of its last telling changes.
 */
import { Doc } from 'fyo/model/doc';
import { ControlRecordImmutableError } from '../ControlFindingAnswer/ControlFindingAnswer';

const MAY_CHANGE = new Set([
  'documents',
  'state',
  'report',
  'place',
  'givenAt',
  'givenTo',
  'toldAt',
  'figures',
  // What an update names beside the row, and what fyo sets itself.
  'name',
  'modified',
  'modifiedBy',
]);

export class OwnerNotice extends Doc {
  static guardWrite(op: string, payload: unknown) {
    if (op === 'insert') return;
    const other =
      op === 'update'
        ? Object.keys(payload as object).filter((f) => !MAY_CHANGE.has(f))
        : [];
    if (op === 'update' && !other.length) return;
    throw new ControlRecordImmutableError(
      `Refused to ${op} an OwnerNotice` +
        (other.length ? ` (${other.join(', ')})` : '') +
        ': only its last telling can change. Nothing was written.'
    );
  }
}
