/**
 * Pacioli (Singapore, SG8 of plan-120, preview): `get_sg_gst_listings`,
 * IRAS's GST sales and purchase listings as CSV, for the F5's own period.
 * Read-only: Pacioli never sends anything to IRAS.
 *
 * IRAS, Record Keeping Guide for GST-registered businesses (12th ed., 30 Jan
 * 2026): 4.6 asks that records can be produced "upon request by IRAS" as
 * delimited text such as CSV, and names no fields; 5.11.1 and 5.12.1 set the
 * listings' columns. The lead agreed the design (pacioli-sg sg8-questions):
 *
 * - Two CSVs, IRAS's columns verbatim and in its order, then four extras:
 *   GST code, Currency, the amount excluding GST in the invoice's currency
 *   (a foreign-currency invoice only) and Credits (the invoice a credit or
 *   debit note returns). UTF-8 with a BOM, CRLF, RFC 4180 quoting as SG7's
 *   CSV (ui/src/lib/gstF5.ts csvCell), amounts with two decimals and a dot.
 * - One row per posted line: submitted, not-cancelled sales and purchase
 *   invoices dated in the period, credit and debit notes included on their
 *   own date and number, negative. Drafts and cancelled ones drop out, as
 *   from the F5 (sgGstF5.ts invoicesOf, reused).
 * - IRAS's amount columns are in the company's currency (SGD), as the F5
 *   reads them: each line's base excluding GST and its GST on the side's GST
 *   account (sgGstF5.ts scanLines on asPosted, reused), read with the
 *   discounting each document posted with (issue 120).
 * - GST code: the line's IRAS code as SG4 and SG9a make them
 *   (regional/sg.ts): SRLVG and SRCA-S on the sales listing, ME on the
 *   purchase listing, as any other code; an SRCA-S row's GST is 0.00, as a
 *   0% line's. A line with no code, or on another template, is listed with
 *   an empty code and named in a warning, as the F5 names it.
 * - #120 SG9b, the two-sided purchase codes (TXCA and TXRC-TS: one
 *   template, GST-Input at +9% and GST-Output at -9%): the purchase listing
 *   has the line with its code and its input GST, as any purchase. Its
 *   output side, IRAS's supply code (SRCA-C for TXCA, SRRC for TXRC-TS; S3
 *   Appendix 1 lists both under supplies), is a row of the sales listing
 *   with the same value and the output GST, so the sales listing adds up
 *   to Boxes 1 and 6 as the purchase listing does to Boxes 5 and 7 (the
 *   reading closest to the F5: S3 maps the codes to boxes, not to the
 *   listings). That row is the purchase's own: its date, number,
 *   description, currency and Credits; Name of customer is the purchase's
 *   supplier, since the business is the customer itself and the supplier
 *   names the transaction (IRAS's columns don't say; to confirm with the
 *   accountant). The sales listing keeps date order, a sale before a
 *   purchase's output side on the same day.
 * - Destination of goods: on a ZR sales line, the country of the customer's
 *   address as the invoice was posted with it (its snapshot, #50), or the
 *   customer's address now for an invoice posted before snapshots. It is
 *   assumed, not recorded per shipment. Blank on other lines; blank with a
 *   warning when the address has no country.
 * - Supplier's GST registration number: Party.taxId as it stands. A warning
 *   names the suppliers with TX purchases and none; the file never does.
 * - Import permits aren't recorded: the purchase listing holds invoices only.
 * - No general ledger CSV: get_general_ledger gives it.
 *
 * How each document's rows add up to it exactly (the split):
 * 1. The F5's parts: invoiceParts groups the lines by code, rounds each
 *    code's base and GST to the cent and puts the GST's residue against
 *    what the invoice posted on the GST account on its largest part. Each
 *    part's base and GST are apportioned over its own lines in proportion
 *    to their unrounded amounts, by largest remainder (`apportion`: each
 *    line's exact share truncated to the cent, the cents left over to the
 *    largest remainders, so no row goes against its line's sign when a
 *    document's lines all have its total's sign). Lines of mixed sign (a
 *    negative line on an invoice) aren't split in proportion, which blows
 *    the shares up when they nearly cancel: each row starts from its
 *    line's own amount rounded to the cent, and only the difference is
 *    apportioned, over the lines' sizes (`splitOverLines`). So a code's
 *    rows add up to the F5's figure for it, and the GST column to what
 *    the invoice posted on the GST account. Lines with no IRAS code aren't
 *    in a box: their own amounts, rounded.
 * 2. The document: what it posted excluding GST is the party account's
 *    movement less every tax row it posted, plus loyalty points redeemed:
 *    the line the GST was charged on, as the F5 counts it (whether the
 *    points count as a discount is the accountant's to confirm; the F5 names
 *    such a sale). When the rows of step 1 don't add up to it, rounded to
 *    the cent as the F5 prints it (a conversion's per-row rounding, or on an
 *    invoice saved before #122 an invoice-level discount or one after tax,
 *    which the core then took off after computing GST; since #122 GST is on
 *    the discounted lines and points stay payment in Singapore until
 *    plan-120 Q10), that amount is apportioned over all its lines instead,
 *    by the same rule (`toPosted`). Rounded, so a ledger with a fraction of
 *    a cent (an invoice posted before Pacioli rounded its postings) keeps
 *    step 1's per-code split when it adds up. Such a document's rows then
 *    differ from the F5's boxes, which keep the amount the GST was computed
 *    on: a discount is named in a warning (and in the F5's
 *    INVOICE_DISCOUNT_GST); so is a conversion's rounding, when a
 *    foreign-currency document's rows for a code differ from the F5's figure
 *    for it (SG_LISTINGS_CONVERSION_CENT). The GST column always adds up to
 *    what the invoice posted on the GST account, to the cent (step 1; were
 *    it ever to differ, the posted GST would be apportioned over the lines'
 *    GST by the same rule).
 * 3. The foreign amount: each line's base in the invoice's currency, the
 *    same discount off, apportioned to the invoice's own total excluding
 *    GST, at its currency's decimals, by the same rule in its minor unit.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { parseAddressSnapshot } from 'models/baseModels/Invoice/addressSnapshot';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  isSingaporeCompany,
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
  SgGstSide,
} from 'regional/sg';
import { getCurrencyMinorUnit } from 'utils/currency';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  SCALE,
  Units,
  ZERO,
} from '../decimal';
import { AgentToolError } from '../errors';
import { sgIdentifiers } from '../sgIdentifiers';
import { ReadTool, ToolContext } from '../types';
import {
  asPosted,
  GST_F5_FROM,
  GST_F5_PREVIEW_NOTE,
  GST_F5_SOURCE,
  GST_F5_TWO_SIDED_CODES,
  gstF5Input,
  GstF5Args,
  InvoiceParts,
  invoicesOf,
  LineIssue,
  periodOf,
  scanLines,
} from './sgGstF5';
import { sgTwoSidedPackCodes } from './taxTemplates';

/** IRAS 5.11.1's columns, verbatim and in its order, then the extras. */
export const SG_SALES_LISTING_COLUMNS = [
  'Invoice date',
  'Invoice number',
  'Name of customer',
  'Description',
  'Invoice amount excluding GST ($)',
  'GST ($), if applicable',
  'Destination of goods (for exports)',
  'GST code',
  'Currency',
  'Amount excluding GST in currency',
  'Credits',
] as const;

