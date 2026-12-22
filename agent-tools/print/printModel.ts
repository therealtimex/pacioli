import { isSingaporeCompany } from 'regional/sg';
import {
  legalIdentity,
  parseLegalIdentity,
} from 'models/baseModels/Invoice/invoiceNow';
/**
 * What a printed document shows (#6): a sales invoice, purchase invoice
 * (credit and debit notes included) or payment, as its stored values. The
 * PDF engine draws this model and nothing else, so the PDF shows exactly
 * what was posted: amounts are the document's own, at its currency's minor
 * unit, never recomputed here.
 *
 * A draft prints with a DRAFT watermark and a cancelled document with
 * CANCELLED; only a submitted one prints without.
 *
 * Addresses come with their printable lines (addressFormat.ts, #10). A
 * posted invoice prints the addresses it was issued with (#50: its
 * `partyAddressSnapshot` and `companyAddressSnapshot`, signed and fixed at
 * posting); a draft, a payment, or an invoice posted before #50 prints the
 * current ones. `printedAddress` is the one place that decides.
 *
 * A line entered in another unit (#17, signed since #51) prints as entered,
 * with its stock figures under it: `entered` is the document view's
 * `inUnit` (helpers.lineInUnit), the same figures the approval page shows.
 */
import { returnReasonOf } from 'models/baseModels/Invoice/returnReason';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { pointsStaying } from 'models/baseModels/Invoice/returnedPoints';
import { ModelNameEnum } from 'models/types';
import { taxRowRates } from '../taxRowRates';
// core r137: from the core, not ../approvals, which reaches back here
// through einvoice/request (an import cycle).
import { postingContentHash as documentHash } from 'models/posting/postingContent';
import {
  PAYMENT,
  PURCHASE_INVOICE,
  SALES_INVOICE,
  loadDoc,
  companyCurrency,
  lineInUnit,
} from '../helpers';
import { parseAddressSnapshot } from 'models/baseModels/Invoice/addressSnapshot';
import { formatAddress } from '../addressFormat';
import { paymentMoneyOf } from '../paymentMoney';
import type { PaymentMoney } from '../viewTypes';
import { AmountStyle, amountStyle } from './numberFormat';
import {
  PrintLanguage,
  printLanguage,
  taxIdLabel,
  legalRegistrationLabel,
} from './language';
import { getCountryInfo } from 'utils/misc';
import { dateToISO, moneyToString } from '../money';
import {
  SgPrintOptions,
  SgTaxInvoice,
  withSgPaymentReceipt,
  withSgTaxInvoice,
} from './sgTaxInvoice';
import {
  AddressOut,
  ContactOut,
  companyContact,
  partyContact,
} from '../tools/contacts';
import { vndRateView } from '../vndRate';
import { VnPaymentPaper, withVnPaymentPaper } from './vnPaymentPaper';

const SALES_ORDER = 'SalesOrder';
const PURCHASE_ORDER = 'PurchaseOrder';
/** #47 (lead tools-task r39): orders print too. */
export const ORDERS = [SALES_ORDER, PURCHASE_ORDER] as const;
/**
 * Literals, not helpers.ts's constants: this is read while the module
 * loads. While helpers.ts's imports reached this module before it set
 * them, a process that loaded helpers.ts first got undefined here
 * (schemaName "must be one of , , , SalesOrder, PurchaseOrder"; found by
 * #104 P5's full run). core r137 broke that cycle; the literals keep the
 * list whole whatever loads first.
 */
export const PRINTABLE = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  ...ORDERS,
] as const;
export type Printable = typeof PRINTABLE[number];

