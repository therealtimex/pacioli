/**
 * Issue 361: every table and every setting is in the record of the books, or
 * named here with why it isn't. **A new one that stops this spec needs a
 * decision:** does a return, a statement or a report to an authority take a
 * figure, a name or a choice from it? Then it goes into `recordTables.ts`, in
 * the version that makes it. Else into the list here, with the reason.
 */
import { isKnownKind, RECORD_TABLES } from 'backend/database/ledgerRecord';
import {
  BOOK_SETTINGS,
  BOOK_TABLES,
  hasPrivateName,
  isWithValue,
  WITH_VALUE,
} from 'backend/database/recordTables';
import { getSchemas } from 'schemas/index';
import test from 'tape';

const COUNTRIES = ['', 'ch', 'in', 'pl', 'sg', 'us', 'vn', 'de'];

/** Why these are left out. */
const OUT: { [why: string]: string[] } = {
  // With them AgentToolCall: a payroll entry's month is read from it.
  'approvals, rules, sign-ins and their logs: a plan of its own': [
    'AgentApproval',
    'AgentApprovalBatch',
    'AgentApprovalBatchItem',
    'AgentApprovalEvent',
    'AgentToolCall',
    'ApprovalRuleSet',
    'ApproverAction',
    'ApproverChange',
    'ApproverCredential',
    'ApproverPasskey',
    'ControlFindingAnswer',
    'ControlSignOff',
    'CredentialRead',
    'PasskeyChallenge',
    'SignInBrowser',
    'SignInUser',
    'TillCashier',
  ],
  'a till or an e-invoice: the documents have the figures': [
    'ClosingAmounts',
    'ClosingCash',
    'DefaultCashDenominations',
    'EInvoiceIssue',
    'InvoiceNowFile',
    'OpeningAmounts',
    'OpeningCash',
    'POSClosingShift',
    'POSOpeningShift',
    'POSProfile',
    'TillSession',
  ],
  'only fills in new documents, which are compared themselves': [
    'AppliedCouponCodes',
    'CollectionRulesItems',
    'CouponCode',
    'Currency',
    'NumberSeries',
    'PaymentMethod',
    'PayrollMapping',
    'PayrollMappingColumn',
    'PriceList',
    'PriceListItem',
    'PricingRule',
    'PricingRuleDetail',
    'PricingRuleItem',
    'RecurringRun',
    'RecurringTemplate',
    'UOM',
  ],
  'not in the books yet': [
    'ItemEnquiry',
    'Lead',
    'PurchaseOrder',
    'PurchaseOrderItem',
    'SalesOrder',
    'SalesOrderItem',
    'SalesQuote',
    'SalesQuoteItem',
  ],
  // Who may be asked is signed by itself.
  'questions to people and their answers; no figure is read from them': [
    'AskContact',
    'AskLimits',
    'AskMessage',
    'AskQuestion',
    'AskReply',
  ],
  'a report of its own, no return and no statement': [
    'Budget',
    'BudgetLine',
    'CostCenter',
    'CovenantSet',
    'OldBooksComparison',
    'Project',
  ],
  'names what the stock rows say already': [
    'Batch',
    'BatchSeries',
    'Location',
    'SerialNumber',
    'SerialNumberSeries',
  ],
  // PatchRun: only from when on a note is shown beside a figure.
  'how Pacioli looks and works; no figure is read from it': [
    'AgentImportRecord',
    'Color',
    'CsvImportMapping',
    'CustomField',
    'CustomForm',
    'ERPNextSyncQueue',
    'FetchFromERPNextQueue',
    'IntegrationErrorLog',
    'OwnerNotice',
    'PatchRun',
    'PrintTemplate',
    'SourceFileLink',
  ],
};

const OUT_SETTINGS: { [why: string]: { [single: string]: string[] } } = {
  'approvals, rules and sign-ins: a plan of its own': {
    AccountingSettings: [
      'requirePostingApproval',
      'requireSecondApprover',
      'purchaseOrderApprovalAbove',
      'ownerApproverName',
      'agentDraftsFor',
      'approvalOrigin',
      'approvalRpId',
      'approvalProxyCert',
      'passkeyChainId',
      'recoveryPublicKey',
    ],
    SystemSettings: ['agentKeyAlways'],
  },
  'the record itself, or which file this is': {
    SystemSettings: [
      'version',
      'companyCopy',
      'ledgerRecord',
      'minAppVersion',
      'instanceId',
    ],
  },
  'shows, hides or fills in something; no figure is read from it': {
    AccountingSettings: [
      'fullname',
      'bankName',
      'email',
      'salesPaymentTermDays',
      'purchasePaymentTermDays',
      'enableInventory',
      'enablePriceList',
      'enableInvoiceReturns',
      'enableFormCustomization',
      'enableERPNextSync',
      'enableLead',
      'enablePricingRule',
      'enableItemEnquiry',
      'enableLoyaltyProgram',
      'enableCouponCode',
      'enableitemGroup',
      'enablePointOfSaleWithOutInventory',
      'enablePartialPayment',
      'setupComplete',
    ],
    InventorySettings: [
      'defaultLocation',
      'enableBarcodes',
      'enableBatches',
      'enableSerialNumber',
      'enableUomConversions',
      'enablePointOfSale',
      'stockAccountNotice',
    ],
    SystemSettings: [
      'dateFormat',
      'hideGetStarted',
      'allowFilterBypass',
      'removeFilter',
      'locale',
      'displayPrecision',
      'darkMode',
      'displayTermsAndConditions',
      'tellOwner',
    ],
  },
};
const SINGLES_OUT = [
  'ApproverKey',
  'Defaults',
  'ERPNextSyncSettings',
  'GetStarted',
  'Misc',
  'POSSettings',
  'SetupWizard',
];

