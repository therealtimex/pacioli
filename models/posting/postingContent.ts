import { inBooks } from 'models/baseModels/Invoice/bookRate';
import { foreignRestContent } from 'models/baseModels/Invoice/foreignInvoice';
import { invoiceNowContent } from 'models/baseModels/Invoice/invoiceNow';
/**
 * Pacioli: the posting-relevant content of a document, and its hash.
 *
 * This is what a posting gate (models/posting/gate.ts) is asked about: every
 * field that decides what a document posts, normalised so the hash changes
 * only when the posting changes (money as exact decimal strings, calendar
 * dates as YYYY-MM-DD).
 *
 * For Payment the content and hash were byte-identical to agent-tools'
 * `postingContent` / `documentHash` of Spike 02 until #36 added
 * `sourceFiles` (shape 4; such approvals are checked in their shape, see
 * postingContentInShapeOf), so approvals recorded
 * before the gate existed keep their hash (tested in
 * models/posting/tests/testPostingGate.spec.ts). So were invoices until
 * Spike 08 r2, which added each line's `description`: content recorded in
 * the earlier shape is checked in that shape (legacyPostingContent,
 * isLegacyPostingContent; agent-tools/approvals.ts contentMatches), pinned
 * on a file made at ddaa40e0 (agent-tools/tests/
 * testApprovalContentDescription.spec.ts).
 *
 * Shapes of invoice content (each new field always present, null or empty
 * when unused, so a snapshot's keys show its shape):
 * 1. before Spike 08 r2;
 * 2. + each line's `description` (Spike 08 r2);
 * 3. + each line's unit as entered (`transferUnit`, `transferQuantity`,
 *    `unitConversionFactor`, #51) and the pricing rule that set its price
 *    (`pricingRule`, #15); the invoice's addresses as posted
 *    (`partyAddress`, `companyAddress`, #50), applied coupon codes
 *    (`coupons`, #15) and loyalty redemption (`loyaltyProgram`,
 *    `redeemLoyaltyPoints`, `loyaltyPoints`, #16; the amount redeemed
 *    lowers `grandTotal`, signed since Spike 02), and the master-data
 *    accounts it posts to (`discountAccount`, `loyaltyExpenseAccount`);
 * 4. + the source files it was recorded from (`sourceFiles`, #36), on
 *    invoices, journal entries and payments alike.
 * 6. (#114 round 2) a Vietnamese sales invoice Pacioli issues an e-invoice
 *    for: + `einvoice`, what the e-invoice prints from master data
 *    (models/einvoice/einvoiceBlock.ts). Only when set, not shaped: every
 *    other invoice, and every approval stored before, hash as before; an
 *    approval that didn't sign a block never matches content that has one.
 * 7. (#113, task c113) a Vietnamese cooperative's invoice: +
 *    `memberTransaction`, with a member (internal) or with others
 *    (external) (models/cooperative/memberTransaction.ts). Only when set,
 *    not shaped, as einvoice.
 * 8. (task rsn) a credit or debit note: + `returnReason`, why it is given.
 *    Only when set, not shaped, as einvoice.
 * 9. (issue 138, task vn9) a Vietnamese household's journal entry for the
 *    owner's own money: + `householdOwnerMoney`, its kind (put in, taken
 *    out, personal spending, the owner's pay; models/regionalModels/vn/
 *    householdOwnerMoney.ts). Only when set, not shaped, as einvoice.
 * 10. (issue 231) a journal entry's linked records: + `links`, sorted by
 *    type and name (models/baseModels/JournalEntry/journalLinks.ts). Only
 *    when set, not shaped, as einvoice.
 * 11. (issue 265) a Vietnamese cooperative's line: + `cooperativePurpose`, on
 *    an invoice's items and a journal entry's accounts: whom it was for.
 *    Only when set, not shaped, as einvoice.
 * 12. (issue 301) an entry that moves a bill's part to a later year: +
 *    `yearMoveOf` and `yearMoveAfter` (models/inventory/yearMoveEntries.ts).
 *    Only when set, not shaped, as einvoice.
 * 13. (issue 340) a Vietnamese VAT invoice's own key: + `invoiceSeries` and
 *    `invoiceNumber`, on a bill or a sale. Only when set, not shaped, as
 *    einvoice.
 * 14. (issue 295) a return in another currency that takes what rounding left
 *    on its invoice: + `foreignRest`, by row and the most that anything
 *    differs by (models/baseModels/Invoice/foreignInvoice.ts). Only when
 *    there is any, not shaped, as einvoice.
 * 15. (issue 258) + `invoiceDate`, the date printed on the VAT invoice, on a
 *    bill or a sale. Only when set, not shaped, as einvoice.
 * 16. (issue 407) a US sale to a customer exempt from sales tax: +
 *    `customerTaxExempt` and, when there is one, `exemptionCertificate`. Only
 *    when exempt, not shaped, as einvoice.
 * 17. (issue 457) an invoice's line of goods kept in batches: + `batch`. Only
 *    when set, not shaped, as einvoice: a line without one hashes as before.
 * 18. (issue 457) an invoice: + `backReference`, the goods document it was made
 *    from, and `isFreeItem` on a line of free goods; a Vietnamese profit
 *    remittance: + `profitRemittanceYear` and `remittanceNoticeDate`. Each
 *    only when set, not shaped, as einvoice.
 * Content recorded in an earlier shape is checked in that shape:
 * postingContentInShapeOf drops the listed fields the stored snapshot
 * lacks, and only those (agent-tools/approvals.ts contentMatches).
 */
