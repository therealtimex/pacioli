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
import {
  einvoicePairIssues,
  einvoiceSeriesToStore,
  SYMBOL_ISSUE_CODE,
  seriesLetterWords,
  SymbolIssue,
} from 'models/einvoice/symbol';
import { InventorySettings } from 'models/inventory/InventorySettings';
import { calendarDateString } from 'models/posting/postingContent';
import { PASSKEY_SETTINGS } from 'models/passkeySettings';
import { ModelNameEnum } from 'models/types';
import { createDiscountAccount } from 'setup/discountAccount';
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
    await this.guardEInvoiceSymbol();
    await this.guardPasskeySettings();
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

  /**
   * Issue 360: where approvals are signed, and what the passkeys hang on, are
   * the owner's, each set by an act of its own that writes past this model.
   * Any other change is refused, so no form and no tool can move them.
   */
  async guardPasskeySettings() {
    const stored = await this.fyo.db.getSingleValues(
      ...PASSKEY_SETTINGS.map((fieldname) => ({
        fieldname,
        parent: this.schemaName,
      }))
    );
    for (const fieldname of PASSKEY_SETTINGS) {
      const before = stored.find((r) => r.fieldname === fieldname)?.value;
      if ((this.get(fieldname) || null) !== (before || null))
        throw new ValidationError(
          this.fyo
            .t`Only the owner changes how approvals are signed on a device, in the approval settings.`
        );
    }
  }

  /**
   * Vietnam (#114, core r107, from tools r149): a template and series that
   * break Circular 91/2026 (a one-digit template, 1–9, then a
   * six-character series; models/einvoice/symbol.ts) are refused at save, in
   * words. A series stored the old way, with its template digit in front
   * ("1C26TAA" beside "1"), is the two joined and still saves. Only a save
   * that changes the pair is checked: a pair stored before this rule never
   * blocks another setting (the approver switches sync the whole doc), and
   * what is sent stays the stored pair as approved.
   *
   * core r113 (the lead's (b)): the series is kept without its year
   * (einvoiceSeriesOf: CTAA; typed C27TAA or 1C27TAA is stored as CTAA), and
   * while e-invoicing is on a series is needed (seriesMissing).
   *
   * core r116c (Circular 91/2026 Art. 4 and Appendix I; Product/UX's
   * ruling): the series' closed letters too (seriesFirst, seriesKind,
   * seriesLetters), checked after the trim and capitals.
   */
  async guardEInvoiceSymbol() {
    if (
      !this.fyo.schemaMap[this.schemaName]?.fields.some(
        (f) => f.fieldname === 'einvoiceSeries'
      )
    )
      return;
    const text = (v: unknown) =>
      typeof v === 'string' && v.trim() ? v.trim() : null;
    const template = text(this.get('einvoiceTemplate'));
    const series = text(this.get('einvoiceSeries'));
    const fields = [
      'einvoiceTemplate',
      'einvoiceSeries',
      'einvoiceProvider',
      'einvoiceFrom',
    ];
    const stored = (await this.fyo.db.getSingleValues(
      ...fields.map((fieldname) => ({ fieldname, parent: this.schemaName }))
    )) as { fieldname: string; value: unknown }[];
    const was = (f: string) => {
      const v = stored.find((r) => r.fieldname === f)?.value;
      return v instanceof Date ? v.toISOString() : text(v);
    };
    // On: a provider and a start day (agent-tools/einvoice/request.ts).
    const on =
      !!text(this.get('einvoiceProvider')) && !!this.get('einvoiceFrom');
    const wasOn = !!was('einvoiceProvider') && !!was('einvoiceFrom');
    const pairChanged =
      template !== was('einvoiceTemplate') || series !== was('einvoiceSeries');
    if (!pairChanged && !(on && !wasOn)) return;

    // A series with no template yet: not set yet, while e-invoicing is off
    // (the series itself is still checked). core r113 (words-r113 item 2):
    // while on, a series is needed too.
    const issues = einvoicePairIssues(template, series, on);
    if (!issues.length) {
      // core r113 (the lead's (b)): the series is stored without its year
      // (C27TAA, 1C27TAA and 1CTAA beside template 1 store CTAA), only when
      // this save sets the pair: a series stored with its year before is
      // read without it, never rewritten by another setting's save.
      const store = einvoiceSeriesToStore(template, series);
      if (pairChanged && store !== series) this.einvoiceSeries = store;
      return;
    }
    // core r113 (words-r113b, Product/UX's notes): the yearless words.
    const words: Record<
      Exclude<SymbolIssue, 'seriesFirst' | 'seriesKind' | 'seriesLetters'>,
      () => string
    > = {
      templateMissing: () =>
        this.fyo
          .t`No e-invoice template (mẫu số) is set: while e-invoicing is on, it must be one digit from 1 to 9 (Circular 91/2026 Art. 4). Each invoice prints the template, then the series with its year, such as 1 and CTAA: 1C27TAA in 2027.`,
      template: () =>
        this.fyo
          .t`The e-invoice template (mẫu số) must be one digit from 1 to 9 (Circular 91/2026 Art. 4): each invoice prints the template, then the series with its year, such as 1 and CTAA: 1C27TAA in 2027.`,
      templateDigit: () =>
        this.fyo.t`The e-invoice series starts with ${
          series![0]
        } but the template is ${template!}. Enter the series without the template and the year (such as CTAA), or check both with your provider.`,
      seriesLength: () =>
        this.fyo
          .t`The e-invoice series (ký hiệu) is four characters without the year, such as CTAA (Circular 91/2026 Art. 4 and Appendix I). One typed with its year, such as C27TAA, is accepted too and stored as CTAA.`,
      seriesMissing: () =>
        this.fyo
          .t`No e-invoice series (ký hiệu) is set, and e-invoicing is on. Enter the series from your provider without its year, such as CTAA (Circular 91/2026 Art. 4): each invoice prints it with its own year, 1C27TAA for one dated in 2027.`,
    };
    const both =
      issues.length === 2 &&
      issues[0] === 'templateMissing' &&
      issues[1] === 'seriesMissing';
    // core r108 (Product/UX r107 S4-1 and recheck S4): every issue at once,
    // in words and as codes (`issues`; `code` the first), for a page.
    throw Object.assign(
      new ValidationError(
        both
          ? this.fyo
              .t`No e-invoice template (mẫu số) or series (ký hiệu) is set, and e-invoicing is on. Enter a one-digit template and the series from your provider without its year, such as 1 and CTAA (Circular 91/2026 Art. 4): each invoice prints them with its own year, 1C27TAA for one dated in 2027.`
          : [
              ...issues
                .filter((i): i is keyof typeof words => i in words)
                .map((i) => words[i]()),
              // core r116c (Product/UX's ruling): the series' letters, one
              // sentence a fault, then the close once.
              ...[seriesLetterWords(issues, series, 'save') ?? []].flat(),
            ].join(' ')
      ),
      {
        code: SYMBOL_ISSUE_CODE[issues[0]],
        issues: issues.map((i) => SYMBOL_ISSUE_CODE[i]),
      }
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