export interface PrintParty {
  name: string;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  address: AddressOut | null;
  /**
   * Where the address came from: `snapshot`, as the posted invoice was
   * issued (#50), or `current`, the contact's address now.
   */
  addressSource: 'snapshot' | 'current' | null;
  /**
   * r178 (Product/UX, task 91b v3 S4): the party's tax id labelled by the
   * party's own country, from its address (`taxIdLabel`): a US company's
   * Canadian customer prints "Tax ID", not "EIN". With no country, the print
   * language's word. Set on the party only; the company's is the model's.
   */
  taxIdLabel?: string;
  legalRegistrationNumber?: string | null;
  legalRegistrationLabel?: string;
}

export interface PrintLine {
  item: string;
  description: string | null;
  quantity: number;
  /** The stock unit `quantity` and `rate` are in. */
  unit: string | null;
  rate: string;
  /**
   * #17/#51: the line as entered in another unit (quantity, unit, the rate
   * per that unit, the factor to the stock unit); null when entered in the
   * stock unit.
   */
  entered: {
    unit: string;
    quantity: number;
    rate: string;
    conversionFactor: number;
  } | null;
  /** The amount off each unit, when the line's discount is an amount. */
  discount: string | null;
  /**
   * Task pr1: the line's discount as a percentage. Only when it has one, so
   * every other line's model is as before.
   */
  discountPercent?: number;
  amount: string;
  tax: string | null;
}

/** Task lp1 (Refs #176): the loyalty points a sale redeemed, as printed. */
export interface PrintedPoints {
  points: string;
  /** What their row posts. */
  amount: string;
  /**
   * What they are worth with tax, only where that isn't `amount`: in the US
   * and India the tax rows are already lower by the rest (#122), and the
   * customer knows 10 points as 10.00, not 9.09 (Product/UX S3-1).
   */
  worth?: string;
  /** Issue 201: a credit note gives them back. */
  back?: true;
  /** And what isn't given back, though all the sale's goods are (pointsStaying). */
  stays?: { points: string; worth: string; sale: string };
}