import { createHash } from 'crypto';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { einvoiceBlockOf } from 'models/einvoice/einvoiceBlock';
import { sourceFilesOf } from 'models/sourceFiles';
import { journalLinksOf } from 'models/baseModels/JournalEntry/journalLinks';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';

export type PostingContent = Record<string, unknown>;

/** Money → exact decimal string, trailing zeros trimmed (min. 2 decimals). */
export function moneyString(value: unknown): string {
  if (value === null || value === undefined) {
    return '0.00';
  }

  if (!isPesa(value)) {
    throw new Error(`expected Money, got ${typeof value}`);
  }

  const store = value.store;
  const negative = store.startsWith('-');
  const unsigned = negative ? store.slice(1) : store;
  const [int, frac = ''] = unsigned.split('.');
  let trimmed = frac.replace(/0+$/, '');
  if (trimmed.length < 2) {
    trimmed = trimmed.padEnd(2, '0');
  }

  const out = `${int}.${trimmed}`;
  return negative && !/^0\.0+$/.test(out) ? `-${out}` : out;
}

/** Document date (in-memory Date or a stored form) → `YYYY-MM-DD`. */
export function calendarDateString(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) {
      return toCalendarDate(stored);
    }
  }

  if (!(value instanceof Date) && typeof value !== 'string') {
    return null;
  }

  return toCalendarDate(value);
}

/** JSON with sorted keys and undefined members dropped. */
export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJSON).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJSON(obj[k])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

const str = (v: unknown) =>
  v === undefined || v === null || v === '' ? null : String(v);
const money = (v: unknown) =>
  v === undefined || v === null ? null : moneyString(v);
const bool = (v: unknown) => Boolean(v);
const rows = (v: unknown) => (v as Doc[] | undefined) ?? [];

function paymentContent(doc: Doc): PostingContent {
  return {
    schemaName: 'Payment',
    name: str(doc.name),
    party: str(doc.party),
    paymentType: str(doc.paymentType),
    date: calendarDateString(doc.date),
    account: str(doc.account),
    paymentAccount: str(doc.paymentAccount),
    paymentMethod: str(doc.paymentMethod),
    amount: money(doc.amount),
    writeoff: money(doc.writeoff),
    currency: str(doc.currency),
    exchangeRate: str(doc.exchangeRate),
    referenceId: str(doc.referenceId),
    clearanceDate: calendarDateString(doc.clearanceDate),
    for: rows(doc.for).map((row) => ({
      referenceType: str(row.referenceType),
      referenceName: str(row.referenceName),
      amount: money(row.amount),
    })),
    taxes: rows(doc.taxes).map((row) => ({
      account: str(row.account),
      amount: money(row.amount),
      // Issue 229: the held tax's own account and its invoice, only when
      // the row names one, so no other payment's hash changes.
      ...(row.heldTaxOf
        ? {
            from_account: str(row.from_account),
            heldTaxOfType: str(row.heldTaxOfType),
            heldTaxOf: str(row.heldTaxOf),
          }
        : {}),
    })),
    // Pacioli (#36): the source files the document was recorded from,
    // sorted by sha256. Shape 4, always present ([] when none).
    sourceFiles: sourceFilesOf(doc),
  };
}

/**
 * Pacioli (#42 P2, lead core2-task r68): a line's cost centre and project,
 * each only when set, as `order`, `dueDate` and `gstExport` are: not in any
 * SHAPED_* list. A document without them hashes exactly as before, so every
 * stored approval of shapes 1-4 still matches it; one set, changed or
 * cleared after an approval moves the hash, and the approval is stale.
 */
function dimensionsOf(row: Doc): PostingContent {
  return {
    ...(row.costCenter ? { costCenter: str(row.costCenter) } : {}),
    ...(row.project ? { project: str(row.project) } : {}),
  };
}

function invoiceContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    party: str(doc.party),
    date: calendarDateString(doc.date),
    account: str(doc.account),
    currency: str(doc.currency),
    exchangeRate: str(doc.exchangeRate),
    isReturn: bool(doc.isReturn),
    returnAgainst: str(doc.returnAgainst),
    // Pacioli (task rsn): a credit or debit note's reason, only when set,
    // as gstExport: a return without one (every return stored before) and
    // every approval stored before hash exactly as before; setting,
    // changing or clearing it after approval makes the approval stale.
    ...(returnReasonText(doc) ? { returnReason: returnReasonText(doc) } : {}),
    // Pacioli (lead r13 item 3, #45): the due date, only when set, so an
    // invoice without one hashes exactly as before.
    ...(doc.dueDate ? { dueDate: calendarDateString(doc.dueDate) } : {}),
    // Pacioli (#47, lead r16 item 3): the order it bills, only when set, so
    // an invoice made from no order hashes exactly as before.
    ...(doc.order ? { order: str(doc.order) } : {}),
    // Issue 457: the goods document it was made from, only when set. Which
    // goods a bill clears, and what goes back for its credit note, go by it.
    ...(doc.backReference ? { backReference: str(doc.backReference) } : {}),
    // Pacioli (#52): an Indian sales invoice's export type (WPAY / WOPAY),
    // only when set, so an invoice that isn't an export (and an approval
    // stored before #52) hashes exactly as before, and marking or changing
    // it after approval makes the approval stale. Not a shaped field: a
    // shaped field is dropped from the comparison when an older snapshot
    // lacks it, which would hide that change.
    ...(doc.gstExport ? { gstExport: str(doc.gstExport) } : {}),
    // Pacioli (#104 P3a, core-verify r106 S2-1): a homeowners'
    // association's unit, billed to its owner, only when set, as gstExport:
    // an invoice with no unit (and an approval stored before P3a) hashes
    // exactly as before; setting, changing or clearing it after approval
    // makes the approval stale.
    ...(doc.propertyUnit ? { propertyUnit: str(doc.propertyUnit) } : {}),
    // Pacioli (#104 P4, task d104): the assessment a late fee is charged
    // on, only when set, as propertyUnit: every other invoice (and every
    // approval stored before) hashes exactly as before; setting, changing
    // or clearing it after approval makes the approval stale.
    ...(doc.lateFeeFor ? { lateFeeFor: str(doc.lateFeeFor) } : {}),
    // Pacioli (#113 C2, task c113 item 3; shape 7): a Vietnamese
    // cooperative's mark, with a member or with others, only when set, as
    // gstExport: an unmarked invoice (and every approval stored before)
    // hashes exactly as before; setting, changing or clearing it after
    // approval makes the approval stale.
    ...(doc.memberTransaction
      ? { memberTransaction: str(doc.memberTransaction) }
      : {}),
    // Pacioli (issue 238): the supplier's own bill number, as typed, only
    // when set, as gstExport: a bill without one (and every approval stored
    // before) hashes exactly as before; setting, changing or clearing it
    // after approval makes the approval stale. Not a shaped field.
    ...(doc.supplierReference
      ? { supplierReference: str(doc.supplierReference) }
      : {}),
    // Pacioli (issue 340): the series and number of a Vietnamese VAT invoice,
    // as stored (the tools and imports store them without spaces, in
    // capitals, the number without leading zeros), only when set, as
    // supplierReference: which invoice the bill, or a sale issued elsewhere,
    // is. Not shaped fields: one set after approval must show.
    ...(doc.invoiceSeries ? { invoiceSeries: str(doc.invoiceSeries) } : {}),
    ...(doc.invoiceNumber ? { invoiceNumber: str(doc.invoiceNumber) } : {}),
    // Pacioli (issue 258): the date printed on it, only when set, as the two
    // above. The VAT rate, whether VAT is deducted and the limit for paying in
    // cash go by it, so one set, changed or cleared after approval must show.
    ...(doc.invoiceDate
      ? { invoiceDate: calendarDateString(doc.invoiceDate) }
      : {}),
    // Pacioli (issue 407): a US sale to a customer exempt from sales tax, with
    // the certificate, only when exempt, as the date above. The sales tax
    // report lists the sale as exempt by them, so a sale that came to count
    // as exempt, or doesn't any more, after approval must show.
    ...(doc.customerTaxExempt
      ? {
          customerTaxExempt: true,
          ...(doc.exemptionCertificate
            ? { exemptionCertificate: str(doc.exemptionCertificate) }
            : {}),
        }
      : {}),
    makeAutoPayment: bool(doc.makeAutoPayment),
    makeAutoStockTransfer: bool(doc.makeAutoStockTransfer),
    discountAmount: money(doc.discountAmount),
    discountPercent: str(doc.discountPercent),
    discountAfterTax: bool(doc.discountAfterTax),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      // Pacioli (Spike 08 r2): what the line is, so an approver can tell an
      // e-invoice's lines apart. Always present (null when unset): a
      // snapshot without it has the earlier shape (legacyPostingContent).
      description: str(row.description),
      account: str(row.account),
      quantity: str(row.quantity),
      rate: money(row.rate),
      amount: money(row.amount),
      tax: str(row.tax),
      itemDiscountAmount: money(row.itemDiscountAmount),
      itemDiscountPercent: str(row.itemDiscountPercent),
      // Pacioli (#51): the line as entered; quantity and rate above are in
      // the stock unit. Always present (shape 3).
      transferUnit: str(row.transferUnit),
      transferQuantity: str(row.transferQuantity),
      unitConversionFactor: str(row.unitConversionFactor),
      // Pacioli (#15): the pricing rule that set the line's price, if any;
      // its effect is the line's rate and discount above.
      pricingRule: pricingRuleOf(doc, row),
      // Pacioli (#47): the order line it bills, only when set.
      ...(row.orderItem ? { orderItem: str(row.orderItem) } : {}),
      // Issue 457: which batch of the goods, only when set. Goods that come
      // back are entered by it, so one set, changed or taken off after
      // approval must show.
      ...(row.batch ? { batch: str(row.batch) } : {}),
      // And a line of goods given free by a pricing rule, only when it is.
      ...(row.isFreeItem ? { isFreeItem: true } : {}),
      // Pacioli (#42): its cost centre and project, only when set.
      ...dimensionsOf(row),
      // #90 (core2 r169b; core-dev's ask a): its donor restriction, only
      // when set, so an invoice without one hashes exactly as before.
      ...(row.donorRestriction
        ? { donorRestriction: str(row.donorRestriction) }
        : {}),
      // Issue 265 (shape 11): a Vietnamese cooperative's purpose for the
      // line, only when set, as donorRestriction.
      ...(row.cooperativePurpose
        ? { cooperativePurpose: str(row.cooperativePurpose) }
        : {}),
    })),
    taxes: rows(doc.taxes).map((row) => ({
      account: str(row.account),
      rate: str(row.rate),
      amount: money(row.amount),
      // Pacioli (Spike 04 r2): the VAT stated on the e-invoice, only when set.
      ...(isPesa(row.statedAmount) && !row.statedAmount.isZero()
        ? { statedAmount: money(row.statedAmount) }
        : {}),
      // Pacioli (Spike 04 r2 addendum): its foreign basis, only when set.
      ...(row.foreignCurrency
        ? {
            foreignNet: str(row.foreignNet),
            foreignCurrency: str(row.foreignCurrency),
            foreignExchangeRate: str(row.foreignExchangeRate),
          }
        : {}),
    })),
    netTotal: money(doc.netTotal),
    grandTotal: money(doc.grandTotal),
    baseGrandTotal: money(doc.baseGrandTotal),
    // Pacioli (#50): the addresses the invoice posts with (models/
    // baseModels/Invoice/addressSnapshot.ts). Shape 3, always present.
    partyAddress: str(doc.partyAddressSnapshot),
    companyAddress: str(doc.companyAddressSnapshot),
    // Pacioli (#15): applied coupon codes, in the invoice's order.
    coupons: rows(doc.coupons)
      .map((row) => str(row.coupons))
      .filter((c): c is string => c !== null),
    // Pacioli (#16): the loyalty redemption (the amount lowers grandTotal).
    loyaltyProgram: str(doc.loyaltyProgram),
    redeemLoyaltyPoints: bool(doc.redeemLoyaltyPoints),
    loyaltyPoints: str(doc.loyaltyPoints),
    // Issue 201: what the points a return gives back are worth. Only on such
    // a return that has it, so no other document's content changes, nor that
    // of one made before (it can't post, and says why).
    ...(doc.isReturn && doc.redeemLoyaltyPoints && doc.postedLoyaltyValue
      ? { returnedPointsValue: str(doc.postedLoyaltyValue) }
      : {}),
    // Issue 295: what a return in another currency takes of what rounding
    // left on its invoice. Only on one that takes any: its rows can
    // move a cent with the same total.
    ...foreignRestOn(doc),
    // Pacioli: master-data accounts the posting uses, kept on the invoice
    // (models/baseModels/Invoice/postedAccounts.ts).
    discountAccount: str(doc.discountAccount),
    loyaltyExpenseAccount: str(doc.loyaltyExpenseAccount),
    // Pacioli (#36): the source files the document was recorded from,
    // sorted by sha256. Shape 4, always present ([] when none).
    sourceFiles: sourceFilesOf(doc),
    // Pacioli (#114 round 2, shape 6): what its e-invoice prints from master
    // data, only when the invoice has a snapshot (einvoiceBlock.ts). Not a
    // shaped field, so a block set, changed or cleared always shows.
    ...einvoiceOf(doc),
    ...invoiceNowContent(doc),
  };
}