/** IRAS 5.12.1's columns, verbatim and in its order, then the extras. */
export const SG_PURCHASE_LISTING_COLUMNS = [
  'Invoice date / Import permit date',
  'Invoice number / Import permit number',
  'Name of supplier',
  "Supplier's GST registration number",
  'Description',
  'Invoice amount excluding GST ($) / Import CIF value ($)',
  'GST ($)',
  'GST code',
  'Currency',
  'Amount excluding GST in currency',
  'Credits',
] as const;

export const SG_LISTINGS_NOTE = `${GST_F5_PREVIEW_NOTE} The destination of goods is assumed from the customer's address, not recorded per shipment: check it for exports shipped elsewhere. Import permits aren't recorded, so the purchase listing holds invoices only.`;

export const SG_LISTINGS_SOURCE = {
  guide:
    'IRAS, Record Keeping Guide for GST-registered businesses, 12th ed., 30 Jan 2026: 5.11.1 (the sales listing) and 5.12.1 (the purchase listing) set the columns; 4.6 asks for data listings as delimited text, such as CSV, upon request by IRAS.',
  codes: GST_F5_SOURCE.codes,
};

/**
 * #120 SG9b: a two-sided purchase code's output side, IRAS's supply code,
 * as the sales listing names it (S3 Appendix 1).
 */
export const SG_LISTINGS_OUTPUT_SIDE: Record<string, string> = {
  TXCA: 'SRCA-C',
  'TXRC-TS': 'SRRC',
};

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
const fromMoney = (m: Money | undefined | null) =>
  m ? parseUnits(m.toString()) ?? ZERO : ZERO;
const fixed = (x: Units, decimals = 2) =>
  formatUnits(roundHalfAwayFromZero(x, decimals), decimals);

/** A CSV cell, quoted when it must be (RFC 4180), as SG7's CSV. */
function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** UTF-8 with a BOM, CRLF after every row, the header first. */
function csvOf(header: readonly string[], rows: string[][]): string {
  const lines = [header, ...rows].map((r) =>
    r.map((c) => csvCell(c)).join(',')
  );
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function refuse(reason: string, message: string, field: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason,
    preview: GST_F5_PREVIEW_NOTE,
  });
}

/**
 * `target`, first rounded half away from zero to `decimals` (a ledger
 * amount can carry a fraction of a cent: an invoice posted before Pacioli
 * rounded its postings), over `weights` in proportion, by largest remainder in minor units (verifier
 * S3-1). Each share is its exact share, target × weight / total, truncated
 * toward zero to the minor unit; the units left over go one at a time to
 * the largest fractional remainders (toward the leftover's sign), ties to
 * the larger weight by size, then the earlier line. When the weights add
 * up to nothing there is no proportion: they are split by size, and
 * equally when every weight is zero.
 *
 * What it guarantees:
 * - the shares add up exactly to `target` so rounded;
 * - each share is its exact share rounded down or up to a minor unit, so
 *   none is a whole unit or more from it;
 * - so no share has the opposite sign of its exact share: when `target`
 *   and every weight share a sign, no share has the opposite one.
 *
 * Weights of mixed sign (a negative line on an invoice): the shares still
 * add up exactly, and each is still within a unit of its exact share, with
 * that share's sign. That sign is the weight's own when `target` has the
 * sign of the weights' total; an exact share may then be larger than
 * `target` itself (a line of 100 and one of -10 split 90 as 100 and -10).
 * The listing's rows don't split mixed signs this way: see splitOverLines.
 */
