/**
 * Invoice write tools (sales and purchase) and submit_document.
 *
 * create_draft_* and update_draft_invoice build the document through the
 * SalesInvoice / PurchaseInvoice model (formulas, validations) but never
 * submit it: a draft posts nothing.
 *
 * submit_document (and submit_batch, which runs the same posting for each
 * document of an approved batch) is the only tool that posts anything to the
 * ledger, and only with an approval, single or batch, whose content hash
 * matches the document as it is now (see agent-tools/approvals.ts and
 * agent-tools/batches.ts).
 *
 * The models fill several fields from master data (item price, item tax
 * template, auto-payment). Agents must state rate and tax explicitly; the
 * tool sets them, then checks the stored document carries exactly what was
 * asked.
 */
import { withControlFindings } from '../controls/findings';
import { invoicedAgainField } from '../invoicedAgain';
import { leavesOutField } from '../leavesOut';
import { moreThanLeftField } from '../moreThanLeft';
import {
  InvoiceDiscount,
  applyInvoiceDiscount,
  discountField,
  discountFrom,
  discountInput,
  discountIssues,
  discountProblems,
} from '../invoiceDiscount';
import { dimensionInputs } from '../dimensionInputs';
import {
  assertStoredLinesUnique,
  checkRowDimensions,
  repeatedLineIssues,
  setLineDimensions,
} from '../lineDimensions';
import { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { furtherBillProblem } from 'models/inventory/billedAgain';
import { discountPastReceipt } from 'models/inventory/discountPastReceipt';
import { severalPrices } from 'models/inventory/billInParts';
import { keepsOfCancel } from 'models/inventory/costsTaken';
import { dimensionKey } from 'models/inventory/lineAllocation';
import { Doc } from 'fyo/model/doc';
import { DEFAULT_USER } from 'fyo/utils/consts';
import { Money } from 'pesa';
import {
  POSTABLE_SCHEMAS,
  approvalContent,
  assertNotRefusedForGood,
  approvalForPosted,
  contentMatches,
  describeApproval,
  documentHash,
  getApproval,
  listApprovalRecords,
  markConsumed,
} from '../approvals';
import { BATCH_ITEM_ID, batchItemForPosted, consumeApprovalRef, getBatchItem, matchesOfPosted, tillSessionPosting } from '../batches';
import { saidKeepsCost } from '../keepsCost';
import { cancelRefusal } from '../outflowsPostable';
import {
  assertCouponNotHeld,
  couponShortWords,
  couponsShortOf,
} from '../till/couponUses';
import { judgeTillPrices, noProofWords, notePaid } from '../till/salePriced';
import type { PricePaid } from '../till/salePriced';
import { keepingCoupons } from 'models/baseModels/Invoice/couponsKept';
import { approvalRefFor, refusalFor } from '../postingGate';
import { AgentToolError, FieldIssue, fieldError, toAgentToolError, validationError } from '../errors';
import { RestrictionError } from 'models/baseModels/DonorRestriction/restrictions';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import {
  MEMBER_TRANSACTION,
  MemberTransaction,
} from 'models/cooperative/memberTransaction';
import { LINE_PURPOSE } from 'models/cooperative/linePurposes';
import { linePurposeInput, linePurposeIssues } from '../linePurpose';
import { organizationTypeOn } from 'models/organizationType';
import { counterpartOf } from 'models/baseModels/Tax/counterpartTax';
import { TaxSide, taxSideOf } from 'models/baseModels/Tax/taxSide';
import { returnProblem } from 'models/inventory/stockReturn';
import { ModelNameEnum } from 'models/types';
import {
  JOURNAL_ENTRY,
  PAYMENT,
  PURCHASE_INVOICE,
  SALES_INVOICE,
  companyCurrency,
  conflict,
  loadDoc,
  loadRaw,
  roundLine,
  serializeInvoice,
  serializeJournalEntry,
} from '../helpers';
import { microGroupOnDeducts } from '../micro';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import {
  assertSaleInCut,
  deliveredOnInput,
  deliveredOnIssues,
  deliveredOnLines,
  deliveredOnRemoved,
  deliveredOnSaid,
} from '../vatCut';
import type { CallHandle } from '../store';
import { WriteTool } from '../types';
import { vatCutInvoicedBeforeField } from '../vatCutInvoicedBefore';
import { noDeductionOn } from '../vatNotDeducted';
import {
  ASK_ITEM,
  askAccountant,
  deliveredBefore,
  itemStep,
  itemsWithVat,
  whyNoVat,
} from '../vatOnDirectSale';
import { paymentSubmitResult } from './payments';
import { assertSettlementCovered } from './settlement';
import {
  assertNoPostedInvoiceFrom,
  assertTransferWithinInvoice,
} from '../stockLinkView';
import { customerExemptNow } from '../exemptionMoved';
import { taxSetSince } from '../taxLeftOut';
import { invoicedBeforeField, leftLaterField } from '../fuelVat';
import { postedWithoutTax } from '../itemTaxNow';
import { recordCancelRefusal, recordSubmitRefusal } from '../lapse';
import {
  countsAsExempt,
  customerExemption,
  exemptDefaultTax,
} from '../taxExemption';
import { assertNotTillDocument } from '../till/tillWall';
import {
  fixedAssetLinesField,
  lineAccountInput,
  saleLineAccountInput,
  lineAccountIssues,
  lineAccountUpdateInput,
  LineOnDraft,
} from '../lineAccount';
import { assertDeferredLines, deferredLinesField } from '../deferredLine';
import { DRAFTED_BEFORE, draftedBefore } from '../draftedBefore';
import { assertNoPrepaidDiscount, prepaidLinesField } from '../prepaidLine';
import { disabledAccountMessage } from '../imports/accounts';
import { normalizeNumber, normalizeSeries } from '../imports/vatInvoices';
import { areParts, restOf } from '../imports/vatInvoices';
import { againstPaper } from '../partOfInvoice';
import { KeyedInvoice, vatInvoicesInBooks } from '../vatInvoicesInBooks';
import { priceListIssue, priceListRateFor } from './priceLists';
import {
  codesByRule,
  amountLimitOnLineRate,
  PricingRead,
  pricingDrift,
  pricingDriftFacts,
  readPricing,
  RuleEffect,
  ruleExpectation,
} from './pricingApply';
import { withDbTransaction } from 'models/dbTransaction';
import {
  onRevenueSince,
  saleDay,
  saleVatOn,
} from 'models/regionalModels/vn/deliveryDay';
import type { SaleDay } from 'models/regionalModels/vn/deliveryDay';
import { shipmentDay, stateDeliveredOn } from 'models/regionalModels/vn/vatCut';
import { defaultGstExportFor } from 'models/regionalModels/in/exports';
import type { GstExportType } from 'models/regionalModels/in/exports';
import { loyaltyAmountOf, redeemableLoyaltyPoints } from 'models/helpers';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { LineUnit, isWholeUnit, lineUnitFor } from './units';
import { isStockSchema, serializeStockDocument } from './stock';
import { documentRate, vndRateInput } from '../vndRate';
import {
  answersToTellAfterCancel,
  answersToTellIfBrokenOff,
  assertAnswersKnownOf,
  assertAnswersKnownToCancel,
} from '../asking/beside';
import { companyPartyAccounts } from './tillSettings';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

type InvoiceSchema = typeof SALES_INVOICE | typeof PURCHASE_INVOICE;

const SIDES = {
  SalesInvoice: {
    partyRoles: ['Customer', 'Both'],
    partyNoun: 'a Customer or Both',
    itemFor: ['Sales', 'Both'],
    itemVerb: 'sold',
    accountType: 'Receivable',
    accountField: 'receivableAccount',
  },
  PurchaseInvoice: {
    partyRoles: ['Supplier', 'Both'],
    partyNoun: 'a Supplier or Both',
    itemFor: ['Purchases', 'Both'],
    itemVerb: 'bought',
    accountType: 'Payable',
    accountField: 'payableAccount',
  },
} as const;

const lineFields = (side: 'sales' | 'purchase' | 'any') => ({
  item: s.string({ max: 200, description: 'Item name (see create_item).' }),
  quantity: s.quantity(
    side === 'sales'
      ? 'Quantity sold, > 0.'
      : side === 'purchase'
      ? 'Quantity bought, > 0.'
      : 'Quantity, > 0.'
  ),
  rate: s.optional(
    s.money({
      description: `Unit ${
        side === 'sales'
          ? 'price'
          : side === 'purchase'
          ? 'cost'
          : 'price or cost'
      } before tax in the invoice's currency (the party's currency: the company currency unless the party has another), e.g. "450.00". Required, unless the document names a priceList with a rate for this item: then the line takes that rate. The item master price is never applied.`,
    })
  ),
  tax: s.nullable(
    s.string({ max: 200 }),
    'Tax template name for this line (see get_company_context.taxTemplates), or null for no tax. Required. If the item carries a default tax template, the core always applies a template to that line, so null is refused for such items. One exception, in the United States: a sales invoice that counts as exempt from sales tax can have such a line without tax. Pass null only when the Human said that the customer\'s certificate covers this line; only a person can then approve the sale (a Delegate can\'t).'
  ),
  description: s.optional(s.string({ max: 2000 })),
  unit: s.optional(
    s.string({
      max: 100,
      description:
        'Unit the quantity and rate are in (see get_item_units), e.g. "Box". Default: the item\'s stock unit. In another unit the line is stored in the stock unit: quantity × factor, rate ÷ factor (the line\'s inUnit shows it as given).',
    })
  ),
});

/**
 * #42 P4: `dimensions` adds the line's costCenter and project (invoices and
 * orders; a quote's lines don't take them: a quote never posts).
 */
export const lineSpec = (side: 'sales' | 'purchase' | 'any', dimensions = false) =>
  s.object({ ...lineFields(side), ...(dimensions ? dimensionInputs : {}) });

/**
 * #90 (agent r219, on core2 r169b; Product/UX words-r219): a sales line's
 * donor restriction. The rules are the core's (assertInvoiceRestrictions,
 * at save and at the request); the tool only names an unknown one.
 */
const restrictionInput = {
  donorRestriction: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#90, a US nonprofit pack company only: the donor restriction this sales line's gift belongs to (list_donor_restrictions). Name one only when the donor restricted the gift, to a purpose or a time; an unrestricted gift leaves it out. Matched whatever its case; the line stores the restriction's own name. On an income line it makes the line *with donor restrictions*. Refused on any other line, on a purchase invoice, on a retired restriction, and with the invoice's discount, a discount on this line (a pricing rule's too), or a loyalty redemption on the invoice; enter the line at the amount actually given. A line without restrictions on the same invoice may still take its own discount. Never leave a restriction out to get past a refusal: it's the donor's condition on the gift. If a refusal leaves no way to keep it, ask the owner. update_draft_invoice replaces the lines: give it again on each line that keeps it. A credit note (create_draft_credit_note) keeps it.",
      })
    )
  ),
};

/**
 * #90 (agent r219): the core's restriction refusal at save, on the tool's own
 * field: `items[i].donorRestriction` / `.quantity`, an invoice-wide one bare
 * (the loyalty redemption as this tool calls it).
 */
function restrictionOnItems(err: unknown): never {
  if (!(err instanceof RestrictionError)) throw err;
  const whole: Record<string, string> = {
    discountAmount: 'discountAmount',
    discountPercent: 'discountPercent',
    loyaltyPoints: 'redeemLoyaltyPoints',
  };
  const field = err.field
    ? whole[err.field] ??
      (err.line !== undefined ? `items[${err.line}].${err.field}` : undefined)
    : undefined;
  const mapped = toAgentToolError(err);
  throw new AgentToolError(mapped.code, mapped.message, {
    ...(mapped.details ?? {}),
    ...(field ? { field } : {}),
  });
}

export const MEMBER_TRANSACTION_HELP =
  '#113, a Vietnamese cooperative (preview): whether this invoice is business with members, "internal" (with an official member under the cooperative\'s agreement, Law on Cooperatives 2023 Art. 4), or with others, "external". Omitted: internal when the party is an official member on the invoice date, else external. "internal" for a party who isn\'t an official member that day is refused (BUSINESS_RULE_VIOLATION, details.reason MEMBER_TRANSACTION_NOT_MEMBER, params party, date, memberKind); an official member\'s invoice may be "external". Refused for a company that isn\'t a cooperative on the invoice date (details.issues[0].code NOT_A_COOPERATIVE). Part of the approved content: changing it after approval makes the approval stale. The result shows memberTransaction and memberTransactionLabel.';

const salesFields = {
  party: s.string({ max: 200, description: 'Customer name (role Customer or Both).' }),
  date: s.date('Invoice date, YYYY-MM-DD. Required; there is no "today" default.'),
  items: s.array(s.object({ ...lineFields('sales'), ...saleLineAccountInput, ...dimensionInputs, ...restrictionInput, ...linePurposeInput }), {
    min: 1,
    max: 200,
  }),
  receivableAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Receivable account debited on submit. Defaults to the party's default receivable account (returned in the result).",
    })
  ),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for a party whose currency is not the company's (a foreign-currency invoice), and then required (for one in VND on books kept in another currency: vndRate instead): the company-currency amount of one unit of the invoice's currency, as the caller has it (e.g. the rate on the contract or the customs declaration). Pacioli never picks a rate. Each ledger row posts at round(amount × rate).",
    })
  ),
  ...vndRateInput('an invoice'),
  terms: s.optional(s.string({ max: 5000 })),
  dueDate: s.optional(
    s.date(
      "#45: when payment is due, YYYY-MM-DD, on or after the invoice date. Default: the invoice date plus the party's payment terms (paymentTermDays), else the company's for the side (update_accounting_settings), else none. A date or party change recomputes it; giving dueDate sets it."
    )
  ),
  priceList: s.optional(
    s.string({
      max: 140,
      description:
        "Price list (see list_price_lists) a line without a rate takes its rate from. Lines with a rate keep it. The result says, per line, which rate was used and the list's rate.",
    })
  ),
  coupons: s.optional(
    s.array(s.string({ max: 60 }), {
      max: 10,
      description:
        'Coupon codes for coupon-only pricing rules (#15). Needs enablePricingRule and enableCouponCode in update_accounting_settings. A code the core does not apply is refused. Issue 327: COUPON_HELD_BY_TILL (details.reason) when its last uses are held by sales waiting at a till: draft without the coupon, or tell the owner; raise its limit only when they ask for it.',
    })
  ),
  gstExport: s.optional(
    s.enum(
      ['WPAY', 'WOPAY', 'none'] as const,
      "India (#52): whether this sales invoice is an export: \"WPAY\" (with payment of IGST), \"WOPAY\" (under a letter of undertaking or bond), \"none\" (not an export). Omitted: the company's defaultExportType when the customer's billing address is outside India, else none. An export goes to GSTR-1 table 6A and GSTR-3B 3.1(b); the core refuses to post one unless the billing address is abroad (EXPORT_ADDRESS_NOT_FOREIGN), every line's tax is IGST only (WOPAY: at 0%, IGST-0; WPAY: above 0) (EXPORT_TAX_MISMATCH), and, for WOPAY, a LUT is recorded for the invoice date (EXPORT_LUT_MISSING; update_accounting_settings exportLuts). Record the shipping bill with set_shipping_bill. India companies only."
    )
  ),
  redeemLoyaltyPoints: s.optional(
    s.int({
      min: 1,
      max: 100000000,
      description:
        "#16: loyalty points to redeem on this invoice (the customer's program and balance; get_customer_loyalty). Their value comes off the grand total and is debited to the program's expense account. Sales invoices only.",
    })
  ),
  propertyUnit: s.optional(
    s.string({
      max: 140,
      description:
        "#104 P3a: a homeowners' association's unit this invoice bills (list_property_units). The party must be its unit owner on the invoice date: else UNIT_OWNER_MISMATCH, or UNIT_NO_OWNER before its first owner (on party / propertyUnit).",
    })
  ),
  // #113 C5 (task m113): a Vietnamese cooperative's mark (C2).
  memberTransaction: s.optional(
    s.enum(
      ['internal', 'external'] as const,
      MEMBER_TRANSACTION_HELP
    )
  ),
  // Issue 245 (task dw1): a discount off the whole invoice, before tax.
  ...discountInput,
  ...deliveredOnInput,
};

const peppolFields = {
  receivedByPeppol: s.optional(
    s.boolean(
      'Singapore purchases: received through Peppol; signed with the invoice.'
    )
  ),
  supplierDocumentUuid: s.optional(
    s.nullable(
      s.string({
        min: 1,
        max: 36,
        description:
          'Singapore purchases: supplier document UUID, distinct from Pacioli documentUuid.',
      })
    )
  ),
};
// Issue 238: the supplier's own bill number, every country.
const SUPPLIER_REFERENCE_HELP =
  "Purchase invoices: the number printed on the supplier's own bill (e.g. \"INV-00457\"), stored as typed; null or \"\" clears it. Signed with the approval only when set, so changing it after the request makes the approval stale. Never refused for repeating: the same supplier with the same number (compared as letter and digit runs, leading zeros dropped, so \"INV-00457\", \"inv 457\" and \"A01\"/\"A-1\" meet) is what the duplicate-bill check (issue 237) reports as a finding, never an error (`controlFindings` in this tool's answer, get_control_findings). Not for sales invoices (VALIDATION_ERROR).";
