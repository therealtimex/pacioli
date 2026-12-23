import { companyTodaySync } from 'models/companyTimeZone';
import {
  AccountRootType,
  AccountRootTypeEnum,
} from './baseModels/Account/types';
import {
  Action,
  ColumnConfig,
  DocStatus,
  LeadStatus,
  RenderData,
} from 'fyo/model/types';
import { Fyo, t } from 'fyo';
import { InvoiceStatus, ModelNameEnum } from './types';

import {
  ApplicableCouponCodes,
  ApplicablePricingRules,
} from './baseModels/Invoice/types';
import { AppliedCouponCodes } from './baseModels/AppliedCouponCodes/AppliedCouponCodes';
import { CollectionRulesItems } from './baseModels/CollectionRulesItems/CollectionRulesItems';
import { CouponCode } from './baseModels/CouponCode/CouponCode';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { Doc } from 'fyo/model/doc';
import { Invoice } from './baseModels/Invoice/Invoice';
import { Lead } from './baseModels/Lead/Lead';
import { LoyaltyProgram } from './baseModels/LoyaltyProgram/LoyaltyProgram';
import { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { Party } from './baseModels/Party/Party';
import { PricingRule } from './baseModels/PricingRule/PricingRule';
import { Router } from 'vue-router';
import { Item } from 'models/baseModels/Item/Item';
import { SalesInvoice } from './baseModels/SalesInvoice/SalesInvoice';
import { SalesQuote } from './baseModels/SalesQuote/SalesQuote';
import { leftToTransfer } from './inventory/quantities';
import { StockMovement } from './inventory/StockMovement';
import { StockTransfer } from './inventory/StockTransfer';
import { ValidationError } from 'fyo/utils/errors';
import { isPesa } from 'fyo/utils';
import { numberSeriesDefaultsMap } from './baseModels/Defaults/Defaults';
import { safeParseFloat } from 'utils/index';
import { PriceList } from './baseModels/PriceList/PriceList';
import { InvoiceItem } from './baseModels/InvoiceItem/InvoiceItem';
import { SalesInvoiceItem } from './baseModels/SalesInvoiceItem/SalesInvoiceItem';
import {
  ItemQtyMap,
  ItemVisibility,
  POSItem,
} from 'models/inventory/Point of Sale/types';
import { ValuationMethod } from './inventory/types';
import {
  getRawStockLedgerEntries,
  getStockBalanceEntries,
  getStockLedgerEntries,
} from 'reports/inventory/helpers';
import {
  generateSerialNumbersForItem,
  generateBatchForItem,
} from './inventory/helpers';

export function getQuoteActions(
  fyo: Fyo,
  schemaName: ModelNameEnum.SalesQuote
): Action[] {
  return [getMakeInvoiceAction(fyo, schemaName)];
}

export function getLeadActions(fyo: Fyo): Action[] {
  return [getCreateCustomerAction(fyo), getSalesQuoteAction(fyo)];
}

export function getInvoiceActions(
  fyo: Fyo,
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice
): Action[] {
  return [
    getMakePaymentAction(fyo),
    getMakeStockTransferAction(fyo, schemaName),
    getLedgerLinkAction(fyo),
    getMakeReturnDocAction(fyo),
  ];
}

export async function getItemQtyMap(doc: SalesInvoice): Promise<ItemQtyMap> {
  const itemQtyMap: ItemQtyMap = {};
  const valuationMethod =
    (doc.fyo.singles.InventorySettings?.valuationMethod as ValuationMethod) ??
    ValuationMethod.FIFO;

  const rawSLEs = await getRawStockLedgerEntries(doc.fyo);
  const rawData = getStockLedgerEntries(rawSLEs, valuationMethod);

  const posProfileName = doc.fyo.singles.POSSettings?.posProfile;
  let inventoryLocation: string | undefined;

  if (posProfileName) {
    const posProfile = await doc.fyo.doc.getDoc(
      ModelNameEnum.POSProfile,
      posProfileName as string
    );

    inventoryLocation = posProfile?.inventory as string | undefined;
  } else {
    inventoryLocation = doc.fyo.singles.POSSettings?.inventory;
  }

  const stockBalance = getStockBalanceEntries(rawData, {
    location: inventoryLocation,
  });

  for (const row of stockBalance) {
    if (!itemQtyMap[row.item]) {
      itemQtyMap[row.item] = { availableQty: 0 };
    }

    if (row.batch) {
      itemQtyMap[row.item][row.batch] = row.balanceQuantity;
    }

    itemQtyMap[row.item]!.availableQty += row.balanceQuantity;
  }
  return itemQtyMap;
}

export async function getItemVisibility(fyo: Fyo): Promise<ItemVisibility> {
  const posProfileName = fyo.singles.POSSettings?.posProfile as string;
  const enableERPNextSync = fyo.singles.AccountingSettings?.enableERPNextSync;

  if (enableERPNextSync) {
    return fyo.singles.POSSettings?.itemVisibilityERP as ItemVisibility;
  }

  if (posProfileName) {
    const posProfile = await fyo.doc.getDoc(
      ModelNameEnum.POSProfile,
      posProfileName
    );
    return posProfile?.itemVisibility as ItemVisibility;
  }

  return fyo.singles.POSSettings?.itemVisibility as ItemVisibility;
}

export function getStockTransferActions(
  fyo: Fyo,
  schemaName: ModelNameEnum.Shipment | ModelNameEnum.PurchaseReceipt
): Action[] {
  return [
    getMakeInvoiceAction(fyo, schemaName),
    getLedgerLinkAction(fyo, false),
    getLedgerLinkAction(fyo, true),
    getMakeReturnDocAction(fyo),
  ];
}

export function getMakeStockTransferAction(
  fyo: Fyo,
  schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice
): Action {
  let label = fyo.t`Shipment`;
  if (schemaName === ModelNameEnum.PurchaseInvoice) {
    label = fyo.t`Purchase Receipt`;
  }

  return {
    label,
    group: fyo.t`Create`,
    condition: (doc: Doc) => doc.isSubmitted && !!leftToTransfer(doc),
    action: async (doc: Doc, router) => {
      const transfer = await (doc as Invoice).getStockTransfer();
      if (!transfer || !transfer.name) {
        return;
      }

      await router.push(`/edit/${transfer.schemaName}/${transfer.name}`);
    },
  };
}

export function getMakeInvoiceAction(
  fyo: Fyo,
  schemaName:
    | ModelNameEnum.Shipment
    | ModelNameEnum.PurchaseReceipt
    | ModelNameEnum.SalesQuote
): Action {
  let label = fyo.t`Sales Invoice`;
  if (schemaName === ModelNameEnum.PurchaseReceipt) {
    label = fyo.t`Purchase Invoice`;
  }

  return {
    label,
    group: fyo.t`Create`,
    condition: (doc: Doc) => {
      if (schemaName === ModelNameEnum.SalesQuote) {
        return doc.isSubmitted;
      } else {
        return doc.isSubmitted && !doc.backReference;
      }
    },
    action: async (doc: Doc, router) => {
      const invoice = await (doc as SalesQuote | StockTransfer).getInvoice();
      if (!invoice || !invoice.name) {
        return;
      }

      await router.push(`/edit/${invoice.schemaName}/${invoice.name}`);
    },
  };
}

export function getCreateCustomerAction(fyo: Fyo): Action {
  return {
    group: fyo.t`Create`,
    label: fyo.t`Customer`,
    condition: (doc: Doc) => !doc.notInserted,
    action: async (doc: Doc, router) => {
      const customerData = (doc as Lead).createCustomer();

      if (!customerData.name) {
        return;
      }
      await router.push(`/edit/Party/${customerData.name}`);
    },
  };
}

export function getSalesQuoteAction(fyo: Fyo): Action {
  return {
    group: fyo.t`Create`,
    label: fyo.t`Sales Quote`,
    condition: (doc: Doc) => !doc.notInserted,
    action: async (doc, router) => {
      const salesQuoteData = (doc as Lead).createSalesQuote();
      if (!salesQuoteData.name) {
        return;
      }
      await router.push(`/edit/SalesQuote/${salesQuoteData.name}`);
    },
  };
}

export function getMakePaymentAction(fyo: Fyo): Action {
  return {
    label: fyo.t`Payment`,
    group: fyo.t`Create`,
    condition: (doc: Doc) =>
      doc.isSubmitted && !(doc.outstandingAmount as Money).isZero(),
    action: async (doc, router) => {
      const schemaName = doc.schema.name;
      const payment = (doc as Invoice).getPayment();
      if (!payment) {
        return;
      }

      await payment?.set('referenceType', schemaName);
      const currentRoute = router.currentRoute.value.fullPath;
      payment.once('afterSync', async () => {
        await payment.submit();
        await doc.load();
        await router.push(currentRoute);
      });

      // The desktop app opened the draft in its quick-edit panel here
      // (removed with the desktop app, Spike 07).
      await payment.runFormulas();
    },
  };
}

export function getLedgerLinkAction(fyo: Fyo, isStock = false): Action {
  let label = fyo.t`Accounting Entries`;
  let reportClassName: 'GeneralLedger' | 'StockLedger' = 'GeneralLedger';

  if (isStock) {
    label = fyo.t`Stock Entries`;
    reportClassName = 'StockLedger';
  }

  return {
    label,
    group: fyo.t`View`,
    condition: (doc: Doc) => doc.isSubmitted,
    action: async (doc: Doc, router: Router) => {
      const route = getLedgerLink(doc, reportClassName);
      await router.push(route);
    },
  };
}

export function getLedgerLink(
  doc: Doc,
  reportClassName: 'GeneralLedger' | 'StockLedger'
) {
  return {
    name: 'Report',
    params: {
      reportClassName,
    },
    query: {
      defaultFilters: JSON.stringify({
        referenceType: doc.schemaName,
        referenceName: doc.name,
      }),
    },
  };
}
export function getMakeReturnDocAction(fyo: Fyo): Action {
  return {
    label: fyo.t`Return`,
    group: fyo.t`Create`,
    condition: (doc: Doc) =>
      (!!fyo.singles.AccountingSettings?.enableInvoiceReturns ||
        !!fyo.singles.InventorySettings?.enableStockReturns) &&
      doc.isSubmitted &&
      !doc.isReturn,
    action: async (doc: Doc, router) => {
      let returnDoc: Invoice | StockTransfer | undefined;

      if (doc instanceof Invoice || doc instanceof StockTransfer) {
        returnDoc = await doc.getReturnDoc();
      }

      if (!returnDoc || !returnDoc.name) {
        return;
      }

      await router.push(`/edit/${doc.schemaName}/${returnDoc.name}`);
    },
  };
}

export function getTransactionStatusColumn(): ColumnConfig {
  return {
    label: t`Status`,
    fieldname: 'status',
    fieldtype: 'Select',
    render(doc) {
      const status = getDocStatus(doc) as InvoiceStatus;
      const color = statusColor[status] ?? 'gray';
      const label = getStatusText(status);

      return {
        template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
        metadata: {
          status,
          color,
          label,
        },
      };
    },
  };
}

export function getLeadStatusColumn(): ColumnConfig {
  return {
    label: t`Status`,
    fieldname: 'status',
    fieldtype: 'Select',
    render(doc) {
      const status = getLeadStatus(doc) as LeadStatus;
      const color = statusColor[status] ?? 'gray';
      const label = getStatusTextOfLead(status);

      return {
        template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
      };
    },
  };
}

export const statusColor: Record<
  DocStatus | InvoiceStatus | LeadStatus,
  string | undefined
> = {
  '': 'gray',
  Draft: 'gray',
  Open: 'gray',
  Replied: 'yellow',
  Opportunity: 'yellow',
  Unpaid: 'orange',
  Paid: 'green',
  PartlyPaid: 'yellow',
  Interested: 'yellow',
  Converted: 'green',
  Quotation: 'green',
  Saved: 'blue',
  NotSaved: 'gray',
  Submitted: 'green',
  Cancelled: 'red',
  DonotContact: 'red',
  Return: 'lime',
  ReturnIssued: 'lime',
};

export function getStatusText(status: DocStatus | InvoiceStatus): string {
  switch (status) {
    case 'Draft':
      return t`Draft`;
    case 'Saved':
      return t`Saved`;
    case 'NotSaved':
      return t`Not Saved`;
    case 'Submitted':
      return t`Submitted`;
    case 'Cancelled':
      return t`Cancelled`;
    case 'Paid':
      return t`Paid`;
    case 'Unpaid':
      return t`Unpaid`;
    case 'PartlyPaid':
      return t`Partly Paid`;
    case 'Return':
      return t`Return`;
    case 'ReturnIssued':
      return t`Return Issued`;
    default:
      return '';
  }
}

export function getStatusTextOfLead(status: LeadStatus): string {
  switch (status) {
    case 'Open':
      return t`Open`;
    case 'Replied':
      return t`Replied`;
    case 'Opportunity':
      return t`Opportunity`;
    case 'Interested':
      return t`Interested`;
    case 'Converted':
      return t`Converted`;
    case 'Quotation':
      return t`Quotation`;
    case 'DonotContact':
      return t`Do not Contact`;
    default:
      return '';
  }
}

export function getLeadStatus(
  doc?: Lead | Doc | RenderData
): LeadStatus | DocStatus {
  if (!doc) {
    return '';
  }

  return doc.status as LeadStatus;
}

export function getDocStatus(
  doc?: RenderData | Doc
): DocStatus | InvoiceStatus {
  if (!doc) {
    return '';
  }

  if (doc.notInserted) {
    return 'Draft';
  }

  if (doc.dirty) {
    return 'NotSaved';
  }

  if (!doc.schema?.isSubmittable) {
    return 'Saved';
  }

  return getSubmittableDocStatus(doc);
}

function getSubmittableDocStatus(doc: RenderData | Doc) {
  if (
    [ModelNameEnum.SalesInvoice, ModelNameEnum.PurchaseInvoice].includes(
      doc.schema.name as ModelNameEnum
    )
  ) {
    return getInvoiceStatus(doc);
  }

  if (
    [ModelNameEnum.Shipment, ModelNameEnum.PurchaseReceipt].includes(
      doc.schema.name as ModelNameEnum
    )
  ) {
    if (!!doc.returnAgainst && doc.submitted && !doc.cancelled) {
      return 'Return';
    }

    if (doc.isReturned && doc.submitted && !doc.cancelled) {
      return 'ReturnIssued';
    }
  }

  /**
   * SalesQuote extends Invoice but should never show payment-related
   * statuses (Paid, Unpaid, etc.) since quotes cannot be paid.
   * Return early with simple submitted/cancelled/saved statuses.
   */
  if (!!doc.submitted && !doc.cancelled) {
    return 'Submitted';
  }

  if (!!doc.submitted && !!doc.cancelled) {
    return 'Cancelled';
  }

  return 'Saved';
}

export function getInvoiceStatus(doc: RenderData | Doc): InvoiceStatus {
  if (doc.submitted && !doc.cancelled && doc.returnAgainst) {
    return 'Return';
  }

  if (doc.submitted && !doc.cancelled && doc.isReturned) {
    return 'ReturnIssued';
  }

  if (
    doc.submitted &&
    !doc.cancelled &&
    (doc.outstandingAmount as Money).isZero()
  ) {
    return 'Paid';
  }

  if (
    doc.submitted &&
    !doc.cancelled &&
    (doc.outstandingAmount as Money).eq(doc.baseGrandTotal as Money)
  ) {
    return 'Unpaid';
  }

  if (doc.cancelled) {
    return 'Cancelled';
  }

  if (
    doc.submitted &&
    !doc.isCancelled &&
    (doc.outstandingAmount as Money).isPositive() &&
    (doc.outstandingAmount as Money).neq(doc.baseGrandTotal as Money)
  ) {
    return 'PartlyPaid';
  }

  return 'Saved';
}

export function getSerialNumberStatusColumn(): ColumnConfig {
  return {
    label: t`Status`,
    fieldname: 'status',
    fieldtype: 'Select',
    render(doc) {
      let status = doc.status;
      if (typeof status !== 'string') {
        status = 'Inactive';
      }

      const color = serialNumberStatusColor[status] ?? 'gray';
      const label = getSerialNumberStatusText(status);

      return {
        template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
      };
    },
  };
}

export const serialNumberStatusColor: Record<string, string | undefined> = {
  Inactive: 'gray',
  Active: 'green',
  Delivered: 'blue',
};

export function getSerialNumberStatusText(status: string): string {
  switch (status) {
    case 'Inactive':
      return t`Inactive`;
    case 'Active':
      return t`Active`;
    case 'Delivered':
      return t`Delivered`;
    default:
      return t`Inactive`;
  }
}

export function getPriceListStatusColumn(): ColumnConfig {
  return {
    label: t`Enabled For`,
    fieldname: 'enabledFor',
    fieldtype: 'Select',
    render({ isSales, isPurchase }) {
      let status = t`None`;

      if (isSales && isPurchase) {
        status = t`Sales and Purchase`;
      } else if (isSales) {
        status = t`Sales`;
      } else if (isPurchase) {
        status = t`Purchase`;
      }

      return {
        template: `<Badge class="text-xs" color="gray">${status}</Badge>`,
      };
    },
  };
}

export function getIsDocEnabledColumn(): ColumnConfig {
  return {
    label: t`Enabled`,
    fieldname: 'enabled',
    fieldtype: 'Data',
    render(doc) {
      let status = t`Disabled`;
      let color = 'orange';
      if (doc.isEnabled) {
        status = t`Enabled`;
        color = 'green';
      }

      return {
        template: `<Badge class="text-xs" color="${color}">${status}</Badge>`,
      };
    },
  };
}

export async function getExchangeRate({
  fromCurrency,
  toCurrency,
  date,
}: {
  fromCurrency: string;
  toCurrency: string;
  /** Issue 224: the day, given by the caller (the company's, not the machine's). */
  date: string;
}) {
  if (!fetch) {
    return 1;
  }

  const cacheKey = `currencyExchangeRate:${date}:${fromCurrency}:${toCurrency}`;

  let exchangeRate = 0;
  if (localStorage) {
    exchangeRate = safeParseFloat(localStorage.getItem(cacheKey) as string);
  }

  if (exchangeRate && exchangeRate !== 1) {
    return exchangeRate;
  }

  try {
    const res = await fetch(
      `https://api.vatcomply.com/rates?date=${date}&base=${fromCurrency}&symbols=${toCurrency}`
    );
    const data = (await res.json()) as {
      base: string;
      data: string;
      rates: Record<string, number>;
    };
    exchangeRate = data.rates[toCurrency];
  } catch (error) {
    exchangeRate ??= 1;
  }

  if (localStorage) {
    localStorage.setItem(cacheKey, String(exchangeRate));
  }

  return exchangeRate;
}

export function isCredit(rootType: AccountRootType) {
  switch (rootType) {
    case AccountRootTypeEnum.Asset:
      return false;
    case AccountRootTypeEnum.Liability:
      return true;
    case AccountRootTypeEnum.Equity:
      return true;
    case AccountRootTypeEnum.Expense:
      return false;
    case AccountRootTypeEnum.Income:
      return true;
    default:
      return true;
  }
}

export function getNumberSeries(schemaName: string, fyo: Fyo) {
  const numberSeriesKey = numberSeriesDefaultsMap[schemaName];
  if (!numberSeriesKey) {
    return undefined;
  }

  const defaults = fyo.singles.Defaults;
  const field = fyo.getField(schemaName, 'numberSeries');
  const value = defaults?.[numberSeriesKey] as string | undefined;
  return value ?? (field?.default as string | undefined);
}

export function getDocStatusListColumn(): ColumnConfig {
  return {
    label: t`Status`,
    fieldname: 'status',
    fieldtype: 'Select',
    render(doc) {
      const status = getDocStatus(doc);
      const color = statusColor[status] ?? 'gray';
      const label = getStatusText(status);

      return {
        template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
        metadata: {
          status,
          color,
          label,
        },
      };
    },
  };
}

export function getLoyaltyProgramStatusColumn(): ColumnConfig {
  return {
    label: t`Status`,
    fieldname: 'status',
    fieldtype: 'Select',
    render(doc) {
      const status = getLoyaltyProgramStatus(doc);
      const color = loyaltyProgramStatusColor[status] ?? 'gray';
      const label = getLoyaltyProgramStatusText(status);

      return {
        template: `<Badge class="text-xs" color="${color}">${label}</Badge>`,
        metadata: {
          status,
          color,
          label,
        },
      };
    },
  };
}

export function getLoyaltyProgramStatus(doc?: RenderData | Doc): string {
  if (!doc) {
    return '';
  }

  const currentDate = new Date();
  currentDate.setHours(0, 0, 0, 0);

  const toDate = doc.toDate as Date;

  if (toDate && toDate <= currentDate) {
    return 'Expired';
  }

  const maximumUse = doc.maximumUse as number;
  const used = doc.used as number;

  if (maximumUse > 0 && used >= maximumUse) {
    return 'Maxed';
  }

  return 'Active';
}

export const loyaltyProgramStatusColor: Record<string, string | undefined> = {
  Active: 'green',
  Disabled: 'gray',
  Expired: 'red',
  Maxed: 'orange',
};

export function getLoyaltyProgramStatusText(status: string): string {
  switch (status) {
    case 'Active':
      return t`Active`;
    case 'Disabled':
      return t`Disabled`;
    case 'Expired':
      return t`Expired`;
    case 'Maxed':
      return t`Maxed`;
    default:
      return '';
  }
}

type ModelsWithItems = Invoice | StockTransfer | StockMovement;
export async function addItem<M extends ModelsWithItems>(name: string, doc: M) {
  if (!doc.canEdit) {
    return;
  }

  const items = (doc.items ?? []) as NonNullable<M['items']>[number][];

  let item = items.find((i) => i.item === name);
  if (item) {
    const q = item.quantity ?? 0;
    await item.set('quantity', q + 1);
    return;
  }

  await doc.append('items');
  item = doc.items?.at(-1);
  if (!item) {
    return;
  }

  await item.set('item', name);

  if (doc instanceof Invoice && !doc.isSales) {
    const batchName = await generateBatchForItem(doc.fyo, name);
    if (batchName) {
      await item.set('batch', batchName);
    }
  }

  if (
    doc instanceof StockTransfer &&
    doc.schemaName === ModelNameEnum.PurchaseReceipt
  ) {
    const serialNumbers = await generateSerialNumbersForItem(doc.fyo, name, 1);
    if (serialNumbers) {
      await item.set('serialNumber', serialNumbers);
    }
  }
}

/**
 * Upstream's points of a return: what is left of the sale's, taken for money.
 * Issue 201: only for one drafted before that was put right
 * (Invoice.isOldPointsReturn), which can't post.
 */
export async function getReturnLoyaltyPoints(doc: Invoice) {
  const returnDocs = await doc.fyo.db.getAll(doc.schemaName, {
    fields: ['name', 'loyaltyPoints'],
    filters: {
      returnAgainst: doc.returnAgainst as string,
      submitted: true,
    },
  });

  const sunvDocs = returnDocs.filter((sinvDoc) => sinvDoc.name !== doc.name);

  const totalLoyaltyPoints = sunvDocs.reduce(
    (sum, doc) => sum + Math.abs(doc.loyaltyPoints as number),
    0
  );

  const loyaltyPoints = await doc.fyo.getValue(
    ModelNameEnum.SalesInvoice,
    doc.returnAgainst as string,
    'loyaltyPoints'
  );

  return Math.abs((loyaltyPoints as number) - Math.abs(totalLoyaltyPoints));
}

export async function getReturnQtyTotal(
  doc: Invoice
): Promise<
  Record<
    string,
    number | { quantity: number; batches?: Record<string, number> }
  >
> {
  const returnDocs = await doc.fyo.db.getAll(doc.schemaName, {
    fields: ['*'],
    filters: {
      returnAgainst: doc.name as string,
    },
  });

  const returnedDocs = await Promise.all(
    returnDocs.map((d) => doc.fyo.doc.getDoc(doc.schemaName, d.name as string))
  );

  const quantitySum: Record<
    string,
    number | { quantity: number; batches?: Record<string, number> }
  > = {};

  for (const item of doc.items || []) {
    const itemName = item.item;
    const batch = item.batch;
    const qty = item.quantity as number;

    if (!itemName) {
      continue;
    }

    if (batch) {
      if (!quantitySum[itemName]) {
        quantitySum[itemName] = { quantity: qty, batches: { [batch]: qty } };
      } else {
        const entry = quantitySum[itemName] as {
          quantity: number;
          batches?: Record<string, number>;
        };
        entry.quantity += qty;
        entry.batches![batch] = (entry.batches![batch] || 0) + qty;
      }
    } else {
      quantitySum[itemName] = ((quantitySum[itemName] as number) || 0) + qty;
    }
  }

  for (const returnedDoc of returnedDocs) {
    for (const item of (returnedDoc?.items as InvoiceItem[]) || []) {
      const itemName = item.item;
      const batch = item.batch;
      const qty = Math.abs(item.quantity!);

      if (!itemName || !quantitySum[itemName]) {
        continue;
      }

      if (batch && quantitySum[itemName]) {
        const entry = quantitySum[itemName] as {
          quantity: number;
          batches?: Record<string, number>;
        };
        entry.quantity -= qty;
        if (entry.batches?.[batch]) {
          entry.batches[batch] -= qty;
        }
      } else {
        quantitySum[itemName] = (quantitySum[itemName] as number) - qty;
      }
    }
  }

  return quantitySum;
}

/** #82: earning eligibility, shared by posting and agent explanations.
 * Dates describe the invoice, never the day it happens to be posted.
 * Redeeming already earned points follows its separate rules (#16).
 */
/**
 * The program's dates and an invoice's calendar date: why it earns nothing,
 * or null when the date is within the program. The one date rule for
 * earning (core r88, from the core r84 reading): loyaltyProgramEarningStatus
 * and Invoice._createLoyaltyPointEntry both read it, by storedCalendarDate
 * (#60), so a date held at UTC midnight isn't read a day early west of UTC.
 */
export function loyaltyProgramDateRefusal(
  program: Doc,
  date: Date | string | null | undefined
) {
  const day = storedCalendarDate(date);
  const fromDate = storedCalendarDate(program.fromDate as Date | string);
  const toDate = storedCalendarDate(program.toDate as Date | string);
  if (!day || (fromDate && day < fromDate)) {
    return {
      eligible: false,
      reason: 'PROGRAM_NOT_STARTED',
      message:
        'This loyalty program starts after the invoice date; no points are earned.',
    };
  }
  if (toDate && day > toDate) {
    return {
      eligible: false,
      reason: 'PROGRAM_ENDED',
      message:
        'This loyalty program ended before the invoice date; no points are earned.',
    };
  }
  return null;
}

export function loyaltyProgramEarningStatus(program: Doc, date: Date | string) {
  const usedUp = {
    eligible: false,
    reason: 'PROGRAM_USED_UP',
    // Product/UX #82 S4 1 (lead r103): `used` counts redemptions, so the
    // limit is said in those words; "used up" as loyaltyDrift says it.
    message:
      'This loyalty program is used up: it has been redeemed as many times as it allows; invoices earn no points.',
  };
  if (!program.isEnabled) {
    // Switched off by its own use count: the limit is the reason. Any other
    // switch-off is the owner's, which wins even at the limit.
    if (program.disabledByUsage) return usedUp;
    return {
      eligible: false,
      reason: 'PROGRAM_DISABLED',
      message: 'This loyalty program is switched off; invoices earn no points.',
    };
  }
  const maximumUse = Number(program.maximumUse) || 0;
  if (maximumUse > 0 && Number(program.used) >= maximumUse) {
    return usedUp;
  }
  const outside = loyaltyProgramDateRefusal(program, date);
  if (outside) return outside;
  return {
    eligible: true,
    reason: null,
    message:
      'This loyalty program allows earning on this date; points depend on the invoice total and its tiers.',
  };
}

/**
 * When an invoice's points count from, and when they expire.
 *
 * Pacioli (#16, lead core2-task r4): points belong to the sale, so they
 * expire expiryDuration days after the invoice's date, not after the day
 * it is posted (an old invoice posted late keeps the old schedule).
 * Issue 201: those a return gives back are new ones, from its own date (or
 * the sale's, if that is later).
 */
export async function pointEntryDates(
  doc: Pick<
    Invoice,
    'fyo' | 'schemaName' | 'date' | 'isReturn' | 'returnAgainst'
  >,
  program: LoyaltyProgram
) {
  const day =
    storedCalendarDate(doc.date as Date | string) ?? companyTodaySync(doc.fyo);
  const saleDate =
    doc.isReturn && doc.returnAgainst
      ? ((await doc.fyo.getValue(doc.schemaName, doc.returnAgainst, 'date')) as
          | Date
          | string
          | undefined)
      : undefined;
  const saleDay = saleDate ? storedCalendarDate(saleDate) : undefined;
  const fromSale = !!saleDay && saleDay > day;
  const expiryDate = parseCalendarDate(fromSale ? saleDay : day);
  expiryDate.setDate(
    expiryDate.getDate() + (Number(program.expiryDuration) || 0)
  );
  return { postingDate: fromSale ? saleDate : doc.date, expiryDate };
}

/**
 * Issue 201: the last day the points a return gives back can be used; null
 * where they don't expire. They expire on their expiry date itself.
 */
export async function returnedPointsLastDay(
  ret: Invoice
): Promise<string | null> {
  const program = (await ret.fyo.doc.getDoc(
    ModelNameEnum.LoyaltyProgram,
    ret.loyaltyProgram
  )) as LoyaltyProgram;
  if (!(Number(program.expiryDuration) > 0)) return null;
  const { expiryDate } = await pointEntryDates(ret, program);
  expiryDate.setDate(expiryDate.getDate() - 1);
  return toCalendarDate(expiryDate) ?? null;
}

export async function createLoyaltyPointEntry(doc: Invoice) {
  const entry = await loyaltyPointEntryOf(doc);
  if (!entry) return;
  const newLoyaltyPointEntry = doc.fyo.doc.getNewDoc(
    ModelNameEnum.LoyaltyPointEntry,
    entry
  );
  return await newLoyaltyPointEntry.sync();
}

/**
 * The points entry posting `doc` (a sale, or a return of a redemption) would
 * make, not written; null when it makes none. createLoyaltyPointEntry writes
 * it; issue 197 reads it for a batch's drafts before they post.
 */
export async function loyaltyPointEntryOf(doc: Invoice) {
  const loyaltyProgramDoc = (await doc.fyo.doc.getDoc(
    ModelNameEnum.LoyaltyProgram,
    doc?.loyaltyProgram
  )) as LoyaltyProgram;

  // Pacioli (#16, verifier-2 r9): a redemption that posted is always
  // recorded (its points are spent: SalesInvoice.getPosting has debited
  // the program's expense account), whatever the program's state now.
  // Frappe Books returned here first for a disabled or ended program, so a
  // redemption posted after toDate was moved left no entry and its points
  // could be redeemed again. Earning is judged by the invoice's calendar
  // date, not the day it posts: an invoice dated after toDate earns
  // nothing, one dated within the program earns even if posted later.
  if (
    !doc.redeemLoyaltyPoints &&
    !loyaltyProgramEarningStatus(loyaltyProgramDoc, doc.date as Date | string)
      .eligible
  ) {
    return;
  }

  const { postingDate, expiryDate } = await pointEntryDates(
    doc,
    loyaltyProgramDoc
  );

  const amount = pointsAmountOf(doc);
  let loyaltyProgramTier;
  let loyaltyPoint: number;

  if (doc.redeemLoyaltyPoints) {
    const points = doc.loyaltyPoints || 0;
    if (doc.isReturn && !points) return;
    loyaltyPoint = doc.isReturn ? points : -points;
  } else {
    const earned = pointsEarnedOn(loyaltyProgramDoc, amount);
    if (!earned) {
      return;
    }
    loyaltyProgramTier = earned.tier;
    loyaltyPoint = earned.points;
  }

  return {
    loyaltyProgram: doc.loyaltyProgram,
    customer: doc.party,
    invoice: doc.name as string,
    postingDate,
    purchaseAmount: amount,
    expiryDate: expiryDate,
    loyaltyProgramTier: loyaltyProgramTier?.tierName,
    loyaltyPoints: loyaltyPoint,
  };
}

/**
 * Issue 290: what a sale's points and tier are counted on: its total in the
 * books' currency, at its own rate, as its ledger rows add up to. A tier's
 * minimum and a point's worth are in that currency too.
 */
function pointsAmountOf(doc: Invoice): Money {
  return (doc.isMultiCurrency ? doc.baseGrandTotal : doc.grandTotal) as Money;
}

/** The tier `amount` reaches and the points it earns; null under every tier. */
export function pointsEarnedOn(
  program: LoyaltyProgram,
  amount: Money
): { tier: CollectionRulesItems; points: number } | null {
  const tier = getLoyaltyProgramTier(program, amount);
  if (!tier) return null;
  return {
    tier,
    points: Math.round(amount?.float || 0) * (tier.collectionFactor as number),
  };
}

/** Of `earned` points, those `returned` of a sale of `total` takes back. */
export function pointsShareReturned(
  earned: number,
  returned: number,
  total: number
): number {
  return total <= 0 || returned >= total
    ? earned
    : Math.round((earned * returned) / total);
}

export async function getAddedLPWithGrandTotal(
  fyo: Fyo,
  loyaltyProgram: string,
  loyaltyPoints: number
) {
  const loyaltyProgramDoc = (await fyo.doc.getDoc(
    ModelNameEnum.LoyaltyProgram,
    loyaltyProgram
  )) as LoyaltyProgram;

  const conversionFactor = loyaltyProgramDoc.conversionFactor as number;

  return loyaltyAmountOf(fyo, loyaltyPoints, conversionFactor);
}

/**
 * Pacioli (#88, lead core2-task r103): the value of `loyaltyPoints` at
 * `conversionFactor`, rounded half away from zero to the company currency's
 * minor unit. A point value finer than that unit (333 points at 0.015 USD
 * = 4.995) stored a grand total, balance and ledger rows of 95.005 / 4.995,
 * amounts no one can pay (the table held 95.005 / 4.995; a page showed them
 * rounded, as 95.00 or 95.01): the invoice, the approval card and the
 * ledger now all use 5.00. Redemption is refused on foreign-currency
 * invoices, so the company currency is the invoice's. Whole-unit values
 * (VND) are unchanged.
 */
export function loyaltyAmountOf(
  fyo: Fyo,
  loyaltyPoints: number,
  conversionFactor: number
): Money {
  return roundedMoney(
    fyo,
    fyo.pesa((loyaltyPoints || 0) * (conversionFactor || 0))
  );
}

/** To the company currency's minor unit, half away from zero. */
export function roundedMoney(fyo: Fyo, amount: Money): Money {
  const decimals = getCurrencyMinorUnit(
    fyo.singles.SystemSettings?.currency as string | undefined
  )?.decimals;
  return decimals === undefined
    ? amount
    : roundHalfAwayFromZero(amount, decimals);
}

export function getLoyaltyProgramTier(
  loyaltyProgramData: LoyaltyProgram,
  grandTotal: Money
): CollectionRulesItems | undefined {
  if (!loyaltyProgramData.collectionRules) {
    return;
  }

  let loyaltyProgramTier: CollectionRulesItems | undefined;

  for (const row of loyaltyProgramData.collectionRules) {
    if (row.minimumTotalSpent !== undefined && row.minimumTotalSpent !== null) {
      let minimumSpent: Money;

      if (isPesa(row.minimumTotalSpent)) {
        minimumSpent = row.minimumTotalSpent;
      } else {
        minimumSpent = new Money(row.minimumTotalSpent as number);
      }

      if (minimumSpent.lte(grandTotal)) {
        if (
          !loyaltyProgramTier ||
          minimumSpent.gt(loyaltyProgramTier.minimumTotalSpent as Money)
        ) {
          loyaltyProgramTier = row;
        }
      }
    }
  }
  return loyaltyProgramTier;
}

/**
 * Pacioli (#16): a customer's loyalty points as lots and redemptions, for
 * replaying (lead core2-task r5; back-dating fix, lead s08 loyalty-backdate).
 *
 * - Earning lots: a customer's entries from invoices that do not redeem,
 *   grouped by the date earned and the expiry date. Returns and cancels reverse with the dates of
 *   what they reverse, so they net into the lot. A lot whose expiry is not
 *   after its posting date (expiryDuration 0) never expires. A lot can be
 *   used from its posting date until the day before its expiry date (on the
 *   expiry date itself it has expired).
 *   Issue 201: so is what a return of a redeeming sale gives back.
 * - Redemptions: the entries of a redeeming invoice net to what it redeems
 *   (less what it earns; a cancel's reversal nets it to 0), dated on its
 *   earliest entry.
 *
 * Every posted entry counts, whatever its date: a redemption dated before
 * a later-dated one must not spend the points that one uses.
 */
export interface LoyaltyLot {
  posted: string;
  expiry: string | null;
  points: number;
}
export interface LoyaltyRedemption {
  invoice: string;
  date: string;
  points: number;
}

/** What tells a customer's lots apart. */
export const lotKey = (l: Pick<LoyaltyLot, 'posted' | 'expiry'>) =>
  `${l.posted}|${l.expiry ?? 'never'}`;

type LotEntry = Pick<
  PointEntryRow,
  'invoice' | 'loyaltyPoints' | 'expiryDate' | 'postingDate'
>;
export interface PointEntryChange {
  /** Entries to leave out. */
  without?: (e: LotEntry) => boolean;
  /** Entries not made yet. */
  plus?: LotEntry[];
}

const customerPointEntries = async (fyo: Fyo, party: string) =>
  (await fyo.db.getAll(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['invoice', 'loyaltyPoints', 'expiryDate', 'postingDate'],
    filters: { customer: party },
  })) as LotEntry[];

