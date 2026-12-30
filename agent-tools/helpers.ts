import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { afterTaxDiscountField } from './afterTaxDiscount';
import { discountView } from './invoiceDiscount';
import { journalLinksOf } from 'models/baseModels/JournalEntry/journalLinks';
import { invoiceNowContent } from 'models/baseModels/Invoice/invoiceNow';
import { returnReasonOf } from 'models/baseModels/Invoice/returnReason';
import { Fyo } from 'fyo';
import {
  addressSnapshotOf,
  parseAddressSnapshot,
} from 'models/baseModels/Invoice/addressSnapshot';
import { pointsBackOf } from './pointsBack';
import { pointsSpentOf } from './pointsSpent';
import { formatAddress } from './addressFormat';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
  rateString,
} from 'models/baseModels/Invoice/foreignInvoice';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { AgentToolError, fieldError } from './errors';
// core r137: the content hash straight from the core, not from ./approvals:
// helpers is a leaf the whole tool layer imports, and approvals reaches
// back to it (approvals → einvoice → print/printModel → helpers), so a
// load that entered at helpers left printModel reading SALES_INVOICE et al.
// as undefined. postingContentHash is approvals' documentHash, unchanged.
import { postingContentHash as documentHash } from 'models/posting/postingContent';
import { dateToISO, ledgerDateToISO, moneyToString } from './money';
import { refundedAmong } from './refunds';
import { stockLinksOf } from './stockLinkView';
import { readTaxRows } from './taxRowRates';
import { taxExemptionField } from './taxExemption';
import { vatNotDeclaredField } from './fuelVat';
import { itemTaxNowField } from './itemTaxNow';
import { vatCutField } from './vatCut';
import { billedAgainField } from './billedAgainNote';
import { billedTwiceField } from './billedTwice';
import { goodsBackField } from './goodsBackNote';
import { contractorVatField } from './contractorVatNote';
import { freeGoodsField } from './freeGoodsNote';
import { otherPriceField } from './otherPriceNote';
import { keptVatField } from './keptVatNote';
import { vatInCostField } from './vatInCost';
import { partOfInvoiceField } from './partOfInvoice';
import { vatOnDirectSaleField } from './vatOnDirectSale';
import { vatNotDeductedField } from './vatNotDeducted';
import { vatNotOnReturnField } from './vatNotOnReturn';
import { vndRateView } from './vndRate';

export const SALES_INVOICE = 'SalesInvoice';
export const PAYMENT = 'Payment';
export const PURCHASE_INVOICE = 'PurchaseInvoice';
export const JOURNAL_ENTRY = 'JournalEntry';

export function companyCurrency(fyo: Fyo): string {
  return (fyo.singles.SystemSettings?.currency as string) ?? 'INR';
}

/** Load a document by name or fail with NOT_FOUND naming the input field. */
export async function loadDoc(
  fyo: Fyo,
  schemaName: string,
  name: string,
  field: string
): Promise<Doc> {
  const exists = await fyo.db.exists(schemaName, name);
  if (!exists) {
    throw fieldError(
      field,
      `${schemaName} "${name}" does not exist`,
      'NOT_FOUND'
    );
  }

  return fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
}

