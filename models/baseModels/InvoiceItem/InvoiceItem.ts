import { fromBooks } from 'models/baseModels/Invoice/bookRate';
import { Fyo, t } from 'fyo';
import { DocValue, DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  CurrenciesMap,
  ChangeArg,
  FiltersMap,
  FormulaMap,
  HiddenMap,
  ValidationMap,
} from 'fyo/model/types';
import { DEFAULT_CURRENCY } from 'fyo/utils/consts';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { FieldTypeEnum, Schema } from 'schemas/types';
import { safeParseFloat } from 'utils/index';
import { Invoice } from '../Invoice/Invoice';
import { Item } from '../Item/Item';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { allocateToLines } from 'models/inventory/lineAllocation';
import { leftToTransfer } from 'models/inventory/quantities';
import { isPesa } from 'fyo/utils';
import { PricingRule } from '../PricingRule/PricingRule';
import {
  getItemRateFromPriceList,
  getPricingRule,
  getItemVisibility,
} from 'models/helpers';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';
import { getSuggestedBatchName } from 'models/inventory/helpers';
import { ValuationMethod } from 'models/inventory/types';
import {
  getRawStockLedgerEntries,
  getStockLedgerEntries,
  getStockBalanceEntries,
} from 'reports/inventory/helpers';
import { QueryFilter } from 'utils/db/types';
import {
  defaultCostCenterFor,
  isPostedInDb,
} from 'models/baseModels/CostCenter/dimensions';

export abstract class InvoiceItem extends Doc {
  item?: string;
  account?: string;
  /** #42: the line's cost centre and project. */
  costCenter?: string | null;
  project?: string | null;
  amount?: Money;
  parentdoc?: Invoice;
  rate?: Money;

  description?: string;
  hsnCode?: number;

  unit?: string;
  transferUnit?: string;
  quantity?: number;
  transferQuantity?: number;
  qty?: number;
  unitConversionFactor?: number;
  batch?: string;
  /** Pacioli (#47): the order line this line fulfils, if any. */
  orderItem?: string;

  tax?: string;
  stockNotTransferred?: number;
  /**
   * Issue 192: the discount a completion replaced on this line, and by what
   * (Invoice.applyReturnCompletion), to give it back if the return is cut.
   * Not stored.
   */
  _replacedDiscount?: {
    by: Money;
    setItemDiscountAmount: boolean;
    itemDiscountAmount: Money;
    itemDiscountPercent: number;
  };

  setItemDiscountAmount?: boolean;
  itemDiscountAmount?: Money;
  itemDiscountPercent?: number;
  itemDiscountedTotal?: Money;
  itemTaxedTotal?: Money;

  isFreeItem?: boolean;

  get isSales() {
    return (
      this.schemaName === 'SalesInvoiceItem' ||
      this.schemaName === 'SalesQuoteItem'
    );
  }

  get date() {
    return this.parentdoc?.date ?? undefined;
  }

  get party() {
    return this.parentdoc?.party ?? undefined;
  }

  get priceList() {
    return this.parentdoc?.priceList ?? undefined;
  }

  get discountAfterTax() {
    return !!this?.parentdoc?.discountAfterTax;
  }

  get enableDiscounting() {
    // Pacioli (#125): a return's lines follow its discounting (Invoice).
    const parent = this.parentdoc as
      | { enableDiscounting?: boolean }
      | undefined;
    if (parent && typeof parent.enableDiscounting === 'boolean') {
      return parent.enableDiscounting;
    }
    return !!this.fyo.singles?.AccountingSettings?.enableDiscounting;
  }

  get enableInventory() {
    return !!this.fyo.singles?.AccountingSettings?.enableInventory;
  }

  get currency() {
    return this.parentdoc?.currency ?? DEFAULT_CURRENCY;
  }

  get exchangeRate() {
    return this.parentdoc?.exchangeRate ?? 1;
  }

  get isMultiCurrency() {
    return this.parentdoc?.isMultiCurrency ?? false;
  }

  /**
   * Task st1 (c145 follow-up 8, #133): an amount of this line as the form
   * shows it, in the invoice's currency (a foreign-currency invoice's own
   * symbol). `fyo.format(x, 'Currency')` with no document took the
   * company's.
   */
  formatAmount(amount: Money): string {
    return this.fyo.format(
      amount,
      this.fyo.getField(this.schemaName, 'rate'),
      this
    );
  }

  get isReturn() {
    return !!this.parentdoc?.isReturn;
  }

  get pricingRuleDetail() {
    return this.parentdoc?.pricingRuleDetail;
  }

  constructor(schema: Schema, data: DocValueMap, fyo: Fyo) {
    super(schema, data, fyo);
    this._setGetCurrencies();
  }

