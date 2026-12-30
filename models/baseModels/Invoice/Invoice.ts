import { inBooks } from './bookRate';
import { companyTodayDate, companyTodaySync } from 'models/companyTimeZone';
import {
  assertInvoiceNowCancellable,
  keepInvoiceNowSystemFields,
  legalSnapshotFormula,
  srcaSNoCustomerGst,
  INVOICE_NOW_SYSTEM_FIELDS,
} from './invoiceNow';
import { assertNoPostedAllocations } from 'models/allocations/allocations';
import { applyMemberTransaction } from 'models/cooperative/memberTransaction';
import {
  assertInvoiceRestrictions,
  assertRestrictionCancelAllowed,
} from 'models/baseModels/DonorRestriction/restrictions';
import { Fyo, t } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  CurrenciesMap,
  DefaultMap,
  FiltersMap,
  FormulaMap,
  HiddenMap,
} from 'fyo/model/types';
import { isPesa } from 'fyo/utils';
import { DEFAULT_CURRENCY, DEFAULT_USER } from 'fyo/utils/consts';
import { ValidationError } from 'fyo/utils/errors';
import { Transactional } from 'models/Transactional/Transactional';
import {
  addItem,
  canApplyPricingRule,
  createLoyaltyPointEntry,
  filterPricingRules,
  getAddedLPWithGrandTotal,
  getExchangeRate,
  getNumberSeries,
  removeUnusedCoupons,
  getPricingRulesConflicts,
  pricingRuleBasis,
  pricingRuleCandidates,
  loyaltyPointsForReturn,
  returnedPointsSpentWords,
  reverseLoyaltyPointsOf,
  assertLoyaltyRedemptionCovered,
  roundFreeItemQty,
  getReturnQtyTotal,
  getReturnLoyaltyPoints,
  getItemQtyMap,
  getItemVisibility,
  validateLoyaltyProgram,
  loyaltyProgramDateRefusal,
  isLoyaltyProgramExpiredAndMaxed,
  redeemableLoyaltyPoints,
} from 'models/helpers';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { validateBatch } from 'models/inventory/helpers';
import { derivePosting } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import {
  receiptLineAmounts,
  receivedNotBilledAccount,
  receiptOf,
} from 'models/inventory/receiptDiscount';
import { Money } from 'pesa';
import { FieldTypeEnum, Schema } from 'schemas/types';
import { getIsNullOrUndef, joinMapLists, safeParseFloat } from 'utils';
import {
  getCurrencyMinorUnit,
  isWholeMinorUnits,
  roundHalfAwayFromZero,
} from 'utils/currency';
import {
  parseCalendarDate,
  storedCalendarDate,
  toCalendarDate,
} from 'utils/dates';
import { Defaults } from '../Defaults/Defaults';
import {
  companyAddressSnapshotFormula,
  partyAddressSnapshotFormula,
} from './addressSnapshot';
import {
  assertAdjustableEInvoice,
  assertCancellableEInvoice,
  einvoiceSnapshotFormula,
} from 'models/einvoice/einvoiceBlock';
import {
  discountAccountFormula,
  loyaltyExpenseAccountFormula,
} from './postedAccounts';
import {
  foreignBaseAmounts,
  foreignRestText,
  validateForeignInvoice,
} from './foreignInvoice';
import type { ForeignRest } from './foreignInvoice';
import { foreignRestOf, NONE } from './foreignRest';
import {
  lineEnds,
  percentageParts,
  takeLineAmountsLeft,
  taxRests,
} from './lineRest';
import type { UnitsLeft } from './lineRest';
import { InvoiceItem } from '../InvoiceItem/InvoiceItem';
import { Item } from '../Item/Item';
import { Party } from '../Party/Party';
import { Payment } from '../Payment/Payment';
import { wholeAmountsFor } from '../Payment/paidInFull';
import { Tax } from '../Tax/Tax';
import { TaxSummary } from '../TaxSummary/TaxSummary';
import { ReturnDocItem } from 'models/inventory/types';
import { AccountFieldEnum, PaymentTypeEnum } from '../Payment/types';
import { PricingRule } from '../PricingRule/PricingRule';
import { ApplicablePricingRules } from './types';
import {
  applyForeignBasis,
  applyStatedAmount,
  InvoiceTaxError,
  isVietnamCompany,
  StatedTaxError,
  StatedTaxRow,
  statedTaxAmounts,
  taxRowKey,
} from './vietnamInvoice';
import { assertTaxSides, TaxSideError, wrongSideOf } from '../Tax/wrongSide';
import { sgGstRefusal } from './singaporeInvoice';
import { isSingaporeCompany } from 'regional/sg';
import { PricingRuleDetail } from '../PricingRuleDetail/PricingRuleDetail';
import { LoyaltyProgram } from '../LoyaltyProgram/LoyaltyProgram';
import { AppliedCouponCodes } from '../AppliedCouponCodes/AppliedCouponCodes';
import { SalesInvoice } from '../SalesInvoice/SalesInvoice';
import { SalesInvoiceItem } from '../SalesInvoiceItem/SalesInvoiceItem';
import { PricingRuleItem } from '../PricingRuleItem/PricingRuleItem';
import { assertNotSettledByJournalEntry } from '../JournalEntry/journalReference';
import { assertNoHeldTaxCorrection } from './heldTax';
import { getLinkedEntries } from 'fyo/utils/linkedEntries';
import { orderQuantityProblems } from '../Order/orderChecks';
import { leftToReceive } from 'models/inventory/leftToReceive';
import { leftToTransfer, NOTHING_LEFT } from 'models/inventory/quantities';
import { assertNotBilledAgain } from 'models/inventory/billedAgain';
import { refsOf, StandsFirstError } from 'models/inventory/standsFirst';
import { invoiceSourceProblem } from 'models/inventory/stockLinkChecks';
import { DiscountAccountMissingError } from './discountAccount';
import { addCalendarDays, paymentTermDaysFor } from './dueDate';
import {
  EXEMPTION_TRIGGERS,
  taxExemptionFor,
} from 'models/regionalModels/us/taxExemption';
import { calendarDateString } from 'models/posting/postingContent';
import { assertLineDimensions } from 'models/baseModels/CostCenter/dimensions';
import { carryOver, netsToReturn } from './chargedNets';
import { countLinkedEntries, lineOfEntry } from './linkedEntries';
import type { LinkedEntries, LinkedEntry } from './linkedEntries';
import { putBackBefore } from './approvedLines';
import {
  assertLinesAsApproved,
  assertPaidLinesBack,
  wentByMovedLines,
} from './returnOfMoved';
import { postedHere } from './unclearInvoice';
import {
  byName,
  assertReturnWithinSale,
  overpaidBy,
  ReturnChargesError,
} from './returnLimit';
import type { AsPosted } from './returnLimit';
import {
  assertPointsWithinSale,
  makesSaleWhole,
  returnedPointsOf,
  UNKNOWN_VALUE,
} from './returnedPoints';
import { validateReturnReason } from './returnReason';
import { isKeepingCoupons } from './couponsKept';
import {
  inclusiveTotal,
  lineTaxBases,
  moneyUnits,
  TaxBaseLine,
  TaxBaseLineResult,
  unitsMoney,
  exclusivePart,
  largestRemainderSplit,
} from './taxBase';

/**
 * #122 (task b122): what the invoice's own discounts and redeemed points
 * take off each line's tax base (taxBase.ts), as Money in the document's
 * currency, signed like the lines (positive on an invoice).
 *
 * - `way`: `spread` (the base is reduced) or `old` (it isn't: a return
 *   until #125's change is in, or a stored invoice posted before #122).
 * - `lines[i]`: line i's reductions (all zero on the old way).
 * - `carve`: the tax the after-tax discounts (`discount`) and the points
 *   (`loyalty`) take off; their own rows post the rest, so the amount
 *   payable doesn't move.
 */
export type TaxBaseState = {
  way: 'spread' | 'old';
  lines: {
    /** Issue 384: a return's line above zero, a charge (completionTaxBase). */
    charges?: true;
    beforeTaxShare: Money;
    afterTaxExTax: Money;
    loyaltyExTax: Money;
  }[];
  carve: { discount: Money; loyalty: Money };
  linesInFull?: boolean;
};

export type TaxDetail = {
  account: string;
  payment_account?: string;
  rate: number;
};

export type ReturnedItemData =
  | number
  | {
      quantity?: number;
      batches?: Record<string, number>;
    };

export type InvoiceTaxItem = {
  details: TaxDetail;
  exchangeRate?: number;
  fullAmount: Money;
  taxAmount: Money;
};

/** Pacioli (Spike 04 r2): a row of Invoice.taxes as the formula builds it. */
export type TaxSummaryRow = {
  account: string;
  rate: number;
  amount: Money;
  statedAmount?: Money;
  foreignNet?: number;
  foreignCurrency?: string;
  foreignExchangeRate?: number;
  idx: number;
};

export abstract class Invoice extends Transactional {
  _taxes: Record<string, Tax> = {};
  taxes?: TaxSummary[];

  items?: InvoiceItem[];
  coupons?: AppliedCouponCodes[];
  party?: string;
  account?: string;
  currency?: string;
  priceList?: string;
  netTotal?: Money;
  grandTotal?: Money;
  baseGrandTotal?: Money;
  outstandingAmount?: Money;
  exchangeRate?: number;
  setDiscountAmount?: boolean;
  discountAmount?: Money;
  discountPercent?: number;
  loyaltyPoints?: number;
  availableLoyaltyPoints?: number;
  discountAfterTax?: boolean;
  stockNotTransferred?: number;
  loyaltyProgram?: string;
  // Pacioli (#50): addressSnapshot.ts.
  documentUuid?: string | null;
  partyLegalRegistrationSnapshot?: string | null;
  invoiceNowPreparedAt?: string | null;
  invoiceNowPreparedBy?: string | null;
  invoiceNowGstAtPreparation?: boolean;
  receivedByPeppol?: boolean;
  supplierDocumentUuid?: string | null;
  partyAddressSnapshot?: string | null;
  companyAddressSnapshot?: string | null;
  /** #114 round 2: the VN e-invoice snapshot (models/einvoice/einvoiceBlock.ts). */
  einvoiceSnapshot?: string | null;
  /**
   * Task pd1 (Refs #167): the discounting it posted with, set by its submit
   * and never changed; read from the ledger for one posted before
   * (postedDiscounting.ts). Empty on a draft.
   */
  postedDiscounting?: PostedDiscountingValue | null;
  /**
   * Issues 195, 196: `ByLine` on a return whose lines each took their own
   * part of their invoice line's share of an amount off the whole document
   * (returnDiscountShares). Set by every formula pass, never by hand; empty
   * on a return posted before, which is read as it was worked out.
   */
  returnDiscountSplit?: 'ByLine' | 'Remainder' | null;
  /**
   * Issue 295: what a return in another currency took of what rounding left
   * on its invoice, by row (foreignRest.ts). Set by its
   * submit and never changed; empty on a draft, whatever was given, and on
   * every document that took none.
   */
  foreignRest?: string | null;
  /** A draft's, as worked out by loadTaxBase. */
  _foreignRest?: ForeignRest | null;
  /** Issue 437: a version up to v0.4.81 finds another price for its goods. */
  _isPricedAsEntered?: boolean;
  /**
   * Task ly1 (Refs #176), sales only: what the points it redeemed were worth
   * when it posted, an exact decimal as text (Money's own), set by its submit
   * and never changed; worked out from its totals and proven on its ledger
   * for one posted before (postedLoyaltyValue.ts), `Unknown` where that can't
   * be. Text, not Currency: an empty Currency loads and saves as 0, so "not
   * read yet" and "worth 0.00" would look the same. Empty on a draft, but for
   * a till sale waiting for its session (task lp1, #178: waitingTillValue).
   */
  postedLoyaltyValue?: string | null;
  // Pacioli: postedAccounts.ts.
  discountAccount?: string | null;
  loyaltyExpenseAccount?: string | null;
  backReference?: string;
  /** Pacioli (#47): the order this invoice bills, if any. */
  order?: string;
  submitted?: boolean;
  cancelled?: boolean;
  makeAutoPayment?: boolean;
  makeAutoStockTransfer?: boolean;

  isReturned?: boolean;
  returnAgainst?: string;
  /** Pacioli (task rsn): why a credit or debit note is given. */
  returnReason?: string;
  isFullyReturned?: boolean;

  pricingRuleDetail?: PricingRuleDetail[] | null;

  get isSales() {
    return (
      this.schemaName === 'SalesInvoice' || this.schemaName == 'SalesQuote'
    );
  }

  get isQuote() {
    return this.schemaName == 'SalesQuote';
  }

  get enableDiscounting() {
    if (this._postedDiscounting !== undefined) {
      return this._postedDiscounting;
    }
    return !!this.fyo.singles?.AccountingSettings?.enableDiscounting;
  }

  /**
   * Pacioli (#125, lead's decision): a return follows the discounting of
   * the invoice it returns, not today's setting. With discounting switched
   * off after a discounted invoice, its credit note copied the line
   * discounts and the taxes on the discounted amount, but posted the line
   * undiscounted and never reversed the invoice's discount: Cr Debtors
   * 1,081 against a sale of 981. Set by loadPostedDiscounting; undefined =
   * the setting.
   */
  _postedDiscounting?: boolean;

  /**
   * Whether this stored, submitted invoice posted with discounting on, read
   * from its own stored totals: its grand total is computed with and
   * without discounting, and the one that equals the stored grand total
   * tells. Undefined when that doesn't tell (no discount, so both agree, or
   * neither does). Then loadPostedDiscounting reads a posted invoice with
   * discounting on (#167 piece 2), and a till draft or a draft return by the
   * setting.
   */
  async postedWithDiscounting(): Promise<boolean | undefined> {
    // Task pd1 (Refs #167): what its submit (or the open-time read of its
    // ledger, postedDiscounting.ts) stored, first. A loyalty redemption's
    // totals can't tell once the program's point value changes.
    const kept = this.keptPostedDiscounting();
    if (kept !== undefined) return kept;
    return await this.postedWithDiscountingFromTotals();
  }

  /** The stored `postedDiscounting` of a stored, submitted invoice, if told. */
  keptPostedDiscounting(): boolean | undefined {
    if (!this.keepsStoredAmounts) return undefined;
    if (this.postedDiscounting === 'On') return true;
    if (this.postedDiscounting === 'Off') return false;
    return undefined;
  }

  /**
   * Task pd1: `postedDiscounting` is written by the submit's own save only.
   * - A stored, submitted invoice keeps the stored value (re-read: a cached
   *   instance loaded before the open-time read holds none, and a re-save of
   *   it, an outstanding or a cancel, must not write that back).
   * - The submit's save stores the discounting its posting reads
   *   (`enableDiscounting` once loadPostedDiscounting has run: the setting,
   *   a return's invoice as posted, a till sale's saved totals).
   * - A draft holds none, whatever was given.
   */
  async keepPostedDiscounting(): Promise<void> {
    if (!this.fieldMap.postedDiscounting) return;
    const keepsPoints = !!this.fieldMap.postedLoyaltyValue;
    const keepsRest = !!this.fieldMap.foreignRest;
    const row = this.name
      ? ((
          await this.fyo.db.getAllRaw(this.schemaName, {
            fields: [
              'submitted',
              'postedDiscounting',
              ...(keepsPoints ? ['postedLoyaltyValue'] : []),
              ...(keepsRest ? ['foreignRest'] : []),
            ],
            filters: { name: this.name },
          })
        )[0] as
          | {
              submitted?: unknown;
              postedDiscounting?: unknown;
              postedLoyaltyValue?: unknown;
              foreignRest?: string | null;
            }
          | undefined)
      : undefined;
    if (keepsPoints) await this.keepPostedLoyaltyValue(row);
    // Issue 295: under the same rule; a submit's is set once its amounts are
    // worked out (validate).
    if (keepsRest)
      this.foreignRest = row?.submitted ? row.foreignRest || null : null;
    if (row?.submitted) {
      this.postedDiscounting = postedDiscountingValueOf(row.postedDiscounting);
      return;
    }
    if (this.submitted && this._submitting) {
      await this.loadPostedDiscounting();
      this.postedDiscounting = this.enableDiscounting ? 'On' : 'Off';
      return;
    }
    this.postedDiscounting = null;
  }

  /**
   * Task ly1 (Refs #176): `postedLoyaltyValue`, under the same rule, from the
   * same stored row: the submit's save stores the value its grand total took
   * off, for a sale that redeems points; a stored one keeps its own; a draft
   * (and a sale that redeems none) holds none.
   *
   * Task lp1 (#178): a till sale's draft holds it too, once its save has
   * worked out its points (validate; waitingTillValue: when it is kept).
   */
  async keepPostedLoyaltyValue(
    row: { submitted?: unknown; postedLoyaltyValue?: unknown } | undefined
  ): Promise<void> {
    if (row?.submitted) {
      const stored = row.postedLoyaltyValue;
      this.postedLoyaltyValue =
        typeof stored === 'string' && stored ? stored : null;
      return;
    }
    // Issue 201: a return keeps its stored one until validate, or the submit,
    // works it out again: one that holds none was made before
    // (isOldPointsReturn), so it is never empty in between.
    const kept =
      this.isReturn && this.redeemLoyaltyPoints
        ? (row?.postedLoyaltyValue as string | null) || null
        : null;
    this.postedLoyaltyValue =
      this.submitted && this._submitting && this.redeemsPoints
        ? (await this.redeemedLoyaltyValue()).store
        : kept;
  }

  /** postedWithDiscounting from the stored totals alone (as before pd1). */
  async postedWithDiscountingFromTotals(): Promise<boolean | undefined> {
    const stored = this.grandTotal;
    if (!stored) {
      return undefined;
    }

    // Task w1215 item 1b: a stored after-tax return's discount is read from
    // its stored totals whatever the setting says (#158,
    // getCarvedTotalDiscount), so its grand total comes out the same "on"
    // and "off" and can't tell. The stored totals tell directly: a discount
    // was posted only with discounting on. None posted while its lines
    // carry one: off. Neither: the setting, as before.
    if (this.isReturn && this.discountAfterTax && this.keepsStoredAmounts) {
      if (!postedDiscount(this).isZero()) {
        return true;
      }
      return this.carriesDiscount() ? false : undefined;
    }

    const saved = this._postedDiscounting;
    const savedBase = this._taxBase;
    let on: Money;
    let off: Money;
    try {
      // #122: each with its own tax base (the carve depends on discounting).
      this._postedDiscounting = true;
      await this.loadTaxBase();
      on = await this.getGrandTotal();
      this._postedDiscounting = false;
      await this.loadTaxBase();
      off = await this.getGrandTotal();
    } finally {
      this._postedDiscounting = saved;
      this._taxBase = savedBase;
    }

    if (on.eq(off)) {
      return undefined;
    }
    if (on.eq(stored)) {
      return true;
    }
    if (off.eq(stored)) {
      return false;
    }
    return undefined;
  }

  /** Whether its lines or the invoice carry a discount, with discounting on. */
  carriesDiscount(): boolean {
    const saved = this._postedDiscounting;
    try {
      this._postedDiscounting = true;
      return (
        (this.items ?? []).some((i) => !this.getDiscountAmount(i).isZero()) ||
        !this.getInvoiceDiscountAmount().isZero()
      );
    } finally {
      this._postedDiscounting = saved;
    }
  }

  /**
   * Pacioli (#125): a draft return takes its invoice's discounting as
   * posted; a stored return keeps its own (so it reverses what it posted,
   * whatever the setting says now). #159: a saved till sale keeps the
   * discounting it was sold with, as its saved totals tell: it was paid at
   * those totals, so the session's close posts it as sold (and the close
   * preview shows it so) even when discounting was switched off since. Not
   * before its first save: its totals are still being worked out, and the
   * setting is how it is sold. Other invoices follow the setting.
   */
  async loadPostedDiscounting() {
    this._postedDiscounting = undefined;
    // #167 piece 2 (task tb1): every posted invoice, as its stored totals tell;
    // read with discounting on when they can't tell (as the sg lane's asPosted:
    // a discount is set only while discounting is on). One that carries no
    // discount reads the same either way: on, without working it out.
    if (this.keepsStoredAmounts) {
      if (!this.carriesDiscount()) {
        this._postedDiscounting = true;
        return;
      }
      // Task pd1: as stored, when it was (never cached: the value is there).
      const kept = this.keptPostedDiscounting();
      if (kept !== undefined) {
        this._postedDiscounting = kept;
        return;
      }
      const key = this.storedStateKey();
      const known = postedDiscountingCache.get(key);
      if (known !== undefined) {
        this._postedDiscounting = known;
        return;
      }
      // Only what its totals told is kept (task ly1, the sg lane's S3-1): they
      // can tell later, when a point value they were read at changes.
      const told = await this.postedWithDiscounting();
      this._postedDiscounting = told ?? true;
      if (told !== undefined && this.modified) {
        if (postedDiscountingCache.size >= 5000) postedDiscountingCache.clear();
        postedDiscountingCache.set(key, told);
      }
      return;
    }
    if (!this.isReturn) {
      if (this.tillSession && this.inserted) {
        this._postedDiscounting = await this.postedWithDiscounting();
      }
      return;
    }

    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    if (!original.submitted) {
      return;
    }
    this._postedDiscounting = await original.postedWithDiscounting();
  }

  /**
   * Every formula run (runFormulas, a save's _preSync, a field's change,
   * the approval's projection) first reads the discounting a return follows.
   */
  async _applyFormula(
    changedFieldname?: string,
    retriggerChildDocApplyChange?: boolean
  ): Promise<boolean> {
    if (this.isStoredPosted) return false;
    this.negateReturnLines();
    await this.loadPostedDiscounting();
    const wasExempt = !!this.customerTaxExempt;
    const changed = await super._applyFormula(
      changedFieldname,
      retriggerChildDocApplyChange
    );
    // The lines come before the sale's own fields: one that was left untaxed
    // gets its default now, before it is saved without.
    return wasExempt && !this.customerTaxExempt
      ? (await super._applyFormula(changedFieldname)) || changed
      : changed;
  }

  /** Issue 311: while isPricingRuleApplied records the rules it chose. */
  _choosingRules = false;

  /** Issue 213: rows read from the database above zero: they stay so. */
  _storedAboveZero = new WeakSet<Doc>();

  async _syncValues(data: DocValueMap) {
    await super._syncValues(data);
    for (const row of this.items ?? []) {
      if (Number(row.quantity) > 0) this._storedAboveZero.add(row);
      if (!row.tax) this._savedUntaxed.add(row);
    }
    this._savedExempt = !!this.customerTaxExempt;
  }

  /**
   * Issue 213: a return's quantities are negative. Setting one on a line
   * makes it so (InvoiceItem's quantity), but a line added with its quantity
   * was left as entered, and its discount was then added to what the return
   * gives back, and its tax went the other way. Made negative before any
   * figure is worked out. A posted return, and the lines of a draft stored
   * before this, keep the sign they have; such a draft can't post
   * (returnLimit.ts), as what was approved or paid back would change.
   */
  negateReturnLines() {
    if (!this.isReturn || this.submitted || this.cancelled) return;
    for (const row of this.items ?? []) {
      if (!(Number(row.quantity) > 0) || this._storedAboveZero.has(row))
        continue;
      for (const field of ['quantity', 'qty', 'transferQuantity'] as const)
        if (Number(row[field]) > 0) row[field] = -Number(row[field]);
    }
  }

  /**
   * Issue 213: a return with a line above zero. Since new lines are made
   * negative, only a draft stored before has one. It can't post: its discount
   * is added to what it gives back, and its tax goes the other way.
   */
  hasPositiveReturnLine(): boolean {
    return (
      this.isReturn &&
      (this.items ?? []).some((row) => Number(row.quantity) > 0)
    );
  }

  /**
   * Issue 407: the lines that are said to have no tax (`leaveUntaxed`), though
   * their item may have a default one. It counts only while the sale itself is
   * marked as exempt from sales tax. It decides nothing at posting: the
   * approved content has each line's tax.
   */
  _untaxedLines = new WeakSet<Doc>();
  /** Lines read or saved without tax, and whether the sale was exempt then. */
  _savedUntaxed = new WeakSet<Doc>();
  _savedExempt = false;

  /**
   * A saved draft keeps its "no tax", whatever its item gets later: approval
   * was asked for another total than the draft had, and nobody was told. Only
   * for a sale that isn't exempt any more do the defaults come back.
   */
  isUntaxed(row: Doc) {
    const isExempt = !!this.customerTaxExempt;
    if (this._savedUntaxed.has(row)) return isExempt || !this._savedExempt;
    return isExempt && this._untaxedLines.has(row);
  }

  /**
   * A stored sale isn't exempt any more: its lines without tax take their
   * item's default at the next save.
   */
  takeDefaultTaxes() {
    this._savedUntaxed = new WeakSet<Doc>();
    this._untaxedLines = new WeakSet<Doc>();
  }

  /** This line is to have no tax. Without the mark the default comes back. */
  async leaveUntaxed(row: Doc) {
    this._untaxedLines.add(row);
    await row.set('tax', null);
  }

  /** #167 piece 2 (task tb1): a posted invoice loads as it posted. */
  async load() {
    await super.load();
    if (!this.keepsStoredAmounts) return;
    this._whileLoading = true;
    try {
      await this.loadPostedDiscounting();
    } finally {
      this._whileLoading = false;
    }
  }

  /** It isn't in the cache yet: who asks for it by name loads it again. */
  _whileLoading = false;

  async getPosting() {
    await this.loadPostedDiscounting();
    return await super.getPosting();
  }

  get isMultiCurrency() {
    if (!this.currency) {
      return false;
    }

    return this.fyo.singles.SystemSettings!.currency !== this.currency;
  }

  get companyCurrency() {
    return this.fyo.singles.SystemSettings?.currency ?? DEFAULT_CURRENCY;
  }

  get stockTransferSchemaName() {
    return this.isSales
      ? ModelNameEnum.Shipment
      : ModelNameEnum.PurchaseReceipt;
  }

  get hasLinkedTransfers() {
    if (!this.submitted) {
      return false;
    }

    return this.getStockTransferred() > 0;
  }

  get hasLinkedPayments() {
    if (!this.submitted) {
      return false;
    }

    return !this.baseGrandTotal?.eq(this.outstandingAmount!);
  }

  get autoPaymentAccount(): string | null {
    const fieldname = this.isSales
      ? 'salesPaymentAccount'
      : 'purchasePaymentAccount';
    const value = this.fyo.singles.Defaults?.[fieldname];
    if (typeof value === 'string' && value.length) {
      return value;
    }

    return null;
  }

  get autoStockTransferLocation(): string | null {
    const fieldname = this.isSales
      ? 'shipmentLocation'
      : 'purchaseReceiptLocation';
    const value = this.fyo.singles.Defaults?.[fieldname];
    if (typeof value === 'string' && value.length) {
      return value;
    }

    return null;
  }

  get isReturn(): boolean {
    return !!this.returnAgainst;
  }

  /** True between beforeSubmit and afterSubmit (see keepsStoredAmounts). */
  _submitting = false;
  /** Approval-time way, held while ledger rows are written. */
  _postingWay?: TaxBaseState['way'];

  /**
   * Pacioli (WP1.1): a submitted invoice is never rewritten. Upstream re-syncs
   * submitted invoices (a payment sets outstandingAmount, a return sets
   * isReturned), and sync re-applies the formulas. The money formulas below
   * then keep the stored values instead of recomputing them, so an invoice
   * submitted before rounding (or in Frappe Books) keeps the totals its ledger
   * rows were posted with.
   *
   * `submit()` sets `submitted` before its own sync, which must still compute
   * (and round) the document; `_submitting` covers that window.
   */
  get keepsStoredAmounts(): boolean {
    return !!this.submitted && !this._submitting;
  }

  /**
   * Pacioli (Spike 02 / WP1.1): decimals of the minor unit that line amounts,
   * tax rows and discounts of this document are rounded to, or `undefined`
   * when no rounding applies:
   * - not a sales or purchase invoice (e.g. a quote);
   * - a currency with no known minor unit (see `utils/currency`).
   *
   * Pacioli (#5): a foreign-currency invoice is rounded to its own
   * currency's minor unit too (USD cents); its company-currency amounts are
   * rounded per ledger row (foreignInvoice.ts foreignBaseAmounts).
   *
   * The unit is the ISO 4217 exponent of the document currency (JPY 0,
   * USD 2, KWD 3). Rounding happens in the formulas, i.e. while a draft is
   * computed; submitted documents are never recomputed.
   */
  get minorUnitDecimals(): number | undefined {
    if (
      this.schemaName !== ModelNameEnum.SalesInvoice &&
      this.schemaName !== ModelNameEnum.PurchaseInvoice
    ) {
      return undefined;
    }

    return getCurrencyMinorUnit(this.currency || this.companyCurrency)
      ?.decimals;
  }

  /** The currency's minor unit as an amount; zero when it has none set. */
  get minorUnit(): Money {
    const decimals = this.minorUnitDecimals;
    return decimals === undefined
      ? this.fyo.pesa(0)
      : this.fyo.pesa(1).div(String(10 ** decimals));
  }

  /** Round half away from zero to the document's minor unit, if any. */
  roundToMinorUnit(amount: Money): Money {
    const decimals = this.minorUnitDecimals;
    if (decimals === undefined) {
      return amount;
    }

    return roundHalfAwayFromZero(amount, decimals);
  }

  constructor(schema: Schema, data: DocValueMap, fyo: Fyo) {
    super(schema, data, fyo);
    this._setGetCurrencies();
  }

  /**
   * Issues 201 and 273: what the points a draft return gives back are worth,
   * from the returns posted so far. At each of its saves, and when an approval
   * works out what it would post (agent-tools/approvals.ts), so it signs the
   * worth that posts. The submit works it out itself (keepPostedLoyaltyValue).
   */
  async keepReturnedPointsValue(): Promise<void> {
    if (this.isReturn && this.redeemsPoints && !this.submitted)
      this.postedLoyaltyValue =
        (await returnedPointsOf(this))?.value.store ?? UNKNOWN_VALUE;
  }

