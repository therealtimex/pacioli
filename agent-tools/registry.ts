import { getVatCutStatusTool } from './vatCutStatus';
import { getReturnTaxAuditTool } from './returnTaxAudit';
import { getLineDiscountAuditTool } from './lineDiscountAudit';
import {
  setPartyLegalIdentity,
  setCompanyPeppolId,
  setUnitUneceCode,
  getInvoiceNowStoredData,
} from './tools/invoiceNowStored';
import {
  draftFundTransferTool,
  listFundsTool,
  listReserveComponentsTool,
} from './tools/funds';
import {
  cancelDocument,
  createDraftPurchaseInvoice,
  createDraftSalesInvoice,
  submitDocument,
  updateDraftInvoice,
} from './tools/invoices';
import {
  createDraftFromBankLineTool,
  getBankReconciliationTool,
  importBankStatement,
  listUnreconciledBankLinesTool,
  reconcileBankLineTool,
  suggestMatchesTool,
  unreconcileBankLineTool,
} from './tools/bank';
import { removeBankLineTool } from './tools/bankLineRemoval';
import {
  getApprovalTool,
  listApprovals,
  requestApproval,
} from './tools/approvals';
import {
  getBatchApprovalTool,
  listBatchApprovalsTool,
  requestBatchApprovalTool,
  submitBatchTool,
} from './tools/batches';
import { importJournalTool } from './tools/imports';
import {
  createDraftJournalEntryTool,
  createDraftRevaluationTool,
  setJournalLinksTool,
} from './tools/journal';
import {
  importChartFromTrialBalanceTool,
  importOpeningBalancesTool,
} from './tools/trialBalanceImports';
import {
  compareOldTrialBalanceTool,
  getOldTrialBalanceComparisonTool,
} from './tools/oldBooks';
import {
  importPurchaseInvoicesTool,
  importSalesInvoicesTool,
} from './tools/vatInvoiceImports';
import {
  createItem,
  createParty,
  updatePartyPaymentTerms,
  setPartyGst,
  updateAccountingSettings,
  updateItem,
} from './tools/masters';
import { createDraftPayment } from './tools/payments';
import { setPartyForeignContractor } from './tools/fctParty';
import { setPartyGstRegistrationNumber } from './tools/sgParty';
import { getVndRates, setVndRates } from './tools/vndRates';
import { getVndStatementRates } from './tools/vndStatementRates';
import { createDraftCreditNote } from './tools/returns';
import { discardDraft } from './tools/drafts';
import { createDraftSettlementTool } from './tools/settlement';
import {
  createDraftClosingEntriesTool,
  getPeriodCloseCheckTool,
} from './tools/periodClose';
import {
  describeSchema,
  getCompanyContext,
  listAgentActions,
  listOutstandingInvoices,
  listOutstandingPurchaseInvoices,
} from './tools/read';
import {
  getBalanceSheetTool,
  getGeneralLedgerTool,
  getProfitAndLossTool,
} from './tools/statements';
import {
  getCashFlowStatementTool,
  getChangesInEquityTool,
  setStatementClassificationTool,
} from './tools/cashFlowEquity';
import {
  explainChangeTool,
  getCashBridgeTool,
  getCashForecastTool,
  getChaseListTool,
  getFinanceKpisTool,
  getPaymentBehaviourTool,
  getTaxCalendarTool,
} from './tools/finance';
import { getControlFindingsTool } from './tools/controls';
import {
  confirmOwnerToldTool,
  takeNewFindingsTool,
} from './tools/ownerReports';
import {
  getBoardSummaryTool,
  getLenderPackTool,
  getOwnerBriefTool,
  printPackTool,
} from './tools/packs';
import { getCovenantsTool } from './tools/covenants';
import { getTrialBalance } from './tools/trialBalance';
import {
  createDraftAssetDisposalTool,
  createDraftDepreciationTool,
  createFixedAssetTool,
  getFixedAssetMatchCandidatesTool,
  getFixedAssetRegisterTool,
  getIndivisibleBookTool,
} from './tools/fixedAssets';
import {
  createAllocationScheduleTool,
  createDraftAllocationsTool,
  getAllocationSchedulesTool,
} from './tools/allocations';
import {
  getStatutoryFormTool,
  listStatutoryFormsTool,
  printStatutoryFormTool,
} from './tools/forms';
import {
  getAccountingBookTool,
  listAccountingBooksTool,
  printAccountingBookTool,
} from './tools/books';
import { getOrganizationTypesInForceTool } from './tools/typesInForce';
import { getMicroUntakenEntriesTool } from './tools/microCoverage';
import { getMicroRevenueTaxTool } from './tools/microRevenueTax';
import { getCooperativeRevenueTaxTool } from './tools/cooperativeRevenueTax';
import { getMicroStatusTool } from './tools/microStatus';
import {
  createDraftOpeningFromTt132Tool,
  createDraftOpeningStockOffsetTool,
} from './tools/microOpening';
import { draftCardPayoutTool, getCardClearingTool } from './tools/cardClearing';
import { draftShareholderDistributionTool } from './tools/shareholderDistribution';
import { setUpOwnerAccountsTool } from './tools/ownerAccounts';
import {
  draftIncomeDistributionTool,
  getIncomeDistributionTool,
} from './tools/incomeDistribution';
import {
  draftGuaranteedPaymentTool,
  draftPartnerContributionTool,
  draftPartnerDistributionTool,
} from './tools/partnerDrafts';
import {
  draftGrantPaymentTool,
  draftGrantReductionTool,
  draftGrantTool,
} from './tools/grantDrafts';
import { setEInvoiceSettingsTool } from './tools/einvoiceSettings';
import {
  getHouseholdBankAccountsNoticeTool,
  getHouseholdOpeningListTool,
  getHouseholdIncomeSettlementTool,
  getHouseholdTaxMethodsTool,
  getHouseholdReturnsTool,
  getHouseholdReturnTool,
  getHouseholdTaxStatusTool,
  getHouseholdTaxTool,
  getHouseholdThresholdTool,
  setHouseholdPaymentAccountTool,
} from './tools/household';
import {
  createDraftHouseholdOwnerMoneyTool,
  getHouseholdOwnerMoneyTool,
} from './tools/householdOwnerMoney';
import {
  addLeaseCompensationTool,
  createLeaseTool,
  createRentalPropertyTool,
  endLeaseTool,
  getLandlordTaxTool,
  listLeasesTool,
  listRentalPropertiesTool,
  updateLeaseTool,
  updateRentalPropertyTool,
} from './tools/landlord';
import { getGstr1Tool, getGstRegisterTool } from './tools/gst';
import { getSalesTaxLiabilityTool } from './tools/salesTax';
import { get1099Totals, setParty1099 } from './tools/us1099';
import { record1099Received } from './tools/us1099Received';
import { setPartySalesTaxExemption } from './tools/usTaxExemption';
import { getForm990Summary } from './tools/us990';
import { getInvestmentValues } from './tools/investmentValues';
import { draftFairValueAdjustmentTool } from './tools/fairValueAdjustment';
import { getGrant, getGrants } from './tools/grants';
import { getForm990pfDistribution } from './tools/us990pfDistribution';
import { getForm990pfSummary } from './tools/us990pfSummary';
import { getForm1120HPreview } from './tools/us1120h';
import {
  getForm990pfExciseTax,
  setAccountInvestmentShareTool,
} from './tools/us990pf';
import {
  getScheduleCSummary,
  setAccountScheduleCLineTool,
} from './tools/usScheduleC';
import { getScheduleSePreview } from './tools/usScheduleSE';
import { getShareholders } from './tools/shareholders';
import { getPartners } from './tools/partners';
import {
  getCooperativeCharter,
  getMemberBusiness,
  getMembers,
} from './tools/cooperative';
import { draftMemberCapitalTool } from './tools/memberCapital';
import {
  getForm1120Summary,
  setAccountForm1120LineTool,
} from './tools/usForm1120';
import {
  getForm1120SSummary,
  setAccountForm1120SLineTool,
} from './tools/usForm1120S';
import { getForm1065Summary } from './tools/usForm1065';
import {
  getDepositScheduleTool,
  getForm940Tool,
  getForm941Tool,
  getPayrollLiabilitiesTool,
  getW2TotalsTool,
} from './tools/usPayrollTaxes';
import {
  getDonorAcknowledgmentCheckTool,
  getDonorContributionsTool,
  printDonorLetterTool,
  setContributionValueTool,
} from './tools/donors';
import { getSetupStatusTool } from './tools/setupStatus';
import {
  calculateVnPayrollTool,
  createDraftVnPayrollEntryTool,
} from './tools/payroll';
import {
  getCsvMappingsTool,
  importCsvTool,
  setCsvMappingTool,
} from './tools/csvImport';
import { sayingCircular71 } from './cooperativeStatements';
import { EXPENSE_CLAIM_TOOLS } from './tools/expenseClaims';
import {
  setTillSettingsTool,
  updatePartyAccountTool,
} from './tools/tillSettings';
import {
  createRecurringTemplateTool,
  draftDueRecurringTool,
  getRecurringTemplateTool,
  listRecurringTemplatesTool,
  redraftRecurringPeriodTool,
  setRecurringTemplateDisabledTool,
  updateRecurringTemplateTool,
} from './tools/recurring';
import {
  discardBudgetDraftTool,
  getBudgetsTool,
  getBudgetVarianceTool,
  getProjectComparisonTool,
  setBudgetTool,
} from './tools/budgets';
import { WHATIF_TOOLS } from './tools/whatif';
import {
  getPayrollMappingsTool,
  importPayrollRunTool,
  setPayrollMappingTool,
} from './tools/payrollImport';
import {
  getTrialBalanceTT133Tool,
  getVatInvoiceListTool,
} from './tools/vnReports';
import { getPurchaseVatCheckTool } from './tools/purchaseVat';
import { getSalesVatCheckTool } from './tools/salesVat';
import { getVatReturnTool } from './tools/vatReturn';
import { getGstF5ReturnTool } from './tools/sgGstF5';
import { getSgGstListingsTool } from './tools/sgGstListings';
import { getSgFormCsHeadlineTool } from './tools/sgFormCsHeadline';
import { getSgFormCsTaxAdjustmentsTool } from './tools/sgFormCsTaxAdjustments';
import { checkInvoiceNowReadinessTool } from './tools/sgInvoiceNowReadiness';
import { prepareInvoiceNowFilesTool } from './tools/sgInvoiceNowPrepare';
import { getInvoiceNowFileTool } from './tools/sgInvoiceNowFile';
import { createDraftOpeningFromTt200Tool } from './tools/tt200Opening';
import { getPitReturnTool } from './tools/pitReturn';
import { getPitFinalisationTool } from './tools/pitFinalisation';
import { getFctReturnTool } from './tools/fctReturn';
import { getCitQuartersTool } from './tools/citQuarters';
import { getCitReturnTool } from './tools/citReturn';
import { getRelatedPartyTransactionsTool } from './tools/relatedYear';
import { getEInvoiceStatusTool, previewEInvoiceTool } from './tools/einvoice';
import {
  changeAccountTypeTool,
  createAccountTool,
  deleteAccountTool,
  getChartOfAccountsTool,
  renameAccountTool,
  setAccountDisabledTool,
  setAccountContributionTool,
  listAccountTypeMismatchesTool,
} from './tools/chart';
import { getNumberSeriesTool, setNumberSeriesTool } from './tools/numberSeries';
import { getNumberSeriesHistoryTool } from './tools/numberSeriesHistory';
import {
  getContactsTool,
  setCompanyContactTool,
  setPartyContactTool,
} from './tools/contacts';
import {
  listQuestionsTool,
  reportQuestionMessageTool,
  linkQuestionDraftTool,
  recordQuestionReplyTool,
  takeQuestionMessageTool,
  withdrawQuestionTool,
  writeQuestionTool,
} from './tools/questions';
import {
  createTaxTemplateTool,
  getTaxTemplatesTool,
  updateTaxTemplateTool,
} from './tools/taxTemplates';
import {
  createPropertyUnitTool,
  getUnitLedgerTool,
  listPropertyUnitsTool,
  recordUnitOwnerTool,
  updateHoaSettingsTool,
} from './tools/hoaUnits';
import {
  createAssessmentScheduleTool,
  draftDueAssessmentsTool,
  listAssessmentSchedulesTool,
  redraftAssessmentPeriodTool,
} from './tools/hoaAssessments';
import {
  draftLateFeesTool,
  listDelinquentUnitsTool,
} from './tools/hoaDelinquency';
import {
  createCostCenterTool,
  createProjectTool,
  listDimensionsTool,
  updateCostCenterTool,
  updateProjectTool,
} from './tools/dimensions';
import {
  createDonorRestrictionTool,
  createDraftRestrictionReleaseTool,
  listDonorRestrictionsTool,
  updateDonorRestrictionTool,
} from './tools/restrictions';
import {
  getPrintDataTool,
  printDocumentTool,
  printPartyStatementTool,
  printTillReceiptTool,
} from './tools/print';
import {
  attachSourceTool,
  detachSourceTool,
  listSourcesTool,
} from './tools/sources';
import {
  convertQuoteToInvoice,
  createDraftQuote,
  getQuoteTool,
  listQuotesTool,
  updateDraftQuote,
} from './tools/quotes';
import {
  amendOrderTool,
  cancelOrderTool,
  closeOrderTool,
  confirmOrderTool,
  convertQuoteToOrderTool,
  createDraftPurchaseOrder,
  createDraftSalesOrder,
  draftInvoiceFromOrderTool,
  draftReceiptFromOrderTool,
  draftShipmentFromOrderTool,
  getOrderTool,
  listOrdersTool,
  updateDraftOrder,
} from './tools/orders';
import {
  createPriceListTool,
  getPriceListTool,
  listPriceListsTool,
  updatePriceListTool,
} from './tools/priceLists';
import { listItemsTool } from './tools/listItems';
import {
  createUnitTool,
  getItemUnitsTool,
  listUnitsTool,
  setItemUnitsTool,
} from './tools/units';
import {
  convertLeadToCustomerTool,
  createLeadTool,
  getLeadTool,
  listLeadsTool,
  updateLeadTool,
} from './tools/leads';
import {
  createCouponCodeTool,
  createPricingRuleTool,
  getPricingRuleTool,
  listCouponCodesTool,
  listPricingRulesTool,
  updateCouponCodeTool,
  updatePricingRuleTool,
} from './tools/pricingRules';
import {
  createLoyaltyProgramTool,
  getCustomerLoyaltyTool,
  getLoyaltyProgramTool,
  listForeignSalePointsTool,
  listLoyaltyProgramsTool,
  setCustomerLoyaltyProgramTool,
  updateLoyaltyProgramTool,
} from './tools/loyalty';
import { getBooksCheckTool } from './tools/booksCheck';
import { getKnownLimitsTool } from './tools/knownLimits';
import { listChangedInvoicesTool } from './tools/changedInvoices';
import { AgentTool } from './types';

