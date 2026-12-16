import { DocValue } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  DefaultMap,
  FiltersMap,
  FormulaMap,
  HiddenMap,
  ValidationMap,
} from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { conversionFactorOf, quantityInTransferUnit } from './unitConversions';
import { Money } from 'pesa';
import { safeParseFloat } from 'utils/index';
import { StockTransfer } from './StockTransfer';
import { TransferItem } from './TransferItem';
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import { PurchaseInvoice } from 'models/baseModels/PurchaseInvoice/PurchaseInvoice';
import {
  generateSerialNumbersForItem,
  getExistingActiveSerialNumbersForItem,
} from './helpers';
import {
  defaultCostCenterFor,
  isPostedInDb,
} from 'models/baseModels/CostCenter/dimensions';
import { sameLineKey } from './lineAllocation';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';

/**
 * A transfer line's line on the invoice it was made from: the one with its
 * own item, cost centre and project, else the item's first (#42, lead
 * core-task r70 §2f: one item on two lines takes each line's discount).
 * Task st1: StockTransfer's Grand Total matches its lines the same way.
 */
export function invoiceLineOf(
  invoice: { items?: InvoiceItem[] } | undefined,
  row: StockTransferItem
): InvoiceItem | undefined {
  const lines = invoice?.items ?? [];
  return (
    lines.find((l) => sameLineKey(l, row)) ??
    lines.find((l) => l.item === row.item)
  );
}

export class StockTransferItem extends TransferItem {
  item?: string;
  location?: string;
  /** #42: the line's cost centre and project. */
  costCenter?: string | null;
  project?: string | null;

  unit?: string;
  transferUnit?: string;
  quantity?: number;
  transferQuantity?: number;
  unitConversionFactor?: number;

  itemDiscountAmount?: Money;
  itemDiscountPercent?: number;

  rate?: Money;
  amount?: Money;

  description?: string;
  hsnCode?: number;

  batch?: string;
  /** Pacioli (#47): the order line this line fulfils, if any. */
  orderItem?: string;
  serialNumber?: string;

  parentdoc?: StockTransfer;

  get isSales() {
    return this.schemaName === ModelNameEnum.ShipmentItem;
  }

  get isReturn(): boolean {
    return !!this.parentdoc?.isReturn;
  }

