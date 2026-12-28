import {
  needVersion,
  BY_NOTES_NEED,
  INSTEAD_NEED,
  NOTE_WAITS_NEED,
  OFF_BILL_NEED,
  STOCK_REST_NEED,
} from 'models/needVersion';
import { ModelNameEnum } from 'models/types';
import { Transactional } from 'models/Transactional/Transactional';
import { StockManager } from './StockManager';
import type { SMTransferDetails } from './types';
import type { TransferItem } from './TransferItem';
import { createSerialNumbers } from './helpers';
import { writeAverageRests } from './averageRest';
import { assertCancelCosts } from './costsTaken';
import { assertNoLaterAverage } from './laterAverage';
import { assertNoSwapStands, writeSwaps } from './noteSwaps';
import { writeDiscountStock } from './receiptDiscount';
import { documentLineValues, LineValues } from './valuation';

export abstract class Transfer extends Transactional {
  date?: Date;
  items?: TransferItem[];
  /** Pacioli (#18, r7 item 4): the line values, computed once on submit. */
  _lineValues?: LineValues[];

  /** The values each line posts and stores (computed once per submit). */
  async lineValues(): Promise<LineValues[]> {
    if (!this._lineValues) {
      this._lineValues = await documentLineValues(
        this,
        this._getTransferDetails(),
        { posting: true }
      );
    }
    return this._lineValues;
  }

  async beforeSubmit(): Promise<void> {
    await super.beforeSubmit();
    const transferDetails = this._getTransferDetails();
    await this._getStockManager().validateTransfers(transferDetails);
    this._lineValues = undefined;
    await this.lineValues();
  }

  async afterSubmit(): Promise<void> {
    await super.afterSubmit();
    await createSerialNumbers(this);
    const values = await this.lineValues();
    const transferDetails = this._getTransferDetails().map((d, i) => ({
      ...d,
      outValue: values[i]?.out ?? null,
      inValue: values[i]?.in ?? null,
      lot: values[i]?.lot ?? null,
      lots: values[i]?.lots ?? null,
    }));
    await this._getStockManager().createTransfers(transferDetails);
    // Issue 346: what goods sent back carried of a bill.
    const carried = values.flatMap((v) => v.carried ?? []);
    if (carried.length) await writeDiscountStock(this, carried);
    if (values.some((v) => v.needsNewer))
      await needVersion(this.fyo, OFF_BILL_NEED);
    if (values.some((v) => v.isHeld))
      await needVersion(this.fyo, NOTE_WAITS_NEED);
    if (values.some((v) => v.byNotes))
      await needVersion(this.fyo, BY_NOTES_NEED);
    if (values.some((v) => v.isInstead))
      await needVersion(this.fyo, INSTEAD_NEED);
    // Issue 337: what changes for others, a debit note having named those.
    const swaps = values.flatMap((v) => v.swaps ?? []);
    if (swaps.length) await writeSwaps(this, swaps);
    // Issue 404: the difference between their price and the average cost.
    const rests = values.flatMap((v) => v.rest ?? []);
    if (rests.length) {
      await needVersion(this.fyo, STOCK_REST_NEED);
      await writeAverageRests(this, rests);
    }
    this._lineValues = undefined;
  }

  async beforeCancel(): Promise<void> {
    await super.beforeCancel();
    // Issue 337: a later document counted on these goods having gone back.
    if (this.schemaName === ModelNameEnum.PurchaseReceipt) {
      await assertNoSwapStands(this);
      await assertNoLaterAverage(this);
    }
    await assertCancelCosts(this);
  }

  /**
   * Refuses a cancel that would leave too few goods for what followed. Issue
   * 281: `without` (`sourceOf`), as if those were cancelled already.
   */
  async assertEnoughLeft(without?: Set<string>): Promise<void> {
    const stockManager = this._getStockManager();
    stockManager.isCancelled = true;
    stockManager.without = without;
    await stockManager.validateCancel(this._getTransferDetails());
  }

  async afterCancel(): Promise<void> {
    await super.afterCancel();
    await this._getStockManager().cancelTransfers();
  }

  _getStockManager(): StockManager {
    let date = this.date!;
    if (typeof date === 'string') {
      date = new Date(date);
    }

    return new StockManager(
      {
        date,
        referenceName: this.name!,
        referenceType: this.schemaName,
      },
      this.isCancelled,
      this.fyo
    );
  }

  abstract _getTransferDetails(): SMTransferDetails[];
}
