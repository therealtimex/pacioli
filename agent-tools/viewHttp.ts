/**
 * Read-only view API for the Human (Spike 06 WP4): what the UI's read pages
 * show. GET only; nothing here writes (no AgentToolCall row either: the
 * agent tools reused are read tools, which are not logged).
 *
 *   GET /api/view/company                        get_company_context
 *   GET /api/view/trial-balance?from&to&format   get_trial_balance (plain, default)
 *                                                or get_trial_balance_tt133 (tt133)
 *   GET /api/view/old-books?comparison           get_old_trial_balance_comparison (309)
 *   GET /api/view/ledger?account&from&to         one account's (or group's) posted
 *       [&costCenter|project|unassigned]         lines with a running balance; #72:
 *       [&closingEntries&since]                  by cost centre or project, closing
 *                                                entries left out, the opening from
 *                                                the fiscal year's start
 *   GET /api/view/document/:schemaName/:name     one document, its ledger entries,
 *                                                and the approvals and batches it is in
 *   GET /api/view/stock-ledger?toDate=…[&fromDate&item&location]   get_stock_ledger (#18)
 *   GET /api/view/stock-balance?asOf=…[&item&location]             get_stock_balance
 *   GET /api/view/stock-value-tie?asOf=…                            get_stock_value_tie
 *   GET /api/view/party-statement?party&from&to[&side&format]       get_party_statement (#45)
 *   GET /api/view/overdue?asOf[&minDaysOverdue&side]                list_overdue
 *   GET /api/view/collections?asOf[&horizonDays&limit]              get_chase_list (#236)
 *   GET /api/view/collections-party?asOf&party                      get_payment_behaviour (#236)
 *   GET /api/view/batch?batch=…[&asOf]                              where_is_batch (#20)
 *   GET /api/view/serial?serialNumber=…[&asOf]                      where_is_serial
 *   GET /api/view/item-batches?item=…[&asOf]                        batches_of
 *   GET /api/view/item-serials?item=…[&asOf]                        serials_of
 *   GET /api/view/group-account-references                         list_group_account_references
 *   GET /api/view/received-not-billed?asOf=…                        get_received_not_billed
 *   GET /api/view/profit-and-loss?from&to&periodicity&compare&format
 *                                                get_profit_and_loss
 *   GET /api/view/balance-sheet?date&periodStart&compare&compareDate&format
 *                                                get_balance_sheet
 *   GET /api/view/general-ledger?from&to&account&party&referenceType
 *       &referenceName&limit&offset&format       get_general_ledger, paged
 *   GET /api/view/period-close?from&to           get_period_close_check
 *   GET /api/view/statutory-forms?asOf&from&to list_statutory_forms
 *   GET /api/view/statutory-form?form&asOf|from&to&format&translation
 *                                                get_statutory_form
 *   GET /api/view/statutory-form.pdf?form&asOf|from&to&translation
 *                                                print_statutory_form (#108)
 *   GET /api/view/accounting-books               list_accounting_books (#108)
 *   GET /api/view/organization-types             get_organization_types_in_force (r191)
 *   GET /api/view/accounting-book?book&from&to&account&party&format
 *                                                get_accounting_book
 *   GET /api/view/accounting-book.pdf?book&from&to&account&party
 *                                                print_accounting_book
 *   GET /api/view/household?from&to             #112: a household business's
 *                                                page (threshold, tax status,
 *                                                money in and out, S1a-HKD)
 *   GET /api/view/cash-flow?from&to&periodicity&compare&format
 *                                                get_cash_flow_statement
 *   GET /api/view/changes-in-equity?from&to&compare&format
 *   GET /api/view/fixed-assets?asOf
 *   GET /api/view/allocations?asOf
 *                                                get_changes_in_equity
 *   GET /api/view/vat-invoices?kind&from&to      get_vat_invoice_list
 *   GET /api/view/reserve-components?from&to    list_reserve_components
 *                                                (core2 r182, #104 P6)
 *   GET /api/view/funds                          list_funds (core r138, #104 P6)
 *   GET /api/view/member-business?from&to       get_member_business (task k113,
 *                                                issue 113 C7): a cooperative's
 *                                                business with members
 *   GET /api/view/coop-members?asOf             get_members (task k113): a
 *                                                cooperative's members register
 *   GET /api/view/property-units?date&includeDisabled
 *                                                list_property_units (core r138)
 *   GET /api/view/unit-ledger?unit               get_unit_ledger (core r138)
 *   (profit-and-loss and balance-sheet take groupBy=fund: core r138)
 *   GET /api/view/vat-return?period&carriedForwardIn&adjustmentDown
 *       &adjustmentUp&takenOver&investmentOffset&refundRequested
 *                                                get_vat_return (#109)
 *   GET /api/view/purchase-vat?format              get_purchase_vat_check (#287)
 *   GET /api/view/customs?declaration              list_customs_declarations (#403)
 *                                                  and get_sales_vat_check (#321)
 *   GET /api/view/invoicenow-older-identity?party  #120 inf0 (lic): one
 *                                                party's older invoices whose
 *                                                UEN the owner confirms
 *   GET /api/view/party-gst-correction?party     task gn1: what the owner's
 *                                                correction of a party's GST
 *                                                number changes
 *   GET /api/view/gst-f5?period&fromDate&toDate  get_gst_f5_return (#120 SG7,
 *                                                preview), and beside it
 *                                                check_invoicenow_readiness
 *                                                (issue 120, InvoiceNow
 *                                                slice 1) for its period
 *   POST /api/view/pit-return {period, runs, pitAccount?}
 *                                                get_pit_return (#109; a read
 *                                                with a JSON body: GET refused)
 *   POST /api/view/pit-finalisation {year, runs, filedQuarters?, pitAccount?}
 *                                                get_pit_finalisation (#109
 *                                                part 4; POST, as pit-return)
 *   GET  /api/view/foreign-contractors
 *   GET  /api/view/contractor-goods?party
 *   GET  /api/view/related-parties
 *   GET  /api/view/related-party-year?year
 *   GET  /api/view/vnd-rates?from&to
 *   POST /api/view/fct-return {period, contractors, payment?, vatAccount?,
 *                              citAccount?}
 *                                                get_fct_return (#109 part 4;
 *                                                POST, as pit-return)
 *   GET /api/view/cit-quarters?year&annualEstimate&annualFinalised&citAccount
 *                                                get_cit_quarters (#109)
 *   GET /api/view/einvoices?invoice&state&from&to&limit
 *                                                get_einvoice_status (#114)
 *   GET /api/view/bank                           each bank account: balances, latest
 *                                                statement, unreconciled lines
 *   GET /api/view/bank/lines?account&status&from&to&limit
 *                                                statement lines and their match
 *   GET /api/view/agent-actions?limit&before&referenceType&referenceName
 *                                                list_agent_actions, paged
 *   GET /api/view/accounts?account&rootType&includeDisabled
 *                                                get_chart_of_accounts, and with
 *                                                `account` its change history
 *   GET /api/view/number-series?schemaName       get_number_series
 *   GET /api/view/contacts?party                 get_contacts (the company's, and
 *                                                with `party` that party's), and
 *                                                the change history
 *   GET /api/view/link-candidates/:schemaName  issue 231: records a journal
 *        entry may link (posted), by number, party or amount (?q=, ?limit=)
 *   GET /api/view/sources/:schemaName/:name     list_sources (#36), and their
 *                                                change history
 *   GET /api/view/source-file/:sha256           one attached source file's bytes
 *                                                (handleSourceFileRequest)
 *   GET /api/view/print/:schemaName/:name       print_document: the PDF of a
 *                                                SalesInvoice, PurchaseInvoice or
 *                                                Payment (base64 in the JSON);
 *                                                ?simplified=true a simplified
 *                                                tax invoice (#120 SG6b-2)
 *   GET /api/view/payroll-mappings?name         get_payroll_mappings, with the
 *                                               mapping's history
 *   GET /api/view/tax-templates?name            get_tax_templates (rows, where
 *                                                used, frozen), and with `name`
 *                                                its change history
 *   GET /api/view/quotes?party&search&invoiced&limit list_quotes (#12, #148)
 *   GET /api/view/quotes/:name                   get_quote: one quote, its invoices
 *   GET /api/view/orders?side&filter&party&search&limit list_orders: open orders, the backlog
 *   GET /api/view/order/:name                    get_order: one order, its progress and documents
 *   GET /api/view/price-lists?for&includeDisabled  list_price_lists (#14)
 *   GET /api/view/price-lists/:name              get_price_list: its rates
 *   GET /api/view/units                          list_units: units, item conversions (#17)
 *   GET /api/view/leads?status&limit             list_leads (#13)
 *   GET /api/view/leads/:name                    get_lead: one lead, its customer
 *   GET /api/view/pricing-rules?item&includeDisabled  list_pricing_rules (#15)
 *   GET /api/view/coupon-codes?pricingRule&includeDisabled  list_coupon_codes (#15)
 *   GET /api/view/loyalty-programs?includeDisabled  list_loyalty_programs (#16)
 *   GET /api/view/customer-loyalty/:party        get_customer_loyalty: points and entries
 *   GET /api/view/foreign-sale-points       list_foreign_sale_points (issue 290)
 *   GET /api/view/changed-invoices          list_changed_invoices (issue 384)
 *   GET /api/view/books-check               what the last check found (issue 361)
 *                                                (?asOf, the day redeemable points are counted at)
 *
 * Auth is the approver surface's (approverHttp.ts): `Authorization: Bearer
 * <PACIOLI_APPROVER_TOKEN>`, no loopback exemption, the agent token refused
 * (403), any other token or none refused (401). Responses use the approver
 * routes' envelope ({ success: true, … } or { success: false, error, code,
 * details }) and money as decimal strings in the company currency (foreign
 * amounts in the account's currency where named so).
 */
import {
  linkCandidates,
  relatedRecordsOf,
  SEARCH_LANGUAGES,
} from './relatedRecords';
import { LINKED_TYPES } from 'models/baseModels/JournalEntry/journalLinks';
import { foreignContractorsView } from './fctTermsOwner';
import { goodsBillsView } from './fct/goodsView';
import { relatedPartiesView } from './relatedPartyOwner';
import { lateBillOf } from './lateBills';
import { withDepreciationLeftOut } from './depreciationLeftOut';
import { withPayrollMonth } from './payroll/olderRules';
import { payByBankNow, withCashCost } from './notByBank';
import { withWriteOffOnto } from './writeOffOnto';
import { withCountsAsPaid } from './countsAsPaid';
import { withOpensOnlyIn } from './opensOnlyIn';
import { withForeignPaidBefore } from './foreignPaidBefore';
import { withForeignPaidTwice } from './foreignPaidTwice';
import { withHeldTaxNotes } from './heldTaxNotes';
import { vndRatesView } from './vndRateOwner';
import { IncomingMessage } from 'http';
import { Fyo } from 'fyo';
import { getBankLine } from 'models/bank/bankStatement';
import { findBook } from 'regional/books';
import {
  bookStartOpeningRowsOn,
  openingEntriesOf,
} from 'reports/statements/ledger';
import {
  describeApproval,
  listApprovalRecords,
  POSTABLE_SCHEMAS,
} from './approvals';
import {
  TillCredential,
  authorizeApproverWho,
  authorizeReader,
  authorizeTill,
  recordReadBy,
  type ReaderWho,
} from './approverHttp';
import { mayReadFilesOf } from './asking/answers';
import { REPLY } from './asking/replies';
import { forViewer, noGrantsWords } from './tools/grants';
import {
  assertSessionVisible,
  cashierReturnSource,
  notATillSale,
  sessionLogin,
} from './till/tillCashier';
import { batchAskedAgain, getBatch } from './batches';
import {
  AgentToolError,
  FieldIssue,
  fieldError,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from './errors';
import {
  HOUSEHOLD_TAX_STATUS_WORDS,
  householdCashInOut,
  householdStatusSpans,
  requireHousehold,
  type HouseholdTaxStatusValue,
} from './household';
import { householdTaxCard } from './householdTax';
import { microRevenueTaxPage } from './microRevenueTaxPage';
import { carLimitPage } from './carLimitPage';
import { vatFiledPage } from './vat/setVatFiled';
import { stillGiven } from './vat/vatNumbers';
import { cooperativeRevenueTaxPage } from './cooperativeRevenueTaxPage';
import { savedCoopRevenueChoice } from './cooperativeRevenueTax';
import { landlordView } from './landlordTax';
import { householdTaxMethodsView } from './householdTaxMethods';
import { microSize } from './microSize';
import { householdOwnerCard } from './householdOwnerCard';
import { householdReturnsCard } from './householdReturns';
import { companyToday, companyTodaySync } from 'models/companyTimeZone';
import { statedFiscalYear } from 'models/fiscalYear';
import { filingChoiceOf, savedFiling } from 'models/taxFilingChoices';
import { olderIdentityOf } from './invoiceNowOlderIdentity';
import { partyGstCorrectionOf } from './partyGstCorrection';
import {
  JOURNAL_ENTRY,
  PAYMENT,
  SALES_INVOICE,
  companyCurrency,
  ledgerEntriesFor,
  loadDoc,
  loyaltyValueOf,
  serializeInvoice,
  serializeJournalEntry,
} from './helpers';
import { invoiceSettlements } from './invoiceSettlements';
import { payHere } from './uiPayment';
import { invoiceInDoubt } from './openAmountsList';
import { incomeDistributionPage } from './incomeDistributionPage';
import { memberAgreementsView } from './splitQuestions';
import { AGENT_TOOL_CALL } from './store';
import {
  numberSeriesHistory,
  numberSeriesHistoryInput,
} from './tools/numberSeriesHistory';
import type { BackupsView, NumberSeriesHistoryView } from './viewTypes';
import type {
  LedgerView,
  StatementLedgerQuery,
  TillSignedInView,
  DocumentApprovalRow,
  DocumentBatchRow,
  HistoryEventView,
} from './viewTypes';
import { invokeAgentTool, runRead, serialized } from './invoke';
import {
  BASES,
  DIMENSIONS,
  dimensionsFor,
  explainChange,
  groupAccounts,
  MAX_TOP,
} from './finance/drivers';
import type { ChangeArgs, ExplainedChange } from './finance/drivers';
import { csvLine } from './tools/vnReports';
import {
  accountRows,
  remarksOf,
  resolveAccount,
  treeOf,
} from './ledgerAccounts';
import { ledgerDateToISO, moneyToString } from './money';
import { InferShape, s } from './spec';
import { backupsView } from './backupsView';
import { settingsView } from './settingsView';
import { bankAccountOf, serializeLine } from './tools/bank';
import { serializePaymentDoc } from './tools/payments';
import { TAX_DEPRECIATION_PATTERN } from './tools/usForm1120';
import {
  PURCHASE_ORDER,
  SALES_ORDER,
  serializeOrder,
  signOffOf,
} from './tools/orders';
import type { Order } from 'models/baseModels/Order/Order';
import type { Doc } from 'fyo/model/doc';
import {
  BS_COMPARE,
  dimensionFilterOf,
  filterEcho,
  fiscalYearStartOf,
  GL_REFERENCE_TYPES,
  PL_COMPARE,
} from './tools/statements';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { organizationTypeOn } from 'models/organizationType';
import { savedCitReturnChoices } from 'models/regionalModels/vn/citReturnChoices';
import { dimensionTest } from 'models/baseModels/CostCenter/dimensions';
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import type { DimensionFilter } from 'reports/types';
import type { Money } from 'pesa';
import { settlingJournalEntries } from 'models/baseModels/JournalEntry/journalReference';
import { configAuditsFor } from './auditLog';
import { ROOT_TYPES } from './tools/chart';
import { EINVOICE_STATES } from './tools/einvoice';
import { SERIES_TYPES } from './tools/numberSeries';
import { LEAD_STATUSES } from './tools/leads';
import { companyContact, contactHistory, partyContact } from './tools/contacts';
import { offersFixedAssetVat } from './fixedAssetVat';
import { tillTaxItems } from './till/tillTaxItems';
import { taxTemplateHistory } from './tools/taxTemplates';
import { payrollMappingHistory } from './tools/payrollImport';
import {
  csvMappingHistory,
  importSourceOf,
  pastCsvImports,
} from './tools/csvImport';
import { VarianceArgs, varianceInput } from './tools/budgets';
import { ClaimsArgs, claimsInput } from './tools/expenseClaims';
import {
  dataFontDirs,
  printPdf,
  statementPdf,
  tillReceiptPdf,
} from './tools/print';
import { STATEMENT_LANGUAGES } from './print/statementPdf';
import { RECEIPT_LANGUAGES } from './print/receipt';
import {
  SOURCE_DOCUMENTS,
  isInline,
  readBytes,
  linksWithHash,
  sourceFilesFor,
  withMissing,
} from './sources/store';
import { isStockSchema, serializeStockDocument } from './tools/stock';
import { approvedSourceFile } from './sources/approved';
import { withAnswersBeside } from './asking/besideView';
import { BOX_KEYS } from 'reports/us/form1099';
import { PRINTABLE, Printable } from './print/printModel';
import { sgSimplifiedCheck } from './print/sgTaxInvoice';
import { isSingaporeCompany } from 'regional/sg';
import {
  tillItemsView,
  tillReturnSourceView,
  tillSessionView,
  tillSessionsView,
  tillsView,
} from './till/tillViews';
import type * as V from './viewTypes';
import type * as St from './tools/statements';
import type { Same } from './tools/statements';
import type * as Cf from './tools/cashFlowEquity';
import type * as Cl from 'models/statements/classification';
import type * as Ce from 'reports/statements/changesInEquity';
import type * as Dr from './tools/restrictions';
import type * as Fu from './tools/funds';
import type * as Hu from './tools/hoaUnits';
import type * as Mt from 'models/cooperative/memberTransaction';
import type * as Ha from './tools/hoaAssessments';
import type * as Hd from './tools/hoaDelinquency';
import type { ClosingEntry } from 'models/statements/closingEntries';
import { equityOutsideEquity } from './equityOutsideEquity';
import { withFixedAssetWarnings } from './fixedAssetDraftWarnings';
import { withTaxChosen } from './taxChosen';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withLinesChanged } from './linesPutBack';
import { booksCheck } from './booksCheck';
import { companyCopy, withInCopy } from './companyCopy';
import { withReturnNote } from './returnNote';
import { openPeriods } from './recurring/openPeriods';
import { withVatCutLeft } from './vatCutLeft';

/**
 * #77 (lead r141): viewTypes declares the statement answers again, import
 * free, so the UI can read them without typechecking the tools. Each is
 * pinned here to core's own (tools/statements.ts, tools/cashFlowEquity.ts,
 * the classification's): `Is<Same<A, B>>` fails tsc, and every spec that
 * loads this file, when the two differ anywhere (a key, its type, its
 * optionality, at any depth). Change one, change the other.
 */
type Is<T extends true> = T;
export type StatementTypesPinned = [
  Is<Same<V.PlCompare, St.PlCompare>>,
  Is<Same<V.BsCompare, St.BsCompare>>,
  Is<Same<V.AccountLine, St.AccountLine>>,
  Is<Same<V.StatementPeriod, St.StatementPeriod>>,
  Is<Same<V.StatementAmounts, St.StatementAmounts>>,
  Is<Same<V.StatementFigures, St.StatementFigures>>,
  Is<Same<V.StatementPeriodicity, St.StatementPeriodicity>>,
  Is<Same<V.StatementDimensionFilter, St.StatementDimensionFilter>>,
  Is<Same<V.ProfitAndLossAccountRow, St.ProfitAndLossAccountRow>>,
  Is<Same<V.ProfitAndLossSection, St.ProfitAndLossSection>>,
  Is<Same<V.StatementComparative, St.StatementComparative>>,
  Is<Same<V.ProfitAndLossAnswer, St.ProfitAndLossAnswer>>,
  Is<Same<V.ProfitAndLossCsvAnswer, St.ProfitAndLossCsvAnswer>>,
  Is<Same<V.StatementDimensionColumn, St.StatementDimensionColumn>>,
  Is<
    Same<
      V.ProfitAndLossByDimensionAccountRow,
      St.ProfitAndLossByDimensionAccountRow
    >
  >,
  Is<
    Same<V.ProfitAndLossByDimensionSection, St.ProfitAndLossByDimensionSection>
  >,
  Is<Same<V.ProfitAndLossByDimensionAnswer, St.ProfitAndLossByDimensionAnswer>>,
  Is<
    Same<
      V.ProfitAndLossByDimensionCsvAnswer,
      St.ProfitAndLossByDimensionCsvAnswer
    >
  >,
  Is<Same<V.BalanceSheetAccountRow, St.BalanceSheetAccountRow>>,
  Is<Same<V.BalanceSheetSection, St.BalanceSheetSection>>,
  Is<Same<V.BalanceSheetNetAssets, St.BalanceSheetNetAssets>>,
  Is<Same<V.BalanceSheetEquityFigures, St.BalanceSheetEquityFigures>>,
  Is<Same<V.BalanceSheetEquity, St.BalanceSheetEquity>>,
  Is<Same<V.BalanceSheetTotals, St.BalanceSheetTotals>>,
  Is<Same<V.BalanceSheetComparative, St.BalanceSheetComparative>>,
  Is<Same<V.BalanceSheetAnswer, St.BalanceSheetAnswer>>,
  Is<Same<V.BalanceSheetCsvAnswer, St.BalanceSheetCsvAnswer>>,
  Is<Same<V.GeneralLedgerFilters, St.GeneralLedgerFilters>>,
  Is<Same<V.GeneralLedgerDimensionRow, St.GeneralLedgerDimensionRow>>,
  Is<Same<V.GeneralLedgerLine, St.GeneralLedgerLine>>,
  Is<Same<V.GeneralLedgerAnswer, St.GeneralLedgerAnswer>>,
  Is<Same<V.GeneralLedgerCsvAnswer, St.GeneralLedgerCsvAnswer>>,
  Is<Same<V.CashFlowBasisAccount, Cf.CashFlowBasisAccount>>,
  Is<Same<V.EquityBasisAccount, Cf.EquityBasisAccount>>,
  Is<Same<V.CashFlowAccountRow, Cf.CashFlowAccountRow>>,
  Is<Same<V.CashFlowLine, Cf.CashFlowLine>>,
  Is<Same<V.CashFlowOperating, Cf.CashFlowOperating>>,
  Is<Same<V.CashFlowActivity, Cf.CashFlowActivity>>,
  Is<Same<V.CashFlowUnclassified, Cf.CashFlowUnclassified>>,
  Is<Same<V.CashFlowBody, Cf.CashFlowBody>>,
  Is<Same<V.CashFlowBasis, Cf.CashFlowBasis>>,
  Is<Same<V.CashFlowAnswer, Cf.CashFlowAnswer>>,
  Is<Same<V.CashFlowCsvAnswer, Cf.CashFlowCsvAnswer>>,
  Is<Same<V.ChangesInEquityColumn, Cf.ChangesInEquityColumn>>,
  Is<Same<V.ChangesInEquityRow, Cf.ChangesInEquityRow>>,
  Is<Same<V.ChangesInEquityAccountRow, Cf.ChangesInEquityAccountRow>>,
  Is<Same<V.ChangesInEquityPeriod, Cf.ChangesInEquityPeriod>>,
  Is<Same<V.ChangesInEquityComparative, Cf.ChangesInEquityComparative>>,
  Is<Same<V.ChangesInEquityBasis, Cf.ChangesInEquityBasis>>,
  Is<Same<V.ChangesInEquityAnswer, Cf.ChangesInEquityAnswer>>,
  Is<Same<V.ChangesInEquityCsvAnswer, Cf.ChangesInEquityCsvAnswer>>,
  // #90: donor restrictions.
  Is<Same<V.DonorRestrictionEntry, Dr.DonorRestrictionEntry>>,
  Is<Same<V.DonorRestrictionView, Dr.DonorRestrictionView>>,
  Is<Same<V.DonorRestrictionsAnswer, Dr.DonorRestrictionsAnswer>>,
  // core2 r182 (#104 P6): the reserve's components.
  Is<Same<V.ReserveComponentLine, Fu.ReserveComponentLine>>,
  Is<Same<V.ReserveComponentsAnswer, Fu.ReserveComponentsAnswer>>,
  // core r138 (#104 P6): statements by fund, funds, units, a unit's ledger.
  Is<Same<V.FundStatementLine, St.FundStatementLine>>,
  Is<Same<V.FundProfitAndLossAnswer, St.FundProfitAndLossAnswer>>,
  Is<Same<V.FundBalanceSheetAnswer, St.FundBalanceSheetAnswer>>,
  Is<Same<V.FundView, Fu.FundView>>,
  Is<Same<V.FundsAnswer, Fu.FundsAnswer>>,
  Is<Same<V.PropertyUnitView, Hu.PropertyUnitView>>,
  Is<Same<V.PropertyUnitsAnswer, Hu.PropertyUnitsAnswer>>,
  Is<Same<V.UnitLedgerViewLine, Hu.UnitLedgerViewLine>>,
  Is<Same<V.UnitLedgerTieView, Hu.UnitLedgerTieView>>,
  Is<Same<V.UnitLedgerAnswer, Hu.UnitLedgerAnswer>>,
  // task k113 (issue 113 C7): a cooperative's business with members.
  Is<Same<V.MemberBusinessSide, Mt.MemberBusinessSide>>,
  Is<Same<V.MemberBusinessInvoice, Mt.MemberBusinessInvoice>>,
  Is<Same<V.MemberBusiness, Mt.MemberBusiness>>,
  // task u104 (#104 P6): the assessment schedules and delinquent units.
  Is<Same<V.AssessmentRunView, Ha.AssessmentRunView>>,
  Is<Same<V.AssessmentScheduleView, Ha.AssessmentScheduleView>>,
  Is<Same<V.AssessmentSchedulesAnswer, Ha.AssessmentSchedulesAnswer>>,
  Is<Same<V.DelinquentUnit, Hd.DelinquentUnit>>,
  Is<Same<V.LateFeeRuleView, Hd.LateFeeRuleView>>,
  Is<Same<V.DelinquentUnitsAnswer, Hd.DelinquentUnitsAnswer>>,
  Is<Same<V.CashFlowSection, Cl.CashFlowSection>>,
  Is<Same<V.EquityComponent, Cl.EquityComponent>>,
  Is<Same<V.EquityMovement, Cl.EquityMovement>>,
  Is<Same<V.ClassSource, Cl.ClassSource>>,
  Is<Same<V.CompanySetting, Cl.CompanySetting>>,
  Is<Same<V.ClosingEntry, ClosingEntry>>,
  Is<Same<V.EquityRow, Ce.EquityRow>>,
  Is<Same<V.EquityColumn, Ce.Column>>
];

