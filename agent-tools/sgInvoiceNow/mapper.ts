/**
 * #120 InvoiceNow 3b-4 (3b plan §5.1 and §5.4): one posted SGD sales
 * invoice or credit note as its InvoiceNow file, a UBL 2.1 `Invoice` (380)
 * or `CreditNote` (381) for IRAS (Type 2). A pure function: it reads no
 * database, no clock and no locale, writes with xml.ts, and sends nothing
 * (the Human's decision A: prepare only).
 *
 * - `input` is the shared loader's strict-mode mapper input
 *   (document.ts): posted data only, and the refusals it carries.
 * - `pinned` is binding.ts's pinnedInputsOf: the seller's name, UEN, GST
 *   registration number and Peppol ID, and the unit codes, read live and
 *   pinned per file version (the lead's L8). They have no posted snapshot.
 * The buyer's GST registration number (IBT-048) is the input's, signed at
 * posting (task gstn), never Party.taxId (L15/L16): written when signed,
 * left out when not. A customer-accounting (SRCA-S) document is mapped only
 * with it, with IRAS's statement in its Note [S15 §11.21].
 *
 * Sources, cited on each element below: the slice-3 plan's §1.1 and §1.2
 * rows (IRAS's data specification, TX2 Annex 1.4.3 [R9], and its
 * Schematron v0.4 [R6], by IBT and IRASC5 number), the 3b plan's §5.1
 * table, and the e-Tax Guide [S15]. Nothing from IRAS's zip is copied here
 * (the lead's interim rule); IRAS's Schematron runs in 3e.
 *
 * The figures are the GST F5's own (3b plan §5.4; IRAS S15 §12.1: the data
 * should "tally with what they submit in their GST returns"):
 * - each TaxSubtotal is one of the document's F5 parts (postedPartsOf),
 *   never re-summed lines;
 * - each line's LineExtensionAmount is its F5 line base rounded to cents;
 *   the cents left over within a code go to that code's largest line (the
 *   first of equals), so the lines add up to the part, and `notes` says so.
 *   Only rounding: a part that isn't its lines' bases summed, then rounded
 *   (sgGstF5.ts), throws INVOICENOW_F5_MISMATCH. Since WP1.1 an SGD line,
 *   its discount and its share of an invoice discount are kept to the
 *   cent, so a residue arises only on a file posted before WP1.1;
 * - the LegalMonetaryTotal is the parts' sums: no allowance and no prepaid
 *   amount, since every discount is in the lines' bases since #122 (the
 *   loader refuses an invoice posted the old way, and loyalty points);
 * - a credit note's amounts and quantities are magnitudes (Pacioli posts a
 *   return negative; slice-3 plan §1.2, totals).
 * The tie is checked before any byte is written: a TaxSubtotal that isn't
 * its part, lines that don't add up to it, or a total that isn't the parts'
 * sum throws INVOICENOW_F5_MISMATCH. Nothing is ever adjusted silently.
 *
 * The bytes depend on `input` and `pinned` alone: the same input gives the
 * same bytes. The elements are in the UBL 2.1 XSD's order (UBL-Invoice-2.1
 * and UBL-CreditNote-2.1): CustomizationID, ProfileID, ID, UUID,
 * IssueDate, DueDate (an invoice only), the type code, Note,
 * DocumentCurrencyCode, BillingReference, AccountingSupplierParty,
 * AccountingCustomerParty, TaxTotal, LegalMonetaryTotal, then the lines.
 * The TaxSubtotals follow IRAS's code order (regional/sg.ts
 * SG_GST_SALES_CODES), the lines their posted order.
 */
import { createHash } from 'crypto';
import { SG_GST_SALES_CODES, SgGstCode, sgGstCodeRate } from 'regional/sg';
import { getCountryCodeFromCountry } from 'utils/misc';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
  ZERO,
} from '../decimal';
import { A4_LABELS } from '../print/pdfEngine';
import { sgGstRateOn } from '../print/sgTaxInvoice';
import { PEPPOL_ID_SHAPE } from '../tools/invoiceNowStored';
import type { InvoiceNowPinnedInputs } from './binding';
import {
  INVOICENOW_CUSTOMER_ACCOUNTING_CODE,
  invoiceNowCustomerAccountingText,
  invoiceNowCustomerAccountingUnsigned,
  invoiceNowRateMismatches,
  invoiceNowRateMismatchText,
} from './document';
import type {
  InvoiceNowFileInput,
  InvoiceNowFileLine,
  InvoiceNowRefusalCode,
} from './document';
import { invoiceNowOwnerConfirmsLegalId } from './readiness';
import { PINT_SG_CUSTOMIZATION, PINT_SG_SALES_PROFILE } from './sbdh';
import { el, ublRoot, UblDocumentType, xmlBytes } from './xml';

