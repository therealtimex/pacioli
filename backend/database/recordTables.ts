/**
 * Issue 361: what the figures are read by, beside the documents: the chart of
 * accounts, tax rates, parties, items, the owner's dated decisions, what the
 * bank said, and the settings that a return or a statement goes by.
 *
 * **Every other table is named in testRecordTables361.spec.ts, with why it
 * isn't here.** So who adds a table decides, in the same version: it is empty
 * then in every company, and a record that is on already just goes on with it.
 * One that older versions had too would show all its rows as added: that needs
 * the owner's word again, as the documents did (`documents`).
 *
 * Some are of one country, so any of them may not be in the file.
 */
export const BOOK_TABLES = [
  'Account',
  'Tax',
  'TaxDetail',
  'Party',
  'Address',
  'Item',
  // Its tax, and the kind of business that a tax on revenue goes by.
  'ItemGroup',
  'UOMConversionItem',
  'SingleValue',
  // Decides until when the books are closed (models/closing/periodLock.ts).
  'AuditRecord',
  'BankStatement',
  'BankStatementLine',
  'FixedAsset',
  'FixedAssetMatch',
  'AllocationSchedule',
  'StatementClassification',
  'TaxDepreciationFigure',
  'OrganizationTypeChange',
  'PayrollRun',
  'LoyaltyProgram',
  'LoyaltyPointEntry',
  // Households and landlords.
  'HouseholdTaxStatus',
  'HouseholdTaxSetup',
  'HouseholdTaxSetupLine',
  'HouseholdTaxSetupAllowance',
  'HouseholdVatCut',
  'HouseholdVatCutLine',
  'HouseholdPaymentAccount',
  'MicroTaxGroup',
  'RentalProperty',
  'RentalPropertyDays',
  'Lease',
  'LeaseCompensation',
  'LandlordYearSetup',
  'LandlordYearAllowance',
  // Who the profit is of.
  'PartnerShare',
  'PartnershipAllocation',
  'Shareholding',
  'SCorpStatedFigure',
  'CooperativeMember',
  'CooperativeCharter',
  'CooperativeFund',
  // Foundations and associations.
  'Fund',
  'DonorRestriction',
  'DonorAcknowledgment',
  'DonorSettlementPurpose',
  'ContributionBenefit',
  'Grant',
  'GrantEntry',
  'InvestmentValuation',
  'Form990PFFigure',
  'Form1120HCount',
  'PropertyUnit',
  'PropertyUnitOwner',
  'AssessmentSchedule',
  'AssessmentRun',
  // Of one country.
  'AnnualFiling',
  'CitReturnChoice',
  'CooperativeAgreement',
  'CooperativeMark',
  'CooperativeRevenueChoice',
  'CooperativeYearStatement',
  'CustomsBooking',
  'CustomsDeclaration',
  'CustomsDeclarationLine',
  'CustomsSlip',
  'ExportLut',
  'FctReturnChoice',
  'HouseholdOwnerAnswer',
  'PurchasePaymentAnswer',
  'Received1099',
  'ScheduleCChoice',
  'SgCitChoice',
  'ShippingBill',
  'TaxFilingChoice',
  'VatMethod',
  'VatReturnFiling',
  'VndRate',
  'VndStatementRate',
] as const;
export type BookTable = typeof BOOK_TABLES[number];
const BOOKS: ReadonlySet<string> = new Set(BOOK_TABLES);
export const isBookTable = (name: string): name is BookTable => BOOKS.has(name);

/**
 * The settings, by name: they share one table with the size of a window and
 * the approver's keys. One that isn't here is no matter of the record, and the
 * same spec asks for each new one.
 */