  async validate() {
    await super.validate();
    // Task lp1 (#178): what a till sale's points are worth, kept from the save
    // that rings it up. Here, not at keepPostedLoyaltyValue, which runs before
    // the formulas that fill in its loyalty program.
    if (
      this.tillSession &&
      this.redeemsPoints &&
      !this.isReturn &&
      !this.submitted &&
      !this.postedLoyaltyValue
    )
      this.postedLoyaltyValue = (await this.redeemedLoyaltyValue()).store;
    // Issue 201: and what a return gives back, from each of its saves.
    await this.keepReturnedPointsValue();
    // #42 P2: the lines' cost centres and projects; a quote's too (lead
    // core2-task r86), its lines stored unchanged left alone.
    await assertLineDimensions(this);
    await this.validateLineDiscountAmounts();
    if (this.isQuote) {
      // Issue 261: a quote's tax goes on to its order and its invoice.
      if (!this.keepsStoredAmounts) await assertTaxSides(this);
      return;
    }
    // #90 (core2 r169b): a sales line's donor restriction, an invoice-level
    // discount beside one, and a return taking more than is left.
    await assertInvoiceRestrictions(this);
    // The desktop app warned here (a toast) when the loyalty program had
    // expired or was used up; it never blocked the save. Removed with the
    // desktop app (Spike 07).

    await this.validateVietnamTaxes();
    // #113 C2 (core2 r186): a cooperative's business with members, marked.
    await applyMemberTransaction(this);
    // Pacioli (#5): the caller's rate, credit notes at the invoice's rate.
    await validateForeignInvoice(this);

    // Pacioli (Spike 04 r2): a Vietnam company's line discounts post to the
    // line's account, so a discount account is needed only for what is left.
    // #122: the posted discount reads the tax base state.
    await this.loadTaxBase();
    if (this.submitted && this._submitting && this.fieldMap.foreignRest)
      // An empty text: a return that took nothing (foreignRest.ts).
      this.foreignRest =
        foreignRestText(this.fyo, this._foreignRest ?? null) ??
        (this.isReturn && this.isMultiCurrency ? NONE : null);
    await this.validateDiscountAccount();
    await validateBatch(this);
    await this._validatePricingRule();
    if (!(await this.isStoredAsSubmitted())) this.validateDueDate();
    validateReturnReason(this);
    if (
      this.isReturn &&
      this.submitted &&
      !this.cancelled &&
      !(await this.isStoredAsSubmitted())
    ) {
      // Issue 384: it can be short of a line only because that is changed.
      await assertPaidLinesBack(this);
      await this.validateReturnQuantities();
      await this.validateNoTillReturnWaiting();
    }
    if (!this.cancelled && !(await this.isStoredAsSubmitted())) {
      try {
        this.validateReturnGivesBack();
      } catch (error) {
        // Issue 384: a wrong return before it can be why; that is said first.
        await assertLinesAsApproved(this);
        throw error;
      }
      await this.validateReturnLimit();
      await assertPointsWithinSale(this);
    }
    // Pacioli (#47): made from an order, it stays within the order's lines
    // (net of posted returns), on every path that posts.
    if (
      this.submitted &&
      !this.cancelled &&
      !(await this.isStoredAsSubmitted())
    ) {
      // task gstn (#120, L-gstn-1 = A): a Singapore SRCA-S sale posts only
      // with the customer's GST registration number (invoiceNow.ts).
      const srcaS = await srcaSNoCustomerGst(this);
      if (srcaS) throw srcaS;
      const problems = await orderQuantityProblems(this.fyo, [this]);
      // #19 in the core (lead r32): made from a receipt or shipment, it
      // posts only while that one is posted.
      const source = await invoiceSourceProblem(this.fyo, this);
      if (source) {
        problems.push(`${this.schemaName} ${this.name ?? ''}: ${source}`);
      }
      if (problems.length) {
        throw new ValidationError(problems.join('; '));
      }
    }
  }

  /**
   * Task rd2 (#133, lead): a line's discount amount below zero adds to the
   * price, a surcharge in effect. InvoiceItem refuses one when it is set; a
   * draft stored with one before still opens, and is refused here when it
   * is saved or posted. A posted document is left as it is (cancelling it
   * still works).
   *
   * A return copies its invoice's terms, so a note against an invoice
   * posted with one (before this) carries it too. The note takes a
   * discount by size, so it would credit more than was charged (a 3,200
   * invoice, 2 × 1,000 at −100 per unit plus 1,000, got a −2,800 note): it
   * is refused, with the way out (the lead's call (a), plan-p3 §5;
   * get_line_discount_audit lists such invoices).
   *
   * Task c145 (#133): an amount over the rate is refused the same way, a
   * note against an invoice posted with one too (the lead's (b)).
   */
  async validateLineDiscountAmounts() {
    const items = this.items ?? [];
    const zero = this.fyo.pesa(0);
    // Task c145 (bg1 piece 1 follow-ups 1 and 2, #133): an amount over the
    // rate, too. InvoiceItem refuses one when it is set, but a line built
    // with it, a draft stored before bg1, or a rate lowered afterwards got
    // past that, and posted a line below zero.
    const i = items.findIndex(
      (row) =>
        row.setItemDiscountAmount &&
        (row.itemDiscountAmount?.isNegative() ||
          (row.itemDiscountAmount ?? zero).gt((row.rate ?? zero).abs()))
    );
    if (i === -1 || (await this.isStoredAsSubmitted())) {
      return;
    }
    const item = items[i];
    // Task st1 (c145 follow-up 8): in the invoice's currency.
    const amount = item.formatAmount(item.itemDiscountAmount!);
    const rate = item.formatAmount((item.rate ?? zero).abs());
    const line = `${i + 1} (${String(item.item ?? '')})`;
    const invoice = String(this.returnAgainst ?? '');
    if (!item.itemDiscountAmount!.isNegative()) {
      // Verifier c145 v1 S2: the note's words blame its invoice, so only
      // when the invoice itself posted the item over its rate. A note
      // whose own rate was lowered under the copied discount gets the
      // invoice words, which are true for it.
      if (this.isReturn && (await this.returnedLineOverRate(item))) {
        throw new ValidationError(
          this.fyo
            .t`Line ${line}: the discount amount (${amount}) is more than the rate (${rate}) on ${invoice}, so that line was charged below zero. A note can't return it. Cancel ${invoice} if nothing has been filed on it; otherwise make an adjusting entry with your accountant.`
        );
      }
      throw new ValidationError(
        this.fyo
          .t`Line ${line}: the discount amount (${amount}) is taken off each unit, so it can't be more than the rate (${rate}). Lower the discount to ${rate} or less, raise the rate, or use Discount Percent.`
      );
    }
    if (this.isReturn) {
      throw new ValidationError(
        this.fyo
          .t`Line ${line}: the discount amount (${amount}) is below zero, a surcharge on ${invoice}. A note can't return it: it would credit more than was charged. Cancel ${invoice} if nothing has been filed on it; otherwise make an adjusting entry with your accountant.`
      );
    }
    throw new ValidationError(
      this.fyo
        .t`Line ${line}: the discount amount (${amount}) is below zero. A discount can't raise the price: set it to 0 or more, or raise the rate.`
    );
  }

  /**
   * Task c145 (verifier v1 S2): whether the invoice this note returns posted
   * `item`'s item with a discount amount over its rate (before bg1's limit).
   */
  async returnedLineOverRate(item: InvoiceItem): Promise<boolean> {
    if (!this.returnAgainst) return false;
    const rows = (await this.fyo.db.getAllRaw(`${this.schemaName}Item`, {
      fields: ['rate', 'setItemDiscountAmount', 'itemDiscountAmount'],
      filters: { parent: this.returnAgainst, item: item.item ?? '' },
    })) as Record<string, unknown>[];
    return rows.some(
      (row) =>
        !!Number(row.setItemDiscountAmount) &&
        this.fyo
          .pesa((row.itemDiscountAmount as string) ?? 0)
          .gt(this.fyo.pesa((row.rate as string) ?? 0).abs())
    );
  }

