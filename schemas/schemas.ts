import Account from './app/Account.json';
import AccountingLedgerEntry from './app/AccountingLedgerEntry.json';
import AccountingSettings from './app/AccountingSettings.json';
import Address from './app/Address.json';
import Batch from './app/Batch.json';
import BatchSeries from './app/BatchSeries.json';
import Color from './app/Color.json';
import Currency from './app/Currency.json';
import Defaults from './app/Defaults.json';
import GetStarted from './app/GetStarted.json';
import Invoice from './app/Invoice.json';
import InvoiceItem from './app/InvoiceItem.json';
import Item from './app/Item.json';
import JournalEntry from './app/JournalEntry.json';
import JournalEntryAccount from './app/JournalEntryAccount.json';
import Misc from './app/Misc.json';
import NumberSeries from './app/NumberSeries.json';
import SerialNumberSeries from './app/SerialNumberSeries.json';
import Party from './app/Party.json';
import Lead from './app/Lead.json';
import LoyaltyProgram from './app/LoyaltyProgram.json';
import LoyaltyPointEntry from './app/LoyaltyPointEntry.json';
import CollectionRulesItems from './app/CollectionRulesItems.json';
import CouponCode from './app/CouponCode.json';
import AppliedCouponCodes from './app/AppliedCouponCodes.json';
import Payment from './app/Payment.json';
import PaymentMethod from './app/PaymentMethod.json';
import PaymentFor from './app/PaymentFor.json';
import PriceList from './app/PriceList.json';
import PriceListItem from './app/PriceListItem.json';
import PricingRule from './app/PricingRule.json';
import PricingRuleItem from './app/PricingRuleItem.json';
import PricingRuleDetail from './app/PricingRuleDetail.json';
import PrintSettings from './app/PrintSettings.json';
import PrintTemplate from './app/PrintTemplate.json';
import PurchaseInvoice from './app/PurchaseInvoice.json';
import PurchaseInvoiceItem from './app/PurchaseInvoiceItem.json';
import SalesInvoice from './app/SalesInvoice.json';
import SalesInvoiceItem from './app/SalesInvoiceItem.json';
import SalesQuote from './app/SalesQuote.json';
import SalesQuoteItem from './app/SalesQuoteItem.json';
import Order from './app/Order.json';
import OrderItem from './app/OrderItem.json';
import SalesOrder from './app/SalesOrder.json';
import SalesOrderItem from './app/SalesOrderItem.json';
import PurchaseOrder from './app/PurchaseOrder.json';
import PurchaseOrderItem from './app/PurchaseOrderItem.json';
import SetupWizard from './app/SetupWizard.json';
import Tax from './app/Tax.json';
import TaxDetail from './app/TaxDetail.json';
import TaxSummary from './app/TaxSummary.json';
import UOM from './app/UOM.json';
import InventorySettings from './app/inventory/InventorySettings.json';
import Location from './app/inventory/Location.json';
import PurchaseReceipt from './app/inventory/PurchaseReceipt.json';
import PurchaseReceiptItem from './app/inventory/PurchaseReceiptItem.json';
import SerialNumber from './app/inventory/SerialNumber.json';
import Shipment from './app/inventory/Shipment.json';
import ShipmentItem from './app/inventory/ShipmentItem.json';
import StockLedgerEntry from './app/inventory/StockLedgerEntry.json';
import StockMovement from './app/inventory/StockMovement.json';
import StockMovementItem from './app/inventory/StockMovementItem.json';
import StockTransfer from './app/inventory/StockTransfer.json';
import StockTransferItem from './app/inventory/StockTransferItem.json';
import UOMConversionItem from './app/inventory/UOMConversionItem.json';
import CustomField from './core/CustomField.json';
import CustomForm from './core/CustomForm.json';
import PatchRun from './core/PatchRun.json';
import SingleValue from './core/SingleValue.json';
import SystemSettings from './core/SystemSettings.json';
import base from './meta/base.json';
import child from './meta/child.json';
import submittable from './meta/submittable.json';
import tree from './meta/tree.json';
import CashDenominations from './app/inventory/Point of Sale/CashDenominations.json';
import ClosingAmounts from './app/inventory/Point of Sale/ClosingAmounts.json';
import ClosingCash from './app/inventory/Point of Sale/ClosingCash.json';
import DefaultCashDenominations from './app/inventory/Point of Sale/DefaultCashDenominations.json';
import OpeningAmounts from './app/inventory/Point of Sale/OpeningAmounts.json';
import OpeningCash from './app/inventory/Point of Sale/OpeningCash.json';
import POSSettings from './app/inventory/Point of Sale/POSSettings.json';
import POSProfile from './app/POSProfile.json';
import POSOpeningShift from './app/inventory/Point of Sale/POSOpeningShift.json';
import TillCashier from './app/inventory/Point of Sale/TillCashier.json';
import TillSession from './app/inventory/Point of Sale/TillSession.json';
import POSClosingShift from './app/inventory/Point of Sale/POSClosingShift.json';
import POSShiftAmounts from './app/inventory/Point of Sale/POSShiftAmounts.json';
import ERPNextSyncSettings from './app/ERPNextSyncSettings.json';
import ERPNextSyncQueue from './app/ERPNextSyncQueue.json';
import FetchFromERPNextQueue from './app/FetchFromERPNextQueue.json';
import IntegrationErrorLog from './app/IntegrationErrorLog.json';
import ItemGroup from './app/ItemGroup.json';
import { Schema, SchemaStub } from './types';
import ItemEnquiry from './app/ItemEnquiry.json';
import AgentToolCall from './app/AgentToolCall.json';
import AgentApproval from './app/AgentApproval.json';
import AgentApprovalBatch from './app/AgentApprovalBatch.json';
import AgentApprovalBatchItem from './app/AgentApprovalBatchItem.json';
import AgentImportRecord from './app/AgentImportRecord.json';
import ApproverAction from './app/ApproverAction.json';
import MicroTaxGroup from './app/MicroTaxGroup.json';
import OrganizationTypeChange from './app/OrganizationTypeChange.json';
import HouseholdTaxStatus from './app/HouseholdTaxStatus.json';
import HouseholdTaxSetup from './app/HouseholdTaxSetup.json';
import HouseholdTaxSetupLine from './app/HouseholdTaxSetupLine.json';
import HouseholdTaxSetupAllowance from './app/HouseholdTaxSetupAllowance.json';
import HouseholdVatCut from './app/HouseholdVatCut.json';
import HouseholdVatCutLine from './app/HouseholdVatCutLine.json';
import HouseholdPaymentAccount from './app/HouseholdPaymentAccount.json';
import RentalProperty from './app/RentalProperty.json';
import RentalPropertyDays from './app/RentalPropertyDays.json';
import Lease from './app/Lease.json';
import LeaseCompensation from './app/LeaseCompensation.json';
import LandlordYearSetup from './app/LandlordYearSetup.json';
import LandlordYearAllowance from './app/LandlordYearAllowance.json';
import Shareholding from './app/Shareholding.json';
import PartnerShare from './app/PartnerShare.json';
import PartnershipAllocation from './app/PartnershipAllocation.json';
import InvestmentValuation from './app/InvestmentValuation.json';
import Form1120HCount from './app/Form1120HCount.json';
import Form990PFFigure from './app/Form990PFFigure.json';
import CovenantSet from './app/CovenantSet.json';
import SCorpStatedFigure from './app/SCorpStatedFigure.json';
import TaxDepreciationFigure from './app/TaxDepreciationFigure.json';
import ApproverKey from './app/ApproverKey.json';
import ApprovalRuleSet from './app/ApprovalRuleSet.json';
import ApproverPasskey from './app/ApproverPasskey.json';
import ApproverChange from './app/ApproverChange.json';
import PasskeyChallenge from './app/PasskeyChallenge.json';
import ApproverCredential from './app/ApproverCredential.json';
import SignInBrowser from './app/SignInBrowser.json';
import SignInUser from './app/SignInUser.json';
import CredentialRead from './app/CredentialRead.json';
import AgentApprovalEvent from './app/AgentApprovalEvent.json';
import AuditRecord from './app/AuditRecord.json';
import ControlFindingAnswer from './app/ControlFindingAnswer.json';
import ControlSignOff from './app/ControlSignOff.json';
import OldBooksComparison from './app/OldBooksComparison.json';
import AskContact from './app/AskContact.json';
import AskLimits from './app/AskLimits.json';
import AskQuestion from './app/AskQuestion.json';
import AskMessage from './app/AskMessage.json';
import AskReply from './app/AskReply.json';
import OwnerNotice from './app/OwnerNotice.json';
import FixedAssetMatch from './app/FixedAssetMatch.json';
import InvoiceNowFile from './app/InvoiceNowFile.json';
import BankStatement from './app/BankStatement.json';
import BankStatementLine from './app/BankStatementLine.json';
import StatementClassification from './app/StatementClassification.json';
import SourceFileLink from './app/SourceFileLink.json';
import JournalEntryLink from './app/JournalEntryLink.json';
import PayrollMapping from './app/PayrollMapping.json';
import PayrollMappingColumn from './app/PayrollMappingColumn.json';
import RecurringRun from './app/RecurringRun.json';
import RecurringTemplate from './app/RecurringTemplate.json';
import CsvImportMapping from './app/CsvImportMapping.json';
import Budget from './app/Budget.json';
import BudgetLine from './app/BudgetLine.json';
import FixedAsset from './app/FixedAsset.json';
import AllocationSchedule from './app/AllocationSchedule.json';
import CostCenter from './app/CostCenter.json';
import Fund from './app/Fund.json';
import HoaSettings from './app/hoa/HoaSettings.json';
import AssessmentRun from './app/hoa/AssessmentRun.json';
import AssessmentSchedule from './app/hoa/AssessmentSchedule.json';
import PropertyUnit from './app/hoa/PropertyUnit.json';
import PropertyUnitOwner from './app/hoa/PropertyUnitOwner.json';
import CooperativeCharter from './app/cooperative/CooperativeCharter.json';
import CooperativeFund from './app/cooperative/CooperativeFund.json';
import CooperativeMember from './app/cooperative/CooperativeMember.json';
import CooperativeSettings from './app/cooperative/CooperativeSettings.json';
import Grant from './app/foundation/Grant.json';
import GrantEntry from './app/foundation/GrantEntry.json';
import DonorRestriction from './app/DonorRestriction.json';
import Project from './app/Project.json';
import ContributionBenefit from './app/ContributionBenefit.json';
import DonorAcknowledgment from './app/DonorAcknowledgment.json';
import DonorSettlementPurpose from './app/DonorSettlementPurpose.json';
import EInvoiceIssue from './app/EInvoiceIssue.json';
import PayrollRun from './app/PayrollRun.json';