export function apportion(
  target: Units,
  weights: Units[],
  decimals = 2
): Units[] {
  if (!weights.length) return [];
  const step = 10n ** BigInt(SCALE - decimals);
  const sum = (ws: Units[]) => ws.reduce((a, w) => a + w, ZERO);
  let ws = weights;
  if (sum(ws) === ZERO) ws = ws.map((w) => abs(w));
  if (sum(ws) === ZERO) ws = ws.map(() => 1n);
  let total = sum(ws);
  // Rounded first, so a fraction of a cent isn't dropped (verifier S3-1 on
  // SG8b): the rows then add up to the posted amount to the cent.
  const units = roundHalfAwayFromZero(target, decimals) / step;
  // Exact share i = units × ws[i] / total minor units; total made positive
  // so a remainder carries its share's sign.
  const sign = total < ZERO ? -1n : 1n;
  total *= sign;
  const nums = ws.map((w) => units * w * sign);
  const out = nums.map((n) => n / total);
  const rest = nums.map((n) => n % total);
  let left = out.reduce((a, x) => a - x, units);
  const by = left > ZERO ? 1n : -1n;
  const order = ws
    .map((_, i) => i)
    .sort((a, b) => {
      const r = by * (rest[b] - rest[a]);
      if (r !== ZERO) return r > ZERO ? 1 : -1;
      const w = abs(ws[b]) - abs(ws[a]);
      if (w !== ZERO) return w > ZERO ? 1 : -1;
      return a - b;
    });
  for (let j = 0; left !== ZERO; j++, left -= by) out[order[j]] += by;
  return out.map((x) => x * step);
}

/**
 * `target` over lines whose own amounts are `own`, as a listing's rows
 * (verifier S3-2 on SG8b). When no two lines have opposite signs, it is
 * `apportion(target, own)`, unchanged. When they do, a split in proportion
 * blows the shares up as the lines nearly cancel (100, -100 and 0.0054
 * split 0.01 as 16.66, -16.66 and 0.01), so each row starts from its
 * line's own amount rounded half away from zero to the minor unit, and
 * only the difference between `target` (so rounded) and those rows' sum is
 * apportioned, over the lines' sizes (|own|), in the difference's
 * direction: 100, -100 and 0.0054 split 0.01 as 9.00, -9.00 and 0.01.
 *
 * `by`: the weights instead when every own amount is zero (the GST of
 * lines that charged none, split by their bases); on mixed signs the rows
 * then start from zero and the difference is the whole `target`.
 *
 * What it guarantees:
 * - every split still adds up exactly to `target` rounded to the minor
 *   unit;
 * - when the weights share a sign, `apportion`'s guarantees: no row a
 *   whole unit or more from its exact share, none against its line's
 *   sign when `target` has it too;
 * - on mixed signs, no row differs from its line's own rounded amount by
 *   more than its share of that difference: the difference × its size /
 *   the sizes' sum, rounded to the minor unit by largest remainder, so
 *   less than a unit above it, and every row moves in the difference's
 *   direction. Where the rows already add up, every row is its line's own
 *   rounded amount.
 */
export function splitOverLines(
  target: Units,
  own: Units[],
  decimals = 2,
  by: Units[] = own
): Units[] {
  const weights = own.some((w) => w !== ZERO) ? own : by;
  const mixed = weights.some((w) => w > ZERO) && weights.some((w) => w < ZERO);
  if (!mixed) return apportion(target, weights, decimals);
  const start = own.map((w) => roundHalfAwayFromZero(w, decimals));
  const difference = start.reduce(
    (a, x) => a - x,
    roundHalfAwayFromZero(target, decimals)
  );
  return apportion(
    difference,
    weights.map((w) => abs(w)),
    decimals
  ).map((x, i) => start[i] + x);
}

/**
 * Step 2's check, of the base and the GST (verifier S4-5 on SG8b): `rows`
 * as they are when they add up to `posted` rounded half away from zero to
 * the cent, as the F5 prints it; else `posted` so rounded, split over the
 * lines (splitOverLines, `own` and `by` as there). So a document whose ledger
 * carries a fraction of a cent (an invoice posted before Pacioli rounded
 * its postings) keeps step 1's per-code split when it already adds up to
 * its posting to the cent, and no cent moves between its codes.
 */
export function toPosted(
  rows: Units[],
  posted: Units,
  own: Units[],
  by: Units[] = own
): Units[] {
  const rounded = roundHalfAwayFromZero(posted, 2);
  if (rows.reduce((a, x) => a + x, ZERO) === rounded) return rows;
  return splitOverLines(rounded, own, 2, by);
}

interface Row {
  date: string;
  name: string;
  line: number;
  party: string;
  description: string;
  code: string;
  base: Units;
  gst: Units;
  currency: string;
  /** In the invoice's currency; null for one in the company's. */
  foreign: string | null;
  credits: string;
  /** Sales: the customer's country, on a ZR line. */
  destination: string;
}