export async function loadRaw(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<Record<string, unknown> | null> {
  if (!(await fyo.db.exists(schemaName, name))) {
    return null;
  }

  return (await fyo.db.get(schemaName, name)) as Record<string, unknown>;
}

/** A line amount as the model computes it: rounded to the minor unit (WP1.1). */
export function roundLine(doc: Doc, amount: Money): Money {
  const round = (doc as Doc & { roundToMinorUnit?: (m: Money) => Money })
    .roundToMinorUnit;
  return typeof round === 'function' ? round.call(doc, amount) : amount;
}

export function docStatus(doc: Doc | Record<string, unknown>): string {
  if (doc.cancelled) return 'Cancelled';
  if (!doc.submitted) return 'Draft';
  if (doc.returnAgainst) {
    // A posted credit note is applied to its invoice; what is left (<= 0)
    // is owed to the party, settled by a refund.
    const owed = doc.outstandingAmount as Money | undefined;
    return !owed || owed.isZero() ? 'Applied' : 'RefundDue';
  }
  const outstanding = doc.outstandingAmount as Money | undefined;
  const grandTotal = (doc.baseGrandTotal ?? doc.grandTotal) as
    | Money
    | undefined;
  if (!outstanding || outstanding.isZero()) return 'Paid';
  if (grandTotal && outstanding.eq(grandTotal)) return 'Unpaid';
  return 'PartlyPaid';
}

/**
 * Issue 317: docStatus, and `Refunded` for a credit or debit note with
 * nothing left to pay or get back that a payment or journal entry settled.
 * One only taken off its invoice stays `Applied`; one that still owes any is
 * `RefundDue`, also after a part.
 */
export async function noteStatus(
  fyo: Fyo,
  schemaName: string,
  doc: Doc | Record<string, unknown>
): Promise<string> {
  const status = docStatus(doc);
  if (status !== 'Applied') return status;
  const name = String(doc.name);
  return (await refundedAmong(fyo, schemaName, [name])).has(name)
    ? 'Refunded'
    : status;
}

export async function ledgerEntriesFor(
  fyo: Fyo,
  referenceType: string,
  referenceName: string
) {
  const rows = await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'party',
      'reverted',
      'costCenter',
      'project',
    ],
    filters: { referenceType, referenceName },
    orderBy: 'created',
    order: 'asc',
  });

  return rows.map((r) => ({
    account: r.account as string,
    date: ledgerDateToISO(r.date),
    debit: moneyToString(fyo.pesa(r.debit as string)),
    credit: moneyToString(fyo.pesa(r.credit as string)),
    party: (r.party as string) || null,
    reverted: Boolean(r.reverted),
    // #42 P4: only when set.
    ...dimensionsOfRow(r),
  }));
}

/**
 * #42 P4 (lead r113): a line's or ledger row's cost centre and project,
 * each only when set, as the signed content has them.
 */
export function dimensionsOfRow(row: Doc | Record<string, unknown>): {
  costCenter?: string;
  project?: string;
} {
  return {
    ...(row.costCenter ? { costCenter: String(row.costCenter) } : {}),
    ...(row.project ? { project: String(row.project) } : {}),
  };
}

/**
 * #17: a line given in another unit than the item's stock unit. Its
 * `quantity` and `rate` are stored in the stock unit; `inUnit` gives them
 * as given (rate to 6 decimals), with the factor.
 */
export function lineInUnit(row: Doc) {
  const factor = Number(row.unitConversionFactor ?? 1);
  if (!row.transferUnit || row.transferUnit === row.unit || !(factor > 0)) {
    return {};
  }
  return {
    stockUnit: row.unit as string,
    inUnit: {
      unit: row.transferUnit as string,
      quantity: row.transferQuantity as number,
      rate: moneyToString((row.rate as Money).mul(factor).clip(6)),
      conversionFactor: factor,
    },
  };
}

/**
 * #15: the pricing rule the core applied to a line (pricingRuleDetail) and
 * the line discount, only when there is one.
 */
export function linePricing(doc: Doc, row: Doc) {
  const detail = ((doc.pricingRuleDetail as Doc[]) ?? []).find(
    (d) => d.referenceItem === row.item
  );
  // Task rd2 (#133): the line's discount as the core takes it: the amount
  // when the line takes one (off each unit, multiplied by the quantity,
  // which `perUnit` says), else the percentage.
  const amount = row.setItemDiscountAmount
    ? (row.itemDiscountAmount as Money | undefined)
    : undefined;
  const percent = row.setItemDiscountAmount
    ? 0
    : Number(row.itemDiscountPercent ?? 0);
  const discounted = percent !== 0 || (amount && !amount.isZero());
  return {
    ...(detail ? { pricingRule: detail.referenceName as string } : {}),
    ...(discounted
      ? {
          discount: percent
            ? { percent }
            : { amount: moneyToString(amount), perUnit: true },
          discountedAmount: moneyToString(row.itemDiscountedTotal),
        }
      : {}),
  };
}

