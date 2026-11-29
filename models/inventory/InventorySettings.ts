import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { FiltersMap, ReadOnlyMap } from 'fyo/model/types';
import { AccountTypeEnum } from 'models/baseModels/Account/types';

export class InventorySettings extends Doc {
  defaultLocation?: string;
  stockInHand?: string;
  stockReceivedButNotBilled?: string;
  costOfGoodsSold?: string;
  stockReceiptAdjustment?: string;
  stockIssueAdjustment?: string;
  valuationMethod?: string;
  enableBarcodes?: boolean;
  enableBatches?: boolean;
  enableSerialNumber?: boolean;
  enableUomConversions?: boolean;
  enableStockReturns?: boolean;
  enablePointOfSale?: boolean;

  /**
   * Pacioli (#18, lead core2-task r7 item 5): the valuation method can be
   * changed only until the first stock posting (every stock ledger entry
   * keeps the value it was posted at, by the method then).
   */
  async validate(): Promise<void> {
    await super.validate();
    const stored = (await this.fyo.db.getAllRaw('SingleValue', {
      fields: ['value'],
      filters: {
        parent: ModelNameEnum.InventorySettings,
        fieldname: 'valuationMethod',
      },
    })) as { value?: string }[];
    const before = stored[0]?.value;
    const now = this.valuationMethod;
    if (!before || !now || before === now) {
      return;
    }
    if ((await this.fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0) {
      throw new ValidationError(
        `The valuation method is ${before}: it cannot change to ${now} once stock has been posted (each stock ledger entry keeps the value it was posted at).`
      );
    }
  }

  static filters: FiltersMap = {
    stockInHand: () => ({
      isGroup: false,
      accountType: AccountTypeEnum.Stock,
    }),
    stockReceivedButNotBilled: () => ({
      isGroup: false,
      accountType: AccountTypeEnum['Stock Received But Not Billed'],
    }),
    costOfGoodsSold: () => ({
      isGroup: false,
      accountType: AccountTypeEnum['Cost of Goods Sold'],
    }),
  };

  readOnly: ReadOnlyMap = {
    enableBarcodes: () => {
      return !!this.enableBarcodes;
    },
    enableBatches: () => {
      return !!this.enableBatches;
    },
    enableSerialNumber: () => {
      return !!this.enableSerialNumber;
    },
    enableUomConversions: () => {
      return !!this.enableUomConversions;
    },
    enableStockReturns: () => {
      return !!this.enableStockReturns;
    },
    enablePointOfSale: () => {
      return !!this.fyo.singles.POSSettings?.isShiftOpen;
    },
  };
}