interface DocumentRows {
  schemaName: string;
  name: string;
  date: string;
  party: string;
  rows: Row[];
  /**
   * #120 SG9b, purchases: its TXCA and TXRC-TS lines' output side
   * (SRCA-C, SRRC), for the sales listing: the line's value and its output
   * GST. Empty otherwise.
   */
  outputRows: Row[];
  /** What it posted, in the company's currency. */
  posted: { base: Units; gst: Units };
  /** Its discount the GST was computed before, if any. */
  discount: InvoiceParts['discount'];
  /** Sales: a ZR line whose customer's address has no country. */
  noDestination: boolean;
  /** Purchases: it has a TX line. */
  tx: boolean;
  /**
   * #120 SG9b: a TXCA line, whose supplier must be GST-registered (GST:
   * Customer Accounting for Prescribed Goods, 3.2.1). Not TXRC-TS: an
   * overseas supplier usually has no Singapore GST number.
   */
  txca: boolean;
  /**
   * A foreign-currency document with no discount: the most by which its
   * rows for a code differ from the F5's figure for it (the conversion's
   * cents). Zero otherwise.
   */
  conversion: Units;
}

/** What `invoice` posted, excluding GST and its GST (see the header, 2). */
async function postedFigures(
  fyo: Fyo,
  invoice: Invoice,
  side: SgGstSide,
  gstAccount: string,
  loyalty: Units
): Promise<{ base: Units; gst: Units }> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name as string,
      reverted: false,
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const taxAccounts = new Set(
    ((invoice.taxes ?? []) as Doc[]).map((t) => t.account as string)
  );
  taxAccounts.add(gstAccount);
  // Sales: the receivable is debited, tax credited; purchases the reverse.
  const sign = side === 'sales' ? 1n : -1n;
  let party = ZERO;
  let taxes = ZERO;
  let gst = ZERO;
  for (const r of rows) {
    const dr = u(r.debit) - u(r.credit);
    if (r.account === invoice.account) party += sign * dr;
    if (taxAccounts.has(r.account)) taxes -= sign * dr;
    if (r.account === gstAccount) gst -= sign * dr;
  }
  return { base: party - taxes + loyalty, gst };
}

/**
 * The country of the customer's address as `invoice` was posted with it
 * (its snapshot), or the customer's address now when it was posted before
 * snapshots (neither set), as the invoice's views read it. Empty if none.
 */
async function customerCountry(fyo: Fyo, invoice: Invoice): Promise<string> {
  if (invoice.partyAddressSnapshot || invoice.companyAddressSnapshot)
    return (
      parseAddressSnapshot(invoice.partyAddressSnapshot)?.country ?? ''
    ).trim();
  const address = invoice.party
    ? ((await fyo.getValue(ModelNameEnum.Party, invoice.party, 'address')) as
        | string
        | undefined)
    : undefined;
  if (!address) return '';
  const country = await fyo.getValue(ModelNameEnum.Address, address, 'country');
  return String(country ?? '').trim();
}

/**
 * One posted invoice's rows (see the header for the split). `packTwoSided`
 * as the F5's (sgGstF5.ts scanLines), so the lines' codes are its parts'.
 */