/** #16: a sales invoice's loyalty redemption, only when it redeems. */
export async function loyaltyRedemption(fyo: Fyo, doc: Doc) {
  if (!doc.redeemLoyaltyPoints || !doc.loyaltyProgram) return {};
  const points = Number(doc.loyaltyPoints ?? 0);
  // Issue 201: a return gives points back.
  if (doc.isReturn) {
    const back = await pointsBackOf(fyo, doc);
    return back
      ? {
          loyaltyReturned: {
            ...back,
            expenseAccount: (doc.loyaltyExpenseAccount as string) || null,
          },
        }
      : {};
  }
  return {
    loyaltyRedemption: {
      program: doc.loyaltyProgram as string,
      points,
      // #88: the core's rounded value (333 × 0.015 USD is 5.00). Task ly1
      // (Refs #176): a posted sale's as it posted.
      value: moneyToString(await (doc as Invoice).loyaltyValue()),
      expenseAccount: (doc.loyaltyExpenseAccount as string) || null,
    },
  };
}

/** Issue 197: the points later sales used that this one takes away. */
async function loyaltySpent(fyo: Fyo, doc: Doc) {
  const spent = await pointsSpentOf(fyo, doc);
  return spent ? { loyaltyPointsSpent: spent } : {};
}

/** What an invoice's points took off it, or (issue 201) off a return; null without any. */
export async function loyaltyValueOf(
  fyo: Fyo,
  doc: Doc
): Promise<string | null> {
  const { loyaltyRedemption: took, loyaltyReturned: gave } =
    (await loyaltyRedemption(fyo, doc)) as Partial<
      Record<'loyaltyRedemption' | 'loyaltyReturned', { value: string }>
    >;
  return (took ?? gave)?.value ?? null;
}

/** #15: the coupon codes on a sales document, only when there are any. */
export function docCoupons(doc: Doc) {
  const coupons = ((doc.coupons as Doc[]) ?? [])
    .map((c) => c.coupons as string)
    .filter(Boolean);
  return coupons.length ? { coupons } : {};
}