export const BOOK_SETTINGS: { [single: string]: readonly string[] } = {
  SystemSettings: ['countryCode', 'currency', 'internalPrecision', 'timeZone'],
  // India's register takes the company's state from it.
  PrintSettings: ['address'],
  AccountingSettings: [
    'companyName',
    'country',
    'chartOfAccounts',
    'taxId',
    'gstin',
    'gstRegistrationNumber',
    'peppolId',
    'defaultExportType',
    'fiscalYearStart',
    'fiscalYearEnd',
    'lockDate',
    'reportingPack',
    'organizationType',
    'writeOffAccount',
    'roundOffAccount',
    'discountAccount',
    'enableDiscounting',
    'exchangeGainAccount',
    'exchangeLossAccount',
    'exchangeRevaluationAccount',
    'ownerCapitalAccount',
    'ownerDrawsAccount',
    'einvoiceProvider',
    'einvoiceEnvironment',
    'einvoiceTemplate',
    'einvoiceSeries',
    'einvoiceFrom',
  ],
  InventorySettings: [
    'valuationMethod',
    'stockInHand',
    'stockReceivedButNotBilled',
    'costOfGoodsSold',
    'stockReceiptAdjustment',
    'stockIssueAdjustment',
  ],
  CooperativeSettings: ['membersCapitalAccount', 'payableToMembersAccount'],
  HoaSettings: [
    'associationKind',
    'lateFeeGraceDays',
    'lateFeeAmount',
    'lateFeePercent',
    'lateFeeMinimumOverdue',
    'lateFeeItem',
  ],
};
export const isBookSetting = (parent: unknown, fieldname: unknown): boolean =>
  Object.prototype.hasOwnProperty.call(BOOK_SETTINGS, String(parent)) &&
  BOOK_SETTINGS[String(parent)].includes(String(fieldname));

/**
 * Worked out again from the documents by nearly every posting: each would
 * write its customer once more. Nobody is told when only they were changed.
 */
export const WORKED_OUT: { [table in BookTable]?: readonly string[] } = {
  Party: ['outstandingAmount', 'loyaltyPoints'],
};

/**
 * Their rows are called after a person, a place or what somebody asked; an
 * audit record after the party that an owner's act changed, and a payroll run
 * after a label of the owner's. The same spec asks for each name made by hand.
 */
const PRIVATE_NAMES: ReadonlySet<string> = new Set([
  'Party',
  'Address',
  'RentalProperty',
  'DonorRestriction',
  'PropertyUnit',
  'AuditRecord',
  'PayrollRun',
]);
export const hasPrivateName = (table: string) => PRIVATE_NAMES.has(table);
/** Of the company, which can be one person. */
const PRIVATE_SETTINGS: ReadonlySet<string> = new Set([
  'companyName',
  'taxId',
  'gstin',
  'gstRegistrationNumber',
  'peppolId',
  'address',
]);

/**
 * **What the record keeps with its value;** of every other column only a hash,
 * made with the row's own key (`rowKeys.ts`): who or where a person is, their
 * numbers, and what somebody wrote in their own words. A new column is one of
 * those until it is named here, and testRecordTables361.spec.ts asks why for
 * each that can hold a text. One name for all tables that have it, or
 * `Table.column`.
 */