export interface PrintModel {
  schemaName: Printable;
  name: string;
  /** The title as a key (English); the print draws it in `language`. */
  title: string;
  /**
   * #59: the language the labels are drawn in: the one asked for, else the
   * company country's (Vietnam vi, Poland pl, otherwise en), as the till
   * receipt and the statement PDF choose it.
   */
  language: PrintLanguage;
  /** 91b v3: the tax id's label, by the company's country (`taxIdLabel`). */
  taxIdLabel?: string;
  status: 'draft' | 'submitted' | 'cancelled';
  /** `DRAFT` or `CANCELLED` across the page; null for a submitted document. */
  watermark: 'DRAFT' | 'CANCELLED' | null;
  date: string | null;
  /**
   * #45 (lead tools-task r21): an invoice's due date from its payment terms
   * (`Invoice.dueDate`, core a307d281), as stored; null when none (returns,
   * till sales, quotes, an invoice without terms, every other document).
   */
  dueDate: string | null;
  currency: string;
  /** Foreign-currency documents: the rate to the company currency. */
  exchangeRate: number | null;
  /**
   * Issue 276: a document in VND on other books, its rate as the bank
   * prints it: the đồng (`rate`) for one unit of the books' `currency`.
   */
  dongRate?: { rate: string; currency: string };
  company: PrintParty;
  party: PrintParty | null;
  /** Invoices: their lines, taxes and totals. */
  lines: PrintLine[];
  taxes: { account: string; rate: number; amount: string }[];
  totals: {
    netTotal: string;
    discount: string | null;
    /**
     * Task lp1 (Refs #176): the loyalty points the sale redeemed, and what
     * they took off. Only when it redeemed some, so every other print's model
     * is as before. `worth`: see PrintedPoints.
     */
    loyalty?: PrintedPoints;
    grandTotal: string;
    /** Submitted invoices: what is still owed, in the company's currency. */
    outstanding: string | null;
    /**
     * Task pw1: a foreign-currency invoice's outstanding is in the company
     * currency (the core sets it from baseGrandTotal): that currency, so the
     * print labels it. Absent when the invoice is in the company currency.
     */
    outstandingCurrency?: string;
  } | null;
  /** Vietnam: the VAT invoice's series, number and date, when recorded. */
  vatInvoice: {
    series: string | null;
    number: string | null;
    date: string | null;
  } | null;
  /** Credit or debit note: the invoice it returns. */
  returnAgainst: string | null;
  /**
   * task rsn: a credit or debit note's reason. Only when it has one, so
   * every other print's model is as before.
   */
  returnReason?: string;
  /** Payments. */
  payment: {
    paymentType: string;
    paymentMethod: string | null;
    /** What the payment settles; with a write-off, not the money (`money`). */
    amount: string;
    /**
     * #262: a payment with a write-off only: the money received or paid
     * (`moved`, the paper's main amount), the difference closed without money
     * (`writtenOff`) and what they settle together. Absent from every other
     * payment, which prints `amount` as before.
     */
    money?: PaymentMoney;
    referenceId: string | null;
    /** A bank payment's clearance date, when recorded. */
    clearanceDate: string | null;
    for: { referenceType: string; referenceName: string; amount: string }[];
  } | null;
  /**
   * #47: a sales order (printed as an order confirmation) or a purchase
   * order. Its own status (an order isn't posted: a draft, then confirmed,
   * closed or cancelled through its actions), the reason given for closing
   * or cancelling it, the date the goods are expected, and its payment
   * terms in days. `status` above is draft / submitted (confirmed or
   * closed) / cancelled, for the watermark.
   */
  order: {
    status: 'draft' | 'confirmed' | 'closed' | 'cancelled';
    statusReason: string | null;
    expectedDate: string | null;
    paymentTermDays: number | null;
  } | null;
  terms: string | null;
  /**
   * The document's content hash, as approvals sign it; null for an order,
   * which isn't approved through the approval core (#47).
   */
  contentHash: string | null;
  /**
   * How the PDF shows amounts (lead tools-task r7): the company country's
   * locale and the document currency's minor unit. The strings above stay
   * the document's values (a draft invoice's after its formulas run, in
   * memory: asItWillPost); only the PDF formats them.
   */
  numberStyle: AmountStyle;
  /**
   * #120 SG6: a Singapore tax invoice only (a GST-registered Singapore
   * company's sales invoice or credit note): what its paper adds, and what
   * it still lacks. Absent from every other print.
   */
  sgTaxInvoice?: SgTaxInvoice;
  /**
   * #120 print sweep 1: a GST-registered Singapore company's Receipt only
   * (a Payment received): the company's GST registration number, which its
   * From block prints as "GST Reg. No." after the UEN
   * (sgTaxInvoice.ts `withSgPaymentReceipt`). Absent from every other print.
   */
  sgPaymentReceipt?: { gstRegistrationNumber: string };
  /**
   * Issue 266: a Vietnamese company's payment printed in Vietnamese only:
   * its paper's title (phiếu thu or phiếu chi for cash alone), the amount in
   * words, the accounts and who signs (vnPaymentPaper.ts). Absent from every
   * other print, which is drawn as before.
   */
  vnPaymentPaper?: VnPaymentPaper;
}

/**
 * The address a document prints for `who`: the one a posted invoice was
 * issued with (#50), otherwise the current address from the contact.
 */
export function printedAddress(
  doc: Doc,
  who: 'party' | 'company',
  current: ContactOut | null
): { address: AddressOut | null; source: 'snapshot' | 'current' | null } {
  const snapshot = addressSnapshot(doc, who);
  if (snapshot)
    return {
      address: snapshot.address,
      source: snapshot.address ? 'snapshot' : null,
    };
  const address = current?.address ?? null;
  return { address, source: address ? 'current' : null };
}

