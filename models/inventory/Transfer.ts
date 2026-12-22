import { Transactional } from 'models/Transactional/Transactional';
import { StockManager } from './StockManager';
import type { SMTransferDetails } from './types';
import type { TransferItem } from './TransferItem';
import { createSerialNumbers } from './helpers';
import { assertCancelCosts } from './costsTaken';
import { assertNoVatSplitReads } from './receiptDiscount';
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
    this._lineValues = undefined;
  }

  async beforeCancel(): Promise<void> {
    await super.beforeCancel();
    await assertNoVatSplitReads(this);
    const transferDetails = this._getTransferDetails();
    const stockManager = this._getStockManager();
    stockManager.isCancelled = true;
    await stockManager.validateCancel(transferDetails);
    await assertCancelCosts(this);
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