  override async change(ch: ChangeArg): Promise<void> {
    await super.change(ch);

    if (ch.changed === 'item') {
      if (!this.isSales && this.item) {
        const hasBatch = await this.fyo.getValue(
          ModelNameEnum.Item,
          this.item,
          'hasBatch'
        );

        if (hasBatch) {
          const batchName = await getSuggestedBatchName(this.fyo, this.item);
          if (batchName) {
            await this.set('batch', batchName);
          }
        }
      }
    }
  }

  async getTotalTaxRate(): Promise<number> {
    if (!this.tax) {
      return 0;
    }

    const details =
      ((await this.fyo.getValue('Tax', this.tax, 'details')) as Doc[]) ?? [];
    return details.reduce((acc, doc) => {
      return (doc.rate as number) + acc;
    }, 0);
  }

  formulas: FormulaMap = {
    // Pacioli (#42 P2): the line's own cost centre, else its item's
    // default, else its account's (an income or expense account only),
    // filled in so what posts is what an approval signs; never changed
    // once the invoice is posted.
    costCenter: {
      formula: async () => {
        // A credit or debit note's line carries what its invoice's line
        // had (getReturnDoc copies it), never a default (verifier-2 r75).
        if (
          this.costCenter ||
          this.parentdoc?.returnAgainst ||
          (await isPostedInDb(this.parentdoc))
        ) {
          return undefined;
        }
        return (
          (await defaultCostCenterFor(this.fyo, {
            item: this.item,
            account: this.account,
            hasAccount: true,
          })) ?? undefined
        );
      },
      dependsOn: ['item', 'account'],
    },
    description: {
      formula: async () =>
        (await this.fyo.getValue(
          'Item',
          this.item as string,
          'description'
        )) as string,
      dependsOn: ['item'],
    },
    itemCode: {
      formula: async () =>
        (await this.fyo.getValue(
          'Item',
          this.item as string,
          'itemCode'
        )) as string,
      dependsOn: ['item'],
    },
    rate: {
      formula: async (fieldname) => {
        // Pacioli (Spike 03 / WP1.1): a return line repeats a line of the
        // invoice it returns, at that line's rate. Upstream re-priced it from
        // the item master (or price list) whenever its quantity or the
        // return's date changed, so a partial note set up as documented
        // posted the master rate, not the invoice's.
        if (this.isReturn && this.rate !== undefined && this.rate !== null) {
          return this.rate;
        }

        const rate = await getItemRate(this);
        if (!rate?.float && this.rate?.float) {
          return this.rate;
        }

        if (
          fieldname !== 'itemTaxedTotal' &&
          fieldname !== 'itemDiscountedTotal'
        ) {
          return rate ? fromBooks(rate, this.exchangeRate) : this.fyo.pesa(0);
        }

        const quantity = this.quantity ?? 0;
        const itemDiscountPercent = this.itemDiscountPercent ?? 0;
        const itemDiscountAmount = this.itemDiscountAmount ?? this.fyo.pesa(0);
        const totalTaxRate = await this.getTotalTaxRate();
        const itemTaxedTotal = this.itemTaxedTotal ?? this.fyo.pesa(0);
        const itemDiscountedTotal =
          this.itemDiscountedTotal ?? this.fyo.pesa(0);
        const isItemTaxedTotal = fieldname === 'itemTaxedTotal';
        const discountAfterTax = this.discountAfterTax;
        const setItemDiscountAmount = !!this.setItemDiscountAmount;

        const rateFromTotals = getRate(
          quantity,
          itemDiscountPercent,
          itemDiscountAmount,
          totalTaxRate,
          itemTaxedTotal,
          itemDiscountedTotal,
          isItemTaxedTotal,
          discountAfterTax,
          setItemDiscountAmount
        );

        return rateFromTotals ?? rate ?? this.fyo.pesa(0);
      },
      dependsOn: [
        'date',
        'priceList',
        'batch',
        'party',
        'exchangeRate',
        'item',
        'quantity',
        'itemTaxedTotal',
        'itemDiscountedTotal',
        'setItemDiscountAmount',
        'pricingRuleDetail',
      ],
    },
    unit: {
      formula: async () =>
        (await this.fyo.getValue(
          'Item',
          this.item as string,
          'unit'
        )) as string,
      dependsOn: ['item'],
    },
    transferUnit: {
      formula: async (fieldname) => {
        if (!this.item) {
          return;
        }
        if (fieldname === 'quantity' || fieldname === 'unit') {
          return this.unit;
        }

        const conversionItems = await this.fyo.db.getAll(
          ModelNameEnum.UOMConversionItem,
          {
            fields: ['uom'],
            filters: { parent: this.item },
          }
        );

        if (conversionItems.length) {
          return this.unit;
        }

        const validUnits = conversionItems.map((i) => i.uom);
        if (this.transferUnit && validUnits.includes(this.transferUnit)) {
          return this.transferUnit;
        }

        return this.unit;
      },
      dependsOn: ['item', 'unit'],
    },
    transferQuantity: {
      formula: (fieldname) => {
        if (fieldname === 'qty') {
          return this.qty;
        }
        if (fieldname === 'quantity' || this.unit === this.transferUnit) {
          return this.quantity;
        }

        return this.transferQuantity;
      },
      dependsOn: ['item', 'quantity', 'qty'],
    },
    qty: {
      formula: (fieldname) => {
        if (fieldname === 'transferQuantity') {
          return this.transferQuantity;
        }
        if (fieldname === 'quantity' || this.unit === this.transferUnit) {
          return this.quantity;
        }
        return this.transferQuantity;
      },
      dependsOn: ['transferQuantity', 'quantity'],
    },
    quantity: {
      formula: async (fieldname) => {
        if (!this.item) {
          return this.quantity as number;
        }

        const itemDoc = await this.fyo.doc.getDoc(
          ModelNameEnum.Item,
          this.item
        );
        const unitDoc = itemDoc.getLink('uom');

        let quantity: number = this.quantity ?? 1;

        if (this.isReturn && quantity > 0) {
          quantity *= -1;
        }

        if (!this.isReturn && quantity < 0) {
          quantity *= -1;
        }

        if (fieldname === 'transferQuantity') {
          quantity = this.transferQuantity! * this.unitConversionFactor!;
        }

        if (unitDoc?.isWhole) {
          return Math.round(quantity);
        }

        return safeParseFloat(quantity);
      },
      dependsOn: [
        'quantity',
        'transferQuantity',
        'transferUnit',
        'unitConversionFactor',
        'item',
        'isReturn',
      ],
    },
    unitConversionFactor: {
      formula: async () => {
        if (this.unit === this.transferUnit) {
          this.quantity = this.transferQuantity!;
          return 1;
        }

        const conversionItems = await this.fyo.db.getAll(
          ModelNameEnum.UOMConversionItem,
          {
            fields: ['conversionFactor', 'uom'],
            filters: { parent: this.item!, uom: this.transferUnit as string },
          }
        );

        this.quantity =
          (conversionItems[0]?.conversionFactor as number) *
          this.transferQuantity!;

        return safeParseFloat(conversionItems[0]?.conversionFactor ?? 0);
      },
      dependsOn: ['transferUnit', 'qty'],
    },
    account: {
      formula: () => {
        let accountType = 'expenseAccount';
        if (this.isSales) {
          accountType = 'incomeAccount';
        }
        return this.fyo.getValue('Item', this.item as string, accountType);
      },
      dependsOn: ['item'],
    },
    tax: {
      formula: async (changed?: string) => {
        // Issue 384: a return's line has its invoice's tax, or none if that
        // had none, whatever tax its item has got since.
        const { isReturn, returnAgainst } = this.parentdoc ?? {};
        if (isReturn && returnAgainst && changed !== 'item')
          return (this.tax as string) || '';
        // Issue 407: nor does a line that was saved without tax. On an exempt
        // sale it stays unset, not '': fyo asks again only for a field that is
        // unset, and the sale may get another customer in the same save.
        if (
          !this.tax &&
          changed !== 'item' &&
          this.parentdoc?.isUntaxed?.(this)
        )
          return this.parentdoc.customerTaxExempt ? undefined : '';

        const itemTax = (await this.fyo.getValue(
          'Item',
          this.item as string,
          'tax'
        )) as string;

        if (itemTax) {
          return itemTax;
        }

        const itemGroup = (await this.fyo.getValue(
          'Item',
          this.item as string,
          'itemGroup'
        )) as string;

        if (!itemGroup) {
          return '';
        }

        const itemGroupDoc = await this.fyo.doc.getDoc('ItemGroup', itemGroup);

        return itemGroupDoc?.tax as string;
      },
      dependsOn: ['item'],
    },
    amount: {
      // Pacioli (WP1.1): rounded to the document currency's minor unit on
      // sales and purchase invoices (see Invoice.minorUnitDecimals).
      formula: () => {
        // A submitted invoice keeps its stored line amounts.
        if (this.parentdoc?.keepsStoredAmounts) {
          return undefined;
        }

        const amount = (this.rate as Money).mul(this.quantity as number);
        return this.parentdoc?.roundToMinorUnit?.(amount) ?? amount;
      },
      dependsOn: ['item', 'rate', 'quantity'],
    },
    hsnCode: {
      formula: async () =>
        await this.fyo.getValue('Item', this.item as string, 'hsnCode'),
      dependsOn: ['item'],
    },
    itemDiscountedTotal: {
      formula: async () => {
        const totalTaxRate = await this.getTotalTaxRate();
        const rate = this.rate ?? this.fyo.pesa(0);
        const quantity = this.quantity ?? 1;
        const itemDiscountAmount = this.itemDiscountAmount ?? this.fyo.pesa(0);
        const itemDiscountPercent = this.itemDiscountPercent ?? 0;

        if (this.setItemDiscountAmount && this.itemDiscountAmount?.isZero()) {
          return rate.mul(quantity);
        }

        if (!this.setItemDiscountAmount && this.itemDiscountPercent === 0) {
          return rate.mul(quantity);
        }

        if (!this.discountAfterTax) {
          return getDiscountedTotalBeforeTaxation(
            rate,
            quantity,
            itemDiscountAmount,
            itemDiscountPercent,
            !!this.setItemDiscountAmount
          );
        }

        return getDiscountedTotalAfterTaxation(
          totalTaxRate,
          rate,
          quantity,
          itemDiscountAmount,
          itemDiscountPercent,
          !!this.setItemDiscountAmount
        );
      },
      dependsOn: [
        'itemDiscountAmount',
        'itemDiscountPercent',
        'itemTaxedTotal',
        'setItemDiscountAmount',
        'tax',
        'rate',
        'quantity',
        'item',
        'discountAfterTax',
      ],
    },
    itemTaxedTotal: {
      formula: async () => {
        const totalTaxRate = await this.getTotalTaxRate();
        const rate = this.rate ?? this.fyo.pesa(0);
        const quantity = this.quantity ?? 1;
        const itemDiscountAmount = this.itemDiscountAmount ?? this.fyo.pesa(0);
        const itemDiscountPercent = this.itemDiscountPercent ?? 0;

        if (!this.discountAfterTax) {
          return getTaxedTotalAfterDiscounting(
            totalTaxRate,
            rate,
            quantity,
            itemDiscountAmount,
            itemDiscountPercent,
            !!this.setItemDiscountAmount
          );
        }

        return getTaxedTotalBeforeDiscounting(totalTaxRate, rate, quantity);
      },
      // #145 (task c145): the tax, the discount (before tax the figure is
      // after it) and the invoice's switch (the parent passes its changed
      // field to its rows), so the line's own figure follows them. The
      // invoice's totals don't rely on this (Invoice.refreshLineTotals).
      dependsOn: [
        'rate',
        'quantity',
        'item',
        'tax',
        'itemDiscountAmount',
        'itemDiscountPercent',
        'setItemDiscountAmount',
        'discountAfterTax',
      ],
    },
    stockNotTransferred: {
      formula: async () => {
        if (this.parentdoc?.isSubmitted) {
          return;
        }

        const item = (await this.loadAndGetLink('item')) as Item;
        if (!item.trackItem) {
          return 0;
        }

        const { backReference, stockTransferSchemaName } = this.parentdoc ?? {};
        if (
          !backReference ||
          !stockTransferSchemaName ||
          typeof this.quantity !== 'number'
        ) {
          return this.quantity;
        }

        const refdoc = (await this.fyo.doc.getDoc(
          stockTransferSchemaName,
          backReference
        )) as StockTransfer;

        // #42 (lead core-task r70 §2c): the transfer's lines are shared out
        // over this invoice's lines, each on the line with its own item,
        // cost centre and project first, then the item's other lines, in
        // line order (allocateToLines), and this line keeps what is left of
        // its own quantity. Frappe Books took the item's transferred
        // quantity off every line of the item, and its sum
        // (`i.quantity ?? 0 + acc`) was the last line's quantity only: an
        // item on two lines read as not all shipped, so more could ship.
        const lines = this.parentdoc?.items ?? [];
        const index = lines.indexOf(this);
        const own = index === -1 ? [this] : lines;
        const { taken } = allocateToLines(
          own,
          own.map((l) => (typeof l.quantity === 'number' ? l.quantity : 0)),
          (refdoc.items ?? []).map((i) => ({
            line: i,
            quantity: typeof i.quantity === 'number' ? i.quantity : 0,
          }))
        );

        return leftToTransfer({
          quantity: this.quantity,
          stockNotTransferred: Math.max(
            0,
            this.quantity - taken[index === -1 ? 0 : index]
          ),
        });
      },
      dependsOn: ['item', 'quantity'],
    },
    setItemDiscountAmount: {
      formula: async () => {
        // Issue 388: no rule prices a return, so its line keeps the invoice
        // line's. An amount stored there without the tick was never charged.
        if (
          this.isReturn ||
          !this.fyo.singles.AccountingSettings?.enablePricingRule
        ) {
          return this.setItemDiscountAmount;
        }

        const hasPricingRule = this.parentdoc?.pricingRuleDetail?.some(
          (rule) => rule.referenceItem === this.item
        );

        if (!hasPricingRule && (this.itemDiscountAmount as Money).isZero()) {
          return false;
        }

        const applicablePricingRules = await getPricingRule(
          this.parentdoc as SalesInvoice,
          undefined,
          this.item as string
        );

        const itemRule = applicablePricingRules?.find(
          (rule) => rule.applyOnItem === this.item
        );

        if (!itemRule) {
          if (!this.prule) {
            await this.set('itemDiscountAmount', this.itemDiscountAmount);
            return true;
          } else {
            await this.set('itemDiscountAmount', this.fyo.pesa(0));
          }
          return false;
        }
        this.prule = itemRule;

        const pricingRuleDoc = itemRule.pricingRule;

        if (pricingRuleDoc.priceDiscountType === 'amount') {
          const discountAmount =
            pricingRuleDoc.discountAmount ?? this.fyo.pesa(0);
          await this.set('itemDiscountAmount', discountAmount);
          return true;
        }

        return false;
      },
      dependsOn: ['pricingRuleDetail', 'quantity', 'item'],
    },
    itemDiscountPercent: {
      formula: async () => {
        if (!this.fyo.singles.AccountingSettings?.enablePricingRule) {
          return this.itemDiscountPercent ?? 0;
        }

        const pricingRule = this.parentdoc?.pricingRuleDetail?.filter(
          (prDetail) => prDetail.referenceItem === this.item
        );

        if (!pricingRule || !pricingRule.length) {
          if (!this.prule) {
            return this.itemDiscountPercent;
          } else {
            return 0;
          }
        }

        const pricingRuleDoc = (await this.fyo.doc.getDoc(
          ModelNameEnum.PricingRule,
          pricingRule[0].referenceName
        )) as PricingRule;

        if (pricingRuleDoc.discountType === 'Product Discount') {
          return this.itemDiscountPercent ?? 0;
        }

        if (pricingRuleDoc.priceDiscountType === 'percentage') {
          await this.set('setItemDiscountAmount', false);
          return pricingRuleDoc.discountPercentage ?? 0;
        }

        return this.itemDiscountPercent ?? 0;
      },
      dependsOn: ['pricingRuleDetail', 'item'],
    },
  };