const invoiceDateInput = {
  invoiceDate: s.optional(
    s.nullable(
      s.date(
        "Issue 258, a company in Vietnam: the date printed on the supplier's invoice, YYYY-MM-DD, when it isn't `date` (a December invoice entered in January). It decides whether 8% VAT still applied. Shown and signed with the approval when set, so give it before request_approval: changing it afterwards makes the approval stale. null clears it."
      )
    )
  ),
};
/** Issue 242: the seller's VAT invoice, as the imports store it (#240). */
export const vatInvoiceInput = {
  invoiceSeries: s.optional(
    s.string({
      max: 40,
      description:
        "Issue 242, a company in Vietnam: the series (ký hiệu) of the seller's VAT invoice, with or without the template digit (1C26TAA or C26TAA). Stored without spaces, in capitals. Give it with invoiceNumber. A bill already in the books for the same seller's tax code, series (either way) and number, from a list, an expense receipt, a goods receipt or typed, is refused as CONFLICT with details.document; a cancelled one doesn't count. Leave both out when the bill has no VAT invoice (update_draft_invoice then keeps what the draft has). Signed with the approval only when set (issue 340), as invoiceNumber is, so changing either after the request makes the approval stale.",
    })
  ),
  invoiceNumber: s.optional(
    s.string({
      max: 40,
      description:
        'Issue 242: the number (số hóa đơn) of that VAT invoice, with invoiceSeries. Leading zeros are dropped (0000100 is 100).',
    })
  ),
};
export const partOfInvoiceInput = {
  partOfInvoice: s.optional(
    s.boolean(
      "Issue 340: true when this bill is another part of a supplier's VAT invoice that the books already have a bill for: the invoice shows several deliveries, each with a goods receipt, and this bill is made from one of them; or (issue 465) this bill is the rest of the invoice, what has no goods receipt: a service, or units that never came. One such rest an invoice, with partOfInvoiceTotal. Give partOfInvoiceTotal with it every time. Only when you see that on the invoice or the Human has read it there, never to get past a CONFLICT. Needed once, when the bill first gets the invoice's number. The answer's `partOfInvoice` names all the parts and what they come to together: repeat it to the Human, who compares it with the paper."
    )
  ),
  partOfInvoiceTotal: s.optional(
    s.money({
      description:
        "Issue 465: with partOfInvoice, the total to pay printed on that VAT invoice, VAT included, for all its parts: read it on the invoice, never add it up from the bills. Required for every further bill of the invoice, so that a second one for goods that aren't on it is noticed. Refused when the bills with this number come to more; `invoiceStillMisses` says when they come to less. Not stored: give it again when you change such a draft's lines.",
    })
  ),
};
const billFields = {
  ...invoiceDateInput,
  supplierReference: s.optional(
    s.nullable(s.string({ min: 0, max: 140, description: SUPPLIER_REFERENCE_HELP }))
  ),
};
const purchaseFields = {
  ...peppolFields,
  ...billFields,
  // Issue 253: Vietnam only (DISCOUNT_SALES_ONLY).
  ...discountInput,
  party: s.string({ max: 200, description: 'Supplier name (role Supplier or Both).' }),
  date: s.date('Bill date, YYYY-MM-DD. Required; there is no "today" default.'),
  items: s.array(s.object({ ...lineFields('purchase'), ...lineAccountInput, ...dimensionInputs, ...linePurposeInput }), {
    min: 1,
    max: 200,
  }),
  payableAccount: s.optional(
    s.string({
      max: 200,
      description:
        "Payable account credited on submit. Defaults to the party's default payable account (returned in the result).",
    })
  ),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for a party whose currency is not the company's (a foreign-currency invoice), and then required (for one in VND on books kept in another currency: vndRate instead): the company-currency amount of one unit of the invoice's currency, as the caller has it (e.g. the rate on the contract or the customs declaration). Pacioli never picks a rate. Each ledger row posts at round(amount × rate).",
    })
  ),
  ...vndRateInput('an invoice'),
  terms: s.optional(s.string({ max: 5000 })),
  dueDate: s.optional(
    s.date(
      "#45: when payment is due, YYYY-MM-DD, on or after the invoice date. Default: the invoice date plus the party's payment terms (paymentTermDays), else the company's for the side (update_accounting_settings), else none. A date or party change recomputes it; giving dueDate sets it."
    )
  ),
  priceList: s.optional(
    s.string({
      max: 140,
      description:
        "Price list (see list_price_lists) a line without a rate takes its rate from. Lines with a rate keep it. The result says, per line, which rate was used and the list's rate.",
    })
  ),
  // #113 C5 (task m113): a Vietnamese cooperative's mark (C2).
  memberTransaction: s.optional(
    s.enum(
      ['internal', 'external'] as const,
      MEMBER_TRANSACTION_HELP
    )
  ),
  ...vatInvoiceInput,
  ...partOfInvoiceInput,
};

const salesInput = s.object({ ...writeFields, ...salesFields });
const purchaseInput = s.object({ ...writeFields, ...purchaseFields });

export interface InvoiceContent {
  /** Issue 238: the supplier's bill number (purchase only); null clears. */
  supplierReference?: string | null;
  /** Issue 258: the supplier's invoice's own date (Vietnam); null clears. */
  invoiceDate?: string | null;
  /** Issue 258: when a sale was delivered (stateDeliveredOn). */
  deliveredOn?: string;
  /**
   * Issue 407: a sale that counts as exempt from sales tax, whose lines
   * somebody stated: `tax: null` then holds for an item with a default tax.
   */
  isExemptSale?: boolean;
  /** Issue 407: the draft takes over its customer's mark, or that it has none. */
  takesMark?: { its: { certificate: string | null } | null };
  /** Issue 407: a draft without the mark that its customer has by now. */
  isDraftUnmarked?: boolean;
  /** Issue 321: an item's posted shipment's day, on a draft of one. */
  shippedOn?: Map<string, string>;
  /** Issue 371: items that the draft's receipt has at several prices. */
  atPrices?: Set<string>;
  receivedByPeppol?: boolean;
  supplierDocumentUuid?: string | null;
  party: string;
  date: string;
  items: {
    item: string;
    quantity: number;
    /** Filled from `priceList` by validateContent when not given. */
    rate?: string;
    tax: string | null;
    description?: string;
    /** #17: the unit quantity and rate are in; default the stock unit. */
    unit?: string;
    /** #17: set by validateContent when `unit` is another unit. */
    conversion?: LineUnit;
    /**
     * Issue 190: a line copied from another document (a quote) keeps that
     * line's unit and factor, whatever the item's conversion is by now.
     */
    copiedUnit?: LineUnit;
    /** #42 P4: the line's cost centre and project, when given. */
    costCenter?: string | null;
    project?: string | null;
    /** #90 (agent r219): a sales line's donor restriction, when given. */
    donorRestriction?: string | null;
    /** Issue 265: what a cooperative's line is for, when given. */
    cooperativePurpose?: string;
    /** Issue 381: a purchase line's own account; null: its item's. */
    account?: string | null;
  }[];
  /** Issue 381: the lines and the receipt of the draft being changed. */
  onDraft?: LineOnDraft[];
  receipt?: string | null;
  account?: string;
  exchangeRate?: string;
  /** Issue 276: as given; validateContent sets exchangeRate from it. */
  vndRate?: string;
  /** Issue 276: the rate of the draft being changed, when it is in VND. */
  storedRate?: number | null;
  terms?: string;
  /** #45: the due date given (else the core's: date + payment terms). */
  dueDate?: string;
  /** #14: the price list lines without a rate take theirs from. */
  priceList?: string;
  /** #15: coupon codes (sales only). */
  coupons?: string[];
  /** #104 P3a: the unit a sales invoice bills (an association's). */
  propertyUnit?: string;
  /** Issue 242: the seller's VAT invoice, normalized by validateContent. */
  invoiceSeries?: string;
  invoiceNumber?: string;
  /** #113 C5: a cooperative's mark, when given (else the core's). */
  memberTransaction?: MemberTransaction;
  /** #15: what the core's pricing rules did, read by checkInvoice. */
  pricing?: PricingRead;
  /** #16: loyalty points to redeem (sales invoices). */
  redeemLoyaltyPoints?: number;
  /** Issue 245: a discount off the whole invoice, before tax (issue 253: a bill's in Vietnam too). */
  discount?: InvoiceDiscount;
  /** Issue 245: as given; only false is accepted (DISCOUNT_AFTER_TAX_NOT_HERE). */
  discountAfterTax?: boolean;
  /**
   * #52, India sales invoices: as given (WPAY, WOPAY, none, or omitted);
   * validateContent resolves it to the value to store (null: not an
   * export), the party's default when omitted.
   */
  gstExport?: GstExportType | 'none' | null;
}

/** #14: which rate each line got, and the price list's rate for it. */
export interface LineRate {
  line: number;
  item: string;
  unit: string;
  rate: string;
  source: 'stated' | 'priceList' | 'pricingRule';
  priceListRate: string | null;
  /** #15: the pricing rule the core applied to the line, if any. */
  pricingRule?: string | null;
  /** #15: the rate the agent stated, when a rate rule replaced it. */
  statedRate?: string;
  ruleEffect?: RuleEffect;
}

function contentFrom(schemaName: InvoiceSchema, input: Record<string, unknown>): InvoiceContent {
  const accountField = SIDES[schemaName].accountField;
  return {
    supplierReference: input.supplierReference as string | null | undefined,
    invoiceDate: input.invoiceDate as string | null | undefined,
    deliveredOn: input.deliveredOn as string | undefined,
    receivedByPeppol: input.receivedByPeppol as boolean | undefined,
    supplierDocumentUuid: input.supplierDocumentUuid as string | null | undefined,
    party: input.party as string,
    date: input.date as string,
    items: input.items as InvoiceContent['items'],
    account: (input[accountField] ?? input.account) as string | undefined,
    exchangeRate: input.exchangeRate as string | undefined,
    vndRate: input.vndRate as string | undefined,
    terms: input.terms as string | undefined,
    dueDate: input.dueDate as string | undefined,
    priceList: input.priceList as string | undefined,
    coupons: input.coupons as string[] | undefined,
    redeemLoyaltyPoints: input.redeemLoyaltyPoints as number | undefined,
    gstExport: input.gstExport as InvoiceContent['gstExport'],
    propertyUnit: input.propertyUnit as string | undefined,
    memberTransaction: input.memberTransaction as
      | MemberTransaction
      | undefined,
    invoiceSeries: input.invoiceSeries as string | undefined,
    invoiceNumber: input.invoiceNumber as string | undefined,
    discount: discountFrom(input),
    discountAfterTax: input.discountAfterTax as boolean | undefined,
  };
}

/** The items on these documents' lines. */
async function itemsOn(fyo: Fyo, schemaName: string, name: string) {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['item'],
    filters: { parent: name },
  })) as { item: string }[];
  return new Set(rows.map((r) => r.item));
}

/**
 * Issue 465: goods from a receipt beside the rest of the invoice. The books
 * can't tell the rest from a bill for these goods that was typed by hand, so
 * an item on both is refused: they could come in twice.
 */
async function sameItems(
  fyo: Fyo,
  rest: KeyedInvoice | null,
  receipt: string | undefined
): Promise<string[]> {
  if (!rest || !receipt) return [];
  const billed = await itemsOn(fyo, 'PurchaseInvoiceItem', rest.name);
  const came = await itemsOn(fyo, 'PurchaseReceiptItem', receipt);
  return [...came].filter((item) => billed.has(item));
}

/** Issue 340: what to do about the bill that has the VAT invoice already. */
function onceWayOut(
  found: KeyedInvoice[],
  receipt: string | undefined,
  mayBePart: boolean,
  /** Issue 465: on both the bill without a receipt and the receipt. */
  both: string[]
): string {
  const [{ name, backReference: made }] = found;
  const loose = found.find((f) => !f.backReference);
  if (!receipt) {
    if (mayBePart)
      return `${found
        .map((f) => `${f.name} was made from ${String(f.backReference)}`)
        .join(
          ', '
        )}. If this is the same bill, don't enter it again. If the invoice also has what no goods receipt has, a service or units that never came, and this bill is only for that, call again with partOfInvoice: true and partOfInvoiceTotal, the invoice's own total with VAT. If goods came in with another receipt, make their bill from it with draft_invoice_from_receipt.`;
    if (loose && found.length > 1)
      return `${loose.name} is this invoice's bill for what has no goods receipt already, and an invoice has one such bill. ${
        Number(loose.submitted)
          ? 'If something is missing on it, tell the Human, whose accountant decides how to put it right.'
          : "If something is missing on it, add it there with update_draft_invoice and partOfInvoiceTotal, the invoice's own total with VAT."
      }`;
    return made
      ? `${name} was made from ${made}, so the invoice is entered: don't enter it again.`
      : "Check the number on the supplier's invoice; if it is right, don't enter it again.";
  }
  // Not left to the core, which may bill a receipt again (a debit note's
  // units): never with the number that has billed it.
  const same = found.find((f) => f.backReference === receipt);
  if (same)
    return `${same.name} was made from ${receipt} with this number, so the invoice is entered: don't enter it again. If the supplier has billed these goods anew, that invoice has a number of its own.`;
  if (mayBePart)
    return `${found
      .map((f) =>
        f.backReference
          ? `${f.name} was made from ${f.backReference}`
          : `${f.name} has no goods receipt`
      )
      .join(
        ', '
      )}, not from ${receipt}. Check the number on the supplier's invoice. ${
      loose
        ? `${
            Number(loose.submitted)
              ? `If ${loose.name} is for the goods of ${receipt} too, they may be in the books twice: don't draft a second bill, and tell the Human, whose accountant decides how to put it right.`
              : `If ${loose.name} is for the goods of ${receipt} too, discard_draft it, then call this again: a bill made from the receipt settles the goods received.`
          } If it has only what no goods receipt has, a service or units that never came, call again with partOfInvoice: true and partOfInvoiceTotal, the invoice's own total with VAT.`
        : `If the supplier's invoice itself covers the goods of ${receipt} as well, call again with partOfInvoice: true and partOfInvoiceTotal, the total to pay printed on the invoice, VAT included: read it there or ask the Human for it, never add it up from the bills. If it doesn't cover them, enter no bill for them with this number, and ask the Human whether the supplier sent another invoice for them. If they came in place of goods that went back, without a new charge, the accountant decides how to record them.`
    }`;
  const other = loose ?? found[0];
  const on = both.length ? ` It has ${both.join(', ')} too.` : '';
  // The goods' bill can have been cancelled, to be entered again.
  const order = both.length
    ? ` If it is only the rest of this invoice, units that never came: have ${
        Number(other.submitted) ? 'it cancelled' : 'it discarded'
      } first, then draft the bill for ${receipt} with this number, then the rest again with partOfInvoice: true and partOfInvoiceTotal.${
        Number(other.submitted)
          ? " If it can't be cancelled, as it is paid or on a filed return, the accountant decides."
          : ''
      }`
    : '';
  return Number(other.submitted)
    ? `${other.name} is posted and wasn't made from a receipt, so the goods of ${receipt} may be in the books twice.${on} Don't draft a second bill: tell the Human, whose accountant decides how to put it right.${order}`
    : `${other.name} is a draft that wasn't made from a receipt.${on} If it is the bill for ${receipt}, discard_draft it, then call this again: a bill made from the receipt settles the goods received.${order}`;
}

/**
 * Issue 242: refused when the books already hold the party's VAT invoice
 * (as the imports, #240); `except`, a draft moving to the party. Issue 340:
 * except as another part of it, `part`: a bill from a receipt of its own,
 * beside bills that all are; or (issue 465) with one of them that has no
 * receipt, the rest. Issue 425: always with the invoice's `total`. Returns the date
 * printed on the invoice as its other parts have it: one invoice has one date.
 */