async function documentRows(
  fyo: Fyo,
  side: SgGstSide,
  parts: InvoiceParts,
  companyCurrency: string,
  packTwoSided: ReadonlySet<string>
): Promise<DocumentRows> {
  const gstAccount =
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT;
  const invoice = await asPosted(
    (await fyo.doc.getDoc(parts.schemaName, parts.name)) as Invoice
  );
  const rate = (invoice.exchangeRate as number) || 1;
  const currency = (invoice.currency as string) || companyCurrency;
  const foreign = Boolean(currency) && currency !== companyCurrency;
  const items = (invoice.items ?? []) as Doc[];
  const lines = await scanLines(invoice, side, gstAccount, rate, packTwoSided);
  const inCurrency = foreign
    ? await scanLines(invoice, side, gstAccount, 1, packTwoSided)
    : lines;

  // Each line's base as scanLines reads it: since #122 a line with no
  // template is less its own discount before tax, as a taxed line is
  // (Invoice.lineTaxBase), so nothing more comes off it here (sweep-3a: it
  // came off twice).
  const weight = lines.map((l) => l.base);
  const fxWeight = inCurrency.map((l) => l.base);

  // 1. The F5's parts over their lines.
  const keyOf = (i: number) => {
    const l = lines[i];
    return l.own ? l.template : l.template ? `other:${l.template}` : 'none';
  };
  const base: Units[] = lines.map(() => ZERO);
  const gst: Units[] = lines.map(() => ZERO);
  const byKey = new Map<string, number[]>();
  lines.forEach((_, i) =>
    byKey.set(keyOf(i), [...(byKey.get(keyOf(i)) ?? []), i])
  );
  for (const [key, idx] of byKey) {
    const part = parts.parts.find((p) => p.key === key);
    const ownBase = idx.map((i) => weight[i]);
    const baseTarget = part?.code
      ? part.base
      : roundHalfAwayFromZero(
          ownBase.reduce((a, w) => a + w, ZERO),
          2
        );
    const gstTarget =
      part?.gst ??
      roundHalfAwayFromZero(
        idx.reduce((a, i) => a + lines[i].gst, ZERO),
        2
      );
    const bases = splitOverLines(baseTarget, ownBase);
    const gsts = splitOverLines(
      gstTarget,
      idx.map((i) => lines[i].gst),
      2,
      ownBase
    );
    idx.forEach((i, j) => {
      base[i] = bases[j];
      gst[i] = gsts[j];
    });
  }

  // 2. The document as posted.
  const posted = await postedFigures(
    fyo,
    invoice,
    side,
    gstAccount,
    parts.loyalty?.value ?? ZERO
  );
  // Each compared with the posting rounded to the cent (toPosted).
  toPosted(base, posted.base, weight).forEach((x, i) => (base[i] = x));
  // Step 1's GST targets are the F5's parts, which add up to what the
  // invoice posted on the GST account (invoiceParts places its residue
  // against it), so step 1's rows add up to it rounded to the cent, even
  // for an invoice posted with a fraction of a cent: this doesn't happen.
  // Were it ever to, the posted GST, rounded to the cent, would be split
  // over the lines' GST by the same rule, never left on one line.
  toPosted(
    gst,
    posted.gst,
    lines.map((l) => l.gst),
    weight
  ).forEach((x, i) => (gst[i] = x));

  // SG_LISTINGS_CONVERSION_CENT: the ledger converts each line to the
  // company's currency, the F5 each code's total, so a foreign-currency
  // document's rows for a code can differ from the F5's figure for it. A
  // discount is named in its own warning instead.
  let conversion = ZERO;
  if (foreign && !parts.discount)
    for (const part of parts.parts) {
      const idx = part.code ? byKey.get(part.key) ?? [] : [];
      if (!idx.length) continue;
      for (const [xs, figure] of [
        [base, part.base],
        [gst, part.gst],
      ] as const) {
        const off = abs(
          idx.reduce((a, i) => a + xs[i], ZERO) -
            roundHalfAwayFromZero(figure, 2)
        );
        if (off > conversion) conversion = off;
      }
    }

  // 3. The foreign amount, to the invoice's own total excluding GST.
  let fx: Units[] | null = null;
  if (foreign) {
    const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
    // #122: on an invoice posted since, every discount is already in the
    // line bases, each line's share as its GST was computed (an
    // invoice-level discount before tax; a discount after tax, less its
    // GST), so nothing more comes off (sweep-3a: both came off twice). On
    // one posted the old way the line bases are before the invoice-level
    // discount, and with the discount after tax before every discount.
    const spread = (await invoice.loadTaxBase()).way === 'spread';
    const outside = spread
      ? null
      : invoice.discountAfterTax
      ? invoice.getTotalDiscount()
      : invoice.getInvoiceDiscountAmount();
    const off = outside ? abs(fromMoney(outside)) : ZERO;
    const total = fxWeight.reduce((a, w) => a + w, ZERO);
    const target = roundHalfAwayFromZero(
      total - (invoice.isReturn ? -off : off),
      decimals
    );
    fx = splitOverLines(target, fxWeight, decimals);
  }

  // SG9b: the TXCA and TXRC-TS lines' output GST (their GST-Output row,
  // said positive), each part's (the F5's outputGst, which adds up to what
  // the invoice posted on GST-Output) over its own lines.
  const outGst: Units[] = lines.map(() => ZERO);
  const twoSided =
    side === 'purchase' &&
    lines.some((l) => l.own && GST_F5_TWO_SIDED_CODES.includes(l.template));
  if (twoSided) {
    const outLines = await scanLines(
      invoice,
      side,
      SG_GST_OUTPUT_ACCOUNT,
      rate,
      packTwoSided
    );
    for (const [key, idx] of byKey) {
      if (!GST_F5_TWO_SIDED_CODES.includes(key)) continue;
      const part = parts.parts.find((p) => p.key === key);
      const own = idx.map((i) => -outLines[i].gst);
      const target =
        part?.outputGst ??
        roundHalfAwayFromZero(
          own.reduce((a, x) => a + x, ZERO),
          2
        );
      splitOverLines(
        target,
        own,
        2,
        idx.map((i) => weight[i])
      ).forEach((x, j) => (outGst[idx[j]] = x));
    }
  }

  const country =
    side === 'sales' && lines.some((l) => l.own && l.template === 'ZR')
      ? await customerCountry(fyo, invoice)
      : '';
  const credits = (invoice.returnAgainst as string | undefined) ?? '';
  const partyName = (invoice.party as string | undefined) ?? '';
  const rows: Row[] = lines.map((l, i) => {
    const item = items[i];
    const description =
      String(item.description ?? '').trim() || String(item.item ?? '');
    const code = l.own ? l.template : '';
    return {
      date: parts.date,
      name: parts.name,
      line: l.line,
      party: partyName,
      description,
      code,
      base: base[i],
      gst: gst[i],
      currency,
      foreign: fx
        ? fixed(fx[i], getCurrencyMinorUnit(currency)?.decimals ?? 2)
        : null,
      credits,
      destination: code === 'ZR' ? country : '',
    };
  });
  const outputRows: Row[] = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => GST_F5_TWO_SIDED_CODES.includes(r.code))
    .map(({ r, i }) => ({
      ...r,
      code: SG_LISTINGS_OUTPUT_SIDE[r.code],
      gst: outGst[i],
      destination: '',
    }));
  return {
    schemaName: parts.schemaName,
    name: parts.name,
    date: parts.date,
    party: partyName,
    rows,
    outputRows,
    posted,
    discount: parts.discount,
    noDestination: rows.some((r) => r.code === 'ZR') && !country,
    tx: rows.some((r) => r.code === 'TX'),
    txca: rows.some((r) => r.code === 'TXCA'),
    conversion,
  };
}