import {
  createDraftPurchaseReceipt,
  createDraftShipment,
  createDraftStockMovement,
  createLocationTool,
  getInventorySettingsTool,
  getStockBalanceTool,
  getStockLedgerTool,
  getStockValueTieTool,
  listLocationsTool,
  updateDraftStockDocument,
  updateInventorySettingsTool,
} from './tools/stock';
import { getTillSessionTool, listTillSessionsTool } from './tools/till';
import {
  getReceivedNotBilledTool,
  listGroupAccountReferencesTool,
} from './tools/groupAccounts';
import { draftReceiptDiscountCorrectionTool } from './tools/receiptDiscountCorrection';
import {
  draftCustomsBookingTool,
  draftCustomsDeclarationTool,
  draftCustomsSlipTool,
  listCustomsDeclarationsTool,
} from './tools/customs';
import { draftLateBillEntriesTool } from './tools/lateBill';
import {
  batchesOfTool,
  serialsOfTool,
  whereIsBatchTool,
  whereIsSerialTool,
} from './tools/stockTrace';
import {
  draftInvoiceFromReceipt,
  draftInvoiceFromShipment,
  draftReceiptFromInvoice,
  draftShipmentFromInvoice,
  draftStockReturnForNote,
  draftStockReturnTool,
} from './tools/stockLinks';