/** task rsn: the reason as signed, trimmed; null when blank. */
function returnReasonText(doc: Doc): string | null {
  const v: unknown = doc.returnReason;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function foreignRestOn(doc: Doc): PostingContent {
  if (!doc.isReturn || !doc.isMultiCurrency) return {};
  const foreignRest = foreignRestContent(
    doc as unknown as Parameters<typeof foreignRestContent>[0]
  );
  return foreignRest ? { foreignRest } : {};
}

function einvoiceOf(doc: Doc): PostingContent {
  const block = einvoiceBlockOf(doc);
  return block ? { einvoice: block } : {};
}

/** The pricing rule recorded for the line's item (pricingRuleDetail), or null. */
function pricingRuleOf(doc: Doc, row: Doc): string | null {
  const detail = rows(doc.pricingRuleDetail).find(
    (d) => d.referenceItem && d.referenceItem === row.item
  );
  return str(detail?.referenceName);
}

function journalEntryContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    entryType: str(doc.entryType),
    date: calendarDateString(doc.date),
    referenceNumber: str(doc.referenceNumber),
    referenceDate: calendarDateString(doc.referenceDate),
    userRemark: str(doc.userRemark),
    // Task en1: Pacioli's English copy of its remark, only when set, so
    // every entry signed before keeps its hash.
    ...(doc.remarkEn ? { remarkEn: str(doc.remarkEn) } : {}),
    // Pacioli (#111 piece D, task vn11): a payment's VND rate as given, only
    // when set, so every entry signed before keeps its hash.
    ...(doc.vndRate ? { vndRate: str(doc.vndRate) } : {}),
    // Pacioli (Spike 04 r2 item 10): a revaluation's basis, only when set.
    ...(doc.revaluationBasis
      ? { revaluationBasis: str(doc.revaluationBasis) }
      : {}),
    // Issue 138 (task vn9): what it says of a household owner's own money,
    // only when set, so a changed kind makes its approval stale.
    ...(doc.householdOwnerMoney
      ? { householdOwnerMoney: str(doc.householdOwnerMoney) }
      : {}),
    // Issue 301: the bill whose part it moves to a later year, and the entry
    // it follows, only when set: an approval can't pass to another bill.
    ...(doc.yearMoveOf ? { yearMoveOf: str(doc.yearMoveOf) } : {}),
    ...(doc.yearMoveAfter ? { yearMoveAfter: str(doc.yearMoveAfter) } : {}),
    // Issue 457: the year whose profit it remits to a foreign investor, and
    // the day the tax office was notified, only when set: whether it may post
    // goes by them (regionalModels/vn/profitRemittance.ts).
    ...(doc.profitRemittanceYear
      ? { profitRemittanceYear: str(doc.profitRemittanceYear) }
      : {}),
    ...(doc.remittanceNoticeDate
      ? { remittanceNoticeDate: calendarDateString(doc.remittanceNoticeDate) }
      : {}),
    accounts: rows(doc.accounts).map((row) => ({
      account: str(row.account),
      debit: money(row.debit),
      credit: money(row.credit),
      // Pacioli (Spike 04 r2): the line's party, only when set.
      ...(row.party ? { party: str(row.party) } : {}),
      // Pacioli (#37): the fixed asset the line depreciates or disposes of,
      // only when set (no other entry's hash changes).
      ...(row.fixedAsset ? { fixedAsset: str(row.fixedAsset) } : {}),
      // Pacioli (#38): the allocation schedule the line allocates, only
      // when set.
      ...(row.allocationSchedule
        ? { allocationSchedule: str(row.allocationSchedule) }
        : {}),
      // Pacioli (Spike 06 WP10): the invoice the line settles, only when set.
      ...(row.referenceName
        ? {
            referenceType: str(row.referenceType),
            referenceName: str(row.referenceName),
          }
        : {}),
      // Issue 229: a generated line moving an invoice's held tax, only
      // when set.
      ...(row.heldTaxOf
        ? {
            heldTaxOfType: str(row.heldTaxOfType),
            heldTaxOf: str(row.heldTaxOf),
            heldTaxFrom: str(row.heldTaxFrom),
          }
        : {}),
      // Pacioli (Spike 04 / WP1.3): only on foreign-currency and generated
      // lines, so the hash of every other entry is unchanged.
      ...foreignLineContent(row),
      // Pacioli (#42): its cost centre and project, only when set.
      ...dimensionsOf(row),
      // Pacioli (#90, lead core2-task r116): the donor restriction the
      // line gives to or takes from, only when set (no other entry's hash
      // changes), so a restriction changed after the approval is stale.
      ...(row.donorRestriction
        ? { donorRestriction: str(row.donorRestriction) }
        : {}),
      // Issue 265 (shape 11): a Vietnamese cooperative's purpose for the
      // line, only when set, as donorRestriction.
      ...(row.cooperativePurpose
        ? { cooperativePurpose: str(row.cooperativePurpose) }
        : {}),
    })),
    // Issue 231: the records the entry is linked to, sorted, only when
    // set: every entry signed before keeps its hash, and a link changed
    // after the request makes the approval stale.
    ...(journalLinksOf(doc).length ? { links: journalLinksOf(doc) } : {}),
    // Pacioli (#36): the source files the document was recorded from,
    // sorted by sha256. Shape 4, always present ([] when none).
    sourceFiles: sourceFilesOf(doc),
  };
}