/** Rows with a name that somebody, or a part of Pacioli, makes for them. */
const NAMES_KEPT: { [why: string]: string } = {
  'what the owner calls it, as an account; the docs say to name nobody there':
    'Account Tax Item ItemGroup FixedAsset AllocationSchedule AssessmentSchedule Fund LoyaltyProgram',
  'a hash, a number, or the document and row that it is of':
    'BankStatement BankStatementLine FixedAssetMatch StatementClassification DonorAcknowledgment DonorSettlementPurpose ContributionBenefit PurchasePaymentAnswer SingleValue',
};

/** Texts that are kept, each with why it can't tell who somebody is. */
const TEXTS_KEPT: { [why: string]: string } = {
  'a number, a day or a year, kept as text': `CustomsDeclarationLine.customsValue CustomsDeclarationLine.duty CustomsDeclarationLine.otherTaxes CustomsDeclarationLine.vat CustomsDeclarationLine.billShare CustomsSlip.vat CustomsSlip.duty CustomsSlip.otherTaxes FixedAssetMatch.entryAmount AllocationSchedule.startMonth TaxDepreciationFigure.taxYear TaxDepreciationFigure.amount PayrollRun.period HouseholdVatCut.period PartnershipAllocation.taxYear Form990PFFigure.fiscalYear Form990PFFigure.amount Form1120HCount.fromYear AssessmentSchedule.perUnit AssessmentSchedule.periodTotal TaxFilingChoice.value Received1099.taxYear Received1099.amount ScheduleCChoice.taxYear AnnualFiling.year CitReturnChoice.year CooperativeMark.amount CooperativeYearStatement.fiscalYear FctReturnChoice.year VndRate.rate VndStatementRate.fiscalYear VndStatementRate.key VndStatementRate.value VndStatementRate.books VatReturnFiling.period VatReturnFiling.filedOn VatReturnFiling.figures VatReturnFiling.refersTo`,
  "the number of an account or a document, or a code of Pacioli's or the law's": `CustomsDeclaration.declarationNo CustomsDeclarationLine.billLine Account.accountNumber Item.itemCode Item.hsnCode ItemGroup.hsnCode SingleValue.fieldname AuditRecord.run AuditRecord.source AuditRecord.referenceType AuditRecord.targetType BankStatement.currency BankStatementLine.currency FixedAssetMatch.entry FixedAssetMatch.account StatementClassification.line OrganizationTypeChange.fromType OrganizationTypeChange.toType CooperativeCharter.useMeasureAccount CooperativeFund.account Fund.balanceAccount Fund.interfundAccount Fund.operatingInterfundAccount DonorSettlementPurpose.sourceType ContributionBenefit.referenceType Form1120HCount.line AssessmentRun.document TaxDetail.jurisdiction Received1099.entry CooperativeMark.document CooperativeMark.line CooperativeMark.account CooperativeMark.item CooperativeYearStatement.entry HouseholdOwnerAnswer.referenceType PurchasePaymentAnswer.invoice VndRate.referenceType`,
  'what the owner calls something, never a person: an account, a fund, a programme': `Account.label LoyaltyPointEntry.loyaltyProgram LoyaltyPointEntry.loyaltyProgramTier CooperativeFund.fundName`,
  'a setting; those that say who the company is are left out by name': `SingleValue.value`,
};

const every = COUNTRIES.flatMap((country) =>
  Object.values(getSchemas(country, [])).flatMap((s) => (s ? [s] : []))
);
const again = (names: string[]) =>
  names.filter((n, i) => names.indexOf(n) !== i);

test('361: each table is in the record, or left out for a reason', (t) => {
  const tables = new Set(every.filter((s) => !s.isSingle).map((s) => s.name));
  const inIt = RECORD_TABLES as readonly string[];
  const out = Object.values(OUT).flat();
  t.deepEqual(
    [...tables].filter((n) => !inIt.includes(n) && !out.includes(n)),
    [],
    'nobody decided on these: see the top of this file'
  );
  t.deepEqual(again([...inIt, ...out]), [], 'none is in both, or twice');
  t.deepEqual(
    [...inIt, ...out].filter((n) => !tables.has(n)),
    [],
    'each of them is a table'
  );
  // A list that only names its parent would miss what is in the lines.
  const lines = every.flatMap((s) =>
    s.isSingle || !(BOOK_TABLES as readonly string[]).includes(s.name)
      ? []
      : s.fields.flatMap((f) =>
          f.fieldtype === 'Table' && !inIt.includes(f.target) ? [f.target] : []
        )
  );
  t.deepEqual(
    [...new Set(lines)],
    ['CollectionRulesItems'],
    'the lines of what is in it are in it too'
  );
  t.end();
});

