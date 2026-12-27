/**
 * Issue 403: a VAT return (01/GTGT) as the owner filed it, typed in by the
 * owner. It posts nothing. Insert-only, as PurchasePaymentAnswer: a return
 * sent again, a supplementary one, a typing mistake corrected and a record
 * taken back are rows of their own. Which one counts:
 * agent-tools/vat/filedReturns.ts.
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { guardControlRecordWrite } from '../../baseModels/ControlFindingAnswer/ControlFindingAnswer';

export const VAT_RETURN_FILING = 'VatReturnFiling';

export const FILING_KINDS = [
  'first',
  'resent',
  'supplementary',
  'corrected',
  'undone',
] as const;
export type VatFilingKind = typeof FILING_KINDS[number];

/** The lines of the form that a record can have. */
export const FILED_LINES = [
  '40',
  '42',
  '43',
  '24a',
  '37',
  '38',
  '40b',
] as const;
export type FiledLine = typeof FILED_LINES[number];

export class VatReturnFiling extends Doc {
  static guardWrite = guardControlRecordWrite(
    VAT_RETURN_FILING,
    'records of filed returns (and taking them back) are'
  );

  async validate() {
    await super.validate();
    const kind = String(this.kind);
    const undone = kind === 'undone';
    const wrong = !(FILING_KINDS as readonly string[]).includes(kind)
      ? `${kind} is no kind of record`
      : !!this.refersTo !== (undone || kind === 'corrected')
      ? `refersTo ${this.refersTo ? 'is set' : 'is missing'}`
      : !!this.filedOn === undone
      ? `filedOn ${this.filedOn ? 'is set' : 'is missing'}`
      : !!this.figures === undone
      ? `figures ${this.figures ? 'are set' : 'are missing'}`
      : null;
    if (wrong) throw new ValidationError(`${VAT_RETURN_FILING}: ${wrong}.`);
  }
}