export async function assertVatInvoiceOnce(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  party: string,
  invoiceSeries: string,
  invoiceNumber: string,
  {
    except,
    receipt,
    part,
    total,
    date,
  }: {
    except?: string;
    receipt?: string;
    part?: boolean;
    total?: string;
    date?: string;
  } = {}
): Promise<{ date?: string }> {
  const found = await vatInvoicesInBooks(
    fyo,
    schemaName,
    party,
    invoiceSeries,
    invoiceNumber,
    except
  );
  if (!found.length) return {};
  const all = [...found, { backReference: receipt ?? null }];
  const rest = schemaName === PURCHASE_INVOICE ? restOf(all) : null;
  const both = await sameItems(
    fyo,
    found.find((f) => f === rest) ?? null,
    receipt
  );
  const mayBePart = areParts(all) || (!!rest && !both.length);
  if (!part || !mayBePart)
    throw new AgentToolError(
      'CONFLICT',
      `the books already hold ${found
        .map((f) => f.name)
        .join(
          ', '
        )} for ${party}'s VAT invoice ${invoiceSeries} ${invoiceNumber}; nothing was saved. ${onceWayOut(
        found,
        receipt,
        mayBePart,
        both
      )}`,
      {
        field: 'invoiceNumber',
        document: found[0].name,
        ...(found.length > 1 ? { documents: found.map((f) => f.name) } : {}),
        invoiceSeries,
        invoiceNumber,
      }
    );
  // Issue 425: without it, a bill for goods that aren't on the invoice (new
  // ones for those that went back) got its number, and it was owed twice.
  if (!total)
    throw fieldError(
      'partOfInvoiceTotal',
      `is required for a further bill of an invoice${
        rest ? ', here with one part that has no goods receipt' : ''
      }: the total to pay printed at the foot of ${invoiceSeries} ${invoiceNumber}, VAT included, in the invoice's currency. Read it there or ask the Human for it, never add it up from the bills. In the books with this number: ${found
        .map((f) => `${f.name} (${f.grandTotal ?? '0'} ${f.currency ?? ''})`)
        .join(
          ', '
        )}. Compare the goods and the total with the supplier's invoice: what isn't on it gets no bill with its number. Nothing was saved`
    );
  const dated = found.find((f) => f.invoiceDate);
  const printed = dated ? dateToISO(dated.invoiceDate) ?? undefined : undefined;
  if (dated && printed && date && date !== printed)
    throw fieldError(
      'invoiceDate',
      `${dated.name}, another part of this invoice, has ${printed}, and one invoice has one date. Check it on the supplier's invoice`
    );
  return { date: printed };
}

/**
 * Issue 242: the seller's VAT invoice on a typed bill: a Vietnamese
 * company's, both or neither. Normalizes them in `input` (as #240 stores
 * them); the once-only check is assertVatInvoiceOnce, before saving.
 */
export function vatInvoiceIssues(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  input: Pick<InvoiceContent, 'invoiceSeries' | 'invoiceNumber'>
): FieldIssue[] {
  const given = {
    invoiceSeries:
      input.invoiceSeries === undefined
        ? undefined
        : normalizeSeries(input.invoiceSeries),
    invoiceNumber:
      input.invoiceNumber === undefined
        ? undefined
        : normalizeNumber(input.invoiceNumber),
  };
  if (given.invoiceSeries === undefined && given.invoiceNumber === undefined)
    return [];
  // Issue 340: on a sale it would stop the e-invoice Pacioli issues.
  if (schemaName !== PURCHASE_INVOICE)
    return (['invoiceSeries', 'invoiceNumber'] as const)
      .filter((f) => given[f] !== undefined)
      .map((field) => ({
        field,
        message:
          "is the supplier's VAT invoice's, for a purchase invoice. Leave it out",
      }));
  if (!fyo.getField(schemaName, 'invoiceSeries'))
    return (['invoiceSeries', 'invoiceNumber'] as const)
      .filter((f) => given[f] !== undefined)
      .map((field) => ({
        field,
        message:
          "is a Vietnamese VAT invoice's, and this company isn't in Vietnam. Leave it out",
      }));
  const issues: FieldIssue[] = [];
  for (const [field, other] of [
    ['invoiceSeries', 'invoiceNumber'],
    ['invoiceNumber', 'invoiceSeries'],
  ] as const)
    if (!given[field])
      issues.push({
        field,
        message: `is required with ${other}: the series and the number name the VAT invoice together`,
      });
  input.invoiceSeries = given.invoiceSeries;
  input.invoiceNumber = given.invoiceNumber;
  return issues;
}

async function itemDefaultTax(fyo: Fyo, item: Record<string, unknown>) {
  if (item.tax) {
    return item.tax as string;
  }

  if (!item.itemGroup) {
    return null;
  }

  const group = await loadRaw(fyo, 'ItemGroup', item.itemGroup as string);
  return (group?.tax as string) || null;
}

/** A sale's date and a line's day; `known`: not only the invoice's date. */
export interface SaleOn {
  date: string;
  day: string;
  known: boolean;
}
export const saleOf = (day: SaleDay, date: string): SaleOn => ({
  date,
  day: day.day,
  known: day.of !== 'invoice',
});

/**
 * What is wrong with a line's tax, or null: none given though its item has a
 * default (the core would put it back), or a template that doesn't exist.
 * The typed invoices and the ones drafted from a receipt or a shipment
 * (issue 256) check it here alike.
 */
export async function lineTaxIssue(
  fyo: Fyo,
  field: string,
  itemName: string,
  tax: string | null | undefined,
  /** Left out, no template is suggested (an order's or a quote's lines). */
  invoice?: {
    schemaName: string;
    date: string;
    /** A sale's shipment, when it is drafted from one. */
    shipmentDate?: string;
    /** Issue 321: the day stated for a sale. */
    deliveredOn?: string;
    party?: string | null;
    currency?: string | null;
    /** Issue 407: the sale counts as exempt from sales tax. */
    isExemptSale?: boolean;
    isDraftUnmarked?: boolean;
  },
  /** A sale's date and its line's day, for an order's or a quote's lines. */
  saleOn?: SaleOn
): Promise<FieldIssue | null> {
  if (tax)
    return (await fyo.db.exists('Tax', tax))
      ? null
      : {
          field,
          message: `Tax template "${tax}" does not exist; see get_company_context.taxTemplates`,
        };
  // Issue 407: on an exempt sale the core keeps a line without tax so.
  if (tax !== null || invoice?.isExemptSale) return null;
  const item = await loadRaw(fyo, 'Item', itemName);
  const defaultTax = item && (await itemDefaultTax(fyo, item));
  if (!defaultTax) return null;
  const carries = `Item "${itemName}" carries default tax template "${defaultTax}", which `;
  // Issue 321: no template fits where VAT is paid on revenue.
  const sale =
    invoice && schemaSide(invoice.schemaName) === 'sales'
      ? saleOf(saleDay({ ...invoice, invoiceDate: invoice.date }), invoice.date)
      : saleOn;
  const vat = sale ? await saleVatOn(fyo, sale.day, sale.date) : 'owed';
  const [withVat] = vat === 'owed' ? [] : await itemsWithVat(fyo, [itemName]);
  // Which VAT it has isn't ours to say.
  if (sale && withVat && (vat === 'askMethod' || vat === 'askTaxpayer'))
    return {
      field,
      message: `${carries}the core applies to every line of this item. ${askAccountant(
        vat,
        sale
      )} Don't change the item for this sale.`,
    };
  const who = sale && withVat ? await noDeductionOn(fyo, sale.day) : null;
  const since =
    sale && who && !sale.known ? await onRevenueSince(fyo, sale.date) : null;
  if (who && withVat)
    return {
      field,
      message: `${carries}the core applies to every line of this item. ${whyNoVat(
        who
      )} Don't name another template. ${
        since ? `${deliveredBefore(since, 'name the tax on the line')} ` : ''
      }${ASK_ITEM} ${itemStep(withVat)}`,
      code: withVat.group ? 'ITEM_TAX_ON_REVENUE_GROUP' : 'ITEM_TAX_ON_REVENUE',
      params: {
        item: itemName,
        tax: defaultTax,
        ...(withVat.group ? { group: withVat.group } : {}),
      },
    };
  if (!invoice)
    return {
      field,
      message: `${carries}the core applies to every line of this item; name a template`,
    };
  // Issue 256: the other side's default is no template to pass here.
  const side = schemaSide(invoice.schemaName);
  const taxSide = await taxSideOf(fyo, defaultTax);
  const other = taxSide !== null && taxSide !== side;
  const found = other
    ? await counterpartOf(fyo, defaultTax, {
        side,
        date: invoice.date,
        shipmentDate: invoice.shipmentDate,
        party: invoice.party,
        currency: invoice.currency,
        microDeductsVat: (date) => microGroupOnDeducts(fyo, date),
      })
    : null;
  const takes = found && 'tax' in found ? found.tax : null;
  const kind = side === 'sales' ? 'sale' : 'purchase';
  // Issue 407: naming the template would charge an exempt customer.
  const exempt =
    side === 'sales' && !other && invoice.party
      ? await exemptDefaultTax(
          fyo,
          invoice.party,
          defaultTax,
          invoice.isDraftUnmarked
        )
      : null;
  if (exempt)
    return {
      field,
      message: `${carries}the core applies to every line of this item. ${exempt}`,
      code: 'ITEM_DEFAULT_TAX_EXEMPT',
      params: { item: itemName, tax: defaultTax, customer: invoice.party! },
    };
  return {
    field,
    message: !other
      ? `${carries}the core applies to every line of this item; pass tax: "${defaultTax}" (or another template) explicitly`
      : `${carries}is for ${
          side === 'sales' ? 'purchases' : 'sales'
        }; for this ${kind}, pass tax: ${
          takes ? `"${takes}" (or another template)` : `a ${side} template`
        } explicitly`,
    // Sweep 12-19 (PUX SG9b S4-3): the page words it from the code.
    code: !other
      ? 'ITEM_DEFAULT_TAX'
      : `ITEM_DEFAULT_TAX_${side === 'sales' ? 'SALE' : 'PURCHASE'}${
          takes ? '' : '_NONE'
        }`,
    params: {
      item: itemName,
      tax: defaultTax,
      ...(takes ? { takes } : {}),
    },
  };
}

const schemaSide = (schemaName: string): TaxSide =>
  schemaName === PURCHASE_INVOICE ? 'purchase' : 'sales';

/**
 * #113 C5 (task m113): `memberTransaction` given for a company without the
 * field (not Vietnamese) or not a cooperative on the invoice's date. The
 * core's own refusal (internal for a non-member) comes at save.
 */