/**
 * #50: whether `doc` prints the addresses it was issued with, so an address
 * added or changed now won't reach this print: a posted invoice with either
 * snapshot set. A draft follows the live addresses, a payment keeps none,
 * and an invoice posted before #50 has neither snapshot: those print the
 * current ones. `printedAddress` decides by it (addressSnapshot).
 */
export function keepsIssuedAddresses(doc: Doc): boolean {
  if (doc.schemaName === PAYMENT || !doc.submitted) return false;
  return Boolean(doc.partyAddressSnapshot || doc.companyAddressSnapshot);
}

/**
 * #50: the address a posted invoice was issued with, or undefined when the
 * document has none to give (keepsIssuedAddresses). Once either snapshot is
 * set, both are what the invoice was issued with: a null one means it was
 * issued without that address, so none prints (as the document view's
 * `addresses` reads them, helpers.invoiceAddresses).
 */
function addressSnapshot(
  doc: Doc,
  who: 'party' | 'company'
): { address: AddressOut | null } | undefined {
  if (!keepsIssuedAddresses(doc)) return undefined;
  const a = parseAddressSnapshot(
    who === 'party' ? doc.partyAddressSnapshot : doc.companyAddressSnapshot
  );
  return {
    address: a ? { ...a, ...formatAddress(a) } : null,
  };
}

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v : null;

function statusOf(doc: Doc): PrintModel['status'] {
  if ((ORDERS as readonly string[]).includes(doc.schemaName)) {
    const s = orderStatusOf(doc);
    return s === 'draft'
      ? 'draft'
      : s === 'cancelled'
      ? 'cancelled'
      : 'submitted';
  }
  return doc.cancelled ? 'cancelled' : doc.submitted ? 'submitted' : 'draft';
}

function orderStatusOf(doc: Doc): NonNullable<PrintModel['order']>['status'] {
  const s = doc.status as string;
  return s === 'confirmed' || s === 'closed' || s === 'cancelled' ? s : 'draft';
}

function titleOf(schemaName: Printable, doc: Doc): string {
  if (schemaName === SALES_ORDER) return 'Sales Order';
  if (schemaName === PURCHASE_ORDER) return 'Purchase Order';
  if (schemaName === PAYMENT)
    return doc.paymentType === 'Pay' ? 'Payment' : 'Receipt';
  if (doc.returnAgainst)
    return schemaName === SALES_INVOICE ? 'Credit Note' : 'Debit Note';
  return schemaName === SALES_INVOICE ? 'Sales Invoice' : 'Purchase Invoice';
}

async function companyOf(fyo: Fyo, doc: Doc): Promise<PrintParty> {
  const contact = await companyContact(fyo);
  const { address, source } = printedAddress(doc, 'company', contact);
  return {
    name: contact.companyName ?? '',
    // The regional field: India's GSTIN, Switzerland's tax ID.
    taxId:
      str(fyo.singles.AccountingSettings?.gstin) ??
      str(fyo.singles.AccountingSettings?.taxId),
    email: contact.email,
    phone: contact.phone,
    address,
    addressSource: source,
  };
}

async function partyOf(
  fyo: Fyo,
  doc: Doc,
  language: PrintLanguage
): Promise<PrintParty | null> {
  const name = str(doc.party);
  if (!name) return null;
  const contact = await partyContact(fyo, name, 'party');
  const { address, source } = printedAddress(doc, 'party', contact);
  // All columns: India adds gstin to the base taxId.
  const row = (await fyo.db.get(ModelNameEnum.Party, name)) as Record<
    string,
    unknown
  >;
  const sg = isSingaporeCompany(fyo);
  const posted =
    (doc.schemaName === 'SalesInvoice' ||
      doc.schemaName === 'PurchaseInvoice') &&
    !!doc.submitted;
  const identity = sg
    ? posted
      ? parseLegalIdentity(doc.partyLegalRegistrationSnapshot)
      : legalIdentity(row)
    : null;
  return {
    name,
    ...(sg
      ? {
          legalRegistrationNumber: identity?.isIndividual
            ? null
            : identity?.legalRegistrationNumber ?? null,
          legalRegistrationLabel: legalRegistrationLabel(
            address?.country,
            language
          ),
        }
      : {}),
    taxId: str(row?.gstin) ?? str(row?.taxId),
    email: contact.email,
    phone: contact.phone,
    address,
    addressSource: source,
    taxIdLabel: sg ? 'GST Reg. No.' : taxIdLabel(address?.country, language),
  };
}