/** #21: the till views read in the tools' queue (no half-applied write). */
const serializedRead = <T>(fn: () => Promise<T>) => serialized(fn);

export const VIEW_ROUTES = [
  'company',
  'trial-balance',
  'ledger',
  'profit-and-loss',
  'balance-sheet',
  'general-ledger',
  'period-close',
  'statutory-forms',
  'statutory-form',
  // #108 part 3: the accounting books (sổ kế toán).
  'accounting-books',
  'accounting-book',
  // agent r191: the organization types in force since the books began.
  'organization-types',
  // #112 part 1: a household business's page.
  'household',
  // #112 (task vn12): its income tax by each method, side by side.
  'household-methods',
  // #116 (task vn12): what a micro-enterprise's required books leave out,
  // and its size against Decree 80's limits.
  'micro-untaken',
  'micro-size',
  // Issue 293: big purchases a bank payment can still save, for Home.
  'pay-by-bank',
  // Issue 237 round 3: the period's control findings, their answers and
  // sign-offs, for the findings page (Product/UX 237 r3 S3-4: a viewer reads
  // it too, with no forms).
  'control-findings',
  // Issue 309: comparisons with the old trial balance (Trial balance page).
  'old-books',
  // #111 C2 (task vn11): a fiscal year's rates for its statements in VND.
  'vnd-statement-rates',
  // #116 (task vn12): its VAT and CIT as a % of revenue.
  'micro-revenue-tax',
  'cooperative-revenue-tax',
  // #139 (task hh5): a Vietnamese landlord's page.
  'landlord',
  'cash-flow',
  // Issue 239 round 4: the cash bridge and the drivers page.
  'cash-bridge',
  'why',
  'changes-in-equity',
  'fixed-assets',
  // Task fa2 (#246 round 2): entries naming no asset and a person's matches.
  'fixed-asset-matches',
  'allocations',
  'document',
  'vat-invoices',
  // #109 (lead r182 addendum): the VAT, PIT and CIT pages.
  'vat-return',
  // Issue 403: a period's return as it was filed.
  'vat-filed',
  // Issue 287: purchases whose VAT isn't where the VAT method puts it.
  'purchase-vat',
  // Issue 403: customs declarations with their slips and returns.
  'customs',
  'pit-return',
  'cit-quarters',
  // #109 part 3 (agent r184): 03/TNDN.
  'cit-return',
  // #130 (task set2): its saved choices.
  'cit-return-choices',
  // #109 part 4 (task 109q): 05/QTT-TNCN and 01/NTNN, read with a body.
  'pit-finalisation',
  'fct-return',
  // #111 (task vn11): foreign contractors and their terms.
  'foreign-contractors',
  'contractor-goods',
  // #111 (task vn11): the related parties (not a viewer's).
  'related-parties',
  'related-party-year',
  'vnd-rates',
  // #114 round 3: e-invoices (a viewer reads it too: VIEWER_VIEWS).
  'einvoices',
  'gst-register',
  'gstr-1',
  // #120 SG7: Singapore's GST F5 return (preview).
  'gst-f5',
  // #235 round 4: how often VAT (VN) or GST (SG) is filed, as saved.
  'tax-filing',
  // #120 task inf0 (lic): one party's older invoices whose UEN the owner
  // confirms (agent-tools/invoiceNowOlderIdentity.ts).
  'invoicenow-older-identity',
  // task gn1 (#120): what the owner's correction of a party's GST number
  // changes and doesn't (agent-tools/partyGstCorrection.ts).
  'party-gst-correction',
  'sales-tax',
  '1099-totals',
  'form-990-summary',
  // #105-4: a private foundation's excise tax (preview).
  'form-990pf-excise-tax',
  // #105-3a: a private foundation's month-end investment values.
  'investment-values',
  // #105-5: a private foundation's minimum distribution (preview).
  'form-990pf-distribution',
  // #105-6: a private foundation's Form 990-PF summary (preview).
  'form-990pf-summary',
  // #105-2c (plan-105 §2): a private foundation's grants, the list or one.
  'grants',
  // #104 P5: a homeowners' association's Form 1120-H preview.
  'form-1120h-preview',
  // #99: the Schedule C summary (preview).
  'schedule-c-summary',
  // #177 (task us3): Schedule SE to date (preview), as Schedule C's.
  'schedule-se-preview',
  // #102 part 2 (core2 r139e, lead): the Form 1120 summary (preview),
  // as Schedule C's.
  'form-1120-summary',
  // #101 part 2 (tools r154, lead): the Form 1120-S summary (preview), as
  // the Form 1120's.
  'form-1120s-summary',
  // #100 P5 (tools r170, lead; for ui r162): the Form 1065 summary
  // (preview), as the Form 1120-S's.
  'form-1065-summary',
  // #103 round 4 (task 103p): US payroll taxes, previews.
  'payroll-liabilities',
  'deposit-schedule',
  'form-941',
  // #103 (core r104): the year's Form 940 and W-3 totals, previews.
  'form-940',
  'w2-totals',
  'bank',
  'bank-lines',
  // #74 (agent r203c): card takings waiting on a clearing account.
  'card-clearing',
  'agent-actions',
  'accounts',
  'number-series',
  'number-series-history',
  // task set3: the choices the agent sets, for Settings' read-only rows.
  'settings',
  // Issue 362: how many backups there are and how much room they take.
  'backups',
  'contacts',
  'tax-templates',
  'payroll-mappings',
  'csv-imports',
  'print',
  'till-receipt',
  'sources',
  // issue 231: the journal entry picker's search.
  'link-candidates',
  'quotes',
  'quote',
  'orders',
  'order',
  'price-lists',
  'price-list',
  'units',
  'leads',
  'lead',
  'recurring',
  // Issue 308: recurring periods that nobody billed or booked, for a person.
  'recurring-open',
  'pricing-rules',
  'coupon-codes',
  'loyalty-programs',
  'customer-loyalty',
  'foreign-sale-points',
  'changed-invoices',
  'books-check',
  'stock-ledger',
  'stock-balance',
  'stock-value-tie',
  'party-statement',
  'overdue',
  // Issue 236 round 3: whom to call this week, and how one customer pays.
  'collections',
  'collections-party',
  'batch',
  'serial',
  'item-batches',
  'item-serials',
  'group-account-references',
  'received-not-billed',
  'tills',
  'till-sessions',
  'till-session',
  'till-items',
  'till-return-source',
  'budgets',
  'budget-variance',
  'project-comparison',
  'expense-claims',
  'dimensions',
  'donors',
  'donor-check',
  'donor-restrictions',
  // core2 r182 (#104 P6): an association's reserve, per component.
  'reserve-components',
  // core r138 (#104 P6): an association's funds, units and a unit's ledger.
  'funds',
  'property-units',
  'unit-ledger',
  // task k113 (issue 113 C7): a cooperative's business with members and
  // its members register.
  'member-business',
  'coop-members',
  // task d113 (issue 113 C7 part 2): its year's income distribution.
  'income-distribution',
  // task u104 (#104 P6): its assessment schedules and delinquent units.
  'assessment-schedules',
  'delinquent-units',
] as const;
export type ViewRoute = typeof VIEW_ROUTES[number];

export interface ViewRequest {
  method: string;
  route: ViewRoute;
  params?: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  headers: IncomingMessage['headers'];
  /** #95: the request's path, for the read record. */
  path?: string;
  /** r183: the JSON body of a view that reads with POST (BODY_VIEWS). */
  body?: unknown;
}

/**
 * r183 (lead r183 item 1, verifier r137 S3-4): views that read with a JSON
 * body, because their input (a quarter's payroll runs) is too long for a
 * URL and is personal pay. POST only (GET is refused, saying so); the
 * same door as the GET views; nothing is written; the read record keeps
 * the view's kind only, never the body.
 */
export const BODY_VIEWS: readonly ViewRoute[] = [
  'pit-return',
  // #109 part 4 (task 109q): the year's runs; the contractors' terms.
  'pit-finalisation',
  'fct-return',
];

type Payload = Record<string, unknown>;

/** #109 part 4: a body view's JSON object, or a refusal naming its shape. */
function bodyObject(body: unknown, shape: string): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw validationError([
      { field: 'body', message: `must be a JSON object ${shape}` },
    ]);
  return body as Record<string, unknown>;
}

function parse<T>(
  spec: { parse: (v: unknown, p: string, i: FieldIssue[]) => unknown },
  query: Record<string, string | undefined>,
  ints: string[] = []
): T {
  const raw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === '') continue;
    raw[k] = ints.includes(k) && /^\d+$/.test(v) ? Number(v) : v;
  }
  const issues: FieldIssue[] = [];
  const out = spec.parse(raw, '', issues);
  if (!out || issues.length) throw validationError(issues);
  return out as T;
}

function period(from: string, to: string) {
  if (to < from) {
    throw validationError([
      {
        field: 'to',
        message: `must be on or after from (${from})`,
        // Task vf1 (issue 153): the rule, for a page's own words.
        rule: 'onOrAfter',
        params: { after: 'from', date: from },
      },
    ]);
  }
}

/* ------------------------------------------------------------------ */
/* #72 (S2-8): statement defaults and drill-down                       */
/* ------------------------------------------------------------------ */

/** Today in the company's zone (issue 224), not the server's clock's. */
const today = (fyo: Fyo) => companyTodaySync(fyo);

/**
 * A statement's dates, the year to date where not given: `to` today, `from`
 * the start of the fiscal year that contains `to`. The agent tools keep
 * their dates required; only the views default.
 */
async function statementPeriod(
  fyo: Fyo,
  from: string | undefined,
  to: string | undefined
) {
  const end = to ?? today(fyo);
  const start = from ?? (await fiscalYearStartOf(fyo, end));
  period(start, end);
  return { from: start, to: end };
}

type Query = Record<string, string>;

/**
 * The ledger a P&L column opens (/api/view/ledger with the row's account):
 * its dates, the request's cost centre or project, closing entries left out
 * as the P&L leaves them out (unless it counts them), and the opening from
 * the fiscal year's start (D1). Its `movement` is the figure, expense as it
 * is (debit − credit), income negated (credit − debit).
 */
function plLedger(
  from: string,
  to: string,
  dims: Query,
  includeClosingEntries: boolean
): StatementLedgerQuery {
  return {
    from,
    to,
    ...dims,
    closingEntries: includeClosingEntries ? 'included' : 'excluded',
    since: 'fiscalYear',
  };
}

/** The root account a section total opens, when the section has just one. */
function totalAccountOf(rows: unknown): string | null {
  const roots = ((rows ?? []) as Payload[]).filter((a) => a.level === 0);
  return roots.length === 1 ? (roots[0].account as string) : null;
}

/**
 * A `ledger` query on every column of a P&L (each period and comparative
 * period, the whole range as `ledger`; with groupBy each cost centre or
 * project column, Unassigned as `unassigned`), and `totalAccount` on each
 * section. Otherwise the tool's answer as it is.
 */
function plDrillDown(
  pl: Payload,
  q: {
    costCenter?: string;
    project?: string;
    unassigned?: 'costCenter' | 'project';
    groupBy?: 'costCenter' | 'project' | 'netAssetClass';
    includeClosingEntries?: string;
  }
): Payload {
  const incl = q.includeClosingEntries === 'true';
  const dims = defined({
    costCenter: q.costCenter,
    project: q.project,
    unassigned: q.unassigned,
  }) as Query;
  const ledger = (from: unknown, to: unknown, d: Query = dims) =>
    plLedger(from as string, to as string, d, incl);
  const withLedger = (p: Payload) => ({
    ...p,
    ledger: ledger(p.fromDate, p.toDate),
  });
  const section = (sec: Payload) => ({
    ...sec,
    totalAccount: totalAccountOf(sec.accounts),
  });
  const out: Payload = {
    ...pl,
    ledger: ledger(pl.fromDate, pl.toDate),
    income: section(pl.income as Payload),
    expense: section(pl.expense as Payload),
  };
  if (Array.isArray(pl.periods)) {
    out.periods = (pl.periods as Payload[]).map(withLedger);
  }
  const cmp = pl.comparative as Payload | null | undefined;
  if (cmp) {
    out.comparative = {
      ...cmp,
      ledger: ledger(cmp.fromDate, cmp.toDate),
      periods: (cmp.periods as Payload[]).map(withLedger),
    };
  }
  const by = q.groupBy;
  // #90: a net asset class column has no ledger query (the general ledger
  // has no class filter); its figures are the P&L's.
  if (by && by !== 'netAssetClass' && Array.isArray(pl.columns)) {
    out.columns = (pl.columns as Payload[]).map((c) => ({
      ...c,
      ledger: ledger(
        pl.fromDate,
        pl.toDate,
        c.key === null ? { unassigned: by } : { [by]: c.key as string }
      ),
    }));
  }
  return out;
}

/**
 * The balance sheet's `ledger` (and its comparative's): from periodStart to
 * the date, so a row's ledger closes at its balance (assets as they are,
 * liabilities and equity negated). The period's profit opens the P&L
 * instead (`equity.profitAndLoss`: closing entries counted, as the balance
 * sheet counts them). `totalAccount` on assets and liabilities.
 */
/**
 * Issue 243 piece 3 (Product/UX PRODUCTUX-243): equity kept under
 * Liabilities or Assets with a balance on the sheet's date, for the
 * Balance Sheet's notice. Each with its balance as the sheet shows it
 * (under Assets, a debit is positive) and today's, so an older sheet can
 * say the balance was moved since (S3-1); `equityGroup` and, without one,
 * what the owner's step adds. Absent when there is nothing to say.
 */
async function equityOutsideOn(fyo: Fyo, date: string) {
  const on = await equityOutsideEquity(fyo, { asOf: date, withBalance: true });
  if (!on.accounts.length) return null;
  const currentDate = today(fyo);
  const now = new Map(
    (await equityOutsideEquity(fyo, { asOf: currentDate })).accounts.map((a) => [a.account, a])
  );
  const flip = (v: string) =>
    v.startsWith('-') ? v.slice(1) : /^[0.]+$/.test(v) ? v : `-${v}`;
  return {
    equityGroup: on.equityGroup,
    ...(on.addEquityGroup ? { addEquityGroup: on.addEquityGroup } : {}),
    accounts: on.accounts.map((a) => {
      const today = now.get(a.account);
      const side = (v: string) => (a.rootType === 'Asset' ? flip(v) : v);
      return {
        account: a.account,
        rootType: a.rootType,
        parentAccount: a.parentAccount,
        balance: side(a.balance),
        balanceToday: today ? side(today.balance) : side('0.00'),
        movedSince:
          date < currentDate &&
          (!today || today.disabled || /^-?[0.]+$/.test(today.balance)),
      };
    }),
  };
}

function bsDrillDown(bs: Payload): Payload {
  const ledger = (c: Payload): StatementLedgerQuery => ({
    from: c.periodStart as string,
    to: c.date as string,
  });
  const profit = (c: Payload): StatementLedgerQuery => ({
    from: c.periodStart as string,
    to: c.date as string,
    periodicity: 'none',
    includeClosingEntries: 'true',
  });
  const cmp = bs.comparative as Payload | null;
  const equity = bs.equity as Payload;
  return {
    ...bs,
    ledger: ledger(bs),
    asset: {
      ...(bs.asset as Payload),
      totalAccount: totalAccountOf((bs.asset as Payload).accounts),
    },
    liability: {
      ...(bs.liability as Payload),
      totalAccount: totalAccountOf((bs.liability as Payload).accounts),
    },
    equity: {
      ...equity,
      profitAndLoss: profit(bs),
      ...(cmp && equity.comparative
        ? {
            comparative: {
              ...(equity.comparative as Payload),
              profitAndLoss: profit(cmp),
            },
          }
        : {}),
    },
    comparative: cmp ? { ...cmp, ledger: ledger(cmp) } : null,
  };
}

/**
 * A cash flow column's ledger: its dates, closing entries left out (#49).
 * Typed by viewTypes' StatementLedgerQuery (#77), as the P&L's and the
 * balance sheet's are.
 */
const cfLedger = (from: unknown, to: unknown): StatementLedgerQuery => ({
  from: from as string,
  to: to as string,
  closingEntries: 'excluded',
});

/** Every account row of a cash flow answer (each line's, and unclassified's). */
function cfAccountRows(cf: Payload): Payload[] {
  const op = cf.operating as Payload;
  const lines = [
    ...((op.adjustments as Payload[]) ?? []),
    ...((op.workingCapital as Payload[]) ?? []),
    ...(((cf.investing as Payload).lines as Payload[]) ?? []),
    ...(((cf.financing as Payload).lines as Payload[]) ?? []),
  ];
  return [
    ...lines.flatMap((l) => (l.accounts as Payload[]) ?? []),
    ...(((cf.unclassified as Payload).accounts as Payload[]) ?? []),
  ];
}

/**
 * Each account's ledger movement (debit − credit) in each span, from the
 * rows the account ledger reads (live, closing entries left out, by the
 * ledger date's calendar day), so it is that ledger's `movement`.
 */
async function movementsOf(
  fyo: Fyo,
  accounts: string[],
  spans: { from: string; to: string }[]
): Promise<Map<string, Money[]>> {
  const out = new Map<string, Money[]>();
  const zeros = () => spans.map(() => fyo.pesa(0));
  for (const a of accounts) out.set(a, zeros());
  if (!accounts.length || !spans.length) return out;
  const closing = await closingEntryNamesForStatements(fyo);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as Record<string, unknown>[];
  const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
  for (const r of rows) {
    if (
      r.referenceType === 'JournalEntry' &&
      closing.has(r.referenceName as string)
    )
      continue;
    const day = ledgerDateToISO(r.date) ?? '';
    const m = out.get(r.account as string)!;
    spans.forEach((sp, i) => {
      if (day >= sp.from && day <= sp.to)
        m[i] = m[i].add(pesa(r.debit)).sub(pesa(r.credit));
    });
  }
  return out;
}

/**
 * The cash flow's drill-down. Each period's `ledger` (and the top-level and
 * comparative ones) opens the ledger of each of `basis.cashAccounts`, whose
 * openings and closings add up to openingCash and closingCash (D2 (a)), and
 * of each account row's `account` (D2 (b), lead r81). #85: an opening entry
 * counted in a period is in its openingCash (on the range's first day) or
 * its openingBalances (lead r111), but in its ledgers' days, not their
 * openings; on an account row its rows are in `moved`.
 *
 * An account row's figure is its cash effect (credit − debit) less what the
 * statement shows of it elsewhere: `moved` (per period, total, comparative),
 * so figure = −`movement` − `moved` for the ledger its period opens. moved
 * is 0 unless the account's movement is split: a fixed-asset disposal's
 * cost, accumulated depreciation and gain go to their own lines (and the
 * gain out of operating), an income or expense account's movement is in net
 * profit, and a revaluation's difference on a non-cash balance-sheet account
 * (a foreign loan, receivable or payable) goes to the `unrealisedExchange`
 * adjustment, so the account's own row and its row on that adjustment both
 * show a `moved` (on each, figure + moved is the account's whole −movement).
 * A revaluation on cash is the exchange effect, not an account row. It reads
 * reports/statements/cashFlow's figures and changes none.
 */
async function cfDrillDown(fyo: Fyo, cf: Payload): Promise<Payload> {
  const withLedger = (p: Payload) => ({
    ...p,
    ledger: cfLedger(p.fromDate, p.toDate),
  });
  const cmp = cf.comparative as Payload | null;
  const span = (p: Payload) => ({
    from: p.fromDate as string,
    to: p.toDate as string,
  });
  const main = (cf.periods as Payload[]).map(span);
  const comp = cmp ? (cmp.periods as Payload[]).map(span) : [];
  const rows = cfAccountRows(cf);
  const moves = await movementsOf(
    fyo,
    [...new Set(rows.map((r) => r.account as string))],
    [...main, ...comp]
  );
  const movedOf = (m: Money[], amounts: unknown) => {
    const moved = (amounts as string[]).map((a, i) =>
      m[i].neg().sub(fyo.pesa(a))
    );
    return {
      amounts: moved.map((v) => moneyToString(v)),
      total: moneyToString(moved.reduce((x, v) => x.add(v), fyo.pesa(0))),
    };
  };
  for (const r of rows) {
    const m = moves.get(r.account as string)!;
    const c = r.comparative as Payload | undefined;
    r.moved = {
      ...movedOf(m.slice(0, main.length), r.amounts),
      ...(c ? { comparative: movedOf(m.slice(main.length), c.amounts) } : {}),
    };
  }
  return {
    ...cf,
    ledger: cfLedger(cf.fromDate, cf.toDate),
    periods: (cf.periods as Payload[]).map(withLedger),
    comparative: cmp
      ? {
          ...cmp,
          ledger: cfLedger(cmp.fromDate, cmp.toDate),
          periods: (cmp.periods as Payload[]).map(withLedger),
        }
      : null,
  };
}

/** The query values that were given (the tool inputs share their names). */
const defined = (values: object) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Payload;

/**
 * #65 P2 (lead r121): the till's views take a cashier of this company too
 * (authorizeTill); every other view stays the approver's (a cashier: 403
 * CASHIER_NOT_ALLOWED).
 */
export const TILL_VIEWS: readonly ViewRoute[] = [
  'tills',
  'till-items',
  'till-sessions',
  'till-session',
  'till-receipt',
  'till-return-source',
];