test('361: what has lines in the record is a kind that it knows', (t) => {
  const of = every.flatMap((s) =>
    s.fields.flatMap((f) =>
      f.fieldtype === 'Table' &&
      (BOOK_TABLES as readonly string[]).includes(f.target)
        ? [`${s.name}.${f.target}`]
        : []
    )
  );
  t.ok(of.includes('AccountingSettings.ExportLut'), 'settings have some too');
  t.deepEqual(
    [...new Set(of)].filter((n) => !isKnownKind(n.split('.')[0])),
    [],
    'else its lines are said without the name of what they are of'
  );
  t.end();
});

test('361: each setting is in the record, or left out for a reason', (t) => {
  const outOf = (single: string) =>
    Object.values(OUT_SETTINGS).flatMap((of) => of[single] ?? []);
  const open = new Set<string>();
  const there = new Set<string>();
  for (const s of every) {
    if (!s.isSingle || SINGLES_OUT.includes(s.name)) continue;
    for (const { fieldname, fieldtype } of s.fields) {
      // Its lines are rows of a table, which is asked for above.
      if (fieldtype === 'Table') continue;
      there.add(`${s.name}.${fieldname}`);
      const inIt = !!BOOK_SETTINGS[s.name]?.includes(fieldname);
      if (inIt === outOf(s.name).includes(fieldname))
        open.add(`${s.name}.${fieldname}`);
    }
  }
  // Of these one setting is in it, and the others are how a print looks.
  t.deepEqual(
    [...open].filter((n) => !n.startsWith('PrintSettings.')),
    [],
    'nobody decided on these, or twice: see the top of this file'
  );
  t.deepEqual(
    Object.entries(BOOK_SETTINGS)
      .flatMap(([single, names]) => names.map((n) => `${single}.${n}`))
      .filter((n) => !there.has(n)),
    [],
    'each of them is a setting'
  );
  t.end();
});

test('361: a person is in the record only as a hash', (t) => {
  const OF_ITSELF = new Set(
    `name image created createdBy modified modifiedBy idx parent
    parentSchemaName parentFieldname`.split(/\s+/)
  );
  const isText = new Set(['Data', 'Text', 'AutoComplete', 'DynamicLink']);
  const because = Object.values(TEXTS_KEPT).flatMap((s) => s.split(/\s+/));
  const texts = new Set<string>();
  const links = new Set<string>();
  const names = new Set<string>();
  for (const s of every)
    for (const f of (BOOK_TABLES as readonly string[]).includes(s.name)
      ? s.fields
      : []) {
      const c = f.fieldname;
      names.add(c).add(`${s.name}.${c}`);
      if (OF_ITSELF.has(c) || !isWithValue(s.name as 'Party', c)) continue;
      if (isText.has(f.fieldtype)) texts.add(`${s.name}.${c}`);
      const target = (f as { target?: string }).target ?? '';
      if (hasPrivateName(target) || target === 'Lead')
        links.add(`${s.name}.${c}`);
    }
  t.deepEqual(
    [...texts].filter((c) => !because.includes(c)),
    [],
    'a text that is kept: can somebody write in it who a person is?'
  );
  t.deepEqual(
    because.filter((c) => !texts.has(c)),
    [],
    'none is there for nothing'
  );
  t.deepEqual([...links], [], 'the name of a customer, a flat, an address');
  const byHand = every.filter(
    (s) =>
      (BOOK_TABLES as readonly string[]).includes(s.name) &&
      !s.isChild &&
      !['autoincrement', 'random'].includes(s.naming ?? '') &&
      !hasPrivateName(s.name)
  );
  const named = Object.values(NAMES_KEPT).flatMap((s) => s.split(' '));
  t.deepEqual(
    [...new Set(byHand.map((s) => s.name))].sort(),
    [...named].sort(),
    'whose name is in it: can it be a person’s, or made of one?'
  );
  t.deepEqual(
    [...WITH_VALUE].filter((c) => !names.has(c)),
    [],
    'each is a column'
  );
  for (const c of `taxId tin gstin legalRegistrationNumber email phone address
    exemptionCertificate`.split(/\s+/))
    t.notOk(isWithValue('Party', c), `Party.${c}`);
  for (const c of ['companyName', 'taxId', 'gstin', 'peppolId', 'address'])
    t.notOk(isWithValue('SingleValue', 'value', c), c);
  t.ok(isWithValue('SingleValue', 'value', 'fiscalYearStart'));
  t.end();
});