  /**
   * Pacioli (verifier-2 r42 note 1, r43 note 1): whether this saved draft's
   * date, party, till session and return-against are what is stored (so
   * setting them again is not an edit that recomputes the due date), and the
   * stored due date.
   */
  async dueDateTriggersStored(): Promise<{
    unchanged: boolean;
    dueDate: Date | null;
  }> {
    const none = { unchanged: false, dueDate: null };
    if (!this.name) {
      return none;
    }

    const [row] = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['date', 'party', 'tillSession', 'returnAgainst', 'dueDate'],
      filters: { name: this.name },
    })) as Record<string, unknown>[];
    if (!row) {
      return none;
    }

    const text = (v: unknown) =>
      v === null || v === undefined ? '' : String(v);
    return {
      unchanged:
        calendarDateString(row.date) === calendarDateString(this.date) &&
        text(row.party) === text(this.party) &&
        text(row.tillSession) === text(this.tillSession) &&
        text(row.returnAgainst) === text(this.returnAgainst),
      dueDate: row.dueDate ? addCalendarDays(row.dueDate, 0) : null,
    };
  }

  /**
   * The due date the formula last computed on this instance (as
   * `YYYY-MM-DD`, null for none); undefined until it computes one. A due
   * date that differs from it was set by hand.
   */
  _computedDueDate?: string | null;

  /**
   * Pacioli (lead r13 item 3, #45): a due date is not before the invoice's
   * date, and a return or a till sale has none. Not checked on an invoice
   * already submitted.
   */
  validateDueDate() {
    if (!this.dueDate) {
      return;
    }

    const due = toCalendarDate(this.dueDate as Date);
    if (this.isReturn || this.returnAgainst) {
      throw new ValidationError(
        this.fyo.t`A return has no due date (${
          due ?? ''
        }): it settles its invoice.`
      );
    }

    if (this.tillSession) {
      throw new ValidationError(
        this.fyo.t`A till sale has no due date (${
          due ?? ''
        }): it is paid at the counter.`
      );
    }

    const date = toCalendarDate(this.date as Date);
    if (due && date && due < date) {
      throw new ValidationError(
        this.fyo.t`The due date ${due} is before the invoice date ${date}.`
      );
    }
  }

  /**
   * Pacioli (Spike 04 r2, lead decision 3): stated VAT out of bounds is
   * refused (#122 lifted decision 2's discount refusal). Not checked
   * on an invoice already submitted (its amounts are kept as posted).
   */
  async validateVietnamTaxes() {
    if (this.keepsStoredAmounts) {
      return;
    }

    if (this._statedTaxErrors.length) {
      // The first problem's code; the message lists them all.
      throw new InvoiceTaxError(
        this._statedTaxErrors[0].code,
        `${this.name ?? this.schemaName}: ${this._statedTaxErrors
          .map((e) => e.message)
          .join('; ')}.`
      );
    }

    // #120 SG4: a Singapore company's GST codes, each document on its own
    // side's, and SR and TX only with a GST registration number
    // (singaporeInvoice.ts). Read-only: it refuses, and changes nothing.
    const sgGst = await sgGstRefusal(this);
    if (sgGst) throw sgGst;
    // core2 r179 (the bookkeeper's v0.4.16 check): each side's VAT templates
    // only. Issue 261: a company's own too, by the accounts it posts to
    // (Tax/wrongSide.ts, shared with the request and the approval).
    const wrong = await wrongSideOf(this);
    if (wrong)
      throw new TaxSideError(
        wrong,
        this.tillSession && this._submitting
          ? `${wrong.item} was rung up on it at a till. The owner discards this sale on the session's page, which ends its approval; what is left is closed and approved again.`
          : ''
      );
    // #120 SG4b's discount refusals were lifted by #122: every discount
    // comes off the lines' GST base now (taxBase.ts).

    // #122 (lead L-4): an invoice-level discount before tax is spread into
    // the lines' VAT base (taxBase.ts), a credit note's too (after #125), so
    // VN_INVOICE_DISCOUNT_BEFORE_TAX is no longer raised.
  }

  /**
   * An invoice-level discount is given (a percent, or an amount). Read from
   * the fields: upstream applies a percent discount one formula pass late.
   */
  hasInvoiceLevelDiscount(): boolean {
    if (this.setDiscountAmount) {
      return !(this.discountAmount ?? this.fyo.pesa(0)).isZero();
    }

    return !!this.discountPercent;
  }

  /** Whether the stored row (if any) is already submitted. */
  async isStoredAsSubmitted() {
    if (!this.name || !(await this.fyo.db.exists(this.schemaName, this.name))) {
      return false;
    }

    const [row] = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['submitted'],
      filters: { name: this.name },
    })) as { submitted?: unknown }[];
    return !!row?.submitted;
  }

  /**
   * Task pd2 (Refs #249): the discount account is needed when a discount
   * posts to it, and only then.
   * - What posts is the discount row (getPostedLineAmounts().discount, after
   *   tax carving and a Vietnam company's netting into the lines; load the
   *   tax base first). A document that carries no discount posts none, even
   *   when read "with discounting on" (a posted one always is: #167, pd1).
   * - It is asked for by a draft's saves and its submit, which post it, and
   *   by a return (a new document). Not by a re-save of an invoice stored as
   *   submitted (its outstanding amount after a payment or a payment's
   *   cancel, its own cancel): that posts no discount row, and its cancel
   *   reverses the rows it stored.
   * Before, every payment against a posted invoice was refused in a company
   * with no discount account, discount or not.
   *
   * Issue 254: buildPosting asks it too, before its round-off row, and so do
   * the tools before an approval is asked for or given
   * (agent-tools/invoicePostable.ts).
   */
  async validateDiscountAccount() {
    const refusal = await this.discountAccountRefusal();
    if (refusal) throw refusal;
  }

  /** What validateDiscountAccount throws, or null. Read-only. */
  async discountAccountRefusal(): Promise<DiscountAccountMissingError | null> {
    if (
      !this.enableDiscounting ||
      this.fyo.singles?.AccountingSettings?.discountAccount
    )
      return null;
    if (await this.isStoredAsSubmitted()) return null;
    // #122: the posted discount reads the tax base state.
    await this.loadTaxBase();
    const discount = this.getPostedLineAmounts().discount;
    if (discount.isZero()) return null;
    // A draft not saved yet has no name of its own. A return's discount is
    // signed like its amounts (below zero); a surcharge keeps its sign.
    const what =
      this.inserted && this.name ? this.name : this.fyo.t`This invoice`;
    const amount = this.fyo.format(
      this.isReturn ? discount.neg() : discount,
      this.fyo.getField(this.schemaName, 'discountAmount'),
      this
    );
    return new DiscountAccountMissingError(
      this.fyo
        .t`Discount Account is not set: ${what} takes a discount of ${amount}, and it has no account to post to. Ask your agent to set the discount account, or take the discount off.`,
      amount
    );
  }

  duplicate(): Doc {
    const copy = super.duplicate();
    // Task pd1: a copy is a draft; its submit sets its own.
    if (copy.fieldMap.postedDiscounting) copy.postedDiscounting = null;
    // Task ly1: and the value of its points.
    if (copy.fieldMap.postedLoyaltyValue) copy.postedLoyaltyValue = null;
    if (copy.fieldMap.returnDiscountSplit) copy.returnDiscountSplit = null;
    if (copy.fieldMap.foreignRest) copy.foreignRest = null;
    for (const field of INVOICE_NOW_SYSTEM_FIELDS) {
      if (copy.fieldMap[field])
        copy[field] = field === 'invoiceNowGstAtPreparation' ? false : null;
    }
    return copy;
  }

  /**
   * Why a return of a sale that redeemed points can't post; null where it
   * can, and for any other document. Issue 201: in Singapore they aren't
   * supported yet (at a till they are since its part 2); nor where the points' value isn't known; and a
   * draft made before they were (it holds no value) has upstream's figures,
   * which took the points for money. Asked by the submit, and
   * (task lp1, #179) when an approval is requested or given, so nobody is
   * asked to approve figures that can't post.
   */
  redeemedReturnRefusal(): string | null {
    if (!this.isReturn || !this.redeemLoyaltyPoints) return null;
    if (isSingaporeCompany(this.fyo))
      return t`Returns of invoices that redeemed loyalty points are not supported yet.`;
    const sale = this.returnAgainst as string;
    if (this.postedLoyaltyValue === UNKNOWN_VALUE)
      return t`It isn't known what the loyalty points on ${sale} were worth when it posted, so its return can't be worked out. Ask your accountant how to record what you give back.`;
    if (this.isOldPointsReturn)
      return t`This return of ${sale} was drafted before returns could give loyalty points back. Delete this draft and make the return again.`;
    return null;
  }

  /**
   * Issue 210: a return whose discounts come to more than its goods would
   * charge the customer (or owe the supplier more), while what is open on its
   * invoice goes down by the same amount (_applyReturnToOriginal): the ledger
   * would part from it. The total then goes against the goods; a draft
   * stored with positive quantities (issue 213) has both above zero, and
   * gives back.
   */
  validateReturnGivesBack() {
    if (!this.isReturn || !this.grandTotal?.isPositive()) return;
    if (this.netTotal?.isPositive()) return;
    if (this.hasPositiveReturnLine()) return; // Refused for that (returnLimit.ts).
    // One that can't post says why, and an old draft's figures are upstream's.
    if (this.redeemedReturnRefusal()) return;
    const party = this.party as string;
    const amount = this.formatOwn(this.grandTotal);
    const sale = (this.returnAgainst as string) || 'the same invoice';
    throw new ReturnChargesError(
      this.schemaName === ModelNameEnum.PurchaseInvoice
        ? this.fyo
            .t`This return would add ${amount} to what you owe ${party} instead of taking it off: its discounts come to more than its goods. Return these goods together with others of ${sale}.`
        : this.fyo
            .t`This return would charge ${party} ${amount} instead of giving it back: its discounts come to more than its goods. Return these goods together with others of ${sale}.`,
      amount
    );
  }

  async beforeSubmit() {
    // Issue 273: drafted while the worth of its points wasn't known; it may be
    // now, as the approval worked out. Unknown still, it is refused below.
    if (this.postedLoyaltyValue === UNKNOWN_VALUE)
      await this.keepReturnedPointsValue();
    const redeemedReturn = this.redeemedReturnRefusal();
    if (redeemedReturn) throw new ValidationError(redeemedReturn);
    // Issue 213: before any other check, so its own words are the ones said.
    if (this.hasPositiveReturnLine()) await assertReturnWithinSale(this);

    // Pacioli (#114 round 6a): a sales credit note isn't posted while the
    // e-invoice it would adjust isn't issued (models/einvoice/einvoiceBlock.ts).
    await assertAdjustableEInvoice(this);

    this._submitting = true;
    const partyDoc = (await this.fyo.doc.getDoc(
      ModelNameEnum.Party,
      this.party
    )) as Party;

    if (this.isReturn && this.redeemLoyaltyPoints) {
      // Issue 201: it gives points back (assertPointsWithinSale, once its
      // figures are worked out again).
    } else if (this.redeemLoyaltyPoints && (this.loyaltyPoints as number) > 0) {
      // Pacioli (#16): the redemption must be covered on the invoice's
      // date once every posted redemption, earlier or later, is replayed
      // with it in date order (expired points left out). Frappe Books also
      // counted the points this invoice would earn, but a redeeming invoice
      // earns none (createLoyaltyPointEntry records only the redemption),
      // so that allowance let the books over-redeem.
      await assertLoyaltyRedemptionCovered(this.fyo, {
        party: this.party as string,
        invoice: (this.name as string) ?? '',
        date:
          toCalendarDate(this.date as Date | string) ??
          companyTodaySync(this.fyo),
        points: this.loyaltyPoints as number,
      });
    } else if (
      // Issue 214: a customer's points are below zero once a sale is undone
      // after its points were used. A document without points needs none: it
      // was refused, and the customer could buy and return nothing more.
      (this.loyaltyPoints ?? 0) > 0 &&
      (this.loyaltyPoints as number) > (partyDoc?.loyaltyPoints || 0)
    ) {
      throw new ValidationError(
        t`${this.party as string} only has ${
          partyDoc.loyaltyPoints as number
        } points`
      );
    }

    if (this.loyaltyProgram && !(this.isReturn && this.redeemLoyaltyPoints)) {
      await validateLoyaltyProgram(this, this.loyaltyProgram);
    }

    // Pacioli (r9 item 1): Frappe Books' Invoice.beforeSubmit doesn't call
    // Transactional's, so the group-account check runs here, on the
    // amounts the posting will use.
    try {
      await this.assertPostsToNoGroup();
    } catch (error) {
      this._submitting = false;
      throw error;
    }
  }

  async afterSubmit() {
    try {
      this._postingWay = await this.taxBaseWay();
      this._submitting = false;
      await super.afterSubmit();
    } finally {
      this._submitting = false;
      this._postingWay = undefined;
    }
    if (this.isReturn) {
      // Pacioli (#16): the return takes back its share of the points the sale
      // earned; issue 201: or gives back its share of those it redeemed.
      if (this.redeemLoyaltyPoints) await this._createLoyaltyPointEntry();
      else await loyaltyPointsForReturn(this);
      await this._updateIsItemsReturned();
      await this.updateIsItemsFullyReturned(this);
    }

    if (this.isQuote) {
      return;
    }

    let lpAddedBaseGrandTotal: Money | undefined;

    if (this.redeemLoyaltyPoints) {
      lpAddedBaseGrandTotal = await this.getLPAddedBaseGrandTotal();
    }

    // update outstanding amounts
    if (this.isReturn && this.returnAgainst) {
      await this._applyReturnToOriginal();
    } else {
      // Pacioli (#54 item 2, lead core2-task r30): the instance too, not
      // only the row. A later save of this cached instance (a return's
      // afterSubmit marks its items returned through the document cache)
      // wrote its stale draft outstanding back over this one, and the
      // return then left the difference owed (a discounted invoice kept its
      // discount outstanding after a full credit note).
      const outstandingAmount = lpAddedBaseGrandTotal! || this.baseGrandTotal!;
      await this.fyo.db.update(this.schemaName, {
        name: this.name as string,
        outstandingAmount,
      });
      this.outstandingAmount = outstandingAmount;
    }

    const party = (await this.fyo.doc.getDoc(
      ModelNameEnum.Party,
      this.party
    )) as Party;

    await party.updateOutstandingAmount();

    if (this.makeAutoPayment && this.autoPaymentAccount) {
      const payment = this.getPayment();
      if (payment) {
        derivePosting(payment, this);
      }
      await payment?.sync();
      await payment?.submit();
      await this.load();
    }

    if (this.makeAutoStockTransfer && this.autoStockTransferLocation) {
      const stockTransfer = await this.getStockTransfer(true);
      if (stockTransfer) {
        derivePosting(stockTransfer, this);
      }
      await stockTransfer?.sync();
      await stockTransfer?.submit();
      await this.load();
    }

    await this._updateIsItemsReturned();
    if (!this.isReturn) {
      await this._createLoyaltyPointEntry();
    }

    if (this.schemaName === ModelNameEnum.SalesInvoice) {
      await this.updateUsedCountOfCoupons();
    }

    // Issue 201: a return is no use of the program, and a sale returned whole
    // no longer is one.
    if (this.isReturn) {
      if (await makesSaleWhole(this))
        await this.reduceUsedCountOfLoyaltyProgram();
    } else if (this.loyaltyProgram) {
      await this.updateUsedCountOfLoyaltyProgram();
    }
  }

  async afterCancel() {
    await super.afterCancel();
    await this._cancelPayments();
    if (this.isReturn && this.returnAgainst) {
      await this._unapplyReturnFromOriginal();
    }
    await this._updatePartyOutStanding();
    await this._updateIsItemsReturned();
    // Pacioli (#16): every point entry this document made is reversed.
    await reverseLoyaltyPointsOf(this);
    await this.reduceUsedCountOfCoupons();

    if (this.isReturn) {
      if (await makesSaleWhole(this))
        await this.updateUsedCountOfLoyaltyProgram();
    } else if (this.loyaltyProgram) {
      await this.reduceUsedCountOfLoyaltyProgram();
    }
  }

  async _cancelPayments() {
    const paymentIds = await this.getPaymentIds();
    for (const paymentId of paymentIds) {
      const paymentDoc = (await this.fyo.doc.getDoc(
        'Payment',
        paymentId
      )) as Payment;
      derivePosting(paymentDoc, this);
      await paymentDoc.cancel();
    }
  }

  /**
   * Pacioli (Spike 03 / WP1.1): a submitted return (credit or debit note) is
   * applied to the invoice it returns. It reduces that invoice's outstanding
   * amount by min(|return|, invoice outstanding); the rest is owed to the
   * party and is the return's outstanding amount (<= 0), settled by a
   * refund. So the outstanding amounts of a party's documents add up to its
   * ledger balance. Upstream left the invoice unchanged and stored -|return|
   * (in the database only; the instance kept the draft formula's value).
   */
  async _applyReturnToOriginal() {
    const original = await this._loadReturnedInvoice();
    const total = (this.baseGrandTotal as Money).abs();
    const originalOutstanding = original.outstandingAmount as Money;
    const applied = originalOutstanding.isPositive()
      ? originalOutstanding.lt(total)
        ? originalOutstanding
        : total
      : this.fyo.pesa(0);

    if (!applied.isZero()) {
      await original.setAndSync({
        outstandingAmount: originalOutstanding.sub(applied),
      });
    }

    const outstandingAmount = total.sub(applied).neg();
    await this.fyo.db.update(this.schemaName, {
      name: this.name as string,
      outstandingAmount,
    });
    this.outstandingAmount = outstandingAmount;
  }

  /** Reverse of _applyReturnToOriginal, after its refunds are cancelled. */
  async _unapplyReturnFromOriginal() {
    const stored = (await this.fyo.db.get(this.schemaName, this.name!, [
      'outstandingAmount',
    ])) as { outstandingAmount?: Money };
    const total = (this.baseGrandTotal as Money).abs();
    const owed = (stored.outstandingAmount ?? this.fyo.pesa(0)).abs();
    const applied = total.sub(owed);
    if (!applied.isPositive()) {
      return;
    }

    const original = await this._loadReturnedInvoice();
    await original.setAndSync({
      outstandingAmount: (original.outstandingAmount as Money).add(applied),
    });
  }

  async _loadReturnedInvoice(): Promise<Invoice> {
    return (await this.fyo.doc.getDoc(this.schemaName, this.returnAgainst, {
      skipDocumentCache: true,
    })) as Invoice;
  }

  async _updatePartyOutStanding() {
    const partyDoc = (await this.fyo.doc.getDoc(
      ModelNameEnum.Party,
      this.party
    )) as Party;

    await partyDoc.updateOutstandingAmount();
  }

  async afterDelete() {
    await super.afterDelete();
    const paymentIds = await this.getPaymentIds();
    for (const name of paymentIds) {
      const paymentDoc = await this.fyo.doc.getDoc(ModelNameEnum.Payment, name);
      await paymentDoc.delete();
    }
  }

  async getPaymentIds() {
    const payments = (await this.fyo.db.getAll('PaymentFor', {
      fields: ['parent'],
      filters: { referenceType: this.schemaName, referenceName: this.name! },
      orderBy: 'name',
    })) as { parent: string }[];

    if (payments.length != 0) {
      return [...new Set(payments.map(({ parent }) => parent))];
    }

    return [];
  }

  async getExchangeRate() {
    if (!this.currency) {
      return 1.0;
    }

    const currency = await this.fyo.getValue(
      ModelNameEnum.SystemSettings,
      'currency'
    );
    if (this.currency === currency) {
      return 1.0;
    }
    const exchangeRate = await getExchangeRate({
      fromCurrency: this.currency,
      toCurrency: currency as string,
      date: companyTodaySync(this.fyo),
    });

    return safeParseFloat(exchangeRate.toFixed(2));
  }

  /**
   * #122: the reductions of each line's tax base, worked out now and kept
   * for the synchronous readers (getGrandTotal, getPostedLineAmounts). A
   * stored invoice keeps the way it was posted (storedTaxBaseWay).
   */
  _taxBase?: TaxBaseState;

  async loadTaxBase(): Promise<TaxBaseState> {
    const state = await this.loadOwnTaxBase();
    // Issue 295: and what it takes of what rounding left on its invoice. A
    // posted return keeps that. The limit's copy (returnLimit.ts shareOf) is
    // asked only for its total, in its own currency: worked out for it too, it
    // read the posted returns, which can ask for that copy again, without end.
    if (
      this.isReturn &&
      this.isMultiCurrency &&
      !this.keepsStoredAmounts &&
      !this._withoutCompletion
    )
      this._foreignRest = await foreignRestOf(this);
    return state;
  }

  /**
   * loadTaxBase without that rest: how foreignRestOf reads the documents
   * before a return, so that reading them never asks for one.
   */
  async loadOwnTaxBase(): Promise<TaxBaseState> {
    const way = await this.taxBaseWay();
    const state = await this.computeTaxBase(way);
    if (way === 'spread' && (await this.postsLinesInFull(state)))
      state.linesInFull = true;
    this._taxBase = state;
    return state;
  }

  /** The state with nothing taken off (the old way). */
  zeroTaxBase(way: TaxBaseState['way'] = 'old'): TaxBaseState {
    const zero = this.fyo.pesa(0);
    return {
      way,
      lines: (this.items ?? []).map(() => ({
        beforeTaxShare: zero,
        afterTaxExTax: zero,
        loyaltyExTax: zero,
      })),
      carve: { discount: zero, loyalty: zero },
    };
  }

  /** The last state loaded, or the old way if none was. */
  get taxBaseState(): TaxBaseState {
    const state = this._taxBase;
    if (state && state.lines.length === (this.items ?? []).length) {
      return state;
    }
    return this.zeroTaxBase();
  }

  /**
   * Decimals the spread is worked in: the minor unit, or 6 where no rounding
   * applies (a quote), so its figures stay as exact as before.
   */
  get taxBaseDecimals(): number {
    return this.minorUnitDecimals ?? 6;
  }

  /** Vietnam and Singapore: points leave the tax base alone (computeTaxBase). */
  get pointsArePayment(): boolean {
    return isVietnamCompany(this.fyo) || isSingaporeCompany(this.fyo);
  }

  /**
   * Issue 201: a return of a sale that redeemed points, saved before returns
   * gave points back: it holds no value for them, and its figures took them
   * for money. It can't post (redeemedReturnRefusal), so it keeps those
   * figures: what was approved still reads as it was signed.
   */
  get isOldPointsReturn(): boolean {
    return (
      !!this.isReturn &&
      !!this.redeemLoyaltyPoints &&
      !!this.inserted &&
      !this.postedLoyaltyValue
    );
  }

  /**
   * Whether this is a sale that pays in points, or (issue 201) a return of
   * one, which gives its share of them back (it can be 0 points, whose value
   * still comes off the money).
   */
  get redeemsPoints(): boolean {
    return (
      this.schemaName === ModelNameEnum.SalesInvoice &&
      !!this.redeemLoyaltyPoints &&
      !!this.loyaltyProgram &&
      !this.isOldPointsReturn &&
      (this.isReturn || (this.loyaltyPoints ?? 0) > 0)
    );
  }

  /** The value of the points this sale redeems, or this return gives back, or 0. */
  async redeemedLoyaltyValue(): Promise<Money> {
    if (!this.redeemsPoints) return this.fyo.pesa(0);
    return (await this.loyaltyValue()).abs();
  }

  /**
   * Issue 201: what the points' own ledger row posts: their value less the
   * tax it carves out of itself, which is on the tax rows.
   */
  async pointsRowAmount(): Promise<Money> {
    if (!this.redeemsPoints) return this.fyo.pesa(0);
    await this.loadTaxBase();
    return await this.getPostedLoyaltyValue();
  }

  /**
   * The same of a posted document, for another one that counts it in: kept
   * like postedBases, and under its rule. A return asks it of each return
   * before it, and each of those asked the ones before it again.
   */
  async postedPointsRow(): Promise<Money> {
    const key = this.storedStateKey();
    const hit = postedPointsRowCache.get(key);
    if (hit) return hit;
    const row = await this.pointsRowAmount();
    const asStored = !this.redeemsPoints || !!this.keptLoyaltyValue();
    if (this.keepsStoredAmounts && this.modified && asStored) {
      if (postedPointsRowCache.size >= 5000) postedPointsRowCache.clear();
      postedPointsRowCache.set(key, row);
    }
    return row;
  }

  /**
   * Task ly1 (Refs #176): what its points are worth: a posted sale's, as it
   * posted (`postedLoyaltyValue`); a till sale's waiting for its session, as
   * it was rung up (waitingTillValue); any other draft's, and a posted one's
   * whose value isn't known, at the program's point value today. A past sale read at
   * today's value had another tax base (US, India), and its rebuilt posting
   * put the difference on Round Off.
   */
  async loyaltyValue(): Promise<Money> {
    if (this.isReturn)
      return (
        this.keptLoyaltyValue() ??
        (this.redeemsPoints ? (await returnedPointsOf(this))?.value : null) ??
        this.fyo.pesa(0)
      );
    return (
      this._triedLoyaltyValue ??
      this.keptLoyaltyValue() ??
      (await this.waitingTillValue()) ??
      (await getAddedLPWithGrandTotal(
        this.fyo,
        this.loyaltyProgram as string,
        this.loyaltyPoints as number
      ))
    );
  }

  /** The value tried while a posted one is worked out (postedLoyaltyValue.ts). */
  _triedLoyaltyValue?: Money;

  /** The stored `postedLoyaltyValue` of a stored, submitted sale, if known. */
  keptLoyaltyValue(): Money | undefined {
    if (!this.keepsStoredAmounts || !this.redeemsPoints) return undefined;
    return postedLoyaltyValueOf(this.fyo, this.postedLoyaltyValue);
  }

  /**
   * Issue 222: the value an earlier return gave back, for a later return's
   * points share (returnedPoints.ts): as it posted, or, a till return not
   * posted yet that its session posts before the later one
   * (pendingTillReturnsBefore), as it was saved. Issue 273: and one its batch
   * posts before the later one (_plannedBefore), as it was worked out there.
   */
  valueGivenBefore(): Money | undefined {
    if (this.keepsStoredAmounts) return this.keptLoyaltyValue();
    if (
      !this.isReturn ||
      !(this.tillSession || this._plannedBefore) ||
      !this.redeemsPoints
    )
      return undefined;
    return postedLoyaltyValueOf(this.fyo, this.postedLoyaltyValue);
  }

  /**
   * Task lp1 (Refs #178): the value the points of a till sale had when it was
   * rung up, while it waits for its session to post it. It was paid at its
   * saved total, so a point value changed since must not move that total
   * (#159's rule for its discounting). It posts at the same value.
   *
   * Read from the sale's stored row, never from this instance, so a value set
   * by hand is neither used nor saved. Only for:
   * - a sales invoice that redeems points and isn't a return;
   * - stored as a draft (being submitted counts: its row is still one);
   * - in a till session, the one its row holds;
   * - with the points and the program its row holds. Once either is edited,
   *   its points are worth today's value, which its next save stores.
   *
   * Undefined for anything else, and for one rung up before this was kept
   * whose saved figures don't prove it when the company opens
   * (postedLoyaltyValue.ts, keepWaitingTillValues).
   */
  async waitingTillValue(): Promise<Money | undefined> {
    if (
      !this.tillSession ||
      !this.inserted ||
      this.keepsStoredAmounts ||
      !this.redeemsPoints
    )
      return undefined;
    const [row] = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: [
        'submitted',
        'tillSession',
        'redeemLoyaltyPoints',
        'loyaltyPoints',
        'loyaltyProgram',
        'postedLoyaltyValue',
      ],
      filters: { name: this.name as string },
    })) as Record<string, unknown>[];
    if (
      !row ||
      row.submitted ||
      !row.redeemLoyaltyPoints ||
      row.tillSession !== this.tillSession ||
      row.loyaltyProgram !== this.loyaltyProgram ||
      Number(row.loyaltyPoints) !== this.loyaltyPoints
    )
      return undefined;
    return postedLoyaltyValueOf(this.fyo, row.postedLoyaltyValue);
  }

  /** The line's total tax rate, in percent (0 with no tax). */
  async lineTaxRate(item: InvoiceItem): Promise<number> {
    if (!item.tax) return 0;
    const tax = await this.getTax(item.tax);
    return ((tax.details ?? []) as TaxDetail[]).reduce(
      (sum, d) => sum + (d.rate ?? 0),
      0
    );
  }

  /**
   * #145 (task c145): a draft's line totals the discounts are read from,
   * worked out from each line's own formula before they are read. They are
   * computed fields: a load recomputes them (so posting is right), but on a
   * draft a new row starts at 0 (fyo applies a formula with dependsOn to a
   * row only when a listed field changes or the value is null) and a tax
   * set later leaves them stale. So the first save stored totals without a
   * percentage discount after tax (itemTaxedTotal), or without an
   * invoice-level percentage before tax (itemDiscountedTotal). Upstream did
   * this for credit notes only (29ad8f91). A note's itemDiscountedTotal is
   * the one getReturnDoc seeded, left as it is; a line without one, as on the
   * limit's copy (returnLimit.ts), gets it here (issue 192).
   */
  async refreshLineTotals() {
    if (this.keepsStoredAmounts) return;
    const field = this.discountAfterTax
      ? 'itemTaxedTotal'
      : 'itemDiscountedTotal';
    const seeded = this.isReturn && !this.discountAfterTax;
    for (const item of this.items ?? []) {
      if (seeded && item[field] && !item[field]!.isZero()) continue;
      const formula = item.formulas?.[field]?.formula;
      if (!formula) continue;
      let value: unknown;
      try {
        value = await formula();
      } catch {
        // As fyo's own pass (_getValueFromFormula): a failing formula
        // leaves the value as it is.
        continue;
      }
      if (isPesa(value)) item[field] = value;
    }
  }

  /** #122: each line's reductions, and the tax the after-tax ones carve. */
  async computeTaxBase(
    way: TaxBaseState['way'],
    /** Issue 201: as if it had no points and completed nothing (goodsTotal). */
    goodsOnly = false
  ): Promise<TaxBaseState> {
    await this.refreshLineTotals();
    if (way === 'old') return this.zeroTaxBase();
    // #167: a return that completes its invoice takes what is left of the
    // invoice's base, as its tax rows take what is left of its tax.
    if (this.isReturn && this.returnAgainst && !goodsOnly) {
      const rest = await this.completionTaxBase();
      if (rest) return rest;
    }

    const dec = this.taxBaseDecimals;
    const units = (m: Money | undefined) => moneyUnits(m, dec);
    const money = (u: bigint) => unitsMoney(this.fyo, u, dec);

    const afterTax = !!this.discountAfterTax;
    const invoiceDiscount = units(this.getInvoiceDiscountAmount().abs());
    // Lead (L-1 amended twice, 12-12): in Vietnam and Singapore redeemed
    // points stay a way of paying, tax on the full price (VN: agent r190,
    // until the accountant answers H-122-3; SG: the sg lane, until plan-120
    // Q10 is answered, SG7's F5 naming such sales). An invoice discount
    // still reduces the base there.
    const loyalty =
      goodsOnly || this.pointsArePayment
        ? 0n
        : units(await this.redeemedLoyaltyValue());
    const rates = await this.lineTaxRates();
    const lines = this.taxBaseLines(rates);
    const anyLineAfterTax = lines.some((l) => l.afterTaxDiscount !== 0n);
    const invoiceShares =
      invoiceDiscount !== 0n
        ? await this.keptDiscountShares(invoiceDiscount)
        : undefined;
    if (invoiceDiscount === 0n && loyalty === 0n && !anyLineAfterTax) {
      return this.zeroTaxBase('spread');
    }

    const result = lineTaxBases({
      lines,
      invoiceDiscountBeforeTax: afterTax ? 0n : invoiceDiscount,
      invoiceDiscountAfterTax: afterTax ? invoiceDiscount : 0n,
      loyalty,
      invoiceShares,
    });

    const pick = (k: keyof TaxBaseLineResult) => result.map((r) => money(r[k]));
    const t0 = await this.roundedTaxOn(pick('baseBeforeAfterTax'));
    const t1 = await this.roundedTaxOn(pick('baseBeforeLoyalty'));
    const t2 = await this.roundedTaxOn(pick('base'));
    return {
      way,
      lines: result.map((r) => ({
        beforeTaxShare: money(r.beforeTaxShare),
        afterTaxExTax: money(r.afterTaxExTax),
        loyaltyExTax: money(r.loyaltyExTax),
      })),
      carve: { discount: t0.sub(t1), loyalty: t1.sub(t2) },
    };
  }

  /** Each line's total tax rate, in percent. */
  async lineTaxRates(): Promise<number[]> {
    const rates: number[] = [];
    for (const item of this.items ?? [])
      rates.push(await this.lineTaxRate(item));
    return rates;
  }

  /**
   * The lines as lineTaxBases takes them. A return's amounts are negative:
   * the spread works on magnitudes, and lineTaxBase applies them with the
   * return's sign.
   */
  taxBaseLines(rates: number[]): TaxBaseLine[] {
    const units = (m: Money | undefined) => moneyUnits(m, this.taxBaseDecimals);
    const sign = this.isReturn ? -1n : 1n;
    const afterTax = !!this.discountAfterTax;
    return (this.items ?? []).map((item, i) => {
      const own = units(this.getDiscountAmount(item).abs());
      return {
        amount: sign * units(item.amount) - (afterTax ? 0n : own),
        afterTaxDiscount: afterTax ? own : 0n,
        rate: rates[i],
      };
    });
  }

  /**
   * Issues 195, 196: each line's share of this invoice's amount off the whole
   * document, in minor units, and what each line comes to before it: both
   * after the lines' own discounts, and with tax where the discount is after
   * tax. It is how the invoice spread it (lineTaxBases).
   */
  async wholeDiscountByLine(
    /** Issue 395: another amount than its own. */
    off?: Money
  ): Promise<{ shares: bigint[]; nets: bigint[] }> {
    const rates = await this.lineTaxRates();
    const afterTax = !!this.discountAfterTax;
    const saved = this._postedDiscounting;
    try {
      // Asked of an invoice that posted a discount. Nothing awaits in here.
      this._postedDiscounting = true;
      const lines = this.taxBaseLines(rates);
      const amount = moneyUnits(
        (off ?? this.getInvoiceDiscountAmount()).abs(),
        this.taxBaseDecimals
      );
      const result = lineTaxBases({
        lines,
        invoiceDiscountBeforeTax: afterTax ? 0n : amount,
        invoiceDiscountAfterTax: afterTax ? amount : 0n,
        loyalty: 0n,
      });
      return {
        shares: result.map((r) =>
          afterTax ? r.afterTaxShare : r.beforeTaxShare
        ),
        nets: lines.map((l) =>
          afterTax
            ? inclusiveTotal(l.amount, l.rate) - l.afterTaxDiscount
            : l.amount
        ),
      };
    } finally {
      this._postedDiscounting = saved;
    }
  }

  /**
   * The goods it takes, given by the limit (returnLimit.ts shareOf), whose
   * copy of a return stands on its own: after no other returns.
   */
  _givenTakes?: { line: number; quantity: number }[][];

  /** Issue 395: lineRest.ts's reading, while one pass of the formulas runs. */
  _lineEnds?: { its: UnitsLeft | null };
  /** Issue 384: accountant's entries that nobody has posted: only to try. */
  _entriesAsIf?: LinkedEntry[];
  /** The limit again: shared as before issues 195 and 196. */
  _oldDiscountSplit?: boolean;

  /**
   * Issues 195, 196: what each line of this return takes of the share its
   * invoice's line had of an amount off the whole document, in minor units.
   * A line returned at other terms than it was sold takes as much less (or
   * more) as it comes to.
   */
  async returnDiscountShares(original: Invoice): Promise<bigint[]> {
    const { nets } = await original.wholeDiscountByLine();
    const sold = postedLinesOf(original).map((l) => l.quantity);
    const parts = await this.returnDiscountParts(original);
    const rates = await this.lineTaxRates();
    const afterTax = !!original.discountAfterTax;
    const sameBasis = afterTax === !!this.discountAfterTax;
    return parts.map((list, j) => {
      const share = list.reduce((sum, p) => sum + p.share, 0n);
      const item = this.items?.[j];
      if (!sameBasis || !item) return share;
      const expected = list.reduce(
        (sum, p) =>
          sum + scaledPart(nets[p.line], p.quantity, sold[p.line]) / PART_SCALE,
        0n
      );
      // Magnitudes: a line can be given with a quantity above zero too.
      const units = (m: Money) => moneyUnits(m.abs(), this.taxBaseDecimals);
      const amount = units(item.amount!);
      const own = units(this.getDiscountAmount(item));
      const net = (afterTax ? inclusiveTotal(amount, rates[j]) : amount) - own;
      const apart = net > expected ? net - expected : expected - net;
      // As sold, but for rounding: the line, its discount and its tax.
      if (apart <= BigInt(3 * list.length) || expected <= 0n) return share;
      return net <= 0n ? 0n : (share * net) / expected;
    });
  }

  /**
   * returnDiscountShares by the invoice lines each line takes from, at the
   * terms they were sold at.
   *
   * - The last units of an invoice line take what the returns before left of
   *   its share, so a line that is all back has its whole share back.
   * - The others take theirs by quantity. They are rounded together, once,
   *   then split in whole units: a note that returns half of everything takes
   *   half of the discount.
   */
  async returnDiscountParts(original: Invoice): Promise<DiscountPart[][]> {
    const stored = !!this.keepsStoredAmounts && !!this.modified;
    const key = stored ? this.storedStateKey() : '';
    const hit = stored ? discountPartsCache.get(key) : undefined;
    if (hit) return hit;

    if (!original.sharesDiscountByLine) {
      const { parts } = await percentageParts(this, original);
      if (stored) this.keepDiscountParts(parts);
      return parts;
    }
    const { shares } = await original.wholeDiscountByLine();
    const soldLines = postedLinesOf(original);
    const sold = soldLines.map((l) => l.quantity);
    const so: DiscountSplitState = {
      shares,
      sold,
      left: [...sold],
      given: sold.map(() => 0n),
    };
    let takes = this._givenTakes;
    if (!takes) {
      const state = newAllocation(soldLines);
      const earlier = await this.returnsBefore(original);
      // Each took its own after the ones before it here: worked out on the
      // way. After a cancelled one, it can have posted after others than these.
      const inOrder =
        !earlier.length || !(await original.hasCancelledReturns());
      for (const ret of earlier) {
        const before = allocateReturnLines(state, postedLinesOf(ret)).takes;
        if (ret.returnDiscountSplit !== 'ByLine') {
          // One that shared it otherwise counts as its goods' part.
          for (const { line, quantity } of before.flat())
            so.given[line] += roundedPart(shares[line], quantity, sold[line]);
        } else if (inOrder) {
          ret.keepDiscountParts(splitDiscountParts(so, before));
        } else {
          for (const p of (await ret.returnDiscountParts(original)).flat())
            so.given[p.line] += p.share;
        }
        // Its goods are out, whichever branch took it: a later return's last
        // units are then the last (splitDiscountParts moves it for its own).
        so.left = [...state.remaining];
      }
      takes = allocateReturnLines(state, returnLinesOf(this)).takes;
    }
    const parts = splitDiscountParts(so, takes);
    if (stored) this.keepDiscountParts(parts);
    return parts;
  }

  /** A posted return's parts, for returnDiscountParts to find again. */
  keepDiscountParts(parts: DiscountPart[][]) {
    if (!this.keepsStoredAmounts || !this.modified) return;
    if (discountPartsCache.size >= 5000) discountPartsCache.clear();
    discountPartsCache.set(this.storedStateKey(), parts);
  }

  /** Whether a return of this invoice was cancelled. */
  async hasCancelledReturns(): Promise<boolean> {
    const rows = await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: this.name!, submitted: true, cancelled: true },
      limit: 1,
    });
    return rows.length > 0;
  }

  /**
   * The shares this return's discount is made of, where it was worked out so
   * (returnDiscountSplit); undefined where it is spread over its own lines.
   */
  async keptDiscountShares(discount: bigint): Promise<bigint[] | undefined> {
    if (
      this.returnDiscountSplit !== 'ByLine' ||
      !this.isReturn ||
      !this.returnAgainst
    )
      return undefined;
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    const shares = await this.returnDiscountShares(original);
    const sum = shares.reduce((a, b) => a + b, 0n);
    return sum === discount ? shares : undefined;
  }

  /**
   * Issue 201: what its goods come to, after discounts and with tax, whether
   * paid in money or in points (a magnitude). A posted one's is what it posted;
   * a draft's is its total worked out without points, at its own terms. Points
   * only move its tax between rows, so money and points' value add up to this.
   */
  async goodsTotal(): Promise<Money> {
    const zero = this.fyo.pesa(0);
    if (this.keepsStoredAmounts)
      return (this.grandTotal ?? zero)
        .abs()
        .add(this.keptLoyaltyValue()?.abs() ?? zero);
    const state = await this.computeTaxBase(await this.taxBaseWay(), true);
    // The tax before the discounts after tax: those come off with their tax.
    const tax = await this.roundedTaxOn(
      this.basesOf({
        ...state,
        lines: state.lines.map((line) => ({ ...line, afterTaxExTax: zero })),
      })
    );
    // A return's tax bases are negative, whatever its quantities' sign.
    const total = (this.items ?? [])
      .reduce((sum, item) => sum.add(item.amount ?? zero), zero)
      .abs()
      .add(this.isReturn ? tax.neg() : tax)
      .sub(this.getTotalDiscount().abs());
    return total.isNegative() ? zero : total;
  }

  /**
   * The tax on `bases` (one per line), summed per tax row and each row
   * rounded as computeTaxSummary rounds it, then added up.
   */
  async roundedTaxOn(bases: Money[]): Promise<Money> {
    const rows = await this.taxRowsOn(bases);
    let total = this.fyo.pesa(0);
    for (const amount of rows.values()) total = total.add(amount);
    return total;
  }

  /** The rounded tax per row key on `bases` (one per line). */
  async taxRowsOn(bases: Money[]): Promise<Map<string, Money>> {
    const perRate = isVietnamCompany(this.fyo);
    const rows = new Map<string, Money>();
    for (const [i, item] of (this.items ?? []).entries()) {
      if (!item.tax) continue;
      const tax = await this.getTax(item.tax);
      for (const details of (tax.details ?? []) as TaxDetail[]) {
        const key = taxRowKey(perRate, details.account, details.rate);
        rows.set(
          key,
          (rows.get(key) ?? this.fyo.pesa(0)).add(
            bases[i].mul(details.rate / 100)
          )
        );
      }
    }
    for (const [key, amount] of rows) {
      rows.set(key, this.roundToMinorUnit(amount));
    }
    return rows;
  }

  /**
   * #122: which way this invoice's tax base is worked out.
   *
   * - A draft (and one being submitted): `spread`, a credit note too
   *   (after #125: it follows its invoice's discounting). One that
   *   completes an invoice with a discount after tax: `old` (taxBaseWay).
   * - A stored invoice keeps the way it was posted (lead's condition: the
   *   stored rows win, and no report shows a base its ledger doesn't
   *   carry). Both ways are worked out: if only one gives the stored tax
   *   rows, it is that one. If both do or neither does (a stated VAT
   *   amount), the stored totals tell: posted the old way, the grand total
   *   is net + tax rows − discount − points exactly; posted spread, it
   *   is more by the tax carved out.
   */
  async taxBaseWay(): Promise<TaxBaseState['way']> {
    if (this._postingWay) return this._postingWay;
    if (this.keepsStoredAmounts) return await this.storedTaxBaseWay();
    // A return follows its invoice as posted (as x125 does for discounting):
    // one posted before #122 had its tax worked out before its discounts and
    // points, so its credit note reverses that tax, never #122's.
    if (this.isReturn && this.returnAgainst) {
      const original = (await this.fyo.doc.getDoc(
        this.schemaName,
        this.returnAgainst
      )) as Invoice;
      if ((await original.taxBaseWay()) === 'old') return 'old';
    }
    // A credit note that completes its invoice takes what is left of the
    // invoice's base and tax (#167, completionTaxBase), before or after tax,
    // as it reads once posted: so what its draft and approval show is what
    // it posts (sg Q4 B / P1: after tax it read 'old', previewing the whole
    // discount with the carve on Round Off, and printing the full lines).
    return 'spread';
  }

  async storedTaxBaseWay(exactly = false): Promise<TaxBaseState['way']> {
    if (!this.readsAsStored) return await this.wayItsRowsTell(exactly);
    // With the figures it's read from, should they be changed in memory.
    const key = [
      this.storedStateKey(),
      this.netTotal?.store,
      this.grandTotal?.store,
      ...(this.taxes ?? []).map((t) => t.amount?.store),
      exactly,
    ].join('|');
    let way = postedWayCache.get(key);
    if (!way) {
      way = await this.wayItsRowsTell(exactly);
      if (postedWayCache.size >= 5000) postedWayCache.clear();
      postedWayCache.set(key, way);
    }
    return way;
  }

  /**
   * Issue 133: whether it reads as `old` only because its unrounded amounts are
   * read to within a rounding: its taxable amount was shown lower before.
   */
  async readsByRounding(): Promise<boolean> {
    if (!this.submitted) return false;
    // A list may have loaded its shares: they'd change the discount it's told by.
    const loaded = this._taxBase;
    this._taxBase = undefined;
    try {
      return (
        (await this.storedTaxBaseWay()) === 'old' &&
        (await this.storedTaxBaseWay(true)) !== 'old'
      );
    } finally {
      this._taxBase = loaded;
    }
  }

  /**
   * Issue 133: whether Frappe Books posted no tax on it, though its lines have
   * a rate: it left the tax out wherever "Apply Discount After Tax" was ticked,
   * also without a discount. Not in Vietnam, whose list is the ledger's.
   */
  async leftUntaxed(): Promise<boolean> {
    if (!this.submitted || isVietnamCompany(this.fyo)) return false;
    const loaded = this._taxBase;
    this._taxBase = undefined;
    try {
      return await this.lacksItsTax();
    } finally {
      this._taxBase = loaded;
    }
  }

  /** The option after tax, a rate, and no tax row. */
  async lacksItsTax(): Promise<boolean> {
    if (!this.discountAfterTax || this.taxes?.length) return false;
    const rates = await this.lineTaxRates();
    const items = this.items ?? [];
    if (!items.some((l, i) => rates[i] !== 0 && !l.amount?.isZero()))
      return false;
    // A tax that rounds to nothing has no row here either: only the total,
    // which Frappe Books didn't round, tells whose invoice it is.
    const total = this.grandTotal ?? this.fyo.pesa(0);
    if (!total.eq(this.roundToMinorUnit(total))) return true;
    const rows = await this.taxRowsOn(
      this.basesOf(await this.computeTaxBase('spread'))
    );
    return [...rows.values()].some((amount) => !amount.isZero());
  }

  /** storedTaxBaseWay, worked out: it reads its invoice, and can read its
   * ledger rows and the returns before it. `exactly`: as before issue 133. */
  async wayItsRowsTell(exactly = false): Promise<TaxBaseState['way']> {
    const spread = await this.computeTaxBase('spread');
    const nothingOff = spread.lines.every(
      (l) =>
        l.beforeTaxShare.isZero() &&
        l.afterTaxExTax.isZero() &&
        l.loyaltyExTax.isZero()
    );
    if (nothingOff) return 'spread';

    const perRate = isVietnamCompany(this.fyo);
    const stored = new Map<string, Money>();
    for (const row of (this.taxes ?? []) as Doc[]) {
      const key = taxRowKey(perRate, row.account as string, row.rate as number);
      stored.set(
        key,
        (stored.get(key) ?? this.fyo.pesa(0)).add(row.amount as Money)
      );
    }
    // Issue 133: Frappe Books didn't round. What is posted here is, so only
    // its amounts are read to within a rounding. Not in Vietnam, whose VAT list
    // is the ledger's net: it would only move a discount between its rates.
    const unrounded =
      !exactly &&
      !perRate &&
      [...stored.values(), this.grandTotal ?? this.fyo.pesa(0)].some(
        (amount) => !amount.eq(this.roundToMinorUnit(amount))
      );
    const asStored = [...stored];
    if (unrounded)
      for (const [key, amount] of stored)
        stored.set(key, this.roundToMinorUnit(amount));
    const matches = (rows: Map<string, Money>) => {
      const keys = new Set([...rows.keys(), ...stored.keys()]);
      for (const key of keys) {
        const a = rows.get(key) ?? this.fyo.pesa(0);
        const b = stored.get(key) ?? this.fyo.pesa(0);
        if (!a.eq(b)) return false;
      }
      return true;
    };
    const spreadRows = await this.taxRowsOn(this.basesOf(spread));
    const oldRows = await this.taxRowsOn(this.basesOf(this.zeroTaxBase()));
    const spreadMatch = matches(spreadRows);
    const oldMatch = matches(oldRows);
    // Frappe Books posted no tax with a discount after tax, whatever the rate:
    // such an invoice was never less than its lines.
    if (!exactly && !perRate && (await this.lacksItsTax())) return 'old';
    // Neither way gives the tax that was posted, or none was: it reads as it
    // always did.
    const byRounding = unrounded && (spreadMatch || oldMatch);
    if (!byRounding)
      for (const [key, amount] of asStored) stored.set(key, amount);
    // #181: a return is worked out as its invoice was (taxBaseWay). One that
    // completes it takes what was left of its amounts (getReturnCompletion,
    // #167), which can look like neither way, or the other: asked only where
    // it does, as it reads every return before it.
    const original = await this.returnedInvoice();
    const its = exactly
      ? await original?.storedTaxBaseWay(true)
      : await original?.taxBaseWay();
    if (spreadMatch !== oldMatch) {
      const way = spreadMatch ? 'spread' : 'old';
      if (way === (its ?? 'spread')) return way;
      // A computed tax is that way's. One that was typed can be it by chance.
      const typed = (this.taxes ?? []).some(
        (t) => t.statedAmount?.isZero() === false
      );
      if (!typed) {
        const left = its && (await this.completionContext())?.completion.taxes;
        const tookTheRest =
          !!left &&
          matches(
            new Map(
              left.map((t) => [taxRowKey(perRate, t.account, t.rate), t.amount])
            )
          );
        return tookTheRest ? its : way;
      }
    }
    // With no tax either way the posting is identical. Discounts still
    // reduce the reportable base, including on historical tax-free sales. A
    // return of an invoice's untaxed lines takes back what it reported
    // (#181), unless its ledger rows show the discount in the lines.
    if (
      [...stored.values(), ...spreadRows.values(), ...oldRows.values()].every(
        (amount) => amount.isZero()
      )
    ) {
      if (its !== 'old') return 'spread';
      const told = await this.wayItsLedgerTells(spread);
      return told === 'spread' ? told : its;
    }

    // Both or neither: the stored totals tell, unless nothing is carved out:
    // the total is the same both ways then (#181).
    // Magnitudes, so a credit note reads the same way.
    const zero = this.fyo.pesa(0);
    const net = (this.netTotal ?? zero).abs();
    let taxSum = zero;
    for (const amount of stored.values()) taxSum = taxSum.add(amount);
    const oldGrand = net
      .add(taxSum.abs())
      .sub(this.getTotalDiscount().abs())
      .sub(await this.redeemedLoyaltyValue());
    const carved = !spread.carve.discount.add(spread.carve.loyalty).isZero();
    const apart = oldGrand.sub((this.grandTotal ?? zero).abs()).abs();
    // Half a unit for each figure: the lines, the discount, each tax.
    const roundings = byRounding
      ? this.minorUnit.mul(stored.size + 2).div(2)
      : zero;
    const told = apart.gt(roundings) ? 'spread' : carved ? 'old' : undefined;
    if (its) {
      if (!told || told === its) return its;
      return (await this.completionContext()) ? its : told;
    }
    if (told) return told;

    // Otherwise the way whose tax is nearer to the stored one (a stated
    // amount is a minor unit or so from what was computed), and `spread` when
    // both are as near: a discount too small to move the rounded tax. Nearer
    // to `old` by chance, its ledger rows can still show the discount in the
    // lines.
    const distance = (rows: Map<string, Money>) =>
      [...new Set([...rows.keys(), ...stored.keys()])].reduce(
        (sum, key) =>
          sum.add((rows.get(key) ?? zero).sub(stored.get(key) ?? zero).abs()),
        zero
      );
    if (!distance(oldRows).lt(distance(spreadRows))) return 'spread';
    return (await this.wayItsLedgerTells(spread)) ?? 'old';
  }

  /**
   * #181: whether this invoice, its tax worked out on the discounted price
   * (`spread`), posted its lines in full and its invoice discount on the
   * discount account. Only a Vietnam company's can have: v0.4.19 to v0.4.23
   * posted one so when the stored totals couldn't tell the way, though its
   * approval showed the discount in the lines. Its own ledger rows tell. A
   * return does as its invoice did, so the discount account goes back to 0.
   */
  async postsLinesInFull(spread: TaxBaseState): Promise<boolean> {
    if (!this.netsInvoiceDiscount(spread)) return false;
    if (this.keepsStoredAmounts && !this._postingWay) {
      const told = await this.wayItsLedgerTells(spread);
      if (told) return told === 'old';
    }
    const original = await this.returnedInvoice();
    if (!original || (await original.taxBaseWay()) === 'old') return false;
    return await original.postsLinesInFull(
      await original.computeTaxBase('spread')
    );
  }

  /** The invoice this one returns; undefined where it isn't a return. */
  async returnedInvoice(): Promise<Invoice | undefined> {
    if (!this.isReturn || !this.returnAgainst) return undefined;
    return (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
  }

  /** A Vietnam company's invoice discount before tax: the two ways post it on
   * different accounts (getPostedLineAmounts). */
  netsInvoiceDiscount(spread: TaxBaseState): boolean {
    return (
      isVietnamCompany(this.fyo) &&
      !this.discountAfterTax &&
      spread.lines.some((l) => !l.beforeTaxShare.isZero())
    );
  }

  /**
   * #181: the way its own ledger rows tell: the line accounts hold the lines
   * less the invoice discount (`spread`) or in full (`old`). Undefined where
   * both ways post the same rows, where the rows are neither's, and where
   * there are none (not posted yet, or brought in without them).
   *
   * A line account its other rows can post to as well doesn't tell: with the
   * discount on it too (TT133 has none of its own, so it can be 511), the
   * lines in full less the discount are the lines netted.
   */
  async wayItsLedgerTells(
    spread: TaxBaseState
  ): Promise<TaxBaseState['way'] | undefined> {
    if (!this.name || !this.netsInvoiceDiscount(spread)) return undefined;
    // #221: billing a posted receipt deliberately debits 3389 at its full
    // price and credits the discount to stock/cost. That full 3389 row does
    // not mean the invoice used the old tax-base reading.
    if (
      this.schemaName === ModelNameEnum.PurchaseInvoice &&
      this.backReference &&
      (this.items ?? []).some(
        (item) => item.account === receivedNotBilledAccount(this.fyo)
      ) &&
      (await receiptOf(this))
    )
      return undefined;
    const settings = this.fyo.singles.AccountingSettings;
    const cacheKey = this.readsAsStored
      ? [
          this.storedStateKey(),
          this.discountAccount,
          settings?.discountAccount,
          settings?.roundOffAccount,
          this.foreignRest,
        ].join('|')
      : undefined;
    if (cacheKey && postedLedgerWayCache.has(cacheKey))
      return postedLedgerWayCache.get(cacheKey) ?? undefined;
    const zero = this.fyo.pesa(0);
    const linesOn = (state: TaxBaseState) => {
      const loaded = this._taxBase;
      this._taxBase = state;
      try {
        const { lines } = this.isMultiCurrency
          ? foreignBaseAmounts(this)
          : this.getPostedLineAmounts();
        const net = new Map<string, Money>();
        for (const [i, { account }] of (this.items ?? []).entries()) {
          if (account)
            net.set(account, (net.get(account) ?? zero).add(lines[i]));
        }
        return net;
      } finally {
        this._taxBase = loaded;
      }
    };
    const netted = linesOn(spread);
    const full = linesOn(this.zeroTaxBase());
    const others = new Set<unknown>([
      this.account,
      this.discountAccount,
      settings?.discountAccount,
      settings?.roundOffAccount,
      this.loyaltyExpenseAccount,
      ...(this.taxes ?? []).map((t) => t.account),
    ]);
    const accounts = [...full.keys()].filter(
      (account) =>
        !others.has(account) && !full.get(account)!.eq(netted.get(account)!)
    );
    if (!accounts.length) return undefined;

    const rows = (await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['account', 'debit', 'credit', 'reverts'],
        filters: {
          referenceType: this.schemaName,
          referenceName: this.name,
          account: ['in', accounts],
        },
      }
    )) as {
      account: string;
      debit: unknown;
      credit: unknown;
      reverts: unknown;
    }[];
    const posted = new Map<string, Money>();
    for (const { account, debit, credit, reverts } of rows) {
      if (reverts) continue;
      posted.set(
        account,
        (posted.get(account) ?? zero)
          .add(this.fyo.pesa(String(debit ?? 0)))
          .sub(this.fyo.pesa(String(credit ?? 0)))
      );
    }
    const are = (lines: Map<string, Money>) =>
      accounts.every((account) =>
        (posted.get(account) ?? zero).abs().eq(lines.get(account)!.abs())
      );
    const found = are(netted) ? 'spread' : are(full) ? 'old' : undefined;
    if (cacheKey) {
      if (postedLedgerWayCache.size >= 5000) postedLedgerWayCache.clear();
      postedLedgerWayCache.set(cacheKey, found ?? null);
    }
    return found;
  }

  /**
   * #167: this return's invoice and the returns submitted before it, when
   * this return completes the invoice (getReturnCompletion), as it did when
   * it was submitted (returnsBefore). Null otherwise, and for the limit's copy.
   */
  async completionContext(): Promise<{
    original: Invoice;
    earlier: Invoice[];
    completion: ReturnCompletion;
  } | null> {
    if (!this.isReturn || !this.returnAgainst || this._withoutCompletion)
      return null;
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    const earlier = await this.returnsBefore(original);
    const completion = await this.completionAsPosted(earlier);
    if (!completion) return null;
    return { original, earlier, completion };
  }

  /**
   * Issue 384: a posted return reads by the rule that it posted by. After one
   * that went by changed lines, a version up to 0.4.62 went by the return's own
   * lines, or by another remainder; its VAT belongs to those. So the rule since
   * then is only for a return whose stored rows are what that rule gives.
   */
  async completionAsPosted(
    earlier: Invoice[]
  ): Promise<ReturnCompletion | null> {
    const completion = await this.getReturnCompletion(earlier);
    if (!completion?.sinceMoved || !this.keepsStoredAmounts) return completion;
    const before = await this.getReturnCompletion(earlier, true);
    if (!this.isPostedAs(completion)) return before;
    // By nets, all of a discount is in the lines and nothing is left to round.
    // An earlier version could give the same rows and post a part of it, or of
    // a line above zero, on one of these accounts.
    return completion.stranded !== undefined &&
      (await this.postedBesideItsLines())
      ? before
      : completion;
  }

  /** Whether its ledger has a row for a discount or a round-off. */
  async postedBesideItsLines(): Promise<boolean> {
    const settings = this.fyo.singles.AccountingSettings;
    const lines = new Set((this.items ?? []).map((item) => item.account));
    const accounts = [
      this.discountAccount || settings?.discountAccount,
      settings?.roundOffAccount,
    ].filter((account) => account && !lines.has(account as string));
    if (!accounts.length || !this.name) return false;
    const rows = await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['name'],
        filters: {
          referenceType: this.schemaName,
          referenceName: this.name,
          account: ['in', accounts as string[]],
        },
        limit: 1,
      }
    );
    return rows.length > 0;
  }

  /** Whether its stored lines, tax rows and discount are those of `completion`. */
  isPostedAs(completion: ReturnCompletion): boolean {
    const zero = this.fyo.pesa(0);
    const items = this.items ?? [];
    const perRate = isVietnamCompany(this.fyo);
    const rows = new Map<string, Money>();
    const add = (account: string, rate: number, amount: Money) => {
      const key = taxRowKey(perRate, account, rate);
      rows.set(key, (rows.get(key) ?? zero).add(amount));
    };
    for (const { account, rate, amount } of completion.taxes)
      add(account, rate, amount);
    for (const tax of this.taxes ?? [])
      add(tax.account!, tax.rate ?? 0, (tax.amount ?? zero).neg());
    return (
      items.length === completion.lineAmounts.length &&
      items.every(
        (item, i) =>
          item.amount!.eq(completion.lineAmounts[i]) &&
          // Else it can be one amount off the whole return (after tax).
          (completion.stranded === undefined ||
            this.getDiscountAmount(item).abs().eq(completion.lineDiscounts[i]))
      ) &&
      [...rows.values()].every((left) => left.isZero()) &&
      // With points, what they took is worked out from the lines asked about.
      (this.redeemsPoints || postedDiscount(this).eq(completion.discount.abs()))
    );
  }

  /**
   * #167: the returns of `original` that stood before this one when it was
   * submitted, in the order they were submitted. Submitting writes a
   * document's ledger rows (afterSubmit) and cancelling writes their
   * reversals; no other stored field follows either (`created` is when the
   * draft was made, and names follow drafting: verifier v1, two drafts
   * submitted in the other order).
   * - A draft, or one being submitted (no rows yet), comes after every
   *   submitted return not cancelled, as it will post, so what it posts is
   *   what its draft and approval showed.
   * - A stored one comes after those posted before it and not cancelled
   *   before it: a return cancelled after it still stood when it posted
   *   (verifier v2, G). So a stored return reads as it posted, whatever
   *   came later.
   * - A stored one without ledger rows has no time to go by. It comes
   *   after those that have one, and with others like it by name. Each after
   *   the other, they would load each other without an end.
   */
  async returnsBefore(original: Invoice): Promise<Invoice[]> {
    if (this._asPosted) return this._asPosted;
    const rows = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name', 'cancelled'],
      filters: { returnAgainst: original.name!, submitted: true },
    })) as { name: string; cancelled: unknown }[];
    const others = rows.filter((r) => r.name !== this.name);
    if (!others.length) return await this.pendingTillReturnsBefore(original);
    const entries = (await this.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['referenceName', 'created', 'reverts'],
        filters: {
          referenceType: this.schemaName,
          referenceName: ['in', [this.name!, ...others.map((r) => r.name)]],
        },
      }
    )) as { referenceName: string; created: unknown; reverts: unknown }[];
    const posted = new Map<string, number>();
    const reversed = new Map<string, number>();
    for (const e of entries) {
      const at = new Date(e.created as string).getTime();
      const times = e.reverts ? reversed : posted;
      const was = times.get(e.referenceName);
      if (was === undefined || at < was) times.set(e.referenceName, at);
    }
    const mine = this.keepsStoredAmounts ? posted.get(this.name!) : undefined;
    const stood = others.filter((r) => {
      if (mine === undefined)
        return (
          !r.cancelled &&
          (!this.keepsStoredAmounts ||
            posted.has(r.name) ||
            r.name.localeCompare(this.name!, undefined, { numeric: true }) < 0)
        );
      const at = posted.get(r.name);
      const off = reversed.get(r.name);
      return at !== undefined && at < mine && (off === undefined || off > mine);
    });
    const when = (name: string) => posted.get(name) ?? Infinity;
    stood.sort(
      (a, b) =>
        when(a.name) - when(b.name) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    );
    const returns: Invoice[] = [];
    for (const { name } of stood) {
      returns.push(
        (await this.fyo.doc.getDoc(this.schemaName, name)) as Invoice
      );
    }
    // Issue 222: and a till return's session's earlier ones, as they post.
    returns.push(...(await this.pendingTillReturnsBefore(original)));
    return returns;
  }

  /**
   * #167: the reductions of a return that completes its invoice. Its tax
   * rows are what is left of the invoice's tax (getReturnCompletion), so
   * its base is what is left of the invoice's: each invoice line's base
   * less the bases the returns before it took, taken line by line as
   * getReturnCompletion takes the line amounts. Its own discount fields
   * are the invoice's terms (after tax) or what is left as one amount
   * (before tax), so a spread on them is not that base. Null when it
   * doesn't complete its invoice, or the invoice was posted the old way.
   */
  async completionTaxBase(): Promise<TaxBaseState | null> {
    const completion = await this.completionContext();
    if (!completion) return null;
    const { original, earlier } = completion;
    if ((await original.taxBaseWay()) === 'old') return null;

    const zero = this.fyo.pesa(0);
    const basesAsLines = async (doc: Invoice) => {
      // Each as it posted: the invoice, and each note before this one with
      // the notes that stood before it (returnsBefore: strictly earlier, so
      // this ends).
      const bases = await doc.postedBases();
      return invoiceLinesOf(doc).map((line, i) => ({
        ...line,
        amount: (bases[i] ?? zero).abs(),
      }));
    };

    // Worked out by nets (netsToReturn): there, also when it is 0.
    const byNets = completion.completion.stranded !== undefined;
    if (!byNets && (await this.postedByItsOwnRows())) return null;
    const state = newAllocation(await basesAsLines(original));
    for (const ret of earlier) {
      allocateReturnLines(state, await basesAsLines(ret));
    }
    const remainingQty = [...state.remaining];
    const remaining = [...state.remainingAmount];
    const { takes } = allocateReturnLines(state, returnLinesOf(this), true);
    let bases = takes.map((list) =>
      this.roundToMinorUnit(
        list.reduce(
          (sum, { line, quantity }) =>
            sum.add(
              quantity >= remainingQty[line]
                ? remaining[line]
                : remaining[line].mul(quantity).div(remainingQty[line])
            ),
          zero
        )
      )
    );
    const total = remaining.reduce((a, b) => a.add(b), zero);
    const residue = total.sub(bases.reduce((a, b) => a.add(b), zero));
    if (byNets) {
      const { lineAmounts, lineDiscounts } = completion.completion;
      // Of a return: below zero is what it gives back, above zero a charge.
      bases = lineAmounts.map((a, i) => a.neg().sub(lineDiscounts[i]));
    } else if (!residue.isZero() && bases.length) {
      const last = bases.map((a) => !a.isZero()).lastIndexOf(true);
      const at = last === -1 ? bases.length - 1 : last;
      bases = bases.map((a, i) => (i === at ? a.add(residue) : a));
    }

    // Issue 201: the points' part of it, before tax, on each line; and the
    // tax they carve, which is the sale's less the earlier returns'.
    let carveLoyalty = zero;
    let pointsExTax: Money[] = [];
    if (this.redeemsPoints && !this.pointsArePayment) {
      const value = await this.redeemedLoyaltyValue();
      let row = await original.postedPointsRow();
      for (const ret of earlier) row = row.sub(await ret.postedPointsRow());
      carveLoyalty = value.sub(row);
      const decimals = this.taxBaseDecimals;
      const rates: number[] = [];
      for (const item of this.items ?? [])
        rates.push(await this.lineTaxRate(item));
      const withTax = bases.map((base, i) =>
        BigInt(
          Math.round(Number(moneyUnits(base, decimals)) * (1 + rates[i] / 100))
        )
      );
      pointsExTax = largestRemainderSplit(
        moneyUnits(value, decimals),
        withTax
      ).map((units, i) =>
        unitsMoney(this.fyo, exclusivePart(units, rates[i]), decimals)
      );
    }

    // What comes off each line to leave that base (magnitudes): before
    // tax, beside the line's own discount (lineTaxBase takes that off).
    const afterTax = !!this.discountAfterTax;
    const lines = (this.items ?? []).map((item, i) => {
      // What it gives back: below zero, it charges.
      const charges = byNets && item.amount!.isPositive();
      const gives = charges ? item.amount!.neg() : item.amount!.abs();
      const before = afterTax
        ? gives
        : gives.sub(this.getDiscountAmount(item).abs());
      const points = pointsExTax[i] ?? zero;
      const off = before.sub(bases[i] ?? zero).sub(points);
      return {
        ...(charges ? { charges } : {}),
        beforeTaxShare: afterTax ? zero : off,
        afterTaxExTax: afterTax ? off : zero,
        loyaltyExTax: points,
      };
    });
    // The tax an after-tax discount carves (none before tax): the tax on
    // the full lines less the tax the note takes back, so its discount row
    // is what it posts (net + tax − grand).
    let carve = zero;
    if (afterTax) {
      const full = await this.roundedTaxOn(this.basesOf(this.zeroTaxBase()));
      const taken = completion.completion.taxes.reduce(
        (sum, tax) => sum.add(tax.amount),
        zero
      );
      carve = full.abs().sub(taken.abs()).sub(carveLoyalty);
    }
    return {
      way: 'spread',
      lines,
      carve: { discount: carve, loyalty: carveLoyalty },
    };
  }

  /**
   * Issue 133: whether it was posted by its own lines, though it ends its
   * invoice and what was left gives the same rows. Frappe Books never took the
   * rest: what rounding the notes before it left isn't in its taxable amount.
   * It didn't round either, which tells its notes here. One posted here can
   * have taken the rest, on an invoice from there.
   */
  async postedByItsOwnRows(): Promise<boolean> {
    if (!this.keepsStoredAmounts || this.redeemsPoints) return false;
    const rounded = [
      this.grandTotal,
      ...(this.taxes ?? []).map((tax) => tax.amount),
    ].every((amount) => !amount || amount.eq(this.roundToMinorUnit(amount)));
    return !rounded && !(await postedHere(this));
  }

  /**
   * #167: a submitted document's line bases as it posted them (the way its
   * stored rows tell; a return, with the returns that stood before it).
   * Kept per company file, document and `modified`: they don't change while
   * it stays as stored, and a completing note's every formula pass reads
   * those of each note before it. Not kept where the value of its points isn't
   * known (task ly1): they are read at today's.
   */
  get readsAsStored(): boolean {
    return (
      this.keepsStoredAmounts &&
      !!this.modified &&
      (!this.redeemsPoints || !!this.keptLoyaltyValue())
    );
  }

  async postedBases(): Promise<Money[]> {
    const key = this.storedStateKey();
    const hit = postedBasesCache.get(key);
    if (hit && hit.length === (this.items ?? []).length) return hit;
    const bases = this.basesOf(
      await this.computeTaxBase(await this.taxBaseWay())
    );
    if (this.readsAsStored) {
      if (postedBasesCache.size >= 5000) postedBasesCache.clear();
      postedBasesCache.set(key, bases);
    }
    return bases;
  }

  /**
   * #167 and its piece 2 (task tb1): what names this document as stored, for
   * the caches of what its stored totals tell: the company (its instance id, as
   * well as its file: every test company is ':memory:'), the document, and when
   * it was last written, to the millisecond (a Date's own string has whole
   * seconds only: two test companies' SINV-1001 written in the same second
   * shared an entry).
   */
  storedStateKey(): string {
    const modified = this.modified as Date | string | undefined;
    return [
      this.fyo.store.instanceId ?? '',
      this.fyo.db.dbPath ?? '',
      this.schemaName,
      this.name ?? '',
      modified instanceof Date
        ? modified.toISOString()
        : String(modified ?? ''),
    ].join('|');
  }

  /** Each line's tax base under `state` (as getTaxItems computes it). */
  basesOf(state: TaxBaseState): Money[] {
    return (this.items ?? []).map((item, i) =>
      this.lineTaxBase(item, state.lines[i])
    );
  }

  /** A line's tax base: its amount less its discount before tax, less
   * what `reduction` takes off (#122). */
  lineTaxBase(
    item: InvoiceItem,
    reduction: TaxBaseState['lines'][number] | undefined
  ): Money {
    let amount = item.amount!;

    if (this.isReturn && amount.isPositive() && !reduction?.charges) {
      amount = amount.neg();
    }

    if (!this.discountAfterTax) {
      let itemDiscountAmount = this.getDiscountAmount(item);

      if (this.isReturn && itemDiscountAmount.isNegative()) {
        itemDiscountAmount = itemDiscountAmount.abs();
      }

      if (this.isReturn) {
        amount = amount.add(itemDiscountAmount);
      } else {
        amount = amount.sub(itemDiscountAmount);
      }
    }

    if (reduction) {
      const off = reduction.beforeTaxShare
        .add(reduction.afterTaxExTax)
        .add(reduction.loyaltyExTax);
      amount = this.isReturn ? amount.add(off) : amount.sub(off);
    }
    return amount;
  }

  async getTaxItems(): Promise<InvoiceTaxItem[]> {
    const taxItems: InvoiceTaxItem[] = [];
    const state = await this.loadTaxBase();
    for (const [i, item] of (this.items ?? []).entries()) {
      if (!item.tax) {
        continue;
      }

      const tax = await this.getTax(item.tax);
      for (const details of (tax.details ?? []) as TaxDetail[]) {
        // #122: less the line's share of the invoice's discounts and points.
        const amount = this.lineTaxBase(item, state.lines[i]);

        // Pacioli (Spike 03 / WP1.3, finding 3): upstream pushed the tax item
        // only inside `if (!this.discountAfterTax)`, so an invoice with the
        // discount after tax had no tax at all. #122: with the discount after
        // tax, the tax-exclusive part of the discount comes off the line's
        // base (lineTaxBase), and the discount row posts the rest.
        const taxItem: InvoiceTaxItem = {
          details,
          exchangeRate: this.exchangeRate ?? 1,
          fullAmount: amount,
          taxAmount: amount.mul(details.rate / 100),
        };

        taxItems.push(taxItem);
      }
    }

    return taxItems;
  }

  /** Pacioli (Spike 04 r2): stated-VAT errors of the `taxes` formula. */
  _statedTaxErrors: StatedTaxError[] = [];

  async getTaxSummary(): Promise<TaxSummaryRow[]> {
    return (await this.computeTaxSummary()).rows;
  }

  /**
   * Pacioli (Spike 04 r2, lead decision 3): a Vietnam company's invoice has
   * one row per account and rate; a row may carry the VAT stated on the
   * e-invoice (`statedAmount`) and its foreign basis, posted exactly when
   * within bounds (models/baseModels/Invoice/vietnamInvoice.ts). Returns the
   * rows and the stated-VAT problems (keyed by row); only the `taxes`
   * formula records them for validate.
   *
   * Task gst1 (Refs #175): outside Vietnam a row is one per account, so
   * when its lines are at different rates (India's GST-5 and GST-18 both on
   * CGST and SGST) the row's `rate` is the first line's, not theirs. It is
   * left so: it is in the posting content approvals sign (lead, gst1 Q1).
   * A reader that shows a rate takes it from the lines
   * (agent-tools/taxRowRates.ts), never from this field.
   */
  async computeTaxSummary(): Promise<{
    rows: TaxSummaryRow[];
    errors: StatedTaxError[];
  }> {
    const perRate = isVietnamCompany(this.fyo);
    const taxes: Record<
      string,
      {
        account: string;
        rate: number;
        amount: Money;
        net: Money;
        lines: number;
      }
    > = {};

    for (const { details, taxAmount, fullAmount } of await this.getTaxItems()) {
      const account = details.account;
      const key = taxRowKey(perRate, account, details.rate);

      taxes[key] ??= {
        account,
        rate: details.rate,
        amount: this.fyo.pesa(0),
        net: this.fyo.pesa(0),
        lines: 0,
      };

      taxes[key].amount = taxes[key].amount.add(taxAmount);
      taxes[key].net = taxes[key].net.add(fullAmount);
      taxes[key].lines += 1;
    }

    const stated = statedTaxAmounts(this.fyo, this.taxes, perRate);
    const errors: StatedTaxError[] = [];
    const decimals = this.minorUnitDecimals ?? 2;

    // The basis as given stays on the row, so every pass (and validate)
    // still sees it, even when it is refused.
    const basisFields = (row: StatedTaxRow | undefined) =>
      row?.basisFields ?? {};
    const taxArr: TaxSummaryRow[] = [];
    let idx = 0;
    for (const key in taxes) {
      const { account, rate, lines, net } = taxes[key];
      let amount = this.roundToMinorUnit(taxes[key].amount);
      const given = stated.get(key);
      stated.delete(key);
      const where = `${account} at ${rate}%`;
      const errorCount = errors.length;
      const wholeDecimals = this.minorUnitDecimals;
      if (given?.duplicates?.length) {
        errors.push({
          code: 'STATED_VAT_DUPLICATE_ROW',
          message:
            `${where}: ${given.duplicates.length + 1} tax rows are given; ` +
            `give one per account and rate`,
        });
      } else if (
        given?.stated &&
        wholeDecimals !== undefined &&
        !isWholeMinorUnits(given.stated, wholeDecimals)
      ) {
        // core-verify s04r2 R1: a receivable of x.5 đồng can never be paid.
        errors.push({
          code: 'STATED_VAT_NOT_WHOLE_UNITS',
          message:
            `${where}: stated ${given.stated.round(wholeDecimals + 2)} is ` +
            `not a whole number of minor units (${wholeDecimals} decimals)`,
        });
      } else if (given?.basisError) {
        errors.push({
          code: 'STATED_VAT_BASIS_INVALID',
          message: `${where}: ${given.basisError}`,
        });
      } else if (given?.basis && !given.stated) {
        errors.push({
          code: 'STATED_VAT_BASIS_INVALID',
          message: `${where}: a foreign basis is given without a statedAmount`,
        });
      } else if (given?.stated && given.basis) {
        const applied = applyForeignBasis(this.fyo, {
          net,
          computed: amount,
          stated: given.stated,
          rate,
          basis: given.basis,
          decimals,
        });
        errors.push(
          ...applied.errors.map((e) => ({
            code: e.code,
            message: `${where}: ${e.message}`,
          }))
        );
        amount = applied.amount;
      } else if (given?.stated) {
        const applied = applyStatedAmount(
          this.fyo,
          amount,
          given.stated,
          lines,
          decimals,
          rate
        );
        if (applied.error) {
          errors.push({
            code: 'STATED_VAT_OUT_OF_BOUNDS',
            message: `${where}: ${applied.error}`,
          });
        }

        amount = applied.amount;
      }

      for (const error of errors.slice(errorCount)) {
        error.key = key;
      }

      const statedAmount = given?.stated;
      if (amount.isZero() && !given) {
        continue;
      }

      taxArr.push({
        account,
        rate,
        amount,
        ...(statedAmount ? { statedAmount } : {}),
        ...basisFields(given),
        idx,
      });
      idx += 1;

      // Duplicates stay (amount 0) so that every pass still refuses them.
      for (const dup of given?.duplicates ?? []) {
        taxArr.push({
          account,
          rate,
          amount: this.fyo.pesa(0),
          ...(dup.stated ? { statedAmount: dup.stated } : {}),
          ...basisFields(dup),
          idx,
        });
        idx += 1;
      }
    }

    // An unmatched stated row stays (amount 0) so that every formula pass,
    // and validate, still sees it; the invoice is refused until it goes.
    for (const [key, row] of stated) {
      const { account, rate, stated: statedAmount } = row;
      errors.push({
        key,
        code: 'STATED_VAT_NO_ROW',
        message:
          `${account} at ${rate}%: a VAT amount is stated, but no line of ` +
          `the invoice is taxed to that account at that rate`,
      });
      taxArr.push({
        account,
        rate,
        amount: this.fyo.pesa(0),
        ...(statedAmount ? { statedAmount } : {}),
        ...basisFields(row),
        idx,
      });
      idx += 1;
      for (const dup of row.duplicates ?? []) {
        taxArr.push({
          account,
          rate,
          amount: this.fyo.pesa(0),
          ...(dup.stated ? { statedAmount: dup.stated } : {}),
          ...basisFields(dup),
          idx,
        });
        idx += 1;
      }
    }

    return { rows: taxArr, errors };
  }

  /**
   * Pacioli (Spike 04 r2 addendum): a return that completes its invoice
   * takes back exactly the remaining tax (getReturnCompletion). A stated
   * VAT on it, and its basis, stay on the row (hashed, on the VAT list), and
   * the stated amount must be that remainder exactly; the per-line and
   * foreign-basis bounds do not apply. An invalid basis is still refused.
   */
  completedTaxSummary(
    completed: TaxSummaryRow[],
    { rows, errors }: { rows: TaxSummaryRow[]; errors: StatedTaxError[] }
  ): { rows: TaxSummaryRow[]; errors: StatedTaxError[] } {
    const perRate = isVietnamCompany(this.fyo);
    const keyOf = (r: TaxSummaryRow) => taxRowKey(perRate, r.account, r.rate);
    const keys = new Set(completed.map(keyOf));
    const given = new Map<string, TaxSummaryRow>();
    const extra: TaxSummaryRow[] = [];
    for (const r of rows) {
      if (!(r.statedAmount || r.foreignCurrency || r.foreignNet)) {
        continue;
      }

      if (given.has(keyOf(r))) {
        extra.push(r);
      } else {
        given.set(keyOf(r), r);
      }
    }

    // Problems with what was given still stand; the bounds do not apply.
    const standing = [
      'STATED_VAT_BASIS_INVALID',
      'STATED_VAT_NOT_WHOLE_UNITS',
      'STATED_VAT_DUPLICATE_ROW',
    ];
    const kept = errors.filter(
      (e) => !e.key || !keys.has(e.key) || standing.includes(e.code)
    );
    const decimals = this.minorUnitDecimals ?? 2;

    const out = completed.map((row) => {
      const g = given.get(keyOf(row));
      given.delete(keyOf(row));
      if (!g) {
        return row;
      }

      if (g.statedAmount && !g.statedAmount.abs().eq(row.amount.abs())) {
        kept.push({
          key: keyOf(row),
          code: 'STATED_VAT_OUT_OF_BOUNDS',
          message:
            `${row.account} at ${row.rate}%: this return completes ` +
            `${String(this.returnAgainst)}, so it takes back exactly the ` +
            `remaining ${row.amount.abs().round(decimals)}; stated ` +
            `${g.statedAmount.abs().round(decimals)}`,
        });
      }

      const { statedAmount, foreignNet, foreignCurrency, foreignExchangeRate } =
        g;
      return {
        ...row,
        ...(statedAmount ? { statedAmount } : {}),
        ...(foreignNet !== undefined ? { foreignNet } : {}),
        ...(foreignCurrency !== undefined ? { foreignCurrency } : {}),
        ...(foreignExchangeRate !== undefined ? { foreignExchangeRate } : {}),
      };
    });

    // A stated row the return does not take back: refused, and kept so that
    // every pass sees it.
    let idx = out.length;
    for (const [key, g] of given) {
      if (!kept.some((e) => e.key === key)) {
        kept.push({
          key,
          code: 'STATED_VAT_NO_ROW',
          message:
            `${g.account} at ${g.rate}%: a VAT amount is stated, but this ` +
            `return takes back no tax on that account at that rate`,
        });
      }

      out.push({ ...g, amount: this.fyo.pesa(0), idx: idx++ });
    }

    for (const r of extra) {
      out.push({ ...r, amount: this.fyo.pesa(0), idx: idx++ });
    }

    return { rows: out, errors: kept };
  }

  /**
   * Pacioli (Spike 04 r2, lead decision 4): the amount each line posts to
   * its account, and the discount left for `discountAccount`. For a Vietnam
   * company a line discount before tax reduces the line's amount; elsewhere
   * (and for discounts after tax) lines post their full amount and every
   * discount goes to the discount account, as upstream. Signed like the
   * document's own amounts (a return's are negative).
   */
  getPostedLineAmounts(): { lines: Money[]; discount: Money } {
    const items = this.items ?? [];
    // #122: the tax an after-tax discount carves out of itself is posted on
    // the tax rows, so the discount row posts the rest (taxBase.ts). Zero on
    // the old way. Load the state first (loadTaxBase).
    const state = this.taxBaseState;
    const total = this.getCarvedTotalDiscount();
    if (
      !isVietnamCompany(this.fyo) ||
      !this.enableDiscounting ||
      this.discountAfterTax
    ) {
      return { lines: items.map((item) => item.amount!), discount: total };
    }

    // #122 (lead L-2): a Vietnam company nets each line's share of the
    // invoice-level discount into the line too, as its own discount.
    let netted = this.fyo.pesa(0);
    const lines = items.map((item, i) => {
      const amount = item.amount!;
      let discount = this.getDiscountAmount(item).abs();
      if (!state.linesInFull)
        discount = discount.add(state.lines[i].beforeTaxShare.abs());
      netted = netted.add(discount);
      return amount.isNegative() ? amount.add(discount) : amount.sub(discount);
    });

    return {
      lines,
      discount: total.isNegative() ? total.add(netted) : total.sub(netted),
    };
  }

  async getTotalTax() {
    const taxArr = await this.getTaxSummary();
    return taxArr
      .map(({ amount }) => amount)
      .reduce((a, b) => a.add(b), this.fyo.pesa(0));
  }

  async getTax(tax: string) {
    if (!this._taxes[tax]) {
      this._taxes[tax] = await this.fyo.doc.getDoc('Tax', tax);
    }

    return this._taxes[tax];
  }

  /**
   * Pacioli (Spike 03 / WP1.1): the amount a return posts for `amount`.
   *
   * A return (credit note, debit note) carries negative quantities, so its
   * line, tax, discount and grand totals are negative. Its posting already
   * uses the reversed direction (e.g. a sales return credits Debtors), so it
   * must post the magnitudes. Upstream posted the negative amounts in the
   * reversed direction, which, read signed, repeats the original posting.
   *
   * A return entered with positive quantities (possible through the form;
   * upstream's own tests do it) already posts magnitudes, so only a return
   * whose net total is negative is negated. Rows that come out negative
   * either way (e.g. a negative-rate tax) are moved to the other side by
   * LedgerPosting.moveNegativesToOtherSide. Other invoices are unchanged.
   */
  returnMagnitude(amount: Money): Money {
    if (!this.isReturn || !this.netTotal?.isNegative()) {
      return amount;
    }

    return amount.neg();
  }

  /**
   * #122: every discount, less the tax the after-tax ones carve out of
   * themselves (taxBase.ts; zero on the old way): what the discount rows
   * post. Signed as getTotalDiscount.
   */
  getCarvedTotalDiscount(): Money {
    if (this.isReturn && this.discountAfterTax) {
      // Stored totals are authoritative, including a completion's rounding
      // residue. Draft completions already carry the net-of-tax remainder.
      // Task w1216 (ld1 follow-up 1): signed, as posted. A note completing
      // a sale whose earlier note took more discount than its share has a
      // remainder the other way round (it debits it back); the magnitude
      // read it as a credit, and Rounded Off took twice the difference.
      if (this.keepsStoredAmounts) {
        // Issue 201: net + tax - total holds the points' row too.
        const kept = this.keptLoyaltyValue();
        const signed = postedDiscountSigned(this);
        return kept
          ? signed.add(kept.sub(this.taxBaseState.carve.loyalty))
          : signed;
      }
      if (this._afterTaxCompletionDiscount)
        return this._afterTaxCompletionDiscount.neg();
    }
    const total = this.getTotalDiscount();
    const carve = this.taxBaseState.carve.discount;
    return total.isNegative() ? total.add(carve) : total.sub(carve);
  }

  /**
   * #122: the redeemed points' value less the tax they carve out of
   * themselves: what the loyalty row posts, and what a receipt shows beside
   * the tax, so its parts add up. Call loadTaxBase() first.
   * The tax is signed: what the last return is left with can be a cent or two
   * the other way round, where the returns before it rounded up.
   */
  async getPostedLoyaltyValue(): Promise<Money> {
    const value = await this.redeemedLoyaltyValue();
    return value.isZero() ? value : value.sub(this.taxBaseState.carve.loyalty);
  }

  getTotalDiscount() {
    // #158 (lead's call): a stored after-tax return posted the old way
    // (before #122) reads the discount it posted, from its stored totals,
    // as getCarvedTotalDiscount does: one posted before #158 that mixed an
    // amount and a % discount netted them, and the GST F5, the listings
    // and the tax invoice read this figure for old-way documents only. So
    // they read what the ledger holds. The old way carves no tax, so the
    // stored discount is the whole of it. A note posted since #122 is
    // computed as before; its readers take getCarvedTotalDiscount.
    const loaded = this._taxBase;
    if (
      this.isReturn &&
      this.discountAfterTax &&
      this.keepsStoredAmounts &&
      loaded?.way === 'old' &&
      loaded.lines.length === (this.items ?? []).length
    ) {
      return postedDiscount(this).neg();
    }

    if (!this.enableDiscounting) {
      return this.fyo.pesa(0);
    }

    if (
      this.isReturn &&
      this.discountAfterTax &&
      this._afterTaxCompletionDiscount
    ) {
      return this._afterTaxCompletionDiscount.neg();
    }
    const itemDiscountAmount = this.getItemDiscountAmount();
    const invoiceDiscountAmount = this.getInvoiceDiscountAmount();

    if (this.isReturn) {
      // Pacioli (Spike 03 / WP1.3, with finding 6): on a return the item
      // discount comes out positive (before tax) and the invoice discount
      // negative, so upstream's signed sum cancelled them (item 20 + invoice
      // −18 → −2). Both are discounts of the return: their magnitudes add.
      return itemDiscountAmount.abs().add(invoiceDiscountAmount.abs()).neg();
    }

    return itemDiscountAmount.add(invoiceDiscountAmount);
  }

  getGrandTotal() {
    // #122: the discount row posts what its carved tax leaves (taxBase.ts);
    // the amount payable is unchanged.
    const totalDiscount = this.getCarvedTotalDiscount();

    if (!this.taxes!.length) {
      if (this.redeemLoyaltyPoints) {
        return this.getLPAddedBaseGrandTotal();
      }
      return (this.netTotal as Money).sub(totalDiscount);
    }

    // Pacioli (Spike 03 / WP1.1): grand = net + Σ tax rows − discount, signed.
    // Upstream added the magnitudes of a return's tax rows, so a return with a
    // negative-rate tax row came out larger than the invoice it returns.
    // Unchanged for invoices and for returns whose tax rows are all <= 0.
    const netTotal = this.netTotal as Money;
    const grandTotal = ((this.taxes ?? []) as Doc[])
      .map((doc) => doc.amount as Money)
      .reduce((a, b) => a.add(b), this.isReturn ? netTotal : netTotal.abs())
      .sub(totalDiscount);

    if (this.redeemLoyaltyPoints) {
      return this.getLPAddedBaseGrandTotal();
    }
    return grandTotal;
  }

  getInvoiceDiscountAmount() {
    if (!this.enableDiscounting) {
      return this.fyo.pesa(0);
    }

    if (this.setDiscountAmount) {
      return this.roundToMinorUnit(this.discountAmount ?? this.fyo.pesa(0));
    }

    return this.percentOfLines(this.discountPercent ?? 0);
  }

  /** A percentage of what its lines come to after their own discounts. */
  percentOfLines(percent: number): Money {
    let totalItemAmounts = this.fyo.pesa(0);
    for (const item of this.items ?? []) {
      if (this.discountAfterTax) {
        totalItemAmounts = totalItemAmounts.add(item.itemTaxedTotal!);
      } else {
        totalItemAmounts = totalItemAmounts.add(item.itemDiscountedTotal!);
      }
    }

    return this.roundToMinorUnit(totalItemAmounts.percent(percent));
  }
  getDiscountAmount(item: InvoiceItem) {
    if (!this.enableDiscounting) {
      return this.fyo.pesa(0);
    }

    if (!this?.items?.length) {
      return this.fyo.pesa(0);
    }

    let discountAmount = this.fyo.pesa(0);
    if (item.setItemDiscountAmount) {
      discountAmount = discountAmount.add(
        (item.itemDiscountAmount ?? this.fyo.pesa(0)).mul(
          item.quantity as number
        )
      );
    } else if (!this.discountAfterTax) {
      if (this.isReturn) {
        discountAmount = discountAmount.add(
          (item.amount ?? this.fyo.pesa(0)).mul(
            -Math.abs(item.itemDiscountPercent as number) / 100
          )
        );
      } else {
        discountAmount = discountAmount.add(
          (item.amount ?? this.fyo.pesa(0)).mul(
            (item.itemDiscountPercent ?? 0) / 100
          )
        );
      }
    } else if (this.discountAfterTax) {
      if (this.isReturn) {
        discountAmount = discountAmount.add(
          (item.itemTaxedTotal ?? this.fyo.pesa(0)).mul(
            -Math.abs(item.itemDiscountPercent as number) / 100
          )
        );
      } else {
        discountAmount = discountAmount.add(
          (item.itemTaxedTotal ?? this.fyo.pesa(0)).mul(
            (item.itemDiscountPercent ?? 0) / 100
          )
        );
      }
    }

    discountAmount = this.roundToMinorUnit(discountAmount);
    if (this.isReturn) {
      return discountAmount.neg();
    }

    return discountAmount;
  }
  getItemDiscountAmount() {
    if (!this.enableDiscounting) {
      return this.fyo.pesa(0);
    }

    if (!this?.items?.length) {
      return this.fyo.pesa(0);
    }

    // Pacioli: each item's discount is rounded to the minor unit (WP1.1).
    let discountAmount = this.fyo.pesa(0);
    const add = (amount: Money) => {
      discountAmount = discountAmount.add(this.roundToMinorUnit(amount));
    };
    for (const item of this.items) {
      if (item.setItemDiscountAmount) {
        add(
          (item.itemDiscountAmount ?? this.fyo.pesa(0)).mul(
            item.quantity as number
          )
        );
      } else if (!this.discountAfterTax) {
        if (this.isReturn) {
          add(
            (item.amount ?? this.fyo.pesa(0)).mul(
              Math.abs(item.itemDiscountPercent as number) / 100
            )
          );
        } else {
          add(
            (item.amount ?? this.fyo.pesa(0)).mul(
              (item.itemDiscountPercent ?? 0) / 100
            )
          );
        }
      } else if (this.discountAfterTax) {
        if (this.isReturn) {
          // #158: signed as the amount and before-tax branches (the line's
          // taxed total carries the return's sign), so a note mixing an
          // amount and a % discount adds them; with −|%| the two netted
          // (−10 + 11) and the note over-credited.
          add(
            (item.itemTaxedTotal ?? this.fyo.pesa(0)).mul(
              Math.abs(item.itemDiscountPercent as number) / 100
            )
          );
        } else {
          add(
            (item.itemTaxedTotal ?? this.fyo.pesa(0)).mul(
              (item.itemDiscountPercent ?? 0) / 100
            )
          );
        }
      }
    }

    if (this.isReturn) {
      return discountAmount.neg();
    }

    return discountAmount;
  }
  async getTotalTaxRate(row: InvoiceItem): Promise<number> {
    if (!this.taxes!.length) {
      return 0;
    }

    const details =
      ((await this.fyo.getValue(
        'Tax',
        row.tax as string,
        'details'
      )) as Doc[]) ?? [];
    return details.reduce((acc, doc) => {
      return (doc.rate as number) + acc;
    }, 0);
  }

  async getItemsDiscountedTotal(row: InvoiceItem) {
    const totalTaxRate = await this.getTotalTaxRate(row);
    const rate = row.rate ?? this.fyo.pesa(0);
    const quantity = row.quantity ?? 1;
    const itemDiscountAmount = row.itemDiscountAmount ?? this.fyo.pesa(0);
    const itemDiscountPercent = row.itemDiscountPercent ?? 0;

    if (row.setItemDiscountAmount && row.itemDiscountAmount?.isZero()) {
      return rate.mul(quantity);
    }

    if (!row.setItemDiscountAmount && row.itemDiscountPercent === 0) {
      return rate.mul(quantity);
    }

    // Pacioli (task rd2, #133): the discount amount is per unit, as the
    // line's own formula (InvoiceItem.itemDiscountedTotal) and posting
    // take it; upstream took it once off the line here.
    if (!this.discountAfterTax) {
      const amount = rate.mul(quantity);
      if (row.setItemDiscountAmount) {
        return amount.sub(itemDiscountAmount.mul(quantity));
      }

      return amount.mul(1 - itemDiscountPercent / 100);
    }

    const taxedTotal = rate.mul(quantity).mul(1 + totalTaxRate / 100);
    if (row.setItemDiscountAmount) {
      return taxedTotal.sub(itemDiscountAmount.mul(quantity));
    }

    return taxedTotal.mul(1 - itemDiscountPercent / 100);
  }

  /**
   * Pacioli (Spike 03 / WP1.3, finding 2): the quantity of each line of this
   * invoice that is not returned yet. The lines of submitted, uncancelled
   * returns are taken off the lines with the same item, rate, cost centre
   * and project first, then the same item and rate, then any line with the
   * same item, in line order (allocateReturnLines). `docItems` without a
   * cost centre or project are lines without them (#42, lead r70).
   */
  async getReturnableQuantities(docItems: DocValueMap[]): Promise<number[]> {
    const lines = docItems.map((d) => ({
      item: d.item as string,
      rate: (d.rate as Money | undefined) ?? this.fyo.pesa(0),
      quantity: Math.abs((d.quantity as number) ?? 0),
      amount: (d.amount as Money | undefined) ?? this.fyo.pesa(0),
      costCenter: dimensionOf(d.costCenter),
      project: dimensionOf(d.project),
      tax: dimensionOf(d.tax),
      discount: lineDiscountOf(d),
      batch: dimensionOf(d.batch),
      // Issue 386: as getReturnableByLine: a return that took the rest of a
      // line's discount is that line's, not another's of the same item.
      unit: this.minorUnit,
    }));
    const state = newAllocation(lines);
    for (const ret of await this.getSubmittedReturns()) {
      allocateReturnLines(state, returnLinesOf(ret));
    }

    // Issue 456: a line sent back in parts leaves nothing of itself.
    return state.remaining.map((left) => (left > NOTHING_LEFT ? left : 0));
  }

  /**
   * #42 (lead core-task r70): what is still returnable on each line of this
   * (posted) invoice, for a tool that drafts a note: after its submitted,
   * uncancelled returns and, with `includeDrafts`, its uncancelled drafts
   * too; `exclude` (a note's name) is left out of both. The same allocation
   * as the core's own checks (allocateReturnLines), so a tool keeps no copy
   * of it.
   */
  async getReturnableByLine(
    opts: { includeDrafts?: boolean; exclude?: string } = {}
  ): Promise<number[]> {
    const state = newAllocation(invoiceLinesOf(this));
    for (const ret of await this.getSubmittedReturns(opts.exclude)) {
      allocateReturnLines(state, returnLinesOf(ret));
    }
    if (opts.includeDrafts && this.name) {
      const drafts = (await this.fyo.db.getAllRaw(this.schemaName, {
        fields: ['name'],
        filters: {
          returnAgainst: this.name,
          submitted: false,
          cancelled: false,
        },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[];
      for (const { name } of drafts) {
        if (name === opts.exclude) {
          continue;
        }
        const draft = (await this.fyo.doc.getDoc(
          this.schemaName,
          name
        )) as Invoice;
        allocateReturnLines(state, returnLinesOf(draft));
      }
    }

    return state.remaining;
  }

  /**
   * Submitted, uncancelled returns of this invoice, except `except`.
   *
   * Issue 222: given as the return itself, a till return not posted yet, the
   * earlier returns of this invoice that its session holds come after those:
   * they post before it (pendingTillReturnsBefore), so it is worked out, paid
   * back and approved as it will post.
   */
  async getSubmittedReturns(except?: string | Invoice): Promise<Invoice[]> {
    const skip = typeof except === 'string' ? except : except?.name;
    const returns: Invoice[] = [];
    for (const name of await this.submittedReturnNames(skip)) {
      returns.push(
        (await this.fyo.doc.getDoc(this.schemaName, name)) as Invoice
      );
    }

    if (except && typeof except !== 'string') {
      returns.push(...(await except.pendingTillReturnsBefore(this)));
    }
    return returns;
  }

  /** The names of its submitted returns; none of them is loaded. */
  async submittedReturnNames(except?: string): Promise<string[]> {
    const rows = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: this.name!, submitted: true, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    return rows.map(({ name }) => name).filter((name) => name !== except);
  }

  /**
   * Issue 222: a return can't post while a till session holds a return of the
   * same sale that isn't posted: the till has paid that one back already, at
   * what it works out to after the posted returns and those of its own
   * session. Posted first, this one would change that figure, and the session
   * would no longer post as approved. Returns of its own session post in its
   * batch's order (pendingTillReturnsBefore). Of another session, only one
   * recorded before this one stops it, so the earliest always posts. A draft
   * outside a till never stops a till's return: it paid nothing back.
   */
  async validateNoTillReturnWaiting() {
    if (
      !this.isReturn ||
      !this.returnAgainst ||
      this.schemaName !== ModelNameEnum.SalesInvoice
    )
      return;
    const rows = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name', 'tillSession', 'created'],
      filters: {
        returnAgainst: this.returnAgainst,
        submitted: false,
        cancelled: false,
      },
      orderBy: 'created',
      order: 'asc',
    })) as { name: string; tillSession?: string | null; created: unknown }[];
    const mine = this.created
      ? new Date(this.created as string | Date).getTime()
      : Infinity;
    const waiting = rows.find(
      (r) =>
        r.name !== this.name &&
        !!r.tillSession &&
        r.tillSession !== this.tillSession &&
        (!this.tillSession || new Date(r.created as string).getTime() < mine)
    );
    if (!waiting) return;
    throw new ValidationError(
      this.fyo.t`${
        this.returnAgainst
      } has a return waiting in till session ${String(waiting.tillSession)}, ${
        waiting.name
      }, which the till has already paid back. Post that session first, or discard ${
        waiting.name
      } there, then post this return: posted first, this one would change what ${
        waiting.name
      } gives back. If it then gives back another figure, that session's page says what to do.`
    );
  }

  /**
   * Issue 222: a till return not posted yet, of `original`: the returns of
   * `original`, not posted either, that post before it.
   * - Of another till session, those recorded before it (by `created`): it
   *   can't post while one waits (validateNoTillReturnWaiting), so they post
   *   first. Paid back without them, a return at a second till was always
   *   refused at its close as changed (S3-3).
   * - Of its own session, those its batch posts before it. The batch posts a
   *   session's returns by name (agent-tools/batches.ts, the till's posting
   *   order), so those named before it; all of them while it has no name
   *   yet. Two returns of one sale in one session were worked out and paid
   *   as if the first weren't there, and then posted after it: the second
   *   took what was left, and no longer posted as approved.
   * Another session's first, as they post. A draft outside a till is never
   * counted: it paid nothing back, and posts only once the till's have.
   * Issues 273, 288: for one a batch previews, those the batch posts before it.
   * Empty for any other document.
   */
  async pendingTillReturnsBefore(original: Invoice): Promise<Invoice[]> {
    if (!this.isReturn || this.submitted) return [];
    if (!this.tillSession) return await this.plannedReturnsBefore();
    const out: Invoice[] = [];
    for (const name of await this.tillReturnNamesBefore(original)) {
      out.push((await this.fyo.doc.getDoc(this.schemaName, name)) as Invoice);
    }
    return out;
  }

  /** The names of those that a till holds; none of them is loaded. */
  async tillReturnNamesBefore(original: Invoice): Promise<string[]> {
    const rows = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name', 'tillSession', 'created'],
      filters: {
        returnAgainst: original.name!,
        submitted: false,
        cancelled: false,
      },
      orderBy: 'created',
      order: 'asc',
    })) as { name: string; tillSession?: string | null; created: unknown }[];
    const session = String(this.tillSession);
    const mine = this.created
      ? new Date(this.created as string | Date).getTime()
      : Infinity;
    const others = rows
      .filter(
        (r) =>
          !!r.tillSession &&
          r.tillSession !== session &&
          new Date(r.created as string).getTime() < mine
      )
      .map((r) => r.name);
    const own = rows
      .filter((r) => r.tillSession === session)
      .map((r) => r.name)
      .filter(
        (n) =>
          !this.inserted ||
          (n !== this.name &&
            n.localeCompare(this.name!, undefined, { numeric: true }) < 0)
      )
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return [...others, ...own];
  }

  /**
   * Issues 273, 288: this invoice's returns that a batch posts before this
   * one, for a preview of what it will post (agent-tools/batches.ts). Set on the
   * batch's own instance only, which is never cached: no save, and no return
   * outside the batch, sees drafts that haven't posted.
   */
  _plannedBefore?: Invoice[];

  /** Those of them still drafts: one posted since is read as posted. */
  async plannedReturnsBefore(): Promise<Invoice[]> {
    if (!this._plannedBefore?.length) return [];
    const drafts = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: this.returnAgainst!, submitted: false },
    })) as { name: string }[];
    return this._plannedBefore.filter(
      (r) => r.name !== this.name && drafts.some((d) => d.name === r.name)
    );
  }

  /**
   * Pacioli (Spike 03, lead decision 3): a return may not return more of an
   * invoice line than is still unreturned (after the submitted, uncancelled
   * returns). Checked in validate when the return becomes submitted, so it
   * holds for every path that submits.
   */
  async validateReturnQuantities() {
    if (!this.isReturn || !this.returnAgainst) {
      return;
    }

    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    const state = newAllocation(invoiceLinesOf(original));
    for (const ret of await original.getSubmittedReturns(this)) {
      allocateReturnLines(state, returnLinesOf(ret));
    }

    const mine = returnLinesOf(this);
    const before = [...state.remaining];
    const { leftover } = allocateReturnLines(state, mine, true);
    const over = mine
      .map((line, j) => ({ line, left: leftover[j] }))
      .filter(({ left }) => left > 1e-9);
    if (!over.length) {
      return;
    }

    const unreturned = (line: AllocLine) =>
      before
        .filter(
          (_, i) =>
            state.lines[i].item === line.item &&
            state.lines[i].rate.eq(line.rate) &&
            state.lines[i].costCenter === line.costCenter &&
            state.lines[i].project === line.project
        )
        .reduce((a, b) => a + b, 0);
    // #42 (lead r70): where the item carries a cost centre or project, on
    // this return or its invoice, the line is named with them too (a line
    // without them as such); otherwise as before, by item and rate.
    const withDimensions = (line: AllocLine) =>
      [line, ...state.lines.filter((l) => l.item === line.item)].some(
        (l) => l.costCenter || l.project
      );
    const onLine = (line: AllocLine) => {
      const base = `${line.item} ${line.quantity} at ${line.rate.round(2)}`;
      if (!withDimensions(line)) {
        return `${base} (unreturned at that rate: ${unreturned(line)})`;
      }
      return `${base}, ${
        line.costCenter ? `cost centre ${line.costCenter}` : 'no cost centre'
      }, ${
        line.project ? `project ${line.project}` : 'no project'
      } (unreturned on such a line: ${unreturned(line)})`;
    };
    throw new ValidationError(
      t`${
        this.name ?? 'This return'
      } returns more than is still unreturned on ${this.returnAgainst}: ${over
        .map(({ line }) => onLine(line))
        .join('; ')}.`
    );
  }

  /**
   * Pacioli (Spike 03, lead decision 2): when this return takes everything
   * still unreturned on its invoice, its amounts are the invoice's remaining
   * amounts, not recomputed and rounded again: each line amount is the
   * invoice line's amount less what earlier returns took of it, each tax
   * row the invoice's tax less the earlier returns' tax on that account, and
   * the total discount the invoice's less the earlier returns' (each as
   * posted: net + Σ tax − grand). Not applied to a legacy invoice whose
   * amounts are not whole minor units (submitted before Spike 02 rounding). Invoice and
   * returns then net to exactly 0 on the party, income, tax and discount
   * accounts. `null` when this is not such a return.
   *
   * An earlier return line that took from two invoice lines (same item at
   * two rates) is split between them by quantity; the completing lines are
   * then rounded and any residue is put on the last line.
   */
  async getReturnCompletion(
    /** #167: the returns before this one (a stored return's reading). */
    before?: Invoice[],
    /** Issue 384: as a version up to 0.4.62 worked it out. */
    asUntil0462 = false
  ): Promise<ReturnCompletion | null> {
    if (
      !this.isReturn ||
      !this.returnAgainst ||
      !this.items?.length ||
      this._withoutCompletion
    ) {
      return null;
    }

    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    if (!original.submitted || original.cancelled) {
      return null;
    }

    const earlier = before ?? (await original.getSubmittedReturns(this));
    // Once it is loaded, the sale's returns as they stand now, as ever.
    const asPosted: AsPosted =
      before && this._whileLoading ? [...before, this] : undefined;
    // An invoice submitted before minor-unit rounding (Spike 02), or a return
    // of it, can hold amounts a new document cannot. What is left is taken to
    // its last fraction then too, so that nothing stays open (issue 133).
    const decimals = this.minorUnitDecimals;
    const unrounded =
      decimals !== undefined &&
      ![original, ...earlier]
        .flatMap((doc) => [
          doc.netTotal,
          doc.grandTotal,
          ...(doc.taxes ?? []).map((tax) => tax.amount),
        ])
        .every((amount) =>
          isWholeMinorUnits(amount ?? this.fyo.pesa(0), decimals)
        );
    // Only quantities first: most returns leave something, and read no more.
    const units = newAllocation(invoiceLinesOf(original));
    for (const ret of earlier) allocateReturnLines(units, returnLinesOf(ret));
    const { leftover } = allocateReturnLines(units, returnLinesOf(this), true);
    if (
      leftover.some((l) => l > 1e-9) ||
      units.remaining.some((r) => r > 1e-9)
    ) {
      return null;
    }

    const state = newAllocation(invoiceLinesOf(original));
    let remainingDiscount = await postedOwnDiscount(original, this);
    const wentByMoved = asUntil0462
      ? new Set<string>()
      : await wentByMovedLines(original, earlier);
    // Issue 192: and each line's own, so it stays on its line.
    // Issue 384: by the ledger, where the lines no longer say it. Its share of
    // a discount on the whole invoice is in that, for each return as well.
    const nets = asUntil0462
      ? null
      : await netsToReturn(original, wentByMoved.size > 0);
    let makesUp = false;
    const ownDiscount = (original.items ?? []).map((item, i) =>
      nets
        ? item.amount!.abs().sub(nets[i])
        : original.getDiscountAmount(item).abs()
    );
    for (const ret of earlier) {
      const allocation = allocateReturnLines(state, returnLinesOf(ret));
      const bases = nets ? await ret.postedBases() : [];
      allocation.takes.forEach((list, j) => {
        const item = ret.items![j];
        const off = nets
          ? item.amount!.abs().sub(bases[j].abs())
          : ret.getDiscountAmount(item).abs();
        for (const { line, quantity } of list) {
          ownDiscount[line] = ownDiscount[line].sub(
            off.mul(quantity).div(Math.abs(item.quantity!))
          );
        }
      });
      // What one from Frappe Books kept back on purpose, at a lower price,
      // isn't left to give: this one gives its own goods' price. A posted one
      // reads as before.
      if (
        !this.keepsStoredAmounts &&
        !wentByMoved.size &&
        ret.tookLowerPrice(original, allocation.takes) &&
        !(await postedHere(ret))
      )
        return null;
      const changed = await ret.returnTermsDifferences(
        original,
        allocation.takes,
        remainingDiscount
      );
      // Issue 192: one that lost its line's discount and gave back too much.
      // What is left of the sale is then what settles it: the last return
      // takes that, and the sale and its returns still come to 0.
      // Issue 384: nor is it one that went by lines an earlier version had
      // changed: what is left then makes up for that one, more or less.
      if (changed.length && !wentByMoved.has(ret.name!)) {
        if (
          changed.some((what) => what !== 'LINE_DISCOUNT_CHANGED') ||
          !(await overpaidBy(ret, asPosted))
        )
          return null;
        makesUp = true;
      }
      remainingDiscount = remainingDiscount.sub(
        await postedOwnDiscount(ret, this)
      );
    }

    const remainingQty = [...state.remaining];
    const remainingAmount = [...state.remainingAmount];
    const mine = returnLinesOf(this);
    const { takes } = allocateReturnLines(state, mine, true);

    const zero = this.fyo.pesa(0);
    const lineDiscounts = takes.map((list) =>
      this.roundToMinorUnit(
        list.reduce(
          (sum, { line, quantity }) =>
            sum.add(
              quantity >= remainingQty[line]
                ? ownDiscount[line]
                : ownDiscount[line].mul(quantity).div(remainingQty[line])
            ),
          zero
        )
      )
    );
    // Pacioli (Spike 04 r2): per account and rate for a Vietnam company.
    const perRate = isVietnamCompany(this.fyo);
    // Issue 384: a return by changed lines can have taken more discount than
    // its line had. What it took too much of is given back as part of the
    // line's amount. Where discounts have an account of their own, that leaves
    // a sum on it, and the return is refused for that (assertMakesUpForAll).
    // Only after such a return: nothing asks that of any other invoice, so
    // there it stays refused, as before.
    const tooMuch =
      wentByMoved.size > 0 &&
      !this.discountAfterTax &&
      lineDiscounts.some((own) => own.isNegative());
    if (
      (
        await this.returnTermsDifferences(
          original,
          takes,
          remainingDiscount,
          tooMuch
            ? lineDiscounts.map((d) => (d.isNegative() ? zero : d))
            : lineDiscounts
        )
      ).length
    ) {
      return null;
    }

    let lineAmounts = takes.map((list) =>
      list.reduce(
        (sum, { line, quantity }) =>
          sum.add(
            quantity >= remainingQty[line]
              ? remainingAmount[line]
              : remainingAmount[line].mul(quantity).div(remainingQty[line])
          ),
        zero
      )
    );
    const total = remainingAmount.reduce((a, b) => a.add(b), zero);
    lineAmounts = lineAmounts.map((a) => this.roundToMinorUnit(a));
    const residue = total.sub(lineAmounts.reduce((a, b) => a.add(b), zero));
    if (!residue.isZero()) {
      const last = lineAmounts.map((a) => !a.isZero()).lastIndexOf(true);
      lineAmounts[last === -1 ? lineAmounts.length - 1 : last] =
        lineAmounts[last === -1 ? lineAmounts.length - 1 : last].add(residue);
    }

    const taxes = new Map<
      string,
      { account: string; rate: number; amount: Money }
    >();
    for (const doc of [original, ...earlier]) {
      for (const tax of doc.taxes ?? []) {
        const key = taxRowKey(perRate, tax.account!, tax.rate ?? 0);
        const entry = taxes.get(key) ?? {
          account: tax.account!,
          rate: tax.rate ?? 0,
          amount: zero,
        };
        entry.amount = entry.amount.add(tax.amount ?? zero);
        taxes.set(key, entry);
      }
    }

    // What each document posted as discount: net + Σ tax − grand.
    let discount = await postedOwnDiscount(original, this);
    for (const ret of earlier)
      discount = discount.sub(await postedOwnDiscount(ret, this));

    if (tooMuch) {
      for (const [j, own] of lineDiscounts.entries()) {
        if (!own.isNegative()) continue;
        lineAmounts[j] = lineAmounts[j].sub(own);
        discount = discount.sub(own);
        lineDiscounts[j] = zero;
      }
    }

    // A line that the returns before took whole has no line here to make up for
    // what they gave too much or too little of it.
    let stranded = zero;
    const linked = nets
      ? await countLinkedEntries(this, original, earlier, taxes)
      : null;
    if (nets) {
      lineAmounts = takes.map((list, j) =>
        this.roundToMinorUnit(
          list.reduce(
            (sum, { line, quantity }) =>
              sum.add(
                remainingAmount[line]
                  .sub(ownDiscount[line])
                  .mul(quantity)
                  .div(remainingQty[line])
              ),
            zero
          )
        ).add(lineDiscounts[j])
      );
      const carried = takes.map((list, j) => ({
        line: list[0]?.line ?? 0,
        net: lineAmounts[j].sub(lineDiscounts[j]),
      }));
      const gone = remainingQty.flatMap((quantity, line) =>
        quantity > 1e-9
          ? []
          : [{ line, net: remainingAmount[line].sub(ownDiscount[line]) }]
      );
      // What an accountant's entry took off the lines' accounts, or put there.
      const moved = linked!.counted.flatMap(({ notes, left }) =>
        [...left].flatMap(([account, net]) => {
          const line = lineOfEntry(original, earlier, notes, account);
          return line < 0 ? [] : [{ line, net }];
        })
      );
      stranded = carryOver(
        original,
        [...gone, ...moved].map((x) => ({
          ...x,
          net: this.roundToMinorUnit(x.net),
        })),
        carried
      );
      lineAmounts = carried.map(({ net }, j) => net.add(lineDiscounts[j]));
      discount = lineDiscounts.reduce((a, b) => a.add(b), zero);
    }

    let idx = 0;
    const completion: ReturnCompletion = {
      ...(nets ? { stranded, linked: linked! } : {}),
      ...(nets || wentByMoved.size ? { sinceMoved: true } : {}),
      lineAmounts: lineAmounts.map((a) => a.neg()),
      taxes: [...taxes.values()]
        .filter((t) => !t.amount.isZero())
        .map((t) => ({
          account: t.account,
          rate: t.rate,
          amount: t.amount.neg(),
          idx: idx++,
        })),
      discount,
      lineDiscounts,
    };
    // One that an earlier version posted reads by its own rows, as before. So
    // does one from Frappe Books that didn't make up for an earlier return.
    if (
      (unrounded || makesUp) &&
      this.keepsStoredAmounts &&
      !this.isPostedAs(completion)
    )
      return null;
    return completion;
  }

  /** Whether this return has a line at a lower price than its goods' sale. */
  tookLowerPrice(
    original: Invoice,
    takes: { line: number; quantity: number }[][]
  ): boolean {
    const zero = this.fyo.pesa(0);
    return takes.some((sources, j) =>
      sources.some(({ line }) =>
        (original.items![line].rate ?? zero)
          .sub(this.items![j].rate ?? zero)
          .gt(this.minorUnit)
      )
    );
  }

  /** Read-only allocation check for a linked note, including posted notes. */
  async getReturnTermsDifferences(): Promise<string[]> {
    if (!this.isReturn || !this.returnAgainst) return [];
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    const state = newAllocation(invoiceLinesOf(original));
    let remainingDiscount = await postedOwnDiscount(original, this);
    for (const ret of await original.getSubmittedReturns()) {
      if (ret.name === this.name) break;
      allocateReturnLines(state, returnLinesOf(ret));
      remainingDiscount = remainingDiscount.sub(
        await postedOwnDiscount(ret, this)
      );
    }
    const { takes, leftover } = allocateReturnLines(state, returnLinesOf(this));
    const differences = await this.returnTermsDifferences(
      original,
      takes,
      remainingDiscount
    );
    if (leftover.some((quantity) => quantity > 1e-9)) {
      differences.push('SOURCE_ALLOCATION_INCOMPLETE');
    }
    return differences;
  }

  /**
   * #133: quantity completion is not tax/discount completion when the owner
   * changed a line's terms. Inspect every source allocation, including a
   * return line spanning duplicate invoice lines. Also used by read-only
   * diagnostics; it never runs formulas or changes either document.
   */
  async returnTermsDifferences(
    original: Invoice,
    takes: { line: number; quantity: number }[][],
    completionDiscount?: Money,
    /** Issue 192: what a completion leaves of each line's discount. */
    lineDiscounts?: Money[]
  ): Promise<string[]> {
    // An unchanged after-tax completion can already have moved its line
    // discounts to one invoice amount, net of the reversed tax. Recognize
    // that equivalent stored representation on later formula passes too.
    const normalizedCompletion =
      this.keepsStoredAmounts &&
      !!this.discountAfterTax &&
      !!original.discountAfterTax &&
      !!this.setDiscountAmount &&
      !!completionDiscount &&
      (this.discountAmount ?? this.fyo.pesa(0)).eq(completionDiscount) &&
      (this.items ?? []).every((item) => !lineDiscountOf(item));
    // Before tax, it moved them too before v0.4.26 (issue 192). Not seen, the
    // last return lost its line discounts and gave back the full price.
    const moved =
      normalizedCompletion || (await this.hasMovedDiscounts(original, takes));
    const remainder = await this.remainderTest(original);
    const differences = new Set<string>();
    const discountPerUnit = async (doc: Invoice, item: InvoiceItem) => {
      if (!doc.enableDiscounting) return this.fyo.pesa(0);
      if (item.setItemDiscountAmount) {
        return (item.itemDiscountAmount ?? this.fyo.pesa(0)).abs();
      }
      let base = item.rate ?? this.fyo.pesa(0);
      if (doc.discountAfterTax && item.tax) {
        const details =
          ((await this.fyo.getValue('Tax', item.tax, 'details')) as Doc[]) ??
          [];
        const rate = details.reduce(
          (sum, row) => sum + Number(row.rate ?? 0),
          0
        );
        base = base.mul(1 + rate / 100);
      }
      return base.percent(Math.abs(item.itemDiscountPercent ?? 0));
    };
    for (const [j, sources] of takes.entries()) {
      const item = this.items?.[j];
      if (!item) continue;
      for (const { line } of sources) {
        const source = original.items?.[line];
        if (!source) continue;
        if ((item.tax || '') !== (source.tax || '')) {
          differences.add('TAX_TEMPLATE_CHANGED');
        }
        const mine = await discountPerUnit(this, item);
        const theirs = await discountPerUnit(original, source);
        if (
          !moved &&
          !remainder(item, source) &&
          !(
            item.setItemDiscountAmount &&
            !this.discountAfterTax &&
            lineDiscounts?.[j].eq(this.getDiscountAmount(item).abs())
          ) &&
          (!mine.eq(theirs) ||
            ((!mine.isZero() || !theirs.isZero()) &&
              !!this.discountAfterTax !== !!original.discountAfterTax))
        ) {
          differences.add('LINE_DISCOUNT_CHANGED');
        }
      }
    }
    return [...differences];
  }

  /**
   * Issue 192: whether this return's line discounts, before tax, are in its
   * invoice-level amount, where a completion put them before v0.4.26: no line has
   * one, and the amount is at least what the invoice's lines would give on
   * these quantities, but for rounding (more, after a return that gave too
   * little discount). Discounts an owner took off aren't.
   */
  async hasMovedDiscounts(
    original: Invoice,
    takes: { line: number; quantity: number }[][]
  ): Promise<boolean> {
    if (
      this.discountAfterTax ||
      original.discountAfterTax ||
      !this.enableDiscounting ||
      !this.setDiscountAmount ||
      !(this.items ?? []).every((item) => !lineDiscountOf(item))
    ) {
      return false;
    }
    const own = lineDiscountsOn(original, takes.flat());
    if (own.isZero()) return false;
    const amount = this.discountAmount ?? this.fyo.pesa(0);
    return amount.gte(own.sub(await this.returnRounding(original)));
  }

  /** Issue 192: gives back no more than was paid for what it returns. */
  async validateReturnLimit() {
    await assertLinesAsApproved(this);
    await assertReturnWithinSale(this);
  }

  /** Whether a line's discount is what is left of its invoice line's. */
  async remainderTest(original: Invoice) {
    const lines = original.items?.length ?? 1;
    const rounding = (await this.returnRounding(original)).div(lines);
    return (item: InvoiceItem, source: InvoiceItem) =>
      !this.discountAfterTax &&
      isRemainder(
        lineDiscountOf(source),
        lineDiscountOf(item),
        item.rate ?? this.fyo.pesa(0),
        item.quantity ?? 0,
        rounding
      );
  }

  /**
   * What rounding can add up to over an invoice's returns, on one figure. They
   * are counted by name: a posted return asks this while it loads, and loading
   * the others here would load it again, and so on without an end.
   */
  async returnRounding(original: Invoice): Promise<Money> {
    const posted = await original.submittedReturnNames(this.name);
    const waiting =
      !this.isReturn || this.submitted
        ? []
        : this.tillSession
        ? await this.tillReturnNamesBefore(original)
        : await this.plannedReturnsBefore();
    const lines = original.items?.length ?? 1;
    return this.minorUnit.mul(lines * (posted.length + waiting.length + 1));
  }

  /**
   * Issue 192: gives a return's lines their invoice's discounts again, where
   * a completion replaced them with what was left, before this return is
   * worked out again. It may not be the completion any more: its quantities
   * were cut (getReturnDoc builds all that is left, and the caller cuts it),
   * or an earlier return was cancelled. Left so, the units it still returns
   * lost their discount and were given back at the full price. If it is
   * still the completion, it takes what is left again.
   */
  async restoreReturnTerms() {
    if (
      !this.isReturn ||
      !this.returnAgainst ||
      !this.enableDiscounting ||
      this.discountAfterTax
    ) {
      return;
    }
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    // The limit's copy has no name: it would count its own note among the
    // returns before it, and take another line of the same item.
    const takes = this._givenTakes ?? (await this.getReturnTakes(original));
    const items = this.items ?? [];
    // Drafts made before v0.4.26 can have them in the invoice-level amount.
    const moved =
      !!this.setDiscountAmount &&
      items.every((item) => !lineDiscountOf(item)) &&
      (await this.hasMovedDiscounts(original, takes));
    const remainder = await this.remainderTest(original);
    // Issue 384: a return before used up a line's discount, so the completion
    // left none. Only where the owner put the lines back since: elsewhere the
    // invoice's line can have a discount that it never gave. With no return
    // before the lines were put back, none used it up.
    const usedUp =
      items.some((item) => item._replacedDiscount?.by.isZero()) &&
      (await putBackBefore(original)).notes.size > 0;
    for (const [j, item] of items.entries()) {
      const was = item._replacedDiscount;
      item._replacedDiscount = undefined;
      if (
        was &&
        (item.setItemDiscountAmount ||
          (usedUp && was.by.isZero() && !item.itemDiscountPercent)) &&
        item.itemDiscountAmount?.eq(was.by)
      ) {
        item.setItemDiscountAmount = was.setItemDiscountAmount;
        item.itemDiscountAmount = was.itemDiscountAmount;
        item.itemDiscountPercent = was.itemDiscountPercent;
        await this.refreshDiscountedTotal(item);
        continue;
      }
      const source = original.items?.[takes[j]?.[0]?.line];
      if (!source || !lineDiscountOf(source)) continue;
      if (!moved && !remainder(item, source)) continue;
      item.setItemDiscountAmount = !!source.setItemDiscountAmount;
      item.itemDiscountAmount = source.itemDiscountAmount ?? this.fyo.pesa(0);
      item.itemDiscountPercent = source.itemDiscountPercent ?? 0;
      await this.refreshDiscountedTotal(item);
    }
  }

  /**
   * A line's total after its discount, which a percentage off the whole
   * document is taken of: its own formula has run by now, with the discount
   * before the change, and the draft's first save would differ by 0.01 from
   * the next (and from what is posted).
   */
  async refreshDiscountedTotal(item: InvoiceItem) {
    const total = await item.formulas.itemDiscountedTotal?.formula?.();
    if (isPesa(total)) item.itemDiscountedTotal = total;
  }

  /** Issue 192: worked out by its share only (returnLimit.ts). Not stored. */
  _withoutCompletion?: boolean;
  /**
   * Issue 227: the returns before the limit's copy (it has no name to find
   * them by), so the goods' share takes what is left of a line's discount.
   */
  _returnsBefore?: Invoice[];
  /**
   * The limit's copy only, where a posted return asks: the sale's returns, so
   * that the copy loads none (returnLimit.ts AsPosted).
   */
  _asPosted?: AsPosted;

  /** What each line of this return takes of `original`'s lines. */
  async getReturnTakes(
    original: Invoice,
    /** The returns before this one; all the others, unless given. */
    before?: Invoice[]
  ): Promise<{ line: number; quantity: number }[][]> {
    const state = newAllocation(invoiceLinesOf(original));
    const others =
      before ??
      (this._asPosted && byName(this._asPosted)) ??
      (await original.getSubmittedReturns(this));
    for (const ret of others) {
      allocateReturnLines(state, returnLinesOf(ret));
    }
    return allocateReturnLines(state, returnLinesOf(this)).takes;
  }

  /** Issue 395: what is left of `original`'s lines, and what this one takes. */
  async unitsLeftOf(original: Invoice): Promise<UnitsLeft> {
    const state = newAllocation(postedLinesOf(original));
    const earlier = (
      this._returnsBefore ?? (await this.returnsBefore(original))
    ).map((ret) => ({
      ret,
      takes: allocateReturnLines(state, postedLinesOf(ret)).takes,
    }));
    const units = [...state.remaining];
    const amounts = [...state.remainingAmount];
    const { takes: mine, leftover } = allocateReturnLines(
      state,
      returnLinesOf(this)
    );
    const takes = this._givenTakes ?? mine;
    const left = [...units];
    for (const { line, quantity } of takes.flat()) left[line] -= quantity;
    // More than is left is refused when it posts: no line ends with it.
    const over = !this._givenTakes && leftover.some((l) => l > 1e-9);
    const done = new Set(
      over
        ? []
        : takes.flat().flatMap(({ line }) => (left[line] <= 1e-9 ? [line] : []))
    );
    const gone = new Set(
      over ? [] : left.flatMap((l, line) => (l <= 1e-9 ? [line] : []))
    );
    return { original, earlier, units, amounts, takes, done, gone };
  }

  /** Computed posting remainder; never a replacement for entered terms. */
  _afterTaxCompletionDiscount?: Money;

  /**
   * Applies a completion (getReturnCompletion) to this return's lines and
   * discount fields, so the document holds the amounts it posts. A
   * discount is only touched when the computed one differs: a line's on its
   * line, the document's in the invoice-level amount. After-tax returns keep
   * the entered fields; their computed discount takes the remaining posted
   * amount instead.
   */
  applyReturnCompletion(completion: ReturnCompletion) {
    // Marked at the till: one from before has no mark (wasPaidBackAt), and
    // this one may be the rest no more when its session closes.
    this.returnDiscountSplit = this.tillSession ? 'Remainder' : null;
    (this.items ?? []).forEach((item, j) => {
      item.amount = completion.lineAmounts[j];
    });

    if (!this.enableDiscounting) {
      return;
    }

    if (this.discountAfterTax) {
      // Keep the owner's input terms available for the next edit and for
      // subsequent returns. Only the computed posting takes the remainder.
      this._afterTaxCompletionDiscount = completion.discount;
      return;
    }
    const zero = this.fyo.pesa(0);
    const remaining = completion.discount;
    if (remaining.isNegative()) {
      return;
    }

    // Issue 192: what is left of a line's discount stays on the line, as an
    // amount off each unit; what is left of the document's is the rest.
    const items = this.items ?? [];
    const left = [...completion.lineDiscounts];
    let rest = remaining.sub(left.reduce((a, b) => a.add(b), zero));
    if (rest.isNegative()) {
      // Earlier returns rounded up the document's own: taken from the line
      // with the most.
      const most = left.reduce((m, d, k) => (d.gt(left[m]) ? k : m), 0);
      left[most] = left[most].add(rest);
      rest = zero;
    }
    for (const [k, item] of items.entries()) {
      if (this.getDiscountAmount(item).abs().eq(left[k])) continue;
      const each = left[k].div(Math.abs(item.quantity!));
      const rate = (item.rate ?? zero).abs();
      const by = each.gt(rate) ? rate : each;
      item._replacedDiscount = {
        by,
        setItemDiscountAmount: !!item.setItemDiscountAmount,
        itemDiscountAmount: item.itemDiscountAmount ?? zero,
        itemDiscountPercent: item.itemDiscountPercent ?? 0,
      };
      item.setItemDiscountAmount = true;
      item.itemDiscountAmount = by;
      item.itemDiscountPercent = 0;
    }
    // The field holds whole minor units only: a fraction goes to a line. Not
    // twice: `amount` is read-only, so it is worked out again before each pass.
    const whole = this.roundToMinorUnit(rest);
    const fraction = whole.sub(rest);
    if (!fraction.isZero()) {
      const last = items[items.length - 1];
      last.amount = last.amount!.sub(fraction);
    }
    if (!this.getInvoiceDiscountAmount().abs().eq(whole)) {
      this.setDiscountAmount = true;
      this.discountPercent = 0;
      this.discountAmount = whole;
    }
  }

  /**
   * Issue 227: a return that takes the last units of an invoice line, before
   * the invoice's last return, takes what the returns before it left of that
   * line's own discount, not its percentage again: the rule issues 195 and
   * 196 gave a discount on the whole document (returnDiscountParts). Each
   * return rounded the line's percentage on its own, so one that rounded up
   * could leave a unit less than nothing for the last, and a last return
   * with no discounted line had nowhere to take it back (0.01 open).
   *
   * Like a completion's (applyReturnCompletion), it is an amount off each
   * unit, recognised as a remainder when read again (restoreReturnTerms).
   * Before tax only: after tax, a return keeps the terms entered. Where the
   * returns before took more than the line had (a percentage rounded up on
   * several small returns), the line keeps its percentage: known limit.
   */
  async takeLineDiscountsLeft() {
    if (
      !this.isReturn ||
      !this.returnAgainst ||
      !this.items?.length ||
      !this.enableDiscounting ||
      this.discountAfterTax ||
      // The limit's copy (returnLimit.ts shareOf) takes it too, as the goods'
      // share, given the returns before it; not by the rule before 195.
      (this._withoutCompletion && !this._returnsBefore) ||
      this._oldDiscountSplit
    ) {
      return;
    }
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    if (
      !original.submitted ||
      original.cancelled ||
      original.discountAfterTax
    ) {
      return;
    }
    const sold = original.items ?? [];
    if (!sold.some((item) => lineDiscountOf(item))) return;

    const earlier =
      this._returnsBefore ?? (await original.getSubmittedReturns(this));
    const state = newAllocation(invoiceLinesOf(original));
    const own = sold.map((item) => original.getDiscountAmount(item).abs());
    for (const ret of earlier) {
      const { takes: theirs } = allocateReturnLines(state, returnLinesOf(ret));
      // One returned at other terms than sold: its line is no one's to finish.
      if ((await ret.returnTermsDifferences(original, theirs)).length) return;
      theirs.forEach((list, j) => {
        const item = ret.items![j];
        const off = ret.getDiscountAmount(item).abs();
        for (const { line, quantity } of list) {
          own[line] = own[line].sub(
            off.mul(quantity).div(Math.abs(item.quantity!))
          );
        }
      });
    }
    const remaining = [...state.remaining];
    const mine = allocateReturnLines(state, returnLinesOf(this), true);
    if (!this._givenTakes && mine.leftover.some((l) => l > 1e-9)) return;
    const takes = this._givenTakes ?? mine.takes;

    const zero = this.fyo.pesa(0);
    for (const [j, item] of this.items.entries()) {
      const list = takes[j] ?? [];
      const finishes = list.some(
        ({ line, quantity }) => quantity >= remaining[line] - 1e-9
      );
      if (!finishes || item._replacedDiscount) continue;
      // Terms the owner gave this return (another percentage, an amount)
      // are theirs: only a line at the terms it was sold at takes the rest.
      const terms = lineDiscountOf(item);
      if (
        !list.every(({ line }) =>
          sameDiscount(terms, lineDiscountOf(sold[line]))
        )
      ) {
        continue;
      }
      const left = this.roundToMinorUnit(
        list.reduce(
          (sum, { line, quantity }) =>
            sum.add(
              quantity >= remaining[line] - 1e-9
                ? own[line]
                : original
                    .getDiscountAmount(sold[line])
                    .abs()
                    .mul(quantity)
                    .div(Math.abs(sold[line].quantity!))
            ),
          zero
        )
      );
      // The known limit: less than nothing left keeps today's figure.
      if (left.isNegative() || this.getDiscountAmount(item).abs().eq(left)) {
        continue;
      }
      const each = left.div(Math.abs(item.quantity!));
      const rate = (item.rate ?? zero).abs();
      const by = each.gt(rate) ? rate : each;
      item._replacedDiscount = {
        by,
        setItemDiscountAmount: !!item.setItemDiscountAmount,
        itemDiscountAmount: item.itemDiscountAmount ?? zero,
        itemDiscountPercent: item.itemDiscountPercent ?? 0,
      };
      item.setItemDiscountAmount = true;
      item.itemDiscountAmount = by;
      item.itemDiscountPercent = 0;
      await this.refreshDiscountedTotal(item);
    }
  }

  /**
   * Pacioli (#54 item 5, lead core2-task r31): a return that is not (or no
   * longer) its invoice's completion takes the invoice's own invoice-level
   * discount, by the share returned, not a completion's. getReturnDoc builds
   * the full return before its lines' taxed totals are computed, so its
   * completion moved the whole discount to one invoice-level amount; cut to
   * a partial return, that amount stayed next to the line's own discount,
   * and the note over-discounted (1 of 2 units after tax: 33, not 11).
   *
   * Issues 195, 196: an amount is shared as the invoice shared it, line by
   * line after their own discounts (returnDiscountShares). By prices before
   * them, a return gave back more or less than was paid for its goods.
   */
  async resetReturnDiscount() {
    this.returnDiscountSplit = null;
    if (!this.isReturn || !this.returnAgainst || !this.enableDiscounting) {
      return;
    }
    const original = (await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    )) as Invoice;
    this.setDiscountAmount = !!original.setDiscountAmount;
    this.discountPercent = original.discountPercent ?? 0;
    const before = original.setDiscountAmount
      ? this.discountSharedByPrice(original)
      : this.fyo.pesa(0);
    this.discountAmount = before;
    if (this._oldDiscountSplit || (await this.wasPaidBackAt(before))) return;
    // Issue 395: a percentage stays one, but for a line's last units.
    if (
      !original.sharesDiscountByLine &&
      (this.discountAfterTax ||
        !original.discountPercent ||
        !(await percentageParts(this, original)).rest)
    )
      return;
    const shares = await this.returnDiscountShares(original);
    this.returnDiscountSplit = 'ByLine';
    this.setDiscountAmount = true;
    this.discountPercent = 0;
    this.discountAmount = unitsMoney(
      this.fyo,
      shares.reduce((a, b) => a + b, 0n),
      this.taxBaseDecimals
    );
  }

  /**
   * Issues 195, 196: whether this invoice's returns take its discount on the
   * whole document line by line (returnDiscountShares): an amount, or a
   * percentage after tax beside lines with discounts of their own, which is
   * taken of their prices before those. Any other percentage is taken of what
   * a return's own lines come to, which is right as it is.
   */
  get sharesDiscountByLine(): boolean {
    if (this.setDiscountAmount) return true;
    return (
      !!this.discountAfterTax &&
      !!this.discountPercent &&
      (this.items ?? []).some((item) => !!lineDiscountOf(item))
    );
  }

  /** As returns shared it before issues 195 and 196: by the lines' prices. */
  discountSharedByPrice(original: Invoice): Money {
    const originalNet = (original.netTotal ?? this.fyo.pesa(0)).abs();
    const returned = (this.getSum('items', 'amount', false) as Money).abs();
    return originalNet.isZero()
      ? this.fyo.pesa(0)
      : this.roundToMinorUnit(
          (original.discountAmount ?? this.fyo.pesa(0))
            .mul(returned)
            .div(originalNet)
        );
  }

  /**
   * Whether this is a till's return recorded before issues 195 and 196, still
   * waiting for its session, with `discount` as its share: the customer was
   * paid back at its saved total, so it posts at that (as #159 for a sale).
   * Where that gave too much, the limit still refuses it (returnLimit.ts).
   * Read from its stored row; one changed since is worked out as any other.
   */
  async wasPaidBackAt(discount: Money): Promise<boolean> {
    if (!this.tillSession || !this.inserted || this.keepsStoredAmounts)
      return false;
    const [row] = (await this.fyo.db.getAllRaw(this.schemaName, {
      fields: [
        'submitted',
        'tillSession',
        'setDiscountAmount',
        'discountAmount',
        'discountPercent',
        'returnDiscountSplit',
      ],
      filters: { name: this.name as string },
    })) as Record<string, unknown>[];
    return (
      !!row &&
      !row.submitted &&
      !row.returnDiscountSplit &&
      row.tillSession === this.tillSession &&
      !!row.setDiscountAmount === !!this.setDiscountAmount &&
      (row.setDiscountAmount
        ? this.fyo.pesa(row.discountAmount as string).eq(discount)
        : Number(row.discountPercent) === this.discountPercent)
    );
  }

  /** `entriesAsIf`: worked out as if these had been posted (issue 384). */
  async getReturnDoc(
    entriesAsIf?: LinkedEntry[]
  ): Promise<Invoice | undefined> {
    if (!this.name) {
      return;
    }

    const docData = this.getValidDict(true, true);
    docData.pricingRuleDetail = [];
    // Issue 304: nor the sale's coupons. A return uses none, and gives none
    // back; its lines keep the price that was paid.
    delete docData.coupons;
    // Pacioli (Spike 04 r2): a credit note is its own e-invoice (series and
    // number), and its VAT is not the invoice's stated VAT.
    delete docData.invoiceSeries;
    delete docData.invoiceNumber;
    // Pacioli (#45): a return has no due date.
    delete docData.dueDate;
    // Pacioli (issue 238): nor the supplier's bill number (the supplier's
    // credit note is a document of its own).
    delete docData.supplierReference;
    for (const tax of (docData.taxes ?? []) as DocValueMap[]) {
      delete tax.statedAmount;
      delete tax.foreignNet;
      delete tax.foreignCurrency;
      delete tax.foreignExchangeRate;
    }
    const docItems = docData.items as DocValueMap[];

    if (!docItems) {
      return;
    }

    let returnDocItems: DocValueMap[] = [];

    const totalQtyOfReturnedItems: Record<
      string,
      number | { quantity?: number; batches?: Record<string, number> }
    > = await getReturnQtyTotal(this);

    const returnBalanceItemsQty = await this.fyo.db.getReturnBalanceItemsQty(
      this.schemaName,
      this.name
    );

    for (const item of docItems) {
      if (totalQtyOfReturnedItems) {
        if (item.isFreeItem) {
          returnDocItems.push({
            ...item,
            name: undefined,
            quantity: -(item.quantity as number),
            transferQuantity: -(
              (item.quantity as number) / (item.unitConversionFactor as number)
            ),
          });
          continue;
        }
        // Pacioli (Spike 03 / WP1.3, finding 2): upstream gave every line
        // the item's total returnable quantity, so an item on two lines was
        // returned twice. Each line now gets what is left of its own
        // quantity (getReturnableQuantities). Issue 457: also goods in a batch;
        // the first line's batches said how much of every line was left.
        const returnable = await this.getReturnableQuantities(docItems);
        returnDocItems = docItems.map((docItem: DocValueMap, i: number) => {
          const quantity = -returnable[i];
          const factor = (docItem.unitConversionFactor as number) || 1;
          return {
            ...docItem,
            name: undefined,
            quantity,
            qty: quantity / factor,
            transferQuantity: quantity / factor,
          };
        });

        for (const row of returnDocItems) {
          row.itemDiscountedTotal = await this.getItemsDiscountedTotal(
            row as InvoiceItem
          );
        }
        break;
      }

      const isItemExist = !!returnDocItems.filter(
        (balanceItem) => !item.batch && balanceItem.item === item.item
      ).length;

      if (isItemExist) {
        continue;
      }

      const returnedItem: ReturnDocItem | undefined =
        returnBalanceItemsQty![item.item as string];

      if (!returnedItem) {
        continue;
      }

      let quantity = returnedItem.quantity;
      let transferQuantity = quantity / (item.unitConversionFactor as number);

      let serialNumber: string | undefined =
        returnedItem.serialNumbers?.join('\n');

      if (
        item.batch &&
        returnedItem.batches &&
        returnedItem.batches[item.batch as string]
      ) {
        if (returnedItem.batches[item.batch as string].serialNumbers) {
          serialNumber =
            returnedItem.batches[item.batch as string].serialNumbers?.join(
              '\n'
            );
        }
        const returnedItemsData = totalQtyOfReturnedItems[
          item.item as string
        ] as ReturnedItemData;

        if (
          typeof returnedItemsData === 'object' &&
          returnedItemsData.batches
        ) {
          quantity = -returnedItemsData?.batches[item.batch as string];
          transferQuantity = quantity / (item.unitConversionFactor as number);
        }
      }

      returnDocItems.push({
        ...item,
        serialNumber,
        name: undefined,
        quantity: quantity,
        qty: transferQuantity,
        transferQuantity,
      });
    }

    returnDocItems = returnDocItems.filter(
      (docItems) => (docItems.quantity as number) < 0
    );

    const returnDocData = {
      ...docData,
      name: undefined,
      date: companyTodayDate(this.fyo),
      items: returnDocItems,
      returnAgainst: docData.name,
    } as DocValueMap;

    const newReturnDoc = this.fyo.doc.getNewDoc(
      this.schema.name,
      returnDocData
    ) as Invoice;

    newReturnDoc._entriesAsIf = entriesAsIf;
    await newReturnDoc.runFormulas();
    return newReturnDoc;
  }

  async updateUsedCountOfCoupons() {
    await this._addToCouponUses(1);
  }

  async reduceUsedCountOfCoupons() {
    await this._addToCouponUses(-1);
  }

  /**
   * Issue 300: awaited by the posting or the cancel it belongs to, so the
   * count is written with it or not at all; and one row after the other, so
   * two rows with the same coupon both count. Only the count is written: the
   * coupon's own checks compare it with its rule as it is today, and a rule
   * shortened since would have kept the sale from posting or being cancelled.
   * Issue 304: a return never changes it, whatever it carries.
   */
  async _addToCouponUses(change: 1 | -1) {
    if (this.isReturn) return;
    const { db, doc, auth } = this.fyo;
    for (const { coupons } of this.coupons ?? []) {
      const name = coupons as string;
      const coupon = await doc.getDoc(ModelNameEnum.CouponCode, name);
      const { used } = await db.get(ModelNameEnum.CouponCode, name, 'used');
      await db.update(ModelNameEnum.CouponCode, {
        name,
        used: ((used as number) ?? 0) + change,
        // So that another copy of the coupon can't be saved over the count.
        modified: new Date(),
        modifiedBy: auth.session.user || DEFAULT_USER,
      });
      await coupon.load();
    }
  }

  async updateUsedCountOfLoyaltyProgram() {
    if (!this.loyaltyProgram) {
      return;
    }

    const loyaltyProgramDoc = await this.fyo.doc.getDoc(
      ModelNameEnum.LoyaltyProgram,
      this.loyaltyProgram
    );

    const maximumUse = loyaltyProgramDoc.maximumUse as number;
    const used = (loyaltyProgramDoc.used as number) || 0;

    if (this.redeemLoyaltyPoints) {
      const newUsedCount = used + 1;

      if (
        maximumUse > 0 &&
        newUsedCount >= maximumUse &&
        loyaltyProgramDoc.isEnabled
      ) {
        await loyaltyProgramDoc.setAndSync({
          used: newUsedCount,
          isEnabled: false,
          // After isEnabled: the explicit-switch hook clears provenance.
          disabledByUsage: true,
        });
      } else {
        await loyaltyProgramDoc.setAndSync({
          used: newUsedCount,
        });
      }
    }
  }

  async reduceUsedCountOfLoyaltyProgram() {
    if (!this.loyaltyProgram) {
      return;
    }

    const loyaltyProgramDoc = await this.fyo.doc.getDoc(
      ModelNameEnum.LoyaltyProgram,
      this.loyaltyProgram
    );

    const maximumUse = loyaltyProgramDoc.maximumUse as number;
    const used = (loyaltyProgramDoc.used as number) || 0;
    const newUsedCount = used - 1;

    if (this.redeemLoyaltyPoints) {
      if (
        maximumUse > 0 &&
        newUsedCount < maximumUse &&
        loyaltyProgramDoc.disabledByUsage
      ) {
        await loyaltyProgramDoc.setAndSync({
          used: newUsedCount,
          isEnabled: true,
          disabledByUsage: false,
        });
      } else {
        await loyaltyProgramDoc.setAndSync({
          used: newUsedCount,
        });
      }
    }
  }

  async updateIsItemsFullyReturned(doc?: Invoice) {
    if (!doc?.returnAgainst || doc.schemaName !== ModelNameEnum.SalesInvoice) {
      return;
    }

    const sinvDoc = await this.fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      doc.returnAgainst
    );

    const totalQtyOfReturnedItems = await getReturnQtyTotal(
      (sinvDoc as Invoice) ?? this
    );
    const isFullyReturned = Object.values(totalQtyOfReturnedItems).every(
      (value) =>
        typeof value === 'number' ? value === 0 : value?.quantity === 0
    );
    if (!isFullyReturned) {
      return;
    }
    const invoiceDoc = await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    );
    await invoiceDoc.setAndSync({ isFullyReturned });
    await invoiceDoc.submit();
  }

  async _updateIsItemsReturned() {
    if (!this.isReturn || !this.returnAgainst || this.isQuote) {
      return;
    }

    const returnInvoices = await this.fyo.db.getAll(this.schema.name, {
      filters: {
        submitted: true,
        cancelled: false,
        returnAgainst: this.returnAgainst,
      },
    });

    const isReturned = !!returnInvoices.length;
    const invoiceDoc = await this.fyo.doc.getDoc(
      this.schemaName,
      this.returnAgainst
    );
    await invoiceDoc.setAndSync({ isReturned });
    await invoiceDoc.submit();
  }

  async _createLoyaltyPointEntry() {
    if (!this.loyaltyProgram) {
      return;
    }

    const loyaltyProgramDoc = (await this.fyo.doc.getDoc(
      ModelNameEnum.LoyaltyProgram,
      this.loyaltyProgram
    )) as LoyaltyProgram;

    // Pacioli (#16, verifier-2 r9): the program's dates decide earning, by
    // the invoice's calendar date. A redemption that posted is always
    // recorded (createLoyaltyPointEntry), also when the program has ended
    // since it was drafted: its points are spent. core r88: the one date
    // rule, shared with loyaltyProgramEarningStatus (storedCalendarDate).
    if (
      !this.redeemLoyaltyPoints &&
      loyaltyProgramDateRefusal(
        loyaltyProgramDoc,
        this.date as Date | string | undefined
      )
    ) {
      return;
    }

    const party = (await this.loadAndGetLink('party')) as Party;
    await createLoyaltyPointEntry(this);
    await party.updateLoyaltyPoints();
  }

  /** `without` (`<schema>:<name>`): as if those were cancelled already. */
  async _validateHasLinkedReturnInvoices(without?: Set<string>) {
    if (!this.name || this.isReturn || this.isQuote) {
      return;
    }

    // Pacioli (issue 287): a cancelled note no longer blocks the cancel, as a
    // cancelled return doesn't a receipt's (StockTransfer); a draft or a
    // posted one still does.
    const returnInvoices = (
      await this.fyo.db.getAll(this.schemaName, {
        filters: {
          returnAgainst: this.name,
          cancelled: false,
        },
      })
    ).filter((r) => !without?.has(`${this.schemaName}:${String(r.name)}`));

    if (!returnInvoices.length) {
      return;
    }

    const names = returnInvoices.map(({ name }) => name).join(', ');
    throw new StandsFirstError(
      this.fyo
        .t`Cannot cancel ${this.name} because of the following ${this.schema.label}: ${names}`,
      refsOf(
        this.schemaName,
        returnInvoices.map(({ name }) => String(name))
      )
    );
  }

  async getLPAddedBaseGrandTotal() {
    // #122: the discount and the points post what their carved tax leaves.
    const totalDiscount = this.getCarvedTotalDiscount();

    let baseTotal: Money;

    if (!this.taxes?.length) {
      baseTotal = (this.netTotal as Money).sub(totalDiscount);
    } else {
      baseTotal = this.taxes
        .map((doc) => doc.amount as Money)
        .reduce((a, b) => a.add(b.abs()), (this.netTotal as Money).abs())
        .sub(totalDiscount);
    }
    if (!this.isReturn) {
      const totalLoyaltyAmount = await this.loyaltyValue();

      return baseTotal.sub(
        totalLoyaltyAmount.sub(this.taxBaseState.carve.loyalty)
      );
    }

    if (this.isOldPointsReturn) {
      const points = await getReturnLoyaltyPoints(this);
      const total = baseTotal.abs().sub(points);
      this.loyaltyPoints = total.isNegative()
        ? total.abs().float - Math.abs(points)
        : points;
      return total.isNegative() ? this.fyo.pesa(0) : total;
    }

    // Issue 201: signed, as a return's figures are; the points' value comes
    // off the money it pays back.
    if (!this.keepsStoredAmounts)
      this.loyaltyPoints = (await returnedPointsOf(this))?.points ?? 0;
    return (this.taxes ?? [])
      .reduce(
        (sum, tax) => sum.add(tax.amount as Money),
        this.netTotal as Money
      )
      .sub(totalDiscount)
      .add(await this.pointsRowAmount());
  }

  formulas: FormulaMap = {
    // Pacioli (lead r13 item 3 / r14, #45): the payment terms' due date,
    // computed when a draft is created and when its date or party is
    // edited, then stored. Any other save (and the approval projection)
    // keeps it, so changing terms later changes no existing draft and makes
    // no approval stale (no cascade). None on a return, a till sale or a
    // quote.
    dueDate: {
      formula: async (fieldname?: string) => {
        if (this.isQuote) {
          return undefined;
        }

        const edited =
          !!fieldname && this.formulas.dueDate!.dependsOn!.includes(fieldname);
        if (!edited && !(this.notInserted && !this.dueDate)) {
          return undefined;
        }
        // verifier-2 r42 note 1: a tool that sets every field again (e.g.
        // update_draft_invoice re-sending party and date) has not edited
        // them. A saved draft recomputes only when one of them differs from
        // what is stored.
        if (edited && !this.notInserted) {
          const stored = await this.dueDateTriggersStored();
          if (stored.unchanged) {
            // verifier-2 r43 note 1: back to the stored date and party (set
            // away and back in one session) is the stored due date, unless
            // a due date was set by hand since the formula last computed.
            const byHand =
              this._computedDueDate === undefined ||
              calendarDateString(this.dueDate) !== this._computedDueDate;
            if (byHand) {
              return undefined;
            }
            this._computedDueDate = calendarDateString(stored.dueDate);
            return stored.dueDate;
          }
        }

        let due: Date | null = null;
        if (!(this.returnAgainst || this.isReturn || this.tillSession)) {
          const days = await paymentTermDaysFor(
            this.fyo,
            this.schemaName,
            this.party
          );
          due = days === null ? null : addCalendarDays(this.date, days);
        }
        this._computedDueDate = calendarDateString(due);
        return due;
      },
      dependsOn: ['date', 'party', 'tillSession', 'returnAgainst'],
    },
    account: {
      formula: async () => {
        return (await this.fyo.getValue(
          'Party',
          this.party!,
          'defaultAccount'
        )) as string;
      },
      dependsOn: ['party'],
    },
    // Pacioli (#50): the addresses the invoice posts with (addressSnapshot.ts).
    partyLegalRegistrationSnapshot: {
      formula: async () => await legalSnapshotFormula(this),
    },
    partyAddressSnapshot: {
      formula: async () => await partyAddressSnapshotFormula(this),
    },
    // Pacioli (#30, lead r15): a US sales invoice keeps its customer's tax
    // exemption as made, copied again only on a real change of customer
    // (models/regionalModels/us/taxExemption.ts). The fields exist on US
    // sales invoices only; elsewhere fyo does not run these.
    customerTaxExempt: {
      formula: async (fieldname?: string) =>
        (await taxExemptionFor(this, fieldname))?.exempt,
      dependsOn: EXEMPTION_TRIGGERS,
    },
    exemptionCertificate: {
      formula: async (fieldname?: string) =>
        (await taxExemptionFor(this, fieldname))?.certificate,
      dependsOn: EXEMPTION_TRIGGERS,
    },
    companyAddressSnapshot: {
      formula: async () => await companyAddressSnapshotFormula(this),
    },
    // Pacioli (#114 round 2): what a Vietnamese e-invoice prints from master
    // data, re-read on a draft's every save and fixed once posted, as the
    // addresses are (models/einvoice/einvoiceBlock.ts). The field exists on
    // Vietnamese sales invoices only; elsewhere fyo does not run this.
    einvoiceSnapshot: {
      formula: async () => await einvoiceSnapshotFormula(this),
    },
    // Pacioli: the master-data accounts it posts to (postedAccounts.ts).
    discountAccount: {
      formula: async () => await discountAccountFormula(this),
      // Issue 212: after netTotal, which finds what a last return has left to
      // take. Before it, a draft opened to post read a rounding as a discount
      // and named an account its approval didn't have. It still runs on every
      // pass: the field is read-only.
      dependsOn: ['netTotal'],
    },
    loyaltyExpenseAccount: {
      formula: async () => await loyaltyExpenseAccountFormula(this),
    },
    loyaltyProgram: {
      formula: async () => {
        // Issue 201: a posted one keeps the program it posted with, though the
        // customer has left it or moved since (a return saves its sale again).
        if (this.keepsStoredAmounts) return this.loyaltyProgram ?? '';
        // And points go back to the program they were used in, wherever the
        // customer is now: its account and its use count are the sale's.
        if (
          this.isReturn &&
          this.redeemLoyaltyPoints &&
          this.returnAgainst &&
          !this.isOldPointsReturn
        )
          return ((await this.fyo.getValue(
            this.schemaName,
            this.returnAgainst,
            'loyaltyProgram'
          )) ?? '') as string;
        const partyDoc = await this.fyo.doc.getDoc(
          ModelNameEnum.Party,
          this.party
        );
        const loyaltyProgramName = partyDoc?.loyaltyProgram as string;

        if (!loyaltyProgramName) {
          return '';
        }

        return loyaltyProgramName;
      },
      dependsOn: ['party', 'name'],
    },
    availableLoyaltyPoints: {
      formula: async () => {
        if (!this.party) {
          return 0;
        }

        // Pacioli (#60, lead): as at the invoice's date, not today: the
        // program ended by then gives none, and otherwise the points the
        // core lets a redemption dated so take (redeemableLoyaltyPoints,
        // #16; Party.loyaltyPoints is today's balance, 0 once the program
        // ended, so a back-dated invoice showed none to redeem).
        const date = storedCalendarDate(this.date as Date | string);
        const loyaltyProgramName = this.loyaltyProgram as string;
        if (loyaltyProgramName) {
          const isExpiredAndMaxed = await isLoyaltyProgramExpiredAndMaxed(
            this.fyo,
            loyaltyProgramName,
            date ?? undefined
          );
          if (isExpiredAndMaxed) {
            return 0;
          }
          if (date) {
            return await redeemableLoyaltyPoints(this.fyo, this.party, date);
          }
        }

        const loyaltyPoints = await this.fyo.getValue(
          ModelNameEnum.Party,
          this.party,
          'loyaltyPoints'
        );
        return loyaltyPoints || 0;
      },
      dependsOn: ['party', 'loyaltyProgram', 'date'],
    },
    currency: {
      formula: async () => {
        const currency = (await this.fyo.getValue(
          'Party',
          this.party!,
          'currency'
        )) as string;

        if (!getIsNullOrUndef(currency)) {
          return currency;
        }
        return this.fyo.singles.SystemSettings!.currency as string;
      },
      dependsOn: ['party'],
    },
    exchangeRate: {
      formula: () => {
        if (
          this.currency ===
          (this.fyo.singles.SystemSettings?.currency ?? DEFAULT_CURRENCY)
        ) {
          return 1;
        }

        // Pacioli (#5): the caller gives the rate; never fetched online
        // (validate refuses a foreign invoice without one).
        if (this.exchangeRate && this.exchangeRate !== 1) {
          return this.exchangeRate;
        }

        return undefined;
      },
      dependsOn: ['party', 'currency'],
    },
    // Pacioli (WP1.1): the stored invoice discount is the one applied and
    // posted, i.e. rounded to the minor unit. No dependsOn: it re-applies on
    // every formula pass (also before sync and in approval projections) and
    // is idempotent; it returns undefined (no change) when nothing rounds.
    discountAmount: {
      formula: () => {
        if (
          this.keepsStoredAmounts ||
          !this.discountAmount ||
          this.minorUnitDecimals === undefined
        ) {
          return undefined;
        }

        return this.roundToMinorUnit(this.discountAmount);
      },
    },
    // Money formulas keep the stored value on a submitted invoice (undefined
    // = no change), see keepsStoredAmounts.
    // A return that completes its invoice takes the invoice's remaining
    // amounts (lead decision 2, getReturnCompletion).
    netTotal: {
      formula: async () => {
        if (this.keepsStoredAmounts) {
          return undefined;
        }

        this._afterTaxCompletionDiscount = undefined;
        // A return's shares read its lines' totals: theirs first (Refs #212;
        // discountAccount's formula did it while it ran before this one).
        await this.refreshLineTotals();
        await this.restoreReturnTerms();
        const completion = await this.getReturnCompletion();
        if (completion) {
          this.applyReturnCompletion(completion);
        } else {
          // Issue 395: read once, and only for this pass.
          this._lineEnds = { its: await lineEnds(this) };
          try {
            await takeLineAmountsLeft(this);
            await this.takeLineDiscountsLeft();
            await this.resetReturnDiscount();
          } finally {
            this._lineEnds = undefined;
          }
        }

        return this.getSum('items', 'amount', false);
      },
    },
    taxes: {
      formula: async () => {
        if (this.keepsStoredAmounts) {
          return undefined;
        }

        const completion = await this.getReturnCompletion();
        const summary = await this.computeTaxSummary();
        const { rows, errors } = completion
          ? this.completedTaxSummary(completion.taxes, summary)
          : summary;
        this._statedTaxErrors = errors;
        if (!completion)
          for (const { row, amount } of await taxRests(this, rows))
            row.amount = amount;
        return rows;
      },
    },
    grandTotal: {
      formula: async () => {
        if (this.keepsStoredAmounts) return undefined;
        // #122: the carve read by getGrandTotal, for these lines.
        await this.loadTaxBase();
        return await this.getGrandTotal();
      },
      dependsOn: ['loyaltyPoints'],
    },
    baseGrandTotal: {
      formula: async () => {
        if (this.keepsStoredAmounts) {
          return undefined;
        }

        // Pacioli (#5): a foreign invoice's company amount is what its
        // rounded ledger rows add up to. #122: they read the tax base.
        if (this.isMultiCurrency) {
          await this.loadTaxBase();
          return foreignBaseAmounts(this).total;
        }

        return (this.grandTotal as Money).mul(this.exchangeRate! ?? 1);
      },
      dependsOn: ['grandTotal', 'exchangeRate'],
    },
    outstandingAmount: {
      formula: async () => {
        if (this.submitted) {
          return;
        }
        // Pacioli (#5): a foreign credit note's outstanding is in the company
        // currency; it is set when it is applied (_applyReturnToOriginal).
        if (this.isReturn && this.isMultiCurrency) {
          return this.baseGrandTotal?.abs();
        }
        if (this.isReturn) {
          const sinvreturnedDoc = (await this.fyo.doc.getDoc(
            this.schemaName,
            this.returnAgainst
          )) as Invoice;
          if (sinvreturnedDoc.outstandingAmount?.isZero()) {
            return this.grandTotal?.abs();
          } else {
            const totalPaid = sinvreturnedDoc
              .grandTotal!.abs()
              .sub(sinvreturnedDoc.outstandingAmount!);

            const outstandingAmount = this.grandTotal!.abs();

            return outstandingAmount.lte(totalPaid)
              ? outstandingAmount
              : totalPaid;
          }
        }

        return this.baseGrandTotal;
      },
      dependsOn: ['discountAmount', 'discountPercent'],
    },
    stockNotTransferred: {
      formula: async () => {
        if (this.submitted) {
          return;
        }
        if (this.isReturn) {
          const sinvreturnedDoc = (await this.fyo.doc.getDoc(
            this.schemaName,
            this.returnAgainst
          )) as Invoice;

          if (leftToTransfer(sinvreturnedDoc) === 0) {
            return this.getStockNotTransferred();
          } else {
            return 0;
          }
        }

        return this.getStockNotTransferred();
      },
      dependsOn: ['items'],
    },
    makeAutoPayment: {
      formula: () => !!this.autoPaymentAccount,
      dependsOn: [],
    },
    makeAutoStockTransfer: {
      formula: () =>
        !!this.fyo.singles.AccountingSettings?.enableInventory &&
        !!this.autoStockTransferLocation,
      dependsOn: [],
    },
    isPricingRuleApplied: {
      formula: async (changed?: string) => {
        // Issue 311: a stored draft chooses its rules again only when its
        // lines or coupons change. Saved or posted as it is, it keeps the
        // prices that were shown and approved, whatever rule was made since.
        // Recording a rule below runs the formulas again, from inside this
        // one: without `_choosingRules` rules were recorded twice (313), and
        // in a save that never ended.
        const asked = changed === 'items' || changed === 'coupons';
        if (this._choosingRules || (this.inserted && !asked)) {
          return;
        }

        if (!this.fyo.singles.AccountingSettings?.enablePricingRule) {
          // Issue 15: off for the whole company, they leave a stored draft
          // whose lines change, as one rule that is switched off does.
          if (this.inserted && this.pricingRuleDetail?.length) {
            await this.clearReplacedRuleDiscounts([]);
            this._choosingRules = true;
            try {
              await this.appendPricingRuleDetail([]);
            } finally {
              this._choosingRules = false;
            }
          }
          return false;
        }

        const pricingRule = await this.getPricingRule();
        await this.clearReplacedRuleDiscounts(pricingRule ?? []);

        if (pricingRule) {
          this._choosingRules = true;
          try {
            await this.appendPricingRuleDetail(pricingRule);
          } finally {
            this._choosingRules = false;
          }
          return !!pricingRule;
        } else {
          this.pricingRuleDetail = [];
          return false;
        }
      },
      dependsOn: ['items', 'coupons'],
    },
  };

  getStockTransferred() {
    return (this.items ?? []).reduce(
      (acc, item) => (item.quantity ?? 0) - leftToTransfer(item) + acc,
      0
    );
  }

  getTotalQuantity() {
    return (this.items ?? []).reduce(
      (acc, item) => acc + (item.quantity ?? 0),
      0
    );
  }

  getStockNotTransferred() {
    return (this.items ?? []).reduce(
      (acc, item) => leftToTransfer(item) + acc,
      0
    );
  }

  getItemDiscountedAmounts() {
    let itemDiscountedAmounts = this.fyo.pesa(0);
    for (const item of this.items ?? []) {
      itemDiscountedAmounts = itemDiscountedAmounts.add(
        item.itemDiscountedTotal ?? item.amount!
      );
    }
    return itemDiscountedAmounts;
  }

  hidden: HiddenMap = {
    makeAutoPayment: () => {
      if (this.submitted) {
        return true;
      }

      return !this.autoPaymentAccount;
    },
    makeAutoStockTransfer: () => {
      if (this.submitted) {
        return true;
      }

      if (!this.fyo.singles.AccountingSettings?.enableInventory) {
        return true;
      }

      return !this.autoStockTransferLocation;
    },
    setDiscountAmount: () => true || !this.enableDiscounting,
    discountAmount: () =>
      true || !(this.enableDiscounting && !!this.setDiscountAmount),
    discountPercent: () =>
      true || !(this.enableDiscounting && !this.setDiscountAmount),
    discountAfterTax: () => !this.enableDiscounting,
    taxes: () => !this.taxes?.length,
    baseGrandTotal: () =>
      this.exchangeRate === 1 || this.baseGrandTotal!.isZero(),
    terms: () => !(this.terms || !(this.isSubmitted || this.isCancelled)),
    attachment: () =>
      !(this.attachment || !(this.isSubmitted || this.isCancelled)),
    backReference: () => !this.backReference,
    quote: () => !this.quote,
    // task u104 (#104 P6, d104's S4): only draft_late_fees sets it, on an
    // association's books; empty (every other company), it isn't shown.
    lateFeeFor: () => !this.get('lateFeeFor'),
    // task rsn: only a credit or debit note has a reason.
    returnReason: () => !this.isReturn,
    loyaltyProgram: () => !this.loyaltyProgram,
    availableLoyaltyPoints: () => !this.loyaltyProgram || this.isReturn,
    loyaltyPoints: () => !this.redeemLoyaltyPoints || this.isReturn,
    redeemLoyaltyPoints: () => {
      if (!this.loyaltyProgram || this.isReturn) {
        return true;
      }

      return (this.availableLoyaltyPoints ?? 0) <= 0;
    },
    coupons: () => this.isSubmitted && !this.coupons?.length,
    priceList: () =>
      !this.fyo.singles.AccountingSettings?.enablePriceList ||
      (!this.canEdit && !this.priceList),
    returnAgainst: () =>
      (this.isSubmitted || this.isCancelled) && !this.returnAgainst,
    pricingRuleDetail: () =>
      !this.fyo.singles.AccountingSettings?.enablePricingRule ||
      !this.pricingRuleDetail?.length,
  };

  static defaults: DefaultMap = {
    makeAutoPayment: (doc) =>
      doc instanceof Invoice && !!doc.autoPaymentAccount,
    makeAutoStockTransfer: (doc) =>
      !!doc.fyo.singles.AccountingSettings?.enableInventory &&
      doc instanceof Invoice &&
      !!doc.autoStockTransferLocation,
    numberSeries: (doc) => getNumberSeries(doc.schemaName, doc.fyo),
    terms: (doc) => {
      const defaults = doc.fyo.singles.Defaults;
      if (doc.schemaName === ModelNameEnum.SalesInvoice) {
        return defaults?.salesInvoiceTerms ?? '';
      }

      return defaults?.purchaseInvoiceTerms ?? '';
    },
    date: (doc) => companyTodayDate(doc.fyo),
  };

  static filters: FiltersMap = {
    party: (doc: Doc) => ({
      role: ['in', [doc.isSales ? 'Customer' : 'Supplier', 'Both']],
    }),
    account: (doc: Doc) => ({
      isGroup: false,
      accountType: doc.isSales ? 'Receivable' : 'Payable',
    }),
    numberSeries: (doc: Doc) => ({ referenceType: doc.schemaName }),
    priceList: (doc: Doc) => ({
      isEnabled: true,
      ...(doc.isSales ? { isSales: true } : { isPurchase: true }),
    }),
  };

  static createFilters: FiltersMap = {
    party: (doc: Doc) => ({
      role: doc.isSales ? 'Customer' : 'Supplier',
    }),
  };

  getCurrencies: CurrenciesMap = {
    baseGrandTotal: () => this.companyCurrency,
    outstandingAmount: () => this.companyCurrency,
  };
  /** An amount of this invoice's own currency, with that currency's sign. */
  formatOwn(amount: Money): string {
    return this.fyo.format(amount, this.fieldMap.grandTotal, this);
  }

  _getCurrency() {
    if (this.exchangeRate === 1) {
      return this.companyCurrency;
    }

    return this.currency ?? DEFAULT_CURRENCY;
  }
  _setGetCurrencies() {
    const currencyFields = this.schema.fields.filter(
      ({ fieldtype }) => fieldtype === FieldTypeEnum.Currency
    );

    for (const { fieldname } of currencyFields) {
      this.getCurrencies[fieldname] ??= this._getCurrency.bind(this);
    }
  }

  getPayment(): Payment | null {
    if (!this.isSubmitted) {
      return null;
    }

    const outstandingAmount = this.outstandingAmount;
    if (!outstandingAmount) {
      return null;
    }

    if (this.outstandingAmount?.isZero()) {
      return null;
    }

    let accountField: AccountFieldEnum = AccountFieldEnum.Account;
    let paymentType: PaymentTypeEnum = PaymentTypeEnum.Receive;
    let referenceType: 'SalesInvoice' | 'PurchaseInvoice';

    if (this.isSales) {
      referenceType = 'SalesInvoice';
      if (this.isReturn) {
        accountField = AccountFieldEnum.PaymentAccount;
        paymentType = PaymentTypeEnum.Pay;
      }
    } else {
      referenceType = 'PurchaseInvoice';
      accountField = AccountFieldEnum.PaymentAccount;
      paymentType = PaymentTypeEnum.Pay;

      if (this.isReturn) {
        accountField = AccountFieldEnum.Account;
        paymentType = PaymentTypeEnum.Receive;
      }
    }
    // Pacioli (Spike 03 / WP1.1): a refund pays the magnitude still owed on
    // the return (its outstanding amount is <= 0).
    // Issue 420: an old file's 177.8725 is paid by the whole 177.87.
    const open = outstandingAmount.abs();
    const [whole] = this.isMultiCurrency ? [] : wholeAmountsFor(this.fyo, open);
    const paymentAmount = whole ?? open;

    const data = {
      party: this.party,
      date: companyTodayDate(this.fyo).toISOString(),
      paymentType,
      amount: paymentAmount,
      [accountField]: this.account,
      referenceType,
      for: [
        {
          referenceType: this.schemaName,
          referenceName: this.name,
          amount: this.isReturn ? outstandingAmount.abs() : outstandingAmount,
        },
      ],
    };

    if (this.makeAutoPayment && this.autoPaymentAccount) {
      const autoPaymentAccount = this.isSales ? 'paymentAccount' : 'account';
      data[autoPaymentAccount] = this.autoPaymentAccount;
    }

    return this.fyo.doc.getNewDoc(ModelNameEnum.Payment, data) as Payment;
  }
  async getStockTransfer(isAuto = false): Promise<StockTransfer | null> {
    if (!this.isSubmitted) {
      return null;
    }

    let linkedEntries;

    if (this.returnAgainst) {
      const sinvDoc = (await this.fyo.doc.getDoc(
        ModelNameEnum.SalesInvoice,
        this.returnAgainst
      )) as SalesInvoice;

      linkedEntries = await getLinkedEntries(sinvDoc);
    }

    const itemVisibility = await getItemVisibility(this.fyo);

    if (!leftToTransfer(this) && itemVisibility === 'Inventory Items') {
      return null;
    }

    const schemaName = this.stockTransferSchemaName;
    const defaults = (this.fyo.singles.Defaults as Defaults) ?? {};
    let terms;
    let numberSeries;

    if (this.isSales) {
      terms = defaults.shipmentTerms ?? '';
      numberSeries = defaults.shipmentNumberSeries ?? undefined;
    } else {
      terms = defaults.purchaseReceiptTerms ?? '';
      numberSeries = defaults.purchaseReceiptNumberSeries ?? undefined;
    }

    // Issue 225: the goods move on the invoice's day (a company day, local
    // midnight as the other made-from documents), as a shipment drafted from
    // the invoice and the till's own do: costed, and in the period, of the
    // sale. Upstream (and #224) took today.
    const day =
      storedCalendarDate(this.date as Date | string | undefined) ??
      companyTodaySync(this.fyo);
    const data = {
      party: this.party,
      date: parseCalendarDate(day).toISOString(),
      terms,
      numberSeries,
      backReference: this.name,
      returnAgainst: linkedEntries ? linkedEntries.Shipment![0] : '',
      // Pacioli (#47, lead r28): a transfer made from an invoice keeps its
      // order, and each line its order line.
      ...(this.order ? { order: this.order } : {}),
    };

    let location = this.autoStockTransferLocation;
    if (!location) {
      location = this.fyo.singles.InventorySettings?.defaultLocation ?? null;
    }

    if (isAuto && !location) {
      return null;
    }

    const transfer = this.fyo.doc.getNewDoc(schemaName, data) as StockTransfer;
    const netCosts =
      this.schemaName === ModelNameEnum.PurchaseInvoice
        ? new Map(
            (await receiptLineAmounts(this)).map((x) => [x.row, x.posted])
          )
        : null;
    /** What a unit of a line comes in or goes out at. */
    const rateOf = (row: InvoiceItem) => {
      // Issue 280: a receipt or shipment is in the company's currency, so a
      // foreign invoice's price is converted at any rate. Upstream did so only
      // above 1: 1,000 USD at 0.79 on GBP books came into stock at 1,000 GBP.
      // An invoice in the company's currency posts unconverted, whatever rate
      // is stored on it.
      const rate = row.rate as Money;
      // Issue 221: a Vietnamese purchase line's discount before tax lowers
      // what it posts to goods received not yet invoiced (3389). Its goods
      // come in at that net cost per unit, so the account clears and the
      // stock is at cost from the start. Not rounded: rates keep 11
      // decimals, and × quantity gives the line back. Issue 287: with the
      // line's VAT, when the company can't deduct it.
      const net = netCosts?.get(row.name as string);
      if (net && row.quantity) return net.div(String(row.quantity));
      return this.isMultiCurrency && this.exchangeRate
        ? inBooks(rate, this.exchangeRate)
        : rate;
    };
    // Issue 415: of one item at several prices, those that came are off the
    // line at their price.
    const left = await leftToReceive(
      this,
      new Map((this.items ?? []).map((r) => [r.name as string, rateOf(r)]))
    );

    for (const row of this.items ?? []) {
      if (!row.item) {
        continue;
      }

      const itemDoc = (await row.loadAndGetLink('item')) as Item;
      if (isAuto && (itemDoc.hasBatch || itemDoc.hasSerialNumber)) {
        continue;
      }

      const isFreeItem = row.isFreeItem ?? false;
      if (isFreeItem) {
        await transfer.append('items', {
          item: row.item,
          quantity: row.quantity,
          location,
          rate: this.fyo.pesa(0),
          batch: row.batch || null,
          description: row.description,
          hsnCode: row.hsnCode,
          isFreeItem,
          ...(row.orderItem ? { orderItem: row.orderItem } : {}),
          // #42 P2: the line's cost centre and project, when set.
          ...(row.costCenter ? { costCenter: row.costCenter } : {}),
          ...(row.project ? { project: row.project } : {}),
        });
        continue;
      }

      let quantity;
      if (itemDoc.trackItem) {
        quantity = left.get(row.name as string) ?? leftToTransfer(row);
      } else {
        quantity = row.quantity;
      }

      const item = row.item;
      const batch = row.batch || null;
      const description = row.description;
      const hsnCode = row.hsnCode;
      const rate = rateOf(row);

      if (!quantity && itemVisibility === 'Inventory Items') {
        continue;
      }

      if (isAuto) {
        const stock =
          (await this.fyo.db.getStockQuantity(
            item,
            location!,
            undefined,
            data.date
          )) ?? 0;

        if (stock < (quantity as number)) {
          continue;
        }
      }

      await transfer.append('items', {
        item,
        quantity,
        location,
        rate,
        batch,
        description,
        hsnCode,
        ...(row.orderItem ? { orderItem: row.orderItem } : {}),
        // #42 P2: the line's cost centre and project, when set.
        ...(row.costCenter ? { costCenter: row.costCenter } : {}),
        ...(row.project ? { project: row.project } : {}),
      });
    }

    if (!transfer.items?.length) {
      return null;
    }

    return transfer;
  }

  async beforeSync(): Promise<void> {
    await super.beforeSync();
    await keepInvoiceNowSystemFields(this);
    await this.keepPostedDiscounting();
    // Posted, it keeps its free goods and its coupons, whatever its rules and
    // codes are now.
    if (this.isStoredPosted) return;

    if (this.pricingRuleDetail?.length) {
      await this.applyProductDiscount();
    } else {
      this.clearFreeItems();
    }

    // Pacioli (#15, verifier-2 r25 item 2): a code dropped here (its own
    // limits no longer met, say a minimum on the grand total its rule just
    // lowered) takes its rule with it. The rule was chosen before the drop
    // and the pre-sync formulas skip a set isPricingRuleApplied, so Frappe
    // Books saved the coupon-only rule with none of its codes. Drafts only.
    const codes = this.coupons?.length ?? 0;
    // Issue 325: not when a till sale posts at the price its customer paid.
    if (!isKeepingCoupons(this))
      await removeUnusedCoupons(this as SalesInvoice);
    if (!this.submitted && (this.coupons?.length ?? 0) !== codes) {
      await this._applyFormula('coupons');
    }
    // Issue 15: null means that no price rule applies (any more). A save passes
    // over a table that is null, and the old rule's row would stay stored.
    if (this.inserted && this.pricingRuleDetail === null)
      this.pricingRuleDetail = [];
  }

  async beforeCancel(): Promise<void> {
    await this.assertNothingStands();
  }

  /**
   * Refuses while something stands that has to be cancelled before this
   * invoice. Reads only. `without` (`<schema>:<name>`): as if those were
   * cancelled already.
   */
  async assertNothingStands(without?: Set<string>): Promise<void> {
    await assertInvoiceNowCancellable(this);
    await super.beforeCancel();
    await this._validateStockTransferCancelled(without);
    await this._validateHasLinkedReturnInvoices(without);
    // Issue 343: not a debit note whose units are billed again.
    await assertNotBilledAgain(this, without);
    // Issue 201: not when the points it gave back have been used since.
    const spent = await returnedPointsSpentWords(this);
    if (spent) throw new ValidationError(spent);
    // Pacioli (Spike 06 WP10): a journal entry that settles it is cancelled
    // first (its other lines are not this invoice's to reverse).
    await assertNotSettledByJournalEntry(this);
    // Issue 353: nor while an entry corrects what moved of its held tax.
    await assertNoHeldTaxCorrection(this);
    // Pacioli (#38): not while a schedule spreading it has posted allocations.
    await assertNoPostedAllocations(this);
    // Pacioli (#114 round 2): not while its e-invoice is issued or may be.
    await assertCancellableEInvoice(this);
    // #90 (core2 r169b): not when a restriction it gave to has since been
    // used, as for a journal entry.
    await assertRestrictionCancelAllowed(this);
  }

  async beforeDelete(): Promise<void> {
    await super.beforeCancel();
    await this._validateStockTransferCancelled();
    await this._deleteCancelledStockTransfers();
  }

  async _deleteCancelledStockTransfers() {
    const schemaName = this.stockTransferSchemaName;
    const transfers = await this._getLinkedStockTransferNames(true);

    for (const { name } of transfers) {
      const st = await this.fyo.doc.getDoc(schemaName, name);
      await st.delete();
    }
  }

  async _validateStockTransferCancelled(without?: Set<string>) {
    const schemaName = this.stockTransferSchemaName;
    const transfers = (await this._getLinkedStockTransferNames(false)).filter(
      ({ name }) => !without?.has(`${schemaName}:${name}`)
    );
    if (!transfers?.length) {
      return;
    }

    const names = transfers.map(({ name }) => name).join(', ');
    const label = this.fyo.schemaMap[schemaName]?.label ?? schemaName;
    throw new StandsFirstError(
      this.fyo.t`Cannot cancel ${this.schema.label} ${this
        .name!} because of the following ${label}: ${names}`,
      refsOf(
        schemaName,
        transfers.map(({ name }) => name)
      )
    );
  }

  async _getLinkedStockTransferNames(cancelled: boolean) {
    const name = this.name;
    if (!name) {
      throw new ValidationError(`Name not found for ${this.schema.label}`);
    }

    const schemaName = this.stockTransferSchemaName;
    const transfers = (await this.fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { backReference: this.name!, cancelled },
    })) as { name: string }[];
    return transfers;
  }

  async getLinkedPayments() {
    if (!this.hasLinkedPayments) {
      return [];
    }

    const paymentFors = (await this.fyo.db.getAllRaw('PaymentFor', {
      fields: ['parent', 'amount'],
      filters: { referenceName: this.name!, referenceType: this.schemaName },
    })) as { parent: string; amount: string }[];

    const payments = (await this.fyo.db.getAllRaw('Payment', {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { name: ['in', paymentFors.map((p) => p.parent)] },
    })) as {
      name: string;
      date: string;
      submitted: number;
      cancelled: number;
    }[];

    // Pacioli (Spike 06 WP10): and the journal entries whose lines settle
    // it (models/baseModels/JournalEntry/journalReference.ts), one item per
    // entry. Each item names its schemaName.
    const journalLines = (await this.fyo.db.getAllRaw(
      ModelNameEnum.JournalEntryAccount,
      {
        fields: ['parent', 'debit', 'credit'],
        filters: { referenceName: this.name!, referenceType: this.schemaName },
      }
    )) as { parent: string; debit?: string; credit?: string }[];
    const journalAmounts = new Map<string, Money>();
    for (const line of journalLines) {
      journalAmounts.set(
        line.parent,
        (journalAmounts.get(line.parent) ?? this.fyo.pesa(0)).add(
          (this.isSales ? line.credit : line.debit) ?? 0
        )
      );
    }
    const journalEntries = journalAmounts.size
      ? ((await this.fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name', 'date', 'submitted', 'cancelled'],
          filters: { name: ['in', [...journalAmounts.keys()]] },
        })) as {
          name: string;
          date: string;
          submitted: number;
          cancelled: number;
        }[])
      : [];

    return [
      ...joinMapLists(payments, paymentFors, 'name', 'parent').map((j) => ({
        schemaName: ModelNameEnum.Payment as string,
        name: j.name,
        date: new Date(j.date),
        submitted: !!j.submitted,
        cancelled: !!j.cancelled,
        amount: this.fyo.pesa(j.amount),
      })),
      ...journalEntries.map((e) => ({
        schemaName: ModelNameEnum.JournalEntry as string,
        name: e.name,
        date: new Date(e.date),
        submitted: !!e.submitted,
        cancelled: !!e.cancelled,
        amount: journalAmounts.get(e.name)!,
      })),
    ].sort((a, b) => a.date.valueOf() - b.date.valueOf());
  }

  async getLinkedStockTransfers() {
    if (!this.hasLinkedTransfers) {
      return [];
    }

    const schemaName = this.stockTransferSchemaName;
    const transfers = (await this.fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'submitted', 'cancelled'],
      filters: { backReference: this.name! },
    })) as {
      name: string;
      date: string;
      submitted: number;
      cancelled: number;
    }[];

    const itemSchemaName = schemaName + 'Item';
    const transferItems = (await this.fyo.db.getAllRaw(itemSchemaName, {
      fields: ['parent', 'quantity', 'location', 'amount'],
      filters: {
        parent: ['in', transfers.map((t) => t.name)],
        item: ['in', this.items!.map((i) => i.item!)],
      },
    })) as {
      parent: string;
      quantity: number;
      location: string;
      amount: string;
    }[];

    return joinMapLists(transfers, transferItems, 'name', 'parent')
      .map((j) => ({
        name: j.name,
        date: new Date(j.date),
        submitted: !!j.submitted,
        cancelled: !!j.cancelled,
        amount: this.fyo.pesa(j.amount),
        location: j.location,
        quantity: j.quantity,
      }))
      .sort((a, b) => a.date.valueOf() - b.date.valueOf());
  }

  async addItem(name: string) {
    return await addItem(name, this);
  }

  async appendPricingRuleDetail(
    applicablePricingRule: ApplicablePricingRules[]
  ) {
    await this.set('pricingRuleDetail', null);

    // Issue 322: all rows at once. Each append runs the formulas of every line.
    if (applicablePricingRule.length) {
      await this.set(
        'pricingRuleDetail',
        applicablePricingRule.map((doc) => ({
          referenceName: doc.pricingRule.name as string,
          referenceItem: doc.applyOnItem,
        }))
      );
    }
  }

  /**
   * Pacioli (#15, verifier-2 W5 and r25 item 1): a line whose rule is
   * replaced (a coupon added after it) or dropped loses the discount the old
   * rule put on it, an amount off or a percentage, while the line still
   * carries that rule's figure. Frappe Books left it, so a line whose rule
   * became a rate rule kept the old rule's 10 % or 5.00 off. Judged from the
   * stored rule rows, so it holds after a reload too; a discount that
   * differs from the old rule's (entered by hand) is left. Assigned, not
   * set(): set() would run these formulas again from inside this one.
   */
  async clearReplacedRuleDiscounts(next: ApplicablePricingRules[]) {
    for (const line of this.items ?? []) {
      if (line.isFreeItem || !line.item) {
        continue;
      }
      const old = this.pricingRuleDetail?.find(
        (d) => d.referenceItem === line.item
      )?.referenceName;
      const now = next.find((r) => r.applyOnItem === line.item)?.pricingRule
        .name;
      if (!old || old === now) {
        continue;
      }
      const rule = (await this.fyo.doc.getDoc(
        ModelNameEnum.PricingRule,
        old
      )) as PricingRule;
      if (rule.discountType !== 'Price Discount') {
        continue;
      }
      if (
        rule.priceDiscountType === 'percentage' &&
        (line.itemDiscountPercent ?? 0) !== 0 &&
        line.itemDiscountPercent === rule.discountPercentage
      ) {
        line.itemDiscountPercent = 0;
      }
      if (
        rule.priceDiscountType === 'amount' &&
        !(line.itemDiscountAmount ?? this.fyo.pesa(0)).isZero() &&
        rule.discountAmount &&
        line.itemDiscountAmount!.eq(rule.discountAmount)
      ) {
        line.itemDiscountAmount = this.fyo.pesa(0);
      }
    }
  }

  clearFreeItems() {
    if (this.pricingRuleDetail?.length || !this.items || this.isReturn) {
      return;
    }

    for (const item of this.items) {
      if (item.isFreeItem) {
        this.items = this.items?.filter(
          (invoiceItem) => invoiceItem.name !== item.name
        );
      }
    }
  }

  async applyProductDiscount() {
    if (!this.items || (await this.ignorePricingRules())) {
      return;
    }

    if (!this.isReturn) {
      this.items = this.items.filter((item) => !item.isFreeItem);
    }

    // Issue 313: once for each item, from all its lines, as its rule is
    // chosen. By line, an item on two lines gave the goods twice.
    const given = new Set<string>();
    for (const item of this.items) {
      if (!item.item || given.has(item.item)) {
        continue;
      }
      given.add(item.item);

      const pricingRuleDetailForItem = this.pricingRuleDetail?.filter(
        (doc) => doc.referenceItem === item.item
      );

      if (!pricingRuleDetailForItem?.length) {
        continue;
      }

      const pricingRuleDoc = (await this.fyo.doc.getDoc(
        ModelNameEnum.PricingRule,
        pricingRuleDetailForItem[0].referenceName
      )) as PricingRule;

      if (pricingRuleDoc.discountType === 'Price Discount') {
        continue;
      }

      const appliedItems = pricingRuleDoc.appliedItems?.map((doc) => doc.item);
      if (!appliedItems?.includes(item.item)) {
        continue;
      }

      const { quantity, amount } = await pricingRuleBasis(this, item);
      const canApplyPRLOnItem = canApplyPricingRule(
        pricingRuleDoc,
        this.date as Date,
        quantity,
        amount
      );

      if (!canApplyPRLOnItem) {
        continue;
      }

      let roundFreeItemQuantity = pricingRuleDoc.freeItemQuantity as number;

      if (pricingRuleDoc.isRecursive) {
        roundFreeItemQuantity =
          quantity / (pricingRuleDoc.recurseEvery as number);
      }

      if (pricingRuleDoc.roundFreeItemQty) {
        roundFreeItemQuantity = roundFreeItemQty(
          roundFreeItemQuantity,
          'floor'
        );
      }

      // Too few for the first free one: none yet.
      if (pricingRuleDoc.isRecursive && roundFreeItemQuantity <= 0) {
        continue;
      }

      if (roundFreeItemQuantity <= 0) {
        throw new ValidationError(
          t`Free item "${
            pricingRuleDoc.freeItem as string
          }" was not added due to zero
           quantity`
        );
      }

      const freeItem = pricingRuleDoc.freeItem as string;
      const itemQtyMap = await getItemQtyMap(this as SalesInvoice);
      const availableQty = itemQtyMap[freeItem]?.availableQty ?? 0;

      if (availableQty < roundFreeItemQuantity) {
        continue;
      }

      await this.append('items', {
        item: freeItem,
        quantity: roundFreeItemQuantity,
        isFreeItem: true,
        pricingRule: pricingRuleDoc.title,
        unit: pricingRuleDoc.freeItemUnit,
      });
    }
  }

  async ignorePricingRules(): Promise<boolean> {
    const posProfileName = this.fyo.singles.POSSettings?.posProfile as string;

    if (posProfileName) {
      const posProfile = await this.fyo.doc.getDoc(
        ModelNameEnum.POSProfile,
        posProfileName
      );

      if (posProfile) {
        return posProfile.ignorePricingRule as boolean;
      }
    }

    return !!this.fyo.singles.POSSettings?.ignorePricingRule;
  }

  async getPricingRuleDocNames(
    item: SalesInvoiceItem,
    sinvDoc: SalesInvoice
  ): Promise<string[]> {
    const docs = (await sinvDoc.fyo.db.getAll(ModelNameEnum.PricingRuleItem, {
      fields: ['parent'],
      filters: {
        item: item.item as string,
        unit: item.unit as string,
      },
    })) as PricingRuleItem[];

    return docs.map((doc) => doc.parent) as string[];
  }

  async getPricingRule(): Promise<ApplicablePricingRules[] | undefined> {
    // Issue 314: a return keeps the prices of its sale. A rule made since
    // would change what is given back.
    if (this.isReturn) return;
    if (await this.ignorePricingRules()) {
      return;
    }
    if (!this.isSales || !this.items) {
      return;
    }

    const pricingRules: ApplicablePricingRules[] = [];

    for (const item of this.items) {
      if (item.isFreeItem) {
        continue;
      }

      const pricingRuleDocNames = await this.getPricingRuleDocNames(
        item,
        this as SalesInvoice
      );

      if (!pricingRuleDocNames.length) {
        continue;
      }

      // Pacioli (#15, lead core2-task r8 add): the candidates are decided
      // once (pricingRuleCandidates): a coupon-only rule only with one of
      // its own codes on the invoice. Frappe Books checked a coupon only
      // when the top-priority rule was coupon-based, so a coupon-only rule
      // applied with no code once a higher rule failed its conditions, and a
      // coupon-only top rule without its code blocked every lower rule.
      const pricingRuleDocsForItem = await pricingRuleCandidates(
        this,
        pricingRuleDocNames
      );

      // The same basis as the line's rule (pricingRuleBasis).
      const basis = await pricingRuleBasis(this, item);

      const filtered = filterPricingRules(
        this as SalesInvoice,
        pricingRuleDocsForItem,
        basis.quantity,
        basis.amount
      );

      if (!filtered || !filtered.length) {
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
    }

    return pricingRules;
  }

  async _validatePricingRule() {
    if (!this.fyo.singles.AccountingSettings?.enablePricingRule) {
      return;
    }

    if (!this.items) {
      return;
    }
    await this.getPricingRule();
  }
}