export const coreSchemas: Schema[] = [
  PatchRun as Schema,
  SingleValue as Schema,
  SystemSettings as Schema,
];

export const metaSchemas: SchemaStub[] = [
  base as SchemaStub,
  child as SchemaStub,
  submittable as SchemaStub,
  tree as SchemaStub,
];

export const appSchemas: Schema[] | SchemaStub[] = [
  Misc as Schema,
  SetupWizard as Schema,
  GetStarted as Schema,
  PrintTemplate as Schema,

  Color as Schema,
  Currency as Schema,
  Defaults as Schema,
  NumberSeries as Schema,
  SerialNumberSeries as Schema,
  BatchSeries as Schema,

  PrintSettings as Schema,

  Account as Schema,
  AccountingSettings as Schema,
  AccountingLedgerEntry as Schema,

  Party as Schema,
  Lead as Schema,
  Address as Schema,
  ItemGroup as Schema,
  Item as Schema,
  UOM as Schema,
  UOMConversionItem as Schema,

  LoyaltyProgram as Schema,
  LoyaltyPointEntry as Schema,
  CollectionRulesItems as Schema,

  Payment as Schema,
  PaymentMethod as Schema,
  PaymentFor as Schema,

  JournalEntry as Schema,
  JournalEntryAccount as Schema,

  Invoice as Schema,
  ItemEnquiry as Schema,
  SalesInvoice as Schema,
  PurchaseInvoice as Schema,
  SalesQuote as Schema,

  InvoiceItem as Schema,
  SalesInvoiceItem as SchemaStub,
  PurchaseInvoiceItem as SchemaStub,
  SalesQuoteItem as SchemaStub,
  // #47: orders (never posted).
  Order as Schema,
  OrderItem as Schema,
  SalesOrder as Schema,
  SalesOrderItem as SchemaStub,
  PurchaseOrder as Schema,
  PurchaseOrderItem as SchemaStub,
  CouponCode as Schema,
  AppliedCouponCodes as Schema,

  PriceList as Schema,
  PriceListItem as SchemaStub,

  PricingRule as Schema,
  PricingRuleItem as SchemaStub,
  PricingRuleDetail as SchemaStub,

  Tax as Schema,
  TaxDetail as Schema,
  TaxSummary as Schema,

  InventorySettings as Schema,
  Location as Schema,
  StockLedgerEntry as Schema,
  StockMovement as Schema,
  StockMovementItem as Schema,

  StockTransfer as Schema,
  StockTransferItem as Schema,
  Shipment as Schema,
  ShipmentItem as Schema,
  PurchaseReceipt as Schema,
  PurchaseReceiptItem as Schema,

  Batch as Schema,
  SerialNumber as Schema,

  CustomForm as Schema,
  CustomField as Schema,

  CashDenominations as Schema,
  ClosingAmounts as Schema,
  ClosingCash as Schema,
  DefaultCashDenominations as Schema,
  OpeningAmounts as Schema,
  OpeningCash as Schema,
  POSSettings as Schema,
  POSProfile as Schema,
  POSOpeningShift as Schema,
  TillCashier as Schema,
  TillSession as Schema,
  POSClosingShift as Schema,
  POSShiftAmounts as Schema,

  ERPNextSyncSettings as Schema,
  ERPNextSyncQueue as Schema,
  FetchFromERPNextQueue as Schema,

  IntegrationErrorLog as Schema,

  AgentToolCall as Schema,
  AgentApproval as Schema,
  AgentApprovalBatch as Schema,
  AgentApprovalBatchItem as Schema,
  AgentImportRecord as Schema,
  ApproverAction as Schema,
  // #116 (116-1): the organization type's dated changes, and a micro-
  // enterprise's tax group (TT58 Art. 4(1)); each change a row.
  OrganizationTypeChange as Schema,
  MicroTaxGroup as Schema,
  // #112: a household business's tax status, dated; each change a row.
  HouseholdTaxStatus as Schema,
  HouseholdTaxSetup as Schema,
  HouseholdTaxSetupLine as Schema,
  HouseholdTaxSetupAllowance as Schema,
  // Task vn12 (#188): revenue a household's owner entered as invoiced with
  // the temporary VAT cut, per return period; each change a row.
  HouseholdVatCut as Schema,
  HouseholdVatCutLine as Schema,
  // #135 (task hh3): a household's bank accounts and e-wallets for 01/BK-STK, each change a row.
  HouseholdPaymentAccount as Schema,
  // #139 (task hh5): the property master (any country; US-4, SG-3, IN-4
  // and JP-3 reuse it), leases, and a Vietnamese landlord's choices for a
  // year (the owner's; each change a row).
  RentalProperty as Schema,
  RentalPropertyDays as Schema,
  Lease as Schema,
  LeaseCompensation as Schema,
  LandlordYearSetup as Schema,
  LandlordYearAllowance as Schema,
  // #101 (tools r152): an S corporation's shareholders, each change a row
  // (models/sCorp/shareholding.ts); the approver's only.
  Shareholding as Schema,
  // #100 P1 (core r115): a partnership's partners and their shares, dated;
  // each change one table of rows (models/partnership/partners.ts); the
  // owner's only.
  PartnerShare as Schema,
  // #123 (task p123): the Form 1065 allocation method a partnership's
  // owner records for a year (agent-tools/partnershipAllocation.ts).
  PartnershipAllocation as Schema,
  // #105-3a (tools): a private foundation's investment values at month
  // ends, each recording a row (models/foundation/valuations.ts); the
  // approver's only.
  InvestmentValuation as Schema,
  Form1120HCount as Schema,
  // #105-5 (tools): the preparer's Form 990-PF figures a foundation's
  // owner records (agent-tools/form990pfFigures.ts); the approver's only.
  Form990PFFigure as Schema,
  // Issue 241 round 2: the owner's covenant sets, one row per save
  // (agent-tools/covenants.ts); append-only.
  CovenantSet as Schema,
  // #101 part 2 (tools r153): the owner's stated opening AAA and
  // shareholder payroll codes.
  SCorpStatedFigure as Schema,
  // #143 (task set4): a US corporation's tax depreciation per tax year,
  // saved by the owner (agent-tools/taxDepreciationFigures.ts).
  TaxDepreciationFigure as Schema,
  ApproverKey as Schema,
  ApprovalRuleSet as Schema,
  // Issue 360: passkeys, the changes that wait for one, and what was asked.
  ApproverPasskey as Schema,
  ApproverChange as Schema,
  PasskeyChallenge as Schema,
  ApproverCredential as Schema,
  SignInUser as Schema,
  SignInBrowser as Schema,
  CredentialRead as Schema,
  AgentApprovalEvent as Schema,

  AuditRecord as Schema,
  // Issue 237 round 3: a person's answers on control findings and the
  // period sign-offs; insert-only (their models' guards).
  ControlFindingAnswer as Schema,
  ControlSignOff as Schema,
  OldBooksComparison as Schema,

  // Issue 310: asking a client about a transaction.
  AskContact as Schema,
  AskLimits as Schema,
  AskQuestion as Schema,
  AskMessage as Schema,
  AskReply as Schema,
  OwnerNotice as Schema,
  FixedAssetMatch as Schema,
  // #120 (task inf0): one row per prepared InvoiceNow file; insert-only,
  // written by server code (models/baseModels/InvoiceNowFile).
  InvoiceNowFile as Schema,

  BankStatement as Schema,
  BankStatementLine as Schema,

  StatementClassification as Schema,
  SourceFileLink as Schema,
  JournalEntryLink as Schema,
  PayrollMapping as Schema,
  PayrollMappingColumn as Schema,
  RecurringTemplate as Schema,
  RecurringRun as Schema,
  CsvImportMapping as Schema,
  Budget as Schema,
  BudgetLine as Schema,
  FixedAsset as Schema,
  AllocationSchedule as Schema,
  CostCenter as Schema,
  Fund as Schema,
  HoaSettings as Schema,
  PropertyUnit as Schema,
  PropertyUnitOwner as Schema,
  AssessmentSchedule as Schema,
  AssessmentRun as Schema,
  // #113 C1 (core r139): a cooperative's charter and members.
  CooperativeCharter as Schema,
  CooperativeFund as Schema,
  CooperativeMember as Schema,
  CooperativeSettings as Schema,
  Grant as Schema,
  GrantEntry as Schema,
  DonorRestriction as Schema,
  Project as Schema,
  ContributionBenefit as Schema,
  DonorAcknowledgment as Schema,
  DonorSettlementPurpose as Schema,
  // #114: an e-invoice issued, or to be issued, for a posted sales invoice.
  EInvoiceIssue as Schema,
  // #103: an imported payroll run's totals, pay date and headcount.
  PayrollRun as Schema,
];