export async function handleViewRequest(
  request: ViewRequest,
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<{ status: number; payload: unknown }> {
  try {
    // #95 (plan-95 §2): a viewer reads only VIEWER_VIEWS (the till's
    // views are never among them); a named approver reads every view the
    // owner does. Both reads are recorded below, before the answer.
    let cred: TillCredential = { kind: 'approver' };
    let who: ReaderWho | null = null;
    if (TILL_VIEWS.includes(request.route)) {
      cred = authorizeTill(request.headers);
      if (cred.kind === 'approver')
        who = authorizeApproverWho(request.headers, request.route).who;
    } else {
      who = authorizeReader(request.headers, request.route).who;
    }
    const bodyView = BODY_VIEWS.includes(request.route);
    if (bodyView && request.method !== 'POST') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        `${request.route} reads with POST: send {period, runs, pitAccount?} as a JSON body. GET is refused so that pay amounts never travel in a URL or in the read log. It reads only: nothing is written.`,
        { reason: 'USE_POST', route: request.route }
      );
    }
    if (!bodyView && request.method !== 'GET') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const query = request.query ?? {};
    if (who)
      await recordReadBy(fyo, who, {
        route: request.route,
        path: request.path ?? `/api/view/${request.route}`,
        // r183: a body view's record never keeps the body; agent r186
        // (ui r143, Product/UX S4): pit-return keeps its quarter.
        query: bodyView ? bodyViewRecord(request.route, request.body) : query,
      });
    const payload = await ROUTES[request.route](
      fyo,
      query,
      request.params ?? {},
      cred,
      bodyView ? request.body : undefined,
      who
    );
    return { status: 200, payload: { success: true, ...payload } };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      payload: {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      },
    };
  }
}

/**
 * agent r186 (ui r143, Product/UX S4): what a body view's read record keeps.
 * pit-return keeps its quarter, and only a "YYYY-Qn" one (anything else in
 * the field could be anything), never the runs.
 */
export function bodyViewRecord(
  route: string,
  body: unknown
): Record<string, string> | null {
  if (route !== 'pit-return' || !body || typeof body !== 'object') return null;
  const period = (body as Record<string, unknown>).period;
  return typeof period === 'string' && /^\d{4}-Q[1-4]$/.test(period)
    ? { period }
    : null;
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

const noQuery = s.object({});
const periodQuery = {
  from: s.date('First day (inclusive).'),
  to: s.date('Last day (inclusive).'),
};
const oldBooksQuery = s.object({
  comparison: s.optional(s.string({ max: 140 })),
});
const tbQuery = s.object({
  ...periodQuery,
  format: s.optional(s.enum(['plain', 'tt133'] as const)),
});
const ledgerQuery = s.object({
  account: s.string({
    max: 200,
    description: 'Account name or code; a group takes its leaf accounts.',
  }),
  ...periodQuery,
  // #72 (S2-8): what a statement figure's drill-down needs.
  costCenter: s.optional(s.string({ max: 140 })),
  project: s.optional(s.string({ max: 140 })),
  unassigned: s.optional(s.enum(['costCenter', 'project'] as const)),
  closingEntries: s.optional(s.enum(['included', 'excluded'] as const)),
  since: s.optional(s.enum(['all', 'fiscalYear'] as const)),
});
const viewFormat = s.optional(s.enum(['json', 'csv'] as const));
// #69: the day `daysOverdue` is counted to (default today).
const documentQuery = s.object({
  asOf: s.optional(s.date('As at, YYYY-MM-DD: the day daysOverdue counts to.')),
});
const stockLedgerQuery = s.object({
  fromDate: s.optional(s.date('First day (inclusive).')),
  toDate: s.date('Last day (inclusive).'),
  item: s.optional(s.string({ max: 200 })),
  location: s.optional(s.string({ max: 140 })),
});
const stockBalanceQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD (inclusive).'),
  item: s.optional(s.string({ max: 200 })),
  location: s.optional(s.string({ max: 140 })),
});
const statementQuery = s.object({
  party: s.string({ max: 200, description: 'The customer or supplier.' }),
  from: s.date('First day (inclusive).'),
  to: s.date('Last day (inclusive): the closing balance and ageing date.'),
  side: s.optional(s.enum(['receivable', 'payable'] as const)),
  format: viewFormat,
});
const overdueQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
  minDaysOverdue: s.optional(
    s.int({
      min: 1,
      max: 36500,
      description: 'At least this many days overdue (default 1).',
    })
  ),
  side: s.optional(s.enum(['receivable', 'payable'] as const)),
});
// Issue 236 round 3.
const collectionsQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
  horizonDays: s.optional(
    s.int({ min: 1, max: 90, description: 'Due within this many days (7).' })
  ),
  limit: s.optional(
    s.int({ min: 1, max: 20, description: 'How many to call (3).' })
  ),
});
const collectionsPartyQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
  party: s.string({ max: 200, description: 'The customer.' }),
});
/** How to reach each party: its phone and email, or null (Product/UX S3-1). */
async function contactsOf(fyo: Fyo, parties: string[]) {
  const out: Record<string, { phone: string | null; email: string | null }> =
    {};
  const names = [...new Set(parties)];
  if (!names.length) return out;
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'phone', 'email'],
    filters: { name: ['in', names] },
  })) as { name: string; phone?: string | null; email?: string | null }[];
  for (const r of rows)
    out[r.name] = {
      phone: r.phone ? String(r.phone) : null,
      email: r.email ? String(r.email) : null,
    };
  return out;
}
// #20.
const batchQuery = s.object({
  batch: s.string({ max: 200 }),
  asOf: s.optional(s.date('As at, YYYY-MM-DD (inclusive).')),
});
const serialQuery = s.object({
  serialNumber: s.string({ max: 200 }),
  asOf: s.optional(s.date('As at, YYYY-MM-DD (inclusive).')),
});
// #21: the till's views (till/tillViews.ts).
const tillSessionsQuery = s.object({
  status: s.optional(
    s.enum([
      'open',
      'closingRequested',
      'approved',
      'posted',
      'rejected',
      'closed',
    ] as const)
  ),
  till: s.optional(s.string({ max: 140 })),
});
const tillItemsQuery = s.object({
  till: s.optional(s.string({ max: 140 })),
  search: s.optional(s.string({ max: 200 })),
  barcode: s.optional(s.string({ max: 200 })),
});
const tillReturnQuery = s.object({
  session: s.string({ max: 140 }),
  invoice: s.string({ max: 200 }),
});
const rnbQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD (inclusive).'),
});
const itemTraceQuery = s.object({
  item: s.string({ max: 200 }),
  asOf: s.optional(s.date('As at, YYYY-MM-DD (inclusive).')),
});
const stockTieQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD (inclusive).'),
});
/**
 * #42 P4 step 4: by cost centre and project. A query can't say null, so
 * `unassigned=costCenter` (or `project`) asks for the rows without one.
 */
const dimensionQuery = {
  costCenter: s.optional(s.string({ max: 140 })),
  project: s.optional(s.string({ max: 140 })),
  unassigned: s.optional(s.enum(['costCenter', 'project'] as const)),
  groupBy: s.optional(
    s.enum(['costCenter', 'project', 'netAssetClass'] as const)
  ),
};
/** The tools' dimension arguments from a view's query (null: unassigned). */
function dimensionArgs(q: {
  costCenter?: string;
  project?: string;
  unassigned?: 'costCenter' | 'project';
  groupBy?: 'costCenter' | 'project' | 'netAssetClass';
}): Record<string, unknown> {
  if (q.unassigned && q[q.unassigned] !== undefined)
    throw validationError([
      {
        field: 'unassigned',
        message: `asks for the rows with no ${q.unassigned}; don't also name one (${q.unassigned})`,
      },
    ]);
  return defined({
    costCenter: q.unassigned === 'costCenter' ? null : q.costCenter,
    project: q.unassigned === 'project' ? null : q.project,
    groupBy: q.groupBy,
  });
}
// #72 (S2-8): without dates, the year to date (statementPeriod).
const statementPeriodQuery = {
  from: s.optional(
    s.date('First day (inclusive). Default: the fiscal year start of `to`.')
  ),
  to: s.optional(s.date('Last day (inclusive). Default: today.')),
};
const statementPeriodicity = s.optional(
  s.enum(['monthly', 'quarterly', 'yearly', 'none'] as const)
);
const plQuery = s.object({
  ...statementPeriodQuery,
  periodicity: statementPeriodicity,
  compare: s.optional(s.enum(PL_COMPARE)),
  includeClosingEntries: s.optional(s.enum(['true', 'false'] as const)),
  ...dimensionQuery,
  // core r138 (#104 P6): + fund, an association's statement by fund.
  groupBy: s.optional(
    s.enum(['costCenter', 'project', 'netAssetClass', 'fund'] as const)
  ),
  format: viewFormat,
});
// The cash flow statement takes the P&L's periods and comparison, not
// includeClosingEntries: its net profit always leaves closing entries out.
const cfQuery = s.object({
  ...statementPeriodQuery,
  periodicity: statementPeriodicity,
  compare: s.optional(s.enum(PL_COMPARE)),
  format: viewFormat,
});
// Issue 239 round 4: the cash bridge, and the drivers page.
const bridgeQuery = s.object({
  ...statementPeriodQuery,
  format: viewFormat,
});
const whyQuery = s.object({
  subject: s.string({
    max: 200,
    description:
      'What changed: an account, totalIncome, totalExpense, netProfit or step:<line> (explain_change).',
  }),
  from: s.date('First day (inclusive).'),
  to: s.date('Last day (inclusive).'),
  base: s.optional(s.enum(BASES)),
  budget: s.optional(s.string({ max: 60 })),
  dimension: s.optional(s.enum(DIMENSIONS)),
  top: s.optional(s.int({ min: 1, max: MAX_TOP })),
  party: s.optional(s.string({ max: 140 })),
  format: viewFormat,
});
/** Issue 239 round 4: every driver of a change, one line each (Product/UX S4). */
function changeCsv(c: ExplainedChange): string {
  const lines = [
    csvLine([
      'key',
      'label',
      'referenceType',
      'referenceName',
      'flag',
      'current',
      'base',
      'change',
      'percent',
      'quantityCurrent',
      'quantityBase',
      'volume',
      'price',
    ]),
  ];
  for (const d of c.drivers as Array<Record<string, unknown>>) {
    const q = d.quantity as { current: string; base: string } | undefined;
    const pv = d.priceVolume as { volume: string; price: string } | undefined;
    lines.push(
      csvLine([
        d.key as string | null,
        d.label as string,
        d.referenceType as string | undefined,
        d.referenceName as string | undefined,
        d.flag as string | null,
        d.current as string | null,
        d.base as string | null,
        d.change as string,
        d.percent as string | null,
        q?.current,
        q?.base,
        pv?.volume,
        pv?.price,
      ])
    );
  }
  return `${lines.join('\n')}\n`;
}
/** Issue 239 round 4: the bridge's steps, as the page shows them. */
function bridgeCsv(b: {
  start: { line: string; label: string; amount: string };
  steps: { kind: string; section: string; line: string; label: string; amount: string }[];
  end: { line: string; label: string; amount: string };
}): string {
  const lines = [csvLine(['kind', 'section', 'line', 'label', 'amount'])];
  lines.push(csvLine(['start', '', b.start.line, b.start.label, b.start.amount]));
  for (const x of b.steps)
    lines.push(csvLine([x.kind, x.section, x.line, x.label, x.amount]));
  lines.push(csvLine(['end', '', b.end.line, b.end.label, b.end.amount]));
  return `${lines.join('\n')}\n`;
}

const loyaltyQuery = s.object({
  asOf: s.optional(
    s.date(
      'The day redeemable points are counted at, YYYY-MM-DD (give the invoice date); default today on this machine.'
    )
  ),
});
const faQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
});
const faMatchQuery = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
  account: s.optional(s.string({ max: 200 })),
});
const memberBusinessQuery = s.object({ from: s.date(), to: s.date() });
// #111 C2: any day of the fiscal year.
const vndStatementRatesQuery = s.object({ fiscalYear: s.date() });
const incomeDistributionQuery = s.object({
  year: s.optional(
    s.string({
      pattern: /^\d{4}$/,
      patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
      description:
        'The fiscal year, by the calendar year it begins in; default the latest that has ended.',
    })
  ),
});
const coopMembersQuery = s.object({
  asOf: s.optional(s.date('As at, YYYY-MM-DD; default the company’s today.')),
});
const ceQuery = s.object({
  ...periodQuery,
  compare: s.optional(s.enum(PL_COMPARE)),
  format: viewFormat,
});
const bsQuery = s.object({
  // #72 (S2-8): "As at"; default today.
  date: s.optional(
    s.date('The balance sheet date (inclusive). Default today.')
  ),
  periodStart: s.optional(s.date()),
  compare: s.optional(s.enum(BS_COMPARE)),
  compareDate: s.optional(s.date()),
  // core r138 (#104 P6): an association's balance sheet by fund.
  groupBy: s.optional(s.enum(['fund'] as const)),
  format: viewFormat,
});
const propertyUnitsQuery = s.object({
  date: s.optional(s.date('The unit owner on this date. Default today.')),
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const unitLedgerQuery = s.object({
  unit: s.string({ max: 140 }),
});
const hoaAsOfQuery = s.object({
  asOf: s.optional(s.date('As at this date. Default today.')),
});
const glQuery = s.object({
  ...periodQuery,
  account: s.optional(s.string({ max: 200 })),
  party: s.optional(s.string({ max: 200 })),
  referenceType: s.optional(s.enum(GL_REFERENCE_TYPES)),
  referenceName: s.optional(s.string({ max: 200 })),
  ...dimensionQuery,
  limit: s.optional(s.int({ min: 1, max: 5000, description: 'Default 500.' })),
  offset: s.optional(s.int({ min: 0, max: 10_000_000 })),
  format: viewFormat,
});
const closeQuery = s.object({ ...periodQuery });
const formQuery = s.object({
  form: s.string({ max: 100 }),
  asOf: s.optional(s.date()),
  from: s.optional(s.date()),
  to: s.optional(s.date()),
  format: s.optional(s.enum(['json', 'csv'] as const)),
  // core2 r177 (#111 P1): get_statutory_form's `translation`, as JSON.
  translation: s.optional(s.string({ max: 20000 })),
});
// agent r191: the lists, by the type in force on a day.
const listAsOfQuery = s.object({ asOf: s.optional(s.date()) });
// core2 r135 (#110): the forms, with the period asked (interim statements).
const formsListQuery = s.object({
  asOf: s.optional(s.date()),
  from: s.optional(s.date()),
  to: s.optional(s.date()),
});
// #108 part 3: an accounting book.
const bookQuery = s.object({
  book: s.string({ max: 100 }),
  from: s.date(),
  to: s.date(),
  account: s.optional(s.string({ max: 200 })),
  party: s.optional(s.string({ max: 200 })),
  format: s.optional(s.enum(['json', 'csv'] as const)),
});
// #112 part 1.
const householdQuery = s.object({
  from: s.date(),
  to: s.date(),
  // #134 (task hh2): the tax card's own quarter, "2026-Q3"; default: the
  // quarter whose return comes due next.
  quarter: s.optional(s.string({ max: 7 })),
  // #135 (task hh3): the returns card's opened return, "2026", "2026-Q3",
  // "2026-07" or "2026-bkstk"; default: the next one due. Up to 40
  // characters (PUX hh3 ask 2 S1-1): the card falls back on anything it
  // can't open (`askedIgnored`), so junk in the address isn't an error.
  return: s.optional(s.string({ max: 40 })),
});
// #139 (task hh5): the landlord's page, a year (default: today's).
const microUntakenQuery = s.object({
  from: s.optional(s.date('First day (default: the fiscal year’s).')),
  to: s.optional(s.date('Last day (default: today).')),
  offset: s.optional(s.string({ max: 7 })),
});
const microRevenueTaxQuery = s.object({
  quarter: s.optional(s.string({ max: 7 })),
});
const landlordQuery = s.object({
  year: s.optional(s.string({ max: 4 })),
});
// #114 round 3.
const einvoicesQuery = s.object({
  invoice: s.optional(s.string({ max: 140 })),
  state: s.optional(s.enum(EINVOICE_STATES)),
  from: s.optional(s.date('First invoice date (inclusive).')),
  to: s.optional(s.date('Last invoice date (inclusive).')),
  limit: s.optional(s.int({ min: 1, max: 1000 })),
});
const vatQuery = s.object({
  kind: s.enum(['sales', 'purchase'] as const),
  ...periodQuery,
});
// #109 (lead r182 addendum): the tools' own inputs, as text.
const amountParam = (what: string) =>
  s.optional(s.string({ max: 40, description: what }));
const purchaseVatQuery = s.object({
  format: s.optional(s.enum(['json', 'csv'], 'json, the default, or csv.')),
});

const vatReturnQuery = s.object({
  period: s.string({ max: 7, description: 'YYYY-MM or YYYY-Qn.' }),
  carriedForwardIn: amountParam('[22]'),
  adjustmentDown: amountParam('[37]'),
  adjustmentUp: amountParam('[38]'),
  takenOver: amountParam('[39a]'),
  investmentOffset: amountParam('[40b]'),
  refundRequested: amountParam('[42]'),
});
const customsQuery = s.object({
  declaration: s.optional(
    s.string({ min: 1, max: 200, description: 'One: its number or name.' })
  ),
});
const vatFiledQuery = s.object({
  period: s.string({ max: 7, description: 'YYYY-MM or YYYY-Qn.' }),
});
// #120 task inf0 (lic): the party whose older invoices are listed.
const olderIdentityQuery = s.object({
  party: s.string({ min: 1, max: 200, description: 'The party’s id.' }),
});
// #120 SG7: get_gst_f5_return's own input, as text; the tool checks it.
const gstF5Query = s.object({
  period: s.optional(s.string({ max: 7, description: 'YYYY-MM or YYYY-Qn.' })),
  fromDate: s.optional(
    s.string({ max: 10, description: 'YYYY-MM-DD, with toDate.' })
  ),
  toDate: s.optional(
    s.string({ max: 10, description: 'YYYY-MM-DD, with fromDate.' })
  ),
});

/**
 * Issue 120, InvoiceNow slice 1 (its screen): the earliest day any company
 * had to send its invoice data through InvoiceNow, 1 November 2025, for a
 * newly incorporated company that registers for GST voluntarily (IRAS
 * e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5(a),
 * pacioli-sg S15); every other new voluntary registrant followed from
 * 1 April 2026. The F5 page shows the readiness only for a period ending on
 * or after it.
 */
const GST_F5_INVOICENOW_FROM = '2025-11-01';
/** As many documents as the page groups; the rest are counted, not listed. */
const GST_F5_INVOICENOW_LIMIT = 200;

const countOf = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? v : 0;
const rowsOf = (v: unknown) => (Array.isArray(v) ? (v as Payload[]) : []);
const textOf = (v: unknown) => (typeof v === 'string' ? v : null);

/**
 * Issue 120, InvoiceNow slice 1 (its screen): check_invoicenow_readiness for
 * the return's own period, as the F5 page shows it, or null:
 * - only for a GST-registered company (`registered`, as the return's
 *   `invoiceNow` line) and a period ending on or after
 *   GST_F5_INVOICENOW_FROM;
 * - null on a refusal or any error, so the F5 never fails because of it;
 * - each lack by its code, level, lines and `fixed`, never the check's
 *   English `text` (the lane's S2-1: the page words every lack from its
 *   code); a document's side from its schema, and whether it is a note
 *   from its type;
 * - (#120 L24) `readFrom`, only when the check gave it (a period starting
 *   before 1 November 2025), never its `readFromText`.
 * The agent's own answer (the tool's) is unchanged.
 */
async function gstF5InvoiceNow(
  fyo: Fyo,
  ret: Payload
): Promise<Payload | null> {
  try {
    const period = (ret.period ?? {}) as Payload;
    const from = period.fromDate;
    const to = period.toDate;
    if (
      ret.registered !== true ||
      typeof from !== 'string' ||
      typeof to !== 'string' ||
      to < GST_F5_INVOICENOW_FROM
    )
      return null;
    const r = await read(fyo, 'check_invoicenow_readiness', {
      from,
      to,
      limit: GST_F5_INVOICENOW_LIMIT,
    });
    const c = (r.counts ?? {}) as Payload;
    const notCounted = (c.notCounted ?? {}) as Payload;
    return {
      // #120 L24: the day the check read the period from, only when it
      // starts before GST_F5_INVOICENOW_FROM (the tool gives it then); the
      // page words it, never the tool's readFromText.
      ...(typeof r.readFrom === 'string' ? { readFrom: r.readFrom } : {}),
      ready: r.ready === true,
      counts: {
        inScope: countOf(c.inScope),
        ready: countOf(c.ready),
        withLacks: countOf(c.withLacks),
        reversed: countOf(c.reversed),
        waitingOnCompany: countOf(c.waitingOnCompany),
        uncoded: countOf(c.uncoded),
        outOfScope: countOf(c.outOfScope),
        outOfScopeByReason: rowsOf(c.outOfScopeByReason).map((x) => ({
          reason: String(x.reason),
          documents: countOf(x.documents),
        })),
        notCounted: {
          drafts: countOf(notCounted.drafts),
          cancelled: countOf(notCounted.cancelled),
        },
      },
      companyLacks: rowsOf(r.companyLacks).map((l) => ({
        code: String(l.code),
      })),
      documents: rowsOf(r.documents).map((d) => ({
        schemaName: String(d.schemaName),
        type: String(d.type),
        name: String(d.name),
        date: String(d.date),
        party: textOf(d.party),
        scope: d.scope === 'uncoded' ? 'uncoded' : 'in',
        isReturn:
          typeof d.isReturn === 'boolean'
            ? d.isReturn
            : d.type === 'Credit Note' || d.type === 'Debit Note',
        side: d.schemaName === 'SalesInvoice' ? 'sales' : 'purchase',
        lacks: rowsOf(d.lacks).map((l) => ({
          code: String(l.code),
          level: String(l.level),
          lines: Array.isArray(l.lines) ? l.lines.map(Number) : [],
          fixed: l.fixed === true,
        })),
        ...(typeof d.credits === 'object' && d.credits !== null
          ? {
              credits: ((x: Payload) => ({
                notes: rowsOf(x.notes).map((m) => ({
                  name: String(m.name),
                  date: String(m.date),
                  grandTotal: String(m.grandTotal),
                })),
                currency: String(x.currency),
                total: String(x.total),
                credited: String(x.credited),
                left: String(x.left),
                full: x.full === true,
              }))(d.credits as Payload),
            }
          : {}),
        ...(typeof d.reverses === 'string' ? { reverses: d.reverses } : {}),
        ...(d.reversed === true ? { reversed: true } : {}),
      })),
      documentsListed: countOf(r.documentsListed),
      documentsToList: countOf(r.documentsToList),
    };
  } catch {
    return null;
  }
}

// agent r186: comma-separated; "none" says there are none (an empty value
// is dropped, as for every view).
const fctPaymentsParam = s.optional(
  s.string({
    max: 10000,
    description:
      'Payments from 3334 that pay a foreign contractor’s CIT, comma-separated; "none" for none.',
  })
);
const listParam = (v: string | undefined) =>
  v === undefined
    ? undefined
    : v.trim() === 'none'
    ? []
    : v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
const citQuartersQuery = s.object({
  year: s.string({ max: 4, description: 'YYYY.' }),
  annualEstimate: amountParam(
    'Optional (agent r186): without it or annualFinalised the 80% isn’t measured.'
  ),
  annualFinalised: amountParam('03/TNDN, once known.'),
  priorYearInQ1: amountParam('An earlier year’s tax booked in Q1 (r183).'),
  citAccount: s.optional(s.string({ max: 40 })),
  fctPayments: fctPaymentsParam,
});
// #109 part 3 (agent r184): 03/TNDN; nonDeductibleAccounts comma-separated.
const citReturnQuery = s.object({
  year: s.string({ max: 4, description: 'YYYY.' }),
  // #130 (task set2): empty is the general rate for this view, over the
  // owner's saved one; absent, the saved rate.
  rate: s.optional(s.string({ min: 0, max: 6 })),
  // #130 (task set2): empty is "none" for this view (min 0); absent, the
  // owner's saved list.
  nonDeductibleAccounts: s.optional(s.string({ min: 0, max: 1000 })),
  // #111 P3 (core2 r184): the interest cap's accounts, comma-separated.
  interestAccounts: s.optional(s.string({ min: 0, max: 1000 })),
  interestIncomeAccounts: s.optional(s.string({ min: 0, max: 1000 })),
  priorYearInQ1: amountParam('An earlier year’s tax booked in Q1.'),
  citAccount: s.optional(s.string({ max: 40 })),
  fctPayments: fctPaymentsParam,
});
const contractorGoodsQuery = s.object({
  party: s.string({ min: 1, max: 140 }),
});
const relatedYearQuery = s.object({ year: s.string({ max: 4 }) });
const citReturnChoicesQuery = s.object({
  year: s.string({ max: 4, description: 'YYYY.' }),
});
// #24: India's GST register and GSTR-1.
const gstRegisterQuery = s.object({
  kind: s.enum(['sales', 'purchase'] as const),
  ...periodQuery,
  format: s.optional(s.enum(['json', 'csv'] as const)),
});
const gstr1Query = s.object({
  ...periodQuery,
  format: s.optional(s.enum(['json', 'csv'] as const)),
  table: s.optional(
    s.enum([
      'b2b',
      'b2cl',
      'b2cs',
      'exp',
      'cdnr',
      'cdnur',
      'nil',
      'hsn',
    ] as const)
  ),
});
// #31: US 1099 totals for a calendar year. Thresholds per box as
// `t.NEC-1a=2000.00` (required for a year Pacioli has no IRS table for).
const form1099Query = s.object({
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a calendar year, e.g. 2026',
  }),
  format: s.optional(s.enum(['json', 'csv'] as const)),
  ...Object.fromEntries(
    BOX_KEYS.map((k) => [`t.${k}`, s.optional(s.money({}))])
  ),
});
// #94: the Form 990 summary. Stated years as `stated.2025=31000.00`
// (their source reads "stated on the page").
// #103 round 4 (task 103p): US payroll taxes. Numbers come as text in a
// query; the tools' own schemas check them again.
const payrollYear = s.string({
  pattern: /^\d{4}$/,
  patternHint: 'a calendar year, e.g. 2026',
});
const payrollSchedule = {
  stated: s.optional(s.enum(['monthly', 'semiweekly'] as const)),
  asOf: s.optional(s.date('Late flags measured to this day.')),
};
const payrollQuarter = s.enum(['1', '2', '3', '4'] as const);
const depositScheduleQuery = s.object({
  year: payrollYear,
  quarter: s.optional(payrollQuarter),
  ...payrollSchedule,
});
const form941Query = s.object({
  year: payrollYear,
  quarter: payrollQuarter,
  ...payrollSchedule,
});
const payrollLiabilitiesQuery = s.object(periodQuery);
const form940Query = s.object({
  year: payrollYear,
  asOf: s.optional(s.date('Deposit states measured to this day.')),
});
const w2TotalsQuery = s.object({ year: payrollYear });
const form990pfExciseQuery = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
});
const form1120hQuery = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
});
const form990pfDistributionQuery = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
});
const form990pfSummaryQuery = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
  format: s.optional(s.enum(['json', 'csv'] as const, 'json (default) or csv')),
});
const grantsQuery = s.object({
  fiscalYear: s.optional(
    s.string({ pattern: /^\d{4}$/, patternHint: 'a year, e.g. 2026' })
  ),
  name: s.optional(s.string({ min: 1 })),
});
const investmentValuesQuery = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
});
const form990Query = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a year, e.g. 2026',
  }),
  firstTaxYear: s.optional(
    s.string({ pattern: /^\d{4}$/, patternHint: 'a year, e.g. 2024' })
  ),
  firstTaxYearShort: s.optional(s.enum(['true', 'false'] as const)),
  format: s.optional(s.enum(['json', 'csv'] as const)),
  /** Account numbers whose dues go on Part VIII line 1b, separated by commas. */
  duesOnLine1b: s.optional(
    s.string({
      pattern: /^\d{3,10}(,\d{3,10})*$/,
      patternHint: 'account numbers separated by commas, e.g. 4220',
    })
  ),
});
// #99: the Schedule C summary. The 1099s received come from the page as
// one total per form (`nec`, `k`), their payer "as entered on the page".
const scheduleCQuery = s.object({
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2026',
  }),
  format: s.optional(s.enum(['json', 'csv'] as const)),
});
// #177 (task us3): Schedule SE to date, as get_schedule_se_preview.
const scheduleSeQuery = s.object({
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2026',
  }),
  asOf: s.optional(s.date()),
});
// #102 part 2 (core2 r139e): the Form 1120 summary, as get_form_1120_summary.
const form1120Query = s.object({
  taxYear: s.string({
    pattern: /^\d{4}$/,
    patternHint:
      'a tax year, e.g. 2025: the calendar year or the fiscal year that begins in it',
  }),
  format: s.optional(s.enum(['json', 'csv'] as const)),
  // core2 r140 (agreed with tools-dev): optional, as the tool's.
  taxDepreciation: s.optional(
    s.string({
      pattern: TAX_DEPRECIATION_PATTERN,
      patternHint: 'the year’s tax depreciation in dollars, e.g. 7000.00',
    })
  ),
});
// #91: donor contributions and the acknowledgment check, per calendar year.
const yearQuery = {
  year: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a calendar year, e.g. 2026',
    format: 'year',
  }),
};
const donorsQuery = s.object({
  ...yearQuery,
  party: s.optional(s.string({ max: 200 })),
  format: s.optional(s.enum(['json', 'csv'] as const)),
});
const donorCheckQuery = s.object(yearQuery);
// #90: donor restrictions, as at a day (default today).
const donorRestrictionsQuery = s.object({
  asOf: s.optional(s.date('As at this day (inclusive). Default: today.')),
  status: s.optional(s.enum(['open', 'released', 'all'] as const)),
});
// core2 r182 (#104 P6): the reserve's spending per component, for a period.
const reserveComponentsQuery = s.object(periodQuery);
// #30: US sales tax by jurisdiction.
const salesTaxQuery = s.object({
  ...periodQuery,
  format: s.optional(s.enum(['json', 'csv'] as const)),
  table: s.optional(
    s.enum(['jurisdictions', 'accounts', 'exempt', 'notTaxed'] as const)
  ),
});
const linesQuery = s.object({
  account: s.optional(s.string({ max: 200 })),
  status: s.optional(s.enum(['unreconciled', 'reconciled', 'all'] as const)),
  from: s.optional(s.date()),
  to: s.optional(s.date()),
  limit: s.optional(s.int({ min: 1, max: 5000, description: 'Default 500.' })),
});
const linkCandidatesQuery = s.object({
  q: s.optional(s.string({ max: 100 })),
  limit: s.optional(s.int({ min: 1, max: 50, description: 'Default 20.' })),
  // Sweep 12-19 item 39: the page's language, so "1.000" is read as it
  // writes numbers. Without it, a figure is read as before.
  lang: s.optional(s.enum(SEARCH_LANGUAGES)),
});
const cardClearingQuery = s.object({
  method: s.optional(s.string({ max: 140 })),
  asOf: s.optional(s.date()),
});
const actionsQuery = s.object({
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 50.' })),
  before: s.optional(s.string({ max: 500 })),
  referenceType: s.optional(s.string({ max: 100 })),
  referenceName: s.optional(s.string({ max: 200 })),
});