export async function serializeInvoice(
  fyo: Fyo,
  doc: Doc,
  /** The day of delivery stated in the call that is being answered. */
  deliveredOn?: string
) {
  const items = ((doc.items as Doc[]) ?? []).map((row) => ({
    item: row.item as string,
    description: (row.description as string) ?? null,
    quantity: row.quantity as number,
    rate: moneyToString(row.rate),
    amount: moneyToString(row.amount),
    tax: (row.tax as string) || null,
    account: row.account as string,
    // #20: a batched item's line (drafted from its receipt or shipment).
    ...(row.batch ? { batch: row.batch as string } : {}),
    ...lineInUnit(row),
    ...linePricing(doc, row),
    // #42 P4: the line's cost centre and project (the default taken
    // included), only when set.
    ...dimensionsOfRow(row),
    // #90 (agent r219): a sales line's donor restriction, only when set.
    ...(row.donorRestriction
      ? { donorRestriction: String(row.donorRestriction) }
      : {}),
    // Issue 265: a cooperative's line, only when set.
    ...(row.cooperativePurpose
      ? { cooperativePurpose: String(row.cooperativePurpose) }
      : {}),
  }));

  // gst1 (Refs #175): a row's stored rate is one line's when its lines are
  // at different rates; `rate` and `rates` are read from the lines.
  const taxes = await readTaxRows(doc);

  const submitted = Boolean(doc.submitted);
  const ledgerEntries = submitted
    ? await ledgerEntriesFor(fyo, doc.schemaName, doc.name as string)
    : [];

  return {
    schemaName: doc.schemaName,
    name: doc.name as string,
    status: await noteStatus(fyo, doc.schemaName, doc),
    submitted,
    documentUuid: (doc.documentUuid as string) || null,
    ...invoiceNowContent(doc),
    ...(doc.fieldMap.partyLegalRegistrationSnapshot
      ? {
          partyLegalRegistrationSnapshot:
            (doc.partyLegalRegistrationSnapshot as string) || null,
          invoiceNowPreparedAt: doc.invoiceNowPreparedAt ?? null,
          invoiceNowPreparedBy: doc.invoiceNowPreparedBy ?? null,
          invoiceNowGstAtPreparation: !!doc.invoiceNowGstAtPreparation,
          ...(doc.schemaName === 'PurchaseInvoice'
            ? {
                receivedByPeppol: !!doc.receivedByPeppol,
                supplierDocumentUuid: doc.supplierDocumentUuid ?? null,
              }
            : {}),
        }
      : {}),
    cancelled: Boolean(doc.cancelled),
    party: doc.party as string,
    date: dateToISO(doc.date),
    // #45: when payment is due (null: none; it ages by date).
    ...(doc.fieldMap?.dueDate
      ? { dueDate: dateToISO(doc.dueDate) ?? null }
      : {}),
    account: doc.account as string,
    ...(doc.schemaName === PURCHASE_INVOICE
      ? { payableAccount: doc.account as string }
      : { receivableAccount: doc.account as string }),
    currency: (doc.currency as string) ?? companyCurrency(fyo),
    // task rsn: a return's reason (null: stored before it was asked for).
    ...(doc.returnAgainst
      ? {
          isReturn: true,
          returnAgainst: doc.returnAgainst as string,
          returnReason: returnReasonOf(doc),
        }
      : {}),
    // #12: an invoice made from a quote names it.
    ...(doc.quote ? { quote: doc.quote as string } : {}),
    // #47 (lead r80, ui-dev's order pages): one made from an order too.
    ...(doc.order ? { order: doc.order as string } : {}),
    // Issue 238: the supplier's own bill number, when set (every country).
    ...(doc.supplierReference
      ? { supplierReference: doc.supplierReference as string }
      : {}),
    // #19: the receipt or shipment it was made from, those made from it,
    // and once posted what is still to receive or ship.
    ...(await stockLinksOf(fyo, doc)),
    // #14: the price list the draft was made with.
    ...(doc.priceList ? { priceList: doc.priceList as string } : {}),
    // Issue 242: a bill's VAT invoice, when it has one.
    ...(doc.schemaName === PURCHASE_INVOICE &&
    doc.invoiceSeries &&
    doc.invoiceNumber
      ? {
          invoiceSeries: doc.invoiceSeries as string,
          invoiceNumber: doc.invoiceNumber as string,
        }
      : {}),
    // Issue 258: the date printed on it, when it was given.
    ...(doc.schemaName === PURCHASE_INVOICE && doc.invoiceDate
      ? { invoiceDate: dateToISO(doc.invoiceDate) }
      : {}),
    // #52 (India sales invoices): the export type (null: not an export)
    // and, for an export, its shipping bill if recorded.
    ...(doc.fieldMap?.gstExport ? await exportFields(fyo, doc) : {}),
    // #113 C5 (task m113): a cooperative's mark, when set (W4's words).
    ...(doc.fieldMap?.memberTransaction && doc.memberTransaction
      ? {
          memberTransaction: doc.memberTransaction as string,
          memberTransactionLabel:
            doc.memberTransaction === 'internal'
              ? 'With a member (internal)'
              : 'With others (external)',
        }
      : {}),
    ...docCoupons(doc),
    // #16: the loyalty points this invoice redeems, their value and account.
    ...(await loyaltyRedemption(fyo, doc)),
    ...(await loyaltySpent(fyo, doc)),
    // Issue 245: its discount off the whole invoice, only when it has one.
    ...discountView(doc),
    // Issue 133: and what one after tax does to the tax.
    ...(await afterTaxDiscountField(doc)),
    items,
    netTotal: moneyToString(doc.netTotal),
    taxes,
    grandTotal: moneyToString(doc.grandTotal),
    // Issue 258: 8 % on an invoice dated after that rate ended (Vietnam).
    ...(await vatCutField(doc)),
    // A line without tax whose item has one now.
    ...(await itemTaxNowField(doc)),
    // Issue 462: maybe fuel, on a sale from 1 January 2027 (Vietnam).
    ...(await vatNotDeclaredField(doc, deliveredOn)),
    // Issue 407: a US sale to a customer exempt from sales tax.
    ...(await taxExemptionField(doc)),
    // Issue 287: VAT a company can't deduct is in the bill's cost.
    ...(await vatInCostField(doc)),
    // Issue 340: one VAT invoice, a bill for each delivery.
    ...(await partOfInvoiceField(doc)),
    // Issue 321: VAT on a sale of a company that pays it on revenue.
    ...(await vatOnDirectSaleField(doc)),
    // Issue 330: VAT that a sale kept from its receipt's cancelled bill.
    ...(await keptVatField(doc)),
    // Issue 422: free goods that the bill leaves out.
    ...(await freeGoodsField(doc)),
    // Issue 298: VAT on a foreign contractor's bill.
    ...(await contractorVatField(doc)),
    // Issue 343: units billed again after a debit note.
    ...(await billedAgainField(doc)),
    ...(await otherPriceField(doc)),
    // Issue 258: a period of a recurring sale, billed by hand as well.
    ...(await billedTwiceField(doc)),
    // Issue 364: goods that went back before the bill.
    ...(await goodsBackField(doc)),
    outstandingAmount: submitted ? moneyToString(doc.outstandingAmount) : null,
    // Issue #5: a foreign-currency invoice's amounts above are in its
    // currency except outstandingAmount (company currency); the company
    // amounts and what is still owed in its currency.
    ...(await foreignFields(fyo, doc, submitted)),
    // Issue #50: the addresses as posted, or live for a draft.
    addresses: await invoiceAddresses(fyo, doc, submitted),
    contentHash: documentHash(doc),
    postedToLedger: ledgerEntries.length > 0,
    ledgerEntries,
  };
}