/* Pacioli (Spike 03): return allocation, shared by getReturnableQuantities,
 * validateReturnQuantities and getReturnCompletion. */

export interface ReturnCompletion {
  /** Per line of the return, negative. */
  lineAmounts: Money[];
  taxes: { account: string; rate: number; amount: Money; idx: number }[];
  /** Magnitude of the return's total discount. */
  discount: Money;
  /** Issue 192: per line, what is left of its own discount. Magnitudes. */
  lineDiscounts: Money[];
  /**
   * Issue 384: set where each line goes by its net (netsToReturn): what the
   * returns before gave too much or too little of, that no line here can take.
   */
  stranded?: Money;
  /** The accountant's entries that are counted in it (linkedEntries.ts). */
  linked?: LinkedEntries;
  /** Issue 384: worked out with what changed lines did (completionAsPosted). */
  sinceMoved?: true;
}

interface AllocLine {
  item: string;
  rate: Money;
  quantity: number;
  amount: Money;
  /** #42 (lead core-task r70): the line's cost centre and project, or null. */
  costCenter: string | null;
  project: string | null;
  /** #171: the line's tax template, or null. */
  tax: string | null;
  /** #173: the line's own discount, as stored, or null (lineDiscountOf). */
  discount: LineDiscount | null;
  /** Issue 457: the batch its goods are of, or null. */
  batch: string | null;
  /** Issue 192: the currency's minor unit, what one amount rounds by. */
  unit?: Money;
}