const accountsQuery = s.object({
  account: s.optional(s.string({ max: 200 })),
  rootType: s.optional(s.enum(ROOT_TYPES)),
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const contactsQuery = s.object({
  party: s.optional(s.string({ max: 200 })),
});

const tillReceiptQuery = s.object({
  language: s.optional(s.enum(RECEIPT_LANGUAGES)),
  cashTendered: s.optional(s.money()),
});

const taxTemplatesQuery = s.object({
  name: s.optional(s.string({ max: 140 })),
});

const budgetsQuery = s.object({
  name: s.optional(s.string({ max: 60 })),
});
// #43: the variance's own input, with `cumulative` as it comes in a query
// string (tools-task r33).
// #93: by cost centre / project as the statements' views (unassigned=…).
const varianceQuery = s.object({
  ...varianceInput.shape,
  costCenter: s.optional(s.string({ max: 140 })),
  project: s.optional(s.string({ max: 140 })),
  unassigned: s.optional(s.enum(['costCenter', 'project'] as const)),
  cumulative: s.optional(s.enum(['true', 'false'] as const)),
  ytd: s.optional(s.enum(['true', 'false'] as const)),
});
// #93: the projects (and budgets) comma-separated, in order.
const projectComparisonQuery = s.object({
  projects: s.string({ min: 1, max: 2000 }),
  budgets: s.optional(s.string({ min: 1, max: 4000 })),
  format: s.optional(s.enum(['json', 'csv'] as const)),
});

const csvImportsQuery = s.object({
  mapping: s.optional(s.string({ max: 60 })),
  limit: s.optional(s.int({ min: 1, max: 500 })),
});

const payrollMappingsQuery = s.object({
  name: s.optional(s.string({ max: 60 })),
});

const seriesQuery = s.object({
  schemaName: s.optional(s.enum(SERIES_TYPES)),
});
const priceListsQuery = s.object({
  for: s.optional(s.enum(['Sales', 'Purchases'] as const)),
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const rulesQuery = s.object({
  item: s.optional(s.string({ max: 200 })),
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const couponsQuery = s.object({
  pricingRule: s.optional(s.string({ max: 140 })),
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const programsQuery = s.object({
  includeDisabled: s.optional(s.enum(['true', 'false'] as const)),
});
const leadsQuery = s.object({
  status: s.optional(s.enum([...LEAD_STATUSES, 'Converted'] as const)),
  limit: s.optional(s.int({ min: 1, max: 500 })),
});
// #41: recurring templates.
const recurringQuery = s.object({
  asOf: s.optional(s.date('Due as at this date. Default today.')),
  template: s.optional(s.string({ max: 140 })),
});
const ordersQuery = s.object({
  side: s.optional(s.enum(['sales', 'purchase'] as const)),
  filter: s.optional(s.enum(['open', 'toDeliver', 'toBill', 'all'] as const)),
  party: s.optional(s.string({ max: 200 })),
  // Task ls1 (#148): list_orders' search.
  search: s.optional(s.string({ max: 200 })),
  limit: s.optional(s.int({ min: 1, max: 1000 })),
});

/** Task ls1 (#148): a blank `search` (an emptied box) is no search. */
function blankSearch(
  query: Record<string, string | undefined>
): Record<string, string | undefined> {
  if (query.search === undefined || query.search.trim()) return query;
  const { search: _blank, ...rest } = query;
  void _blank;
  return rest;
}

const quotesQuery = s.object({
  party: s.optional(s.string({ max: 200 })),
  // Task ls1 (#148): list_quotes' search.
  search: s.optional(s.string({ max: 200 })),
  invoiced: s.optional(s.enum(['true', 'false'] as const)),
  ordered: s.optional(s.enum(['true', 'false'] as const)),
  limit: s.optional(s.int({ min: 1, max: 500 })),
});

const ROUTES: Record<
  ViewRoute,
  (
    fyo: Fyo,
    query: Record<string, string | undefined>,
    params: Record<string, string | undefined>,
    /** #65 P2: who asks (a till view may be a cashier's). */
    cred: TillCredential,
    /** r183: a BODY_VIEWS view's JSON body. */
    body?: unknown,
    /** #105-2c: the reader (#95), when the view's words differ for a viewer. */
    who?: ReaderWho | null
  ) => Promise<Payload>
> = {
  async accounts(fyo, query) {
    const q = parse<InferShape<typeof accountsQuery.shape>>(
      accountsQuery,
      query
    );
    const chart = await read(fyo, 'get_chart_of_accounts', {
      ...defined({ account: q.account, rootType: q.rootType }),
      ...(q.includeDisabled
        ? { includeDisabled: q.includeDisabled === 'true' }
        : {}),
    });
    if (!q.account) return { chart, history: null };
    const root = (chart.accounts as { name: string }[])[0]?.name;
    return {
      chart,
      // The AuditRecords of the account's changes (create_account,
      // rename_account, set_account_disabled, change_account_type).
      history: root
        ? await serialized(() => configAuditsFor(fyo, 'Account', root))
        : [],
    };
  },

  async settings(fyo, query) {
    parse(noQuery, query);
    return { settingsView: await serialized(() => settingsView(fyo)) };
  },

  // Issue 362. It reads file names and sizes, not the books.
  backups(fyo, query): Promise<{ backups: BackupsView }> {
    parse(noQuery, query);
    return Promise.resolve({ backups: backupsView(fyo.db.dbPath) });
  },

  async 'number-series'(fyo, query) {
    const q = parse<InferShape<typeof seriesQuery.shape>>(seriesQuery, query);
    return { numberSeries: await read(fyo, 'get_number_series', defined(q)) };
  },

  async 'number-series-history'(fyo, query): Promise<NumberSeriesHistoryView> {
    const q = parse<InferShape<typeof numberSeriesHistoryInput.shape>>(
      numberSeriesHistoryInput,
      query
    );
    return {
      numberSeriesHistory: await serialized(() => numberSeriesHistory(fyo, q)),
    };
  },

  async contacts(fyo, query) {
    const q = parse<InferShape<typeof contactsQuery.shape>>(
      contactsQuery,
      query
    );
    const contacts = await read(fyo, 'get_contacts', defined(q));
    return {
      contacts,
      // The AuditRecords of set_party_contact (with `party`) or
      // set_company_contact, oldest first.
      history: await serialized(() => contactHistory(fyo, q.party)),
    };
  },

  // Issue 231 (Product/UX S3-1): the records of one type a journal entry
  // may link, posted, found by number, party or amount (relatedRecords.ts).
  async 'link-candidates'(fyo, query, params) {
    const q = parse<InferShape<typeof linkCandidatesQuery.shape>>(
      linkCandidatesQuery,
      query,
      ['limit']
    );
    const schemaName = params.schemaName ?? '';
    if (!LINKED_TYPES.includes(schemaName))
      throw fieldError(
        'schemaName',
        `must be one of ${LINKED_TYPES.join(', ')}; got ${JSON.stringify(
          schemaName
        )}`
      );
    return {
      schemaName,
      records: await linkCandidates(
        fyo,
        schemaName,
        q.q ?? '',
        q.limit ?? 20,
        q.lang
      ),
    };
  },

  async sources(fyo, query, params) {
    parse(noQuery, query);
    const schemaName = params.schemaName ?? '';
    if (!(SOURCE_DOCUMENTS as readonly string[]).includes(schemaName)) {
      throw fieldError(
        'schemaName',
        `must be one of ${SOURCE_DOCUMENTS.join(', ')}; got ${JSON.stringify(
          schemaName
        )}`
      );
    }
    const name = params.name ?? '';
    const listed = await read(fyo, 'list_sources', { schemaName, name });
    return {
      sources: listed.sources,
      // attach_source, detach_source and put-backs on this document, oldest
      // first, each with when (`at`: sweep 12-19 item 28, verifier v1 S2).
      history: (
        await serialized(() =>
          configAuditsFor(fyo, schemaName, name, { withTime: true })
        )
      ).filter(
        (h) =>
          h.kind === 'SourceAttached' ||
          h.kind === 'SourceRemoved' ||
          // Issue 231 part 3: put back on a posted record.
          h.kind === 'SourcePutBack'
      ),
    };
  },

  async 'till-receipt'(fyo, query, params, cred) {
    // #21: a till sale's receipt (print_till_receipt), approver token only,
    // as the other prints. The cash tendered is the stored one (core
    // d5c4621e); `cashTendered`, if still sent, must agree with it.
    // #65 P2: a cashier, of a sale in their own session only (found
    // through the invoice).
    const q = parse<InferShape<typeof tillReceiptQuery.shape>>(
      tillReceiptQuery,
      query
    );
    if (cred.kind === 'cashier') {
      const invoice = params.invoice ?? '';
      const [row] = (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['tillSession'],
        filters: { name: invoice },
      })) as { tillSession?: unknown }[];
      if (row) {
        const session = (row.tillSession as string) || null;
        if (!session) throw notATillSale(invoice);
        await assertSessionVisible(fyo, cred, session);
      }
    }
    return {
      receipt: await serialized(() =>
        tillReceiptPdf(fyo, params.invoice ?? '', {
          language: q.language,
          cashTendered: q.cashTendered,
        })
      ),
    };
  },

  async print(fyo, query, params) {
    const q = parse<InferShape<typeof printQuery.shape>>(printQuery, query);
    const schemaName = params.schemaName ?? '';
    if (!(PRINTABLE as readonly string[]).includes(schemaName)) {
      throw fieldError(
        'schemaName',
        `must be one of ${PRINTABLE.join(', ')}; got ${JSON.stringify(
          schemaName
        )}`
      );
    }
    return {
      print: await serialized(() =>
        printPdf(
          fyo,
          schemaName as Printable,
          params.name ?? '',
          'name',
          dataFontDirs(fyo),
          q.language,
          // issue 120 SG6b-2: the page's "Print simplified tax invoice".
          { simplified: q.simplified === 'true' }
        )
      ),
    };
  },

  /**
   * #42 P4 (lead r120, ui-dev's plan-42-p4-ui): the cost centres, flat (a
   * group before its children; `parentCostCenter` names the parent), and
   * the projects, disabled ones included and marked: as list_dimensions.
   */
  async dimensions(fyo, query) {
    parse(noQuery, query);
    type Node = {
      name: string;
      parent: string | null;
      isGroup: boolean;
      disabled: boolean;
      children: Node[];
    };
    const all = (await read(fyo, 'list_dimensions', {})) as {
      costCenters: Node[];
      projects: { name: string; party: string | null; status: string; disabled: boolean }[];
    };
    const costCenters: {
      name: string;
      parentCostCenter: string | null;
      isGroup: boolean;
      disabled: boolean;
    }[] = [];
    const walk = (n: Node) => {
      costCenters.push({
        name: n.name,
        parentCostCenter: n.parent,
        isGroup: n.isGroup,
        disabled: n.disabled,
      });
      n.children.forEach(walk);
    };
    all.costCenters.forEach(walk);
    return { costCenters, projects: all.projects };
  },

  async 'tax-templates'(fyo, query) {
    const q = parse<InferShape<typeof taxTemplatesQuery.shape>>(
      taxTemplatesQuery,
      query
    );
    const taxTemplates = await read(fyo, 'get_tax_templates', defined(q));
    const one = q.name
      ? (taxTemplates.templates as { name: string }[])[0]?.name
      : undefined;
    // Issue 261: the items a till would refuse for their tax.
    const tillItems = q.name ? [] : await serialized(() => tillTaxItems(fyo));
    return {
      taxTemplates,
      ...(tillItems.length ? { tillItems } : {}),
      ...(!q.name && (await serialized(() => offersFixedAssetVat(fyo, today(fyo))))
        ? { fixedAssetVat: true }
        : {}),
      // With `name`: the AuditRecords of create_tax_template and
      // update_tax_template for it, oldest first.
      history: one
        ? await serialized(() => taxTemplateHistory(fyo, one))
        : null,
    };
  },

  async budgets(fyo, query) {
    // #43: the budgets; with `name`, one with its lines and history.
    const q = parse<InferShape<typeof budgetsQuery.shape>>(budgetsQuery, query);
    return read(fyo, 'get_budgets', q.name ? { name: q.name } : {});
  },

  async 'budget-variance'(fyo, query) {
    // #43: get_budget_variance (format csv: the CSV inside the JSON).
    const { cumulative, ytd, costCenter, project, unassigned, ...q } = parse<
      InferShape<typeof varianceQuery.shape>
    >(varianceQuery, query);
    const args: VarianceArgs = {
      ...q,
      ...dimensionArgs({ costCenter, project, unassigned }),
      ...(cumulative ? { cumulative: cumulative === 'true' } : {}),
      ...(ytd ? { ytd: ytd === 'true' } : {}),
    };
    return read(fyo, 'get_budget_variance', args);
  },

  async 'project-comparison'(fyo, query) {
    // #93: get_project_comparison (format csv: the CSV inside the JSON).
    const q = parse<InferShape<typeof projectComparisonQuery.shape>>(
      projectComparisonQuery,
      query
    );
    // Comma-separated, or a JSON array of strings for names with a comma.
    const list = (v: string, field: string): string[] => {
      if (!v.trim().startsWith('['))
        return v
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
      let parsed: unknown;
      try {
        parsed = JSON.parse(v);
      } catch {
        parsed = null;
      }
      if (
        !Array.isArray(parsed) ||
        !parsed.every((x) => typeof x === 'string')
      )
        throw validationError([
          { field, message: 'must be names separated by commas, or a JSON array of strings' },
        ]);
      return parsed as string[];
    };
    return read(fyo, 'get_project_comparison', {
      projects: list(q.projects, 'projects'),
      ...(q.budgets ? { budgets: list(q.budgets, 'budgets') } : {}),
      ...(q.format ? { format: q.format } : {}),
    });
  },

  async 'expense-claims'(fyo, query) {
    // #44: get_expense_claims (format csv: the CSV inside the JSON).
    const q = parse<ClaimsArgs>(claimsInput, query);
    return read(fyo, 'get_expense_claims', q);
  },

  async 'csv-imports'(fyo, query) {
    // #22: the CSV mappings, and past imports (mapping, counts, documents
    // made) from the tool-call log, which keeps each file as its hash.
    const q = parse<InferShape<typeof csvImportsQuery.shape>>(
      csvImportsQuery,
      query,
      ['limit']
    );
    const mappings = await read(
      fyo,
      'get_csv_mappings',
      q.mapping ? { name: q.mapping } : {}
    );
    return {
      ...mappings,
      imports: await serialized(() =>
        pastCsvImports(fyo, { mapping: q.mapping, limit: q.limit })
      ),
      history: q.mapping
        ? await serialized(() => csvMappingHistory(fyo, q.mapping!))
        : null,
    };
  },

  async 'payroll-mappings'(fyo, query) {
    const q = parse<InferShape<typeof payrollMappingsQuery.shape>>(
      payrollMappingsQuery,
      query
    );
    const payrollMappings = await read(fyo, 'get_payroll_mappings', defined(q));
    return {
      payrollMappings,
      // With `name`: the AuditRecords of set_payroll_mapping for it.
      history: q.name
        ? await serialized(() => payrollMappingHistory(fyo, q.name!.trim()))
        : null,
    };
  },

  async quotes(fyo, query) {
    const q = parse<InferShape<typeof quotesQuery.shape>>(
      quotesQuery,
      blankSearch(query),
      ['limit']
    );
    return {
      quotes: await read(fyo, 'list_quotes', {
        ...defined({ party: q.party, search: q.search, limit: q.limit }),
        ...(q.invoiced ? { invoiced: q.invoiced === 'true' } : {}),
        ...(q.ordered ? { ordered: q.ordered === 'true' } : {}),
      }),
    };
  },

  async 'price-lists'(fyo, query) {
    const q = parse<InferShape<typeof priceListsQuery.shape>>(
      priceListsQuery,
      query
    );
    return {
      priceLists: await read(fyo, 'list_price_lists', {
        ...defined({ for: q.for }),
        ...(q.includeDisabled
          ? { includeDisabled: q.includeDisabled === 'true' }
          : {}),
      }),
    };
  },

  async 'price-list'(fyo, query, params) {
    parse(noQuery, query);
    return {
      priceList: await read(fyo, 'get_price_list', { name: params.name ?? '' }),
    };
  },

  async units(fyo, query) {
    parse(noQuery, query);
    return { units: await read(fyo, 'list_units', {}) };
  },

  async 'pricing-rules'(fyo, query) {
    const q = parse<InferShape<typeof rulesQuery.shape>>(rulesQuery, query);
    return {
      pricingRules: await read(fyo, 'list_pricing_rules', {
        ...defined({ item: q.item }),
        ...(q.includeDisabled
          ? { includeDisabled: q.includeDisabled === 'true' }
          : {}),
      }),
    };
  },

  async 'coupon-codes'(fyo, query) {
    const q = parse<InferShape<typeof couponsQuery.shape>>(couponsQuery, query);
    return {
      couponCodes: await read(fyo, 'list_coupon_codes', {
        ...defined({ pricingRule: q.pricingRule }),
        ...(q.includeDisabled
          ? { includeDisabled: q.includeDisabled === 'true' }
          : {}),
      }),
    };
  },

  async 'loyalty-programs'(fyo, query) {
    const q = parse<InferShape<typeof programsQuery.shape>>(
      programsQuery,
      query
    );
    return {
      loyaltyPrograms: await read(fyo, 'list_loyalty_programs', {
        ...(q.includeDisabled
          ? { includeDisabled: q.includeDisabled === 'true' }
          : {}),
      }),
    };
  },

  async 'foreign-sale-points'(fyo) {
    return {
      foreignSalePoints: await read(fyo, 'list_foreign_sale_points', {}),
    };
  },

  async 'books-check'(fyo) {
    return { booksCheck: await booksCheck(fyo) };
  },

  async 'changed-invoices'(fyo) {
    return {
      changedInvoices: await read(fyo, 'list_changed_invoices', {}),
    };
  },

  async 'customer-loyalty'(fyo, query, params) {
    // #16: the day the redeemable points are counted at, as the tool takes it.
    const q = parse<InferShape<typeof loyaltyQuery.shape>>(loyaltyQuery, query);
    return {
      customerLoyalty: await read(fyo, 'get_customer_loyalty', {
        party: params.party ?? '',
        ...defined(q),
      }),
    };
  },

  async leads(fyo, query) {
    const q = parse<InferShape<typeof leadsQuery.shape>>(leadsQuery, query, [
      'limit',
    ]);
    return { leads: await read(fyo, 'list_leads', defined(q)) };
  },

  async lead(fyo, query, params) {
    parse(noQuery, query);
    return { lead: await read(fyo, 'get_lead', { name: params.name ?? '' }) };
  },

  async recurring(fyo, query) {
    const q = parse<InferShape<typeof recurringQuery.shape>>(
      recurringQuery,
      query
    );
    return q.template
      ? {
          recurring: await read(fyo, 'get_recurring_template', {
            name: q.template,
            ...(q.asOf ? { asOf: q.asOf } : {}),
          }),
        }
      : {
          recurring: await read(
            fyo,
            'list_recurring_templates',
            q.asOf ? { asOf: q.asOf } : {}
          ),
        };
  },

  async 'recurring-open'(fyo, query) {
    parse(noQuery, query);
    // A copy of the books drafts nothing of its own (issue 376).
    const copy = await companyCopy(fyo);
    return {
      recurringOpen: {
        templates:
          copy.mark || copy.undecided
            ? []
            : await openPeriods(fyo, { all: true }),
      },
    };
  },

  async quote(fyo, query, params) {
    parse(noQuery, query);
    return { quote: await read(fyo, 'get_quote', { name: params.name ?? '' }) };
  },

  // #47 (lead r68): open orders and the backlog, for ui-dev's pages.
  async orders(fyo, query) {
    const q = parse<InferShape<typeof ordersQuery.shape>>(
      ordersQuery,
      blankSearch(query),
      ['limit']
    );
    return {
      orders: await read(fyo, 'list_orders', {
        ...defined({
          side: q.side,
          filter: q.filter,
          party: q.party,
          search: q.search,
          limit: q.limit,
        }),
      }),
    };
  },

  async order(fyo, query, params) {
    parse(noQuery, query);
    return await read(fyo, 'get_order', { order: params.name ?? '' });
  },

  async company(fyo, query) {
    parse(noQuery, query);
    return { company: await read(fyo, 'get_company_context', {}) };
  },

  async 'trial-balance'(fyo, query) {
    const q = parse<InferShape<typeof tbQuery.shape>>(tbQuery, query);
    period(q.from, q.to);
    const format = q.format ?? 'plain';
    const tool =
      format === 'tt133' ? 'get_trial_balance_tt133' : 'get_trial_balance';
    return {
      format,
      trialBalance: await read(fyo, tool, { fromDate: q.from, toDate: q.to }),
    };
  },

  async ledger(fyo, query) {
    const q = parse<InferShape<typeof ledgerQuery.shape>>(ledgerQuery, query);
    period(q.from, q.to);
    const { costCenter, project, unassigned } = q;
    const dimensions = await dimensionFilterOf(
      fyo,
      dimensionArgs({ costCenter, project, unassigned })
    );
    return {
      ledger: await serialized(() =>
        accountLedger(fyo, q.account, q.from, q.to, {
          dimensions,
          excludeClosingEntries: q.closingEntries === 'excluded',
          sinceFiscalYear: q.since === 'fiscalYear',
        })
      ),
    };
  },

  async 'profit-and-loss'(fyo, query) {
    const q = parse<InferShape<typeof plQuery.shape>>(plQuery, query);
    const { from, to } = await statementPeriod(fyo, q.from, q.to);
    // core r138 (#104 P6): by fund, the tool's answer as it is
    // (V.FundProfitAndLossViewAnswer); the tool refuses what it doesn't
    // combine with.
    if (q.groupBy === 'fund') {
      const { from: _f, to: _t, groupBy: _g, ...rest } = q;
      return {
        profitAndLoss: await read(fyo, 'get_profit_and_loss', {
          fromDate: from,
          toDate: to,
          groupBy: 'fund',
          ...defined({
            ...rest,
            includeClosingEntries:
              rest.includeClosingEntries === undefined
                ? undefined
                : rest.includeClosingEntries === 'true',
          }),
        }),
      };
    }
    const { costCenter, project, unassigned } = q;
    const groupBy = q.groupBy;
    const pl = await read(fyo, 'get_profit_and_loss', {
      fromDate: from,
      toDate: to,
      ...defined({
        periodicity: q.periodicity,
        compare: q.compare,
        format: q.format,
        includeClosingEntries:
          q.includeClosingEntries === undefined
            ? undefined
            : q.includeClosingEntries === 'true',
      }),
      ...dimensionArgs({ costCenter, project, unassigned, groupBy }),
    });
    // #72: the drill-down queries (json only; csv is the tool's as it is).
    return {
      profitAndLoss:
        q.format === 'csv' ? pl : plDrillDown(pl, { ...q, groupBy }),
    };
  },

  async 'balance-sheet'(fyo, query) {
    const q = parse<InferShape<typeof bsQuery.shape>>(bsQuery, query);
    const date = q.date ?? today(fyo);
    if (q.periodStart && date < q.periodStart) {
      throw validationError([
        {
          field: 'date',
          message: `must be on or after periodStart (${q.periodStart})`,
        },
      ]);
    }
    const bs = await read(fyo, 'get_balance_sheet', defined({ ...q, date }));
    // core r138 (#104 P6): by fund, the tool's answer as it is
    // (V.FundBalanceSheetViewAnswer).
    if (q.groupBy === 'fund') return { balanceSheet: bs };
    if (q.format === 'csv') return { balanceSheet: bs };
    const outside = await equityOutsideOn(fyo, date);
    return {
      balanceSheet: {
        ...bsDrillDown(bs),
        ...(outside ? { equityOutside: outside } : {}),
      },
    };
  },

  async 'general-ledger'(fyo, query) {
    const q = parse<InferShape<typeof glQuery.shape>>(glQuery, query, [
      'limit',
      'offset',
    ]);
    period(q.from, q.to);
    const { from, to, costCenter, project, unassigned, groupBy, ...rest } = q;
    return {
      generalLedger: await read(fyo, 'get_general_ledger', {
        fromDate: from,
        toDate: to,
        ...defined(rest),
        ...dimensionArgs({ costCenter, project, unassigned, groupBy }),
      }),
    };
  },

  async 'statutory-forms'(fyo, query) {
    const q = parse<InferShape<typeof formsListQuery.shape>>(
      formsListQuery,
      query
    );
    if (q.from && q.to) period(q.from, q.to);
    return {
      statutoryForms: await read(
        fyo,
        'list_statutory_forms',
        defined({ asOf: q.asOf, fromDate: q.from, toDate: q.to })
      ),
    };
  },

  async 'statutory-form'(fyo, query) {
    const q = parse<InferShape<typeof formQuery.shape>>(formQuery, query);
    if (q.from && q.to) period(q.from, q.to);
    return {
      statutoryForm: await read(
        fyo,
        'get_statutory_form',
        defined({
          form: q.form,
          asOf: q.asOf,
          fromDate: q.from,
          toDate: q.to,
          format: q.format,
          translation: translationQuery(q.translation),
        })
      ),
    };
  },

  // #108 part 3: the accounting books, read like the statutory forms.
  async 'accounting-books'(fyo, query) {
    const q = parse<InferShape<typeof listAsOfQuery.shape>>(
      listAsOfQuery,
      query
    );
    return {
      accountingBooks: await read(
        fyo,
        'list_accounting_books',
        defined({ asOf: q.asOf })
      ),
    };
  },

  // agent r191: the types in force since the books began, for the nav.
  async 'organization-types'(fyo, query) {
    parse(noQuery, query);
    return {
      organizationTypes: await read(
        fyo,
        'get_organization_types_in_force',
        {}
      ),
    };
  },

  async 'accounting-book'(fyo, query) {
    const q = parse<InferShape<typeof bookQuery.shape>>(bookQuery, query);
    period(q.from, q.to);
    return {
      accountingBook: await read(
        fyo,
        'get_accounting_book',
        defined({
          book: q.book,
          fromDate: q.from,
          toDate: q.to,
          account: q.account,
          party: q.party,
          format: q.format,
        })
      ),
    };
  },

  // #139 (task hh5): the landlord's page, in one read: the register, the
  // year's and each half's 01/BĐS preview, and the owner's choices.
  async landlord(fyo, query) {
    const q = parse<InferShape<typeof landlordQuery.shape>>(
      landlordQuery,
      query
    );
    const year = q.year && /^\d{4}$/.test(q.year) ? Number(q.year) : null;
    return { landlord: await landlordView(fyo, year) };
  },

  // #116 (task vn12): a period's (default this fiscal year's) entries no required book takes: the
  // counts by optional book, and the ones in no DNSN book at all.
  async 'micro-untaken'(fyo, query) {
    const q = parse<InferShape<typeof microUntakenQuery.shape>>(
      microUntakenQuery,
      query
    );
    return {
      microUntaken: await read(
        fyo,
        'get_micro_untaken_entries',
        defined({
          fromDate: q.from,
          toDate: q.to,
          book: 'none',
          limit: 50,
          offset: q.offset ? Number(q.offset) : undefined,
        })
      ),
    };
  },

  // #111 C2 (task vn11): get_vnd_statement_rates for the forms page's In
  // VND: what the year's three statements need, what's missing, what's saved.
  async 'vnd-statement-rates'(fyo, query) {
    const q = parse<InferShape<typeof vndStatementRatesQuery.shape>>(
      vndStatementRatesQuery,
      query
    );
    return {
      vndStatementRates: await read(fyo, 'get_vnd_statement_rates', {
        fiscalYear: q.fiscalYear,
      }),
    };
  },

  // #116 (task vn12): null when micro and within the limits, or not micro.
  async 'micro-size'(fyo, query) {
    parse(noQuery, query);
    return { microSize: await microSize(fyo) };
  },

  // Issue 293: null with nothing to pay by bank in time.
  async 'pay-by-bank'(fyo, query) {
    parse(noQuery, query);
    return { payByBank: await payByBankNow(fyo) };
  },

  // #112 (task vn12): the income tax by each method, side by side; a year
  // that isn't one of `years` falls back to the one the page opens on.
  async 'micro-revenue-tax'(fyo, query) {
    const q = parse<InferShape<typeof microRevenueTaxQuery.shape>>(
      microRevenueTaxQuery,
      query
    );
    return {
      microRevenueTax: await microRevenueTaxPage(
        fyo,
        await companyToday(fyo),
        q.quarter
      ),
    };
  },

  async 'cooperative-revenue-tax'(fyo, query) {
    const q = parse<InferShape<typeof microRevenueTaxQuery.shape>>(microRevenueTaxQuery, query);
    return { cooperativeRevenueTax: await cooperativeRevenueTaxPage(fyo, await companyToday(fyo), q.quarter) };
  },

  async 'household-methods'(fyo, query) {
    const q = parse<InferShape<typeof landlordQuery.shape>>(
      landlordQuery,
      query
    );
    const year = q.year && /^\d{4}$/.test(q.year) ? Number(q.year) : null;
    return { householdMethods: await householdTaxMethodsView(fyo, year) };
  },

  // #112 part 1: the household's page, in one read. The threshold is as at
  // `to`; a year its table lacks is said in thresholdRefusal, not refused.
  async household(fyo, query, _params, _cred, _body, who) {
    const q = parse<InferShape<typeof householdQuery.shape>>(
      householdQuery,
      query
    );
    period(q.from, q.to);
    await requireHousehold(fyo);
    let threshold: unknown = null;
    let thresholdRefusal: string | null = null;
    try {
      threshold = await read(fyo, 'get_household_threshold', { asOf: q.to });
    } catch (e) {
      if (!(e instanceof AgentToolError) || e.code !== 'VALIDATION_ERROR')
        throw e;
      thresholdRefusal = e.message;
    }
    // task 112 v2 (Product/UX S2-1): the book of the status in force at the
    // period's end (r131: taxable income's is S2b-HKD). Not set: the
    // revenue lines (S1a's read) under a plain heading, `bookFor.book` null.
    const taxStatus = (await read(fyo, 'get_household_tax_status', {
      asOf: q.to,
    })) as {
      status: HouseholdTaxStatusValue | null;
      history: { status: HouseholdTaxStatusValue; effectiveFrom: string }[];
    };
    const own = taxStatus.status
      ? HOUSEHOLD_TAX_STATUS_WORDS[taxStatus.status].books[0] ?? null
      : null;
    const book = await read(fyo, 'get_accounting_book', {
      book: own ?? 'VN-S1a-HKD',
      fromDate: q.from,
      toDate: q.to,
    });
    // task 112b (verifier and Product/UX v2 S3): each status's own book.
    // The period is cut where the status in force changes; each span is
    // read as its status's book (none: the revenue lines, S1a's read).
    const spans = householdStatusSpans(taxStatus.history, q.from, q.to);
    const parts = [];
    for (const span of spans) {
      const spanBook = span.status
        ? HOUSEHOLD_TAX_STATUS_WORDS[span.status].books[0] ?? null
        : null;
      // core2 r131b (Product/UX S2-1): the status's other books (S2c,
      // S2d, S2e-HKD under S2b), each to be read over this part's days.
      const otherBooks = (
        span.status ? HOUSEHOLD_TAX_STATUS_WORDS[span.status].books : []
      )
        .slice(1)
        .flatMap((id) => {
          const def = findBook(id);
          return def ? [{ id, name: def.name }] : [];
        });
      parts.push({
        ...span,
        book: spanBook,
        otherBooks,
        read:
          spans.length === 1
            ? book
            : await read(fyo, 'get_accounting_book', {
                book: spanBook ?? 'VN-S1a-HKD',
                fromDate: span.from,
                toDate: span.to,
              }),
      });
    }
    const now = await companyToday(fyo);
    const returns = await householdReturnsCard(
      fyo,
      now,
      q.return,
      who?.kind === 'owner'
    );
    return {
      household: {
        from: q.from,
        to: q.to,
        threshold,
        thresholdRefusal,
        taxStatus,
        bookFor: {
          status: taxStatus.status,
          book: own,
          // A change of status inside the period (after its first day).
          changes: taxStatus.history
            .filter((h) => h.effectiveFrom > q.from && h.effectiveFrom <= q.to)
            .map((h) => ({ status: h.status, effectiveFrom: h.effectiveFrom })),
        },
        cash: await householdCashInOut(fyo, q.from, q.to),
        book,
        parts,
        // #134 (task hh2): the tax card, a preview, on its own quarter.
        taxCard: await householdTaxCard(
          fyo,
          await companyToday(fyo),
          q.quarter
        ),
        // #135 (task hh3): the returns card, a preview. The bank numbers
        // whole for the owner only (lead's L-1); others read the last four.
        returns,
        // Issue 138 (task vn9): the owner's money, over the returns' year.
        ownerMoney: await householdOwnerCard(fyo, now, returns.year),
      },
    };
  },

  async 'old-books'(fyo, query) {
    const q = parse<InferShape<typeof oldBooksQuery.shape>>(
      oldBooksQuery,
      query
    );
    return {
      oldBooks: await read(fyo, 'get_old_trial_balance_comparison', q),
    };
  },

  async 'control-findings'(fyo, query) {
    const q = parse<InferShape<typeof closeQuery.shape>>(closeQuery, query);
    period(q.from, q.to);
    return {
      controlFindings: await read(fyo, 'get_control_findings', {
        fromDate: q.from,
        toDate: q.to,
        status: 'all',
      }),
    };
  },

  async 'period-close'(fyo, query) {
    const q = parse<InferShape<typeof closeQuery.shape>>(closeQuery, query);
    period(q.from, q.to);
    return {
      periodClose: await read(fyo, 'get_period_close_check', {
        fromDate: q.from,
        toDate: q.to,
      }),
    };
  },

  async 'cash-flow'(fyo, query) {
    const q = parse<InferShape<typeof cfQuery.shape>>(cfQuery, query);
    const { from, to } = await statementPeriod(fyo, q.from, q.to);
    const cf = await read(fyo, 'get_cash_flow_statement', {
      fromDate: from,
      toDate: to,
      ...defined({
        periodicity: q.periodicity,
        compare: q.compare,
        format: q.format,
      }),
    });
    return { cashFlow: q.format === 'csv' ? cf : await cfDrillDown(fyo, cf) };
  },

  // Issue 239 round 4: from profit to the change in cash (get_cash_bridge),
  // for the cash flow page's second tab; a Vietnamese company's B03 form,
  // when one applies, named for its link (Product/UX S3-1).
  async 'cash-bridge'(fyo, query) {
    const q = parse<InferShape<typeof bridgeQuery.shape>>(bridgeQuery, query);
    const { from, to } = await statementPeriod(fyo, q.from, q.to);
    const bridge = (await read(fyo, 'get_cash_bridge', {
      fromDate: from,
      toDate: to,
    })) as Parameters<typeof bridgeCsv>[0];
    if (q.format === 'csv') return { cashBridge: { csv: bridgeCsv(bridge) } };
    let b03Form: string | null = null;
    if ((await fyo.getValue('AccountingSettings', 'country')) === 'Vietnam') {
      const list = (await read(fyo, 'list_statutory_forms', {
        fromDate: from,
        toDate: to,
      })) as { forms: { id: string; applies?: boolean }[] };
      b03Form =
        list.forms.find((f) => f.applies && /^VN-B03-DNN?$/.test(f.id))?.id ??
        null;
    }
    return { cashBridge: bridge, b03Form };
  },

  // Issue 239 round 4: why a figure changed (explain_change), what it can
  // be split by, and which account drivers are groups; as CSV, every driver.
  async why(fyo, query) {
    const q = parse<InferShape<typeof whyQuery.shape>>(whyQuery, query, [
      'top',
    ]);
    period(q.from, q.to);
    const args = defined({
      subject: q.subject,
      fromDate: q.from,
      toDate: q.to,
      base: q.base,
      budget: q.budget,
      dimension: q.dimension,
      top: q.top,
      party: q.party,
    }) as unknown as ChangeArgs;
    if (q.format === 'csv') {
      const all = await runRead(fyo, (ctx) =>
        explainChange(ctx, args, { all: true })
      );
      return { change: { csv: changeCsv(all) } };
    }
    const change = (await read(
      fyo,
      'explain_change',
      args as unknown as Record<string, unknown>
    )) as unknown as ExplainedChange;
    const dimensions = await runRead(fyo, (ctx) => dimensionsFor(ctx, args));
    const groups =
      change.dimension === 'account'
        ? await runRead(fyo, (ctx) =>
            groupAccounts(
              ctx.fyo,
              change.drivers.map((d) => d.key)
            )
          )
        : [];
    return { change, dimensions, groups };
  },

  async 'changes-in-equity'(fyo, query) {
    const q = parse<InferShape<typeof ceQuery.shape>>(ceQuery, query);
    period(q.from, q.to);
    const { from, to, ...rest } = q;
    return {
      changesInEquity: await read(fyo, 'get_changes_in_equity', {
        fromDate: from,
        toDate: to,
        ...defined(rest),
      }),
    };
  },

  async 'fixed-assets'(fyo, query) {
    const q = parse<InferShape<typeof faQuery.shape>>(faQuery, query);
    const fixedAssets = (await read(fyo, 'get_fixed_asset_register', {
      asOf: q.asOf,
    })) as { assets?: { indivisible?: unknown }[] };
    // Task k113 (issue 113 C7, c113 FU 10): a cooperative's book of
    // indivisible assets and its fund, for the page's table; only for a
    // cooperative on the day, or a register with an indivisible asset.
    const coop =
      !!fyo.getField('FixedAsset', 'indivisible') &&
      ((await organizationTypeOn(fyo, q.asOf)) === 'cooperative' ||
        (fixedAssets.assets ?? []).some((l) => l.indivisible));
    return {
      fixedAssets,
      ...(coop
        ? {
            indivisibleBook: await read(fyo, 'get_indivisible_book', {
              asOf: q.asOf,
            }),
          }
        : {}),
    };
  },

  // Task fa2 (#246 round 2): what get_fixed_asset_match_candidates gives.
  async 'fixed-asset-matches'(fyo, query) {
    const q = parse<InferShape<typeof faMatchQuery.shape>>(faMatchQuery, query);
    return {
      fixedAssetMatches: await read(fyo, 'get_fixed_asset_match_candidates', {
        asOf: q.asOf,
        ...(q.account ? { account: q.account } : {}),
      }),
    };
  },

  // #45: a party's statement and ageing, and the overdue list.
  async 'party-statement'(fyo, query) {
    const q = parse<InferShape<typeof statementQuery.shape>>(
      statementQuery,
      query
    );
    period(q.from, q.to);
    return {
      partyStatement: await read(
        fyo,
        'get_party_statement',
        defined({
          party: q.party,
          fromDate: q.from,
          toDate: q.to,
          side: q.side,
          format: q.format,
        })
      ),
    };
  },

  // Issue 236 round 3: the Collections page and one customer's page.
  // A viewer reads neither phone nor email (lead, REVISE v46 S2-1): as the
  // contacts, statement and print views it may not open.
  async collections(fyo, query, _params, _cred, _body, who) {
    const q = parse<InferShape<typeof collectionsQuery.shape>>(
      collectionsQuery,
      query,
      ['horizonDays', 'limit']
    );
    const chase = (await read(
      fyo,
      'get_chase_list',
      defined({ asOf: q.asOf, horizonDays: q.horizonDays, limit: q.limit })
    )) as {
      list: { party: string }[];
      apart: Record<string, { items: { party: string }[] }>;
      stretch: { warnings: { party: string }[] };
    };
    const parties = [
      ...chase.list,
      ...Object.values(chase.apart).flatMap((a) => a.items),
      ...chase.stretch.warnings,
    ].map((x) => x.party);
    const viewer = who?.kind === 'viewer';
    return {
      collections: chase,
      contacts: viewer ? {} : await contactsOf(fyo, parties),
    };
  },

  async 'collections-party'(fyo, query, _params, _cred, _body, who) {
    const q = parse<InferShape<typeof collectionsPartyQuery.shape>>(
      collectionsPartyQuery,
      query
    );
    return {
      behaviour: await read(fyo, 'get_payment_behaviour', {
        asOf: q.asOf,
        party: q.party,
      }),
      contact:
        who?.kind === 'viewer'
          ? null
          : (await contactsOf(fyo, [q.party]))[q.party] ?? null,
    };
  },

  async overdue(fyo, query) {
    const q = parse<InferShape<typeof overdueQuery.shape>>(
      overdueQuery,
      query,
      ['minDaysOverdue']
    );
    return {
      overdue: await read(
        fyo,
        'list_overdue',
        defined({
          asOf: q.asOf,
          minDaysOverdue: q.minDaysOverdue,
          side: q.side,
        })
      ),
    };
  },

  // #18: the stock reads, as their tools give them.
  async 'stock-ledger'(fyo, query) {
    const q = parse<InferShape<typeof stockLedgerQuery.shape>>(
      stockLedgerQuery,
      query
    );
    return { stockLedger: await read(fyo, 'get_stock_ledger', defined(q)) };
  },

  async 'stock-balance'(fyo, query) {
    const q = parse<InferShape<typeof stockBalanceQuery.shape>>(
      stockBalanceQuery,
      query
    );
    return { stockBalance: await read(fyo, 'get_stock_balance', defined(q)) };
  },

  async tills(fyo, query, _params, cred) {
    parse(noQuery, query);
    // #73 (lead r128): who is signed in, as /api/session says it.
    // read-80 note 8 (lead r155): the approver by name, as for the batch
    // link below, so a credential kind added later is not taken for one.
    const signedIn: TillSignedInView =
      cred.kind === 'approver'
        ? { role: 'approver' }
        : {
            role: 'cashier',
            cashier: { id: cred.cashier.id, fullName: cred.cashier.fullName },
          };
    return {
      ...(await serializedRead(() =>
        tillsView(
          fyo,
          cred.kind === 'approver',
          cred.kind === 'cashier' ? cred.cashier.id : undefined
        )
      )),
      signedIn,
    };
  },

  async 'till-sessions'(fyo, query, _params, cred) {
    const q = parse<InferShape<typeof tillSessionsQuery.shape>>(
      tillSessionsQuery,
      query
    );
    // #65 P2: a cashier sees their own sessions only.
    return serializedRead(() =>
      tillSessionsView(fyo, {
        ...q,
        ...(cred.kind === 'cashier' ? { cashierLogin: cred.cashier.id } : {}),
      })
    );
  },

  async 'till-session'(fyo, query, params, cred) {
    parse(noQuery, query);
    return serializedRead(async () => {
      await assertSessionVisible(fyo, cred, params.name ?? '');
      return tillSessionView(fyo, params.name ?? '');
    });
  },

  async 'till-items'(fyo, query) {
    const q = parse<InferShape<typeof tillItemsQuery.shape>>(
      tillItemsQuery,
      query
    );
    return serializedRead(() => tillItemsView(fyo, q));
  },

  async 'till-return-source'(fyo, query, _params, cred) {
    const q = parse<InferShape<typeof tillReturnQuery.shape>>(
      tillReturnQuery,
      query
    );
    return serializedRead(async () => {
      // #65 P2 (verifier-2 r93, lead r122b): a cashier reads a return's
      // source only for their own session (an unknown one: 404), and only
      // a posted, uncancelled till sale (cashierReturnSource); anything
      // else answers as an unknown name, so a sign-in for the till can't
      // read drafts or the company's other invoices by counting names.
      if (cred.kind === 'cashier') {
        const login = await sessionLogin(fyo, q.session);
        if (login === undefined)
          throw new AgentToolError(
            'NOT_FOUND',
            `Till session "${q.session}" does not exist`,
            { field: 'session' }
          );
        await assertSessionVisible(fyo, cred, q.session);
        if (
          (await cashierReturnSource(fyo, cred.cashier.id, q.invoice)) !==
          'posted'
        )
          throw new AgentToolError(
            'NOT_FOUND',
            `Sales invoice "${q.invoice}" does not exist`,
            { field: 'invoice' }
          );
      }
      return tillReturnSourceView(fyo, q);
    });
  },

  async 'stock-value-tie'(fyo, query) {
    const q = parse<InferShape<typeof stockTieQuery.shape>>(
      stockTieQuery,
      query
    );
    return {
      stockValueTie: await read(fyo, 'get_stock_value_tie', defined(q)),
    };
  },

  async batch(fyo, query) {
    const q = parse<InferShape<typeof batchQuery.shape>>(batchQuery, query);
    return { batch: await read(fyo, 'where_is_batch', defined(q)) };
  },

  async serial(fyo, query) {
    const q = parse<InferShape<typeof serialQuery.shape>>(serialQuery, query);
    return { serial: await read(fyo, 'where_is_serial', defined(q)) };
  },

  async 'item-batches'(fyo, query) {
    const q = parse<InferShape<typeof itemTraceQuery.shape>>(
      itemTraceQuery,
      query
    );
    return { itemBatches: await read(fyo, 'batches_of', defined(q)) };
  },

  async 'group-account-references'(fyo, query) {
    parse(noQuery, query);
    return {
      groupAccountReferences: await read(
        fyo,
        'list_group_account_references',
        {}
      ),
    };
  },

  async 'received-not-billed'(fyo, query) {
    const q = parse<InferShape<typeof rnbQuery.shape>>(rnbQuery, query);
    return {
      receivedNotBilled: await read(fyo, 'get_received_not_billed', q),
    };
  },

  async 'item-serials'(fyo, query) {
    const q = parse<InferShape<typeof itemTraceQuery.shape>>(
      itemTraceQuery,
      query
    );
    return { itemSerials: await read(fyo, 'serials_of', defined(q)) };
  },

  async allocations(fyo, query) {
    const q = parse<InferShape<typeof faQuery.shape>>(faQuery, query);
    return {
      allocations: await read(fyo, 'get_allocation_schedules', {
        asOf: q.asOf,
      }),
    };
  },

  async document(fyo, query, params, _cred, _body, who) {
    // #69: asOf dates daysOverdue (default today).
    const q = parse<InferShape<typeof documentQuery.shape>>(
      documentQuery,
      query
    );
    const schemaName = params.schemaName ?? '';
    // #53 (lead r109): an order too (its confirm approvals).
    const viewable = [...POSTABLE_SCHEMAS, SALES_ORDER, PURCHASE_ORDER];
    if (!(viewable as readonly string[]).includes(schemaName)) {
      throw validationError([
        {
          field: 'schemaName',
          message: `must be one of ${viewable.join(', ')}`,
        },
      ]);
    }
    const name = params.name ?? '';
    return serialized(() =>
      documentView(fyo, schemaName, name, q.asOf, who ?? null)
    );
  },

  async einvoices(fyo, query) {
    const q = parse<InferShape<typeof einvoicesQuery.shape>>(
      einvoicesQuery,
      query,
      ['limit']
    );
    if (q.from && q.to) period(q.from, q.to);
    return {
      einvoices: await read(
        fyo,
        'get_einvoice_status',
        defined({
          invoice: q.invoice,
          state: q.state,
          from: q.from,
          to: q.to,
          limit: q.limit,
        })
      ),
    };
  },

  async 'vat-invoices'(fyo, query) {
    const q = parse<InferShape<typeof vatQuery.shape>>(vatQuery, query);
    period(q.from, q.to);
    return {
      vatInvoices: await read(fyo, 'get_vat_invoice_list', {
        kind: q.kind,
        fromDate: q.from,
        toDate: q.to,
      }),
    };
  },

  // #109 (lead r182 addendum): the tools' answers as they are; a refusal is
  // the tool's envelope, details.reason with it.
  async 'vat-return'(fyo, query) {
    const q = parse<InferShape<typeof vatReturnQuery.shape>>(
      vatReturnQuery,
      query
    );
    const vatReturn = await read(fyo, 'get_vat_return', defined(q));
    // Issue 381: only with a bill that has a car over the limit.
    const cars = await carLimitPage(fyo, q.period, vatReturn as never);
    // Issue 403: once the period has ended, whether this return is recorded as
    // filed, by the return just worked out.
    const filed = await vatFiledPage(
      fyo,
      q.period,
      Object.keys(defined(q)).length === 1 ? (vatReturn as never) : undefined
    );
    return {
      vatReturn,
      ...(cars ? { carLimitPage: cars } : {}),
      ...(filed.ended ? { vatFiledPage: filed } : {}),
      // Issue 419: the owner gave accounts their numbers, and can take them back.
      ...((await stillGiven(fyo)).length ? { vatNumbersGiven: true } : {}),
    };
  },

  // Issue 403: what was filed, and what the form for it needs to ask.
  async 'vat-filed'(fyo, query) {
    const q = parse<InferShape<typeof vatFiledQuery.shape>>(
      vatFiledQuery,
      query
    );
    return { vatFiled: await vatFiledPage(fyo, q.period) };
  },

  // Issue 403: the tool's answer as it is.
  async customs(fyo, query) {
    const q = parse<InferShape<typeof customsQuery.shape>>(customsQuery, query);
    return {
      customs: await read(fyo, 'list_customs_declarations', defined(q)),
    };
  },

  // Issue 287: the tool's answer as it is; csv for the page's download.
  // Issue 321: the sales side beside it, on the same page and in one file.
  async 'purchase-vat'(fyo, query) {
    const q = parse<InferShape<typeof purchaseVatQuery.shape>>(
      purchaseVatQuery,
      query
    );
    const purchaseVat = await read(fyo, 'get_purchase_vat_check', defined(q));
    const salesVat = await read(fyo, 'get_sales_vat_check', defined(q));
    if (q.format !== 'csv') return { purchaseVat, salesVat };
    const [bills, sales] = [purchaseVat, salesVat] as {
      rowCount: number;
      csv: string;
    }[];
    return {
      purchaseVat: {
        rowCount: bills.rowCount + sales.rowCount,
        csv: `${bills.csv}${sales.csv}`,
      },
    };
  },

  // #120 SG7: the tool's answer as it is; a refusal is the tool's envelope,
  // details.reason with it (e.g. GST_F5_NOT_SINGAPORE). Issue 120,
  // InvoiceNow slice 1 (its screen): `invoiceNow` beside it, the readiness
  // for the same period, only when gstF5InvoiceNow gives one.
  // Measured on a quarter of 500 posted documents (250 sales, 250
  // purchases, each with a lack), 2026-12-13: get_gst_f5_return about 1.5
  // to 2.0 s; check_invoicenow_readiness 0.5 s cold, then about 0.15 s;
  // this view about 2.0 to 2.1 s; the payload about 68 KB, of which
  // invoiceNow about 60 KB for its 200 listed documents. The check adds
  // about 0.15 s once warm (under a tenth) and 0.5 s on the first, cold
  // call, so it loads with the page, not after the boxes.
  async 'gst-f5'(fyo, query) {
    const q = parse<InferShape<typeof gstF5Query.shape>>(gstF5Query, query);
    const gstF5Return = await read(fyo, 'get_gst_f5_return', defined(q));
    const invoiceNow = await gstF5InvoiceNow(fyo, gstF5Return);
    return { gstF5Return, ...(invoiceNow ? { invoiceNow } : {}) };
  },

  // #235 round 4 (task vn12): how often the company files VAT (Vietnam) or
  // GST (Singapore), as the owner saved it, for the card under the return
  // and the period the page opens on (Product/UX r4 S3-1); a viewer reads
  // it too. `fyEndMonth`: the year end GST periods line up with.
  async 'tax-filing'(fyo) {
    const choice = filingChoiceOf(fyo);
    const saved = await savedFiling(fyo);
    const fy = choice === 'gstPeriod' ? await statedFiscalYear(fyo) : null;
    return {
      taxFiling: {
        choice,
        ...saved,
        fyEndMonth: fy ? Number(fy.end.slice(5, 7)) : null,
        today: await companyToday(fyo),
      },
    };
  },

  // #120 task inf0 (lic): the owner's page to confirm older invoices' UEN,
  // one party at a time, both sides. The write stays the owner's
  // POST /api/approvals/settings (invoiceNowLegacyIdentity).
  async 'invoicenow-older-identity'(fyo, query) {
    const q = parse<InferShape<typeof olderIdentityQuery.shape>>(
      olderIdentityQuery,
      query
    );
    return {
      olderIdentity: await serialized(() => olderIdentityOf(fyo, q.party)),
    };
  },

  // task gn1 (#120): the owner's page to correct or remove a party's GST
  // registration number. The write stays the owner's
  // POST /api/approvals/settings (partyGstRegistrationCorrection).
  async 'party-gst-correction'(fyo, query) {
    const q = parse<InferShape<typeof olderIdentityQuery.shape>>(
      olderIdentityQuery,
      query
    );
    return {
      partyGstCorrection: await serialized(() =>
        partyGstCorrectionOf(fyo, q.party)
      ),
    };
  },

  // r183: the input is the JSON body (POST); get_pit_return checks it.
  async 'pit-return'(fyo, _query, _params, _cred, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw validationError([
        {
          field: 'body',
          message: 'must be a JSON object {period, runs, pitAccount?}',
        },
      ]);
    const b = body as Record<string, unknown>;
    return {
      pitReturn: await read(
        fyo,
        'get_pit_return',
        defined({ period: b.period, runs: b.runs, pitAccount: b.pitAccount })
      ),
    };
  },

  // #109 part 4 (task 109q): JSON bodies, as pit-return; the tools check
  // them.
  async 'pit-finalisation'(fyo, _query, _params, _cred, body) {
    const b = bodyObject(body, '{year, runs, filedQuarters?, pitAccount?}');
    return {
      pitFinalisation: await read(
        fyo,
        'get_pit_finalisation',
        defined({
          year: b.year,
          runs: b.runs,
          filedQuarters: b.filedQuarters,
          pitAccount: b.pitAccount,
        })
      ),
    };
  },

  async 'fct-return'(fyo, _query, _params, _cred, body) {
    const b = bodyObject(
      body,
      '{period, contractors, payment?, vatAccount?, citAccount?}'
    );
    return {
      fctReturn: await read(
        fyo,
        'get_fct_return',
        defined({
          period: b.period,
          contractors: b.contractors,
          payment: b.payment,
          vatAccount: b.vatAccount,
          citAccount: b.citAccount,
        })
      ),
    };
  },

  // #111 (task vn11): the Foreign contractor tax page. A viewer gets the
  // marked contractors and their terms, as on the VAT return page; the
  // other suppliers are the owner's and an approver's.
  async 'foreign-contractors'(fyo, _query, _params, _cred, _body, who) {
    return {
      foreignContractors: await serialized(() =>
        foreignContractorsView(fyo, who?.kind === 'viewer')
      ),
    };
  },

  // Issue 382: a contractor's bills and which of their lines are goods; not
  // in VIEWER_VIEWS.
  async 'contractor-goods'(fyo, query) {
    const q = parse<InferShape<typeof contractorGoodsQuery.shape>>(
      contractorGoodsQuery,
      query
    );
    return {
      contractorGoods: await serialized(() => goodsBillsView(fyo, q.party)),
    };
  },

  // #111 (task vn11): the Related parties page; not in VIEWER_VIEWS.
  async 'related-parties'(fyo) {
    return {
      relatedParties: await serialized(() => relatedPartiesView(fyo)),
    };
  },

  // #111 (task vn11): the year's transactions with them, for Appendix I;
  // not in VIEWER_VIEWS either.
  async 'related-party-year'(fyo, query) {
    const q = parse<InferShape<typeof relatedYearQuery.shape>>(
      relatedYearQuery,
      query
    );
    if (!/^\d{4}$/.test(q.year))
      throw validationError([{ field: 'year', message: 'must be YYYY' }]);
    return {
      relatedPartyYear: await read(fyo, 'get_related_party_transactions', {
        year: Number(q.year),
      }),
    };
  },

  // #111 (task vn11): the VND rates page; not in VIEWER_VIEWS.
  async 'vnd-rates'(fyo, query) {
    const q = parse<InferShape<typeof closeQuery.shape>>(closeQuery, query);
    period(q.from, q.to);
    return {
      vndRates: await serialized(() => vndRatesView(fyo, q.from, q.to)),
    };
  },

  async 'cit-quarters'(fyo, query) {
    const q = parse<InferShape<typeof citQuartersQuery.shape>>(
      citQuartersQuery,
      query
    );
    if (!/^\d{4}$/.test(q.year))
      throw validationError([{ field: 'year', message: 'must be YYYY' }]);
    return {
      citQuarters: await read(
        fyo,
        'get_cit_quarters',
        defined({
          ...q,
          year: Number(q.year),
          fctPayments: listParam(q.fctPayments),
        })
      ),
    };
  },

  async 'cit-return'(fyo, query) {
    const q = parse<InferShape<typeof citReturnQuery.shape>>(
      citReturnQuery,
      query
    );
    // #130 (task set2): parse drops an empty value; a choice named empty
    // in the address (a list, or the rate) is kept as "none for this view",
    // over the owner's saved one.
    for (const k of [
      'rate',
      'nonDeductibleAccounts',
      'interestAccounts',
      'interestIncomeAccounts',
    ] as const)
      if (query[k] === '') q[k] = '';
    if (!/^\d{4}$/.test(q.year))
      throw validationError([{ field: 'year', message: 'must be YYYY' }]);
    // #130 (task set2): a list absent is the owner's saved one; present
    // but empty (`nonDeductibleAccounts=`) is "none" for this view.
    const codes = (v?: string) =>
      v
        ?.split(',')
        .map((a) => a.trim())
        .filter(Boolean);
    const accounts = codes(q.nonDeductibleAccounts);
    return {
      citReturn: await read(
        fyo,
        'get_cit_return',
        defined({
          ...q,
          year: Number(q.year),
          nonDeductibleAccounts: accounts,
          interestAccounts: codes(q.interestAccounts),
          interestIncomeAccounts: codes(q.interestIncomeAccounts),
          fctPayments: listParam(q.fctPayments),
        })
      ),
    };
  },

  // #130 (task set2): the CIT return's saved choices for a year, so the
  // page fills its form with them (a viewer reads it too).
  async 'cit-return-choices'(fyo, query) {
    const q = parse<InferShape<typeof citReturnChoicesQuery.shape>>(
      citReturnChoicesQuery,
      query
    );
    if (!/^\d{4}$/.test(q.year))
      throw validationError([{ field: 'year', message: 'must be YYYY' }]);
    const cooperativeRevenueMethodAttested =
      (await organizationTypeOn(fyo, `${q.year}-12-31`)) === 'cooperative' &&
      (await savedCoopRevenueChoice(fyo, Number(q.year)))?.eligible === true;
    return {
      citReturnChoices: await savedCitReturnChoices(fyo, q.year),
      cooperativeRevenueMethodAttested,
    };
  },

  async 'gst-register'(fyo, query) {
    const q = parse<InferShape<typeof gstRegisterQuery.shape>>(
      gstRegisterQuery,
      query
    );
    period(q.from, q.to);
    return {
      gstRegister: await read(
        fyo,
        'get_gst_register',
        defined({
          kind: q.kind,
          fromDate: q.from,
          toDate: q.to,
          format: q.format,
        })
      ),
    };
  },

  async 'sales-tax'(fyo, query) {
    const q = parse<InferShape<typeof salesTaxQuery.shape>>(
      salesTaxQuery,
      query
    );
    period(q.from, q.to);
    return {
      salesTax: await read(
        fyo,
        'get_sales_tax_liability',
        defined({
          fromDate: q.from,
          toDate: q.to,
          format: q.format,
          table: q.table,
        })
      ),
    };
  },

  // #103 round 4 (task 103p). Lead's condition (PLAN): nothing per person.
  // The agencies' accounts are payroll liability accounts; deposits keep
  // only their date and amount (no voucher, so no memo, reference or party
  // can come through a viewer's read).
  async 'payroll-liabilities'(fyo, query) {
    const q = parse<InferShape<typeof payrollLiabilitiesQuery.shape>>(
      payrollLiabilitiesQuery,
      query
    );
    const out = (await read(fyo, 'get_payroll_liabilities', q)) as {
      agencies: { deposits: { date: string; amount: string }[] }[];
    };
    return {
      payrollLiabilities: {
        ...out,
        agencies: out.agencies.map((a) => ({
          ...a,
          deposits: a.deposits.map((d) => ({ date: d.date, amount: d.amount })),
        })),
      },
    };
  },

  async 'deposit-schedule'(fyo, query) {
    const q = parse<InferShape<typeof depositScheduleQuery.shape>>(
      depositScheduleQuery,
      query
    );
    return {
      depositSchedule: await read(
        fyo,
        'get_deposit_schedule',
        defined({
          year: Number(q.year),
          quarter: q.quarter ? Number(q.quarter) : undefined,
          stated: q.stated,
          asOf: q.asOf,
        })
      ),
    };
  },

  async 'form-941'(fyo, query) {
    const q = parse<InferShape<typeof form941Query.shape>>(form941Query, query);
    return {
      form941: await read(
        fyo,
        'get_form_941',
        defined({
          year: Number(q.year),
          quarter: Number(q.quarter),
          stated: q.stated,
          asOf: q.asOf,
        })
      ),
    };
  },

  // #103 (core r104): the year's Form 940, as get_form_940 gives it.
  async 'form-940'(fyo, query) {
    const q = parse<InferShape<typeof form940Query.shape>>(form940Query, query);
    return {
      form940: await read(
        fyo,
        'get_form_940',
        defined({ year: Number(q.year), asOf: q.asOf })
      ),
    };
  },

  // #103 (core r104). Lead's condition for these previews (103p PLAN):
  // nothing per person. The W-3's totals, their ties and the count of
  // W-2s; each W-2 by code stays with the agent tool (get_w2_totals).
  async 'w2-totals'(fyo, query) {
    const q = parse<InferShape<typeof w2TotalsQuery.shape>>(
      w2TotalsQuery,
      query
    );
    const out = (await read(fyo, 'get_w2_totals', {
      year: Number(q.year),
    })) as Record<string, unknown> & { ties: { tie: string }[] };
    const w2Totals = Object.fromEntries(
      Object.entries(out).filter(([k]) => k !== 'employees')
    );
    return {
      w2Totals: {
        ...w2Totals,
        ties: out.ties.filter((t) => !t.tie.startsWith('w2_box_')),
      },
    };
  },

  async 'form-990-summary'(fyo, query) {
    const stated = Object.entries(query)
      .filter(([k]) => /^stated\.\d{4}$/.test(k))
      .map(([k, v]) => ({
        fiscalYear: k.slice('stated.'.length),
        amount: v,
        source: 'stated on the page',
      }));
    const rest = Object.fromEntries(
      Object.entries(query).filter(([k]) => !k.startsWith('stated.'))
    );
    const q = parse<InferShape<typeof form990Query.shape>>(form990Query, rest);
    return {
      form990: await read(
        fyo,
        'get_form_990_summary',
        defined({
          fiscalYear: q.fiscalYear,
          firstTaxYear: q.firstTaxYear,
          firstTaxYearShort:
            q.firstTaxYearShort === undefined
              ? undefined
              : q.firstTaxYearShort === 'true',
          format: q.format,
          statedGrossReceipts: stated.length ? stated : undefined,
          duesOnLine1b: q.duesOnLine1b?.split(','),
        })
      ),
    };
  },

  async 'form-990pf-excise-tax'(fyo, query) {
    const q = parse<InferShape<typeof form990pfExciseQuery.shape>>(
      form990pfExciseQuery,
      query
    );
    return {
      exciseTax: await read(fyo, 'get_form_990pf_excise_tax', {
        fiscalYear: q.fiscalYear,
      }),
    };
  },

  async 'form-1120h-preview'(fyo, query) {
    const q = parse<InferShape<typeof form1120hQuery.shape>>(
      form1120hQuery,
      query
    );
    return {
      form1120h: await read(fyo, 'get_form_1120h_preview', {
        fiscalYear: q.fiscalYear,
      }),
    };
  },

  async 'form-990pf-distribution'(fyo, query) {
    const q = parse<InferShape<typeof form990pfDistributionQuery.shape>>(
      form990pfDistributionQuery,
      query
    );
    return {
      distribution: await read(fyo, 'get_form_990pf_distribution', {
        fiscalYear: q.fiscalYear,
      }),
    };
  },

  async 'form-990pf-summary'(fyo, query) {
    const q = parse<InferShape<typeof form990pfSummaryQuery.shape>>(
      form990pfSummaryQuery,
      query
    );
    return {
      summary: await read(fyo, 'get_form_990pf_summary', {
        fiscalYear: q.fiscalYear,
        ...(q.format ? { format: q.format } : {}),
      }),
    };
  },

  // #105-2c (plan-105 §2, Product/UX words-105-2c): the grants, or one
  // grant by `name`. A viewer's "none yet" has no "comes to you to
  // approve" (S4-6).
  async grants(fyo, query, _params, _cred, _body, who) {
    const q = parse<InferShape<typeof grantsQuery.shape>>(grantsQuery, query);
    // #105-7 (g105 S4): a viewer's own words for a rejected commitment.
    const viewer = who?.kind === 'viewer';
    if (q.name) {
      const grant = (
        await invokeAgentTool(fyo, 'get_grant', { name: q.name })
      ).result as Parameters<typeof forViewer>[0];
      return { grant: (viewer ? forViewer(grant) : grant) as Payload };
    }
    const grants = await read(fyo, 'get_grants', {
      ...(q.fiscalYear ? { fiscalYear: q.fiscalYear } : {}),
    });
    if (viewer) {
      if (!(grants.grants as unknown[]).length)
        grants.headline = noGrantsWords(true);
      grants.grants = (
        grants.grants as Parameters<typeof forViewer>[0][]
      ).map(forViewer);
    }
    return { grants };
  },

  async 'investment-values'(fyo, query) {
    const q = parse<InferShape<typeof investmentValuesQuery.shape>>(
      investmentValuesQuery,
      query
    );
    return {
      investmentValues: await read(fyo, 'get_investment_values', {
        fiscalYear: q.fiscalYear,
      }),
    };
  },

  async 'schedule-c-summary'(fyo, query) {
    const q = parse<InferShape<typeof scheduleCQuery.shape>>(
      scheduleCQuery,
      query
    );
    return {
      scheduleC: await read(
        fyo,
        'get_schedule_c_summary',
        defined({ year: q.year, format: q.format })
      ),
    };
  },

  /** #177 (task us3): read as get_schedule_se_preview. */
  async 'schedule-se-preview'(fyo, query) {
    const q = parse<InferShape<typeof scheduleSeQuery.shape>>(
      scheduleSeQuery,
      query
    );
    return {
      scheduleSe: await read(
        fyo,
        'get_schedule_se_preview',
        defined({ year: q.year, asOf: q.asOf })
      ),
    };
  },

  /** #102 part 2 (core2 r139e, lead): read as get_form_1120_summary. */
  async 'form-1120-summary'(fyo, query) {
    const q = parse<InferShape<typeof form1120Query.shape>>(
      form1120Query,
      query
    );
    return {
      form1120: await read(
        fyo,
        'get_form_1120_summary',
        defined({
          taxYear: q.taxYear,
          format: q.format,
          taxDepreciation: q.taxDepreciation,
        })
      ),
    };
  },

  /** #101 part 2 (tools r154, lead): read as get_form_1120s_summary. */
  async 'form-1120s-summary'(fyo, query) {
    const q = parse<InferShape<typeof form1120Query.shape>>(
      form1120Query,
      query
    );
    return {
      form1120s: await read(
        fyo,
        'get_form_1120s_summary',
        // tools r157: the tax depreciation, as Form 1120's.
        defined({
          taxYear: q.taxYear,
          format: q.format,
          taxDepreciation: q.taxDepreciation,
        })
      ),
    };
  },

  /**
   * #100 P5 (tools r170, lead; for ui r162): read as get_form_1065_summary,
   * as the Form 1120-S's view (r154d). The tool takes no tax depreciation.
   */
  async 'form-1065-summary'(fyo, query) {
    const q = parse<InferShape<typeof form1120Query.shape>>(
      form1120Query,
      query
    );
    return {
      form1065: await read(
        fyo,
        'get_form_1065_summary',
        defined({ taxYear: q.taxYear, format: q.format })
      ),
    };
  },

  async '1099-totals'(fyo, query) {
    const q = parse<Record<string, string | undefined>>(form1099Query, query);
    const thresholds = Object.fromEntries(
      BOX_KEYS.filter((k) => q[`t.${k}`] !== undefined).map((k) => [
        k,
        q[`t.${k}`],
      ])
    );
    return {
      form1099: await read(
        fyo,
        'get_1099_totals',
        defined({
          year: Number(q.year),
          format: q.format,
          thresholds: Object.keys(thresholds).length ? thresholds : undefined,
        })
      ),
    };
  },

  async donors(fyo, query) {
    const q = parse<InferShape<typeof donorsQuery.shape>>(donorsQuery, query);
    return {
      donors: await read(
        fyo,
        'get_donor_contributions',
        defined({ year: Number(q.year), party: q.party, format: q.format })
      ),
    };
  },

  async 'donor-check'(fyo, query) {
    const q = parse<InferShape<typeof donorCheckQuery.shape>>(
      donorCheckQuery,
      query
    );
    return {
      donorCheck: await read(fyo, 'get_donor_acknowledgment_check', {
        year: Number(q.year),
      }),
    };
  },

  async 'donor-restrictions'(fyo, query) {
    const q = parse<InferShape<typeof donorRestrictionsQuery.shape>>(
      donorRestrictionsQuery,
      query
    );
    // The answer is V.DonorRestrictionsViewAnswer (the tool's, pinned above).
    return {
      donorRestrictions: await read(
        fyo,
        'list_donor_restrictions',
        defined({ asOf: q.asOf, status: q.status })
      ),
    };
  },

  async 'reserve-components'(fyo, query) {
    const q = parse<InferShape<typeof reserveComponentsQuery.shape>>(
      reserveComponentsQuery,
      query
    );
    // The answer is V.ReserveComponentsViewAnswer (the tool's, pinned above).
    return {
      reserveComponents: await read(fyo, 'list_reserve_components', {
        fromDate: q.from,
        toDate: q.to,
      }),
    };
  },

  // core r138 (#104 P6): an association's funds (V.FundsAnswer).
  async funds(fyo, query) {
    parse(s.object({}), query);
    return await read(fyo, 'list_funds', {});
  },

  // core r138 (#104 P6): its units and their owners
  // (V.PropertyUnitsViewAnswer). Not /api/view/units: those are units of
  // measure.
  async 'property-units'(fyo, query) {
    const q = parse<InferShape<typeof propertyUnitsQuery.shape>>(
      propertyUnitsQuery,
      query
    );
    return {
      propertyUnits: await read(
        fyo,
        'list_property_units',
        defined({
          date: q.date,
          includeDisabled:
            q.includeDisabled === undefined
              ? undefined
              : q.includeDisabled === 'true',
        })
      ),
    };
  },

  // task k113 (issue 113 C7): a cooperative's business with members
  // against business with others (V.MemberBusinessAnswer).
  async 'member-business'(fyo, query) {
    const q = parse<InferShape<typeof memberBusinessQuery.shape>>(
      memberBusinessQuery,
      query
    );
    period(q.from, q.to);
    return {
      memberBusiness: await read(fyo, 'get_member_business', {
        fromDate: q.from,
        toDate: q.to,
      }),
    };
  },

  // task d113 (issue 113 C7 part 2): a cooperative's income distribution
  // for a fiscal year, its entries and whether each is still right
  // (V.IncomeDistributionAnswer). Read only: drafting is the agent's.
  async 'income-distribution'(fyo, query) {
    const q = parse<InferShape<typeof incomeDistributionQuery.shape>>(
      incomeDistributionQuery,
      query
    );
    return {
      incomeDistribution: await incomeDistributionPage(fyo, q.year),
    };
  },

  // task k113 (issue 113 C7, Product/UX S2-1): a cooperative's members
  // register, each member's capital and share (V.CoopMembersViewAnswer).
  // Not /api/view/members: a cooperative's, as get_members is.
  async 'coop-members'(fyo, query) {
    const q = parse<InferShape<typeof coopMembersQuery.shape>>(
      coopMembersQuery,
      query
    );
    return {
      coopMembers: await read(fyo, 'get_members', defined({ asOf: q.asOf })),
      // Issue 265: the same record the Income distribution page keeps.
      agreements: await memberAgreementsView(fyo),
    };
  },

  // core r138 (#104 P6): a unit's ledger (V.UnitLedgerViewAnswer).
  async 'unit-ledger'(fyo, query) {
    const q = parse<InferShape<typeof unitLedgerQuery.shape>>(
      unitLedgerQuery,
      query
    );
    return { unitLedger: await read(fyo, 'get_unit_ledger', { unit: q.unit }) };
  },

  // task u104 (#104 P6): its assessment schedules, with their runs
  // (V.AssessmentSchedulesViewAnswer). Read only: drafting is the agent's.
  async 'assessment-schedules'(fyo, query) {
    const q = parse<InferShape<typeof hoaAsOfQuery.shape>>(
      hoaAsOfQuery,
      query
    );
    return {
      assessmentSchedules: await read(
        fyo,
        'list_assessment_schedules',
        defined({ asOf: q.asOf })
      ),
    };
  },

  // task u104 (#104 P6, d104's follow-up): its delinquent units
  // (V.DelinquentUnitsViewAnswer).
  async 'delinquent-units'(fyo, query) {
    const q = parse<InferShape<typeof hoaAsOfQuery.shape>>(
      hoaAsOfQuery,
      query
    );
    return {
      delinquentUnits: await read(fyo, 'list_delinquent_units', {
        asOf: q.asOf ?? today(fyo),
      }),
    };
  },

  async 'gstr-1'(fyo, query) {
    const q = parse<InferShape<typeof gstr1Query.shape>>(gstr1Query, query);
    period(q.from, q.to);
    return {
      gstr1: await read(
        fyo,
        'get_gstr1',
        defined({
          fromDate: q.from,
          toDate: q.to,
          format: q.format,
          table: q.table,
        })
      ),
    };
  },

  async bank(fyo, query) {
    parse(noQuery, query);
    const accounts = await serialized(() => bankAccounts(fyo));
    const out = [];
    for (const a of accounts) {
      // Tool calls run one at a time on their own; never inside serialized().
      const reconciliation = a.latestStatement
        ? await read(fyo, 'get_bank_reconciliation', {
            statement: a.latestStatement.name,
          })
        : null;
      out.push({
        account: a.account,
        currency: a.currency,
        foreign: a.foreign,
        ledgerBalance: a.ledgerBalance,
        baseLedgerBalance: a.baseLedgerBalance,
        latestStatement:
          a.latestStatement && reconciliation
            ? {
                name: a.latestStatement.name,
                date: reconciliation.date,
                closingBalance: reconciliation.statementBalance,
                ledgerBalance: reconciliation.ledgerBalance,
                difference: reconciliation.difference,
                reconciled: reconciliation.reconciled,
              }
            : null,
        unreconciledLines: a.unreconciledLines,
      });
    }
    return { count: out.length, accounts: out };
  },

  async 'bank-lines'(fyo, query) {
    const q = parse<InferShape<typeof linesQuery.shape>>(linesQuery, query, [
      'limit',
    ]);
    if (q.from && q.to) period(q.from, q.to);
    return serialized(() => bankLines(fyo, q));
  },

  // #74 (agent r203c, the lead's decisions on ui-dev's request): the card
  // methods (Bank-type, not the setup's Bank or Transfer), and for one of
  // them (`method`, or the only one on clearing) get_card_clearing's
  // answer. Read as bank-lines is read (VIEWER_VIEWS).
  // agent r204 (ui r157's server notes): each method says whether card
  // clearing is on for it (its account is the clearing account the owner's
  // switch recorded for it, the latest SettingChanged with cardClearing)
  // and, when it can't be read, why in words; one such method no longer
  // fails the view.
  async 'card-clearing'(fyo, query) {
    const q = parse<InferShape<typeof cardClearingQuery.shape>>(
      cardClearingQuery,
      query
    );
    const switched = new Map<string, string>();
    // task set3 P3b (Product/UX P3a, card clearing): where the switch put
    // each method's fees, from the same record.
    const feesOf = new Map<string, string>();
    for (const r of (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['after', 'created'],
      filters: { kind: 'SettingChanged' },
      orderBy: 'created',
      order: 'asc',
    })) as { after: unknown }[]) {
      let after: Record<string, unknown> | null = null;
      try {
        after = JSON.parse(String(r.after ?? 'null')) as Record<string, unknown> | null;
      } catch {
        after = null;
      }
      const c = after?.cardClearing as
        | { method?: unknown; clearingAccount?: unknown; feeAccount?: unknown }
        | undefined;
      if (c && typeof c.method === 'string' && typeof c.clearingAccount === 'string') {
        switched.set(c.method, c.clearingAccount);
        if (typeof c.feeAccount === 'string') feesOf.set(c.method, c.feeAccount);
      }
    }
    // task set3 P3b (Product/UX P3a CC4): whether a method has takings
    // posted, which stay where they posted when card clearing goes on.
    const posted = new Set(
      (
        (await fyo.db.getAllRaw('Payment', {
          fields: ['paymentMethod'],
          filters: { submitted: true, cancelled: false },
          groupBy: 'paymentMethod',
        })) as { paymentMethod: string | null }[]
      )
        .map((r) => r.paymentMethod)
        .filter((x): x is string => !!x)
    );
    const methods = (
      (await fyo.db.getAllRaw('PaymentMethod', {
        fields: ['name', 'type', 'account'],
        orderBy: 'name',
        order: 'asc',
      })) as { name: string; type: string; account: string | null }[]
    )
      .filter(
        (m) =>
          m.type === 'Bank' &&
          !['bank', 'transfer'].includes(m.name.trim().toLowerCase())
      )
      .map((m) => {
        const account = m.account || null;
        const clearingAccount = switched.get(m.name) ?? null;
        const onClearing = Boolean(account && clearingAccount && account === clearingAccount);
        const note = !account
          ? `"${m.name}" has no account, so nothing can be read for it. Turn card clearing on for it, or give it the account its card takings go to.`
          : onClearing
          ? null
          : clearingAccount
          ? `"${m.name}" posts to ${account}, not to its clearing account ${clearingAccount}: its card sales don't wait on clearing, so they aren't counted here.`
          : `Card clearing isn't on for "${m.name}": it posts to ${account}, so its card sales aren't counted here.`;
        return {
          name: m.name,
          account,
          onClearing,
          clearingAccount,
          feeAccount: onClearing ? feesOf.get(m.name) ?? null : null,
          posted: posted.has(m.name),
          note,
        };
      });
    if (q.method && !methods.some((m) => m.name === q.method))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `method: "${q.method}" isn't a card payment method${
          methods.length ? ` (${methods.map((m) => m.name).join(', ')})` : ''
        }.`,
        { field: 'method' }
      );
    const on = methods.filter((m) => m.onClearing);
    const method = q.method ?? (on.length === 1 ? on[0].name : undefined);
    const chosen = methods.find((m) => m.name === method);
    const clearing =
      chosen?.onClearing
        ? await read(fyo, 'get_card_clearing', {
            method: chosen.name,
            ...(q.asOf ? { asOf: q.asOf } : {}),
          })
        : null;
    return {
      methods,
      method: method ?? null,
      clearing,
      note: chosen && !chosen.onClearing ? chosen.note : null,
    };
  },

  async 'agent-actions'(fyo, query) {
    const q = parse<InferShape<typeof actionsQuery.shape>>(
      actionsQuery,
      query,
      ['limit']
    );
    const out = await read(fyo, 'list_agent_actions', {
      limit: q.limit ?? 50,
      ...(q.before ? { before: q.before } : {}),
      ...(q.referenceType ? { referenceType: q.referenceType } : {}),
      ...(q.referenceName ? { referenceName: q.referenceName } : {}),
    });
    return {
      count: out.count,
      actions: out.actions,
      nextBefore: out.nextBefore,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Ledger                                                              */
/* ------------------------------------------------------------------ */

/**
 * Posted lines of an account (a group: all its leaf accounts) in date order,
 * with the opening balance before `from`, a running balance and the closing
 * balance at `to`. Live rows only (reverted = false), as the trial balance
 * sums them, and dated the same way (the ledger date's calendar day), so the
 * closing balance equals the trial balance's closing for the same period.
 * Balances are net, debit positive.
 *
 * #72 (S2-8, lead r79): a statement figure opens this ledger, so it can
 * select rows as the statements do: by cost centre or project (as
 * reports/LedgerReport.ts, through dimensionTest: a centre takes those under
 * it; null: rows without one), without posted closing entries (the rule the
 * P&L, cash flow and equity statements use, #49), and with the opening
 * counted from the start of the fiscal year that contains `from` (D1: an
 * income or expense account's year so far, not every year before it).
 * Without them it is the trial balance's ledger, as before.
 */
async function accountLedger(
  fyo: Fyo,
  value: string,
  from: string,
  to: string,
  options: {
    dimensions?: DimensionFilter;
    excludeClosingEntries?: boolean;
    sinceFiscalYear?: boolean;
  } = {}
): Promise<LedgerView> {
  const accounts = await accountRows(fyo);
  const root = await resolveAccount(fyo, value, accounts);
  const { leaves, posting } = treeOf(root, accounts);
  const keep = await dimensionTest(fyo, options.dimensions);
  const closing = options.excludeClosingEntries
    ? await closingEntryNamesForStatements(fyo)
    : null;
  const openingFrom = options.sinceFiscalYear
    ? await fiscalYearStartOf(fyo, from)
    : null;
  const labels = await accountLabels(fyo);
  const base = companyCurrency(fyo);
  const currencies = new Set(
    leaves.map((l) => accounts.get(l)?.currency || base)
  );
  const foreignCurrency = currencies.size === 1 ? [...currencies][0] : null;
  const foreign = !!foreignCurrency && foreignCurrency !== base;

  const rows = posting.length
    ? ((await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: [
          'name',
          'date',
          'account',
          'party',
          'debit',
          'credit',
          'foreignDebit',
          'foreignCredit',
          'referenceType',
          'referenceName',
          'costCenter',
          'project',
        ],
        filters: { account: ['in', posting], reverted: false } as never,
      })) as Record<string, unknown>[])
    : [];

  const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
  // #72: a group's figures per account it posts on.
  const byAccount = new Map<
    string,
    { opening: Money; debit: Money; credit: Money }
  >();
  const sums = (account: string) => {
    let v = byAccount.get(account);
    if (!v) {
      v = { opening: fyo.pesa(0), debit: fyo.pesa(0), credit: fyo.pesa(0) };
      byAccount.set(account, v);
    }
    return v;
  };
  // core2 r132b item 1 (Product/UX r132 S3-1): an Opening Entry that
  // starts the books on `from` is the opening, as the trial balance reads
  // it (core2 r132), not a row of the period; it is named. Any other
  // Opening Entry is a line, marked as one.
  const starts = new Set(
    (await bookStartOpeningRowsOn(fyo, from)).map((o) => o.referenceName)
  );
  const openingEntries = await openingEntriesOf(fyo);
  const openedBy = new Map<string, string>();
  let opening = fyo.pesa(0);
  let foreignOpening = fyo.pesa(0);
  const inPeriod: (Record<string, unknown> & { day: string })[] = [];
  for (const r of rows) {
    const day = ledgerDateToISO(r.date) ?? '';
    if (day > to) continue;
    if (!keep({ costCenter: r.costCenter, project: r.project })) continue;
    if (
      closing &&
      r.referenceType === 'JournalEntry' &&
      closing.has(r.referenceName as string)
    )
      continue;
    const startsBooks =
      day === from &&
      r.referenceType === 'JournalEntry' &&
      starts.has(r.referenceName as string);
    if (startsBooks) openedBy.set(r.referenceName as string, day);
    if (day < from || startsBooks) {
      if (openingFrom && day < openingFrom) continue;
      const a = sums(r.account as string);
      a.opening = a.opening.add(pesa(r.debit)).sub(pesa(r.credit));
      opening = opening.add(pesa(r.debit)).sub(pesa(r.credit));
      foreignOpening = foreignOpening
        .add(pesa(r.foreignDebit))
        .sub(pesa(r.foreignCredit));
    } else {
      inPeriod.push({ ...r, day });
    }
  }
  inPeriod.sort((a, b) =>
    a.day === b.day
      ? Number(a.name) - Number(b.name)
      : a.day.localeCompare(b.day)
  );

  const remarks = await remarksOf(fyo, inPeriod);
  let balance = opening;
  let foreignBalance = foreignOpening;
  let debit = fyo.pesa(0);
  let credit = fyo.pesa(0);
  const lines = inPeriod.map((r) => {
    const d = pesa(r.debit);
    const c = pesa(r.credit);
    debit = debit.add(d);
    credit = credit.add(c);
    balance = balance.add(d).sub(c);
    const fd = pesa(r.foreignDebit);
    const fc = pesa(r.foreignCredit);
    foreignBalance = foreignBalance.add(fd).sub(fc);
    const a = sums(r.account as string);
    a.debit = a.debit.add(d);
    a.credit = a.credit.add(c);
    return {
      date: r.day,
      referenceType: r.referenceType as string,
      referenceName: r.referenceName as string,
      account: r.account as string,
      label: labelOf(labels, r.account as string),
      party: (r.party as string) || null,
      remark:
        remarks.get(`${String(r.referenceType)}:${String(r.referenceName)}`) ??
        null,
      ...(r.referenceType === 'JournalEntry' &&
      openingEntries.has(r.referenceName as string)
        ? { openingEntry: true as const }
        : {}),
      debit: moneyToString(d),
      credit: moneyToString(c),
      balance: moneyToString(balance),
      ...(foreign
        ? {
            foreignDebit: moneyToString(fd),
            foreignCredit: moneyToString(fc),
            foreignBalance: moneyToString(foreignBalance),
          }
        : {}),
    };
  });

  // #72: a group's leaves, then any group or subgroup with rows of its own
  // (older books), by name; they add up to the group's figures.
  const accountBalances = root.isGroup
    ? posting
        .filter((n) => leaves.includes(n) || byAccount.has(n))
        .sort((x, y) => x.localeCompare(y))
        .map((n) => {
          const v = byAccount.get(n) ?? sums(n);
          return {
            account: n,
            label: labelOf(labels, n),
            openingBalance: moneyToString(v.opening),
            debit: moneyToString(v.debit),
            credit: moneyToString(v.credit),
            closingBalance: moneyToString(v.opening.add(v.debit).sub(v.credit)),
          };
        })
    : null;

  return {
    account: root.name,
    label: labelOf(labels, root.name),
    isGroup: root.isGroup,
    accounts: leaves,
    rootType: root.rootType,
    currency: base,
    foreignCurrency: foreign ? foreignCurrency : null,
    from,
    to,
    // #72: how the rows were selected (null: every row; "unassigned": rows
    // with none), and where the opening starts (null: the first row).
    filters: {
      ...filterEcho(options.dimensions),
      closingEntries: closing ? 'excluded' : 'included',
      since: openingFrom ? 'fiscalYear' : 'all',
    },
    openingFrom,
    openingBalance: moneyToString(opening),
    openingEntries: [...openedBy].map(([name, date]) => ({ name, date })),
    totals: { debit: moneyToString(debit), credit: moneyToString(credit) },
    movement: moneyToString(debit.sub(credit)),
    closingBalance: moneyToString(balance),
    ...(foreign
      ? {
          foreignOpeningBalance: moneyToString(foreignOpening),
          foreignClosingBalance: moneyToString(foreignBalance),
        }
      : {}),
    ...(accountBalances ? { accountBalances } : {}),
    count: lines.length,
    lines,
  };
}

/* ------------------------------------------------------------------ */
/* Document                                                            */
/* ------------------------------------------------------------------ */

async function documentView(
  fyo: Fyo,
  schemaName: string,
  name: string,
  asOf: string | undefined,
  who: ReaderWho | null
): Promise<Payload> {
  const doc = await loadDoc(fyo, schemaName, name, 'name');
  let document: Payload;
  if (schemaName === SALES_ORDER || schemaName === PURCHASE_ORDER) {
    // #53 (lead r109): an order, as get_order gives it (no progress), with
    // its sign-off; it posts nothing.
    document = {
      ...(await serializeOrder(fyo, doc)),
      signOff: await signOffOf(fyo, doc as Order),
    };
  } else if (schemaName === JOURNAL_ENTRY) {
    document = {
      ...(await serializeJournalEntry(fyo, doc)),
      // Task fa3 (#246): a draft's depreciation booked twice; read live.
      ...(await withFixedAssetWarnings(fyo, { schemaName, name })),
    };
  } else if (isStockSchema(schemaName)) {
    // #18 (agent-dev's finding 2 on 4a066538): its own serializer: status,
    // locations, quantities, rates, amounts and the posting lines; no
    // invoice status, totals or taxes.
    document = {
      ...(await serializeStockDocument(fyo, doc)),
      contacts: {
        party: doc.party
          ? await partyContact(fyo, doc.party as string, 'party')
          : null,
        company: await companyContact(fyo),
      },
    };
  } else if (schemaName === PAYMENT) {
    const submitted = Boolean(doc.submitted);
    const ledgerEntries = submitted
      ? await ledgerEntriesFor(fyo, PAYMENT, name)
      : [];
    document = {
      ...(await serializePaymentDoc(fyo, doc)),
      cancelled: Boolean(doc.cancelled),
      for: ((doc.for as Payload[]) ?? []).map((r) => ({
        referenceType: r.referenceType as string,
        referenceName: r.referenceName as string,
        amount: moneyToString(r.amount),
      })),
      postedToLedger: ledgerEntries.length > 0,
      ledgerEntries,
    };
  } else {
    document = {
      ...(await serializeInvoice(fyo, doc)),
      // Issue 256: a tax Pacioli chose, from the recorded call.
      ...(await withTaxChosen(fyo, { schemaName, name })),
      // Issue 264: a draft's goods that left at 8 %, on lines at 10 %.
      ...(await withVatCutLeft(doc)),
      // Issue 384: what a draft return gives back beside what was charged.
      ...(await withReturnNote(doc)),
      ...(await withLinesChanged(doc as Invoice)),
      // Posted journal entries that settle it (WP10), names sorted.
      settledBy: await settlingJournalEntries(fyo, schemaName, name),
      // #69 (lead r128, S1-2): the payments, credit notes, journal lines
      // and loyalty points that took it to what it owes, the drafts that
      // would settle it, still owed, whether they add up, days overdue.
      ...(await invoiceSettlements(fyo, schemaName, name, {
        asOf,
        loyaltyValue: await loyaltyValueOf(fyo, doc),
      })),
      // Issue 253: a person can draft a payment of it on its page.
      payHere: await payHere(fyo, schemaName, name),
      // Issue 416: it isn't certain how much money moved for it.
      ...(await invoiceInDoubt(fyo, doc as Invoice)),
      // #10: the party's and the company's contact details as the invoice
      // shows them. Current values: an invoice keeps no copy of an address.
      contacts: {
        party: doc.party
          ? await partyContact(fyo, doc.party as string, 'party')
          : null,
        company: await companyContact(fyo),
      },
      // issue 120 SG6b-2: a Singapore company's sales invoice says whether
      // the page offers "Print simplified tax invoice", in this read.
      ...(schemaName === SALES_INVOICE && isSingaporeCompany(fyo)
        ? { simplifiedTaxInvoice: await simplifiedOffer(fyo, doc) }
        : {}),
    };
  }
  // #36: the source files attached to it, sorted by file name; each is
  // served at /api/view/source-file/:sha256.
  // Issue 231 part 2: `missing: true` on one not in sources/.
  document.sources = withMissing(
    fyo,
    await sourceFilesFor(fyo, schemaName, name)
  );
  // Issue 231: its related records (a journal entry's links, the invoices
  // its lines settle, its bank line; the entries that link this record).
  if (LINKED_TYPES.includes(schemaName))
    document.related = await relatedRecordsOf(fyo, schemaName, name, doc);
  // Issue 301: its part in another year's costs, and what to do about it.
  if (schemaName === 'PurchaseInvoice' && doc.submitted && !doc.cancelled) {
    const late = await lateBillOf(fyo, name);
    if (late) document.lateBill = late;
  }
  // Issue 376: posted or cancelled while this file was a copy.
  Object.assign(document, await withInCopy(fyo, { schemaName, name }));
  // Issue 293: a draft that pays bills in cash, and what it may cost.
  Object.assign(document, await withCashCost(fyo, { schemaName, name }));
  // Issues 245, 250: on a draft only.
  Object.assign(
    document,
    await withWriteOffOnto(fyo, { schemaName, name }),
    await withCountsAsPaid(fyo, { schemaName, name }),
    await withOpensOnlyIn(fyo, { schemaName, name }),
    await withForeignPaidBefore(fyo, { schemaName, name }),
    await withForeignPaidTwice(fyo, { schemaName, name }),
    await withHeldTaxNotes(fyo, { schemaName, name }),
    await withDepreciationLeftOut(fyo, { schemaName, name }),
    await withPayrollMonth(fyo, { schemaName, name })
  );
  // Issue 310: what people answered about one that posted, perhaps too late.
  if (who && doc.submitted)
    Object.assign(
      document,
      await withAnswersBeside(fyo, [{ schemaName, name }], who)
    );
  // #22, lead tools-task r12: where import_csv made it from (mapping,
  // source number, when); read-only, outside the signed content.
  document.importSource = await importSourceOf(fyo, schemaName, name);

  const approvals: DocumentApprovalRow[] = [];
  const records = await listApprovalRecords(fyo, {
    schemaName,
    name,
    limit: 100,
  });
  for (const record of records) {
    const a = await describeApproval(fyo, record, { siblings: records });
    approvals.push({
      id: a.id,
      action: a.action,
      status: a.status,
      effectiveStatus: a.effectiveStatus,
      // lead r51 item 5: why an approved one was never used ({ because,
      // by, message }), when effectiveStatus is 'unused'.
      unused: a.unused,
      current: a.current,
      requestedBy: a.requestedBy,
      requestedAt: a.requestedAt,
      requestReason: a.requestReason,
      // #87 (Product/UX r168): who asked again in the UI, and for which.
      askedAgain: a.askedAgain
        ? { by: a.askedAgain.by, earlier: a.askedAgain.earlier.id }
        : null,
      askedAgainAs: a.askedAgainAs,
      decision: a.decision,
      posted: a.posted,
      // #53: a confirm approval's order, as signed.
      ...('order' in a ? { order: a.order } : {}),
    });
  }

  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['name', 'batch', 'position', 'consumedAt', 'consumedBy'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as Record<string, unknown>[];
  const batches: DocumentBatchRow[] = [];
  for (const item of items) {
    const b = await getBatch(fyo, item.batch as string);
    if (!b) continue;
    batches.push({
      id: b.id,
      item: item.name as string,
      position: Number(item.position),
      status: b.status,
      itemCount: b.itemCount,
      requestedBy: b.requestedBy,
      requestedAt: b.requestedAt,
      // #87 S3 (lead r173): a till session's newer batch, asked again.
      askedAgain: await batchAskedAgain(fyo, b, null).then((g) =>
        g ? { by: g.by, earlier: g.earlier.id } : null
      ),
      decision: b.decidedAt
        ? {
            approverId: b.approverId,
            approverKind: b.approverKind,
            reason: b.decisionReason,
            decidedAt: b.decidedAt,
          }
        : null,
      postedFromBatch: Boolean(item.consumedAt),
    });
  }
  batches.sort((a, b) => a.id.localeCompare(b.id));

  return {
    document,
    approvals,
    batches,
    history: await documentHistory(fyo, schemaName, name, approvals, batches, items),
  };
}

/**
 * issue 120 SG6b-2: the page's second print. `refusal` is print_document's
 * answer to `simplified: true` (sgSimplifiedCheck: its printCode, null when
 * it would print one); `offered` is true only when it would and the
 * invoice is posted (submitted, not cancelled): a draft keeps its one print.
 */
async function simplifiedOffer(
  fyo: Fyo,
  doc: Doc
): Promise<{ offered: boolean; refusal: string | null }> {
  const check = await sgSimplifiedCheck(fyo, doc);
  const posted = Boolean(doc.submitted) && !doc.cancelled;
  return {
    offered: check.allowed && posted,
    refusal: check.allowed ? null : check.printCode,
  };
}

/**
 * #69 (lead r128, S1-2): the document's history, oldest first.
 *
 * - **drafted:** by the first agent call that named it, else by the person
 *   who drafted it in the UI (an approval's `draftedBy`), else when it was
 *   made, by no one known.
 * - **Each single approval and batch:** `requested` (with its effective
 *   status, so an unused or lapsed one says so), then `approved` or
 *   `rejected`, then `posted`, `cancelled` (a cancel's) or `confirmed`
 *   (#53).
 *
 * Read from what the view already returns, and the call log.
 */
async function documentHistory(
  fyo: Fyo,
  schemaName: string,
  name: string,
  approvals: DocumentApprovalRow[],
  batches: DocumentBatchRow[],
  items: Record<string, unknown>[]
): Promise<HistoryEventView[]> {
  type Event = HistoryEventView;
  const iso = (v: unknown) => {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(String(v));
    return Number.isNaN(+d) ? null : d.toISOString();
  };
  const out: Event[] = [];
  const callFor = async (referenceName: string) =>
    (
      (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
        fields: ['agentId', 'created'],
        filters: { referenceType: schemaName, referenceName, status: 'completed' },
        orderBy: 'created',
        order: 'asc',
        limit: 1,
      })) as Record<string, unknown>[]
    )[0];
  // Issue 301: one call drafts the whole set, and names the first of it.
  const after =
    schemaName === 'JournalEntry'
      ? ((await fyo.getValue(schemaName, name, 'yearMoveAfter')) as string | null)
      : null;
  const call = await callFor(after || name);
  if (call) {
    out.push({ at: iso(call.created), event: 'drafted', by: String(call.agentId), ref: null });
  } else {
    const records = await listApprovalRecords(fyo, { schemaName, name, limit: 100 });
    const ui = records.reverse().find((r) => r.draftedBy);
    const created = await fyo.getValue(schemaName, name, 'created');
    out.push({ at: iso(created), event: 'drafted', by: ui?.draftedBy ?? null, ref: null });
  }
  for (const a of approvals) {
    out.push({
      at: a.requestedAt,
      event: 'requested',
      // #87 (Product/UX r168): asked again in the UI: who pressed.
      by: a.askedAgain?.by ?? a.requestedBy,
      ref: a.id,
      effectiveStatus: a.effectiveStatus,
      ...(a.askedAgain ? { again: true } : {}),
      ...(a.askedAgainAs ? { askedAgainAs: a.askedAgainAs } : {}),
    });
    if (a.decision)
      out.push({
        at: a.decision.decidedAt,
        event: a.decision.decision === 'reject' ? 'rejected' : 'approved',
        by: a.decision.approverId,
        ref: a.id,
      });
    if (a.posted)
      out.push({
        at: a.posted.at,
        event:
          a.action === 'cancel' ? 'cancelled' : a.action === 'confirm' ? 'confirmed' : 'posted',
        by: a.posted.by,
        ref: a.id,
      });
  }
  for (const b of batches) {
    out.push({
      at: b.requestedAt,
      event: 'requested',
      // #87 S3 (lead r173): asked again: who asked.
      by: b.askedAgain?.by ?? b.requestedBy,
      ref: b.id,
      effectiveStatus: b.status,
      ...(b.askedAgain ? { again: true } : {}),
    });
    if (b.decision)
      out.push({
        at: b.decision.decidedAt,
        event: b.status === 'rejected' ? 'rejected' : 'approved',
        by: b.decision.approverId,
        ref: b.id,
      });
    const item = items.find((i) => i.name === b.item);
    if (item?.consumedAt)
      out.push({ at: iso(item.consumedAt), event: 'posted', by: (item.consumedBy as string) || null, ref: b.id });
  }
  // Oldest first; an unknown time last; the same instant in the order above.
  return out
    .map((e, i) => ({ e, i }))
    .sort(
      (x, y) =>
        (x.e.at === null ? 1 : 0) - (y.e.at === null ? 1 : 0) ||
        (x.e.at ?? '').localeCompare(y.e.at ?? '') ||
        x.i - y.i
    )
    .map(({ e }) => e);
}

/* ------------------------------------------------------------------ */
/* Bank                                                                */
/* ------------------------------------------------------------------ */

async function bankAccounts(fyo: Fyo) {
  const base = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'currency'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency: string | null }[];
  const out = [];
  for (const r of rows) {
    const currency = r.currency || base;
    const foreign = currency !== base;
    const entries = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit', 'foreignDebit', 'foreignCredit'],
      filters: { account: r.name, reverted: false },
    })) as Record<string, unknown>[];
    const pesa = (v: unknown) => fyo.pesa(String(v ?? 0) || '0');
    let baseBalance = fyo.pesa(0);
    let foreignBalance = fyo.pesa(0);
    for (const e of entries) {
      baseBalance = baseBalance.add(pesa(e.debit)).sub(pesa(e.credit));
      foreignBalance = foreignBalance
        .add(pesa(e.foreignDebit))
        .sub(pesa(e.foreignCredit));
    }
    const [latest] = (await fyo.db.getAllRaw('BankStatement', {
      fields: ['name'],
      filters: { account: r.name },
      orderBy: ['toDate', 'name'] as never,
      order: 'desc',
      limit: 1,
    })) as { name: string }[];
    const unreconciled = await fyo.db.getAllRaw('BankStatementLine', {
      fields: ['name'],
      filters: {
        account: r.name,
        status: ['in', ['Unreconciled', 'Drafted']],
      } as never,
    });
    out.push({
      account: r.name,
      currency,
      foreign,
      ledgerBalance: moneyToString(foreign ? foreignBalance : baseBalance),
      baseLedgerBalance: moneyToString(baseBalance),
      latestStatement: latest ? { name: latest.name } : null,
      unreconciledLines: unreconciled.length,
    });
  }
  return out;
}