function foreignLineContent(row: Doc): PostingContent {
  if (!row.currency && !row.isExchangeDifference) {
    return {};
  }

  const n = (v: unknown) => String(Number(v ?? 0));
  return {
    currency: str(row.currency),
    foreignDebit: n(row.foreignDebit),
    foreignCredit: n(row.foreignCredit),
    exchangeRate: n(row.exchangeRate),
    fxAdjustment: bool(row.fxAdjustment),
    isExchangeDifference: bool(row.isExchangeDifference),
    // Spike 05 r3: a rate-less line's company amount, only when it differs
    // from the posted one, so no other entry's hash changes.
    ...transactionAmountContent(row),
  };
}

function transactionAmountContent(row: Doc): PostingContent {
  const amount = row.transactionAmount;
  if (!isPesa(amount) || amount.isZero() || Number(row.exchangeRate ?? 0) > 0) {
    return {};
  }

  const posted = [row.debit, row.credit].find((m) => isPesa(m) && !m.isZero());
  if (isPesa(posted) && posted.eq(amount)) {
    return {};
  }

  return { transactionAmount: money(amount) };
}

function stockTransferContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    party: str(doc.party),
    date: calendarDateString(doc.date),
    backReference: str(doc.backReference),
    isReturn: bool(doc.isReturn),
    returnAgainst: str(doc.returnAgainst),
    // Pacioli (#47, lead r16 item 3): the order it delivers, only when set.
    ...(doc.order ? { order: str(doc.order) } : {}),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      location: str(row.location),
      quantity: str(row.quantity),
      rate: money(row.rate),
      amount: money(row.amount),
      batch: str(row.batch),
      serialNumber: str(row.serialNumber),
      ...(row.orderItem ? { orderItem: str(row.orderItem) } : {}),
      // Pacioli (#42): its cost centre and project, only when set.
      ...dimensionsOf(row),
    })),
    grandTotal: money(doc.grandTotal),
    ...stockPosting(doc),
  };
}

