import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  ChangeArg,
  FiltersMap,
  HiddenMap,
  ListsMap,
  ReadOnlyMap,
  ValidationMap,
} from 'fyo/model/types';
import { validateEmail } from 'fyo/model/validationFunction';
import { DocValue } from 'fyo/core/types';
import { paymentTermDaysProblem } from 'models/baseModels/Invoice/dueDate';
import { periodLockWritePermitted } from 'models/closing/periodLock';
import { InventorySettings } from 'models/inventory/InventorySettings';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { createDiscountAccount } from 'setup/setupInstance';
import { getCountryInfo } from 'utils/misc';

export class AccountingSettings extends Doc {
  enableDiscounting?: boolean;
  enableInventory?: boolean;
  enablePriceList?: boolean;
  enableLead?: boolean;
  enableCouponCode?: boolean;
  enableFormCustomization?: boolean;
  enableInvoiceReturns?: boolean;
  enableLoyaltyProgram?: boolean;
  enablePricingRule?: boolean;
  enaenableItemEnquiry?: boolean;
  enableERPNextSync?: boolean;
  enablePointOfSaleWithOutInventory?: boolean;
  enablePartialPayment?: boolean;
  enableitemGroup?: boolean;
  requirePostingApproval?: boolean;
  lockDate?: Date | string | null;
  /** #89: the reporting pack set at setup ("us-nonprofit"), else empty. */
  reportingPack?: string | null;
  /** #107/#98: the organization's type (models/organizationType.ts), else empty. */
  organizationType?: string | null;

  static filters: FiltersMap = {
    writeOffAccount: () => ({
      isGroup: false,
      rootType: 'Expense',
    }),
    roundOffAccount: () => ({
      isGroup: false,
      rootType: 'Expense',
    }),
    discountAccount: () => ({
      isGroup: false,
      rootType: 'Income',
    }),
  };

  validations: ValidationMap = {
    email: validateEmail,
    // Pacioli (lead r13 item 3, #45): the default payment terms in days.
    salesPaymentTermDays: (value: DocValue) => {
      const problem = paymentTermDaysProblem(value);
      if (problem) throw new ValidationError(problem);
    },
    purchasePaymentTermDays: (value: DocValue) => {
      const problem = paymentTermDaysProblem(value);
      if (problem) throw new ValidationError(problem);
    },
  };

  /**
   * Pacioli (Spike 03 / WP1.4): posting approval cannot be turned off. The
   * posting gate (models/posting/gate.ts) treats a missing value as on.
   */
  async beforeSync() {
    await super.beforeSync();
    await this.guardLockDate();
    if (this.requirePostingApproval) {
      return;
    }

    const stored = await this.fyo.db.getSingleValues({
      fieldname: 'requirePostingApproval',
      parent: this.schemaName,
    });
    if (stored.length && !stored[0].value) {
      return;
    }

    if (!stored.length && this.requirePostingApproval === undefined) {
      this.requirePostingApproval = true;
      return;
    }

    throw new ValidationError(
      this.fyo.t`Require Approval to Post cannot be turned off.`
    );
  }

  /**
   * Pacioli (Spike 08 r3, #35): the period lock is changed only through
   * models/closing/periodLock.ts setPeriodLock, which records the change
   * in the audit log (the approver surface).
   */
  async guardLockDate() {
    const stored = await this.fyo.db.getSingleValues({
      fieldname: 'lockDate',
      parent: this.schemaName,
    });
    const before = stored[0]?.value
      ? calendarDateString(stored[0].value)
      : null;
    const after = this.lockDate ? calendarDateString(this.lockDate) : null;
    if (before === after || periodLockWritePermitted(this.fyo)) {
      return;
    }

    throw new ValidationError(
      this.fyo
        .t`Books Closed Until is set by an approver, with a reason, and recorded in the audit log; it cannot be changed here.`
    );
  }

  static lists: ListsMap = {
    country: () => Object.keys(getCountryInfo()),
  };

  readOnly: ReadOnlyMap = {
    enableDiscounting: () => {
      return !!this.enableDiscounting;
    },
    enableInventory: () => {
      return !!this.enableInventory;
    },
    enableLead: () => {
      return !!this.enableLead;
    },
    enableERPNextSync: () => {
      return !!this.enableERPNextSync;
    },
    enableInvoiceReturns: () => {
      return !!this.enableInvoiceReturns;
    },
    enableLoyaltyProgram: () => {
      return !!this.enableLoyaltyProgram;
    },
    enablePointOfSaleWithOutInventory: () => {
      return !!this.enablePointOfSaleWithOutInventory;
    },
    enableitemGroup: () => {
      return !!this.enableitemGroup;
    },
  };

  override hidden: HiddenMap = {
    discountAccount: () => !this.enableDiscounting,
    gstin: () => this.fyo.singles.SystemSettings?.countryCode !== 'in',
    enablePricingRule: () =>
      !this.fyo.singles.AccountingSettings?.enableDiscounting,
    enableCouponCode: () =>
      !this.fyo.singles.AccountingSettings?.enablePricingRule,
  };

  async change(ch: ChangeArg) {
    const discountingEnabled =
      ch.changed === 'enableDiscounting' && this.enableDiscounting;
    const discountAccountNotSet = !this.discountAccount;

    if (discountingEnabled && discountAccountNotSet) {
      await createDiscountAccount(this.fyo);
    }

    if (
      ch.changed == 'enablePointOfSaleWithOutInventory' &&
      this.enablePointOfSaleWithOutInventory
    ) {
      const inventorySettings = (await this.fyo.doc.getDoc(
        ModelNameEnum.InventorySettings
      )) as InventorySettings;

      await inventorySettings.set('enableBatches', true);
      await inventorySettings.set('enableUomConversions', true);
      await inventorySettings.set('enableSerialNumber', true);
      await inventorySettings.set('enableBarcodes', true);
      await inventorySettings.set('enablePointOfSale', true);

      await inventorySettings.sync();
    }
  }
}