async function bankLines(
  fyo: Fyo,
  q: InferShape<typeof linesQuery.shape>
): Promise<Payload> {
  const filters: Record<string, unknown> = {};
  if (q.account)
    filters.account = (
      await bankAccountOf(fyo, q.account, { allowDisabled: true })
    ).name;
  const status = q.status ?? 'all';
  if (status === 'unreconciled')
    filters.status = ['in', ['Unreconciled', 'Drafted']];
  if (status === 'reconciled') filters.status = 'Reconciled';
  if (q.from && q.to) filters.date = ['>=', q.from, '<=', q.to];
  else if (q.from) filters.date = ['>=', q.from];
  else if (q.to) filters.date = ['<=', q.to];
  const rows = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    filters: filters as never,
    orderBy: ['date', 'name'] as never,
    order: 'asc',
  })) as { name: string }[];
  const limit = q.limit ?? 500;
  const lines = [];
  for (const r of rows.slice(0, limit)) {
    const line = await getBankLine(fyo, r.name);
    const match = line.payment
      ? { schemaName: PAYMENT, name: line.payment }
      : line.journalEntry
      ? { schemaName: JOURNAL_ENTRY, name: line.journalEntry }
      : null;
    lines.push({ ...serializeLine(fyo, line), match });
  }
  return {
    count: lines.length,
    total: rows.length,
    truncated: rows.length > limit,
    lines,
  };
}