/**
 * #173 (task ld1): a line's own discount as stored: a percentage, or an
 * amount off each unit (setItemDiscountAmount; per unit since #133), before
 * or after tax as the whole document is. Null when the line takes none: a
 * zero or empty percentage or amount, or a legacy line with neither field.
 * Magnitudes: a return's line may carry a negative percentage. Read from
 * the stored fields, not today's discounting setting: a note's lines are
 * copies of its invoice's, so the two agree whatever the setting is now,
 * and switching it doesn't move the count of documents already posted.
 */
interface LineDiscount {
  kind: 'percent' | 'amount';
  value: Money | number;
}

function lineDiscountOf(row: {
  setItemDiscountAmount?: unknown;
  itemDiscountAmount?: unknown;
  itemDiscountPercent?: unknown;
}): LineDiscount | null {
  if (row.setItemDiscountAmount) {
    const amount = row.itemDiscountAmount as Money | undefined | null;
    return amount && !amount.isZero()
      ? { kind: 'amount', value: amount.abs() }
      : null;
  }
  const percent = Math.abs(Number(row.itemDiscountPercent ?? 0) || 0);
  return percent ? { kind: 'percent', value: percent } : null;
}

function sameDiscount(a: LineDiscount | null, b: LineDiscount | null) {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  return a.kind === 'amount'
    ? (a.value as Money).eq(b.value as Money)
    : a.value === b.value;
}