/**
 * Pacioli (#18, verifier-2 r20): what a stock document will post (its
 * `postingPreview`: the accounts and amounts its valuation and inventory
 * settings give), signed by its approval. Only when set, so the content of
 * a stock document posted before it is unchanged.
 */
function stockPosting(doc: Doc): PostingContent {
  if (!doc.postingPreview) {
    return {};
  }
  return { posting: JSON.parse(String(doc.postingPreview)) as unknown };
}

/**
 * Pacioli (#18, lead core2-task r7): a stock movement (Material Receipt,
 * Issue, Transfer, Manufacture) changes the stock ledger, so it is posted
 * through the gate like the others. Its own content, first shape: the
 * type, the date, and each line's item, quantity and unit (what posts;
 * the entry-form transferQuantity and transferUnit are left out, agent-dev
 * r7 note: they never affect posting), rate and amount
 * (amounts rounded to the company currency's minor unit), locations, batch
 * and serial numbers, and the account a receipt or issue line names (r7
 * item 3); the total likewise.
 */
function stockMovementContent(doc: Doc): PostingContent {
  const decimals =
    getCurrencyMinorUnit(
      (doc.fyo.singles.SystemSettings?.currency as string) || 'USD'
    )?.decimals ?? 2;
  const minor = (v: unknown) =>
    isPesa(v) ? moneyString(roundHalfAwayFromZero(v, decimals)) : '0.00';
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    movementType: str(doc.movementType),
    date: calendarDateString(doc.date),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      fromLocation: str(row.fromLocation),
      toLocation: str(row.toLocation),
      quantity: str(row.quantity),
      unit: str(row.unit),
      rate: money(row.rate),
      amount: minor(row.amount),
      batch: str(row.batch),
      serialNumber: str(row.serialNumber),
      account: str(row.account),
      // Pacioli (#42): its cost centre and project, only when set.
      ...dimensionsOf(row),
    })),
    amount: minor(doc.amount),
    ...stockPosting(doc),
  };
}

/**
 * The posting content of `doc`. Only meaningful for posting schemas
 * (POSTING_SCHEMAS in models/posting/gate.ts).
 */
export function postingContent(doc: Doc): PostingContent {
  switch (doc.schemaName) {
    case ModelNameEnum.Payment:
      return paymentContent(doc);
    case ModelNameEnum.SalesInvoice:
    case ModelNameEnum.PurchaseInvoice:
      return invoiceContent(doc);
    case ModelNameEnum.JournalEntry:
      return journalEntryContent(doc);
    case ModelNameEnum.Shipment:
    case ModelNameEnum.PurchaseReceipt:
      return stockTransferContent(doc);
    case ModelNameEnum.StockMovement:
      return stockMovementContent(doc);
    default:
      throw new Error(`${doc.schemaName} does not post to the ledger`);
  }
}

/**
 * Pacioli (#53, lead core-task r50/r52/r55): what a `confirm` approval signs
 * of a purchase order (it posts nothing; the approval core wraps it as
 * `{ action: 'confirm', document: <this> }`). Not reached from
 * postingContent(), which still refuses orders. What the Human decides on:
 * the party, dates, currency and the order's own rate, each line as stored
 * (the unit as entered and the stock unit, #51), the taxes and totals, and
 * `companyTotal`, the grand total in the company currency at the order's
 * rate (what the sign-off threshold is compared with). Optional keys only
 * when set. Not the status: the confirm itself changes it.
 */
export function orderContent(doc: Doc): PostingContent {
  return {
    schemaName: doc.schemaName,
    name: str(doc.name),
    party: str(doc.party),
    date: calendarDateString(doc.date),
    ...(doc.expectedDate
      ? { expectedDate: calendarDateString(doc.expectedDate) }
      : {}),
    currency: str(doc.currency),
    ...(doc.exchangeRate ? { exchangeRate: str(doc.exchangeRate) } : {}),
    items: rows(doc.items).map((row) => ({
      item: str(row.item),
      ...(row.description ? { description: str(row.description) } : {}),
      transferUnit: str(row.transferUnit),
      transferQuantity: str(row.transferQuantity),
      unit: str(row.unit),
      quantity: str(row.quantity),
      unitConversionFactor: str(row.unitConversionFactor),
      rate: money(row.rate),
      ...(row.tax ? { tax: str(row.tax) } : {}),
      amount: money(row.amount),
      // #42: the line's cost centre and project, only when set.
      ...(row.costCenter ? { costCenter: str(row.costCenter) } : {}),
      ...(row.project ? { project: str(row.project) } : {}),
    })),
    taxes: rows(doc.taxes).map((row) => ({
      account: str(row.account),
      rate: str(row.rate),
      amount: money(row.amount),
    })),
    netTotal: money(doc.netTotal),
    grandTotal: money(doc.grandTotal),
    companyTotal: orderCompanyTotal(doc),
    ...(doc.paymentTermDays
      ? { paymentTermDays: str(doc.paymentTermDays) }
      : {}),
    ...(doc.terms ? { terms: str(doc.terms) } : {}),
  };
}

