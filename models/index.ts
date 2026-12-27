import { UOM } from './baseModels/UOM';
import { ModelMap } from 'fyo/model/types';
import { Account } from './baseModels/Account/Account';
import { AccountingLedgerEntry } from './baseModels/AccountingLedgerEntry/AccountingLedgerEntry';
import { AuditRecord } from './baseModels/AuditRecord/AuditRecord';
import { PurchasePaymentAnswer } from './regionalModels/vn/PurchasePaymentAnswer';
import {
  CustomsBooking,
  CustomsDeclaration,
  CustomsSlip,
} from './regionalModels/vn/customs';
import { VatReturnFiling } from './regionalModels/vn/VatReturnFiling';
import { ApprovalRuleSet } from './baseModels/ApprovalRuleSet/ApprovalRuleSet';
import { ApproverAction } from './baseModels/ApproverAction/ApproverAction';
import {
  ApproverChange,
  ApproverPasskey,
  PasskeyChallenge,
} from './baseModels/ApproverPasskey/ApproverPasskey';
import { ControlFindingAnswer } from './baseModels/ControlFindingAnswer/ControlFindingAnswer';
import { ControlSignOff } from './baseModels/ControlSignOff/ControlSignOff';
import {
  AskContact,
  AskLimits,
  AskMessage,
  AskQuestion,
  AskReply,
} from './baseModels/Asking/asking';
import { OldBooksComparison } from './baseModels/OldBooksComparison/OldBooksComparison';
import { OwnerNotice } from './baseModels/OwnerNotice/OwnerNotice';
import { FixedAssetMatch } from './baseModels/FixedAssetMatch/FixedAssetMatch';
import { InvoiceNowFile } from './baseModels/InvoiceNowFile/InvoiceNowFile';
import { AccountingSettings } from './baseModels/AccountingSettings/AccountingSettings';
import { Address } from './baseModels/Address/Address';
import { Defaults } from './baseModels/Defaults/Defaults';
import { Item } from './baseModels/Item/Item';
import { JournalEntry } from './baseModels/JournalEntry/JournalEntry';
import { JournalEntryAccount } from './baseModels/JournalEntryAccount/JournalEntryAccount';
import { Misc } from './baseModels/Misc';
import { Party } from './baseModels/Party/Party';
import { LoyaltyProgram } from './baseModels/LoyaltyProgram/LoyaltyProgram';
import { LoyaltyPointEntry } from './baseModels/LoyaltyPointEntry/LoyaltyPointEntry';
import { CollectionRulesItems } from './baseModels/CollectionRulesItems/CollectionRulesItems';
import { Lead } from './baseModels/Lead/Lead';
import { AppliedCouponCodes } from './baseModels/AppliedCouponCodes/AppliedCouponCodes';
import { CouponCode } from './baseModels/CouponCode/CouponCode';
import { Payment } from './baseModels/Payment/Payment';
import { PaymentMethod } from './baseModels/PaymentMethod/PaymentMethod';
import { PaymentFor } from './baseModels/PaymentFor/PaymentFor';
import { PriceList } from './baseModels/PriceList/PriceList';
import { PriceListItem } from './baseModels/PriceList/PriceListItem';
import { PricingRule } from './baseModels/PricingRule/PricingRule';
import { PricingRuleItem } from './baseModels/PricingRuleItem/PricingRuleItem';
import { PrintSettings } from './baseModels/PrintSettings/PrintSettings';
import { PrintTemplate } from './baseModels/PrintTemplate';
import { PurchaseInvoice } from './baseModels/PurchaseInvoice/PurchaseInvoice';
import { PurchaseInvoiceItem } from './baseModels/PurchaseInvoiceItem/PurchaseInvoiceItem';
import { SalesInvoice } from './baseModels/SalesInvoice/SalesInvoice';
import { SalesInvoiceItem } from './baseModels/SalesInvoiceItem/SalesInvoiceItem';
import { SalesQuote } from './baseModels/SalesQuote/SalesQuote';
import { SalesQuoteItem } from './baseModels/SalesQuoteItem/SalesQuoteItem';
import { SalesOrder } from './baseModels/Order/SalesOrder';
import { SalesOrderItem } from './baseModels/Order/SalesOrderItem';
import { PurchaseOrder } from './baseModels/Order/PurchaseOrder';
import { PurchaseOrderItem } from './baseModels/Order/PurchaseOrderItem';
import { SetupWizard } from './baseModels/SetupWizard/SetupWizard';
import { ItemGroup } from './baseModels/ItemGroup/ItemGroup';
import { Tax } from './baseModels/Tax/Tax';
import { TaxSummary } from './baseModels/TaxSummary/TaxSummary';
import { Batch } from './inventory/Batch';
import { InventorySettings } from './inventory/InventorySettings';
import { Location } from './inventory/Location';
import { PurchaseReceipt } from './inventory/PurchaseReceipt';
import { PurchaseReceiptItem } from './inventory/PurchaseReceiptItem';
import { SerialNumber } from './inventory/SerialNumber';
import { Shipment } from './inventory/Shipment';
import { ShipmentItem } from './inventory/ShipmentItem';
import { StockLedgerEntry } from './inventory/StockLedgerEntry';
import { StockMovement } from './inventory/StockMovement';
import { StockMovementItem } from './inventory/StockMovementItem';
import { ClosingAmounts } from './inventory/Point of Sale/ClosingAmounts';
import { ClosingCash } from './inventory/Point of Sale/ClosingCash';
import { OpeningAmounts } from './inventory/Point of Sale/OpeningAmounts';
import { OpeningCash } from './inventory/Point of Sale/OpeningCash';
import { POSSettings } from './inventory/Point of Sale/POSSettings';
import { POSProfile } from './baseModels/POSProfile/PosProfile';
import { POSOpeningShift } from './inventory/Point of Sale/POSOpeningShift';
import { TillCashier } from './inventory/Point of Sale/TillCashier';
import { TillSession } from './inventory/Point of Sale/TillSession';
import { RecurringTemplate } from './baseModels/RecurringTemplate/RecurringTemplate';
import { Budget } from './baseModels/Budget/Budget';
import { CostCenter } from './baseModels/CostCenter/CostCenter';
import { Fund } from './fund/Fund';
import { PropertyUnit } from './hoa/PropertyUnit';
import { Grant } from './foundation/Grant';
import { DonorRestriction } from './baseModels/DonorRestriction/DonorRestriction';
import { CovenantSet } from './baseModels/CovenantSet/CovenantSet';
import { Project } from './baseModels/Project/Project';
import { POSClosingShift } from './inventory/Point of Sale/POSClosingShift';
import { ERPNextSyncSettings } from './baseModels/ERPNextSyncSettings/ERPNextSyncSettings';
import { ERPNextSyncQueue } from './baseModels/ERPNextSyncQueue/ERPNextSyncQueue';
import { FetchFromERPNextQueue } from './baseModels/FetchFromERPNextQueue/FetchFromERPNextQueue';
import { IntegrationErrorLog } from './baseModels/IntegrationErrorLog/IntegrationErrorLog';
import { ItemEnquiry } from './baseModels/ItemEnquiry/ItemEnquiry';