  #invoiceLineOf(invoice: SalesInvoice | PurchaseInvoice | undefined) {
    return invoiceLineOf(invoice, this);
  }

  async getItemDiscountAmount(): Promise<Money | undefined> {
    const docData = (await this.fyo.doc.getDoc(
      this.parentSchemaName == ModelNameEnum.Shipment
        ? ModelNameEnum.SalesInvoice
        : ModelNameEnum.PurchaseInvoice,
      this.parentdoc?.backReference
    )) as SalesInvoice | PurchaseInvoice;

    const discountAmount = this.#invoiceLineOf(docData)?.itemDiscountAmount;

    return discountAmount;
  }

  async getItemDiscountPercent() {
    const docData = (await this.fyo.doc.getDoc(
      this.parentSchemaName == ModelNameEnum.Shipment
        ? ModelNameEnum.SalesInvoice
        : ModelNameEnum.PurchaseInvoice,
      this.parentdoc?.backReference
    )) as SalesInvoice | PurchaseInvoice;

    const discountPercent = this.#invoiceLineOf(docData)?.itemDiscountPercent;

    return discountPercent;
  }

  formulas: FormulaMap = {
    // Pacioli (#42 P2): a shipment line's own cost centre, else its item's
    // default, for the cost of sales it posts (a receipt posts no income or
    // expense row); never changed once the shipment is posted.
    costCenter: {
      formula: async () => {
        // A return carries what its source line had (getReturnDoc and a
        // note's goods return copy it), never a default (verifier-2 r75).
        // A line made from an invoice (backReference) keeps that invoice
        // line's centre, none included: the invoice decides, so cost of
        // sales follows the sale (core-dev-2 core2 r83, lead core-task
        // r71b; stockLinkChecks refuses a line on any other).
        if (
          this.costCenter ||
          this.parentdoc?.returnAgainst ||
          this.parentdoc?.backReference ||
          this.parentdoc?.schemaName !== 'Shipment' ||
          (await isPostedInDb(this.parentdoc))
        ) {
          return undefined;
        }
        return (
          (await defaultCostCenterFor(this.fyo, {
            item: this.item,
            hasAccount: false,
          })) ?? undefined
        );
      },
      dependsOn: ['item'],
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
        if (fieldname === 'quantity' || fieldname === 'unit') {
          return this.unit;
        }

        return (await this.fyo.getValue(
          'Item',
          this.item as string,
          'unit'
        )) as string;
      },
      dependsOn: ['item', 'unit'],
    },
    transferQuantity: {
      formula: async (fieldname) => {
        if (this.unit === this.transferUnit) {
          return this.quantity;
        }

        // Pacioli (lead r9 item 5a): the stock quantity entered directly on
        // a line in another unit is converted (24 units = 2 Box at 12);
        // Frappe Books copied it (7 units = 7 Box). One that doesn't divide
        // is left, and the line is refused at save (validateLineUnits).
        if (
          fieldname === 'quantity' &&
          typeof this.quantity === 'number' &&
          typeof this.unitConversionFactor === 'number'
        ) {
          return (
            (await quantityInTransferUnit(
              this.fyo,
              this.quantity,
              this.unitConversionFactor,
              this.transferUnit as string
            )) ??
            this.transferQuantity ??
            1
          );
        }

        return this.transferQuantity ?? 1;
      },
      dependsOn: ['item', 'quantity'],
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

        // Pacioli (#17, #18): a change of unit (or factor) moves the
        // quantity too, as InvoiceItem does; Frappe Books recomputed it on a
        // change of transferQuantity only, so 1 Box entered over a default
        // quantity of 1 stayed 1 unit.
        // This formula runs before the factor's, so on a change of unit
        // it reads the new unit's row itself.
        const factor =
          fieldname === 'transferUnit'
            ? this.unit === this.transferUnit
              ? 1
              : await conversionFactorOf(
                  this.fyo,
                  this.item,
                  this.transferUnit as string
                )
            : this.unitConversionFactor;
        if (
          (fieldname === 'transferQuantity' ||
            fieldname === 'transferUnit' ||
            fieldname === 'unitConversionFactor') &&
          typeof this.transferQuantity === 'number' &&
          typeof factor === 'number'
        ) {
          quantity = this.transferQuantity * factor;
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
        'isReturn',
      ],
    },
    unitConversionFactor: {
      formula: async () => {
        if (this.unit === this.transferUnit) {
          return 1;
        }

        // Pacioli (#17, #18): the row for the line's unit; Frappe Books
        // took the item's first row whatever the unit. With none, the line
        // is refused at save (validateLineUnits), not given the first row
        // or 1.
        return await conversionFactorOf(
          this.fyo,
          this.item!,
          this.transferUnit as string
        );
      },
      dependsOn: ['transferUnit'],
    },
    hsnCode: {
      formula: async () =>
        (await this.fyo.getValue(
          'Item',
          this.item as string,
          'hsnCode'
        )) as string,
      dependsOn: ['item'],
    },
    amount: {
      formula: () => {
        return this.rate?.mul(this.quantity ?? 0) ?? this.fyo.pesa(0);
      },
      dependsOn: ['rate', 'quantity'],
    },
    itemDiscountAmount: {
      formula: async () => {
        return await this.getItemDiscountAmount();
      },
      dependsOn: ['items'],
    },
    itemDiscountPercent: {
      formula: () => this.getItemDiscountPercent(),
      dependsOn: ['items'],
    },
    rate: {
      formula: async () => {
        const rate = (await this.fyo.getValue(
          'Item',
          this.item as string,
          'rate'
        )) as undefined | Money;

        if (!rate?.float && this.rate?.float) {
          return this.rate;
        }

        return rate ?? this.fyo.pesa(0);
      },
      dependsOn: ['item'],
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
    location: {
      formula: () => {
        if (this.location) {
          return;
        }

        const defaultLocation =
          this.fyo.singles.InventorySettings?.defaultLocation;

        if (defaultLocation && !this.location) {
          return defaultLocation;
        }
      },
    },
    serialNumber: {
      formula: async () => {
        if (this.serialNumber) {
          return this.serialNumber;
        }

        if (!this.item || !this.parentdoc?.backReference) {
          return undefined;
        }

        const hasSerialNumber = await this.fyo.getValue(
          ModelNameEnum.Item,
          this.item,
          'hasSerialNumber'
        );

        if (!hasSerialNumber) {
          return undefined;
        }

        const quantity = Math.abs(this.quantity ?? 0);
        if (quantity <= 0) {
          return undefined;
        }

        try {
          if (
            !this.isSales &&
            this.parentdoc?.schemaName === ModelNameEnum.PurchaseReceipt
          ) {
            const serialNumbers = await generateSerialNumbersForItem(
              this.fyo,
              this.item,
              quantity
            );

            if (serialNumbers) {
              return serialNumbers;
            }
          }

          if (
            this.isSales &&
            this.parentdoc?.schemaName === ModelNameEnum.Shipment
          ) {
            const salesInvoice = (await this.fyo.doc.getDoc(
              ModelNameEnum.SalesInvoice,
              this.parentdoc.backReference
            )) as SalesInvoice;

            const invoiceItem = this.#invoiceLineOf(salesInvoice);

            if (invoiceItem?.serialNumber) {
              return invoiceItem.serialNumber as string;
            }

            const serialNumbers = await getExistingActiveSerialNumbersForItem(
              this.fyo,
              this.item,
              quantity
            );

            if (serialNumbers) {
              return serialNumbers;
            }
          }
        } catch (error) {}

        return undefined;
      },
      dependsOn: ['item', 'quantity'],
    },
  };

  validations: ValidationMap = {
    transferUnit: async (value: DocValue) => {
      if (!this.item) {
        return;
      }

      // Pacioli (lead r9 item 5b): the stock unit itself needs no row
      // (factor 1), as on invoice lines.
      if (value === this.unit) {
        return;
      }

      const item = await this.fyo.db.getAll(ModelNameEnum.UOMConversionItem, {
        fields: ['parent'],
        filters: { uom: value as string, parent: this.item },
      });

      if (item.length < 1)
        throw new ValidationError(
          this.fyo.t`Transfer Unit ${
            value as string
          } is not applicable for Item ${this.item}`
        );
    },
  };

  // Issue 190: not the schema's "Unit", so a line made in one go (from an
  // invoice or an order) that names no unit takes its item's own.
  // Its quantity as entered is the line's own too, not the schema's 1.
  static defaults: DefaultMap = {
    transferUnit: () => undefined,
    transferQuantity: () => undefined,
  };

  static filters: FiltersMap = {
    item: (doc: Doc) => {
      let itemNotFor = 'Sales';
      if (doc.isSales) {
        itemNotFor = 'Purchases';
      }

      return { for: ['not in', [itemNotFor]], trackItem: true };
    },
  };

  override hidden: HiddenMap = {
    itemDiscountAmount: () => {
      if (this.itemDiscountAmount && !this.itemDiscountAmount?.isZero()) {
        return false;
      }

      return true;
    },
    itemDiscountPercent: () => !this.itemDiscountPercent,
    batch: () => !this.fyo.singles.InventorySettings?.enableBatches,
    serialNumber: () => !this.fyo.singles.InventorySettings?.enableSerialNumber,
    transferUnit: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
    transferQuantity: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
    unitConversionFactor: () =>
      !this.fyo.singles.InventorySettings?.enableUomConversions,
  };
}