/** Of `invoices`, the sales that redeem points (their entries are uses). */
async function redeemingSales(fyo: Fyo, invoices: string[]) {
  return new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name', 'redeemLoyaltyPoints', 'returnAgainst'],
        filters: { name: ['in', invoices] },
      })) as {
        name: string;
        redeemLoyaltyPoints?: unknown;
        returnAgainst?: unknown;
      }[]
    )
      .filter((r) => r.redeemLoyaltyPoints && !r.returnAgainst)
      .map((r) => r.name)
  );
}

/** Issue 197: a customer's point entries and which invoices redeem, read once. */
export interface LoyaltyRead {
  entries: LotEntry[];
  redeeming: Set<string>;
}

/** The same, with `also` (drafts not posted yet) among the invoices asked. */
export async function readLoyaltyEntries(
  fyo: Fyo,
  party: string,
  also: string[] = []
): Promise<LoyaltyRead> {
  const entries = await customerPointEntries(fyo, party);
  return {
    entries,
    redeeming: await redeemingSales(fyo, [
      ...new Set([...entries.map((e) => e.invoice), ...also]),
    ]),
  };
}

export async function loyaltyLotsOf(
  fyo: Fyo,
  party: string,
  /** Issues 201, 197: the entries as they would be, or were. */
  change: PointEntryChange = {},
  /** Issue 197: read once (readLoyaltyEntries), for many changes. */
  read?: LoyaltyRead
): Promise<{ lots: LoyaltyLot[]; redemptions: LoyaltyRedemption[] }> {
  const all = read?.entries ?? (await customerPointEntries(fyo, party));
  const { without, plus = [] } = change;
  const entries = [
    ...(without ? all.filter((e) => !without(e)) : all),
    ...plus,
  ];
  if (!entries.length) {
    return { lots: [], redemptions: [] };
  }

  const redeeming =
    read?.redeeming ??
    (await redeemingSales(fyo, [...new Set(entries.map((e) => e.invoice))]));

  const day = (d: unknown) => storedCalendarDate(d as Date | string) ?? '';
  const lots = new Map<string, LoyaltyLot>();
  const used = new Map<string, LoyaltyRedemption>();
  for (const e of entries) {
    const posted = day(e.postingDate);
    if (!posted) {
      continue;
    }
    const points = Number(e.loyaltyPoints || 0);
    if (redeeming.has(e.invoice)) {
      const prev = used.get(e.invoice);
      used.set(e.invoice, {
        invoice: e.invoice,
        date: prev && prev.date < posted ? prev.date : posted,
        points: (prev?.points ?? 0) - points,
      });
      continue;
    }
    const expiryDay = day(e.expiryDate);
    const expiry = expiryDay && expiryDay > posted ? expiryDay : null;
    // A lot per earning date and expiry (verifier-2 r17): two earnings
    // expiring on the same day but earned on different days stay apart,
    // so neither is valid before its own earning. Returns and cancels
    // carry the dates of what they reverse, so they net into its lot.
    const key = lotKey({ posted, expiry });
    const lot = lots.get(key);
    lots.set(key, {
      posted,
      expiry,
      points: (lot?.points ?? 0) + points,
    });
  }
  return {
    lots: [...lots.values()].sort((a, b) => {
      const ea = a.expiry ?? '9999';
      const eb = b.expiry ?? '9999';
      return ea < eb ? -1 : ea > eb ? 1 : a.posted < b.posted ? -1 : 1;
    }),
    redemptions: [...used.values()].filter((r) => r.points > 0),
  };
}

