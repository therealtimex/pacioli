/**
 * Pacioli (issue 309): a comparison with the old books is evidence of what
 * was found on that day. It is only added; comparing again adds another.
 */
import { Doc } from 'fyo/model/doc';
import { guardControlRecordWrite } from '../ControlFindingAnswer/ControlFindingAnswer';

export class OldBooksComparison extends Doc {
  static guardWrite = guardControlRecordWrite(
    'OldBooksComparison',
    'comparisons are'
  );
}