  validations: ValidationMap = {
    rate: (value: DocValue) => {
      if ((value as Money).gte(0)) {
        return;
      }

      throw new ValidationError(
        this.fyo.t`Rate (${this.fyo.format(
          value,
          'Currency'
        )}) cannot be less than zero.`
      );
    },
    itemDiscountAmount: (value: DocValue) => {
      // Pacioli (task rd1, #133 follow-up): a return line's amount is
      // negative (2 units back at 1,000 is −2,000), while its discount is
      // entered as on the invoice, a positive amount. Upstream compared the
      // discount with the signed amount, so a return refused every positive
      // discount and took a negative one at least the line's size. A return
      // line now compares sizes, and refuses a discount below zero.
      // Task rd2 (#133, lead): an invoice line refuses one too; upstream
      // took it, a surcharge in effect. A draft that already holds one still
      // opens; Invoice.validate refuses saving or posting it.
      // Task bg1 (#133, rd2 follow-up 1): the amount is per unit (every
      // posting path multiplies it by the quantity), so it is compared with
      // the rate, not the line: 1,500 off each of 2 × 1,000 took the line to
      // −1,000. The rate is positive on an invoice and a return alike.
      const discount = value as Money;
      const rate = (this.rate ?? this.fyo.pesa(0)).abs();
      if (discount.isNegative()) {
        throw new ValidationError(
          this.fyo.t`Discount Amount (${this.formatAmount(
            discount
          )}) cannot be less than zero.`
        );
      }

      if (discount.lte(rate)) {
        return;
      }

      throw new ValidationError(
        this.fyo.t`Discount Amount (${this.formatAmount(
          discount
        )}) is taken off each unit, so it cannot be greater than the rate (${this.formatAmount(
          rate
        )}). Enter the discount for one unit, or use Discount Percent.`
      );
    },
    itemDiscountPercent: (value: DocValue) => {
      // Task w1216 (sg lane Q4 P3): 100% is taken, as the words read.
      // Upstream refused it (`< 100`); the one division by 1 − percent / 100
      // is a rate worked back from a typed-in total (getRate), and at 100%
      // that formula throws, which Doc._getValueFromFormula takes as "no
      // value", so the line keeps its rate. Postings only multiply by it.
      if ((value as number) <= 100) {
        return;
      }

      throw new ValidationError(
        this.fyo.t`Discount Percent (${
          value as number
        }) cannot be greater than 100.`
      );
    },
    transferUnit: async (value: DocValue) => {
      if (!this.item) {
        return;
      }

      if (value === this.unit) {
        return;
      }

      const item = await this.fyo.db.getAll(ModelNameEnum.UOMConversionItem, {
        fields: ['parent'],
        filters: { uom: value as string, parent: this.item },
      });

      if (item.length < 1) {
        throw new ValidationError(
          t`Transfer Unit ${value as string} is not applicable for Item ${
            this.item
          }`
        );
      }
    },

    qty: async (value: DocValue) => {
      const requiredQuantity = Math.abs(value as number);

      if (!this.item || requiredQuantity <= 0) {
        return;
      }

      if (!this.isSales) {
        return;
      }

      if (!this.fyo.singles.InventorySettings?.enableBatches) {
        return;
      }

      if (!this.batch) {
        return;
      }

      await this.validateBatchQuantity(this.batch, requiredQuantity);
    },

    batch: async (value: DocValue) => {
      if (!value || !this.item) {
        return;
      }

      if (!this.isSales) {
        return;
      }

      if (!this.fyo.singles.InventorySettings?.enableBatches) {
        return;
      }

      const requiredQuantity = this.quantity ?? 0;

      if (requiredQuantity > 0) {
        await this.validateBatchQuantity(value as string, requiredQuantity);
      } else if (requiredQuantity < 0) {
        await this.validateBatchQuantity(
          value as string,
          Math.abs(requiredQuantity)
        );
      }
    },
  };