export interface LoyaltyReplay {
  /** Per redemption, the points its valid lots could not cover. */
  short: Map<string, number>;
  /** Per redemption, the lots it drew on. */
  drawn: Map<string, LoyaltyLot[]>;
}

/**
 * Replays redemptions in date order (a candidate after the posted ones of
 * its date), each taking the lots valid on its own date, the earliest
 * expiry first: the greedy order that covers the most for points tied to
 * a date and lots valid over an interval.
 */
export function replayLoyaltyRedemptions(
  lots: LoyaltyLot[],
  redemptions: LoyaltyRedemption[],
  candidate?: LoyaltyRedemption
): LoyaltyReplay {
  const left = lots.map((l) => ({ lot: l, left: l.points }));
  const all = candidate ? [...redemptions, candidate] : [...redemptions];
  const order = (r: LoyaltyRedemption) => (r === candidate ? 1 : 0);
  all.sort((a, b) =>
    a.date < b.date
      ? -1
      : a.date > b.date
      ? 1
      : order(a) - order(b) || (a.invoice < b.invoice ? -1 : 1)
  );
  const short = new Map<string, number>();
  const drawn = new Map<string, LoyaltyLot[]>();
  for (const r of all) {
    let need = r.points;
    const from: LoyaltyLot[] = [];
    for (const l of left) {
      if (need <= 0) {
        break;
      }
      if (
        l.lot.posted > r.date ||
        (l.lot.expiry && l.lot.expiry <= r.date) ||
        l.left <= 0
      ) {
        continue;
      }
      const take = Math.min(need, l.left);
      l.left -= take;
      need -= take;
      from.push(l.lot);
    }
    drawn.set(r.invoice, from);
    if (need > 0) {
      short.set(r.invoice, need);
    }
  }
  return { short, drawn };
}