/**
 * Issue #50: the party's billing address and the company's address for an
 * invoice. A posted invoice shows the snapshot it was posted with
 * (`source: "posted"`); a draft, or an invoice posted before #50 (no
 * snapshot), shows the live ones (`source: "live"`). Each address has its
 * postal fields, `lines` and `formatted` as documents print it.
 */
async function invoiceAddresses(fyo: Fyo, doc: Doc, submitted: boolean) {
  const shape = (json: string | null) => {
    const a = parseAddressSnapshot(json);
    return a ? { ...a, ...formatAddress(a) } : null;
  };
  const posted =
    submitted && (doc.partyAddressSnapshot || doc.companyAddressSnapshot);
  if (posted) {
    return {
      source: 'posted' as const,
      party: shape(doc.partyAddressSnapshot as string | null),
      company: shape(doc.companyAddressSnapshot as string | null),
    };
  }
  const partyAddress = doc.party
    ? await fyo.getValue('Party', doc.party as string, 'address')
    : null;
  const companyAddress = await fyo.getValue(
    'PrintSettings',
    'PrintSettings',
    'address'
  );
  return {
    source: 'live' as const,
    party: shape(await addressSnapshotOf(fyo, partyAddress)),
    company: shape(await addressSnapshotOf(fyo, companyAddress)),
  };
}

async function foreignFields(fyo: Fyo, doc: Doc, submitted: boolean) {
  if (!isForeignCurrencyDoc(fyo, doc.currency)) {
    return {};
  }
  const position =
    submitted && !doc.cancelled && !doc.returnAgainst
      ? await foreignInvoicePosition(fyo, doc.schemaName, doc.name as string)
      : null;
  return {
    exchangeRate: doc.exchangeRate ? rateString(doc.exchangeRate) : '',
    ...vndRateView(fyo, doc.currency, doc.exchangeRate),
    companyCurrency: companyCurrency(fyo),
    baseGrandTotal: moneyToString(doc.baseGrandTotal),
    foreignOutstanding: position ? moneyToString(position.foreign) : null,
  };
}