/**
 * Pacioli (#53, lead r52 D1): an order's grand total in the company
 * currency, at the order's own rate, rounded half away from zero to the
 * company currency's minor unit; null for a foreign order with no rate
 * (none, or the schema's default 1).
 */
export function orderCompanyTotal(doc: Doc): string | null {
  const company = doc.fyo.singles.SystemSettings?.currency ?? 'USD';
  const currency = (doc.currency as string | undefined) || company;
  const total = isPesa(doc.grandTotal) ? doc.grandTotal : doc.fyo.pesa(0);
  let amount = total;
  if (currency !== company) {
    // The schema's default rate is 1, which can't be told from a rate
    // never set: a foreign order at 1 has no rate (RATE_REQUIRED).
    const rate = Number(doc.exchangeRate ?? 0);
    if (!(rate > 0) || rate === 1) {
      return null;
    }
    amount = inBooks(total, rate);
  }
  const decimals = getCurrencyMinorUnit(company)?.decimals;
  return moneyString(
    decimals === undefined ? amount : roundHalfAwayFromZero(amount, decimals)
  );
}

export function contentHashOf(content: PostingContent): string {
  return createHash('sha256').update(canonicalJSON(content)).digest('hex');
}

export function postingContentHash(doc: Doc): string {
  return contentHashOf(postingContent(doc));
}

/**
 * Pacioli (Spike 08 r2): the posting content in the shape it had before
 * invoice lines carried `description`, or null where the shapes are the
 * same (not an invoice). Approvals and batches recorded in that shape stay
 * valid: their hash is compared with the current content in their shape
 * (see isLegacyPostingContent). `description` decides nothing a posting
 * writes, so an approval that never covered it still covers the posting.
 */
export function legacyPostingContent(
  content: PostingContent
): PostingContent | null {
  if (!isInvoiceContent(content)) {
    return null;
  }

  // Shape 1: none of the fields added since (SHAPED_LINE_FIELDS,
  // SHAPED_INVOICE_FIELDS), `description` the first of them.
  const out: PostingContent = { ...content };
  for (const f of [...SHAPED_INVOICE_FIELDS, ...SHAPED_DOCUMENT_FIELDS]) {
    delete out[f];
  }
  out.items = (content.items as PostingContent[]).map((row) => {
    const copy = { ...row };
    for (const f of SHAPED_LINE_FIELDS) {
      delete copy[f];
    }
    return copy;
  });
  return out;
}

/**
 * Whether stored content (an approval's or batch item's snapshot) has the
 * shape from before Spike 08 r2: an invoice with lines and no
 * `description` key on any of them.
 */
export function isLegacyPostingContent(content: PostingContent): boolean {
  if (!isInvoiceContent(content)) {
    return false;
  }

  const items = content.items as PostingContent[];
  return items.length > 0 && items.every((row) => !('description' in row));
}

/**
 * Fields added to invoice content after its first shape, per line and per
 * invoice. Only these are ever dropped to check content recorded before
 * them; a field outside these lists (e.g. a tax row's statedAmount, present
 * only when set) is never dropped, so a change to it always shows.
 *
 * A field added later belongs here, or approvals and till sales (issue 325)
 * that wait over the update no longer match.
 */
export const SHAPED_LINE_FIELDS = [
  'description',
  'transferUnit',
  'transferQuantity',
  'unitConversionFactor',
  'pricingRule',
] as const;
export const SHAPED_INVOICE_FIELDS = [
  'partyAddress',
  'companyAddress',
  'coupons',
  'loyaltyProgram',
  'redeemLoyaltyPoints',
  'loyaltyPoints',
  'discountAccount',
  'loyaltyExpenseAccount',
] as const;
/** Shape 4 (#36): fields added to every posting document's content. */
export const SHAPED_DOCUMENT_FIELDS = ['sourceFiles'] as const;

/**
 * Invoice content `current` in the shape of `snapshot`, stored content
 * recorded earlier: `current` without each listed field the snapshot does
 * not have (a line field when none of the snapshot's lines has the key, an
 * invoice field when the snapshot has no such key). Null when there is
 * nothing to drop or either is not invoice content: compare as is.
 *
 * The snapshot is what an approval or a batch item stored, the content the
 * gate computed (never a caller's), so its shape is the shape of the code
 * that recorded it. For a snapshot from before Spike 08 r2 this equals
 * legacyPostingContent(current) with shape 3's fields dropped too.
 */