const totalShort = (r: LoyaltyReplay) =>
  [...r.short.values()].reduce((a, v) => a + v, 0);

/**
 * Pacioli (#16): the points a customer can redeem on `asOf` (YYYY-MM-DD),
 * given everything posted: the most a redemption dated `asOf` can take
 * while every posted redemption, earlier or later, stays covered. Points
 * expired on or before that day do not count; earned points stay recorded
 * (LoyaltyPointEntry and Party.loyaltyPoints are unchanged).
 */
export async function redeemableLoyaltyPoints(
  fyo: Fyo,
  party: string,
  asOf: string,
  options: { pendingSession?: string } = {}
): Promise<number> {
  const { lots, redemptions } = await loyaltyLotsOf(fyo, party);
  // Pacioli (#21, lead r11 item 6): a till session's pending redemptions
  // are spent already.
  const pending = options.pendingSession
    ? await pendingSessionRedemptions(fyo, party, options.pendingSession)
    : [];
  return redeemableIn(lots, [...redemptions, ...pending], asOf);
}

/**
 * Issue 197: the points redeemable on `asOf`, and the lots (lotKey) that
 * redeeming them all would draw on: the others are used, held for a later
 * redemption, or not valid that day.
 */
export async function redeemableLoyaltyLots(
  fyo: Fyo,
  party: string,
  asOf: string
): Promise<{ points: number; lots: Set<string> }> {
  const { lots, redemptions } = await loyaltyLotsOf(fyo, party);
  const points = redeemableIn(lots, redemptions, asOf);
  const all = { invoice: CANDIDATE, date: asOf, points };
  const { drawn } = replayLoyaltyRedemptions(lots, redemptions, all);
  return { points, lots: new Set((drawn.get(CANDIDATE) ?? []).map(lotKey)) };
}