/**
 * The mapper's version, recorded with every file (3b plan §3, the record's
 * `mapperVersion`). Bump it on any change to the bytes this module writes
 * for the same input: a new version makes a revision (3b plan §2.5).
 * - sg-sales-1: 3b-4.
 * - sg-sales-2 (#120 ibt048): the buyer's PartyTaxScheme (IBT-048) from
 *   the signed number, so a sale or credit note to a customer with one
 *   gets new bytes; SRCA-S documents with it are mapped.
 * - sg-sales-3 (#120 ca-threshold): noteOf ends a reason ending in ":",
 *   ";" or "," with a full stop instead of adding one after it, and adds
 *   none after "…": new bytes only for an SRCA-S credit note with such a
 *   reason (unreleased sg-sales-2 files included), so its revision names
 *   mapperVersion, never "document".
 */
export const MAPPER_VERSION = 'sg-sales-3';

/** IRAS's scheme for the seller's and buyer's endpoints [R8 §2.10]. */
export const INVOICENOW_ENDPOINT_SCHEME = '0195';

export type InvoiceNowMapCode =
  | InvoiceNowRefusalCode
  | 'INVOICENOW_F5_MISMATCH'
  | 'INVOICENOW_PINNED_MISSING'
  | 'INVOICENOW_UNMAPPABLE';

/** Why the mapper made no file: a code and English words. */
export class InvoiceNowMapError extends Error {
  constructor(readonly code: InvoiceNowMapCode, message: string) {
    super(message);
    this.name = 'InvoiceNowMapError';
  }
}

/** What 3b-6's validation summary records beside a file. */
export interface InvoiceNowFileNote {
  code:
    | 'REASON_DERIVED'
    | 'REASON_WITHOUT_WORDS'
    | 'LINE_ROUNDING_RESIDUE'
    | 'OS_LINES_PROVISIONAL';
  text: string;
  /** LINE_ROUNDING_RESIDUE: the IRAS code, the line and the cents moved. */
  taxCode?: string;
  line?: number;
  amount?: string;
}

export interface InvoiceNowSalesFile {
  /** The UBL bytes: UTF-8, no byte order mark (xml.ts). */
  xml: Buffer;
  /** Of `xml`, lowercase hex. */
  sha256: string;
  documentType: UblDocumentType;
  mapperVersion: string;
  notes: InvoiceNowFileNote[];
}

/* ------------------------------------------------------------------ */
/* Figures                                                             */
/* ------------------------------------------------------------------ */

const CURRENCY = 'SGD';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** An amount, to the cent (IRAS: at most 2 decimals [T2A; IRASC5-076+]). */
const money = (u: Units) => formatUnits(roundHalfAwayFromZero(u, 2), 2);

/** An amount element with its currency [IRASC5 currency checks]. */
const amount = (name: string, u: Units) =>
  el(name, money(u), [['currencyID', CURRENCY]]);

/**
 * The net price, `net ÷ quantity`, rounded half away from zero to 6
 * decimals, with at least 2: IRAS sets no decimal limit on IBT-146
 * (slice-3 plan §1.6), so the precision is Pacioli's choice.
 */
function unitPrice(net: Units, quantity: Units): string {
  const exact = (net * WHOLE * 2n + quantity) / (2n * quantity);
  return formatUnits(roundHalfAwayFromZero(exact, 6), 2);
}

/**
 * The customer-accounting statement for an SRCA-S document's Note
 * (IBT-022), from the SRCA-S part's base (its magnitude is used) and
 * `rate`, the GST rate in percent on the original invoice's date
 * (invoiceNowCustomerAccountingRateDate, read by print's sgGstRateOn). The
 * GST is that base at `rate`, to the cent, half away from zero, as the
 * printed statement rounds it (sgTaxInvoice.ts), written "SGD 1080.00": a
 * file has no locale (inferred).
 * - An invoice: SG9a's paper sentence, imported, not copied (pdfEngine.ts,
 *   the words sgTaxInvoice.ts's model prints) [S15 §11.21]: "Sale made
 *   under customer accounting. Customer to account for GST of SGD x."
 * - A credit note: IRAS's statement for a credit given [S23 §9.5.2], the
 *   words a credit note's paper prints since print sweep 1, imported too
 *   (pdfEngine.ts), so print and file can't drift apart: "Customer
 *   accounting: Customer to account for output tax adjustment of -SGD x to
 *   IRAS.", x the GST on the credit.
 */