/**
 * Issue 192: whether `mine`, an amount off each unit, is what a completion
 * made of the invoice line's discount `theirs` (Invoice.applyReturnCompletion):
 * the same, but for the rounding of the returns before it. An invoice's own
 * amount off each unit leaves such rounding only after part of a unit came
 * back, and then not in whole minor units; any other difference is a change.
 * Exactly the same money is not a completion's, which leaves such a line as
 * it is: someone typed it.
 */
function isRemainder(
  theirs: LineDiscount | null,
  mine: LineDiscount | null,
  rate: Money,
  quantity: number,
  rounding?: Money
): boolean {
  if (!rounding || !theirs || mine?.kind !== 'amount') return false;
  if (theirs.kind === 'amount' && isWholeMinorUnits(mine.value as Money, 2)) {
    return false;
  }
  const each =
    theirs.kind === 'amount'
      ? (theirs.value as Money)
      : rate.abs().percent(theirs.value as number);
  const gap = (mine.value as Money).sub(each).abs().mul(Math.abs(quantity));
  return !gap.isZero() && gap.lte(rounding);
}

/** A line's cost centre or project as an allocation key: '' and null are none. */
function dimensionOf(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

interface Allocation {
  lines: AllocLine[];
  remaining: number[];
  remainingAmount: Money[];
  /** Issue 192: the returns counted so far. */
  returns: number;
}

/**
 * Task w1216: what a stored document posted as discount, signed as
 * getTotalDiscount (a return's is negative, unless its discount went the
 * other way round): net + Σ tax − grand.
 */
function postedDiscountSigned(invoice: Invoice): Money {
  const zero = invoice.fyo.pesa(0);
  return (invoice.taxes ?? [])
    .reduce((a, tax) => a.add(tax.amount ?? zero), invoice.netTotal ?? zero)
    .sub(invoice.grandTotal ?? zero);
}

/** A line's discount fields. */
type LineDiscountFields = Pick<
  InvoiceItem,
  'setItemDiscountAmount' | 'itemDiscountAmount' | 'itemDiscountPercent'
>;

/** The line discounts `invoice` gives on `taken`, before tax, unrounded. */
function lineDiscountsOn(
  invoice: Invoice,
  taken: { line: number; quantity: number }[]
): Money {
  return taken.reduce((sum, { line, quantity }) => {
    const item = invoice.items?.[line];
    const own = item && lineDiscountOf(item);
    if (!own) return sum;
    const each =
      own.kind === 'amount'
        ? (own.value as Money)
        : (item.rate ?? invoice.fyo.pesa(0)).percent(own.value as number);
    return sum.add(each.mul(quantity));
  }, invoice.fyo.pesa(0));
}

/**
 * Issue 201: the discount alone: without the points' row, which net + tax -
 * total holds too. With it for an old draft return `of` it (isOldPointsReturn).
 */
async function postedOwnDiscount(
  invoice: Invoice,
  of: Invoice
): Promise<Money> {
  const all = postedDiscount(invoice);
  return of.isOldPointsReturn ? all : all.sub(await invoice.postedPointsRow());
}

/** Magnitude of the discount `invoice` posted, from its stored totals. */
function postedDiscount(invoice: Invoice): Money {
  const zero = invoice.fyo.pesa(0);
  return (invoice.taxes ?? [])
    .reduce((a, tax) => a.add(tax.amount ?? zero), invoice.netTotal ?? zero)
    .sub(invoice.grandTotal ?? zero)
    .abs();
}

/**
 * #167 piece 2 (task tb1): Invoice.loadPostedDiscounting's answer for a posted
 * invoice, by Invoice.storedStateKey (its stored totals don't change while it
 * stays as stored).
 */
const postedDiscountingCache = new Map<string, boolean>();

/** Invoice.postedBases, by Invoice.storedStateKey. */
const postedBasesCache = new Map<string, Money[]>();
const postedWayCache = new Map<string, TaxBaseState['way']>();
const postedLedgerWayCache = new Map<string, TaxBaseState['way'] | null>();

/** What a return's line takes of an invoice line, and of its discount share. */
interface DiscountPart {
  line: number;
  quantity: number;
  share: bigint;
}

/** Invoice.returnDiscountParts of a posted return, by Invoice.storedStateKey. */
const discountPartsCache = new Map<string, DiscountPart[][]>();

/** Parts of a minor unit, and of a quantity, kept while shares are split. */
const PART_SCALE = 1_000_000n;

/** `amount` × `quantity` / `of`, in PART_SCALE parts of a minor unit. */
function scaledPart(amount: bigint, quantity: number, of: number): bigint {
  const whole = BigInt(Math.round(of * 1e6));
  if (whole <= 0n) return 0n;
  return (amount * PART_SCALE * BigInt(Math.round(quantity * 1e6))) / whole;
}

/** The same in whole minor units, rounded half up. */
const roundedPart = (amount: bigint, quantity: number, of: number) =>
  (2n * scaledPart(amount, quantity, of) + PART_SCALE) / (2n * PART_SCALE);

/** Where the returns of an invoice are with its lines' discount shares. */
interface DiscountSplitState {
  /** By invoice line: its share, and the quantity sold. */
  shares: bigint[];
  sold: number[];
  /** What is left of the quantity, and what was given of the share. */
  left: number[];
  given: bigint[];
}

/** What a return's lines take (Invoice.returnDiscountParts); `so` moves on. */
function splitDiscountParts(
  so: DiscountSplitState,
  takes: { line: number; quantity: number }[][]
): DiscountPart[][] {
  const { shares, sold, left, given } = so;
  const parts = takes.map((list) =>
    list.map((take) => ({ ...take, share: 0n }))
  );
  const last: DiscountPart[] = [];
  const some: DiscountPart[] = [];
  for (const p of parts.flat()) {
    left[p.line] -= p.quantity;
    (left[p.line] <= 1e-9 ? last : some).push(p);
  }
  const exact = some.map((p) =>
    scaledPart(shares[p.line], p.quantity, sold[p.line])
  );
  const sum = exact.reduce((a, b) => a + b, 0n);
  const split = largestRemainderSplit(
    (2n * sum + PART_SCALE) / (2n * PART_SCALE),
    exact
  );
  some.forEach((p, i) => {
    p.share = split[i];
    given[p.line] += split[i];
  });
  for (const p of last) {
    p.share = shares[p.line] - given[p.line];
    given[p.line] += p.share;
  }
  return parts;
}

/** Invoice.postedPointsRow, by Invoice.storedStateKey. */
const postedPointsRowCache = new Map<string, Money>();

/**
 * Task pd1: forget every cached posted reading (postedDiscounting.ts, after
 * it stores values: they don't change `modified`, the caches' key).
 */
export function clearPostedReadingCaches(): void {
  postedDiscountingCache.clear();
  postedBasesCache.clear();
  postedWayCache.clear();
  postedLedgerWayCache.clear();
  postedPointsRowCache.clear();
  discountPartsCache.clear();
  postedLinesCache.clear();
}

/** Task pd1: the stored values of Invoice.postedDiscounting. */
export type PostedDiscountingValue = 'On' | 'Off' | 'Unknown';

/** A stored value as one of those, or null (empty or anything else). */
export function postedDiscountingValueOf(
  value: unknown
): PostedDiscountingValue | null {
  return value === 'On' || value === 'Off' || value === 'Unknown'
    ? value
    : null;
}

/**
 * Task ly1: a stored `postedLoyaltyValue` as Money: undefined when it is
 * empty, `Unknown` or not a decimal.
 */
export function postedLoyaltyValueOf(
  fyo: Fyo,
  value: unknown
): Money | undefined {
  return typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)
    ? fyo.pesa(value)
    : undefined;
}