async function memberTransactionIssue(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  input: InvoiceContent
): Promise<FieldIssue | null> {
  if (input.memberTransaction === undefined) return null;
  const type = fyo.getField(schemaName, MEMBER_TRANSACTION)
    ? await organizationTypeOn(fyo, input.date)
    : null;
  if (type === COOPERATIVE) return null;
  return {
    field: MEMBER_TRANSACTION,
    message: `the mark "with a member" or "with others" is a Vietnamese cooperative's, and this company ${
      type === null ? 'isn\'t in Vietnam' : `isn't a cooperative on ${input.date}`
    }. Leave memberTransaction out`,
    code: 'NOT_A_COOPERATIVE',
    params: { date: input.date, organizationType: type },
  };
}

export async function validateContent(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  input: InvoiceContent,
  accountField: string
): Promise<LineRate[]> {
  const side = SIDES[schemaName];
  const issues: FieldIssue[] = await deliveredOnIssues(fyo, {
    schemaName,
    date: input.date,
    deliveredOn: input.deliveredOn,
  });
  if (
    input.invoiceDate !== undefined &&
    (schemaName !== PURCHASE_INVOICE ||
      !fyo.getField(schemaName, 'invoiceDate'))
  )
    issues.push({
      field: 'invoiceDate',
      message:
        "is the date on a supplier's VAT invoice, for a purchase invoice of a company in Vietnam. Leave it out",
    });

  // #45: a due date is not before the invoice's date (the core's rule too).
  if (input.dueDate !== undefined && input.dueDate < input.date) {
    issues.push({
      field: 'dueDate',
      message: `${input.dueDate} is before the invoice date ${input.date}`,
    });
  }

  // #52: an Indian sales invoice says whether it is an export; omitted, the
  // party's default (the company's type when its billing address is
  // abroad). Resolved here to what is stored, so the draft is checked
  // against it. The guards themselves are the core's, at submit.
  const exportField =
    schemaName === SALES_INVOICE &&
    Boolean(
      fyo.schemaMap[SALES_INVOICE]?.fields.some(
        (f) => f.fieldname === 'gstExport'
      )
    );
  if (input.gstExport !== undefined && !exportField) {
    issues.push({
      field: 'gstExport',
      message:
        schemaName === SALES_INVOICE
          ? 'gstExport is for a company in India'
          : 'gstExport is for sales invoices',
    });
  } else if (exportField) {
    input.gstExport =
      input.gstExport === 'none'
        ? null
        : input.gstExport ?? (await defaultGstExportFor(fyo, input.party));
  }

  // #15: coupons go on sales drafts, with the core's pricing switches on.
  if (input.coupons?.length) {
    const settings = fyo.singles.AccountingSettings;
    if (schemaName !== SALES_INVOICE) {
      issues.push({ field: 'coupons', message: 'coupons apply to sales only' });
    } else if (!settings?.enablePricingRule || !settings?.enableCouponCode) {
      issues.push({
        field: 'coupons',
        message:
          'coupons need enablePricingRule and enableCouponCode on (update_accounting_settings)',
      });
    }
    for (const [j, code] of input.coupons.entries()) {
      const coupon = await loadRaw(fyo, 'CouponCode', code);
      if (!coupon)
        issues.push({
          field: `coupons[${j}]`,
          message: `Coupon code "${code}" does not exist; see list_coupon_codes`,
        });
      else if (!coupon.isEnabled)
        issues.push({
          field: `coupons[${j}]`,
          message: `Coupon code "${code}" is disabled`,
        });
      if (input.coupons.indexOf(code) !== j)
        issues.push({
          field: `coupons[${j}]`,
          message: `Coupon code "${code}" appears twice`,
        });
    }
  }

  const party = await loadRaw(fyo, 'Party', input.party);
  // #16: points are redeemed on a sales invoice to an enrolled customer,
  // within its program's dates, up to the balance the core keeps.
  if (input.redeemLoyaltyPoints) {
    const field = 'redeemLoyaltyPoints';
    const program = party?.loyaltyProgram as string | undefined;
    const raw = program ? await loadRaw(fyo, 'LoyaltyProgram', program) : null;
    const date = input.date;
    // Lead r9 add: the balance an agent may redeem is the core's, as at the
    // invoice date, not Party.loyaltyPoints: expired points left out, and
    // (master 1da12d17) points a posted redemption uses, earlier or later
    // dated, left out too.
    const recorded = Number(party?.loyaltyPoints ?? 0);
    const balance = program
      ? await redeemableLoyaltyPoints(fyo, input.party, date)
      : recorded;
    const company = companyCurrency(fyo);
    const partyCurrency = (party?.currency as string | undefined) || company;
    if (schemaName !== SALES_INVOICE) {
      issues.push({
        field,
        message: 'loyalty points are redeemed on sales invoices only',
      });
    } else if (partyCurrency !== company) {
      // verifier-2 r32: the core never redeems on a foreign-currency invoice.
      issues.push({
        field,
        message: `loyalty points are in ${company}; this invoice is in ${partyCurrency}, and points are not redeemed on it`,
      });
    } else if (party && !program) {
      issues.push({
        field,
        message: `Party "${input.party}" is in no loyalty program (set_customer_loyalty_program)`,
      });
    } else if (raw && !raw.isEnabled) {
      issues.push({
        field,
        message: `Loyalty program "${String(program)}" is disabled`,
      });
    } else if (
      raw &&
      ((dateToISO(raw.fromDate) ?? '') > date ||
        (dateToISO(raw.toDate) ?? '9999') < date)
    ) {
      issues.push({
        field,
        message: `Loyalty program "${String(program)}" runs ${String(dateToISO(
          raw.fromDate
        ))} to ${String(dateToISO(raw.toDate))}, not on ${date}`,
      });
    } else if (party && input.redeemLoyaltyPoints > balance) {
      const expired =
        recorded > balance
          ? ` (${recorded} recorded; the rest used by other redemptions, expired, or not yet earned by then)`
          : '';
      issues.push({
        field,
        message: `Party "${input.party}" has ${balance} points redeemable on ${date}${expired}; ${input.redeemLoyaltyPoints} cannot be redeemed (get_customer_loyalty)`,
      });
    }
  }
  if (!party) {
    issues.push({ field: 'party', message: `Party "${input.party}" does not exist; create it with create_party` });
  } else {
    if (!(side.partyRoles as readonly string[]).includes(party.role as string)) {
      issues.push({ field: 'party', message: `Party "${input.party}" has role ${String(party.role)}; a ${schemaName} needs ${side.partyNoun}` });
    }
    // Issue #5: a party in another currency makes a foreign-currency
    // invoice, which needs the caller's rate; a company-currency one takes
    // none.
    const company = fyo.singles.SystemSettings?.currency as string;
    const currency = (party.currency as string) || company;
    // Issue 276: in đồng on other books, the rate is the bank's (vndRate).
    const rate = documentRate(
      fyo,
      currency,
      input,
      currency === company
        ? `Party "${input.party}" is in ${company}`
        : `Party "${input.party}" is in ${currency}, so the ${
            accountField === 'party' ? 'document' : 'invoice'
          } is in ${currency}`,
      input.storedRate
    );
    if (rate.issue) {
      issues.push(rate.issue);
    } else if (input.vndRate) {
      input.exchangeRate = rate.exchangeRate;
    } else if (currency !== company && !input.exchangeRate) {
      issues.push({
        field: 'exchangeRate',
        message: `Party "${input.party}" is in ${currency}, so the invoice is in ${currency}: give exchangeRate, the ${company} amount of one ${currency} (Pacioli never picks a rate)`,
      });
    } else if (currency === company && input.exchangeRate) {
      issues.push({
        field: 'exchangeRate',
        message: `Party "${input.party}" is in ${company}, the company currency; an invoice in it takes no exchangeRate`,
      });
    }
    // #5 with #14: a price list's rates are in the company currency (a
    // list has no currency of its own); Pacioli never converts a rate the
    // caller did not give, so a foreign-currency invoice states its rates.
    if (currency !== company && input.priceList) {
      issues.push({
        field: 'priceList',
        message: `Party "${input.party}" is in ${currency}, so the invoice is in ${currency}; price list "${input.priceList}" has rates in ${company}. State each line's rate in ${currency} instead (Pacioli never converts a rate).`,
      });
    }
  }

  if (input.account) {
    const account = await loadRaw(fyo, 'Account', input.account);
    if (!account) {
      issues.push({ field: accountField, message: `Account "${input.account}" does not exist` });
    } else if (account.isGroup || account.accountType !== side.accountType) {
      issues.push({ field: accountField, message: `Account "${input.account}" must be a non-group account of type ${side.accountType}` });
    } else if (account.disabled) {
      issues.push({ field: accountField, message: disabledAccountMessage(input.account) });
    }
  } else if (
    party &&
    !party.defaultAccount &&
    (accountField === 'receivableAccount' || accountField === 'payableAccount')
  ) {
    // Issue 276: the core only said "Value missing for Account".
    const type = side.accountType.toLowerCase();
    const own = await companyPartyAccounts(fyo, side.accountType);
    issues.push({
      field: accountField,
      message: `Party "${input.party}" has no ${type} account of its own, and its invoices need one. Name it in ${accountField}${
        own.length ? `: ${own.join(', ')}` : ''
      }. Or set it on the party with update_party_account`,
    });
  }

  // #42 (lead r122 item 5): unique per item, cost centre and project.
  issues.push(...repeatedLineIssues(input.items, 'items', input.atPrices));
  for (const [i, line] of input.items.entries()) {
    const path = `items[${i}]`;
    const item = await loadRaw(fyo, 'Item', line.item);
    if (!item) {
      issues.push({ field: `${path}.item`, message: `Item "${line.item}" does not exist; create it with create_item` });
      continue;
    }

    if (!(side.itemFor as readonly string[]).includes(item.for as string)) {
      issues.push({
        field: `${path}.item`,
        message: `Item "${line.item}" is for ${String(
          item.for
        )}; it cannot be ${side.itemVerb}`,
      });
    }

    // #20: the core requires a batched item's invoice line to name its
    // batch, which these tools don't take: draft its invoice from its
    // receipt or shipment, which carries the batch.
    if (item.hasBatch) {
      issues.push({
        field: `${path}.item`,
        message: `Item "${line.item}" is batched: its invoice line needs the batch, which these tools don't take. Draft the invoice from its receipt or shipment (draft_invoice_from_receipt / draft_invoice_from_shipment); an invoice drafted that way can't be changed here: discard it (discard_draft) and draft it again`,
      });
    }

    // #19: a stock item's invoice posts no stock (the tools keep
    // makeAutoStockTransfer off, and the gate refuses it); its goods move on
    // the receipt or shipment (draft_receipt_from_invoice ...).


    const taxIssue = await lineTaxIssue(
      fyo,
      `${path}.tax`,
      line.item,
      line.tax,
      {
        schemaName,
        date: input.date,
        shipmentDate: input.shippedOn?.get(line.item),
        deliveredOn: input.deliveredOn,
        party: input.party,
        isExemptSale: input.isExemptSale,
        isDraftUnmarked: input.isDraftUnmarked,
      }
    );
    if (taxIssue) issues.push(taxIssue);
  }

  // #14: a line's rate is stated, or comes from the price list; never from
  // the item master.
  const rates: LineRate[] = [];
  const listSide = schemaName === PURCHASE_INVOICE ? 'Purchases' : 'Sales';
  const listIssue = input.priceList
    ? await priceListIssue(fyo, input.priceList, listSide)
    : null;
  if (listIssue) issues.push(listIssue);
  for (const [i, line] of input.items.entries()) {
    // #17: the line's unit: the stock unit, or one the item converts to.
    const lineUnit =
      line.copiedUnit ?? (await lineUnitFor(fyo, line.item, line.unit));
    if (!lineUnit) {
      issues.push({
        field: `items[${i}].unit`,
        message: `Item "${line.item}" has no conversion to unit ${String(
          line.unit
        )}; add one with set_item_units (see get_item_units)`,
      });
      continue;
    }
    const unit = lineUnit.unit;
    if ((await isWholeUnit(fyo, unit)) && !Number.isInteger(line.quantity)) {
      issues.push({
        field: `items[${i}].quantity`,
        message: `${unit} is a whole unit: the quantity must be a whole number`,
      });
    }
    if (lineUnit.factor !== 1) {
      line.conversion = lineUnit;
      if (
        (await isWholeUnit(fyo, lineUnit.stockUnit)) &&
        !Number.isInteger(line.quantity * lineUnit.factor)
      ) {
        issues.push({
          field: `items[${i}].quantity`,
          message: `${line.quantity} ${unit} is ${
            line.quantity * lineUnit.factor
          } ${lineUnit.stockUnit}, and ${lineUnit.stockUnit} is a whole unit`,
        });
      }
    }
    const listed =
      input.priceList !== undefined && !listIssue
        ? await priceListRateFor(fyo, input.priceList, line.item, unit)
        : null;
    const fromList = line.rate === undefined && listed !== null;
    if (fromList) {
      line.rate = moneyToString(listed);
    } else if (line.rate === undefined) {
      issues.push({
        field: `items[${i}].rate`,
        message: input.priceList
          ? `required: price list "${input.priceList}" has no rate for "${line.item}" in unit ${unit}; state the rate (the item master price is never applied)`
          : 'required (or name a priceList that has a rate for this item); the item master price is never applied',
      });
      continue;
    }
    rates.push({
      line: i,
      item: line.item,
      unit,
      rate: line.rate,
      source: fromList ? 'priceList' : 'stated',
      priceListRate: listed ? moneyToString(listed) : null,
    });
  }

  // #113 C5 (task m113): the mark is a Vietnamese cooperative's.
  const markIssue = await memberTransactionIssue(fyo, schemaName, input);
  if (markIssue) issues.push(markIssue);
  // Issue 265: what each line is for is one's too.
  issues.push(
    ...(await linePurposeIssues(
      fyo,
      { schemaName, date: input.date, party: input.party },
      input.items,
      'items'
    ))
  );
  // Issues 381 and 319: a line's own account.
  issues.push(...(await lineAccountIssues(fyo, { schemaName, ...input })));
  // Issue 242: the seller's VAT invoice.
  issues.push(...vatInvoiceIssues(fyo, schemaName, input));
  // Issue 245: the discount off the whole invoice.
  issues.push(...(await discountIssues(fyo, schemaName, input)));

  if (issues.length) {
    throw validationError(issues);
  }
  return rates;
}

export function checkInvoiceMatches(fyo: Fyo, doc: Doc, input: InvoiceContent): string[] {
  const problems: string[] = [];
  const rows = (doc.items as Doc[]) ?? [];
  if (rows.length !== input.items.length) {
    problems.push(`expected ${input.items.length} lines, document has ${rows.length}`);
  }

  input.items.forEach((line, i) => {
    const row = rows[i];
    if (!row) return;
    // validateContent filled a rate from the price list where none was given.
    const rate = fyo.pesa(line.rate as string);
    if (row.item !== line.item)
      problems.push(`items[${i}].item is ${String(row.item)}`);
    if (line.account && row.account !== line.account)
      problems.push(`items[${i}].account is ${String(row.account)}`);
    // #17: a line in another unit is stored in the stock unit.
    const conv = line.conversion;
    const stockQuantity = conv ? line.quantity * conv.factor : line.quantity;
    const stockRate = conv ? rate.div(conv.factor) : rate;
    // #15: a pricing rule the core applied sets the rate, or a discount.
    const effect = input.pricing?.effects[i] ?? null;
    const expect = ruleExpectation(fyo, effect, stockRate);
    if (row.quantity !== stockQuantity)
      problems.push(`items[${i}].quantity is ${String(row.quantity)}`);
    if (!(row.rate as Money)?.eq(expect.rate))
      problems.push(`items[${i}].rate is ${moneyToString(row.rate)}`);
    if (conv) {
      if (row.transferUnit !== conv.unit)
        problems.push(
          `items[${i}].transferUnit is ${String(row.transferUnit)}`
        );
      if (row.transferQuantity !== line.quantity)
        problems.push(
          `items[${i}].transferQuantity is ${String(row.transferQuantity)}`
        );
      if (Number(row.unitConversionFactor) !== conv.factor)
        problems.push(
          `items[${i}].unitConversionFactor is ${String(
            row.unitConversionFactor
          )}`
        );
    }
    // WP1.1: line amounts are rate × quantity rounded to the minor unit by
    // the model itself (Invoice.roundToMinorUnit); compare with the same rule.
    const expected = roundLine(
      doc,
      effect?.kind === 'rate'
        ? expect.rate.mul(stockQuantity)
        : rate.mul(line.quantity)
    );
    // #17: a quote does not round its lines (only invoices do), so a line
    // in another unit stores (rate ÷ factor) × (quantity × factor) unrounded;
    // it must round to the amount as stated.
    const stored = row.amount as Money;
    const comparable =
      conv &&
      (doc as Doc & { minorUnitDecimals?: number }).minorUnitDecimals ===
        undefined &&
      stored
        ? roundHalfAwayFromZero(
            stored,
            getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2
          )
        : stored;
    if (!comparable?.eq(expected))
      problems.push(
        `items[${i}].amount is ${moneyToString(
          row.amount
        )}, expected ${moneyToString(expected)}`
      );
    if ((row.tax || null) !== line.tax)
      problems.push(`items[${i}].tax is ${String(row.tax || null)}`);
    const itemDiscount =
      (row.itemDiscountAmount as Money | undefined) ?? fyo.pesa(0);
    const percent = Number(row.itemDiscountPercent ?? 0);
    if (!itemDiscount.eq(expect.amount) || percent !== expect.percent) {
      problems.push(
        effect
          ? `items[${i}] discount is ${percent}% / ${moneyToString(
              itemDiscount
            )}, pricing rule ${effect.pricingRule} gives ${
              expect.percent
            }% / ${moneyToString(expect.amount)}`
          : `items[${i}] has an item discount`
      );
    }
  });

  if (dateToISO(doc.date) !== input.date)
    problems.push(`date is ${String(dateToISO(doc.date))}`);
  if (input.dueDate !== undefined && dateToISO(doc.dueDate) !== input.dueDate)
    problems.push(`dueDate is ${String(dateToISO(doc.dueDate) ?? 'none')}`);
  // #52: the export type as resolved (validateContent).
  if (
    doc.fieldMap.gstExport &&
    input.gstExport !== undefined &&
    ((doc.gstExport as string) || null) !== (input.gstExport ?? null)
  )
    problems.push(`gstExport is ${String((doc.gstExport as string) || 'none')}`);
  if (
    input.exchangeRate &&
    Number(doc.exchangeRate) !== Number(input.exchangeRate)
  ) {
    problems.push(`exchangeRate is ${String(doc.exchangeRate)}`);
  }
  if (doc.party !== input.party) problems.push(`party is ${String(doc.party)}`);
  if (input.account && doc.account !== input.account) problems.push(`account is ${String(doc.account)}`);
  if ((doc.priceList || undefined) !== input.priceList)
    problems.push(`priceList is ${String(doc.priceList || null)}`);
  if (doc.makeAutoPayment) problems.push('makeAutoPayment is enabled');
  if (doc.makeAutoStockTransfer) problems.push('makeAutoStockTransfer is enabled');
  // Issue 245: the discount asked for, or none.
  problems.push(...discountProblems(doc, input.discount));
  // #15: pricing rules are read by checkInvoice; coupons as asked.
  if (!input.pricing && ((doc.pricingRuleDetail as Doc[]) ?? []).length)
    problems.push('a pricing rule was applied');
  const coupons = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .sort();
  if (
    JSON.stringify(coupons) !==
    JSON.stringify([...(input.coupons ?? [])].sort())
  ) {
    problems.push(`coupons are ${JSON.stringify(coupons)}`);
  }
  // #16: a redemption only as asked, for exactly the points asked.
  if (input.redeemLoyaltyPoints) {
    if (
      !doc.redeemLoyaltyPoints ||
      Number(doc.loyaltyPoints) !== input.redeemLoyaltyPoints
    )
      problems.push(
        `loyalty points redeemed are ${
          doc.redeemLoyaltyPoints ? String(doc.loyaltyPoints) : 'none'
        }`
      );
  } else if (doc.redeemLoyaltyPoints) {
    problems.push('loyalty points are being redeemed');
  }

  return problems;
}

/**
 * #15: checkInvoiceMatches, after reading what the core's pricing rules did
 * to `doc` (readPricing). Refuses (VALIDATION_ERROR) what the tools cannot
 * vouch for, and a requested coupon the core did not apply.
 */
export async function checkInvoice(
  fyo: Fyo,
  doc: Doc,
  input: InvoiceContent,
  saved = false
): Promise<string[]> {
  const { read, issues } = await readPricing(
    fyo,
    doc,
    input.items.map((l) => Boolean(l.conversion)),
    input.coupons ?? []
  );
  // The core keeps a coupon past its dates or use limit when it saves a
  // draft; checked here on the saved draft, as before posting.
  if (saved) {
    // Issue 327: nor one whose last uses sales waiting at a till hold.
    await assertCouponNotHeld(fyo, doc, input.coupons ?? []);
    for (const d of await pricingDrift(fyo, doc, input.coupons ?? [])) {
      const j = (input.coupons ?? []).findIndex((c) =>
        d.startsWith(`coupon ${c} `)
      );
      // verifier-2 r42 note 1: one sentence per finding, not again on `items`.
      if (issues.some((i) => i.message === d)) continue;
      issues.push({ field: j >= 0 ? `coupons[${j}]` : 'items', message: d });
    }
  }
  const rules = await codesByRule(fyo, input.coupons ?? []);
  for (const [j, code] of (input.coupons ?? []).entries()) {
    if (read.coupons.includes(code)) continue;
    // verifier-2's suggestion (narrowed in r48): an item with no rate of
    // its own, whose stated amount meets the rule's limits but whose amount
    // at the replacing rate does not (pricingRuleBasis).
    const rule = [...rules].find(([, c]) => c === code)?.[0];
    const noRate = rule
      ? await amountLimitOnLineRate(
          fyo,
          doc,
          rule,
          input.items.map((l) => ({
            item: l.item,
            quantity: Number(l.quantity),
            rate: l.rate === undefined ? undefined : String(l.rate),
          }))
        )
      : null;
    issues.push({
      field: `coupons[${j}]`,
      message:
        `coupon ${code} does not apply to this draft (its rule's items, its dates or amounts, or its use limit)` +
        (noRate ? `; ${noRate}` : ''),
    });
  }
  if (issues.length) throw validationError(issues);
  input.pricing = read;
  return checkInvoiceMatches(fyo, doc, input);
}

/** #15: each line's rate with the pricing rule that set or discounted it. */
export function withRuleEffects(
  rates: LineRate[],
  input: InvoiceContent
): LineRate[] {
  return rates.map((r) => {
    const effect: RuleEffect | null = input.pricing?.effects[r.line] ?? null;
    if (!effect) return { ...r, pricingRule: null };
    return effect.kind === 'rate'
      ? {
          ...r,
          statedRate: r.rate,
          rate: effect.value,
          source: 'pricingRule',
          pricingRule: effect.pricingRule,
          ruleEffect: effect,
        }
      : { ...r, pricingRule: effect.pricingRule, ruleEffect: effect };
  });
}

/**
 * #15: before posting, the pricing rules and coupons a draft carries must
 * still hold as applied (pricingDrift). The core would post the stale price
 * or drop a coupon at the posting save; instead the draft is refused as
 * stale: update_draft_invoice re-applies the rules, then approve again.
 *
 * Issue 325: a till sale's customer has paid and left. In its session's batch,
 * approved by a person, what only changed after the sale doesn't stop it, when
 * the sale's record proves its price. Returned: those changes. `rehearsed`:
 * the session whose waiting batch is tried, as if a person approves it, which
 * posts nothing. It never meets a batch that is posting (`runInBatch`): only a
 * waiting one is tried.
 */