/* ------------------------------------------------------------------ */
/* #36: one source file's bytes                                        */
/* ------------------------------------------------------------------ */

export interface SourceFileResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/**
 * GET /api/view/source-file/:sha256: the bytes of a source file attached to
 * a document, for the approver token only (as every view route). Only a hash
 * a SourceFile record names, or the signed snapshot of a live approval
 * (pending or approved, not consumed, its document still a draft: see
 * sources/approved.ts), is served, and only if the stored file still has
 * that hash. Scripts never run from it: `nosniff`, a sandboxing CSP,
 * and PDF and images inline while everything else (XML, CSV, Excel)
 * downloads. Errors are the view API's JSON envelope.
 */
export async function handleSourceFileRequest(
  request: {
    method: string;
    params: Record<string, string>;
    headers: ViewRequest['headers'];
  },
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<SourceFileResponse> {
  const json = (status: number, payload: unknown): SourceFileResponse => ({
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
    body: Buffer.from(JSON.stringify(payload)),
  });
  try {
    const { who } = authorizeApproverWho(request.headers, 'source-file');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const sha = (request.params.sha256 ?? '').toLowerCase();
    // #95 S3-2 (agent-dev's reading, lead): a named approver's read is
    // recorded before any byte is sent; a refused record is 503.
    await recordReadBy(fyo, who, {
      route: 'source-file',
      path: `/api/view/source-file/${sha}`,
    });
    const records: Awaited<ReturnType<typeof linksWithHash>> = [];
    // Issue 310: a file that came with an answer, unless it is on a document.
    for (const r of await linksWithHash(fyo, sha))
      if (
        r.schemaName !== REPLY ||
        (await mayReadFilesOf(fyo, r.name, who.kind === 'owner'))
      )
        records.push(r);
    // Lead tools-task r8: also the version a live approval signed, after the
    // draft's file was replaced, so the approver can compare the two.
    const approved = records.length ? null : await approvedSourceFile(fyo, sha);
    if (!records.length && !approved) {
      throw new AgentToolError(
        'NOT_FOUND',
        'No source file with that hash is attached to a document or signed by a pending or approved request'
      );
    }
    const bytes = readBytes(fyo, sha);
    if (!bytes) {
      throw new AgentToolError(
        'CONFLICT',
        'The stored file is missing or no longer matches its hash; it is not served',
        { sourceCode: 'FILE_CHANGED' }
      );
    }
    const { mediaType, fileName } = records.length
      ? records[0].link
      : approved!.link;
    const inline = isInline(mediaType);
    const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
    return {
      status: 200,
      headers: {
        'content-type': inline ? mediaType : 'application/octet-stream',
        'content-length': String(bytes.length),
        'content-disposition': `${
          inline ? 'inline' : 'attachment'
        }; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(
          fileName
        )}`,
        'x-content-type-options': 'nosniff',
        'content-security-policy': "sandbox; default-src 'none'",
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
        'x-source-sha256': sha,
        // `attached`: on a document now; `approved`: only in what a live
        // approval signed (the draft's file was replaced since).
        'x-source-state': records.length ? 'attached' : 'approved',
      },
      body: bytes,
    };
  } catch (err) {
    const e = toAgentToolError(err);
    return json(httpStatusFor(e.code), {
      success: false,
      error: e.message,
      code: e.code,
      details: e.details ?? null,
    });
  }
}

/* ------------------------------------------------------------------ */
/* #45: a party's statement as a PDF (the bytes)                       */
/* ------------------------------------------------------------------ */

// #59: the A4 print's labels in en, vi or pl (default: the company's).
// issue 120 SG6b-2: `simplified`, print_document's (refused as it refuses).
const printQuery = s.object({
  language: s.optional(s.enum(STATEMENT_LANGUAGES)),
  simplified: s.optional(s.enum(['true', 'false'] as const)),
});

const statementPdfQuery = s.object({
  party: s.string({ max: 200 }),
  from: s.date('First day (inclusive).'),
  to: s.date('Last day (inclusive).'),
  side: s.optional(s.enum(['receivable', 'payable'] as const)),
  language: s.optional(s.enum(STATEMENT_LANGUAGES)),
});

/**
 * core2 r177 (#111 P1): `translation` in a query is the tool's object as
 * JSON (the rates, spotRates and equityAtStart); the tool checks each field.
 */
function translationQuery(raw: string | undefined): unknown {
  if (raw === undefined) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {
    // refused below
  }
  throw validationError([
    {
      field: 'translation',
      message:
        'must be a JSON object, e.g. {"closingRate":"26000","averageRate":"25500"}',
    },
  ]);
}

const formPdfQuery = s.object({
  form: s.string({ max: 100 }),
  asOf: s.optional(s.date()),
  from: s.optional(s.date()),
  to: s.optional(s.date()),
  // core2 r177 (#111 P1): get_statutory_form's `translation`, as JSON.
  translation: s.optional(s.string({ max: 20000 })),
});

/**
 * #108: GET /api/view/statutory-form.pdf?form&asOf|from&to: a statutory
 * form as a PDF (print_statutory_form), as the party statement's PDF:
 * approver token only, the read recorded before the PDF is made, served as
 * application/pdf (inline, never cached); errors are the view API's JSON
 * envelope.
 */
export async function handleStatutoryFormPdfRequest(
  request: {
    method: string;
    query: Record<string, string | undefined>;
    headers: ViewRequest['headers'];
  },
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<SourceFileResponse> {
  try {
    const { who } = authorizeApproverWho(request.headers, 'statutory-form.pdf');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const q = parse<InferShape<typeof formPdfQuery.shape>>(
      formPdfQuery,
      request.query
    );
    if (q.from && q.to) period(q.from, q.to);
    await recordReadBy(fyo, who, {
      route: 'statutory-form.pdf',
      path: '/api/view/statutory-form.pdf',
      query: request.query,
    });
    // invokeAgentTool serializes it (as every view read).
    const out = (await read(
      fyo,
      'print_statutory_form',
      defined({
        form: q.form,
        asOf: q.asOf,
        fromDate: q.from,
        toDate: q.to,
        translation: translationQuery(q.translation),
      })
    )) as { pdfBase64: string; fileName: string };
    const body = Buffer.from(out.pdfBase64, 'base64');
    return {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(body.length),
        'content-disposition': `inline; filename="${out.fileName.replace(
          /["\\]/g,
          '_'
        )}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'cross-origin-resource-policy': 'same-origin',
      },
      body,
    };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
      body: Buffer.from(
        JSON.stringify({
          success: false,
          error: e.message,
          code: e.code,
          details: e.details ?? null,
        })
      ),
    };
  }
}

const bookPdfQuery = s.object({
  book: s.string({ max: 100 }),
  from: s.date(),
  to: s.date(),
  account: s.optional(s.string({ max: 200 })),
  party: s.optional(s.string({ max: 200 })),
});

/**
 * #108 part 3: GET /api/view/accounting-book.pdf?book&from&to&account&party:
 * an accounting book as a PDF (print_accounting_book), as a form's PDF:
 * approver token only, the read recorded before the PDF is made, served as
 * application/pdf (inline, never cached); errors are the view API's JSON
 * envelope.
 */
export async function handleAccountingBookPdfRequest(
  request: {
    method: string;
    query: Record<string, string | undefined>;
    headers: ViewRequest['headers'];
  },
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<SourceFileResponse> {
  try {
    const { who } = authorizeApproverWho(
      request.headers,
      'accounting-book.pdf'
    );
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const q = parse<InferShape<typeof bookPdfQuery.shape>>(
      bookPdfQuery,
      request.query
    );
    period(q.from, q.to);
    await recordReadBy(fyo, who, {
      route: 'accounting-book.pdf',
      path: '/api/view/accounting-book.pdf',
      query: request.query,
    });
    // invokeAgentTool serializes it (as every view read).
    const out = (await read(
      fyo,
      'print_accounting_book',
      defined({
        book: q.book,
        fromDate: q.from,
        toDate: q.to,
        account: q.account,
        party: q.party,
      })
    )) as { pdfBase64: string; fileName: string };
    const body = Buffer.from(out.pdfBase64, 'base64');
    return {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(body.length),
        'content-disposition': `inline; filename="${out.fileName.replace(
          /["\\]/g,
          '_'
        )}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'cross-origin-resource-policy': 'same-origin',
      },
      body,
    };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
      body: Buffer.from(
        JSON.stringify({
          success: false,
          error: e.message,
          code: e.code,
          details: e.details ?? null,
        })
      ),
    };
  }
}