export function invoiceNowCustomerAccountingStatement(
  type: 'invoice' | 'credit-note',
  srcaSBase: Units,
  rate: number
): string {
  const gst = `${CURRENCY} ${money((abs(srcaSBase) * BigInt(rate)) / 100n)}`;
  return type === 'invoice'
    ? A4_LABELS.en.sg.customerAccountingStatement.split('{amount}').join(gst)
    : A4_LABELS.en.sg.customerAccountingCreditStatement
        .split('{amount}')
        .join(gst);
}

/**
 * The date the customer-accounting rate is read on, as print reads it
 * (sgTaxInvoice.ts, sweep 2): an invoice's own date; a credit note's
 * original's [S23 §9.5.2], or its own when the original's can't be read.
 */
export const invoiceNowCustomerAccountingRateDate = (
  input: Pick<InvoiceNowFileInput, 'type' | 'date' | 'original'>
) =>
  input.type === 'credit-note'
    ? input.original?.date ?? input.date
    : input.date;

/**
 * IBT-022 (PINT SG: `cbc:Note` 0..1, ibr-sr-51 "Note (ibt-022) MUST occur
 * maximum once"): a credit note's reason, then an SRCA-S document's
 * statement, in one Note (3b plan §5.1). The reason ends with a full stop
 * before the statement: a trailing ":", ";" or "," (and the spaces around
 * them) gives way to it (#120 ca-threshold, the verifier's S4-3: never
 * "returned:."), and a reason already ending in ".", "!", "?" or "…"
 * ("..." included) gets none. A reason of those marks alone leaves the
 * statement. Without a statement the reason is written as signed. A
 * reason with no letter or digit is noted beside the file
 * (REASON_WITHOUT_WORDS, invoiceNowSalesFile), never changed in it.
 */
function noteOf(reason: string | null, statement: string | null) {
  if (!reason || !statement) return reason ?? statement;
  const r = reason.trim().replace(/[\s:;,]+$/u, '');
  if (!r) return statement;
  return `${r}${/[.!?…]$/u.test(r) ? '' : '.'} ${statement}`;
}

/**
 * A rate in percent as IRAS's examples write it: 9, 0. The code's rate
 * (regional/sg.ts: one rate per code, 9% since 2024, no history); a line
 * posted at another rate is refused before this (INVOICENOW_RATE_MISMATCH).
 */
const percent = (code: string) => String(sgGstCodeRate(code as SgGstCode));

/** IRAS's code order for the TaxSubtotals; any other code after, by name. */
const codeOrder = (a: string, b: string) => {
  const order = SG_GST_SALES_CODES as readonly string[];
  const ia = order.indexOf(a);
  const ib = order.indexOf(b);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0 || ib >= 0) return ia >= 0 ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

interface Subtotal {
  code: string;
  taxable: Units;
  tax: Units;
}

interface Totals {
  lineExtension: Units;
  taxExclusive: Units;
  taxInclusive: Units;
  payable: Units;
  tax: Units;
}

interface MappedLine {
  line: InvoiceNowFileLine;
  code: string;
  /** IBT-153: the description, else the item. */
  name: string;
  /** The LineExtensionAmount, a magnitude, to the cent. */
  net: Units;
  /** The quantity's magnitude. */
  quantity: Units;
  unitCode: string;
}

/**
 * The F5 tie, checked at run time (3b plan §5.4): each TaxSubtotal's
 * TaxableAmount and TaxAmount equal the document's F5 part (a credit
 * note's as a magnitude), each code's lines add up to its part, and the
 * totals equal the parts' sums. Throws INVOICENOW_F5_MISMATCH, naming each
 * difference; never adjusts.
 */
function tieToF5(
  input: InvoiceNowFileInput,
  sign: bigint,
  subtotals: readonly Subtotal[],
  lines: readonly MappedLine[],
  totals: Totals
): void {
  const problems: string[] = [];
  const parts = input.parts.parts.filter((p) => p.code);
  if (subtotals.length !== parts.length)
    problems.push(
      `${subtotals.length} TaxSubtotals for ${parts.length} F5 parts`
    );
  let base = ZERO;
  let gst = ZERO;
  for (const p of parts) {
    const want = { taxable: p.base * sign, tax: p.gst * sign };
    base += want.taxable;
    gst += want.tax;
    const s = subtotals.find((x) => x.code === p.code);
    if (!s) problems.push(`no TaxSubtotal for ${p.code ?? ''}`);
    else if (s.taxable !== want.taxable || s.tax !== want.tax)
      problems.push(
        `${p.code ?? ''}: TaxSubtotal ${money(s.taxable)} and ${money(
          s.tax
        )}, F5 part ${money(want.taxable)} and ${money(want.tax)}`
      );
    const sum = lines
      .filter((l) => l.code === p.code)
      .reduce((a, l) => a + l.net, ZERO);
    if (sum !== want.taxable)
      problems.push(
        `${p.code ?? ''}: lines add up to ${money(sum)}, F5 part ${money(
          want.taxable
        )}`
      );
  }
  const expect: [keyof Totals, Units][] = [
    ['lineExtension', base],
    ['taxExclusive', base],
    ['tax', gst],
    ['taxInclusive', base + gst],
    ['payable', base + gst],
  ];
  for (const [key, value] of expect)
    if (totals[key] !== value)
      problems.push(`${key} ${money(totals[key])}, F5 sum ${money(value)}`);
  if (problems.length) throw f5Mismatch(input, problems);
}