import { getNoteTotalsTool } from './tools/noteTotals';
import { getOpenAmountsTool } from './tools/openAmounts';
import { getPartyStatementTool, listOverdueTool } from './tools/partyStatement';
import { setShippingBill } from './tools/exports';

export const AGENT_TOOLS: Record<string, AgentTool> = Object.fromEntries(
  [
    describeSchema,
    getCompanyContext,
    createParty,
    setPartyGst,
    // #111 P4: a Vietnamese party's foreign contractor tax defaults.
    setPartyForeignContractor,
    // Issue 120 SG9a part 2: a Singapore party's GST registration number.
    setPartyGstRegistrationNumber,
    setPartyLegalIdentity,
    setCompanyPeppolId,
    setUnitUneceCode,
    getInvoiceNowStoredData,
    // #128: a document's VND rate, for VND returns on books in another currency.
    setVndRates,
    getVndRates,
    getVndStatementRates,
    setShippingBill,
    setParty1099,
    setPartySalesTaxExemption,
    // #99: an account's Schedule C line (master data, posts nothing).
    setAccountScheduleCLineTool,
    // #174 (task us6): the 1099 forms received, the agent's own.
    record1099Received,
    // #102: an account's Form 1120 / Schedule L line (master data).
    setAccountForm1120LineTool,
    // #101 part 2: an account's Form 1120-S / Schedule L line (master data).
    setAccountForm1120SLineTool,
    getDonorContributionsTool,
    getDonorAcknowledgmentCheckTool,
    setContributionValueTool,
    printDonorLetterTool,
    createItem,
    updateItem,
    updateAccountingSettings,
    getChartOfAccountsTool,
    listAccountTypeMismatchesTool,
    createAccountTool,
    renameAccountTool,
    setAccountDisabledTool,
    setAccountContributionTool,
    // #105-4: the part of an expense counted as an investment expense.
    setAccountInvestmentShareTool,
    changeAccountTypeTool,
    deleteAccountTool,
    getNumberSeriesTool,
    getNumberSeriesHistoryTool,
    setNumberSeriesTool,
    listQuestionsTool,
    writeQuestionTool,
    withdrawQuestionTool,
    takeQuestionMessageTool,
    reportQuestionMessageTool,
    recordQuestionReplyTool,
    linkQuestionDraftTool,
    getContactsTool,
    setPartyContactTool,
    setCompanyContactTool,
    getTaxTemplatesTool,
    createTaxTemplateTool,
    updateTaxTemplateTool,
    // #42 P4: cost centres and projects.
    listDimensionsTool,
    createCostCenterTool,
    updateCostCenterTool,
    createProjectTool,
    updateProjectTool,
    // #90: donor restrictions (US nonprofit pack).
    listDonorRestrictionsTool,
    createDonorRestrictionTool,
    updateDonorRestrictionTool,
    createDraftRestrictionReleaseTool,
    // #104 P2: an association's reserve.
    draftFundTransferTool,
    listFundsTool,
    listReserveComponentsTool,
    // #104 P3a: a homeowners' association's units and settings.
    listPropertyUnitsTool,
    createPropertyUnitTool,
    recordUnitOwnerTool,
    getUnitLedgerTool,
    updateHoaSettingsTool,
    // #104 P3b: the assessment schedule.
    createAssessmentScheduleTool,
    listAssessmentSchedulesTool,
    draftDueAssessmentsTool,
    redraftAssessmentPeriodTool,
    // #104 P4: delinquency and late fees.
    listDelinquentUnitsTool,
    draftLateFeesTool,
    getPrintDataTool,
    printDocumentTool,
    printTillReceiptTool,
    printPartyStatementTool,
    attachSourceTool,
    detachSourceTool,
    listSourcesTool,
    createDraftSalesInvoice,
    createDraftPurchaseInvoice,
    updateDraftInvoice,
    // #18: stock.
    createLocationTool,
    listLocationsTool,
    getInventorySettingsTool,
    updateInventorySettingsTool,
    createDraftPurchaseReceipt,
    createDraftShipment,
    createDraftStockMovement,
    updateDraftStockDocument,
    // #19: receipts and shipments from invoices, and the reverse.
    draftReceiptFromInvoice,
    draftShipmentFromInvoice,
    draftInvoiceFromReceipt,
    draftInvoiceFromShipment,
    // #61 part 2: a credit or debit note's goods return.
    draftStockReturnForNote,
    // Issue 364: goods that go back before they are billed.
    draftStockReturnTool,
    // #20: where each batch and serial number is.
    whereIsBatchTool,
    whereIsSerialTool,
    batchesOfTool,
    serialsOfTool,
    // lead (core2 r9): group accounts and goods received not billed.
    listGroupAccountReferencesTool,
    getReceivedNotBilledTool,
    // Issue 221: an old purchase invoice's discount, cleared from 3389.
    draftReceiptDiscountCorrectionTool,
    // Issue 403: an import's customs papers.
    draftCustomsDeclarationTool,
    draftCustomsBookingTool,
    draftCustomsSlipTool,
    listCustomsDeclarationsTool,
    // Issue 301: a bill entered after its goods left in a later year.
    draftLateBillEntriesTool,
    // #21: till sessions, read-only.
    listTillSessionsTool,
    getTillSessionTool,
    getStockLedgerTool,
    getStockBalanceTool,
    getStockValueTieTool,
    createDraftQuote,
    updateDraftQuote,
    getQuoteTool,
    listQuotesTool,
    convertQuoteToInvoice,
    // #47: orders.
    createDraftSalesOrder,
    createDraftPurchaseOrder,
    updateDraftOrder,
    confirmOrderTool,
    amendOrderTool,
    closeOrderTool,
    cancelOrderTool,
    getOrderTool,
    listOrdersTool,
    draftInvoiceFromOrderTool,
    draftShipmentFromOrderTool,
    draftReceiptFromOrderTool,
    convertQuoteToOrderTool,
    createLeadTool,
    updateLeadTool,
    getLeadTool,
    listLeadsTool,
    convertLeadToCustomerTool,
    createPriceListTool,
    updatePriceListTool,
    getPriceListTool,
    listPriceListsTool,
    createPricingRuleTool,
    updatePricingRuleTool,
    getPricingRuleTool,
    listPricingRulesTool,
    createCouponCodeTool,
    updateCouponCodeTool,
    listCouponCodesTool,
    createLoyaltyProgramTool,
    updateLoyaltyProgramTool,
    getLoyaltyProgramTool,
    listLoyaltyProgramsTool,
    setCustomerLoyaltyProgramTool,
    getCustomerLoyaltyTool,
    listForeignSalePointsTool,
    listChangedInvoicesTool,
    getBooksCheckTool,
    createUnitTool,
    listUnitsTool,
    setItemUnitsTool,
    getItemUnitsTool,
    listItemsTool,
    createDraftCreditNote,
    createDraftPayment,
    discardDraft,
    requestApproval,
    getApprovalTool,
    listApprovals,
    submitDocument,
    cancelDocument,
    requestBatchApprovalTool,
    getBatchApprovalTool,
    listBatchApprovalsTool,
    submitBatchTool,
    listOutstandingInvoices,
    listOutstandingPurchaseInvoices,
    // #45: statements and the overdue list.
    getPartyStatementTool,
    listOverdueTool,
    // Issue 413: notes whose total Frappe Books worked out.
    getNoteTotalsTool,
    getOpenAmountsTool,
    getSetupStatusTool,
    getKnownLimitsTool,
    getTrialBalance,
    sayingCircular71(getProfitAndLossTool),
    sayingCircular71(getBalanceSheetTool),
    getGeneralLedgerTool,
    getReturnTaxAuditTool,
    // Task rd2 (#133): line discounts given as an amount, read-only.
    getLineDiscountAuditTool,
    sayingCircular71(getCashFlowStatementTool),
    sayingCircular71(getChangesInEquityTool),
    // Issue 232: FP&A phase 1, read-only key figures.
    getFinanceKpisTool,
    getCashForecastTool,
    // Issue 236: how customers pay, and whom to chase, read-only.
    getPaymentBehaviourTool,
    getChaseListTool,
    // Issue 235: the tax calendar, read-only.
    getTaxCalendarTool,
    getVatCutStatusTool,
    // Issue 239: from profit to the change in cash, read-only.
    getCashBridgeTool,
    // Issue 239 round 2: why a figure changed, and its drivers, read-only.
    explainChangeTool,
    // Issue 237: the controls' findings (duplicates, round 1), read-only.
    getControlFindingsTool,
    // Issue 308: the new ones each morning, and that the owner has them.
    takeNewFindingsTool,
    confirmOwnerToldTool,
    // Issue 241: the owner's packs, read-only.
    getOwnerBriefTool,
    // Issue 241 round 2: the owner's covenant sets, and the lender pack.
    getCovenantsTool,
    sayingCircular71(getLenderPackTool),
    getBoardSummaryTool,
    printPackTool,
    setStatementClassificationTool,
    // Issue 170: a sole proprietor's Owner's Capital and Owner's Draws.
    setUpOwnerAccountsTool,
    createFixedAssetTool,
    getFixedAssetRegisterTool,
    getFixedAssetMatchCandidatesTool,
    getIndivisibleBookTool,
    createDraftDepreciationTool,
    createDraftAssetDisposalTool,
    createAllocationScheduleTool,
    getAllocationSchedulesTool,
    createDraftAllocationsTool,
    sayingCircular71(getTrialBalanceTT133Tool, { csv: false }),
    sayingCircular71(listStatutoryFormsTool),
    sayingCircular71(getStatutoryFormTool),
    sayingCircular71(printStatutoryFormTool),
    // #108 part 3: the accounting books (sổ kế toán), read-only.
    listAccountingBooksTool,
    getAccountingBookTool,
    printAccountingBookTool,
    // agent r191: the types in force since the books began.
    getOrganizationTypesInForceTool,
    // #116 116-5 (agent r193): a micro-enterprise's status and its TT132 opening.
    getMicroStatusTool,
    getMicroUntakenEntriesTool,
    // Task vn12 (piece 4): its VAT and CIT as a % of revenue, read-only.
    getMicroRevenueTaxTool,
    getCooperativeRevenueTaxTool,
    createDraftOpeningFromTt132Tool,
    // Task vn12: opening stock received by item counts once.
    createDraftOpeningStockOffsetTool,
    // #74 A1 part 1 (agent r200): card takings on a clearing account.
    getCardClearingTool,
    draftCardPayoutTool,
    // #112 part 1: a household business's threshold and tax status, read-only.
    getHouseholdThresholdTool,
    getHouseholdTaxStatusTool,
    getHouseholdTaxTool,
    // #135 (task hh3): the returns' figures and the bank list (01/BK-STK).
    getHouseholdReturnTool,
    getHouseholdReturnsTool,
    getHouseholdBankAccountsNoticeTool,
    setHouseholdPaymentAccountTool,
    // #137 (task hh4): the opening list 01/BK-HTK, read-only.
    getHouseholdOpeningListTool,
    getHouseholdIncomeSettlementTool,
    getHouseholdTaxMethodsTool,
    // Issue 138 (task vn9): the owner's own money, read and drafted.
    getHouseholdOwnerMoneyTool,
    createDraftHouseholdOwnerMoneyTool,
    // #139 (task hh5): the property master and lease register (master
    // data), and a Vietnamese landlord's 01/BĐS preview (read-only).
    createRentalPropertyTool,
    updateRentalPropertyTool,
    listRentalPropertiesTool,
    createLeaseTool,
    updateLeaseTool,
    endLeaseTool,
    addLeaseCompensationTool,
    listLeasesTool,
    getLandlordTaxTool,
    getVatInvoiceListTool,
    getVatReturnTool,
    // Issue 287: purchases whose VAT isn't where the method puts it.
    getPurchaseVatCheckTool,
    // Issue 321: sales with VAT of a company that pays it on revenue.
    getSalesVatCheckTool,
    // #120 SG7: Singapore's GST F5 return, read-only (preview).
    getGstF5ReturnTool,
    getSgGstListingsTool,
    // Issue 120: Form C-S headline figures, read-only (preview).
    getSgFormCsHeadlineTool,
    // Issue 120: Form C-S tax adjustments, read-only (preview).
    getSgFormCsTaxAdjustmentsTool,
    // Issue 120, InvoiceNow slice 1: the readiness check, read-only.
    checkInvoiceNowReadinessTool,
    prepareInvoiceNowFilesTool,
    getInvoiceNowFileTool,
    getPitReturnTool,
    getPitFinalisationTool,
    getFctReturnTool,
    getCitQuartersTool,
    getCitReturnTool,
    getRelatedPartyTransactionsTool,
    // #114 round 3: e-invoices, read-only.
    getEInvoiceStatusTool,
    previewEInvoiceTool,
    getGstRegisterTool,
    getGstr1Tool,
    getSalesTaxLiabilityTool,
    get1099Totals,
    getForm990Summary,
    // #105-3a: a private foundation's month-end investment values.
    getInvestmentValues,
    // #105-2c: a private foundation's grants, read.
    getGrants,
    getGrant,
    // #104 P5: a homeowners' association's Form 1120-H preview.
    getForm1120HPreview,
    // #105-4: a private foundation's excise tax (preview).
    getForm990pfExciseTax,
    // #105-5: a private foundation's minimum distribution (preview).
    getForm990pfDistribution,
    // #105-6: a private foundation's Form 990-PF summary (preview).
    getForm990pfSummary,
    // #99: the Schedule C summary (preview).
    getScheduleCSummary,
    // #177: Schedule SE to date and the 1040-ES dates (preview).
    getScheduleSePreview,
    getShareholders,
    // #100 P1 (core r115): a partnership's partners (read).
    getPartners,
    // #113 C5 (task m113): a Vietnamese cooperative's reads and capital.
    getCooperativeCharter,
    getMembers,
    getMemberBusiness,
    draftMemberCapitalTool,
    // #101 part 3 (agent r203b): a distribution to a shareholder, drafted.
    draftShareholderDistributionTool,
    // #113 C4 (task i113): a cooperative's income distribution (preview).
    getIncomeDistributionTool,
    draftIncomeDistributionTool,
    draftPartnerContributionTool,
    draftPartnerDistributionTool,
    draftGuaranteedPaymentTool,
    // #105 105-2b (core-dev): a private foundation's grant drafts.
    draftGrantTool,
    draftGrantPaymentTool,
    draftGrantReductionTool,
    // #105 105-3b: a private foundation's fair value adjustment, drafted.
    draftFairValueAdjustmentTool,
    // #102 part 1: the Form 1120 summary (preview).
    getForm1120Summary,
    // #101 part 2: the Form 1120-S summary and K-1s (preview).
    getForm1120SSummary,
    // #100 P3 (tools r163): the Form 1065 summary and K-1s (preview).
    getForm1065Summary,
    // #103 round 4 (task 103p): US payroll taxes, previews.
    getPayrollLiabilitiesTool,
    getDepositScheduleTool,
    getForm941Tool,
    // #103 (core r104): the year's Form 940 and W-2/W-3 totals, previews.
    getForm940Tool,
    getW2TotalsTool,
    listAgentActions,
    importBankStatement,
    listUnreconciledBankLinesTool,
    suggestMatchesTool,
    reconcileBankLineTool,
    unreconcileBankLineTool,
    removeBankLineTool,
    createDraftFromBankLineTool,
    getBankReconciliationTool,
    createDraftJournalEntryTool,
    // Issue 231: a draft entry's linked records.
    setJournalLinksTool,
    createDraftRevaluationTool,
    calculateVnPayrollTool,
    createDraftVnPayrollEntryTool,
    setPayrollMappingTool,
    getPayrollMappingsTool,
    importPayrollRunTool,
    setCsvMappingTool,
    getCsvMappingsTool,
    importCsvTool,
    createRecurringTemplateTool,
    updateRecurringTemplateTool,
    setRecurringTemplateDisabledTool,
    draftDueRecurringTool,
    redraftRecurringPeriodTool,
    listRecurringTemplatesTool,
    getRecurringTemplateTool,
    setBudgetTool,
    // Issue 233 round 2: a draft budget discarded.
    discardBudgetDraftTool,
    getBudgetsTool,
    getBudgetVarianceTool,
    getProjectComparisonTool,
    // Issue 234 round 1: what-if copies of the books.
    ...WHATIF_TOOLS,
    ...EXPENSE_CLAIM_TOOLS,
    updatePartyAccountTool,
    updatePartyPaymentTerms,
    setTillSettingsTool,
    // #114 (agent r205): the e-invoice template and series, while off.
    setEInvoiceSettingsTool,
    createDraftClosingEntriesTool,
    getPeriodCloseCheckTool,
    createDraftSettlementTool,
    importJournalTool,
    importChartFromTrialBalanceTool,
    importOpeningBalancesTool,
    createDraftOpeningFromTt200Tool,
    compareOldTrialBalanceTool,
    getOldTrialBalanceComparisonTool,
    importSalesInvoicesTool,
    importPurchaseInvoicesTool,
  ].map((t) => [t.name, t])
);