  async validateBatchQuantity(
    batchName: string,
    requiredQuantity: number
  ): Promise<void> {
    let inventoryLocation: string | undefined;

    if (this.location) {
      inventoryLocation = this.location as string;
    } else {
      const posProfileName = this.fyo.singles.POSSettings?.posProfile;

      if (posProfileName) {
        const inventory = await this.fyo.getValue(
          ModelNameEnum.POSProfile,
          posProfileName as string,
          'inventory'
        );

        inventoryLocation = inventory as string | undefined;
      } else {
        inventoryLocation = this.fyo.singles.POSSettings?.inventory;
      }
    }

    const valuationMethod =
      (this.fyo.singles.InventorySettings
        ?.valuationMethod as ValuationMethod) ?? ValuationMethod.FIFO;

    const rawSLEs = await getRawStockLedgerEntries(this.fyo);
    const computedSLEs = getStockLedgerEntries(rawSLEs, valuationMethod);

    const stockBalance = getStockBalanceEntries(computedSLEs, {
      item: this.item!,
      location: inventoryLocation,
      batch: batchName,
    });

    const availableQuantity = stockBalance.reduce(
      (sum, entry) => sum + (entry.balanceQuantity || 0),
      0
    );

    if (requiredQuantity > availableQuantity) {
      throw new ValidationError(
        this.fyo.t`
        Batch ${batchName} only has ${availableQuantity} quantity available
        but ${requiredQuantity} is required
      `
      );
    }
  }