function invoiceLinesOf(invoice: Invoice): AllocLine[] {
  return (invoice.items ?? []).map((row) => ({
    item: row.item as string,
    rate: row.rate ?? invoice.fyo.pesa(0),
    quantity: Math.abs(row.quantity ?? 0),
    amount: (row.amount ?? invoice.fyo.pesa(0)).abs(),
    costCenter: dimensionOf(row.costCenter),
    project: dimensionOf(row.project),
    tax: dimensionOf(row.tax),
    discount: lineDiscountOf(row),
    batch: dimensionOf(row.batch),
    unit: invoice.minorUnit,
  }));
}

function returnLinesOf(ret: Invoice): AllocLine[] {
  return invoiceLinesOf(ret);
}

/** invoiceLinesOf of a posted document, by Invoice.storedStateKey. */
const postedLinesCache = new Map<string, AllocLine[]>();

/**
 * invoiceLinesOf, kept for a posted document: its lines don't change, and a
 * return's shares read those of its sale and of every return before it.
 * Allocation only reads them.
 */
function postedLinesOf(doc: Invoice): AllocLine[] {
  if (!doc.keepsStoredAmounts || !doc.modified) return invoiceLinesOf(doc);
  const key = doc.storedStateKey();
  const hit = postedLinesCache.get(key);
  if (hit) return hit;
  const lines = invoiceLinesOf(doc);
  if (postedLinesCache.size >= 5000) postedLinesCache.clear();
  postedLinesCache.set(key, lines);
  return lines;
}