/**
 * The loyalty redemptions of a till session's pending sales for `party`
 * (other than `except`), as if posted.
 */
export async function pendingSessionRedemptions(
  fyo: Fyo,
  party: string,
  session: string,
  except?: string
): Promise<LoyaltyRedemption[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'date', 'loyaltyPoints', 'redeemLoyaltyPoints'],
    filters: {
      tillSession: session,
      party,
      submitted: false,
      cancelled: false,
    },
  })) as Record<string, unknown>[];
  return rows
    .filter(
      (r) =>
        r.name !== except &&
        !!Number(r.redeemLoyaltyPoints ?? 0) &&
        Number(r.loyaltyPoints ?? 0) > 0
    )
    .map((r) => ({
      invoice: String(r.name),
      date: storedCalendarDate(r.date as string) ?? '',
      points: Number(r.loyaltyPoints),
    }));
}

/** No invoice has this name. */
const CANDIDATE = '\u0000candidate';

function redeemableIn(
  lots: LoyaltyLot[],
  redemptions: LoyaltyRedemption[],
  asOf: string
): number {
  const base = totalShort(replayLoyaltyRedemptions(lots, redemptions));
  const fits = (points: number) =>
    totalShort(
      replayLoyaltyRedemptions(lots, redemptions, {
        invoice: CANDIDATE,
        date: asOf,
        points,
      })
    ) === base;
  let hi = lots
    .filter(
      (l) => l.posted <= asOf && (!l.expiry || l.expiry > asOf) && l.points > 0
    )
    .reduce((a, l) => a + l.points, 0);
  let lo = 0;
  if (fits(hi)) {
    return hi;
  }
  // The largest that fits: what fits only shrinks as points grow.
  hi -= 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

/**
 * Pacioli (#16): refuses a redemption of `points` on `date` that the
 * customer's lots cannot cover once every posted redemption is replayed
 * with it in date order. The message names the later posted redemptions
 * it would leave short, or else the points redeemable on that date.
 * `earned` is what the invoice itself earns, netted as it will be posted.
 */
export async function assertLoyaltyRedemptionCovered(
  fyo: Fyo,
  input: {
    party: string;
    invoice: string;
    date: string;
    points: number;
    earned?: number;
    /** #21: a till session whose other pending redemptions count as posted. */
    pendingSession?: string;
  }
): Promise<void> {
  const need = input.points - (input.earned ?? 0);
  if (need <= 0) {
    return;
  }
  const { lots, redemptions } = await loyaltyLotsOf(fyo, input.party);
  const pending = input.pendingSession
    ? await pendingSessionRedemptions(
        fyo,
        input.party,
        input.pendingSession,
        input.invoice
      )
    : [];
  const posted = [...redemptions, ...pending].filter(
    (r) => r.invoice !== input.invoice
  );
  const base = replayLoyaltyRedemptions(lots, posted);
  const withIt = replayLoyaltyRedemptions(lots, posted, {
    invoice: input.invoice,
    date: input.date,
    points: need,
  });
  const leftShort = posted.filter(
    (r) => (withIt.short.get(r.invoice) ?? 0) > (base.short.get(r.invoice) ?? 0)
  );
  if (leftShort.length) {
    const names = leftShort
      .map((r) => `${r.invoice} (${r.date}, ${r.points} points)`)
      .join(', ');
    throw new ValidationError(
      `${input.party} cannot redeem ${input.points} points on ${input.date}: ` +
        `the points valid then are already used by the later redemption ` +
        `${names}, which is posted.`
    );
  }
  if (withIt.short.has(input.invoice)) {
    const redeemable = redeemableIn(lots, posted, input.date);
    throw new ValidationError(
      `${input.party} only has ${redeemable} points` +
        (input.earned
          ? ` (${input.earned} will be earned from this transaction)`
          : '')
    );
  }
}

/** What cancelling a return would take from sales that used its points. */
export interface SpentReturnedPoints {
  points: number;
  /** The posted sales that would be left short. */
  usedOn: string[];
}

/**
 * Issue 201: the points `ret` gave back that other posted sales used, which
 * cancelling it would take from them; null when the customer's other points,
 * valid on those sales' dates, cover them all.
 */
export async function returnedPointsSpent(
  ret: Invoice
): Promise<SpentReturnedPoints | null> {
  if (!ret.isReturn || !ret.redeemLoyaltyPoints || !ret.party) return null;
  const short = await shortBetween(
    ret.fyo,
    ret.party,
    {},
    { without: (e) => e.invoice === ret.name }
  );
  return short.length
    ? {
        points: short.reduce((sum, s) => sum + s.points, 0),
        usedOn: short.map((s) => s.sale),
      }
    : null;
}

const byDate = (a: LoyaltyRedemption, b: LoyaltyRedemption) =>
  `${a.date} ${a.invoice}` < `${b.date} ${b.invoice}` ? -1 : 1;

/** The sales, and how many of their points, `after` covers less than `before`. */
export async function shortBetween(
  fyo: Fyo,
  party: string,
  before: PointEntryChange,
  after: PointEntryChange,
  read?: LoyaltyRead
): Promise<{ sale: string; points: number }[]> {
  const [was, is] = [
    await loyaltyLotsOf(fyo, party, before, read),
    await loyaltyLotsOf(fyo, party, after, read),
  ];
  const had = replayLoyaltyRedemptions(was.lots, was.redemptions).short;
  const has = replayLoyaltyRedemptions(is.lots, is.redemptions).short;
  return is.redemptions
    .sort(byDate)
    .map(({ invoice }) => ({
      sale: invoice,
      points: (has.get(invoice) ?? 0) - (had.get(invoice) ?? 0),
    }))
    .filter((s) => s.points > 0);
}

/** Issue 197: points a sale earned that later sales used, once it is undone. */
export interface SpentEarnedPoints {
  /** The sale that earned them. */
  sale: string;
  /** It is cancelled, or the goods are back: no longer a question. */
  done: boolean;
  usedOn: { sale: string; points: number }[];
}

/**
 * Issue 197: the points other sales used that no sale gives any more, once
 * `doc` (a sale that earned points) is cancelled, or (a credit note of one)
 * posts; null when the customer's other points cover them. Read before it
 * happens or after. Nothing is refused for it: a sale made by mistake must
 * stay possible to cancel.
 */
export async function earnedPointsSpent(
  doc: Invoice
): Promise<SpentEarnedPoints | null> {
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    doc.redeemLoyaltyPoints ||
    !doc.party ||
    (doc.isReturn && (doc.cancelled || !doc.returnAgainst))
  )
    return null;
  const name = doc.name as string;
  const own = await pointEntriesOf(doc.fyo, name);
  // As it was before: a posted return's entries weren't there, nor were those
  // a cancel made; the owner's correction (issue 290) was.
  const reversed = (e: PointEntryRow) =>
    e.loyaltyPoints < 0 &&
    !(
      doc.isMultiCurrency &&
      isPointsCorrection(e, own, doc.baseGrandTotal as Money)
    );
  const before: PointEntryChange = {
    without: (e) => e.invoice === name,
    plus: doc.isReturn ? [] : own.filter((e) => !reversed(e)),
  };
  let after: PointEntryChange = {};
  if (doc.isReturn && !doc.submitted) {
    const taken = await pointsTakenByReturn(doc);
    if (!taken) return null;
    const { postingDate, expiryDate } = taken.like;
    after = {
      plus: [
        {
          invoice: name,
          postingDate,
          expiryDate,
          loyaltyPoints: -taken.points,
        },
      ],
    };
  } else if (!own.length) return null;
  else if (!doc.isReturn) after = { without: (e) => e.invoice === name };
  const usedOn = await shortBetween(doc.fyo, doc.party, before, after);
  return usedOn.length
    ? {
        sale: doc.isReturn ? (doc.returnAgainst as string) : name,
        done: Boolean(doc.isReturn ? doc.submitted : doc.cancelled),
        usedOn,
      }
    : null;
}

/**
 * Issue 197: for one customer's drafts posted one after another (a batch, in
 * the order postApprovedBatch posts it: getBatchItems, by position), the
 * points each credit note of a sale that earned them leaves other sales
 * short, after the drafts before it have posted: their points earned, used
 * or taken back count. One read of the customer's entries.
 */
export async function earnedPointsSpentInOrder(
  fyo: Fyo,
  party: string,
  drafts: Invoice[]
): Promise<Map<string, SpentEarnedPoints>> {
  const out = new Map<string, SpentEarnedPoints>();
  const read = await readLoyaltyEntries(
    fyo,
    party,
    drafts.map((d) => d.name as string)
  );
  let before: LotEntry[] = [];
  for (const doc of drafts) {
    const name = doc.name as string;
    const taking =
      doc.isReturn && !doc.redeemLoyaltyPoints && doc.returnAgainst;
    let adds: LotEntry[] = [];
    if (taking) {
      const taken = await pointsTakenByReturn(doc);
      if (taken)
        adds = [
          {
            invoice: name,
            postingDate: taken.like.postingDate,
            expiryDate: taken.like.expiryDate,
            loyaltyPoints: -taken.points,
          },
        ];
    } else if (doc.loyaltyProgram) {
      const entry = await loyaltyPointEntryOf(doc);
      if (entry) adds = [entry as unknown as LotEntry];
    }
    if (!adds.length) continue;
    const after = [...before, ...adds];
    if (taking) {
      const usedOn = await shortBetween(
        fyo,
        party,
        { plus: before },
        { plus: after },
        read
      );
      if (usedOn.length)
        out.set(name, {
          sale: doc.returnAgainst as string,
          done: false,
          usedOn,
        });
    }
    before = after;
  }
  return out;
}