/** ["a"] → "a"; ["a", "b", "c"] → "a, b and c". */
function listed(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

const uniq = (xs: string[]) => [...new Set(xs)];

export interface SgListingsWarning {
  code: string;
  text: string;
  documents: string[];
  parties?: string[];
}

/** The warnings, in words with a way out (see the description). */
function warningsOf(
  lineIssues: LineIssue[],
  sales: DocumentRows[],
  purchases: DocumentRows[],
  taxIds: Map<string, string>
): SgListingsWarning[] {
  const out: SgListingsWarning[] = [];
  const posted = lineIssues.filter((x) => x.status === 'posted');
  const doc = (x: LineIssue) =>
    `${x.schemaName === ModelNameEnum.SalesInvoice ? 'sale' : 'purchase'} ${
      x.name
    }`;

  const uncoded = posted.filter((x) => x.code === 'LINE_WITHOUT_GST_CODE');
  if (uncoded.length) {
    const many = uncoded.length > 1;
    const what = listed(uncoded.map((x) => `line ${x.line} of ${doc(x)}`));
    out.push({
      code: 'SG_LISTINGS_LINE_WITHOUT_GST_CODE',
      text: `${what[0].toUpperCase()}${what.slice(1)} ${
        many ? 'have' : 'has'
      } no GST code, so ${
        many ? 'their' : 'its'
      } GST code is empty in the listing, and the F5 leaves ${
        many ? 'them' : 'it'
      } out of Boxes 1 to 5. A posted invoice can't be edited: the agent can correct one with a credit note and a new invoice that gives the line its code, for the owner to approve.`,
      documents: uniq(uncoded.map((x) => x.name)),
    });
  }

  const other = posted.filter((x) => x.code === 'LINE_NOT_SG_GST_CODE');
  if (other.length) {
    const many = other.length > 1;
    const what = listed(
      other.map((x) => `line ${x.line} of ${doc(x)} ("${x.tax ?? ''}")`)
    );
    // Boxes 6 and 7 are GST-Output's and GST-Input's movements (sgGstF5.ts),
    // so such a line's GST still counts there: one sentence for the side
    // named, or one naming each side when both are (verifier S4-2 on SG8b).
    const sold = other.filter(
      (x) => x.schemaName === ModelNameEnum.SalesInvoice
    ).length;
    const bought = other.length - sold;
    const its = (n: number) =>
      n > 1 ? 'their templates post' : 'its template posts';
    const sides = (n: number, doc: string) =>
      n > 1
        ? `the ${doc} lines' templates post`
        : `the ${doc} line's template posts`;
    const stillCounts =
      sold && bought
        ? ` Any GST ${sides(
            sold,
            'sale'
          )} to ${SG_GST_OUTPUT_ACCOUNT} still counts in Box 6, and any GST ${sides(
            bought,
            'purchase'
          )} to ${SG_GST_INPUT_ACCOUNT} still counts in Box 7.`
        : sold
        ? ` Any GST ${its(
            sold
          )} to ${SG_GST_OUTPUT_ACCOUNT} still counts in Box 6.`
        : ` Any GST ${its(
            bought
          )} to ${SG_GST_INPUT_ACCOUNT} still counts in Box 7.`;
    out.push({
      code: 'SG_LISTINGS_LINE_NOT_SG_GST_CODE',
      text: `${what[0].toUpperCase()}${what.slice(1)} ${
        many ? 'are' : 'is'
      } on a tax template that isn't one of IRAS's codes for ${
        many ? 'their' : 'its'
      } side, so ${
        many ? 'their' : 'its'
      } GST code is empty in the listing, and the F5 leaves ${
        many ? 'them' : 'it'
      } out of Boxes 1 to 5.${stillCounts} A posted invoice can't be edited: the agent can correct one with a credit note and a new invoice that gives the line its IRAS code (the accountant says which), for the owner to approve.`,
      documents: uniq(other.map((x) => x.name)),
    });
  }

  const nowhere = sales.filter((d) => d.noDestination);
  if (nowhere.length) {
    const many = nowhere.length > 1;
    out.push({
      code: 'SG_LISTINGS_NO_DESTINATION',
      text: `The destination of goods is blank on the zero-rated lines of ${listed(
        nowhere.map((d) => `${d.name} (${d.party})`)
      )}, because the customer's address on ${
        many ? 'these invoices' : 'this invoice'
      } has no country. Pacioli takes the destination from the customer's address; it doesn't record where each shipment went. Fill it in from the shipping documents, and for later invoices add the customer's address with its country (set_party_contact).`,
      documents: nowhere.map((d) => d.name),
      parties: uniq(nowhere.map((d) => d.party)),
    });
  }

  // #120 SG9b: TXCA purchases too (their supplier must be GST-registered);
  // the words name TXCA only when one of these documents has it.
  const noNumber = purchases.filter(
    (d) => (d.tx || d.txca) && !taxIds.get(d.party)
  );
  if (noNumber.length) {
    const parties = uniq(noNumber.map((d) => d.party));
    const many = parties.length > 1;
    const tx = noNumber.some((d) => d.tx);
    const txca = noNumber.some((d) => d.txca);
    const kinds = [
      ...(tx ? ['standard-rated (TX)'] : []),
      ...(txca ? ['customer-accounting (TXCA)'] : []),
    ].join(' or ');
    const codes = [...(tx ? ['TX'] : []), ...(txca ? ['TXCA'] : [])].join(
      ' or '
    );
    out.push({
      code: 'SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER',
      text: `${listed(parties)} ${
        many ? 'have' : 'has'
      } ${kinds} purchases in this period but no GST registration number in ${
        many ? 'their' : 'its'
      } Tax ID, so the listing leaves the supplier's GST registration number blank on ${listed(
        noNumber.map((d) => d.name)
      )}. Copy the number from the supplier's tax invoice into the supplier's Tax ID, then ask for the listings again. If a supplier isn't GST-registered, its purchases shouldn't be on ${codes}: the accountant says which code.`,
      documents: noNumber.map((d) => d.name),
      parties,
    });
  }

  const discounted = [...sales, ...purchases].filter((d) => d.discount);
  if (discounted.length) {
    const many = discounted.length > 1;
    out.push({
      code: 'SG_LISTINGS_INVOICE_DISCOUNT',
      text: `${listed(discounted.map((d) => d.name))} ${
        many ? 'have' : 'has'
      } an invoice-level discount or a discount after tax. ${
        many ? 'Their' : 'Its'
      } rows are at the discounted amount, the discount spread over the lines by their size, so they add up to what was posted. The GST was computed before the discount, so the F5's boxes include the undiscounted amount; the F5 names ${
        many ? 'these invoices' : 'this invoice'
      } too, for the accountant to adjust its boxes.`,
      documents: discounted.map((d) => d.name),
    });
  }

  const converted = [...sales, ...purchases].filter(
    (d) => d.conversion !== ZERO
  );
  if (converted.length) {
    const many = converted.length > 1;
    const cents =
      converted.reduce((a, d) => (d.conversion > a ? d.conversion : a), ZERO) /
      10n ** BigInt(SCALE - 2);
    out.push({
      code: 'SG_LISTINGS_CONVERSION_CENT',
      text: `${listed(converted.map((d) => d.name))} ${
        many ? 'are' : 'is'
      } in a foreign currency, and the ledger converted ${
        many ? 'their' : 'its'
      } lines to SGD one by one, so ${many ? 'their' : 'its'} rows differ by ${
        cents === 1n ? 'a cent' : `up to ${cents} cents`
      } from the F5's boxes, which convert each code's total. The rows add up to what was posted; the F5's figures are in get_gst_f5_return, for the accountant.`,
      documents: converted.map((d) => d.name),
    });
  }
  return out;
}

/** The listings for `args` (the F5's own period). */
export async function sgGstListingsOf(ctx: ToolContext, args: GstF5Args) {
  const { fyo } = ctx;
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    throw refuse(
      'SG_LISTINGS_NOT_SINGAPORE',
      `IRAS's GST sales and purchase listings are Singapore's, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't prepare them for it. Nothing was read. Open a Singapore company's books to get its listings.`,
      'period'
    );
  }
  // As SG4's invoice check reads it: a number is stored, once trimmed.
  if (!(await sgIdentifiers(fyo))?.gstRegistrationNumber)
    throw refuse(
      'SG_LISTINGS_NO_GST_NUMBER',
      "This company has no GST registration number in Settings, and IRAS asks GST-registered businesses for these listings, so Pacioli doesn't prepare them. Nothing was read. If the company is registered, add its GST registration number in Settings, then ask again.",
      'period'
    );
  const p = periodOf(args);
  if (p.fromDate < GST_F5_FROM)
    throw refuse(
      'SG_LISTINGS_PERIOD_BEFORE_2024',
      `The period starts on ${p.fromDate}, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare the listings for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024.`,
      p.field
    );
  const { fromDate, toDate } = p;
  const companyCurrency =
    (fyo.singles.SystemSettings?.currency as string) || '';

  const lineIssues: LineIssue[] = [];
  // #120 sweep-3a2: TXCA and TXRC-TS count only in the pack's shape, as in
  // the F5 (read once).
  const packTwoSided = await sgTwoSidedPackCodes(fyo);
  const read = async (side: SgGstSide) => {
    const out: DocumentRows[] = [];
    for (const parts of await invoicesOf(
      fyo,
      side,
      fromDate,
      toDate,
      lineIssues,
      packTwoSided
    ))
      out.push(
        await documentRows(fyo, side, parts, companyCurrency, packTwoSided)
      );
    return out;
  };
  const sales = await read('sales');
  const purchases = await read('purchase');

  const taxIds = new Map<string, string>();
  for (const party of uniq(purchases.map((d) => d.party)))
    taxIds.set(
      party,
      String(
        (await fyo.getValue(ModelNameEnum.Party, party, 'taxId')) ?? ''
      ).trim()
    );

  const amount = (r: Row) => fixed(r.base);
  // SG9b: the sales listing takes the purchases' output side (SRCA-C,
  // SRRC), in date order, a sale first on the same day.
  const supplies = [
    ...sales.map((d) => ({ d, rows: d.rows, kind: 0 })),
    ...purchases
      .filter((d) => d.outputRows.length)
      .map((d) => ({ d, rows: d.outputRows, kind: 1 })),
  ]
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) =>
      a.d.date !== b.d.date
        ? a.d.date < b.d.date
          ? -1
          : 1
        : a.kind - b.kind || a.i - b.i
    )
    .flatMap((x) => x.rows);
  const listing = (
    rows: Row[],
    header: readonly string[],
    cells: (r: Row) => string[]
  ) => {
    return {
      csv: csvOf(header, rows.map(cells)),
      rows: rows.length,
      totals: {
        amountExcludingGst: fixed(rows.reduce((a, r) => a + r.base, ZERO)),
        gst: fixed(rows.reduce((a, r) => a + r.gst, ZERO)),
      },
    };
  };
  const extras = (r: Row) => [r.code, r.currency, r.foreign ?? '', r.credits];

  return {
    period: { fromDate, toDate },
    sales: listing(supplies, SG_SALES_LISTING_COLUMNS, (r) => [
      r.date,
      r.name,
      r.party,
      r.description,
      amount(r),
      fixed(r.gst),
      r.destination,
      ...extras(r),
    ]),
    purchases: listing(
      purchases.flatMap((d) => d.rows),
      SG_PURCHASE_LISTING_COLUMNS,
      (r) => [
        r.date,
        r.name,
        r.party,
        taxIds.get(r.party) ?? '',
        r.description,
        amount(r),
        fixed(r.gst),
        ...extras(r),
      ]
    ),
    warnings: warningsOf(lineIssues, sales, purchases, taxIds),
    note: SG_LISTINGS_NOTE,
    source: SG_LISTINGS_SOURCE,
  };
}