const isZero = (v: unknown) =>
  !v ||
  (typeof (v as { isZero?: () => boolean }).isZero === 'function' &&
    (v as { isZero: () => boolean }).isZero());

/**
 * The discount a print shows: what the invoice posts, every discount of it
 * (the lines' and the invoice's, amounts and percentages), before and after
 * tax (Invoice.getCarvedTotalDiscount, which its grand total takes off).
 * So net − discount + tax = total on the paper, short of redeemed points.
 *
 * Task pr1 (Refs #167): it was the `discountAmount` field, the invoice's
 * own fixed amount, so a line's discount or a percentage printed no row,
 * or only part of it. One after tax is less the tax it carries, which the
 * tax rows leave out (#122).
 *
 * - A note prints it as a positive number (#167, task w1216). One that
 *   gives back a discount an earlier note took too much of prints a minus.
 * - One that doesn't post (posted, or drafted, with discounting off) prints
 *   no row (#167 piece 2, task tb1; sg Q4 C).
 * - Posted, it is read with the discounting it posted with (Invoice.load).
 * - An order carries none.
 */
async function printedDiscount(doc: Doc): Promise<string | null> {
  const invoice = doc as Invoice;
  if (
    typeof invoice.getCarvedTotalDiscount !== 'function' ||
    !takesDiscounts(doc)
  )
    return null;
  await invoice.loadTaxBase();
  const posted = invoice.getCarvedTotalDiscount();
  if (posted.isZero()) return null;
  return moneyToString(invoice.isReturn ? posted.neg() : posted);
}

/**
 * Task lp1 (Refs #176): the points row. Without it net − discount + tax was
 * more than the total by what the points took off.
 *
 * - The amount is what the points row posts, as on the till receipt.
 * - A posted sale is read at the value its points had when it posted.
 * - Issue 201: a return prints those it gives back, the figures positive as
 *   its other ones; one Pacioli can't work out has none.
 */
async function printedLoyalty(doc: Doc): Promise<{ loyalty?: PrintedPoints }> {
  const invoice = doc as Invoice;
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    !invoice.redeemsPoints ||
    invoice.redeemedReturnRefusal()
  )
    return {};
  const stays = invoice.isReturn ? await pointsStaying(invoice) : null;
  return {
    loyalty: {
      ...(await printedPoints(invoice)),
      ...(invoice.isReturn ? { back: true as const } : {}),
      ...(stays
        ? {
            stays: {
              points: String(stays.points),
              worth: moneyToString(stays.value),
              sale: invoice.returnAgainst as string,
            },
          }
        : {}),
    },
  };
}

/** The points a sale redeemed, for its print and its till receipt. */
export async function printedPoints(invoice: Invoice): Promise<PrintedPoints> {
  await invoice.loadTaxBase();
  const amount = moneyToString(await invoice.getPostedLoyaltyValue());
  const worth = moneyToString(await invoice.redeemedLoyaltyValue());
  return {
    points: String(Number(invoice.loyaltyPoints)),
    amount,
    ...(worth === amount ? {} : { worth }),
  };
}

/** Whether the document's discounts come off it (an order has none). */
function takesDiscounts(doc: Doc): boolean {
  return (doc as Invoice).enableDiscounting !== false;
}

/**
 * Task pr1: a line's discount, by the row's own rule: none when discounts
 * don't come off. Task rd2 (#133): `discount` is the amount off each unit,
 * only when the line takes its discount as an amount (a percentage line can
 * keep a stale one); else `discountPercent`, only when it has one.
 */