/** INVOICENOW_F5_MISMATCH, naming each difference. */
function f5Mismatch(input: InvoiceNowFileInput, problems: string[]) {
  return new InvoiceNowMapError(
    'INVOICENOW_F5_MISMATCH',
    `${input.name}: the file doesn’t tally with the GST F5 (${problems.join(
      '; '
    )}). Nothing was adjusted, and no file is made: report it as a fault in Pacioli, with the document’s number.`
  );
}

/* ------------------------------------------------------------------ */
/* The mapper                                                          */
/* ------------------------------------------------------------------ */

/** One posted SGD sales invoice or credit note as its InvoiceNow file. */
export function invoiceNowSalesFile(
  input: InvoiceNowFileInput,
  pinned: InvoiceNowPinnedInputs
): InvoiceNowSalesFile {
  if (input.refusals.length)
    throw new InvoiceNowMapError(
      input.refusals[0].code,
      input.refusals.map((r) => r.text).join(' ')
    );
  // L16, narrowed: a customer-accounting document without the signed
  // customer GST number is refused here too, whatever refusals its input
  // carries (document.ts). The owner can still confirm the number exactly
  // where the check's PARTY_LEGAL_ID_NOT_CONFIRMED rule says (the L20
  // verifier's S4-D3c: its predicate, so not on a till sale or a document
  // naming no party); the input is posted (the loader throws on a draft).
  if (invoiceNowCustomerAccountingUnsigned(input))
    throw new InvoiceNowMapError(
      'INVOICENOW_CUSTOMER_ACCOUNTING',
      invoiceNowCustomerAccountingText(
        input.name,
        invoiceNowOwnerConfirmsLegalId({
          side: input.schemaName === 'SalesInvoice' ? 'sales' : 'purchase',
          draft: false,
          customerException: input.customerException,
          party: { name: input.party, legalIdentity: input.legalIdentity },
        })
          ? input.party
          : null
      )
    );
  // The verifier's S4: Percent is the code's rate, so a line posted at
  // another (document.ts invoiceNowRateMismatches) is refused, never
  // written beside amounts that disagree with it.
  const off = invoiceNowRateMismatches(input.lines);
  if (off.length)
    throw new InvoiceNowMapError(
      'INVOICENOW_RATE_MISMATCH',
      invoiceNowRateMismatchText(input.name, off)
    );
  const unmappable = (why: string) =>
    new InvoiceNowMapError(
      'INVOICENOW_UNMAPPABLE',
      `${input.name}: ${why}, so no file is made.`
    );
  const missing = (what: string) =>
    new InvoiceNowMapError(
      'INVOICENOW_PINNED_MISSING',
      `${input.name}: the file needs ${what}, and none is set, so no file is made.`
    );
  if (input.schemaName !== 'SalesInvoice')
    throw unmappable('it is not a sales invoice or credit note');
  if (input.currency !== CURRENCY)
    throw unmappable(`it is in ${input.currency}, not SGD`);
  if (!input.documentUuid) throw unmappable('it has no UUID');
  if (!DATE.test(input.date)) throw unmappable('it has no date');
  const credit = input.type === 'credit-note';
  // Pacioli posts a return negative; the file carries magnitudes.
  const sign = credit ? -1n : 1n;
  const documentType: UblDocumentType = credit ? 'CreditNote' : 'Invoice';
  const notes: InvoiceNowFileNote[] = [];

  // The pinned live inputs (L8).
  const seller = pinned.seller;
  if (!seller.name) throw missing('the company’s name');
  if (!seller.uen) throw missing('the company’s UEN');
  if (!seller.gstNumber) throw missing('the company’s GST registration number');
  if (!seller.peppolId) throw missing('the company’s Peppol ID');
  const prefix = `${INVOICENOW_ENDPOINT_SCHEME}:`;
  // #120 3b-6, the lead's S3 from inf0: IMDA's whole form, not only the
  // scheme, so an ID stored before inf0 as `0195:<bare UEN>` is refused.
  if (!PEPPOL_ID_SHAPE.test(seller.peppolId))
    throw unmappable(
      `the company’s Peppol ID ${seller.peppolId} isn’t in IMDA’s form: the scheme ${INVOICENOW_ENDPOINT_SCHEME}:, then SGUEN, SGUXN or SGGST and the number, such as 0195:SGUEN202612345A (0195:SGUEN<UEN> for a business with a UEN)`
    );
  const iso = (country: string, whose: string) => {
    const code = getCountryCodeFromCountry(country).toUpperCase();
    if (!code)
      throw unmappable(
        `the country "${country}" in ${whose} address has no ISO code in Pacioli’s country list`
      );
    return code;
  };

  // The lines: each F5 line base to the cent, the residue within a code on
  // its largest line (the first of equals).
  const parts = input.parts.parts;
  for (const p of parts)
    if (!p.code)
      throw unmappable('a line has no IRAS code of its side (an F5 part)');
  const rounded = input.lines.map((l) => roundHalfAwayFromZero(l.base, 2));
  for (const l of input.lines)
    if (!l.code || !parts.some((p) => p.code === l.code))
      throw unmappable(`line ${l.line} isn’t in any F5 part`);
  for (const p of [...parts].sort((a, b) =>
    codeOrder(a.code ?? '', b.code ?? '')
  )) {
    const at = input.lines
      .map((l, i) => (l.code === p.code ? i : -1))
      .filter((i) => i >= 0);
    // The F5 part is its lines' bases summed, then rounded (sgGstF5.ts):
    // a part that isn't is no rounding, and nothing is spread to hide it.
    const exact = at.reduce((a, i) => a + input.lines[i].base, ZERO);
    if (roundHalfAwayFromZero(exact, 2) !== p.base)
      throw f5Mismatch(input, [
        `${p.code ?? ''}: lines add up to ${money(
          exact * sign
        )}, F5 part ${money(p.base * sign)}`,
      ]);
    const residue = at.reduce((a, i) => a - rounded[i], p.base);
    if (residue === ZERO || !at.length) continue;
    const largest = at.reduce((best, i) =>
      abs(rounded[i]) > abs(rounded[best]) ? i : best
    );
    rounded[largest] += residue;
    notes.push({
      code: 'LINE_ROUNDING_RESIDUE',
      taxCode: p.code ?? '',
      line: input.lines[largest].line,
      amount: money(residue * sign),
      text: `${p.code ?? ''}: ${money(
        residue * sign
      )} of rounding went to line ${
        input.lines[largest].line
      }, the code’s largest, so its lines add up to the F5 part ${money(
        p.base * sign
      )}.`,
    });
  }
  const lines: MappedLine[] = input.lines.map((l, i) => {
    const net = rounded[i] * sign;
    if (net < ZERO)
      throw unmappable(
        `line ${l.line} is ${
          credit ? 'positive on a credit note' : 'negative on an invoice'
        }`
      );
    if (l.quantity === null || !Number.isFinite(l.quantity) || !l.quantity)
      throw unmappable(`line ${l.line} has no quantity`);
    if (credit ? l.quantity > 0 : l.quantity < 0)
      throw unmappable(
        `line ${l.line}’s quantity is ${
          credit ? 'positive on a credit note' : 'negative on an invoice'
        }`
      );
    const name = l.description ?? l.item;
    if (!name) throw unmappable(`line ${l.line} has no item name`);
    const unitCode = pinned.unitCodes[l.unit];
    if (!unitCode) throw missing(`the unit ${l.unit}’s UN/ECE code`);
    return {
      line: l,
      code: l.code as string,
      name,
      net,
      quantity: parseUnits(Math.abs(l.quantity)) as Units,
      unitCode,
    };
  });

  // The TaxSubtotals: the F5 parts themselves, never re-summed lines.
  const subtotals: Subtotal[] = [...parts]
    .sort((a, b) => codeOrder(a.code ?? '', b.code ?? ''))
    .map((p) => ({
      code: p.code as string,
      taxable: p.base * sign,
      tax: p.gst * sign,
    }));
  for (const s of subtotals)
    if (s.taxable < ZERO || s.tax < ZERO)
      throw unmappable(
        `its ${s.code} F5 part is ${
          credit ? 'positive on a credit note' : 'negative on an invoice'
        }`
      );
  const base = subtotals.reduce((a, s) => a + s.taxable, ZERO);
  const gst = subtotals.reduce((a, s) => a + s.tax, ZERO);
  const totals: Totals = {
    lineExtension: base,
    taxExclusive: base,
    taxInclusive: base + gst,
    payable: base + gst,
    tax: gst,
  };
  tieToF5(input, sign, subtotals, lines, totals);

  // The Note (IBT-022): a credit note's reason, signed or derived (L5),
  // then an SRCA-S document's statement [S15 §11.21; S23 §9.5.2].
  if (credit && !input.returnReason)
    throw unmappable('the credit note has no reason (IRASC5-072)');
  if (credit && input.reasonSource === 'derived')
    notes.push({
      code: 'REASON_DERIVED',
      text: `The credit note was posted without a reason, so its Note is worded by Pacioli from the invoice it credits: "${
        input.returnReason ?? ''
      }". It is not signed by the approval.`,
    });
  const srcaS = parts.find(
    (p) => p.code === INVOICENOW_CUSTOMER_ACCOUNTING_CODE
  );
  let statement: string | null = null;
  if (srcaS) {
    // The rate on the original invoice's date (print's sgGstRateOn); none
    // before customer accounting began, when a file can't state it.
    const rateDate = invoiceNowCustomerAccountingRateDate(input);
    const rate = sgGstRateOn(rateDate);
    if (rate === null)
      throw unmappable(
        `it is a customer-accounting sale (SRCA-S), and its statement takes the GST rate on ${
          credit ? 'the original invoice’s date' : 'its date'
        }, ${rateDate}, before customer accounting began on 1 January 2019, when Pacioli states no rate (its print states none either). Check how the sale was accounted for with the owner or their accountant`
      );
    statement = invoiceNowCustomerAccountingStatement(
      input.type,
      srcaS.base,
      rate
    );
  }
  // #120 sweep 6 (B5): a reason with no letter or digit (":;,", " : ")
  // leaves the Note as the statement alone, or as those marks; posting
  // allows it (only a blank one is refused). Noted, never refused, and the
  // bytes are the same with or without the note (MAPPER_VERSION stays).
  if (credit && input.returnReason && !/[\p{L}\p{N}]/u.test(input.returnReason))
    notes.push({
      code: 'REASON_WITHOUT_WORDS',
      text: `The credit note’s reason, "${
        input.returnReason
      }", has no words, so its Note ${
        statement
          ? 'carries the customer-accounting statement alone'
          : 'is those marks alone'
      }. Check with the owner whether to correct the credit note before the file goes to the Access Point.`,
    });
  const note = noteOf(credit ? input.returnReason : null, statement);
  // A5 (provisional): an OS line inside an in-scope document stays a line,
  // with its own TaxSubtotal: the document is in scope whole [S15 7.4].
  const osLines = lines.filter((l) => l.code === 'OS').map((l) => l.line.line);
  if (osLines.length && subtotals.length > 1)
    notes.push({
      code: 'OS_LINES_PROVISIONAL',
      text: `${osLines.length === 1 ? 'Line' : 'Lines'} ${osLines.join(', ')} ${
        osLines.length === 1 ? 'is' : 'are'
      } out of scope (OS) in a document in scope whole [S15 7.4], so ${
        osLines.length === 1 ? 'it goes' : 'they go'
      } in with ${
        osLines.length === 1 ? 'its' : 'their'
      } own GST breakdown, provisionally: whether IRAS wants out-of-scope lines in the file is a question for an accountant that is still open.`,
    });

  // The buyer (the customer). An individual: "NA" for the endpoint, the
  // name, the UEN and any part of the address the snapshot lacks
  // [S15 9.7; R9 Annex B and change log 1.4.2], provisionally (A7).
  const identity = input.legalIdentity;
  const individual = identity?.isIndividual === true;
  const number = identity?.legalRegistrationNumber?.trim() || null;
  if (!individual && !number)
    throw unmappable('the customer’s legal identity has no number');
  if (!individual && !input.party) throw unmappable('it names no customer');
  const buyerAddress = input.partyAddress;
  const company = input.companyAddress;
  if (!company?.addressLine1 || !company.postalCode || !company.country)
    throw unmappable('the company’s posted address lacks a part');
  if (
    !individual &&
    (!buyerAddress?.addressLine1 ||
      !buyerAddress.postalCode ||
      !buyerAddress.country)
  )
    throw unmappable('the customer’s posted address lacks a part');
  const NA = 'NA';
  // The buyer's legal number in the file: NA for an individual.
  const buyerNumber = individual || !number ? NA : number;
  // IBT-048: the signed number only (the loader's, from the snapshot).
  const buyerGst = input.partyGstRegistrationNumber?.trim() || null;

  const supplier = el('cac:AccountingSupplierParty', [
    el('cac:Party', [
      // IBT-034, seller endpoint (slice-3 plan §1.2 seller row; 3b plan
      // §5.1): the pinned Peppol ID without its scheme prefix, the scheme
      // as the attribute.
      el('cbc:EndpointID', seller.peppolId.slice(prefix.length), [
        ['schemeID', INVOICENOW_ENDPOINT_SCHEME],
      ]),
      // IBT-035, -038, -040 (slice-3 plan §1.2 seller address row): the
      // posted companyAddressSnapshot (#50), never PrintSettings now; the
      // country as its ISO code (fixtures/countryInfo.json).
      el('cac:PostalAddress', [
        el('cbc:StreetName', company.addressLine1),
        el('cbc:PostalZone', company.postalCode),
        el('cac:Country', [
          el('cbc:IdentificationCode', iso(company.country, 'the company’s')),
        ]),
      ]),
      // IBT-031 + "GST" (slice-3 plan §1.2 seller GST number row): the
      // pinned GST registration number.
      el('cac:PartyTaxScheme', [
        el('cbc:CompanyID', seller.gstNumber),
        el('cac:TaxScheme', [el('cbc:ID', 'GST')]),
      ]),
      // IBT-027 and IBT-030 (slice-3 plan §1.2 seller legal name and UEN
      // rows; IRASC5-026): the pinned company name and UEN.
      el('cac:PartyLegalEntity', [
        el('cbc:RegistrationName', seller.name),
        el('cbc:CompanyID', seller.uen),
      ]),
    ]),
  ]);

  const customer = el('cac:AccountingCustomerParty', [
    el('cac:Party', [
      // IBT-049 (slice-3 plan §1.2 buyer endpoint row; IRASC5-027/028):
      // C5UID + the snapshot's number [R8 §2.10.2], or NA for an
      // individual [R9 Annex B].
      el('cbc:EndpointID', individual ? NA : `C5UID${buyerNumber}`, [
        ['schemeID', INVOICENOW_ENDPOINT_SCHEME],
      ]),
      // IBT-050, -053, -055 (slice-3 plan §1.2 buyer address row;
      // IRASC5-029/030/031): the posted partyAddressSnapshot, never the
      // party now; NA for an individual's missing part [S15 9.7] (A7).
      el('cac:PostalAddress', [
        el('cbc:StreetName', buyerAddress?.addressLine1 ?? NA),
        el('cbc:PostalZone', buyerAddress?.postalCode ?? NA),
        el('cac:Country', [
          el(
            'cbc:IdentificationCode',
            buyerAddress?.country
              ? iso(buyerAddress.country, 'the customer’s')
              : NA
          ),
        ]),
      ]),
      // IBT-048 + "GST" (slice-3 plan §1.2 buyer GST number row; PINT SG:
      // PartyTaxScheme 0..1, CompanyID and TaxScheme 1..1, as the seller's
      // IBT-031): the customer's GST registration number as signed at
      // posting (task gstn), never Party.taxId (L15/L16). Optional on
      // sales [R9 Annex B], so left out when none was signed; required for
      // customer accounting [S15 §11.21], refused above without it.
      ...(buyerGst
        ? [
            el('cac:PartyTaxScheme', [
              el('cbc:CompanyID', buyerGst),
              el('cac:TaxScheme', [el('cbc:ID', 'GST')]),
            ]),
          ]
        : []),
      // IBT-044 and IBT-047 (slice-3 plan §1.2 buyer name and UEN rows;
      // IRASC5-033/034): the posted party and the snapshot's number, or
      // NA and NA for an individual [R9 change log 1.4.2] (A7).
      el('cac:PartyLegalEntity', [
        el('cbc:RegistrationName', individual ? NA : (input.party as string)),
        el('cbc:CompanyID', buyerNumber),
      ]),
    ]),
  ]);

  // IBT-110, -116, -117, -118, -119 (slice-3 plan §1.2 GST breakdown row):
  // one TaxSubtotal per code and rate, the F5's parts (3b plan §5.4); the
  // IRAS code as the category [P2 §3.1 Table 3; slice-3 plan §1.3] and the
  // code's rate (regional/sg.ts: the template's name is the code).
  const taxTotal = el('cac:TaxTotal', [
    amount('cbc:TaxAmount', totals.tax),
    ...subtotals.map((s) =>
      el('cac:TaxSubtotal', [
        amount('cbc:TaxableAmount', s.taxable),
        amount('cbc:TaxAmount', s.tax),
        el('cac:TaxCategory', [
          el('cbc:ID', s.code),
          el('cbc:Percent', percent(s.code)),
          el('cac:TaxScheme', [el('cbc:ID', 'GST')]),
        ]),
      ])
    ),
  ]);

  // IBT-106, -109, -112, -115 (slice-3 plan §1.2 totals row; IRASC5-050 to
  // -058): the parts' sums; no allowance, no prepaid amount (3b plan
  // §5.1, inferred).
  const monetary = el('cac:LegalMonetaryTotal', [
    amount('cbc:LineExtensionAmount', totals.lineExtension),
    amount('cbc:TaxExclusiveAmount', totals.taxExclusive),
    amount('cbc:TaxInclusiveAmount', totals.taxInclusive),
    amount('cbc:PayableAmount', totals.payable),
  ]);

  const lineEls = lines.map((l) =>
    el(credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine', [
      // IBT-126 (slice-3 plan §1.2 line ID row): the row's index.
      el('cbc:ID', String(l.line.line)),
      // IBT-129, IBT-130 (slice-3 plan §1.2 quantity row; IRASC5-060/061):
      // the quantity's magnitude, and the pinned UN/ECE code of its unit.
      el(
        credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity',
        formatUnits(l.quantity, 0),
        [['unitCode', l.unitCode]]
      ),
      // IBT-131 (slice-3 plan §1.2 line net row; 3b plan §5.1): the F5
      // line base to the cent, the code's residue on its largest line.
      amount('cbc:LineExtensionAmount', l.net),
      el('cac:Item', [
        // IBT-153 (slice-3 plan §1.2 item name row): the description,
        // else the item.
        el('cbc:Name', l.name),
        // IBT-151, -152 (slice-3 plan §1.2 item GST row): the IRAS code
        // and its rate.
        el('cac:ClassifiedTaxCategory', [
          el('cbc:ID', l.code),
          el('cbc:Percent', percent(l.code)),
          el('cac:TaxScheme', [el('cbc:ID', 'GST')]),
        ]),
      ]),
      // IBT-146 (slice-3 plan §1.2 net price row; IRASC5-069/070): the
      // line net ÷ the quantity (3b plan §5.1, inferred), not negative.
      el('cac:Price', [
        el('cbc:PriceAmount', unitPrice(l.net, l.quantity), [
          ['currencyID', CURRENCY],
        ]),
      ]),
    ])
  );

  const root = ublRoot(documentType, [
    // IBT-024 (slice-3 plan §1.1: T2A Annex B; S15 Annex A).
    el('cbc:CustomizationID', PINT_SG_CUSTOMIZATION),
    // IBT-023, the sales profile (slice-3 plan §1.1).
    el('cbc:ProfileID', PINT_SG_SALES_PROFILE),
    // IBT-001 (slice-3 plan §1.2: the number as issued [S13a 3.13]).
    el('cbc:ID', input.name),
    // BT-SG-003 (slice-3 plan §1.2; IRASC5-008): the UUID set on posting.
    el('cbc:UUID', input.documentUuid),
    // IBT-002 (slice-3 plan §1.2): the posted date.
    el('cbc:IssueDate', input.date),
    // IBT-009, when set (slice-3 plan §1.2; no IRAS rule). An invoice
    // only: UBL 2.1's CreditNote has no cbc:DueDate (its XSD; inferred).
    ...(!credit && input.dueDate && DATE.test(input.dueDate)
      ? [el('cbc:DueDate', input.dueDate)]
      : []),
    // IBT-003 (slice-3 plan §1.1: "380 = Commercial invoice 381 = Credit
    // Note" [T2A]).
    el(
      credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode',
      credit ? '381' : '380'
    ),
    // IBT-022 (slice-3 plan §1.2 note row; IRASC5-072 for a credit note).
    ...(note ? [el('cbc:Note', note)] : []),
    // IBT-005 (slice-3 plan §1.2): SGD (3b refuses others; 3c).
    el('cbc:DocumentCurrencyCode', CURRENCY),
    // IBT-025, IBT-026 (slice-3 plan §1.2 preceding invoice row and §1.5
    // [S15 §11.6]): the original's posted number, and its date when read.
    ...(credit && input.original
      ? [
          el('cac:BillingReference', [
            el('cac:InvoiceDocumentReference', [
              el('cbc:ID', input.original.name),
              ...(input.original.date && DATE.test(input.original.date)
                ? [el('cbc:IssueDate', input.original.date)]
                : []),
            ]),
          ]),
        ]
      : []),
    supplier,
    customer,
    taxTotal,
    monetary,
    ...lineEls,
  ]);
  const xml = xmlBytes(root);
  return {
    xml,
    sha256: createHash('sha256').update(xml).digest('hex'),
    documentType,
    mapperVersion: MAPPER_VERSION,
    notes,
  };
}