export async function assertPricingCurrent(
  fyo: Fyo,
  doc: Doc,
  rehearsed: string | null = null
): Promise<PricePaid[]> {
  if (doc.schemaName !== SALES_INVOICE) return [];
  const all = await pricingDriftFacts(fyo, doc);
  if (!all.length) return [];
  const session = doc.tillSession
    ? rehearsed ?? (await tillSessionPosting(fyo))
    : null;
  const { stops, paid, noProof } = await judgeTillPrices(
    fyo,
    doc,
    all,
    session
  );
  if (!stops.length) return paid;
  const drift = stops.map((d) => d.text);
  // Issue 327: a till sale isn't updated by an agent; its coupon's limit is
  // what can change.
  if (doc.tillSession && drift.length === 1) {
    const short = (
      await couponsShortOf(fyo, doc.tillSession as string, true)
    ).filter((c) => drift[0] === `coupon ${c.code} is used up`);
    if (short.length)
      throw new AgentToolError(
        'APPROVAL_STALE',
        `${String(doc.schemaName)} ${String(doc.name)} wasn't posted. ${short
          .map(couponShortWords)
          .join(' ')}`,
        { field: 'name', pricingDrift: drift, couponsShort: short }
      );
  }
  if (noProof)
    throw new AgentToolError(
      'APPROVAL_STALE',
      `${String(doc.schemaName)} ${String(
        doc.name
      )} wasn't posted: its pricing or loyalty redemption changed since it was sold (${drift.join(
        '; '
      )}). ${noProofWords([{ name: String(doc.name), noProof }])}`,
      { field: 'name', pricingDrift: drift, noProof }
    );
  throw new AgentToolError(
    'APPROVAL_STALE',
    `${String(doc.schemaName)} ${String(
      doc.name
    )}: its pricing or loyalty redemption changed since it was drafted (${drift.join(
      '; '
    )}). Nothing was posted. Update the draft with update_draft_invoice (which re-applies the rules), then request approval again.`,
    { field: 'name', pricingDrift: drift }
  );
}

export async function applyContent(fyo: Fyo, doc: Doc, input: InvoiceContent) {
  for (const field of ['receivedByPeppol', 'supplierDocumentUuid'] as const) {
    if (input[field] === undefined) continue;
    if (doc.schemaName !== 'PurchaseInvoice' || !doc.fieldMap[field])
      throw fieldError(
        field,
        'Peppol receipt fields are for Singapore purchase invoices.'
      );
    await doc.set(field, input[field] ?? null);
  }
  // Issue 238: as typed (trimmed); null or empty clears it.
  if (input.supplierReference !== undefined) {
    if (doc.schemaName !== 'PurchaseInvoice' || !doc.fieldMap.supplierReference)
      throw fieldError(
        'supplierReference',
        "The supplier's bill number is for purchase invoices."
      );
    await doc.set(
      'supplierReference',
      input.supplierReference?.trim() || null
    );
  }
  await doc.set('party', input.party);
  // #104 P3a: the unit billed; its owner is checked at save (the core's).
  if (doc.fieldMap.propertyUnit && input.propertyUnit !== undefined) {
    await doc.set('propertyUnit', input.propertyUnit || null);
  }
  // #113 C5: a cooperative's mark; the core checks it at save (C2).
  if (doc.fieldMap.memberTransaction && input.memberTransaction !== undefined) {
    await doc.set('memberTransaction', input.memberTransaction);
  }
  // Issue 242: the seller's VAT invoice, as validateContent normalized it.
  if (doc.fieldMap.invoiceSeries && input.invoiceSeries && input.invoiceNumber) {
    await doc.set('invoiceSeries', input.invoiceSeries);
    await doc.set('invoiceNumber', input.invoiceNumber);
  }
  // #52: as resolved by validateContent (null: not an export).
  if (doc.fieldMap.gstExport && input.gstExport !== undefined) {
    await doc.set('gstExport', input.gstExport === 'none' ? null : input.gstExport);
  }
  if (input.exchangeRate) {
    await doc.set('exchangeRate', Number(input.exchangeRate));
  }
  await doc.set('date', dateFromISO(input.date));
  if (input.invoiceDate !== undefined && doc.fieldMap.invoiceDate)
    await doc.set(
      'invoiceDate',
      input.invoiceDate ? dateFromISO(input.invoiceDate) : null
    );
  if (input.account) {
    await doc.set('account', input.account);
  }
  // A quote (#12) has neither field.
  for (const field of ['makeAutoPayment', 'makeAutoStockTransfer']) {
    if (doc.fieldMap[field]) await doc.set(field, false);
  }
  if (input.terms !== undefined) {
    await doc.set('terms', input.terms);
  }
  // #45: after the party and date (whose change recomputes it, the core's
  // formula), a given due date is set over it.
  if (input.dueDate !== undefined && doc.fieldMap.dueDate) {
    await doc.set('dueDate', dateFromISO(input.dueDate));
  }
  // Issue 407: after the party, whose change sets it, and before the lines:
  // a line can be without tax only on a sale that has the mark.
  if (input.takesMark) {
    const { its } = input.takesMark;
    await doc.set('customerTaxExempt', !!its);
    await doc.set('exemptionCertificate', its?.certificate ?? null);
  }
  // #14: recorded on the document; the line rates are set below either way.
  await doc.set('priceList', input.priceList ?? '');
  // #15: the coupons, replaced as a list, before the lines the rules price.
  if (doc.fieldMap.coupons) {
    for (let idx = ((doc.coupons as Doc[]) ?? []).length - 1; idx >= 0; idx--) {
      await doc.remove('coupons', idx);
    }
    for (const code of input.coupons ?? []) {
      await doc.append('coupons', { coupons: code });
    }
  }

  // #16: a redemption already on the draft is cleared first (flag, then
  // points: the core validates the points while the flag is on), so lines
  // can change even when the balance has dropped below it.
  if (doc.fieldMap.redeemLoyaltyPoints && doc.redeemLoyaltyPoints) {
    await doc.set('redeemLoyaltyPoints', false);
    await doc.set('loyaltyPoints', 0);
  }

  for (let idx = ((doc.items as Doc[]) ?? []).length - 1; idx >= 0; idx--) {
    await doc.remove('items', idx);
  }

  // #90 (agent r219; Product/UX words-r219, the lead): each line's donor
  // restriction as stored, matched whatever its case (names are unique
  // whatever their case; the core's link stays exact); one that doesn't
  // exist is refused before anything is set, not as the core's bare link
  // error.
  for (const [i, line] of input.items.entries()) {
    const name = line.donorRestriction?.trim();
    if (!name) continue;
    const stored = (await fyo.db.exists(ModelNameEnum.DonorRestriction, name))
      ? name
      : (
          (await fyo.db.getAllRaw(ModelNameEnum.DonorRestriction, { fields: ['name'] })) as { name: string }[]
        ).find((r) => r.name.toLowerCase() === name.toLowerCase())?.name;
    if (!stored)
      throw fieldError(
        `items[${i}].donorRestriction`,
        `there is no donor restriction "${name}". See list_donor_restrictions for the names. ${
          doc.notInserted ? 'Nothing was saved.' : 'The draft is unchanged.'
        }`,
        'NOT_FOUND'
      );
    line.donorRestriction = stored;
  }
  for (const line of input.items) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('item', line.item);
    // Issue 381: after the item, whose own account it replaces.
    if (line.account) await row.set('account', line.account);
    const conv = line.conversion;
    if (conv) {
      // #17: in this order the core's formulas give unitConversionFactor
      // from the item, then quantity = transferQuantity × factor. Setting
      // quantity itself would reset transferQuantity to it.
      if (line.copiedUnit) {
        // As copied: setting the unit would take the item's factor of today,
        // and refuse a unit it no longer converts to.
        row.transferUnit = conv.unit;
        row.unitConversionFactor = conv.factor;
      } else {
        await row.set('transferUnit', conv.unit);
      }
      await row.set('transferQuantity', line.quantity);
      await row.set('rate', fyo.pesa(line.rate as string).div(conv.factor));
    } else {
      await row.set('quantity', line.quantity);
      await row.set('rate', fyo.pesa(line.rate as string));
    }
    if (line.tax === null && input.isExemptSale)
      await (doc as Invoice).leaveUntaxed(row);
    else await row.set('tax', line.tax ?? '');
    if (line.description !== undefined) {
      await row.set('description', line.description);
    }
    // #42 P4: as given; omitted, the core's default at save.
    await setLineDimensions(row, line);
    // #90 (agent r219): as given; the core's rules at save.
    if (line.donorRestriction) await row.set('donorRestriction', line.donorRestriction);
    // Issue 265: as given; validateContent checked it.
    if (line.cooperativePurpose) await row.set(LINE_PURPOSE, line.cooperativePurpose);
  }
  // Issue 258: on its 8 % lines, when the invoice is dated after that rate.
  await stateDeliveredOn(doc, input.deliveredOn);
  // #42 P4: each line's dimensions against the core's rules, on its input.
  await checkRowDimensions(fyo, (doc.items as Doc[]) ?? [], 'items');

  // Issue 245: the discount off the whole invoice, after the lines it comes
  // off and before a redemption, whose value is checked against the total
  // left. Without one, a discount on the draft is taken off. Not a quote's:
  // a quote takes no discount, and one made in the app is refused as before.
  if (doc.schemaName === SALES_INVOICE || doc.schemaName === PURCHASE_INVOICE)
    await applyInvoiceDiscount(fyo, doc, input.discount);

  // #16: the redemption asked for, after the lines its value comes off.
  if (doc.fieldMap.redeemLoyaltyPoints && input.redeemLoyaltyPoints) {
    // verifier-2 r31: the value may not exceed the invoice; said on the
    // field, with the figures, before the core refuses it in its own words.
    const program =
      (doc.loyaltyProgram as string) ||
      ((await fyo.getValue('Party', input.party, 'loyaltyProgram')) as string);
    const factor = Number(
      (await fyo.getValue('LoyaltyProgram', program, 'conversionFactor')) ?? 0
    );
    // Home-currency invoices only: validateContent refuses the others.
    const total = await (
      doc as Doc & { getGrandTotal(): Promise<Money> }
    ).getGrandTotal();
    // #88 (lead r167, verifier-2 core2-verify r103 note 2): the core's
    // rounded value (333 points at 0.015 USD is 5.00, not 4.995), so the
    // tool takes what the core takes and words it as the core posts it.
    const worth = (points: number) => loyaltyAmountOf(fyo, points, factor);
    const value = worth(input.redeemLoyaltyPoints);
    if (value.gt(total)) {
      // The most points whose value fits, in exact money (verifier-2 r32:
      // 0.29 / 0.01 is 28.999… in a double).
      let most = factor > 0 ? Math.floor(total.float / factor) : 0;
      while (factor > 0 && worth(most + 1).lte(total)) most++;
      while (most > 0 && worth(most).gt(total)) most--;
      throw validationError([
        {
          field: 'redeemLoyaltyPoints',
          message: `${
            input.redeemLoyaltyPoints
          } points are worth ${moneyToString(
            value
          )}; the invoice is ${moneyToString(
            total
          )}: redeem at most ${most} points`,
        },
      ]);
    }
    await doc.set('redeemLoyaltyPoints', true);
    await doc.set('loyaltyPoints', input.redeemLoyaltyPoints);
  }
}