export const WITH_VALUE: ReadonlySet<string> = new Set(
  `account accountNumber accountType accumulatedDepreciationAccount action
  allowanceMode amount answer approvedOn area asOf assetAccount
  availableFrom balanceAccount basis began billDate books box1099 choice cit
  closedOn closingBalance component contractAllowance contractValue
  contribution conversionFactor coopKind corrects cost
  counterAccount countsAs currency customsRate date day dayOfMonth deductible
  defaultAccount defaultCostCenter deposit depreciationExpenseAccount disabled
  disabledByUsage dueDate dueDays effectiveFrom employees endDate ended entry
  entryAmount entryDate expenseAccount expiryDate expiryDuration
  externalBasis externalShare fairValue fctBorneTaxAccount fctCitLine
  fctPriceIncludesTax fctSecuritiesKind fctTreatyCitReliefPercent fctVatGroup
  fieldname filedOn filing firstMonthRule fiscalYear fobValue for
  foreignAmount foreignClosingBalance foreignContractor foreignOpeningBalance
  form form1099 form1120EstimatedTax form1120Line form1120sLine
  form990pfInvestmentShare frequency fromDate fromType fromYear fund
  fundName fundingSource gstType hasBalances hasBatch hasSerialNumber hsnCode
  inClosedPeriod inServiceDate incomeAccount indivisible input interfundAccount
  internalShare invoice is1099Payee isEnabled isGroup itemCode itemGroup
  itemType journalEntry jurisdiction jurisdictionType kind label lease lineCount
  longLivedAssets lossShare loyaltyPoints loyaltyProgram loyaltyProgramTier
  maximumUse memberKind method minInternalRatio months movement netPayment
  nothingInWriting notifiedOn occurrence ofHousehold openingAccumulatedDepreciation
  openingBalance openingDate operatingInterfundAccount outcome ownerShare
  parentAccount partnerType payDate
  payment paymentTermDays payment_account period perUnit periodTotal
  personalUseDays postingDate profitShare propertyType purchaseAmount rate
  referenceType remainingLifeMonths rent rentEvery rentedDays residential
  residualValue revenue role rootType run salesInvoice salesTaxExempt
  scheduleCLine scheduleLLine section sectorGroup selectedOn share shares
  sourceType spreadPrepaid startDate startMonth statement status targetAccount
  targetType tax taxYear tenantKind toDate toType total trackItem uom
  usefulLifeMonths useMeasure useMeasureAccount useMeasureItemGroup useShare
  used valueInReturn vat withdrawn year changeDate unconditional
  residential recipientStatus documentType document removed datafromErp about
  AuditRecord.source BankStatement.currency Item.unit
  AssessmentSchedule.item CooperativeMark.item CooperativeMark.line
  CooperativeMark.purpose StatementClassification.line Form1120HCount.line
  VndStatementRate.key ContributionBenefit.value VndStatementRate.value
  TaxFilingChoice.value SingleValue.value VatReturnFiling.figures
  VatReturnFiling.refersTo submitted cancelled
  CustomsDeclaration.declarationNo CustomsDeclarationLine.customsValue
  CustomsDeclarationLine.duty CustomsDeclarationLine.otherTaxes
  CustomsDeclarationLine.bill CustomsDeclarationLine.billLine
  CustomsDeclarationLine.billShare CustomsBooking.declaration
  CustomsSlip.declaration CustomsSlip.duty
  CustomsSlip.otherTaxes CustomsSlip.paidBy`.split(/\s+/)
);
/** `setting`: of a row of `SingleValue`, whose value it is. */
export const isWithValue = (
  table: BookTable,
  column: string,
  setting?: unknown
): boolean =>
  table === 'SingleValue' && column === 'value'
    ? !PRIVATE_SETTINGS.has(String(setting))
    : WITH_VALUE.has(column) || WITH_VALUE.has(`${table}.${column}`);

/**
 * What the record keeps of such a row, beside its hash, so that the owner can
 * be told what was changed. Not pictures; and of a bank line, of which there
 * are many, only this.
 */
const HELD: { [table in BookTable]?: readonly string[] } = {
  BankStatementLine: ['date', 'amount', 'status', 'payment', 'journalEntry'],
};
const NEVER_HELD = new Set(['name', 'image', 'created', 'createdBy', 'idx']);
const LONGEST = 200;
export type Held = Record<string, string | number>;
/**
 * `hash`: for what isn't kept with its value. Without it, as the owner's own
 * page has it: all with their values, and never to be kept.
 */
export function heldOf(
  table: BookTable,
  columns: string[],
  values: unknown[],
  hash: ((column: string, value: string | number) => string) | null
): Held {
  const held: Held = {};
  const setting = values[columns.indexOf('fieldname')];
  columns.forEach((c, i) => {
    if (NEVER_HELD.has(c) || (HELD[table] && !HELD[table]!.includes(c))) return;
    const v = values[i];
    // An empty text says as much as none.
    if ((typeof v !== 'number' && typeof v !== 'string') || v === '') return;
    if (hash && !isWithValue(table, c, setting)) held[c] = hash(c, v);
    else
      held[c] =
        typeof v === 'string' && v.length > LONGEST
          ? `${v.slice(0, LONGEST)}…`
          : v;
  });
  return held;
}