  hidden: HiddenMap = {
    itemDiscountedTotal: () => {
      if (!this.enableDiscounting) {
        return true;
      }

      if (!!this.setItemDiscountAmount && this.itemDiscountAmount?.isZero()) {
        return true;
      }

      if (!this.setItemDiscountAmount && this.itemDiscountPercent === 0) {
        return true;
      }

      return false;
    },
    setItemDiscountAmount: () => !this.enableDiscounting,
    itemDiscountAmount: () =>
      !(this.enableDiscounting && !!this.setItemDiscountAmount),
    itemDiscountPercent: () =>
      !(this.enableDiscounting && !this.setItemDiscountAmount),
    batch: () => !this.fyo.singles.InventorySettings?.enableBatches,
    transferUnit: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
    transferQuantity: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
    unitConversionFactor: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
  };

  static filters: FiltersMap = {
    item: async (doc: Doc): Promise<QueryFilter> => {
      let itemNotFor = 'Sales';
      if (doc.isSales) {
        itemNotFor = 'Purchases';
      }

      const filters: QueryFilter = {
        for: ['not in', [itemNotFor]],
      };

      const enableERPNextSync =
        doc.fyo.singles.AccountingSettings?.enableERPNextSync;

      if (enableERPNextSync) {
        const itemVisibility = await getItemVisibility(doc.fyo);

        if (itemVisibility === 'Inventory Items') {
          filters.trackItem = true;
        } else if (itemVisibility === 'ERP Sync Items') {
          filters.datafromErp = true;
        } else if (itemVisibility === 'Non-Inventory Items') {
          filters.trackItem = false;
          filters.datafromErp = false;
        }
      }

      return filters;
    },
    batch: async (doc: Doc) => {
      const hasBatch = !!(await doc.fyo.getValue(
        ModelNameEnum.Item,
        doc.item as string,
        'hasBatch'
      ));

      if (!hasBatch) {
        return { name: ['in', []] };
      }

      let suggestedBatch: string | undefined;

      if (!doc.isSales) {
        suggestedBatch = await getSuggestedBatchName(
          doc.fyo,
          doc.item as string
        );

        if (suggestedBatch) {
          await doc.set('batch', suggestedBatch);
        }
      }

      try {
        let inventoryLocation: string | undefined;

        if (doc.location) {
          inventoryLocation = doc.location as string;
        } else {
          const posProfileName = doc.fyo.singles.POSSettings?.posProfile;
          if (posProfileName) {
            const posProfile = await doc.fyo.doc.getDoc(
              ModelNameEnum.POSProfile,
              posProfileName as string
            );
            inventoryLocation = posProfile?.inventory as string | undefined;
          } else {
            inventoryLocation = doc.fyo.singles.POSSettings?.inventory;
          }
        }

        const rawSLEs = await getRawStockLedgerEntries(doc.fyo);

        const valuationMethod =
          (doc.fyo.singles.InventorySettings
            ?.valuationMethod as ValuationMethod) ?? ValuationMethod.FIFO;

        const computedSLEs = getStockLedgerEntries(rawSLEs, valuationMethod);

        const stockBalance = getStockBalanceEntries(computedSLEs, {
          item: doc.item as string,
          location: inventoryLocation,
        });

        const batchesWithStock = stockBalance
          .filter((entry) => entry.batch && entry.balanceQuantity > 0)
          .map((entry) => entry.batch);

        const allBatches = new Set<string>(batchesWithStock);
        if (suggestedBatch) {
          allBatches.add(suggestedBatch);
        }

        const finalBatchList = Array.from(allBatches);

        return {
          name: ['in', finalBatchList],
        };
      } catch (error) {
        const batches = await doc.fyo.db.getAll(ModelNameEnum.Batch, {
          fields: ['name'],
          filters: { item: doc.item as string },
        });
        const batchNames = batches.map((b) => b.name) as string[];

        const allBatches = new Set<string>(batchNames);
        if (suggestedBatch) {
          allBatches.add(suggestedBatch);
        }

        const finalBatchList = Array.from(allBatches);

        return {
          name: ['in', finalBatchList],
        };
      }
    },
    transferUnit: async (doc: Doc) => {
      const conversionItems = await doc.fyo.db.getAll(
        ModelNameEnum.UOMConversionItem,
        {
          fields: ['uom'],
          filters: { parent: doc.item as string },
        }
      );
      const conversionUoms = conversionItems.map((i) => i.uom) as string[];

      const baseUnit = await doc.fyo.getValue(
        ModelNameEnum.Item,
        doc.item as string,
        'unit'
      );
      const validUoms = [...conversionUoms, baseUnit].filter(
        Boolean
      ) as string[];

      return {
        name: ['in', validUoms],
      };
    },
  };