export const getSgGstListingsTool: ReadTool = {
  name: 'get_sg_gst_listings',
  kind: 'read',
  description:
    'Singapore (preview): IRAS’s GST sales listing and purchase listing as two CSVs, for a month ("YYYY-MM"), a calendar quarter ("YYYY-Qn") or fromDate..toDate, as get_gst_f5_return takes them, read-only. IRAS’s Record Keeping Guide (12th ed., 30 Jan 2026) asks that records can be produced upon request as delimited text (4.6) and sets the listings’ columns (5.11.1, 5.12.1). Sales columns, IRAS’s verbatim and in its order: Invoice date | Invoice number | Name of customer | Description | Invoice amount excluding GST ($) | GST ($), if applicable | Destination of goods (for exports). Purchase columns: Invoice date / Import permit date | Invoice number / Import permit number | Name of supplier | Supplier’s GST registration number | Description | Invoice amount excluding GST ($) / Import CIF value ($) | GST ($). Then four extras on both: GST code (the line’s IRAS code, SR, ZR, ES33, ESN33, OS, SRLVG, SRCA-S on sales, TX, ZP, EP, OP, NR, ME, TXCA, TXRC-TS on purchases; empty for a line with none or another template) | Currency | Amount excluding GST in currency (a foreign-currency invoice only) | Credits (the invoice a credit or debit note returns). One row per line of each submitted, not-cancelled sales and purchase invoice dated in the period (#120 SG9b, preview: a TXCA or TXRC-TS purchase line is also a row of the sales listing, its output side, coded SRCA-C or SRRC, IRAS’s supply codes, with the same value, the output GST it posts to GST-Output, and the purchase’s own date, number and supplier under Name of customer, so the sales listing adds up to Boxes 1 and 6 as the purchase listing does to Boxes 5 and 7; sales and these rows in date order), credit and debit notes on their own date and number with negative amounts; drafts and cancelled ones are left out, as from the F5. IRAS’s amount columns are in the company’s currency (SGD) as posted, as the F5 reads them; each document’s rows add up exactly to what it posted excluding GST and its GST, a document-level difference (a conversion’s rounding, an invoice-level discount or one after tax) spread over its lines by their size; Description is the line’s description, or else the item’s name. Assumed, not recorded: the destination of goods is the country of the customer’s address (as the invoice was posted with it), on ZR lines only, not recorded per shipment, so the owner checks it for exports shipped elsewhere; the supplier’s GST registration number is the party’s Tax ID as it stands; import permits aren’t recorded, so the purchase listing holds invoices only. The general ledger IRAS also lists is get_general_ledger (no CSV here). CSVs: UTF-8 with a BOM, CRLF, RFC 4180 quoting, dates YYYY-MM-DD, amounts with two decimals and a dot, no thousands separator. Answer: period {fromDate, toDate}; sales and purchases, each {csv, rows (the row count), totals {amountExcludingGst, gst}}; warnings [{code, text, documents, parties?}]: SG_LISTINGS_LINE_WITHOUT_GST_CODE, SG_LISTINGS_LINE_NOT_SG_GST_CODE (the lines with an empty code, which the F5 leaves out of Boxes 1 to 5), SG_LISTINGS_NO_DESTINATION (a ZR line whose customer’s address has no country), SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER (suppliers with TX or TXCA purchases and no Tax ID, since both need a GST-registered supplier; not TXRC-TS; the file never says so), SG_LISTINGS_INVOICE_DISCOUNT (rows at the discounted amount, where the F5’s boxes keep the undiscounted one), SG_LISTINGS_CONVERSION_CENT (a foreign-currency document whose rows for a code differ by a cent or more from the F5’s figure, the ledger converting each line to SGD where the F5 converts each code’s total; the rows still add up to what was posted); note: "Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return." with the assumptions above; source. Refused (BUSINESS_RULE_VIOLATION, details.reason): a company outside Singapore (SG_LISTINGS_NOT_SINGAPORE), one with no GST registration number (SG_LISTINGS_NO_GST_NUMBER: add it in Settings), a period starting before 2024-01-01 (SG_LISTINGS_PERIOD_BEFORE_2024). Give period, or fromDate and toDate, not both (VALIDATION_ERROR).',
  input: gstF5Input,
  run: (ctx, args: GstF5Args) => sgGstListingsOf(ctx, args),
};