/** The same, in words; null when it can be cancelled. */
export async function returnedPointsSpentWords(
  ret: Invoice
): Promise<string | null> {
  const spent = await returnedPointsSpent(ret);
  if (!spent) return null;
  const sales = spent.usedOn.join(', ');
  return ret.fyo.t`Can't cancel ${ret.name as string}: ${
    spent.points
  } of the points it gave back were used on ${sales}. Cancel ${sales} first, or leave this return and invoice the goods again.`;
}

/**
 * Pacioli (#16): a read-only check of the books: the customers whose posted
 * redemptions cannot all be covered when replayed in date order (e.g. a
 * back-dated redemption posted before this rule spent points a later one
 * used). Changes nothing.
 */
export async function loyaltyRedemptionShortfalls(fyo: Fyo): Promise<
  {
    party: string;
    short: { invoice: string; date: string; points: number; short: number }[];
  }[]
> {
  const parties = [
    ...new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
          fields: ['customer'],
        })) as { customer: string }[]
      ).map((r) => r.customer)
    ),
  ].sort();
  const out = [];
  for (const party of parties) {
    const short = await loyaltyShortfallsOf(fyo, party);
    if (short.length) out.push({ party, short });
  }
  return out;
}

/** The same for one customer. */
export async function loyaltyShortfallsOf(
  fyo: Fyo,
  party: string
): Promise<{ invoice: string; date: string; points: number; short: number }[]> {
  const { lots, redemptions } = await loyaltyLotsOf(fyo, party);
  const { short } = replayLoyaltyRedemptions(lots, redemptions);
  return redemptions
    .filter((r) => short.has(r.invoice))
    .sort(byDate)
    .map((r) => ({ ...r, short: short.get(r.invoice)! }));
}

export type PointEntryRow = {
  name: string;
  loyaltyProgram: string;
  loyaltyProgramTier?: string;
  customer: string;
  invoice: string;
  loyaltyPoints: number;
  purchaseAmount?: unknown;
  expiryDate?: Date;
  postingDate?: Date;
};

const POINT_ENTRY_FIELDS = [
  'name',
  'loyaltyProgram',
  'loyaltyProgramTier',
  'customer',
  'invoice',
  'loyaltyPoints',
  'purchaseAmount',
  'expiryDate',
  'postingDate',
];

/** In the order they were made: the first of a sale's is what it earned. */
export async function pointEntriesOf(fyo: Fyo, invoice: string) {
  return (await fyo.db.getAll(ModelNameEnum.LoyaltyPointEntry, {
    fields: POINT_ENTRY_FIELDS,
    filters: { invoice },
    orderBy: ['postingDate', 'created'],
    order: 'asc',
  })) as PointEntryRow[];
}

/**
 * Issue 290: whether `e`, of a sale in another currency, is the owner's
 * correction of the points `own` (its entries) says it earned: made on the
 * sale's total in the books' currency, beside one made on its own amount.
 * Nothing else may write such an entry: one added to a posted sale copies the
 * first one's `purchaseAmount`, as addPointEntry does with `like`.
 */
const isPointsCorrection = (
  e: PointEntryRow,
  own: PointEntryRow[],
  booksTotal: Money
) => {
  const byRule = (r: PointEntryRow) =>
    (r.purchaseAmount as Money).eq(booksTotal);
  return byRule(e) && !own.every(byRule);
};

/** Writes a loyalty point entry like `like`, for `invoice`, of `points`. */
export async function addPointEntry(
  fyo: Fyo,
  like: PointEntryRow,
  invoice: string,
  points: number
) {
  const entry = await fyo.doc
    .getNewDoc(ModelNameEnum.LoyaltyPointEntry, {
      loyaltyProgram: like.loyaltyProgram,
      loyaltyProgramTier: like.loyaltyProgramTier,
      customer: like.customer,
      invoice,
      // The entry's own dates, so the reversal counts exactly when the
      // points it reverses do (Party._getTotalLoyaltyPoints).
      postingDate: like.postingDate,
      expiryDate: like.expiryDate,
      purchaseAmount: like.purchaseAmount as Money | undefined,
      loyaltyPoints: points,
    })
    .sync();
  return entry.name as string;
}

export async function updatePartyPoints(fyo: Fyo, party: unknown) {
  if (!party) {
    return;
  }
  const doc = (await fyo.doc.getDoc(
    ModelNameEnum.Party,
    party as string
  )) as Party;
  await doc.updateLoyaltyPoints();
}

/**
 * Pacioli (#16): cancelling an invoice (or a return) reverses every point
 * entry it made, with an entry of the opposite sign each, so the document
 * nets to zero: the points a sale earned, a redemption spent, or a return
 * took back. Entries are only ever added, never changed or deleted.
 * Frappe Books re-created the earning entry with its points (and deleted
 * the original), so a cancelled sale kept its points.
 */
export async function reverseLoyaltyPointsOf(doc: Doc) {
  const entries = await pointEntriesOf(doc.fyo, doc.name as string);
  const net = new Map<string, { like: PointEntryRow; points: number }>();
  for (const e of entries) {
    // Grouped by expiry, so each reversal expires with what it reverses.
    const key = `${String(e.expiryDate)}|${String(e.postingDate)}`;
    const prev = net.get(key);
    net.set(key, {
      like: prev?.like ?? e,
      points: (prev?.points ?? 0) + Number(e.loyaltyPoints || 0),
    });
  }
  for (const { like, points } of net.values()) {
    if (points !== 0) {
      await addPointEntry(doc.fyo, like, doc.name as string, -points);
    }
  }
  await updatePartyPoints(doc.fyo, doc.party);
}

/**
 * Pacioli (#16): a return (credit note) takes back the points its invoice
 * earned, in proportion to what is returned: cumulatively, the returns of
 * an invoice take back round(earned × returned ÷ invoice total), and
 * exactly what it earned once it is fully returned, so rounding never
 * drifts. Each return's entry names the return (its cancel reverses it).
 * Frappe Books re-created the earning entry with its points (and deleted
 * the original), so a returned sale kept its points.
 */
export async function loyaltyPointsForReturn(doc: Doc) {
  const taken = await pointsTakenByReturn(doc);
  if (!taken) {
    return;
  }
  if (taken.points > 0) {
    await addPointEntry(doc.fyo, taken.like, doc.name as string, -taken.points);
  }
  await updatePartyPoints(doc.fyo, doc.party);
}

/**
 * How many points a return takes back (above), posted or about to; null when
 * its invoice earned none. Worked out only here: issue 197's warning says what
 * the posting does.
 */
async function pointsTakenByReturn(
  doc: Doc
): Promise<{ like: PointEntryRow; points: number } | null> {
  const original = doc.returnAgainst as string | undefined;
  if (!original) {
    return null;
  }
  const fyo = doc.fyo;
  // Net of the owner's correction (issue 290); `like` is what it earned.
  const own = await pointEntriesOf(fyo, original);
  const like = own.find((e) => Number(e.loyaltyPoints) > 0);
  const earned = own.reduce((a, e) => a + Number(e.loyaltyPoints), 0);
  if (!like || earned <= 0) {
    return null;
  }

  const schemaName = doc.schemaName;
  const total = Math.abs(
    Number(
      (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['grandTotal'],
          filters: { name: original },
        })) as { grandTotal?: unknown }[]
      )[0]?.grandTotal ?? 0
    )
  );
  // The other live returns of this invoice, and this one.
  const returns = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'grandTotal'],
      filters: { returnAgainst: original, submitted: true, cancelled: false },
    })) as { name: string; grandTotal?: unknown }[]
  ).filter((r) => r.name !== doc.name);
  const returned = returns.reduce(
    (a, r) => a + Math.abs(Number(r.grandTotal ?? 0)),
    Math.abs((doc.grandTotal as Money | undefined)?.float ?? 0)
  );
  const target = pointsShareReturned(earned, returned, total);

  // Already taken back by them.
  let taken = 0;
  for (const r of returns) {
    for (const e of await pointEntriesOf(fyo, r.name)) {
      taken -= Number(e.loyaltyPoints || 0);
    }
  }
  const points = Math.min(target, earned) - taken;
  return { like, points: Math.max(points, 0) };
}

export async function validateQty(
  sinvDoc: SalesInvoice,
  item: Item | SalesInvoiceItem | POSItem | undefined,
  existingItems: InvoiceItem[]
) {
  if (!item) {
    return;
  }

  let itemName = item.name as string;
  const itemhasBatch = await sinvDoc.fyo.getValue(
    ModelNameEnum.Item,
    item.item as string,
    'hasBatch'
  );

  const itemQtyMap: ItemQtyMap = await getItemQtyMap(sinvDoc);

  if (item instanceof SalesInvoiceItem) {
    itemName = item.item as string;
  }

  if (itemhasBatch) {
    if (!item.batch) {
      throw new ValidationError(t`Please select a batch first`);
    }
  }

  const trackItem = await sinvDoc.fyo.getValue(
    ModelNameEnum.Item,
    item.item as string,
    'trackItem'
  );

  if (!trackItem) {
    return;
  }

  if (!itemQtyMap[itemName] || itemQtyMap[itemName].availableQty === 0) {
    throw new ValidationError(t`Item ${itemName} has Zero Quantity`);
  }

  if (item.batch) {
    if (
      (existingItems && !itemQtyMap[itemName]) ||
      itemQtyMap[itemName][item.batch as string] <
        (existingItems[0]?.quantity as number)
    ) {
      throw new ValidationError(
        t`Item ${itemName} only has ${
          itemQtyMap[itemName][item.batch as string]
        } Quantity in batch ${item.batch as string}`
      );
    }
  } else {
    if (
      (existingItems && !itemQtyMap[itemName]) ||
      itemQtyMap[itemName].availableQty < (existingItems[0]?.quantity as number)
    ) {
      throw new ValidationError(
        t`Item ${itemName} only has ${itemQtyMap[itemName].availableQty} Quantity`
      );
    }
  }

  return;
}

/**
 * Pacioli (#15, lead core2-task r8 add; agent-dev's write-up): the
 * coupon-only rules a line can take: those among `pricingRuleDocNames`
 * (every rule covering the item) one of whose own codes is on the document
 * (or is `couponName`, the code being validated), enabled and within its
 * limits (canApplyCouponCode). Frappe Books kept a coupon only when its rule
 * was pricingRuleDocNames[0], the first rule listed for the item (creation
 * order), and then returned every coupon-only rule of the item.
 */
export async function getPricingRulesOfCoupons(
  doc: SalesInvoice,
  couponName?: string,
  pricingRuleDocNames?: string[]
): Promise<PricingRule[] | undefined> {
  const codes = [
    ...new Set(
      [
        ...(doc?.coupons?.map((coupon) => coupon.coupons as string) ?? []),
        couponName,
      ].filter((c): c is string => !!c)
    ),
  ];
  if (!codes.length || !pricingRuleDocNames?.length) {
    return;
  }

  const appliedCoupons = (await doc.fyo.db.getAll(ModelNameEnum.CouponCode, {
    fields: ['*'],
    filters: { name: ['in', codes], isEnabled: true },
  })) as CouponCode[];

  const ruleNames = appliedCoupons
    .filter(
      (c) =>
        pricingRuleDocNames.includes(c.pricingRule as string) &&
        canApplyCouponCode(
          c,
          doc.grandTotal ?? doc.fyo.pesa(0),
          doc.date as Date
        )
    )
    .map((c) => c.pricingRule as string);

  if (!ruleNames.length) {
    return;
  }

  return (await doc.fyo.db.getAll(ModelNameEnum.PricingRule, {
    fields: ['*'],
    filters: {
      name: ['in', ruleNames],
      isEnabled: true,
      isCouponCodeBased: true,
    },
    orderBy: 'priority',
    order: 'desc',
  })) as PricingRule[];
}