  static createFilters: FiltersMap = {
    item: (doc: Doc) => {
      return { for: doc.isSales ? 'Sales' : 'Purchases' };
    },
  };

  getCurrencies: CurrenciesMap = {};
  _getCurrency() {
    if (this.exchangeRate === 1) {
      return this.fyo.singles.SystemSettings?.currency ?? DEFAULT_CURRENCY;
    }

    return this.currency;
  }
  _setGetCurrencies() {
    const currencyFields = this.schema.fields.filter(
      ({ fieldtype }) => fieldtype === FieldTypeEnum.Currency
    );

    for (const { fieldname } of currencyFields) {
      this.getCurrencies[fieldname] ??= this._getCurrency.bind(this);
    }
  }
}

async function getItemRate(doc: InvoiceItem): Promise<Money | undefined> {
  if (doc.isFreeItem) {
    return doc.rate;
  }

  let pricingRuleRate: Money | undefined;
  if (doc.fyo.singles.AccountingSettings?.enablePricingRule) {
    pricingRuleRate = await getItemRateFromPricingRule(doc);
  }

  if (pricingRuleRate) {
    return pricingRuleRate;
  }

  let priceListRate: Money | undefined;

  if (doc.fyo.singles.AccountingSettings?.enablePriceList) {
    priceListRate = await getItemRateFromPriceList(
      doc,
      doc.parentdoc?.priceList as string
    );
  }

  if (priceListRate) {
    return priceListRate;
  }

  if (!doc.item) {
    return;
  }

  const itemRate = await doc.fyo.getValue(ModelNameEnum.Item, doc.item, 'rate');
  if (isPesa(itemRate)) {
    return itemRate;
  }

  return;
}