export async function serializeJournalEntry(fyo: Fyo, doc: Doc) {
  const submitted = Boolean(doc.submitted);
  const ledgerEntries = submitted
    ? await ledgerEntriesFor(fyo, doc.schemaName, doc.name as string)
    : [];

  return {
    schemaName: doc.schemaName,
    name: doc.name as string,
    status: doc.cancelled ? 'Cancelled' : submitted ? 'Submitted' : 'Draft',
    submitted,
    cancelled: Boolean(doc.cancelled),
    entryType: (doc.entryType as string) ?? null,
    date: dateToISO(doc.date),
    referenceNumber: (doc.referenceNumber as string) || null,
    referenceDate: dateToISO(doc.referenceDate),
    userRemark: (doc.userRemark as string) || null,
    // Task en1: Pacioli's English copy of its remark, only when set.
    ...(doc.remarkEn ? { remarkEn: doc.remarkEn as string } : {}),
    // #111 piece D: a payment's VND rate as given, only when set.
    ...(doc.vndRate ? { vndRate: doc.vndRate as string } : {}),
    // Issue 231: the records it is linked to, only when set.
    ...(journalLinksOf(doc).length
      ? {
          links: journalLinksOf(doc).map((l) => ({
            schemaName: l.linkedType,
            name: l.linkedName,
          })),
        }
      : {}),
    accounts: ((doc.accounts as Doc[]) ?? []).map((row) => ({
      account: row.account as string,
      debit: moneyToString(row.debit),
      credit: moneyToString(row.credit),
      // Foreign-currency lines (core: JournalEntry/foreignCurrency.ts) only.
      ...(row.currency || row.fxAdjustment || row.isExchangeDifference
        ? {
            currency: (row.currency as string) || null,
            foreignDebit: Number(row.foreignDebit ?? 0),
            foreignCredit: Number(row.foreignCredit ?? 0),
            exchangeRate: Number(row.exchangeRate ?? 0) || null,
            fxAdjustment: Boolean(row.fxAdjustment),
            isExchangeDifference: Boolean(row.isExchangeDifference),
          }
        : {}),
      // A receivable or payable line's party (verifier r12 note 3), and the
      // invoice a line settles (core: JournalEntry/journalReference.ts).
      ...(row.party ? { party: row.party as string } : {}),
      // #42 P4: only when set.
      ...dimensionsOfRow(row),
      // #90: only when set.
      ...(row.donorRestriction
        ? { donorRestriction: row.donorRestriction as string }
        : {}),
      // Issue 265: a cooperative's line, only when set.
      ...(row.cooperativePurpose
        ? { cooperativePurpose: row.cooperativePurpose as string }
        : {}),
      ...(row.referenceName
        ? {
            against: {
              schemaName: row.referenceType as string,
              name: row.referenceName as string,
            },
          }
        : {}),
    })),
    ...(doc.exchangeDifference !== undefined &&
    !(doc.exchangeDifference as { isZero?: () => boolean })?.isZero?.()
      ? { exchangeDifference: moneyToString(doc.exchangeDifference) }
      : {}),
    // Issue 287: VAT put on 133 by a company that can't deduct it.
    ...(await vatNotDeductedField(doc)),
    // Issue 381: a purchase's VAT, on an entry instead of a bill.
    ...(await vatNotOnReturnField(doc)),
    contentHash: documentHash(doc),
    postedToLedger: ledgerEntries.length > 0,
    ledgerEntries,
  };
}

export function assertCompanyCurrency(
  fyo: Fyo,
  partyCurrency: unknown,
  field: string
) {
  const company = companyCurrency(fyo);
  if (partyCurrency && partyCurrency !== company) {
    throw fieldError(
      field,
      `party currency ${String(
        partyCurrency
      )} differs from company currency ${company}; multi-currency documents are not supported by agent tools yet`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
}

export function conflict(message: string, details: Record<string, unknown>) {
  return new AgentToolError('CONFLICT', message, details);
}

/** #52: an Indian sales invoice's export type and its shipping bill. */
async function exportFields(fyo: Fyo, doc: Doc) {
  const gstExport = (doc.gstExport as string) || null;
  if (!gstExport || doc.returnAgainst) return { gstExport };
  const [bill] = (await fyo.db.getAllRaw('ShippingBill', {
    fields: ['name', 'portCode', 'billNumber', 'billDate'],
    filters: { salesInvoice: doc.name as string },
  })) as Record<string, unknown>[];
  return {
    gstExport,
    shippingBill: bill
      ? {
          name: String(bill.name),
          portCode: String(bill.portCode ?? ''),
          billNumber: String(bill.billNumber ?? ''),
          billDate: dateToISO(bill.billDate as string) ?? null,
        }
      : null,
  };
}
