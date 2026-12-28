/**
 * Issue 284: what a write to a table changes for whoever has a page open
 * (booksMark.ts). A new table has to be sorted here (testBooksMark284.spec.ts);
 * until then it counts as a figure. In doubt it is one: a page that says for
 * nothing that it may be old costs a click, one that doesn't say so misleads.
 */
export type TableMark = 'figure' | 'document' | 'none';

/** Of a report or a return, or what one is worked out, named or closed by. */
const FIGURES = [
  ...['Account', 'AccountingLedgerEntry', 'AccountingSettings', 'Address'],
  ...['AllocationSchedule', 'AnnualFiling', 'AppliedCouponCodes'],
  ...['AssessmentRun', 'AssessmentSchedule', 'BankStatement'],
  ...['BankStatementLine', 'Batch', 'BatchSeries', 'Budget', 'BudgetLine'],
  ...['CitReturnChoice', 'ClosingAmounts', 'ClosingCash'],
  ...['CollectionRulesItems', 'ContributionBenefit', 'ControlFindingAnswer'],
  ...['ControlSignOff', 'CooperativeAgreement', 'CooperativeCharter'],
  ...['CooperativeFund', 'CooperativeMark', 'CooperativeMember'],
  ...['CooperativeRevenueChoice', 'CooperativeSettings'],
  ...['CooperativeYearStatement', 'CostCenter', 'CouponCode', 'CovenantSet'],
  ...['Currency', 'CustomField', 'CustomsBooking'],
  ...['CustomsDeclaration', 'CustomsDeclarationLine', 'CustomsSlip'],
  ...['DefaultCashDenominations', 'Defaults', 'DonorAcknowledgment'],
  ...['DonorRestriction', 'DonorSettlementPurpose', 'ExportLut'],
  ...['FctReturnChoice', 'FixedAsset', 'FixedAssetMatch', 'Form1120HCount'],
  ...['Form990PFFigure', 'Fund', 'Grant', 'GrantEntry', 'HoaSettings'],
  ...['HouseholdOwnerAnswer', 'HouseholdPaymentAccount', 'HouseholdTaxSetup'],
  ...['HouseholdTaxSetupAllowance', 'HouseholdTaxSetupLine'],
  ...['HouseholdTaxStatus', 'HouseholdVatCut', 'HouseholdVatCutLine'],
  ...['InventorySettings', 'InvestmentValuation', 'Item'],
  ...['ItemGroup', 'LandlordYearAllowance', 'LandlordYearSetup', 'Lease'],
  ...['LeaseCompensation', 'Location', 'LoyaltyPointEntry', 'LoyaltyProgram'],
  ...['MicroTaxGroup', 'OldBooksComparison', 'OpeningAmounts', 'OpeningCash'],
  ...['OrganizationTypeChange', 'POSClosingShift', 'POSOpeningShift'],
  ...['POSProfile', 'POSSettings', 'PartnerShare', 'PartnershipAllocation'],
  ...['Party', 'PaymentMethod', 'PayrollRun', 'PriceList', 'PriceListItem'],
  ...['PricingRule', 'PricingRuleDetail', 'PricingRuleItem', 'Project'],
  ...['PropertyUnit', 'PropertyUnitOwner', 'PurchasePaymentAnswer'],
  ...['Received1099', 'RecurringRun', 'RecurringTemplate', 'RentalProperty'],
  ...['RentalPropertyDays', 'SCorpStatedFigure', 'ScheduleCChoice'],
  ...['SerialNumber', 'SerialNumberSeries', 'SgCitChoice', 'Shareholding'],
  ...['ShippingBill', 'SingleValue', 'StatementClassification'],
  ...['StockLedgerEntry', 'SystemSettings', 'Tax', 'TaxDepreciationFigure'],
  ...['TaxDetail', 'TaxFilingChoice', 'TaxSummary', 'TillSession', 'UOM'],
  ...['UOMConversionItem', 'VatMethod', 'VatReturnFiling', 'VndRate'],
  ...['VndStatementRate'],
];
/** Documents, with their lines: in no report before they are posted. */
const DOCUMENTS = [
  ...['JournalEntry', 'JournalEntryAccount', 'JournalEntryLink', 'Lead'],
  ...['Payment', 'PaymentFor', 'PurchaseInvoice', 'PurchaseInvoiceItem'],
  ...['PurchaseOrder', 'PurchaseOrderItem', 'PurchaseReceipt'],
  ...['PurchaseReceiptItem', 'SalesInvoice', 'SalesInvoiceItem'],
  ...['SalesOrder', 'SalesOrderItem', 'SalesQuote', 'SalesQuoteItem'],
  ...['Shipment', 'ShipmentItem', 'StockMovement', 'StockMovementItem'],
];
/** Sign-ins, approvals, logs, what the agent did, and how things look. */
const NONE = [
  ...['AgentApproval', 'AgentApprovalBatch', 'AgentApprovalBatchItem'],
  ...['AgentApprovalEvent', 'AgentImportRecord', 'AgentToolCall'],
  ...['ApprovalRuleSet', 'ApproverAction', 'ApproverChange'],
  ...['ApproverCredential', 'ApproverKey', 'ApproverPasskey', 'AskContact'],
  ...['AskLimits', 'AskMessage', 'AskQuestion', 'AskReply', 'AuditRecord'],
  ...['Color', 'CredentialRead', 'CsvImportMapping', 'CustomForm'],
  ...['EInvoiceIssue', 'ERPNextSyncQueue', 'ERPNextSyncSettings'],
  ...['FetchFromERPNextQueue', 'GetStarted', 'IntegrationErrorLog'],
  ...['InvoiceNowFile', 'ItemEnquiry', 'Misc', 'NumberSeries', 'OwnerNotice'],
  ...['PasskeyChallenge', 'PatchRun', 'PayrollMapping'],
  ...['PayrollMappingColumn', 'PrintSettings', 'PrintTemplate'],
  ...['SetupWizard', 'SignInBrowser', 'SignInUser', 'SourceFileLink'],
  ...['TillCashier'],
];

const as = (tables: readonly string[], mark: TableMark) =>
  tables.map((table): [string, TableMark] => [table, mark]);

export const MARK_OF: Readonly<Record<string, TableMark | undefined>> =
  Object.fromEntries<TableMark>([
    ...as(FIGURES, 'figure'),
    ...as(DOCUMENTS, 'document'),
    ...as(NONE, 'none'),
  ]);