export function coreChanged(
  problems: string[],
  tail: string,
  what = 'invoice'
) {
  // A line whose stored quantity or amount is not what was asked names that
  // line's quantity, so an agent knows what to change: e.g. a huge quantity
  // in a unit whose factor does not divide the rate (#17, verifier-2 r22).
  const line = problems
    .map((p) => /^items\[(\d+)\]\.(quantity|amount|transferQuantity) /.exec(p))
    .find(Boolean);
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The core changed the requested ${what} ${tail}: ${problems.join('; ')}.`,
    line ? { field: `items[${line[1]}].quantity`, problems } : { problems }
  );
}

/**
 * Issue 232 (cash forecast; verifier, 232b S3): the invoice the draft tool
 * would save for `input` (its parsed input), built in memory the way it
 * builds it and taken through sync's steps up to the write: beforeSync,
 * the formulas with the pricing rules (#15 applies them as it saves) and
 * the validation. Nothing is written, named or cached. A recurring sale's:
 * as in its draft, nobody said that a line has no tax (issue 407), so an
 * exempt customer's is refused here too when its item has a usual tax.
 */
export async function invoiceAsDrafted(
  fyo: Fyo,
  schemaName: InvoiceSchema,
  input: Record<string, unknown>
): Promise<Doc> {
  const content = contentFrom(schemaName, input);
  await validateContent(
    fyo,
    schemaName,
    content,
    SIDES[schemaName].accountField
  );
  const doc = fyo.doc.getNewDoc(schemaName, {}, false);
  await applyContent(fyo, doc, content);
  await doc.trigger('beforeSync');
  doc._setBaseMetaValues();
  await doc._preSync();
  return doc;
}

function createDraftTool(schemaName: InvoiceSchema): WriteTool {
  const isSales = schemaName === SALES_INVOICE;
  const accountField = SIDES[schemaName].accountField;
  return {
    name: isSales ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
    kind: 'write',
    description: isSales
      ? "Create a DRAFT sales invoice (posts nothing). Issue 407, United States: `taxExemption` says that the customer counts as exempt from sales tax, and `exemptCustomerTaxed` that lines carry tax all the same: ask the Human what it says. `exemptCustomerAtZero`: lines at 0%, which the sales tax report counts as taxable: ask the Human which of them the certificate covers. Rate and tax are required per line; the result shows the computed net total, taxes, grand total and contentHash. To post it: request_approval, wait for the approver, then submit_document. Issue 245: a discount off the whole invoice, before tax, is discountAmount or discountPercent (discounts must be on for the company; a discount after tax is refused, DISCOUNT_AFTER_TAX_NOT_HERE); the answer's `discount` shows it. Issue 321, Vietnam: `vatOnDirectSale` (this company pays VAT as a percentage of revenue, and the draft adds VAT): tell the Human its message, act on its `steps` before request_approval, and change an item only when the owner agrees. Issue 319: for something that the customer pays ahead for several months, the line can name an account for income in advance (items[].account); the answer then has `deferredLines` (`lines` [{ line, account, byItem: the item has that account }]): tell the Human its message before request_approval."
      : 'Create a DRAFT purchase invoice (supplier bill; posts nothing). Rate and tax are required per line; the result shows the computed totals and contentHash. Issue 253, Vietnam: a discount that the supplier took off the whole bill, before tax, is discountAmount or discountPercent, and lowers what the lines cost; with goods on the bill, make it from their goods receipt (draft_invoice_from_receipt), never from the order or typed in (DISCOUNT_NEEDS_RECEIPT), and give the discount with update_draft_invoice, for no more goods than that receipt has left to bill, and at its prices where it has several for an item; with several, also not for only a part of the receipt at first in, first out, nor in another currency than the company\'s (DISCOUNT_PAST_RECEIPT says what to do). A line posts to its items[].account in the answer. Issue 381, Vietnam: for a fixed asset, such as a car or a machine, name its account on the line (items[].account), only when the document, the Human or their accountant says that it is one; the answer then has `fixedAssetLines` (`lines` [{ line, account, byItem: the item has that account }], `on1331`: templates that would put its VAT on 1332): tell the Human its message. It doesn\'t put the asset in the register (create_fixed_asset). For a cost of several months, the line can name an account for costs paid in advance (issue 319); the answer then has `prepaidLines`: tell the Human its message before request_approval. To post it: request_approval, wait for the approver, then submit_document. Issue 237: when the bill looks like another (a possible duplicate), the answer has `controlFindings` (each: rule, strength, the other documents, what matched, reason in en/vi): a warning, never a refusal; tell the Human. Absent when there is none. When the check could not run, `controlFindingsUnavailable` ("control findings unavailable: <code>") instead: the draft is saved all the same; say the check did not run. Issue 287, Vietnam: the answer may carry `vatInCost` (this company can\'t deduct the bill\'s VAT, so it is part of the cost; keep the lines and the VAT as the supplier printed them): tell the Human its message, and act on its `left` before request_approval. Issue 298, Vietnam: `contractorVat` (a VAT template on the bill of a foreign contractor whose tax this company withholds; `mayCharge`: no VAT is withheld for them; `vatInvoice`: the bill has a Vietnamese VAT invoice’s series and number, so leave its tax): tell the Human its `words` before request_approval, and take the tax off (update_draft_invoice) only when the Human says they gave no Vietnamese VAT invoice; if they gave one, enter its invoiceSeries and invoiceNumber on the bill.',
    input: isSales ? salesInput : purchaseInput,
    async run(ctx, input: Record<string, unknown>, call) {
      const { fyo } = ctx;

      if (call.reference) {
        const existing = await loadRaw(fyo, schemaName, call.reference.name);
        if (existing) {
          const doc = await loadDoc(fyo, schemaName, call.reference.name, 'idempotencyKey');
          return {
            result: {
              ...(await serializeInvoice(
                fyo,
                doc,
                input.deliveredOn as string | undefined
              )),
              ...(await deliveredOnSaid(
                doc,
                input.deliveredOn as string | undefined
              )),
            },
            reference: call.reference,
          };
        }
      }

      const content = contentFrom(schemaName, input);
      // Issue 407: an import has null also for a tax that nobody gave.
      if (isSales && !ctx.taxesUnsaid)
        content.isExemptSale = await countsAsExempt(fyo, content.party);
      const rates = await validateContent(
        fyo,
        schemaName,
        content,
        accountField
      );

      // Issue 242: each VAT invoice once (as the imports, #240).
      if (content.invoiceSeries && content.invoiceNumber)
        await assertVatInvoiceOnce(
          fyo,
          schemaName,
          content.party,
          content.invoiceSeries,
          content.invoiceNumber,
          {
            part: input.partOfInvoice === true,
            total: input.partOfInvoiceTotal as string | undefined,
            date: content.invoiceDate ?? undefined,
          }
        ).then(({ date }) => {
          if (date && !content.invoiceDate) content.invoiceDate = date;
        });

      let misses = {};
      const doc = fyo.doc.getNewDoc(schemaName, {}, false);
      await applyContent(fyo, doc, content);

      const before = await checkInvoice(fyo, doc, content);
      if (before.length) {
        throw coreChanged(before, 'before saving; nothing was saved');
      }

      // #15: the core applies pricing rules as it saves; the saved draft is
      // checked against them, and nothing is kept unless it passes.
      const saved = await withDbTransaction(fyo, async () => {
        await doc.sync().catch(restrictionOnItems);
        const name = doc.name as string;
        await call.attach(schemaName, name);
        const stored = await loadDoc(fyo, schemaName, name, 'idempotencyKey');
        const after = await checkInvoice(fyo, stored, content, true);
        if (after.length) {
          throw coreChanged(after, 'while saving; nothing was saved');
        }
        // #42 (lead r122 item 5): a default centre can make two lines alike.
        assertStoredLinesUnique(stored, content.items);
        await assertNoPrepaidDiscount(stored);
        await assertDeferredLines(stored);
        await assertSaleInCut(stored, {
          field: (line) => `items[${line - 1}].tax`,
          deliveredOn: content.deliveredOn,
        });
        misses = await againstPaper(
          stored,
          input.partOfInvoiceTotal as string | undefined,
          'Nothing was saved'
        );
        return stored;
      });
      const name = saved.name as string;

      return {
        result: {
          ...(await serializeInvoice(fyo, saved, content.deliveredOn)),
          ...(await deliveredOnSaid(saved, content.deliveredOn)),
          ...(await fixedAssetLinesField(saved)),
          ...(await prepaidLinesField(saved)),
          ...(await deferredLinesField(saved)),
          ...misses,
          rates: withRuleEffects(rates, content),
          // Issue 466: it may be for goods that are invoiced already.
          ...(await invoicedAgainField(saved)),
          // Issue 237: a warning, never a refusal; absent with none.
          ...(await withControlFindings(fyo, { schemaName, name })),
        },
        reference: { schemaName, name },
      };
    },
  };
}

export const createDraftSalesInvoice = createDraftTool(SALES_INVOICE);
export const createDraftPurchaseInvoice = createDraftTool(PURCHASE_INVOICE);

/** Issue 407: what an update needs, but for one of the exemption alone. */
const UNLESS_MARK = 'Needed, unless takeExemption is given alone.';

const updateInput = s.object({
  ...peppolFields,
  ...billFields,
  ...vatInvoiceInput,
  ...partOfInvoiceInput,
  ...writeFields,
  schemaName: s.enum([SALES_INVOICE, PURCHASE_INVOICE] as const, 'Type of the draft invoice to change.'),
  name: s.string({ max: 200, description: 'Draft invoice name, e.g. "SINV-1001".' }),
  party: s.optional(
    s.string({
      max: 200,
      description: `Customer (sales) or supplier (purchase). ${UNLESS_MARK}`,
    })
  ),
  date: s.optional(s.date(`Invoice date, YYYY-MM-DD. ${UNLESS_MARK}`)),
  items: s.optional(s.array(
    s.object({
      ...lineFields('any'),
      // Issue 381: a purchase line's fixed asset account.
      ...lineAccountUpdateInput,
      // #42 P4: the line's cost centre and project.
      ...dimensionInputs,
      // #90 (agent r219): a sales line's donor restriction.
      ...restrictionInput,
      // Issue 265: what a cooperative's line is for.
      ...linePurposeInput,
      orderItem: s.optional(
        s.string({
          max: 200,
          description:
            "#47: only for a draft made from an order: which of the order's lines this line is (get_order lines[].orderItem). Optional: a line without it takes the order's next unused line of the same item, cost centre and project, else of the same item, so a line can be left out, put back or reordered. Leave a line out to bill it on another invoice. Refused on a draft not made from an order.",
        })
      ),
    }),
    { min: 1, max: 200, description: `All its lines. ${UNLESS_MARK}` }
  )),
  account: s.optional(
    s.string({ max: 200, description: 'Receivable (sales) or payable (purchase) account.' })
  ),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for a party whose currency is not the company's (a foreign-currency invoice), and then required (for one in VND on books kept in another currency: vndRate instead): the company-currency amount of one unit of the invoice's currency, as the caller has it (e.g. the rate on the contract or the customs declaration). Pacioli never picks a rate. Each ledger row posts at round(amount × rate).",
    })
  ),
  ...vndRateInput(
    'an invoice',
    ' A draft saved with exchangeRate may be given that same exchangeRate again; any other rate is a vndRate.'
  ),
  terms: s.optional(s.string({ max: 5000 })),
  dueDate: s.optional(
    s.date(
      "#45: when payment is due, YYYY-MM-DD, on or after the invoice date. Default: the invoice date plus the party's payment terms (paymentTermDays), else the company's for the side (update_accounting_settings), else none. A date or party change recomputes it; giving dueDate sets it."
    )
  ),
  priceList: s.optional(
    s.string({
      max: 140,
      description:
        'Price list lines without a rate take theirs from; omit for none.',
    })
  ),
  coupons: s.optional(
    s.array(s.string({ max: 60 }), {
      max: 10,
      description: 'Coupon codes (sales only); omit for none. COUPON_HELD_BY_TILL as in create_draft_sales_invoice.',
    })
  ),
  gstExport: s.optional(
    s.enum(
      ['WPAY', 'WOPAY', 'none'] as const,
      "India (#52), sales invoices: whether the invoice is an export: \"WPAY\" (with payment of IGST), \"WOPAY\" (under a letter of undertaking or bond), \"none\" (not an export). Omitted: the company's defaultExportType when the customer's billing address is outside India, else none. An export goes to GSTR-1 table 6A and GSTR-3B 3.1(b); the core refuses to post one unless the billing address is abroad (EXPORT_ADDRESS_NOT_FOREIGN), every line's tax is IGST only (WOPAY: at 0%, IGST-0; WPAY: above 0) (EXPORT_TAX_MISMATCH), and, for WOPAY, a LUT is recorded for the invoice date (EXPORT_LUT_MISSING; update_accounting_settings exportLuts). Record the shipping bill with set_shipping_bill. India companies only."
    )
  ),
  redeemLoyaltyPoints: s.optional(
    s.int({
      min: 1,
      max: 100000000,
      description:
        "#16: loyalty points to redeem on this invoice (the customer's program and balance; get_customer_loyalty). Their value comes off the grand total and is debited to the program's expense account. Sales invoices only.",
    })
  ),
  // #104 P3a (core-verify r106 S4-1): the unit a sales invoice bills.
  propertyUnit: s.optional(
    s.string({
      max: 140,
      description:
        "#104 P3a, a homeowners' association's sales invoice only: the unit it bills (list_property_units). Omitted: the draft keeps its unit; \"\" clears it. The party must be the unit's owner on the invoice date (UNIT_OWNER_MISMATCH, UNIT_NO_OWNER). Changing it after approval makes the approval stale.",
    })
  ),
  // #113 C5 (task m113): a Vietnamese cooperative's mark (C2).
  memberTransaction: s.optional(
    s.enum(
      ['internal', 'external'] as const,
      `${MEMBER_TRANSACTION_HELP} On update, omitted: the draft keeps its mark, or the core sets it again when the party or date changes and the mark was the one it set.`
    )
  ),
  // Issue 245 (task dw1); issue 253: a bill's in Vietnam only.
  ...discountInput,
  ...deliveredOnInput,
  // Issue 407 (United States).
  takeExemption: s.optional(
    s.boolean(
      "United States, sales invoices only: true copies the customer's sales tax exemption, or that there is none, as it is now (set_party_sales_tax_exemption). Left out, the draft keeps the one it was made with; a change of customer copies the new customer's by itself. It changes no line's tax, but for one case: a sale that no longer counts as exempt gets its items' default taxes back on lines without tax. `totalChanged` { from, to, message } then says so: tell the Human its `message`. Given alone, with schemaName and name, it changes nothing else in the draft, and the answer shows the whole draft; `changed` is false when the draft had it already. Given with anything else, the call replaces the whole draft as always. A changed copy makes an approval of the draft out of date."
    )
  ),
});

/** The price rule on each item of a draft. */
const rulesOnLines = (doc: Doc) =>
  ((doc.pricingRuleDetail as Doc[] | null) ?? []).map((d) => ({
    item: String(d.referenceItem),
    pricingRule: String(d.referenceName),
  }));

/** Issue 15: the rules an update took off goods that are still on the draft. */
function pricingRulesRemoved(before: ReturnType<typeof rulesOnLines>, now: Doc) {
  const left = rulesOnLines(now);
  const removed = before.filter(
    (b) =>
      ((now.items as Doc[]) ?? []).some((row) => row.item === b.item) &&
      !left.some((r) => r.item === b.item && r.pricingRule === b.pricingRule)
  );
  return removed.length ? { pricingRulesRemoved: removed } : {};
}

/** The requests and approvals that a draft as it is now makes out of date. */
async function outOfDate(fyo: Fyo, saved: Doc): Promise<string[]> {
  const { schemaName } = saved;
  const hash = documentHash(saved);
  const approvals = await listApprovalRecords(fyo, {
    schemaName,
    name: String(saved.name),
  });
  // An approval recorded in an earlier content shape still covers the
  // draft when it matches in that shape (contentMatches; #50/#51).
  return approvals
    .filter(
      (a) =>
        (a.status === 'approved' || a.status === 'pending') &&
        a.contentHash !== hash &&
        !contentMatches(a, approvalContent(saved, a.action))
    )
    .map((a) => a.id);
}

/** What a call may have beside takeExemption and still be about it alone. */
const BESIDE_MARK = new Set([
  'schemaName',
  'name',
  'takeExemption',
  ...Object.keys(writeFields),
]);
const onlyTheMark = (input: object) =>
  Object.entries(input).every(
    ([key, value]) => value === undefined || BESIDE_MARK.has(key)
  );

/**
 * Issue 407: a draft takes its customer's sales tax exemption as it is now,
 * and nothing else in it changes. Only its two fields are written: a save of
 * the draft would judge its coupons and free goods again.
 */
async function takeMarkOnly(fyo: Fyo, doc: Doc, call: CallHandle) {
  const { schemaName } = doc;
  const name = String(doc.name);
  const total = (d: Doc) => moneyToString(d.grandTotal as Money);
  const beforeTax = (d: Doc) =>
    moneyToString(
      ((d.taxes ?? []) as Doc[]).reduce(
        (left, row) => left.sub(row.amount as Money),
        d.grandTotal as Money
      )
    );
  const codes = (d: Doc) =>
    ((d.coupons ?? []) as Doc[]).map((row) => String(row.coupons));
  const hashBefore = documentHash(doc);
  const its = await customerExemption(fyo, String(doc.party));
  const customerTaxExempt = !!its;
  const exemptionCertificate = its?.certificate ?? null;
  if (
    !!doc.customerTaxExempt !== customerTaxExempt ||
    ((doc.exemptionCertificate as string | null) || null) !==
      exemptionCertificate
  )
    await withDbTransaction(fyo, async () => {
      await call.attach(schemaName, name);
      await fyo.db.update(schemaName, {
        name,
        customerTaxExempt,
        exemptionCertificate,
        modified: new Date(),
        modifiedBy: fyo.auth.session.user || DEFAULT_USER,
      });
      // Nothing else changes, but for this: without the mark, an item's
      // default tax is back on the lines that left it out. Stored now, not
      // first shown when approval is asked for.
      if (customerTaxExempt) return;
      const unmarked = await loadDoc(fyo, schemaName, name, 'name');
      for (const row of (unmarked.items ?? []) as Doc[]) {
        const item = row.tax ? null : await loadRaw(fyo, 'Item', String(row.item));
        if (!item || !(await itemDefaultTax(fyo, item))) continue;
        (unmarked as Invoice).takeDefaultTaxes();
        await unmarked.sync();
        return;
      }
    });
  const saved = await loadDoc(fyo, schemaName, name, 'name');
  // The save judged its prices again, as any save of a draft does: said apart
  // from the tax, or a lost coupon would look like tax.
  const net = [beforeTax(doc), beforeTax(saved)];
  const left = codes(saved);
  const lost = codes(doc).filter((code) => !left.includes(code));
  const repriced =
    net[0] === net[1]
      ? ''
      : ` Not all of that is tax: ${
          lost.length
            ? `coupon ${lost.join(', ')} no longer applies, so`
            : 'the discounts and pricing rules were applied again as they are now, and'
        } the total before tax has changed from ${net[0]} to ${net[1]}.`;
  return {
    result: {
      ...(await serializeInvoice(fyo, saved)),
      changed: hashBefore !== documentHash(saved),
      ...(total(doc) === total(saved)
        ? {}
        : {
            totalChanged: {
              from: total(doc),
              to: total(saved),
              message: `Tell the Human: the sale no longer counts as exempt, so the usual sales tax of its items is back on it, and its total has changed from ${total(
                doc
              )} to ${total(saved)}.${repriced}`,
              ...(lost.length ? { couponsLost: lost } : {}),
            },
          }),
      approvalsInvalidated: await outOfDate(fyo, saved),
    },
    reference: { schemaName, name },
  };
}

export const updateDraftInvoice: WriteTool = {
  name: 'update_draft_invoice',
  kind: 'write',
  description:
    "Replace the content of a DRAFT sales or purchase invoice (party, date, all lines, and issue 245's discount off the whole invoice: give discountAmount or discountPercent again to keep it; left out, the discount is removed). Posts nothing. Issue 407, United States: takeExemption: true alone, with schemaName and name, changes the draft's sales tax exemption only. Issue 381: a line whose item is on another account on the draft than the item's own says it again in items[].account, or null; left out, it is refused (LINE_ACCOUNT_LEFT_OUT). `fixedAssetLines` and `prepaidLines` as create_draft_purchase_invoice. Any approval for the previous content becomes stale (listed in approvalsInvalidated); request a new approval before submitting. For a purchase invoice the answer has `controlFindings` when it looks like another bill (issue 237), or `controlFindingsUnavailable` when the check could not run, as create_draft_purchase_invoice does. Issue 287, Vietnam: the answer may carry `vatInCost` (this company can't deduct the bill's VAT, so it is part of the cost; keep the lines and the VAT as the supplier printed them): tell the Human its message, and act on its `left` before request_approval. Issue 298, Vietnam: `contractorVat` (a VAT template on the bill of a foreign contractor whose tax this company withholds; `mayCharge`: no VAT is withheld for them; `vatInvoice`: the bill has a Vietnamese VAT invoice’s series and number, so leave its tax): tell the Human its `words` before request_approval, and take the tax off (update_draft_invoice) only when the Human says they gave no Vietnamese VAT invoice; if they gave one, enter its invoiceSeries and invoiceNumber on the bill. Issue 321, Vietnam: `vatOnDirectSale` (this company pays VAT as a percentage of revenue, and the draft adds VAT): tell the Human its message, act on its `steps` before request_approval, and change an item only when the owner agrees. Issue 15: pricingRulesRemoved ({item, pricingRule}, absent with none) names the price rules that no longer apply and were taken off, such as one that was switched off: tell the Human, as the total may be higher.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const schemaName = input.schemaName as InvoiceSchema;
    const doc = await loadDoc(fyo, schemaName, input.name, 'name');
    // #21: a till session's invoice is changed by the till only.
    await assertNotTillDocument(fyo, schemaName, input.name, "it's changed");
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(fyo, schemaName, input.name);
    if (doc.submitted || doc.cancelled) {
      throw conflict(
        `${schemaName} ${input.name} is ${doc.cancelled ? 'cancelled' : 'submitted'}; only drafts can be changed`,
        { field: 'name', status: doc.cancelled ? 'Cancelled' : 'Submitted' }
      );
    }

    if (doc.returnAgainst) {
      throw fieldError(
        'name',
        `${input.name} is a credit note against ${String(doc.returnAgainst)}; it cannot be changed with update_draft_invoice. Create another credit note with create_draft_credit_note instead.`,
        'BUSINESS_RULE_VIOLATION'
      );
    }

    if (input.takeExemption && !doc.fieldMap.customerTaxExempt)
      throw fieldError(
        'takeExemption',
        `${schemaName} ${input.name} has no sales tax exemption: that is on a US company's sales invoices. Leave takeExemption out.`
      );

    if (input.propertyUnit !== undefined && !doc.fieldMap.propertyUnit) {
      throw fieldError(
        'propertyUnit',
        `${schemaName} ${input.name} has no unit: a unit is billed on a homeowners' association's sales invoice. Leave propertyUnit out.`
      );
    }

    if (input.takeExemption && onlyTheMark(input))
      return await takeMarkOnly(fyo, doc, call);
    const { party, date, items } = input;
    if (!party || !date || !items)
      throw validationError(
        Object.entries({ party, date, items })
          .filter(([, value]) => !value)
          .map(([field]) => ({
            field,
            message: input.takeExemption
              ? 'is required with anything else than takeExemption; to change the exemption alone, give only schemaName, name and takeExemption'
              : 'is required',
            rule: 'required' as const,
          }))
      );

    const content = contentFrom(schemaName, input as Record<string, unknown>);
    if (doc.currency === 'VND') content.storedRate = Number(doc.exchangeRate);
    // Issue 407: a draft keeps its own mark, unless it gets another customer
    // or takes over the customer's.
    if (schemaName === SALES_INVOICE) {
      const its = await countsAsExempt(fyo, content.party);
      content.isExemptSale =
        input.takeExemption || content.party !== doc.party
          ? its
          : !!doc.customerTaxExempt;
      content.isDraftUnmarked = its && !content.isExemptSale;
    }
    // Issue 321: where the goods of this draft left on a posted shipment.
    if (schemaName === SALES_INVOICE && (doc.order || doc.backReference)) {
      content.shippedOn = new Map();
      for (const row of (doc.items ?? []) as Doc[]) {
        const day = await shipmentDay(fyo, doc, row);
        if (day) content.shippedOn.set(String(row.item), day);
      }
    }
    if (schemaName === PURCHASE_INVOICE && doc.backReference) {
      const keys = await severalPrices(fyo, String(doc.backReference));
      content.atPrices = new Set([...keys].map((k) => k.split('\u0000')[0]));
    }
    content.receipt = (doc.backReference as string | null) ?? null;
    content.onDraft = ((doc.items ?? []) as Doc[]).map((row) => ({
      item: String(row.item),
      account: String(row.account),
    }));
    const rates = await validateContent(fyo, schemaName, content, 'account');
    const hashBefore = documentHash(doc);
    const daysBefore = deliveredOnLines(doc);
    const rulesBefore = rulesOnLines(doc);

    // #47 (lead r68): a draft made from an order keeps its order and each
    // line's order line while the line stays the same item; anything else
    // is refused, naming the order line (the core refuses the inconsistent
    // result too, as a backstop). verifier-2 r77: lines are matched to the
    // order's lines by item (or by orderItem when given), not by position,
    // so any line can be left out, put back, or the lines reordered. What
    // is left on the order is the core's check, at the batch and at posting.
    const fromOrder = (doc.order as string) || null;
    const orderLines = fromOrder
      ? (
          (await fyo.db.getAllRaw(
            schemaName === SALES_INVOICE
              ? 'SalesOrderItem'
              : 'PurchaseOrderItem',
            {
              fields: ['name', 'item', 'costCenter', 'project'],
              filters: { parent: fromOrder },
              orderBy: 'idx',
              order: 'asc',
            }
          )) as {
            name: string;
            item: string;
            costCenter?: unknown;
            project?: unknown;
          }[]
        ).map((r) => ({
          item: r.item,
          orderItem: r.name,
          costCenter: dimensionKey(r.costCenter),
          project: dimensionKey(r.project),
        }))
      : [];
    const lineOrderItems = (items as { orderItem?: string }[]).map(
      (l) => l.orderItem
    );
    content.items = content.items.map((l) => {
      const copy = { ...l } as typeof l & { orderItem?: string };
      delete copy.orderItem;
      return copy;
    });
    let matched: string[] = [];
    if (!fromOrder) {
      const at = lineOrderItems.findIndex((o) => o !== undefined);
      if (at >= 0)
        throw fieldError(
          `items[${at}].orderItem`,
          `${input.name} wasn't made from an order; its lines have no order line`
        );
    } else {
      if (content.party !== doc.party)
        throw fieldError(
          'party',
          `${input.name} was made from order ${fromOrder}, for ${String(
            doc.party
          )}; its party can't change. Draft another invoice for ${content.party}.`
        );
      const used = new Set<string>();
      const named = new Set(
        lineOrderItems.filter((o): o is string => o !== undefined)
      );
      const lineWords = (o: { item: string; orderItem: string }) =>
        `order ${fromOrder} line ${o.orderItem} (${o.item})`;
      // #42 (lead r122 item 3): a line without orderItem takes the order's
      // next unused line of its item, cost centre and project; the lines
      // left take the next unused line of the item. The exact ones go
      // first, so a line without a centre can't take a centre's order line
      // that a later line of that centre matches exactly.
      const free = (x: { orderItem: string }) =>
        !used.has(x.orderItem) && !named.has(x.orderItem);
      const exact = new Map<number, string>();
      content.items.forEach((line, i) => {
        if (lineOrderItems[i] !== undefined) return;
        const o = orderLines.find(
          (x) =>
            x.item === line.item &&
            x.costCenter === dimensionKey(line.costCenter) &&
            x.project === dimensionKey(line.project) &&
            free(x) &&
            ![...exact.values()].includes(x.orderItem)
        );
        if (o) exact.set(i, o.orderItem);
      });
      for (const o of exact.values()) used.add(o);
      matched = content.items.map((line, i) => {
        const given = lineOrderItems[i];
        if (given !== undefined) {
          const o = orderLines.find((x) => x.orderItem === given);
          if (!o)
            throw fieldError(
              `items[${i}].orderItem`,
              `${given} isn't one of order ${fromOrder}'s lines (${orderLines
                .map(lineWords)
                .join('; ')})`
            );
          if (used.has(given))
            throw fieldError(
              `items[${i}].orderItem`,
              `${lineWords(o)} is on two lines; give each order line once`
            );
          if (line.item !== o.item)
            throw fieldError(
              `items[${i}].item`,
              `${input.name} line ${i + 1} is ${lineWords(
                o
              )}; it stays that item. Change its quantity, rate or tax, or leave it out.`
            );
          used.add(given);
          return given;
        }
        const mine = exact.get(i);
        if (mine) return mine;
        const o = orderLines.find((x) => x.item === line.item && free(x));
        if (!o) {
          const same = orderLines.filter((x) => x.item === line.item);
          throw fieldError(
            `items[${i}].item`,
            same.length
              ? `order ${fromOrder} has ${same.length} line${
                  same.length > 1 ? 's' : ''
                } of ${line.item} (${same
                  .map(lineWords)
                  .join(
                    '; '
                  )}), each on another line already; a line can't be added here (draft_invoice_from_order makes the order's lines; another invoice takes the rest)`
              : `${input.name} was made from order ${fromOrder}, and ${
                  line.item
                } isn't on any of its lines (${orderLines
                  .map(lineWords)
                  .join(
                    '; '
                  )}); a line can't be added here (draft_invoice_from_order makes the order's lines; another invoice takes the rest)`
          );
        }
        used.add(o.orderItem);
        return o.orderItem;
      });
    }

    // Issue 242 (verifier S3) and 340: a VAT invoice given to the draft, or
    // moved with it to another seller, is refused when it is in the books.
    const had = {
      series: doc.fieldMap.invoiceSeries ? String(doc.invoiceSeries ?? '') : '',
      number: doc.fieldMap.invoiceNumber ? String(doc.invoiceNumber ?? '') : '',
    };
    const series = content.invoiceSeries ?? had.series;
    const number = content.invoiceNumber ?? had.number;
    if (
      series &&
      number &&
      (content.party !== doc.party ||
        series !== had.series ||
        number !== had.number)
    ) {
      const own = dateToISO(doc.invoiceDate) ?? undefined;
      const { date } = await assertVatInvoiceOnce(
        fyo,
        schemaName,
        content.party,
        series,
        number,
        {
          except: input.name,
          receipt: (doc.backReference as string | null) ?? undefined,
          part: input.partOfInvoice,
          total: input.partOfInvoiceTotal,
          date: content.invoiceDate ?? own,
        }
      );
      if (date && !content.invoiceDate) content.invoiceDate = date;
    }

    if (input.takeExemption)
      content.takesMark = {
        its: await customerExemption(fyo, content.party),
      };
    const was = moneyToString(doc.grandTotal as Money);
    await applyContent(fyo, doc, content);
    if (fromOrder)
      for (const [i, row] of ((doc.items as Doc[]) ?? []).entries())
        await row.set('orderItem', matched[i]);
    const before = await checkInvoice(fyo, doc, content);
    if (before.length) {
      throw coreChanged(before, 'before saving; nothing was saved');
    }

    let misses = {};
    // #15: saved and checked together, so a draft the pricing rules made
    // into something else is left as it was.
    const saved = await withDbTransaction(fyo, async () => {
      await call.attach(schemaName, input.name);
      await doc.sync().catch(restrictionOnItems);
      const stored = await loadDoc(fyo, schemaName, input.name, 'name');
      const after = await checkInvoice(fyo, stored, content, true);
      if (after.length) {
        throw coreChanged(after, 'while saving; the draft is unchanged');
      }
      // Issue 371: as for a new draft of another bill of a receipt.
      const why = await furtherBillProblem(fyo, stored as Invoice);
      if (why)
        throw fieldError(
          'items',
          `${input.name} can't be changed so: ${why}. The draft is unchanged.`,
          'BUSINESS_RULE_VIOLATION'
        );
      // Issue 253: more goods than its receipt has, and a discount.
      const past = await discountPastReceipt(fyo, stored as Invoice);
      if (past)
        throw validationError([
          {
            field: content.discount
              ? discountField(content.discount)
              : 'items',
            code: 'DISCOUNT_PAST_RECEIPT',
            message: `${input.name} can't be changed so: ${past}. The draft is unchanged.`,
          },
        ]);
      // #42 (lead r122 item 5): a default centre can make two lines alike.
      assertStoredLinesUnique(stored, content.items, 'items', content.atPrices);
      await assertNoPrepaidDiscount(stored);
      await assertDeferredLines(stored);
      await assertSaleInCut(stored, {
        field: (line) => `items[${line - 1}].tax`,
        deliveredOn: content.deliveredOn,
        kept: 'The draft is unchanged.',
        daysLeftOut: daysBefore.flatMap((day) => day ?? []),
      });
      misses = await againstPaper(
        stored,
        input.partOfInvoiceTotal,
        'The draft is unchanged',
        was
      );
      return stored;
    });

    const hashAfter = documentHash(saved);
    const approvalsInvalidated = await outOfDate(fyo, saved);

    return {
      result: {
        ...deliveredOnRemoved(
          await serializeInvoice(fyo, saved, content.deliveredOn),
          daysBefore,
          saved,
          content.deliveredOn
        ),
        ...(await deliveredOnSaid(saved, content.deliveredOn)),
        ...(await fixedAssetLinesField(saved)),
        ...(await prepaidLinesField(saved)),
          ...(await deferredLinesField(saved)),
        ...(await leavesOutField(saved)),
        ...(await moreThanLeftField(saved)),
        ...misses,
        changed: hashBefore !== hashAfter,
        approvalsInvalidated,
        ...pricingRulesRemoved(rulesBefore, saved),
        rates: withRuleEffects(rates, content),
        ...(await invoicedAgainField(saved)),
        // Issue 237: a warning, never a refusal; absent with none.
        ...(await withControlFindings(fyo, {
          schemaName: saved.schemaName,
          name: input.name,
        })),
      },
      reference: { schemaName, name: input.name },
    };
  },
};