async function getItemRateFromPricingRule(
  doc: InvoiceItem
): Promise<Money | undefined> {
  const pricingRule = doc.parentdoc?.pricingRuleDetail?.filter(
    (prDetail) => prDetail.referenceItem === doc.item
  );

  if (!pricingRule || !pricingRule.length) {
    return;
  }

  const pricingRuleDoc = (await doc.fyo.doc.getDoc(
    ModelNameEnum.PricingRule,
    pricingRule[0].referenceName
  )) as PricingRule;

  if (pricingRuleDoc.discountType !== 'Price Discount') {
    return;
  }

  if (pricingRuleDoc.priceDiscountType !== 'rate') {
    return;
  }

  return pricingRuleDoc.discountRate;
}

// Issue 237 round 2: PRICE_CREEP's net unit price is pinned to it.
export function getDiscountedTotalBeforeTaxation(
  rate: Money,
  quantity: number,
  itemDiscountAmount: Money,
  itemDiscountPercent: number,
  setDiscountAmount: boolean
) {
  /**
   * If Discount is applied before taxation
   * Use different formulas depending on how discount is set
   * - if amount : Quantity * Rate - DiscountAmount
   * - if percent: Quantity * Rate (1 - DiscountPercent / 100)
   */

  if (setDiscountAmount) {
    return rate.sub(itemDiscountAmount).mul(quantity);
  } else if (itemDiscountPercent > 0) {
    // Pacioli (Spike 03 / WP1.3, finding 6): upstream returned
    // `percent(itemDiscountPercent)`, i.e. the discount, not the discounted
    // total; an invoice-level percent discount was then taken on that.
    const amount = rate.mul(quantity);
    return amount.sub(amount.percent(itemDiscountPercent));
  }
  return rate.mul(quantity);
}