export const models = {
  UOM,
  Account,
  AccountingLedgerEntry,
  AccountingSettings,
  ApprovalRuleSet,
  ApproverAction,
  ApproverChange,
  ApproverPasskey,
  PasskeyChallenge,
  AuditRecord,
  ControlFindingAnswer,
  ControlSignOff,
  OldBooksComparison,
  AskContact,
  AskLimits,
  AskQuestion,
  AskMessage,
  AskReply,
  OwnerNotice,
  FixedAssetMatch,
  PurchasePaymentAnswer,
  VatReturnFiling,
  CustomsDeclaration,
  CustomsBooking,
  CustomsSlip,
  InvoiceNowFile,
  Address,
  Batch,
  Defaults,
  Item,
  ItemGroup,
  ItemEnquiry,
  JournalEntry,
  JournalEntryAccount,
  Misc,
  Lead,
  Party,
  LoyaltyProgram,
  LoyaltyPointEntry,
  CollectionRulesItems,
  CouponCode,
  Payment,
  PaymentMethod,
  PaymentFor,
  PrintSettings,
  PriceList,
  PriceListItem,
  PricingRule,
  PricingRuleItem,
  PurchaseInvoice,
  PurchaseInvoiceItem,
  SalesInvoice,
  SalesInvoiceItem,
  AppliedCouponCodes,
  SalesQuote,
  SalesQuoteItem,
  SalesOrder,
  SalesOrderItem,
  PurchaseOrder,
  PurchaseOrderItem,
  SerialNumber,
  SetupWizard,
  PrintTemplate,
  Tax,
  TaxSummary,
  // Inventory Models
  InventorySettings,
  StockMovement,
  StockMovementItem,
  StockLedgerEntry,
  Location,
  Shipment,
  ShipmentItem,
  PurchaseReceipt,
  PurchaseReceiptItem,
  // POS Models
  ClosingAmounts,
  ClosingCash,
  OpeningAmounts,
  OpeningCash,
  POSSettings,
  POSProfile,
  POSOpeningShift,
  TillCashier,
  TillSession,
  RecurringTemplate,
  Budget,
  CostCenter,
  Fund,
  PropertyUnit,
  Grant,
  DonorRestriction,
  CovenantSet,
  Project,
  POSClosingShift,
  // ERPNext Sync
  ERPNextSyncSettings,
  ERPNextSyncQueue,
  FetchFromERPNextQueue,
  // Error Log
  IntegrationErrorLog,
} as ModelMap;

// Pacioli (Spike 03 / WP1.2): registers the return-posting repair planner
// with backend/patches/repairReturnPostings.ts for this process.
import './posting/returnRepair';

export async function getRegionalModels(
  countryCode: string
): Promise<ModelMap> {
  if (countryCode === 'us') {
    // #31: the 1099 payee fields checked on save.
    const { Party } = await import('./regionalModels/us/Party');
    return { Party };
  }
  if (countryCode === 'vn') {
    // #111 P2: a party's related-party fields checked on save.
    const { Party } = await import('./regionalModels/vn/Party');
    // #128 (task v128): a document's VND rate, never changed once recorded.
    const { VndRate } = await import('./regionalModels/vn/VndRate');
    return { Party, VndRate };
  }
  if (countryCode !== 'in') {
    return {};
  }

  const { Address } = await import('./regionalModels/in/Address');
  const { Party } = await import('./regionalModels/in/Party');
  // #52: exports are checked at submit; a shipping bill is its own record.
  const { SalesInvoice } = await import('./regionalModels/in/SalesInvoice');
  const { ShippingBill } = await import('./regionalModels/in/ShippingBill');
  return { Address, Party, SalesInvoice, ShippingBill };
}