const submitInput = s.object({
  ...writeFields,
  schemaName: s.enum(POSTABLE_SCHEMAS, 'Record type of the draft to submit.'),
  name: s.string({ max: 200, description: 'Document name, e.g. "SINV-1001", "PINV-1001", "PAY-1001".' }),
  toldReplies: s.optional(
    s.array(s.int({ min: 1, max: 1_000_000 }), {
      max: 200,
      description:
        'After ANSWER_SINCE_APPROVAL: the numbers of the answers the Human (never a Delegate) has heard word for word, and after hearing them said to post as approved. The answer itself, even one that says to post, is not that word. Never one that you haven\'t told them. One with onlyOwner in list_questions, or not there any more: you don\'t have its words, so tell the owner its number, and they read it on the page “People your agent may ask” before they say whether to post.',
    })
  ),
});

/**
 * The approval a posting used, as shown in results: a single approval, or
 * the batch item and its batch (Spike 04).
 */
export async function approvalUsed(fyo: Fyo, ref: string) {
  if (BATCH_ITEM_ID.test(ref)) {
    const item = await getBatchItem(fyo, ref);
    return item
      ? {
          kind: 'batch',
          id: ref,
          batchId: item.batch,
          schemaName: item.schemaName,
          name: item.name,
          contentHash: item.contentHash,
          posted: item.consumedAt ? { at: item.consumedAt, by: item.consumedBy, idempotencyKey: item.consumedByKey } : null,
        }
      : null;
  }
  const approval = await getApproval(fyo, ref);
  return approval ? await describeApproval(fyo, approval) : null;
}

/** The approval ref a previous call with `key` posted `doc` with (resume). */
export async function postedWith(fyo: Fyo, doc: Doc, key: string): Promise<string | null> {
  const matches = await matchesOfPosted(fyo, doc, 'submit');
  const single = await approvalForPosted(fyo, doc, 'submit', key, matches);
  // One that this call used goes first; then one never marked used.
  if (single?.consumedAt) return single.id;
  const item = await batchItemForPosted(fyo, {
    schemaName: doc.schemaName,
    name: doc.name as string,
    content: approvalContent(doc, 'submit'),
    key,
    matches,
  });
  if (item?.consumedAt) return item.id;
  return single?.id ?? item?.id ?? null;
}

/** Run a posting; a refusal by the posting gate surfaces as the gate's own error. */
export async function postOrRefuse(doc: Doc, post: () => Promise<unknown>) {
  try {
    await post();
  } catch (error) {
    throw refusalFor(doc, error);
  }
}

/**
 * What posting checks before the core does: a settlement still covered by the
 * amount on account; the pricing rules and coupons still as applied (#15); a
 * receipt or shipment made from an invoice still within it (#19). Only a
 * rehearsal gives `rehearsed` (assertPricingCurrent).
 */
export async function assertSubmittable(
  fyo: Fyo,
  doc: Doc,
  rehearsed: string | null = null
): Promise<PricePaid[]> {
  await assertSettlementCovered(fyo, doc);
  const paid = await assertPricingCurrent(fyo, doc, rehearsed);
  await assertTransferWithinInvoice(fyo, doc);
  await assertReturnStands(doc);
  return paid;
}

/**
 * Issue 364: a goods return that others or a bill have overtaken. Issue 379:
 * or one, or a debit note, made before it asked about goods at another price.
 */