function lineDiscount(
  doc: Doc,
  row: Doc
): Pick<PrintLine, 'discount' | 'discountPercent'> {
  if (!takesDiscounts(doc)) return { discount: null };
  if (row.setItemDiscountAmount)
    return {
      discount: isZero(row.itemDiscountAmount)
        ? null
        : moneyToString(row.itemDiscountAmount),
    };
  const percent = Number(row.itemDiscountPercent ?? 0);
  return { discount: null, ...(percent ? { discountPercent: percent } : {}) };
}

/**
 * The print model of one document, by its stored values. #120 SG6: a
 * Singapore tax invoice's carries `sgTaxInvoice` (sgTaxInvoice.ts);
 * `options.simplified` (print_document) asks for a simplified one. Print
 * sweep 1: a registered Singapore company's Receipt carries
 * `sgPaymentReceipt`.
 */
export async function printModel(
  fyo: Fyo,
  schemaName: Printable,
  name: string,
  field = 'name',
  language?: PrintLanguage,
  options: SgPrintOptions = {}
): Promise<PrintModel> {
  const doc = await loadDoc(fyo, schemaName, name, field);
  await asItWillPost(doc);
  return withSgTaxInvoice(
    fyo,
    doc,
    await withSgPaymentReceipt(
      fyo,
      await withVnPaymentPaper(
        fyo,
        doc,
        await storedModel(fyo, schemaName, doc, language)
      )
    ),
    options,
    keepsIssuedAddresses(doc)
  );
}

/**
 * #167 piece 2 (task tb1; sg Q4 B and P2): a draft invoice prints what it
 * will post, so its formulas run first, in memory (nothing is saved). Read
 * as last saved, a draft printed stale figures: after discounting was
 * switched, "200.00, GST 9% on 200.00 = 16.20" for a draft that posts GST
 * 18.00; and a credit note completing its sale after tax printed its whole
 * lines and the sale's whole discount, not what is left of them. A posted
 * one keeps its stored amounts, as before, and so does a till sale or
 * refund: it was paid at its saved totals, and the session's close posts
 * it as saved (#159).
 */
async function asItWillPost(doc: Doc): Promise<void> {
  if (doc.submitted || doc.cancelled || doc.tillSession) return;
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice &&
    doc.schemaName !== ModelNameEnum.PurchaseInvoice
  )
    return;
  await doc.runFormulas();
}

