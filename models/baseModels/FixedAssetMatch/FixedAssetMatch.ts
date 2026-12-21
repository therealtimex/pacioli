/**
 * Task fa2 (#246 round 2): a person's match of a posted journal entry to
 * fixed assets is insert-only, as a control finding's answer is (see
 * ControlFindingAnswer): every update, rename and delete through `fyo.db`
 * is refused with `CONTROL_RECORD_IMMUTABLE`. Taking a match back is a new
 * row, so the history stays.
 */
import { Doc } from 'fyo/model/doc';
import { guardControlRecordWrite } from '../ControlFindingAnswer/ControlFindingAnswer';

export class FixedAssetMatch extends Doc {
  static guardWrite = guardControlRecordWrite(
    'FixedAssetMatch',
    'matches (and taking them back) are'
  );
}