function getTaxedTotalAfterDiscounting(
  totalTaxRate: number,
  rate: Money,
  quantity: number,
  itemDiscountAmount: Money,
  itemDiscountPercent: number,
  setItemDiscountAmount: boolean
) {
  /**
   * If Discount is applied before taxation
   * Formula: Discounted Total * (1 + TotalTaxRate / 100)
   */

  const discountedTotal = getDiscountedTotalBeforeTaxation(
    rate,
    quantity,
    itemDiscountAmount,
    itemDiscountPercent,
    setItemDiscountAmount
  );

  return discountedTotal.mul(1 + totalTaxRate / 100);
}

function getDiscountedTotalAfterTaxation(
  totalTaxRate: number,
  rate: Money,
  quantity: number,
  itemDiscountAmount: Money,
  itemDiscountPercent: number,
  setItemDiscountAmount: boolean
) {
  /**
   * If Discount is applied after taxation
   * Use different formulas depending on how discount is set
   * - if amount : Taxed Total - Discount Amount * Quantity
   * - if percent: Taxed Total * (1 - Discount Percent / 100)
   *
   * Pacioli (task rd2, #133, lead OK 12-14): the amount is per unit, as
   * every posting path takes it (Invoice.getItemDiscountAmount and
   * getDiscountAmount multiply it by the quantity; upstream e7ec18f36 and
   * 2b6e8c035 moved those and the before-tax total, and missed this one).
   * Upstream took it once off the line, so a 2-unit line showed 100 off
   * while 200 posted, and a return's line went the wrong way (−1,090 −
   * 100). A return's quantity is negative, so its sign now comes out right.
   */
  const taxedTotal = getTaxedTotalBeforeDiscounting(
    totalTaxRate,
    rate,
    quantity
  );

  if (setItemDiscountAmount) {
    return taxedTotal.sub(itemDiscountAmount.mul(quantity));
  }

  return taxedTotal.mul(1 - itemDiscountPercent / 100);
}

function getTaxedTotalBeforeDiscounting(
  totalTaxRate: number,
  rate: Money,
  quantity: number
) {
  /**
   * If Discount is applied after taxation
   * Formula: Rate * Quantity * (1 + Total Tax Rate / 100)
   */

  return rate.mul(quantity).mul(1 + totalTaxRate / 100);
}

function getRate(
  quantity: number,
  itemDiscountPercent: number,
  itemDiscountAmount: Money,
  totalTaxRate: number,
  itemTaxedTotal: Money,
  itemDiscountedTotal: Money,
  isItemTaxedTotal: boolean,
  discountAfterTax: boolean,
  setItemDiscountAmount: boolean
) {
  const isItemDiscountedTotal = !isItemTaxedTotal;
  const discountBeforeTax = !discountAfterTax;

  // Pacioli (task rd2, #133): the rate worked back from a typed-in total
  // takes the discount amount per unit, the inverse of the line formulas
  // (upstream still inverted the old once-per-line ones).
  if (isItemDiscountedTotal && discountBeforeTax && setItemDiscountAmount) {
    return itemDiscountedTotal.div(quantity).add(itemDiscountAmount);
  }

  if (isItemDiscountedTotal && discountBeforeTax && !setItemDiscountAmount) {
    return itemDiscountedTotal.div(quantity * (1 - itemDiscountPercent / 100));
  }

  if (isItemDiscountedTotal && discountAfterTax && setItemDiscountAmount) {
    return itemDiscountedTotal
      .add(itemDiscountAmount.mul(quantity))
      .div(quantity * (1 + totalTaxRate / 100));
  }

  if (isItemDiscountedTotal && discountAfterTax && !setItemDiscountAmount) {
    return itemDiscountedTotal.div(
      (quantity * (100 - itemDiscountPercent) * (100 + totalTaxRate)) / 100
    );
  }

  if (isItemTaxedTotal && discountAfterTax) {
    return itemTaxedTotal.div(quantity * (1 + totalTaxRate / 100));
  }

  if (isItemTaxedTotal && discountBeforeTax && setItemDiscountAmount) {
    return itemTaxedTotal
      .div(1 + totalTaxRate / 100)
      .div(quantity)
      .add(itemDiscountAmount);
  }

  if (isItemTaxedTotal && discountBeforeTax && !setItemDiscountAmount) {
    return itemTaxedTotal.div(
      quantity * (1 - itemDiscountPercent / 100) * (1 + totalTaxRate / 100)
    );
  }

  return null;
}