async function storedModel(
  fyo: Fyo,
  schemaName: Printable,
  doc: Doc,
  language?: PrintLanguage
): Promise<PrintModel> {
  const status = statusOf(doc);
  // The company's locale (from its country) and the document currency.
  const country = str(fyo.singles.AccountingSettings?.country);
  const locale = (country && getCountryInfo()[country]?.locale) || 'en-US';
  const numberStyle = amountStyle(
    locale,
    str(doc.currency) ?? companyCurrency(fyo)
  );
  const base = {
    schemaName,
    name: doc.name as string,
    title: titleOf(schemaName, doc),
    language: printLanguage(country, language),
    taxIdLabel: isSingaporeCompany(fyo)
      ? 'UEN'
      : taxIdLabel(country, printLanguage(country, language)),
    status,
    watermark:
      status === 'draft'
        ? ('DRAFT' as const)
        : status === 'cancelled'
        ? ('CANCELLED' as const)
        : null,
    date: dateToISO(doc.date),
    dueDate: dateToISO(doc.dueDate),
    company: await companyOf(fyo, doc),
    party: await partyOf(fyo, doc, printLanguage(country, language)),
    terms: str(doc.terms),
    contentHash: (ORDERS as readonly string[]).includes(schemaName)
      ? null
      : documentHash(doc),
    numberStyle,
  };

  if (schemaName === PAYMENT) {
    const money = paymentMoneyOf({
      paymentType: doc.paymentType,
      amount: moneyToString(doc.amount),
      writeoff: moneyToString(doc.writeoff),
    });
    return {
      ...base,
      currency: str(doc.currency) ?? companyCurrency(fyo),
      exchangeRate: null,
      lines: [],
      taxes: [],
      totals: null,
      vatInvoice: null,
      returnAgainst: null,
      order: null,
      payment: {
        paymentType: doc.paymentType as string,
        paymentMethod: str(doc.paymentMethod),
        amount: moneyToString(doc.amount),
        ...(money ? { money } : {}),
        referenceId: str(doc.referenceId),
        clearanceDate: dateToISO(doc.clearanceDate),
        for: ((doc.for as Doc[]) ?? []).map((r) => ({
          referenceType: r.referenceType as string,
          referenceName: r.referenceName as string,
          amount: moneyToString(r.amount),
        })),
      },
    };
  }

  const isOrder = (ORDERS as readonly string[]).includes(schemaName);
  const rate = Number(doc.exchangeRate ?? 1);
  const dong = vndRateView(fyo, doc.currency, rate).vndRate;
  return {
    ...base,
    currency: str(doc.currency) ?? companyCurrency(fyo),
    exchangeRate: rate && rate !== 1 ? rate : null,
    ...(dong
      ? { dongRate: { rate: dong, currency: companyCurrency(fyo) } }
      : {}),
    lines: ((doc.items as Doc[]) ?? []).map((row) => ({
      item: row.item as string,
      description: str(row.description),
      quantity: Number(row.quantity),
      unit: str(row.unit),
      entered: lineInUnit(row).inUnit ?? null,
      rate: moneyToString(row.rate),
      ...lineDiscount(doc, row),
      amount: moneyToString(row.amount),
      tax: str(row.tax),
    })),
    // gst1 (Refs #175): one row per account and rate, from the lines (a
    // stored row's rate is one line's when its lines' rates differ); the
    // parts add up to the stored row. A 0% part with no tax beside other
    // rates (a nil-rated line) prints no row of its own.
    taxes: (await taxRowRates(doc)).flatMap((row) =>
      row.parts
        .filter(
          (p, _, all) => all.length === 1 || p.rate !== 0 || !p.amount.isZero()
        )
        .map((p) => ({
          account: row.account,
          rate: p.rate,
          amount: moneyToString(p.amount),
        }))
    ),
    totals: {
      netTotal: moneyToString(doc.netTotal),
      discount: await printedDiscount(doc),
      ...(await printedLoyalty(doc)),
      grandTotal: moneyToString(doc.grandTotal),
      outstanding:
        status === 'submitted' && !isOrder
          ? moneyToString(doc.outstandingAmount)
          : null,
      ...(status === 'submitted' &&
      !isOrder &&
      str(doc.currency) &&
      str(doc.currency) !== companyCurrency(fyo)
        ? { outstandingCurrency: companyCurrency(fyo) }
        : {}),
    },
    vatInvoice:
      str(doc.invoiceSeries) || str(doc.invoiceNumber) || doc.invoiceDate
        ? {
            series: str(doc.invoiceSeries),
            number: str(doc.invoiceNumber),
            date: dateToISO(doc.invoiceDate),
          }
        : null,
    returnAgainst: str(doc.returnAgainst),
    ...(doc.returnAgainst && returnReasonOf(doc)
      ? { returnReason: returnReasonOf(doc)! }
      : {}),
    order: isOrder
      ? {
          status: orderStatusOf(doc),
          statusReason: str(doc.statusReason),
          expectedDate: dateToISO(doc.expectedDate),
          paymentTermDays:
            doc.paymentTermDays === null || doc.paymentTermDays === undefined
              ? null
              : Number(doc.paymentTermDays),
        }
      : null,
    payment: null,
  };
}
