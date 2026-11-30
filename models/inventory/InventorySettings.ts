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
  /** Pacioli (r9 item 2): the group-setting notices last logged on open. */
  stockAccountNotice?: string;

  /**
   * Pacioli (#18, lead core2-task r7 item 5): the valuation method can be
   * changed only until the first stock posting (every stock ledger entry
   * keeps the value it was posted at, by the method then).
   */
  async validate(): Promise<void> {
    await super.validate();
    // Pacioli (#18, r7 item 5; r8): the valuation method and the stock in
    // hand account are fixed once stock has posted.
    for (const [fieldname, what] of [
      ['valuationMethod', 'The valuation method'],
      ['stockInHand', 'The stock in hand account'],
    ] as const) {
      const stored = (await this.fyo.db.getAllRaw('SingleValue', {
        fields: ['value'],
        filters: { parent: ModelNameEnum.InventorySettings, fieldname },
      })) as { value?: string }[];
      const before = stored[0]?.value;
      const now = this[fieldname];
      if (!before || !now || before === now) {
        continue;
      }
      // Pacioli (lead r9 item 2): stock in hand that is a group may still
      // be set to an account under it, where its stock belongs.
      if (
        fieldname === 'stockInHand' &&
        (await isAccountUnderGroup(this.fyo, String(now), String(before)))
      ) {
        continue;
      }
      if ((await this.fyo.db.count(ModelNameEnum.StockLedgerEntry)) > 0) {
        throw new ValidationError(
          `${what} is ${before}: it cannot change to ${now} once stock has been posted (each stock ledger entry keeps the value it was posted at).`
        );
      }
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

/** True when `account` is a non-group account under the group `group`. */
async function isAccountUnderGroup(
  fyo: Doc['fyo'],
  account: string,
  group: string
): Promise<boolean> {
  const row = async (name: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'isGroup', 'parentAccount'],
        filters: { name },
      })) as { name: string; isGroup: unknown; parentAccount?: string }[]
    )[0];
  const target = await row(account);
  if (!target || target.isGroup || !(await row(group))?.isGroup) {
    return false;
  }
  for (
    let parent = target.parentAccount, depth = 0;
    parent && depth < 100;
    parent = (await row(parent))?.parentAccount, depth++
  ) {
    if (parent === group) {
      return true;
    }
  }
  return false;
}