/**
 * Pacioli (#15, lead core2-task r8 add): the rules a line can take, decided
 * once for the invoice's rule (Invoice.getPricingRule) and the line's rate
 * and discount (getPricingRule): every enabled rule covering the item that
 * is not coupon-only, and the coupon-only rules whose own code is on the
 * document (getPricingRulesOfCoupons), highest priority first (then by
 * name). The callers then keep those whose conditions hold
 * (filterPricingRules) and take the first; two at the top priority are a
 * conflict, and no rule applies (getPricingRulesConflicts, as upstream).
 *
 * So a coupon-only rule without its code never applies and never blocks a
 * lower rule whose conditions hold; with its code it competes on priority.
 */
export async function pricingRuleCandidates(
  doc: Invoice,
  pricingRuleDocNames: string[],
  couponName?: string
): Promise<PricingRule[]> {
  if (!pricingRuleDocNames.length) {
    return [];
  }
  const plain = (await doc.fyo.db.getAll(ModelNameEnum.PricingRule, {
    fields: ['*'],
    filters: {
      name: ['in', pricingRuleDocNames],
      isEnabled: true,
      isCouponCodeBased: false,
    },
  })) as PricingRule[];
  const couponRules =
    (await getPricingRulesOfCoupons(
      doc as SalesInvoice,
      couponName,
      pricingRuleDocNames
    )) ?? [];
  return [...plain, ...couponRules].sort(
    (a, b) =>
      Number(b.priority ?? 0) - Number(a.priority ?? 0) ||
      String(a.name).localeCompare(String(b.name))
  );
}

/**
 * Pacioli (#15, verifier-2 r25 item 2): what a rule's conditions are judged
 * on, the same for the invoice's rule (Invoice.getPricingRule) and the
 * line's (getPricingRule, which also decides whether a coupon code is kept):
 * the item's quantity on the invoice (its lines summed) and that quantity at
 * the item's rate before any rule (the price list's, else the item
 * master's, else the line's). Frappe Books judged the invoice's rule on the
 * master rate times the line's quantity and the line's rule on the line's
 * amount after the rule's own rate, so a coupon-only rule whose rate took
 * the line under its minimum lost its code and stayed the invoice's rule.
 * An item with no rate of its own (no price list or master rate) is judged
 * on the line's rate, which a rate rule has replaced: give such items one.
 *
 * Issue 313: the same for every line of the item. Each line counts at its own
 * rate, so two lines at different typed rates don't meet different limits.
 */
export async function pricingRuleBasis(
  doc: Invoice,
  line: InvoiceItem
): Promise<{ quantity: number; amount: Money }> {
  const master = line.item
    ? await doc.fyo.getValue(ModelNameEnum.Item, line.item, 'rate')
    : undefined;
  const listed =
    doc.fyo.singles.AccountingSettings?.enablePriceList && doc.priceList;

  let quantity = 0;
  let amount: Money | undefined;
  for (const own of doc.items ?? []) {
    if (own.isFreeItem || own.item !== line.item) {
      continue;
    }
    let rate = listed
      ? await getItemRateFromPriceList(own, doc.priceList as string)
      : undefined;
    if (!rate?.float) {
      rate = isPesa(master) && master.float ? master : own.rate;
    }
    quantity += own.quantity ?? 0;
    const sum = (rate ?? doc.fyo.pesa(0)).mul(own.quantity ?? 0);
    amount = amount ? amount.add(sum) : sum;
  }
  return { quantity, amount: amount ?? doc.fyo.pesa(0) };
}

/**
 * The price rule of each line. Issue 322: a line that wants its own item's
 * rule names it (`only`) and gets that item's first entry, in the order of the
 * lines, without working out the rules of the whole sale. By item, not by
 * line: a rule can be for one unit only, and an item's lines share one rule.
 */
export async function getPricingRule(
  doc: Invoice,
  couponName?: string,
  only?: string
): Promise<ApplicablePricingRules[] | undefined> {
  if (
    !doc.fyo.singles.AccountingSettings?.enablePricingRule ||
    !doc.isSales ||
    !doc.items ||
    // Issue 314: nor on a return, whose lines keep their sale's discount.
    doc.isReturn
  ) {
    return;
  }

  const pricingRules: ApplicablePricingRules[] = [];

  for (const item of doc.items) {
    if (item.isFreeItem || (only !== undefined && item.item !== only)) {
      continue;
    }

    const pricingRuleDocNames = (
      await doc.fyo.db.getAll(ModelNameEnum.PricingRuleItem, {
        fields: ['parent'],
        filters: {
          item: item.item as string,
          unit: item.unit as string,
        },
      })
    ).map((doc) => doc.parent) as string[];

    // Pacioli (#15): the same candidates as the invoice's rule
    // (pricingRuleCandidates), so a line's rate and discount come from the
    // rule the invoice records (verifier-2 W5: a line whose rule is a
    // coupon-only C took another rule's discount).
    const pricingRuleDocsForItem = await pricingRuleCandidates(
      doc,
      pricingRuleDocNames,
      couponName
    );

    if (!pricingRuleDocsForItem.length) {
      continue;
    }

    const basis = await pricingRuleBasis(doc, item);

    const filtered = filterPricingRules(
      doc as SalesInvoice,
      pricingRuleDocsForItem,
      basis.quantity,
      basis.amount
    );

    if (!filtered.length) {
      continue;
    }

    const isPricingRuleHasConflicts = getPricingRulesConflicts(filtered);

    if (isPricingRuleHasConflicts) {
      continue;
    }

    pricingRules.push({
      applyOnItem: item.item as string,
      pricingRule: filtered[0],
    });
    if (only !== undefined) {
      break;
    }
  }

  return pricingRules;
}

export async function getItemRateFromPriceList(
  doc: InvoiceItem | SalesInvoiceItem,
  priceListName: string
): Promise<Money | undefined> {
  const item = doc.item;
  if (!priceListName || !item) {
    return;
  }

  const priceList = await doc.fyo.doc.getDoc(
    ModelNameEnum.PriceList,
    priceListName
  );

  if (!(priceList instanceof PriceList)) {
    return;
  }

  const unit = doc.unit;
  const transferUnit = doc.transferUnit;
  const plItem = priceList.priceListItem?.find((pli) => {
    if (pli.item !== item) {
      return false;
    }

    if (transferUnit && pli.unit !== transferUnit) {
      return false;
    } else if (unit && pli.unit !== unit) {
      return false;
    }

    return true;
  });

  return plItem?.rate;
}

export function filterPricingRules(
  doc: SalesInvoice,
  pricingRuleDocsForItem: PricingRule[],
  quantity: number,
  amount: Money
): PricingRule[] | [] {
  const filteredPricingRules: PricingRule[] = [];

  for (const pricingRuleDoc of pricingRuleDocsForItem) {
    if (
      canApplyPricingRule(pricingRuleDoc, doc.date as Date, quantity, amount)
    ) {
      filteredPricingRules.push(pricingRuleDoc);
    }
  }
  return filteredPricingRules;
}

export function canApplyPricingRule(
  pricingRuleDoc: PricingRule,
  sinvDate: Date,
  quantity: number,
  amount: Money
): boolean {
  if (
    (pricingRuleDoc.minQuantity as number) > 0 &&
    quantity < (pricingRuleDoc.minQuantity as number)
  ) {
    return false;
  }

  if (
    (pricingRuleDoc.maxQuantity as number) > 0 &&
    quantity > (pricingRuleDoc.maxQuantity as number)
  ) {
    return false;
  }

  // Filter by Amount
  if (
    !pricingRuleDoc.minAmount?.isZero() &&
    amount.lte(pricingRuleDoc.minAmount as Money)
  ) {
    return false;
  }

  if (
    !pricingRuleDoc.maxAmount?.isZero() &&
    amount.gte(pricingRuleDoc.maxAmount as Money)
  ) {
    return false;
  }

  // Filter by Validity
  if (sinvDate) {
    if (
      pricingRuleDoc.validFrom &&
      new Date(sinvDate).toISOString() < pricingRuleDoc.validFrom.toISOString()
    ) {
      return false;
    }

    if (
      pricingRuleDoc.validTo &&
      new Date(sinvDate).toISOString() > pricingRuleDoc.validTo.toISOString()
    ) {
      return false;
    }
  }

  return true;
}

export function canApplyCouponCode(
  couponCodeData: CouponCode,
  amount: Money,
  sinvDate: Date
): boolean {
  // Filter by Amount
  if (
    !couponCodeData.minAmount?.isZero() &&
    amount.lte(couponCodeData.minAmount as Money)
  ) {
    return false;
  }

  if (
    !couponCodeData.maxAmount?.isZero() &&
    amount.gte(couponCodeData.maxAmount as Money)
  ) {
    return false;
  }

  // Filter by Validity
  if (
    couponCodeData.validFrom &&
    new Date(sinvDate).toISOString() < couponCodeData.validFrom.toISOString()
  ) {
    return false;
  }

  if (
    couponCodeData.validTo &&
    new Date(sinvDate).toISOString() > couponCodeData.validTo.toISOString()
  ) {
    return false;
  }
  return true;
}
export async function removeUnusedCoupons(sinvDoc: SalesInvoice) {
  if (!sinvDoc.coupons?.length) {
    return;
  }

  const applicableCouponCodes = await Promise.all(
    sinvDoc.coupons?.map(async (coupon) => {
      return await getApplicableCouponCodesName(
        coupon.coupons as string,
        sinvDoc
      );
    })
  );

  const flattedApplicableCouponCodes = applicableCouponCodes?.flat();

  const couponCodeDoc = (await sinvDoc.fyo.doc.getDoc(
    ModelNameEnum.CouponCode,
    sinvDoc.coupons[0].coupons
  )) as CouponCode;

  couponCodeDoc.removeUnusedCoupons(
    flattedApplicableCouponCodes as ApplicableCouponCodes[],
    sinvDoc
  );
}

export async function getApplicableCouponCodesName(
  couponName: string,
  sinvDoc: SalesInvoice
) {
  const couponCodeDatas = (await sinvDoc.fyo.db.getAll(
    ModelNameEnum.CouponCode,
    {
      fields: ['*'],
      filters: {
        name: couponName,
        isEnabled: true,
      },
    }
  )) as CouponCode[];

  if (!couponCodeDatas || !couponCodeDatas.length) {
    return [];
  }

  const applicablePricingRules = await getPricingRule(sinvDoc, couponName);

  if (!applicablePricingRules?.length) {
    return [];
  }

  return applicablePricingRules
    ?.filter(
      (rule) => rule?.pricingRule?.name === couponCodeDatas[0].pricingRule
    )
    .map((rule) => ({
      pricingRule: rule.pricingRule.name,
      coupon: couponCodeDatas[0].name,
    }));
}