export function postingContentInShapeOf(
  current: PostingContent,
  snapshot: PostingContent
): PostingContent | null {
  if (!isShapedContent(current) || current.schemaName !== snapshot.schemaName) {
    return null;
  }

  // Shape 4 (#36), every shaped document type.
  const documentDrops = SHAPED_DOCUMENT_FIELDS.filter((f) => !(f in snapshot));
  const invoice = isInvoiceContent(current) && isInvoiceContent(snapshot);
  const stored = invoice ? (snapshot.items as PostingContent[]) : [];
  const lineDrops = invoice
    ? SHAPED_LINE_FIELDS.filter(
        (f) => stored.length > 0 && stored.every((row) => !(f in row))
      )
    : [];
  const invoiceDrops = invoice
    ? SHAPED_INVOICE_FIELDS.filter((f) => !(f in snapshot))
    : [];
  if (!lineDrops.length && !invoiceDrops.length && !documentDrops.length) {
    return null;
  }

  const out: PostingContent = { ...current };
  for (const f of [...invoiceDrops, ...documentDrops]) {
    delete out[f];
  }
  if (invoice) {
    out.items = (current.items as PostingContent[]).map((row) => {
      const copy = { ...row };
      for (const f of lineDrops) {
        delete copy[f];
      }
      return copy;
    });
  }
  return out;
}

const hasBatch = (row: PostingContent) => 'batch' in row;

/**
 * Issue 457: an invoice's content with each line's batch as `signed` has it,
 * by position: what it would be had only the batches not moved since. Null
 * when they are the same. Whether an approval covers a draft never goes by
 * this; it is for words.
 */
export function withBatchesOf(
  content: PostingContent,
  signed: PostingContent
): PostingContent | null {
  if (!isInvoiceContent(content) || !isInvoiceContent(signed)) return null;
  const was = signed.items as PostingContent[];
  const now = content.items as PostingContent[];
  if (
    was.length !== now.length ||
    now.every((row, i) => (row.batch ?? null) === (was[i].batch ?? null))
  )
    return null;
  return {
    ...content,
    items: now.map((row, i) => {
      const rest = { ...row };
      delete rest.batch;
      return hasBatch(was[i]) ? { ...rest, batch: was[i].batch } : rest;
    }),
  };
}

/** Issue 457: signed since v0.4.90, each only when set. */
const LINE_FIELDS_SINCE = ['batch', 'isFreeItem'];
const FIELDS_SINCE = [
  'backReference',
  'profitRemittanceYear',
  'remittanceNoticeDate',
];

/** Issue 457: whether an approval from before v0.4.90 can lack some of it. */
export const hasFieldsSince = (content: PostingContent): boolean =>
  withoutFieldsSince(content, {}) !== null;

/**
 * Issue 457: an invoice's or journal entry's content without the fields of
 * FIELDS_SINCE and LINE_FIELDS_SINCE that `signed` has nowhere: what it would
 * be had they not been signed yet. Null when that is the same content. For
 * words, and for documents that have POSTED (postedContentAsSigned): never for
 * whether an approval covers a draft.
 */
export function withoutFieldsSince(
  content: PostingContent,
  signed: PostingContent
): PostingContent | null {
  const linesOf = (of: PostingContent) =>
    isInvoiceContent(of) ? (of.items as PostingContent[]) : [];
  const [lines, signedLines] = [linesOf(content), linesOf(signed)];
  if (!lines.length && content.schemaName !== ModelNameEnum.JournalEntry)
    return null;
  const isNew = (f: string) => f in content && !(f in signed);
  const isNewOnLines = (f: string) =>
    lines.some((l) => f in l) && !signedLines.some((l) => f in l);
  const [own, onLines] = [
    FIELDS_SINCE.filter(isNew),
    LINE_FIELDS_SINCE.filter(isNewOnLines),
  ];
  if (!own.length && !onLines.length) return null;
  const without = (of: PostingContent, fields: string[]) =>
    Object.fromEntries(
      Object.entries(of).filter(([field]) => !fields.includes(field))
    );
  return {
    ...without(content, own),
    ...(lines.length ? { items: lines.map((l) => without(l, onLines)) } : {}),
  };
}

/**
 * Issue 457: a POSTED document's content, to compare with the approval it
 * posted under: without what that approval has nowhere, as those from before
 * v0.4.90 do. The document is fixed since; nothing posts by this.
 */
export function postedContentAsSigned(
  content: PostingContent,
  signed: PostingContent
): PostingContent {
  return withoutFieldsSince(content, signed) ?? content;
}

/** Document types whose content has shapes (the posting documents). */
function isShapedContent(content: PostingContent): boolean {
  return (
    content.schemaName === ModelNameEnum.SalesInvoice ||
    content.schemaName === ModelNameEnum.PurchaseInvoice ||
    content.schemaName === ModelNameEnum.JournalEntry ||
    content.schemaName === ModelNameEnum.Payment
  );
}

function isInvoiceContent(content: PostingContent): boolean {
  return (
    (content.schemaName === ModelNameEnum.SalesInvoice ||
      content.schemaName === ModelNameEnum.PurchaseInvoice) &&
    Array.isArray(content.items)
  );
}