/** Tools that existed in an earlier version, with what replaces them. */
export const RETIRED_TOOLS: Record<string, string> = {
  record_payment:
    'record_payment was replaced in Spike 02: call create_draft_payment, then request_approval, and after an approver approves it, submit_document { schemaName: "Payment" }.',
};

/**
 * Actions that are the owner's, not an agent's: asking for one names where
 * the owner does it (FORBIDDEN, reason OWNER_ONLY).
 */
export const OWNER_ONLY_ACTIONS: Record<string, string> = {
  // Issue 376: whether this company file is a copy or the books.
  mark_company_copy:
    'mark_company_copy is not an agent tool: only the owner marks a company file as a copy, in Settings (POST /api/company-copy/mark). Every answer about a copy has companyCopy.',
  change_company_copy:
    "change_company_copy is not an agent tool: only the owner says whether documents may be tried in a copy, in Settings (POST /api/company-copy/change). Don't ask for it unless the Human says so.",
  unmark_company_copy:
    "unmark_company_copy is not an agent tool: only the owner says that a file is the books, in Settings (POST /api/company-copy/books). Tell the owner both choices and don't recommend one.",
  // Issue 361: what is accepted as changed outside Pacioli is the owner's.
  turn_ledger_record_on:
    "turn_ledger_record_on is not an agent tool: only the owner turns the record of documents, ledger and stock rows on, on the page Changes outside Pacioli (POST /api/books-check/on). An older Pacioli can't open the company afterwards: never suggest one.",
  record_documents_too:
    "record_documents_too is not an agent tool: only the owner has the documents recorded as well, on the page Changes outside Pacioli (POST /api/books-check/documents). An older Pacioli can't open the company afterwards.",
  turn_ledger_record_off:
    'turn_ledger_record_off is not an agent tool: only the owner turns the record of documents, ledger and stock rows off (POST /api/books-check/off). Never ask for it.',
  start_ledger_record_again:
    'start_ledger_record_again is not an agent tool: only the owner accepts what was changed outside Pacioli, once it is explained (POST /api/books-check/again). Never suggest it to make a finding go away.',
  // Issue 310: whom the agent may ask about a transaction, and when.
  approve_ask_person:
    "approve_ask_person is not an agent tool: only the owner says whom you may ask about a transaction, one person at a time, as a Human in Settings, People your agent may ask (POST /api/asking/approve). Never write to anybody the owner hasn't approved there. To an approved person, send only the exact text that take_question_message gives you, once, and nothing else.",
  set_ask_limits:
    'set_ask_limits is not an agent tool: only the owner sets how many messages a day may go out, and when, in Settings, People your agent may ask (POST /api/asking/limits). Propose looser limits or more people only if the Human asks.',
  start_asking:
    'start_asking is not an agent tool: only the owner turns questions to people on, or back on after a stop, in Settings, People your agent may ask (POST /api/asking/start).',
  stop_asking:
    'stop_asking is not an agent tool. If something is wrong with a question or an answer, write to nobody and tell the owner at once: "Stop new questions" is in their menu on every page (POST /api/asking/stop).',
  settle_ask_message:
    'settle_ask_message is not an agent tool: only the owner looks in the channel and says whether a message went out, on the page People your agent may ask (POST /api/asking/settle). You say what you know with report_question_message.',
  settle_ask_answer:
    'settle_ask_answer is not an agent tool: only the owner says which message an answer belongs to, puts it aside or keeps it for themselves, on the page People your agent may ask (POST /api/asking/answer). Never record it again with another number or address: tell them that it is there.',
  remove_ask_answer:
    'remove_ask_answer is not an agent tool: only the owner removes the text and the files of an answer, once it is put aside, on the page People your agent may ask (POST /api/asking/remove-answer).',
  no_ask_reminder:
    'no_ask_reminder is not an agent tool: only the owner says that nobody is asked a second time about a message, on the page People your agent may ask (POST /api/asking/no-reminder).',
  remove_ask_person:
    'remove_ask_person is not an agent tool: only the owner removes somebody you may ask, in Settings, People your agent may ask (POST /api/asking/remove). If somebody asks not to be written to, write to them no more and tell the owner.',
  accept_company_file:
    "accept_company_file is not an agent tool: only the owner accepts that the company file isn't the one Pacioli wrote last (POST /api/books-check/accept), and last of all, once what is missing was entered again. Never suggest it to make a finding go away.",
  // Issue 413: the owner's word on a note from Frappe Books.
  answer_note_total:
    'answer_note_total is not an agent tool: only the owner says that a note is settled, or that its total is right (POST /api/note-totals/answer). Read the notes with get_note_totals, and tell the owner their words.',
  // Issue 416: the owner's word on an open amount from Frappe Books.
  answer_open_amount:
    'answer_open_amount is not an agent tool: only the owner says how much money really came in or went out for an invoice from Frappe Books (POST /api/open-amounts/answer). Read them with get_open_amounts, and tell the owner their words.',
  // #112: a household business's tax status.
  set_household_tax_status:
    "set_household_tax_status is not an agent tool: only the owner sets a household business's tax status, on the approver surface (POST /api/approvals/settings householdTaxStatus). Agents read it with get_household_tax_status.",
  // task hh6 (hh4 follow-up 11): correcting a tax status row.
  correct_household_tax_status:
    "correct_household_tax_status is not an agent tool: only the owner corrects a household business's tax status row entered by mistake, on the day it was recorded, on the approver surface (POST /api/approvals/settings householdTaxStatus with correction: true). Agents read it with get_household_tax_status.",
  // #134: a household business's sector groups and allowance spread.
  set_micro_business_kinds:
    "set_micro_business_kinds is not an agent tool: only the owner says which kind of business each of a micro-enterprise's business lines is, on the approver surface (POST /api/approvals/settings microBusinessKinds). Read the result with get_micro_revenue_tax.",
  set_household_tax_setup:
    "set_household_tax_setup is not an agent tool: only the owner chooses a household business's sector groups and how the 1-billion allowance is spread, on the approver surface (POST /api/approvals/settings householdTaxSetup). Agents read them with get_household_tax.",
  // Task vn12 (#188): revenue invoiced with the temporary VAT cut.
  set_household_vat_cut:
    "set_household_vat_cut is not an agent tool: only the owner enters a household business's revenue invoiced with the temporary VAT cut, on the approver surface (POST /api/approvals/settings householdVatCut). Agents read it with get_household_tax (vatCut).",
  // Issue 138 (task vn9): whether an entry is the owner's own money.
  answer_household_owner_money:
    "answer_household_owner_money is not an agent tool: only the owner or a named approver answers whether an entry is the owner's own money, on the Household page (POST /api/approvals/household-owner-answer). Agents read the answers with get_household_owner_money (toCheck).",
  // Issue 237 round 3: a person dismisses a control finding and signs off.
  answer_control_finding:
    'answer_control_finding is not an agent tool: only the owner or a named approver dismisses a control finding (or takes a dismissal back), on the Control findings page (POST /api/approvals/control-finding-answer). Agents read the answers with get_control_findings and ask the person.',
  // Issue 308: a person says that nothing is missing for a recurring period.
  answer_recurring_period:
    "answer_recurring_period is not an agent tool: only the owner or a named approver says that a period of a recurring document was entered another way or isn't needed, or that a template was rightly ended (or takes that back), on the Recurring documents page (POST /api/approvals/recurring-period-answer). Agents see it as answeredByPerson of draft_due_recurring, and ask the person.",
  // Issue 293, part 2: when a purchase bill was due, or how it was paid.
  answer_purchase_payment:
    "answer_purchase_payment is not an agent tool: only the owner, a named approver or a Delegate answers when a purchase bill was due by contract, or how a payment was made that its account doesn't tell (POST /api/approvals/purchase-payment-answer); that a bill was set off, or paid by a third party or an employee, only a person. Agents read the bills with get_vat_return and get_cit_return (notByBank) and ask.",
  // Task fa2 (#246 round 2): a person matches a posted entry to assets.
  match_fixed_asset_entry:
    'match_fixed_asset_entry is not an agent tool: only the owner or a named approver matches a posted entry that names no asset to fixed assets, or takes a match back (POST /api/approvals/fixed-asset-match). Agents read the entries, proposals and matches with get_fixed_asset_match_candidates and ask the person.',
  sign_off_control_findings:
    "sign_off_control_findings is not an agent tool: only the owner or a named approver signs off a period's review of control findings (POST /api/approvals/control-signoff). Agents read the sign-offs with get_control_findings.",
  // #139 (task hh5): a landlord's filing choice and allowance spread.
  set_landlord_year:
    'set_landlord_year is not an agent tool: only the owner chooses whether a landlord files once or twice a year and how the 1-billion allowance is spread over the leases, on the approver surface (POST /api/approvals/settings landlordYear). Agents read them with get_landlord_tax.',
  // Issue 290: points are the customer's money when used.
  correct_loyalty_points:
    "correct_loyalty_points is not an agent tool: only the owner corrects the points of a sale in another currency, on the customer's points page (POST /api/approvals/loyalty-points-correction). Agents name the sales with list_foreign_sale_points.",
  // Issue 384: it changes what a filed VAT list showed.
  put_lines_back:
    'put_lines_back is not an agent tool: only the owner puts the lines of a posted invoice back to what was approved, on the page Changed invoices (POST /api/approvals/put-lines-back). Agents name the invoices with list_changed_invoices.',
  // Issue 241 round 2: a lender's covenants are the owner's agreement.
  set_covenants:
    "set_covenants is not an agent tool: only the owner saves a lender's covenants, as a Human on the approver surface (POST /api/approvals/settings covenants). Agents read them with get_covenants.",
};