function newAllocation(lines: AllocLine[]): Allocation {
  return {
    lines,
    remaining: lines.map((l) => l.quantity),
    remainingAmount: lines.map((l) => l.amount),
    returns: 0,
  };
}

/**
 * Takes `returnLines` off the invoice lines still remaining, in line order:
 * - **P1:** the same item, rate, cost centre and project (#42, lead
 *   core-task r70: one item on two lines with different centres is two
 *   lines to return; no centre matches no centre);
 * - **P2** (counting only): the same item and rate, any centre and project;
 * - **P3** (counting only): the same item, any rate.
 *
 * #171 (task rl1): each step takes the lines with the return line's own
 * tax template first, then any template (no template matches no template
 * first). One item on two lines at one price, standard-rated and
 * zero-rated, is two lines to return, as two centres are; lines of one
 * template count exactly as before.
 *
 * The return being checked or completed is `strict`: P1 only. Each of its
 * lines returns units of invoice lines with its own rate (lead decision 3,
 * "on that invoice line"; core-verify r3 R6) and its own centre and
 * project, so a note can't take another centre's units while posting to
 * its own. P2 and P3 count returns already submitted that P1 can't place
 * (legacy notes, a line edited by hand). Each return line's amount is taken
 * off in proportion to the quantity taken.
 */
function allocateReturnLines(
  state: Allocation,
  returnLines: AllocLine[],
  strict = false
) {
  state.returns++;
  const left = returnLines.map((r) => r.quantity);
  const leftAmount = returnLines.map((r) => r.amount);
  const takes: { line: number; quantity: number }[][] = returnLines.map(
    () => []
  );

  const pass = (
    sameRate: boolean,
    sameDimensions: boolean,
    sameTax: boolean,
    sameDisc: boolean,
    sameBatch: boolean
  ) => {
    returnLines.forEach((ret, j) => {
      state.lines.forEach((line, i) => {
        // Issue 456: what binary fractions leave of a line isn't a unit of it.
        if (
          left[j] <= NOTHING_LEFT ||
          state.remaining[i] <= NOTHING_LEFT ||
          line.item !== ret.item
        ) {
          return;
        }

        if (sameRate && !line.rate.eq(ret.rate)) {
          return;
        }

        if (
          sameDimensions &&
          (line.costCenter !== ret.costCenter || line.project !== ret.project)
        ) {
          return;
        }

        if (sameTax && line.tax !== ret.tax) {
          return;
        }

        if (sameBatch && line.batch !== ret.batch) {
          return;
        }

        if (
          sameDisc &&
          !sameDiscount(line.discount, ret.discount) &&
          !isRemainder(
            line.discount,
            ret.discount,
            line.rate,
            ret.quantity,
            line.unit?.mul(state.returns)
          )
        ) {
          return;
        }

        const quantity = Math.min(state.remaining[i], left[j]);
        // The last share takes what is left, so the shares add up exactly.
        const amount =
          quantity >= left[j] - NOTHING_LEFT
            ? leftAmount[j]
            : ret.amount.mul(quantity).div(ret.quantity);
        state.remaining[i] -= quantity;
        state.remainingAmount[i] = state.remainingAmount[i].sub(amount);
        left[j] -= quantity;
        leftAmount[j] = leftAmount[j].sub(amount);
        takes[j].push({ line: i, quantity });
      });
    });
  };

  // #171: each step first takes the lines with the return line's own tax
  // template, so one item on a standard-rate and a zero-rate line at one
  // price returns each line's own units (a zero-rate return took the
  // standard-rate line's, and the note completing the sale lost its tax).
  // #173: then, within the template, the lines with the return line's own
  // discount, so one item on a line without a discount and a line at 10% off
  // returns each line's own units (the note completing the sale was not
  // exact).
  // Issue 457: last, of lines alike in all of that, the one with the return
  // line's own batch, so a note names the batch whose goods went back.
  const inBatches = state.lines.some((line) => line.batch);
  const step = (sameRate: boolean, sameDimensions: boolean) => {
    for (const sameTax of [true, false])
      for (const sameDisc of [true, false])
        for (const sameBatch of inBatches ? [true, false] : [false])
          pass(sameRate, sameDimensions, sameTax, sameDisc, sameBatch);
  };
  step(true, true);
  if (!strict) {
    step(true, false);
    step(false, false);
  }
  return { leftover: left, takes };
}