async function assertReturnStands(doc: Doc) {
  const before = async () => {
    const why = await draftedBefore(doc);
    return why && { reason: DRAFTED_BEFORE, why };
  };
  const problem = (await returnProblem(doc)) ?? (await before());
  if (!problem) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${String(doc.schemaName)} ${String(doc.name)}: ${problem.why}. Nothing was posted.`,
    { field: 'name', schemaName: doc.schemaName, name: doc.name, reason: problem.reason }
  );
}

/**
 * Posts a draft: the one way for submit_document, a batch, the approval UI
 * and, since issue 259, the trial at approving, so that they can't differ.
 * The approval check is the posting gate (agent-tools/postingGate.ts): the
 * core asks it inside submit(), with the content it is about to write, and
 * writes nothing if it refuses. Returns the approval or batch item used.
 */
export async function submitChecked(
  fyo: Fyo,
  doc: Doc,
  beforeSubmit: () => Promise<void> = () => Promise.resolve()
): Promise<string | null> {
  const paid = await assertSubmittable(fyo, doc);
  await beforeSubmit();
  await keepingCoupons(doc, () =>
    postOrRefuse(doc, () => doc.submit())
  );
  notePaid(paid);
  return approvalRefFor(doc, 'submit') ?? null;
}

/**
 * Issue 328: cancels a posted document: the one way for cancel_document and
 * for the trial at approving, so that they can't differ. The gate is asked by
 * the core inside cancel(), before anything is written.
 */
export async function cancelChecked(
  fyo: Fyo,
  doc: Doc,
  beforeCancel: () => Promise<void> = () => Promise.resolve()
): Promise<void> {
  // Issues 491, 495: the core and its gate refuse these too, but some only
  // after what names documents to cancel first.
  await assertNotRefusedForGood(fyo, doc, { at: 'cancel' });
  // verifier-2 r51: not a receipt or shipment a posted invoice was made from.
  await assertNoPostedInvoiceFrom(fyo, doc);
  await beforeCancel();
  try {
    await postOrRefuse(doc, () => doc.cancel());
  } catch (error) {
    throw await cancelRefusal(doc, error);
  }
}

/** A payment's invoice outstanding as it stands, before a submit or cancel. */
async function paymentInvoiceOutstanding(fyo: Fyo, doc: Doc): Promise<Money | null> {
  if (doc.schemaName !== PAYMENT) return null;
  const ref = ((doc.for as Doc[]) ?? [])[0];
  const invoice = ref ? await loadRaw(fyo, ref.referenceType as string, ref.referenceName as string) : null;
  return (invoice?.outstandingAmount as Money) ?? null;
}

async function submitResult(fyo: Fyo, doc: Doc, approvalId: string, outstandingBefore: Money | null) {
  const approvalOut = await approvalUsed(fyo, approvalId);
  if (doc.schemaName === PAYMENT) {
    return { ...(await paymentSubmitResult(fyo, doc, outstandingBefore)), approval: approvalOut };
  }
  if (doc.schemaName === JOURNAL_ENTRY) {
    return { ...(await serializeJournalEntry(fyo, doc)), approval: approvalOut };
  }
  // #18: a stock document has its own shape (no invoice status or taxes).
  if (isStockSchema(doc.schemaName)) {
    return {
      ...(await serializeStockDocument(fyo, doc)),
      ...(await invoicedBeforeField(doc)),
      ...(await vatCutInvoicedBeforeField(doc)),
      approval: approvalOut,
    };
  }
  return {
    ...(await serializeInvoice(fyo, doc)),
    ...(await customerExemptNow(doc)),
    ...(await postedWithoutTax(doc)),
    ...(await leftLaterField(doc)),
    ...(await taxSetSince(doc, approvalOut && 'batchId' in approvalOut ? String(approvalOut.batchId) : approvalId)),
    approval: approvalOut,
  };
}

export const submitDocument: WriteTool = {
  name: 'submit_document',
  kind: 'write',
  description:
    'Post a draft (SalesInvoice, PurchaseInvoice, Payment or JournalEntry) to the ledger. This is the only tool that posts. The core asks the posting gate, which requires an approval that an approver has approved for the document exactly as it is about to be written; otherwise it is refused (APPROVAL_REQUIRED, APPROVAL_PENDING, APPROVAL_REJECTED, APPROVAL_STALE, APPROVAL_INVALID, or POSTING_REFUSED e.g. for makeAutoPayment) and nothing is posted. The result includes the ledger entries posted and the approval used. APPROVAL_REJECTED also when it was approved and then rejected, alone or in a batch (issue 383, `overruledBy` with the rejection and its reason): the latest decision counts. Or with `reason` JOURNAL_ENTRY_TAKEN_BACK (`notPosted`): a journal entry of its batch was rejected later, so nothing of that batch posts, as submit_batch says. Tell the Human why it was rejected before you ask again. APPROVAL_RULES_NOT_MET: approved, but the company\'s approval rules ask for somebody else now (`reason`, `rulesApply`, `whoCanApprove`); with `booksRate` { currency, rate, document } when it counts at the books\' rate, which may have risen since (issue 378). Ask for approval again, once, and tell the Human why. Issue 407, United States: APPROVAL_STALE with `staleCause` CUSTOMER_EXEMPTION_CHANGED: the customer\'s sales tax exemption changed after the request, so whoever approved it hasn\'t seen that. Do what the error says; never change the customer back to make it post. EXEMPTION_ASKED_AGAIN: it was asked for again since, and only `staleCustomer.newerRequest` counts. With `details.reason` TAX_LEFT_OUT_NEEDS_PERSON: a Delegate approved an exempt sale that leaves out an item\'s usual tax; ask again and tell the Human that they have to decide it. `customerExemptNow` in the answer: the posted sale charged sales tax, and its customer is marked as exempt now: tell the Human its `message`. `usualTaxSince`: an exempt sale posted without tax, as approved, and its item got a usual tax after approval was asked for: tell the Human its `message` too. ANSWER_SINCE_APPROVAL (issue 310): somebody answered a question about it, and whoever approved it wasn\'t shown the answer; or they were, and the owner has since taken back that it belongs there (`takenBack`). Nothing was posted and the approval stays valid. Tell the Human, also when a Delegate approved it, what the answer says, word for word, and wait. Pass its number in `toldReplies`, with a new idempotencyKey, only after they have said, after hearing it, to post as approved. If they don\'t, or they want the draft changed, don\'t post. With `approvalStale` on the document, and no `toldReplies` in `details`, that approval can\'t post it any more: tell the Human the answer, and ask for approval again.',
  input: submitInput,
  async run(ctx, input: InferShape<typeof submitInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, input.schemaName, input.name, 'name');
    const resumed =
      call.reference?.schemaName === input.schemaName &&
      call.reference?.name === input.name;

    if (doc.cancelled) {
      throw conflict(`${input.schemaName} ${input.name} is cancelled and cannot be submitted`, {
        field: 'name',
        status: 'Cancelled',
      });
    }

    if (doc.submitted) {
      const used = resumed ? await postedWith(fyo, doc, call.key) : null;
      if (resumed && used) {
        await consumeApprovalRef(fyo, used, { agentId: input.agentId, key: call.key });
        return { result: await submitResult(fyo, doc, used, null), reference: call.reference };
      }

      throw conflict(
        `${input.schemaName} ${input.name} is already submitted; nothing was changed`,
        { field: 'name', status: 'Submitted' }
      );
    }

    // Issue 310: an answer that whoever approved it wasn't shown.
    await assertAnswersKnownOf(fyo, doc, input.toldReplies);
    const outstandingBefore = await paymentInvoiceOutstanding(fyo, doc);

    let approvalId: string | null;
    try {
      approvalId = await submitChecked(fyo, doc, () => call.attach(input.schemaName, input.name));
    } catch (error) {
      // Lead's discard rule: a core or tool refusal under a current approval
      // or batch is recorded on it, so the draft can be discarded (lapse.ts).
      await recordSubmitRefusal(fyo, doc, error, {
        agentId: input.agentId,
        key: call.key,
      });
      throw error;
    }

    if (!approvalId) {
      throw new AgentToolError(
        'EXECUTION_ERROR',
        `${input.schemaName} ${input.name}: submit() returned without an approval from the posting gate. Investigate before continuing.`,
        { field: 'name' }
      );
    }
    await consumeApprovalRef(fyo, approvalId, { agentId: input.agentId, key: call.key });
    const submitted = await loadDoc(fyo, input.schemaName, input.name, 'name');

    return {
      result: await submitResult(fyo, submitted, approvalId, outstandingBefore),
      reference: { schemaName: input.schemaName, name: input.name },
    };
  },
};

const cancelInput = s.object({
  ...writeFields,
  schemaName: s.enum(POSTABLE_SCHEMAS, 'Record type of the posted document to cancel.'),
  name: s.string({ max: 200, description: 'Document name, e.g. "SINV-1001", "PINV-1001", "PAY-1001", "JV-1001".' }),
  toldReplies: s.optional(
    s.array(s.int({ min: 1, max: 1_000_000 }), {
      max: 200,
      description:
        'After ANSWER_SINCE_APPROVAL: the numbers of the answers the Human (never a Delegate) has heard word for word, and after hearing them said to cancel as approved. The answer itself, even one that says to cancel, is not that word. Never one that you haven\'t told them. For one whose words you don\'t have, see submit_document.',
    })
  ),
});

export const cancelDocument: WriteTool = {
  name: 'cancel_document',
  kind: 'write',
  description:
    'Cancel a posted SalesInvoice, PurchaseInvoice, Payment, JournalEntry or stock document (Shipment, PurchaseReceipt, StockMovement): the core writes reversing ledger entries. A payment is cancelled whatever its invoice\'s outstanding now is (e.g. a first payment after a later one settled the invoice): the cancel reverses exactly what it posted and its amount comes back to the invoice\'s outstanding (invoice.outstandingBefore / outstandingAfter in the result). Like posting, this needs its own approval: request_approval { schemaName, name, action: "cancel" }, then an approver approves it. Without a current approved cancel approval it is refused (APPROVAL_REQUIRED, APPROVAL_PENDING, APPROVAL_REJECTED, APPROVAL_STALE, APPROVAL_INVALID) and nothing changes. Issue 328: the last decision counts, so an approved cancel that was rejected later is refused too (APPROVAL_REJECTED); details.rejected, askAgainFrom and next say how to go on, as request_approval describes. An invoice with posted payments is refused (CONFLICT): cancel each payment first, on its own approval. A sales invoice that redeemed loyalty points gives `loyaltyProgram` (name, enabledBefore, enabled, used, maximumUse, message): one use comes back, and the program is switched back on only when its use limit switched it off; one switched off otherwise stays off. Issue 281: the cancel of a stock document, or of a purchase invoice whose VAT or discount went into its goods\' cost, can be refused with details.cancelFirst, as request_approval says, when goods went out since the approval; and its result names every later document that keeps a cost that counted it, as of now (`keepsCost`): tell the Human `keepsCostNote`. ANSWER_SINCE_APPROVAL (issue 310): somebody answered a question about the document, and whoever approved cancelling it wasn\'t shown the answer; or they were, and the owner has since taken back that it belongs there (`takenBack`). Nothing was cancelled and the approval stays valid. Tell the Human, also when a Delegate approved it, what the answer says, word for word, and wait. Pass its number in `toldReplies`, with a new idempotencyKey, only after they have said, after hearing it, to cancel as approved. If they don\'t, don\'t cancel. With `approvalStale` on the document, and no `toldReplies` in `details`, that approval can\'t cancel it any more: tell the Human the answer, and ask for approval again. `answersToTell` in a result, or in the `details` of a CONFLICT that says already cancelled: a cancellation had broken off, and such an answer had come: tell the Human. If a call gets no answer, send it again with the same idempotencyKey.',
  input: cancelInput,
  async run(ctx, input: InferShape<typeof cancelInput.shape>, call) {
    const { fyo } = ctx;
    const doc = await loadDoc(fyo, input.schemaName, input.name, 'name');
    const resumed =
      call.reference?.schemaName === input.schemaName &&
      call.reference?.name === input.name;

    if (doc.cancelled) {
      const matches = await matchesOfPosted(fyo, doc, 'cancel');
      const used = resumed ? await approvalForPosted(fyo, doc, 'cancel', call.key, matches) : null;
      if (resumed && used) {
        // Issue 310: it is only finished; an answer is named, never a refusal.
        const answers = await answersToTellAfterCancel(fyo, doc, used.id, input.toldReplies);
        await markConsumed(fyo, used.id, { agentId: input.agentId, key: call.key });
        return { result: { ...(await submitResult(fyo, doc, used.id, null)), ...answers }, reference: call.reference };
      }
      throw conflict(`${input.schemaName} ${input.name} is already cancelled; nothing was changed`, {
        field: 'name',
        status: 'Cancelled',
        ...(await answersToTellIfBrokenOff(fyo, doc, input.toldReplies)),
      });
    }

    if (!doc.submitted) {
      throw conflict(
        `${input.schemaName} ${input.name} is a draft; only posted documents can be cancelled (a draft posts nothing)`,
        { field: 'name', status: 'Draft' }
      );
    }

    // Issue 310: an answer that whoever approved cancelling it wasn't shown.
    // None is recorded between this and the cancel: the whole call has one
    // place in the company's write queue (invoke.ts).
    await assertAnswersKnownToCancel(fyo, doc, input.toldReplies);
    const outstandingBefore = await paymentInvoiceOutstanding(fyo, doc);
    // agent r214 (#82 S4 2, Product/UX): a redemption's cancel says what
    // its program is now, so the agent needn't read it again.
    const program = await redeemedProgramState(fyo, doc);
    // Issue 281: the later documents that keep a cost that counted it, as
    // they are now: a sale made since the approval among them.
    const keeps = await keepsOfCancel(doc);
    try {
      await cancelChecked(fyo, doc, () => call.attach(input.schemaName, input.name));
    } catch (error) {
      // As for a submit: whoever approved it sees why nothing was cancelled.
      await recordCancelRefusal(fyo, doc, error, { agentId: input.agentId, key: call.key });
      throw error;
    }

    const approvalId = approvalRefFor(doc, 'cancel');
    const cancelled = await loadDoc(fyo, input.schemaName, input.name, 'name');
    if (!cancelled.cancelled || !approvalId) {
      throw new AgentToolError(
        'EXECUTION_ERROR',
        `${input.schemaName} ${input.name}: cancel() returned but the document is ${cancelled.cancelled ? 'cancelled without an approval from the posting gate' : 'not cancelled'}. Investigate before continuing.`,
        { field: 'name', approvalId }
      );
    }
    await markConsumed(fyo, approvalId, { agentId: input.agentId, key: call.key });

    const result = {
      ...(await submitResult(fyo, cancelled, approvalId, outstandingBefore)),
      ...(await saidKeepsCost(cancelled, keeps, true)),
    };
    return {
      result: program ? { ...result, loyaltyProgram: await cancelledProgramWords(fyo, program) } : result,
      reference: { schemaName: input.schemaName, name: input.name },
    };
  },
};

type ProgramBefore = { name: string; enabled: boolean; byUsage: boolean; ofReturn: boolean; used: number };

/** A redeeming sales invoice's program, as it is before the cancel. */
async function redeemedProgramState(fyo: Fyo, doc: Doc): Promise<ProgramBefore | null> {
  const name = doc.loyaltyProgram as string | undefined;
  if (doc.schemaName !== 'SalesInvoice' || !doc.redeemLoyaltyPoints || !name) return null;
  if (!(await fyo.db.exists('LoyaltyProgram', name))) return null;
  const row = (await fyo.db.get('LoyaltyProgram', name, ['isEnabled', 'disabledByUsage', 'used'])) as {
    isEnabled?: unknown;
    disabledByUsage?: unknown;
    used?: unknown;
  };
  return {
    name,
    enabled: Boolean(Number(row.isEnabled)),
    byUsage: Boolean(Number(row.disabledByUsage)),
    ofReturn: Boolean(doc.isReturn),
    used: Number(row.used ?? 0),
  };
}

/**
 * agent r214 (#82 S4 2): the program after a redemption's cancel. One use
 * comes back; the core switches the program back on only when its use
 * limit switched it off (#82): one switched off by hand stays off.
 */
async function cancelledProgramWords(fyo: Fyo, before: ProgramBefore) {
  const row = (await fyo.db.get('LoyaltyProgram', before.name, ['isEnabled', 'used', 'maximumUse'])) as {
    isEnabled?: unknown;
    used?: unknown;
    maximumUse?: unknown;
  };
  const enabled = Boolean(Number(row.isEnabled));
  const used = Number(row.used ?? 0);
  const limit = Number(row.maximumUse ?? 0) > 0 ? Number(row.maximumUse) : null;
  const uses = limit === null ? `${used} used, no limit` : `${used} of ${limit} used`;
  // Issue 201: cancelling a return that had brought the whole sale back makes
  // that sale a use of the program again.
  if (before.ofReturn) {
    const again = used > before.used;
    const message = `Loyalty program ${before.name}: the points this return gave back were taken from the customer.${
      again ? ` Its sale counts as a use again (${uses}).` : ''
    }${before.enabled && !enabled ? ' That reached its use limit and switched it off.' : ''}`;
    return { name: before.name, enabledBefore: before.enabled, enabled, used, maximumUse: limit, message };
  }
  const message = enabled
    ? before.enabled
      ? `Loyalty program ${before.name} stays on; one use came back (${uses}).`
      : `Loyalty program ${before.name} is switched back on: its use limit had switched it off, and one use came back (${uses}).`
    : `Loyalty program ${before.name} stays switched off: it wasn't switched off by its use limit, so the cancel doesn't switch it on. One use came back (${uses}). If the owner wants it running again, switch it on with update_loyalty_program.`;
  return { name: before.name, enabledBefore: before.enabled, enabled, used, maximumUse: limit, message };
}
