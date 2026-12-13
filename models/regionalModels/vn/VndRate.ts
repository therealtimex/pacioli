import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { assertVndRateRow } from './vndFigures';

/**
 * Pacioli (#128, task v128, a preview): a document's VND rate, the đồng for
 * one unit of the document's currency, for the Vietnamese returns of a
 * company keeping its books in another currency (./vndFigures.ts).
 *
 * Never changed and never deleted (the lead's L-128-2): a new rate is a new
 * row, and the latest row for a document is its rate; the earlier ones are
 * its history, which every answer that uses the rate names. Checked on every
 * save, on every path.
 */
export class VndRate extends Doc {
  async validate() {
    await super.validate();
    if (this.inserted)
      throw new ValidationError(
        `VND rate ${String(
          this.name
        )} can't be changed: record a new rate for the document instead (the earlier one stays in its history).`
      );
    await assertVndRateRow(this.fyo, {
      referenceType: this.get('referenceType') as string,
      referenceName: this.get('referenceName') as string,
      rate: this.get('rate') as string,
      source: this.get('source') as string,
    });
  }

  beforeDelete(): Promise<void> {
    throw new ValidationError(
      `VND rate ${String(
        this.name
      )} can't be deleted: record a new rate for the document instead (the earlier one stays in its history).`
    );
  }
}