/** Pending sales of a till session (other than `except`) using a coupon. */
async function pendingSessionCouponUses(
  fyo: Fyo,
  session: string,
  coupon: string,
  except?: string
): Promise<number> {
  const drafts = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name'],
      filters: { tillSession: session, submitted: false, cancelled: false },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((n) => n !== except);
  if (!drafts.length) return 0;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AppliedCouponCodes, {
    fields: ['parent'],
    filters: { coupons: coupon, parent: ['in', drafts] },
  })) as { parent: string }[];
  return new Set(rows.map((r) => r.parent)).size;
}

export async function validateCouponCode(
  doc: AppliedCouponCodes,
  value: string,
  sinvDoc?: SalesInvoice
) {
  const coupon = await doc.fyo.db.getAll(ModelNameEnum.CouponCode, {
    fields: [
      'minAmount',
      'maxAmount',
      'pricingRule',
      'validFrom',
      'validTo',
      'maximumUse',
      'used',
      'isEnabled',
    ],
    filters: { name: value },
  });

  if (!coupon[0]?.isEnabled) {
    throw new ValidationError(
      'Coupon code cannot be applied as it is not enabled'
    );
  }

  if ((coupon[0]?.maximumUse as number) <= (coupon[0]?.used as number)) {
    throw new ValidationError(
      'Coupon code has been used maximum number of times'
    );
  }

  if (!doc.parentdoc) {
    doc.parentdoc = sinvDoc;
  }

  // Pacioli (#21, lead r11 item 6): a till session's pending drafts count
  // as uses, or one code is used twice before the session posts.
  const parent = doc.parentdoc as SalesInvoice | undefined;
  const session = parent?.tillSession as string | undefined;
  const maximumUse = Number(coupon[0]?.maximumUse ?? 0);
  if (session && maximumUse > 0) {
    const pending = await pendingSessionCouponUses(
      doc.fyo,
      session,
      value,
      parent?.name
    );
    const used = Number(coupon[0]?.used ?? 0);
    if (used + pending >= maximumUse) {
      throw new ValidationError(
        t`Coupon ${value} can be used ${maximumUse} times: ${used} posted and ${pending} in till session ${session}'s pending sales.`
      );
    }
  }

  const applicableCouponCodesNames = await getApplicableCouponCodesName(
    value,
    doc.parentdoc as SalesInvoice
  );

  if (!applicableCouponCodesNames?.length) {
    throw new ValidationError(
      t`Coupon ${value} is not applicable for applied items.`
    );
  }

  const couponExist = doc.parentdoc?.coupons?.some(
    (coupon) => coupon?.coupons === value
  );

  if (couponExist) {
    throw new ValidationError(t`${value} already applied.`);
  }

  if (
    (coupon[0].minAmount as Money).gte(doc.parentdoc?.grandTotal as Money) &&
    !(coupon[0].minAmount as Money).isZero()
  ) {
    throw new ValidationError(
      t`The Grand Total must exceed ${
        (coupon[0].minAmount as Money).float
      } to apply the coupon ${value}.`
    );
  }

  if (
    (coupon[0].maxAmount as Money).lte(doc.parentdoc?.grandTotal as Money) &&
    !(coupon[0].maxAmount as Money).isZero()
  ) {
    throw new ValidationError(
      t`The Grand Total must be less than ${
        (coupon[0].maxAmount as Money).float
      } to apply this coupon.`
    );
  }

  if ((coupon[0].validFrom as Date) > (doc.parentdoc?.date as Date)) {
    throw new ValidationError(
      t`Valid From Date should be less than Valid To Date.`
    );
  }

  if ((coupon[0].validTo as Date) < (doc.parentdoc?.date as Date)) {
    throw new ValidationError(
      t`Valid To Date should be greater than Valid From Date.`
    );
  }
}

export async function validateLoyaltyProgram(
  doc: Invoice,
  loyaltyProgramName: string
) {
  const loyaltyProgram = await doc.fyo.db.getAll(ModelNameEnum.LoyaltyProgram, {
    fields: ['fromDate', 'toDate', 'maximumUse', 'used', 'isEnabled'],
    filters: { name: loyaltyProgramName },
  });

  if (
    (loyaltyProgram[0]?.maximumUse as number) > 0 &&
    (loyaltyProgram[0]?.used as number) >=
      (loyaltyProgram[0]?.maximumUse as number)
  ) {
    return;
  }

  // Pacioli (#16): an invoice dated before the program starts posts and
  // earns nothing (Invoice._createLoyaltyPointEntry goes by the invoice's
  // date); only redeeming points on it is refused.
  const fromDate = toCalendarDate(loyaltyProgram[0].fromDate as Date | string);
  const invoiceDate = toCalendarDate(doc.date as Date | string);
  if (
    doc.redeemLoyaltyPoints &&
    fromDate &&
    invoiceDate &&
    invoiceDate < fromDate
  ) {
    throw new ValidationError('Loyalty program is not yet active');
  }

  // Pacioli (#60, lead): and so is redeeming on an invoice dated after the
  // program ended, whatever today is. Frappe Books compared toDate with
  // today here and then returned either way, so nothing was refused.
  const toDate = storedCalendarDate(loyaltyProgram[0].toDate as Date | string);
  const invoiceDay = storedCalendarDate(doc.date as Date | string);
  if (doc.redeemLoyaltyPoints && toDate && invoiceDay && invoiceDay > toDate) {
    throw new ValidationError(
      `Loyalty program ${loyaltyProgramName} ended on ${toDate}; points are not redeemed on an invoice dated ${invoiceDay}`
    );
  }
}

export function removeFreeItems(sinvDoc: SalesInvoice) {
  if (!sinvDoc || !sinvDoc.items) {
    return;
  }

  if (!!sinvDoc.isPricingRuleApplied) {
    return;
  }

  for (const item of sinvDoc.items) {
    if (item.isFreeItem) {
      sinvDoc.items = sinvDoc.items?.filter(
        (invoiceItem) => invoiceItem.name !== item.name
      );
    }
  }
}

export async function updatePricingRule(sinvDoc: SalesInvoice) {
  const applicablePricingRuleNames = await getPricingRule(sinvDoc);

  if (!applicablePricingRuleNames || !applicablePricingRuleNames.length) {
    sinvDoc.pricingRuleDetail = undefined;
    sinvDoc.isPricingRuleApplied = false;
    removeFreeItems(sinvDoc);
    return;
  }

  const appliedPricingRuleCount = sinvDoc?.items?.filter(
    (val) => val.isFreeItem
  ).length;

  setTimeout(() => {
    void (async () => {
      if (appliedPricingRuleCount !== applicablePricingRuleNames?.length) {
        await sinvDoc.appendPricingRuleDetail(applicablePricingRuleNames);
        await sinvDoc.applyProductDiscount();
      }
    })();
  }, 1);
}

export function getPricingRulesConflicts(
  pricingRules: PricingRule[]
): undefined | boolean {
  const pricingRuleDocs = Array.from(pricingRules);

  const firstPricingRule = pricingRuleDocs.shift();
  if (!firstPricingRule) {
    return;
  }

  const conflictingPricingRuleNames: string[] = [];
  for (const pricingRuleDoc of pricingRuleDocs.slice(0)) {
    if (pricingRuleDoc.priority !== firstPricingRule?.priority) {
      continue;
    }

    conflictingPricingRuleNames.push(pricingRuleDoc.name as string);
  }

  if (!conflictingPricingRuleNames.length) {
    return;
  }

  return true;
}

export function roundFreeItemQty(
  quantity: number,
  roundingMethod: 'round' | 'floor' | 'ceil'
): number {
  return Math[roundingMethod](quantity);
}

/**
 * Whether a loyalty program has ended or is used up. Pacioli (#60, lead):
 * ended is judged as at `asOf` (YYYY-MM-DD): an invoice passes its own
 * date, so a back-dated invoice within the program redeems after it ended.
 * Without `asOf` it is today (the party's balance, Party.loyaltyPoints).
 * The program's list status (getLoyaltyProgramStatus) stays on today.
 */
export async function isLoyaltyProgramExpiredAndMaxed(
  fyo: Fyo,
  loyaltyProgramName: string,
  asOf?: string
): Promise<boolean> {
  if (!loyaltyProgramName) {
    return false;
  }

  const loyaltyProgram = await fyo.db.getAll(ModelNameEnum.LoyaltyProgram, {
    fields: ['toDate', 'maximumUse', 'used', 'isEnabled'],
    filters: { name: loyaltyProgramName },
  });

  if (!loyaltyProgram.length) {
    return false;
  }

  const program = loyaltyProgram[0];
  const day = asOf ?? companyTodaySync(fyo);
  const toDate = storedCalendarDate(program.toDate as Date | string);
  const isExpired = !!toDate && toDate < day;

  const maximumUse = (program.maximumUse as number) || 0;
  const used = (program.used as number) || 0;
  const isMaxed = maximumUse > 0 && used >= maximumUse;

  const result = isExpired || isMaxed;
  return result;
}

/**
 * Pacioli (#15, lead core2-task r8 add): a read-only check of the books:
 * posted sales invoices whose applied rule (PricingRuleDetail) is a
 * coupon-only rule with none of its codes on the invoice (applied with no
 * code, as Frappe Books' selection allowed). Changes nothing.
 */
export async function couponRulesWithoutCode(
  fyo: Fyo
): Promise<{ invoice: string; rule: string; item: string }[]> {
  const couponRules = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PricingRule, {
        fields: ['name'],
        filters: { isCouponCodeBased: true },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  if (!couponRules.size) {
    return [];
  }
  const posted = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  const details = (
    (await fyo.db.getAllRaw(ModelNameEnum.PricingRuleDetail, {
      fields: ['parent', 'referenceName', 'referenceItem'],
    })) as { parent: string; referenceName: string; referenceItem: string }[]
  ).filter((d) => posted.has(d.parent) && couponRules.has(d.referenceName));
  const out: { invoice: string; rule: string; item: string }[] = [];
  for (const d of details) {
    const codes = (
      (await fyo.db.getAllRaw(ModelNameEnum.AppliedCouponCodes, {
        fields: ['coupons'],
        filters: { parent: d.parent },
      })) as { coupons: string }[]
    ).map((c) => c.coupons);
    const rulesOfCodes = codes.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.CouponCode, {
            fields: ['pricingRule'],
            filters: { name: ['in', codes] },
          })) as { pricingRule: string }[]
        ).map((c) => c.pricingRule)
      : [];
    if (!rulesOfCodes.includes(d.referenceName)) {
      out.push({
        invoice: d.parent,
        rule: d.referenceName,
        item: d.referenceItem,
      });
    }
  }
  return out.sort((a, b) => a.invoice.localeCompare(b.invoice));
}