/**
 * GET /api/view/party-statement.pdf?party&from&to[&side&language]: the
 * statement as a PDF (print_party_statement), approver token only, served
 * as application/pdf (inline, never cached). Errors are the view API's
 * JSON envelope.
 */
export async function handlePartyStatementPdfRequest(
  request: {
    method: string;
    query: Record<string, string | undefined>;
    headers: ViewRequest['headers'];
  },
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<SourceFileResponse> {
  try {
    const { who } = authorizeApproverWho(
      request.headers,
      'party-statement.pdf'
    );
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'The view API is read-only: use GET'
      );
    }
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    }
    const q = parse<InferShape<typeof statementPdfQuery.shape>>(
      statementPdfQuery,
      request.query
    );
    period(q.from, q.to);
    // #95 S3-2: recorded before the PDF is made or sent; a refused record
    // is 503.
    await recordReadBy(fyo, who, {
      route: 'party-statement.pdf',
      path: '/api/view/party-statement.pdf',
      query: request.query,
    });
    const out = await serialized(() =>
      statementPdf(fyo, {
        party: q.party,
        fromDate: q.from,
        toDate: q.to,
        side: q.side,
        language: q.language,
      })
    );
    const body = Buffer.from(out.pdfBase64, 'base64');
    return {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(body.length),
        'content-disposition': `inline; filename="${out.fileName.replace(
          /["\\]/g,
          '_'
        )}"`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'cross-origin-resource-policy': 'same-origin',
      },
      body,
    };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
      body: Buffer.from(
        JSON.stringify({
          success: false,
          error: e.message,
          code: e.code,
          details: e.details ?? null,
        })
      ),
    };
  }
}