export const CONVENTIONS = {
  transport:
    'POST /api/agent-tools/<tool> with the input object as the JSON body (or POST /api/agent-tools/invoke with {"tool","input"}).',
  response:
    'Success: {"success":true,"tool","result","idempotency"?}. Failure: {"success":false,"tool","error","code","details"}; details.field / details.issues[] name the bad input path.',
  money:
    'Money is a decimal string ("1250.00"), never a JSON number. Results carry the full stored precision with at least two decimals. A text with digits in groups of three after a dot, a comma or a space ("500.000") is refused, a quantity too: send plain digits ("500000"). A quantity as a JSON number can\'t be checked: 1.500 kg on a Vietnamese paper is 1500.',
  dates: 'Dates are YYYY-MM-DD calendar dates in the company books.',
  writes:
    'Every write tool requires idempotencyKey, agentId and reason. Same key + same input → original result, nothing new created (idempotency.replayed = true). Same key + different input → 409 IDEMPOTENCY_KEY_REUSED.',
  drafts:
    'create_draft_* and update_draft_invoice never post to the ledger. submit_document posts one document (sales invoice, purchase invoice, payment, journal entry) and submit_batch posts the documents of an approved batch; nothing else posts; cancel_document is the only tool that reverses a posting. Bank tools (import_bank_statement, reconcile_bank_line, create_draft_from_bank_line) post nothing.',
  approvals:
    'Posting needs an approval: request_approval → an approver approves it on the approver surface (agents cannot) → submit_document. The approval covers the draft exactly as it was when requested; any later change makes it stale (APPROVAL_STALE) and needs a new request_approval. Cancelling a posted document needs its own approval: request_approval with action "cancel", then cancel_document. Many drafts (an import) can share one approval: request_batch_approval → the approver approves the batch from its summary → submit_batch; an edited draft drops out (APPROVAL_STALE) and needs a new request.',
};

export function listAgentToolsManifest() {
  return {
    name: 'pacioli-agent-tools',
    version: 2,
    conventions: CONVENTIONS,
    tools: Object.values(AGENT_TOOLS).map((t) => ({
      name: t.name,
      kind: t.kind,
      description: t.description,
      endpoint: `/api/agent-tools/${t.name}`,
      inputSchema: t.input.schema(),
    })),
  };
}
