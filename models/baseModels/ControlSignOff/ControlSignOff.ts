/**
 * Pacioli (issue 237 round 3, spec 04 §4.11): a period's sign-off is
 * insert-only, as ControlFindingAnswer (see there).
 */
import { Doc } from 'fyo/model/doc';
import { guardControlRecordWrite } from '../ControlFindingAnswer/ControlFindingAnswer';

export class ControlSignOff extends Doc {
  static guardWrite = guardControlRecordWrite('ControlSignOff');
}
