/**
 * #120 SG6: what a Singapore tax invoice prints, and what one still lacks.
 *
 * A print is a Singapore tax invoice (the SG6 contract) when the company is
 * Singapore's, it has a GST registration number (SG5), and the document is
 * a SalesInvoice: an invoice, or a credit note (`returnAgainst`). Any state
 * counts; a draft keeps its DRAFT watermark. Only such a print's model
 * carries `sgTaxInvoice`; every other print's model is unchanged.
 *
 * IRAS (Record Keeping Guide 5.1.1, 5.1.4, 5.5.2): a tax invoice shows the
 * words "tax invoice", the business's GST registration number, each line's
 * quantity and amount excluding GST, any discount, the total excluding GST,
 * the GST rate and amount, the total including GST, and a breakdown of
 * exempt, zero-rated or other supplies. A simplified tax invoice (a total of
 * S$1,000 or less including GST, never for zero-rated or exempt supplies)
 * shows the lines and the total including GST with "Price payable includes
 * GST". A credit note also gives the original invoice's number and date.
 *
 * The figures are the document's stored values, placed so the paper adds
 * up (models/baseModels/Invoice/Invoice.ts: netTotal is the lines' amounts,
 * grandTotal = netTotal + the tax rows − every discount):
 * - **A line's amount excluding GST** is its stored amount less its own
 *   discount before tax, as the invoice took it off the line's GST base
 *   (`getDiscountAmount`, the figure `getTaxItems` and the grand total use).
 *   With the discount after tax, the line's full amount: GST was on it.
 * - **The kinds** (standard-rated, zero-rated, exempt, out of scope, no
 *   code) are sums of those amounts, shown only when kinds mix.
 * - **A discount before GST** is the invoice-level discount
 *   (`getInvoiceDiscountAmount`): the lines less it are the total excluding
 *   GST.
 * - **GST** is the stored tax rows. One row per rate the lines' own
 *   templates charge, its base the amounts of the lines at that rate. With
 *   one rate (Singapore's codes have only SR's 9%) the row is the stored tax
 *   total. With several, each rate's GST as the invoice computed it,
 *   rounded, the residue against the stored total on the largest.
 * - **The total including GST** is the total excluding GST plus GST, which
 *   is the stored grandTotal. With the discount after tax, the discount
 *   comes after it, and then the amount payable, grandTotal.
 *
 * #122: GST is on the discounted price. An invoice-level discount is
 * spread over the lines, and each rate's GST row has as its base its lines'
 * GST bases (Invoice.lineTaxBase), less their shares. A discount after tax
 * carries its own GST, so it is shown before GST at what it posted, less
 * that GST (getCarvedTotalDiscount): the total including GST is then the
 * amount payable. Points redeemed stay a way of paying in Singapore until
 * plan-120 Q10 is answered (lead's L-1, amended): GST is on the full lines,
 * and their row, after the total including GST, is their value as posted.
 *
 * A document saved before #122 (Invoice.taxBaseWay 'old': an invoice-level
 * discount before tax saved before SG4b, or a discount after tax) had its
 * GST worked out before its discount. Its rows still add up as above, with
 * the GST on the undiscounted base and a discount after tax after the total
 * including GST, and `SG_TAX_INVOICE_GST_BEFORE_DISCOUNT` says so (as SG7's
 * INVOICE_DISCOUNT_GST does).
 *
 * The SGD figures of a foreign-currency invoice (the company's currency
 * SGD): a posted invoice's as posted (its GST account's ledger amount, and
 * `baseGrandTotal`); a draft's (or a cancelled one's) converted as the
 * posting converts them (`foreignBaseAmounts`: each row rounded on its own
 * at the stored rate). Excluding GST is including less GST, so the three
 * add up.
 *
 * The lacks are never drawn: print_document returns them as `warnings`,
 * and the page words them itself.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isSingaporeCompany, SG_SUPPLY_CODES, SgSupplyCode } from 'regional/sg';
import { AgentToolError } from '../errors';
import { companyCurrency } from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { sgIdentifiers } from '../sgIdentifiers';
import { formatAmount } from './numberFormat';
import type { PrintModel } from './printModel';

export type SgTaxInvoiceLackCode =
  | 'SG_TAX_INVOICE_NO_COMPANY_ADDRESS'
  | 'SG_TAX_INVOICE_NO_PARTY_ADDRESS'
  | 'SG_TAX_INVOICE_UNCODED_LINES'
  | 'SG_CREDIT_NOTE_NO_REASON'
  | 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT';

export interface SgTaxInvoiceLack {
  code: SgTaxInvoiceLackCode;
  /** English, for the agent: what is missing, why, and the way out (names the tool). */
  text: string;
  /** SG_TAX_INVOICE_UNCODED_LINES: the lines' numbers, 1-based, in order; [] otherwise. */
  lines: number[];
  /** SG_TAX_INVOICE_NO_PARTY_ADDRESS: the party's name; null otherwise. */
  party: string | null;
  /** SG_TAX_INVOICE_UNCODED_LINES: whether the document is a draft (the way out differs); false otherwise. */
  draft: boolean;
  /**
   * NO_COMPANY_ADDRESS / NO_PARTY_ADDRESS: true when the document is posted
   * and keeps the addresses it was posted with (#50's snapshot, printModel's
   * printedAddress), so adding the address now won't change this print;
   * false otherwise (a draft, or an invoice posted before #50, which prints
   * the current address). Always false for other codes.
   */
  fixed: boolean;
}

/** A line's kind of supply, by its code; `none`: no Singapore supply code. */
export type SgSupplyKind =
  | 'standard'
  | 'zero'
  | 'exempt'
  | 'outOfScope'
  | 'none';

/** The kinds in the order the paper lists them. */
export const SG_SUPPLY_KINDS: readonly SgSupplyKind[] = [
  'standard',
  'zero',
  'exempt',
  'outOfScope',
  'none',
];

const KIND_OF: Record<SgSupplyCode, SgSupplyKind> = {
  SR: 'standard',
  ZR: 'zero',
  ES33: 'exempt',
  ESN33: 'exempt',
  OS: 'outOfScope',
};

export interface SgTaxInvoiceLine {
  /** 1-based, as `lines` in the print model. */
  line: number;
  /** The line's Singapore supply code; null when it has none. */
  code: SgSupplyCode | null;
  /** The line's template when it isn't one of the five supply codes; else null. */
  otherTemplate: string | null;
  kind: SgSupplyKind;
  /** The rate its own template stores, in percent; null without a template. */
  rate: number | null;
  /** Its amount excluding GST: the stored amount less its discount before tax. */
  amount: string;
  /** That discount before tax, as the invoice took it; null when none. */
  discount: string | null;
}

export interface SgTaxInvoice {
  /** The company's GST registration number, as stored (SG5). */
  gstRegistrationNumber: string;
  /** print_document's `simplified`: a simplified tax invoice (IRAS 5.1.4). */
  simplified: boolean;
  lines: SgTaxInvoiceLine[];
  /** The subtotal of each kind present, in order; [] unless kinds mix. */
  kinds: { kind: SgSupplyKind; amount: string }[];
  /**
   * An invoice-level discount before GST (off the lines' sum), or a discount
   * after tax (off the total including GST); null when none.
   */
  discount: { amount: string; applies: 'beforeGst' | 'afterTax' } | null;
  /**
   * A sale that redeems loyalty points: how many, and what they take off
   * the total including GST (after any discount after tax) to give the
   * stored grandTotal. Null otherwise.
   */
  loyalty: { points: number; amount: string } | null;
  /** GST per rate its lines charge, with its base; one row at 0% when none. */
  gst: { rate: number; base: string; amount: string }[];
  totals: {
    excludingGst: string;
    gst: string;
    includingGst: string;
    /** After a discount after tax or loyalty points: grandTotal. Null otherwise. */
    amountPayable: string | null;
  };
  /**
   * A foreign-currency invoice of a company in SGD: the stored rate and the
   * three totals in SGD (`posted`: as the ledger has them; `converted`: a
   * draft's, as the posting will convert them). Null otherwise.
   */
  sgd: {
    currency: string;
    rate: number;
    source: 'posted' | 'converted';
    excludingGst: string;
    gst: string;
    includingGst: string;
  } | null;
  /** A credit note: the original invoice's number and date. */
  creditNote: { invoice: string; date: string | null } | null;
  /** What a tax invoice still lacks, in the contract's order; never drawn. */
  lacks: SgTaxInvoiceLack[];
}

export interface SgPrintOptions {
  /** print_document only: a simplified tax invoice. */
  simplified?: boolean;
}

/** IRAS 5.1.4: a simplified tax invoice for a total up to S$1,000 incl. GST. */
export const SG_SIMPLIFIED_LIMIT = '1000';

/* ------------------------------------------------------------------ */
/* The lacks' words                                                    */
/* ------------------------------------------------------------------ */

const andList = (words: string[]) =>
  words.length <= 1
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** [2] "2"; [2, 3] "2 and 3"; [2, 3, 5] "2, 3 and 5". */
export const numberList = (n: number[]) => andList(n.map(String));

const lack = (
  code: SgTaxInvoiceLackCode,
  text: string,
  more: Partial<
    Pick<SgTaxInvoiceLack, 'lines' | 'party' | 'draft' | 'fixed'>
  > = {}
): SgTaxInvoiceLack => ({
  code,
  text,
  lines: more.lines ?? [],
  party: more.party ?? null,
  draft: more.draft ?? false,
  fixed: more.fixed ?? false,
});

/** The words of a kind, in a refusal. */
const KIND_WORDS: Record<SgSupplyKind, string> = {
  standard: 'standard-rated',
  zero: 'zero-rated',
  exempt: 'exempt',
  outOfScope: 'out of scope',
  none: 'no GST code',
};

/** SG_SIMPLIFIED_UNCODED_LINES's words: the lines, and the way out. */
function simplifiedUncodedText(lines: number[], draft: boolean): string {
  const one = lines.length === 1;
  const what = one
    ? `Line ${lines[0]} has no GST code, so Pacioli can't show that its price includes GST, as a simplified tax invoice says.`
    : `Lines ${numberList(
        lines
      )} have no GST code, so Pacioli can't show that their prices include GST, as a simplified tax invoice says.`;
  const way = draft
    ? `Give ${
        one ? 'it' : 'each'
      } a GST code before the invoice is posted, or print the full tax invoice.`
    : `A posted invoice can't be edited: correct it with a credit note and a new invoice, for the owner to approve, or print the full tax invoice.`;
  return `${what} ${way}`;
}

function uncodedText(lines: number[], draft: boolean): string {
  const one = lines.length === 1;
  const what = one
    ? `Line ${lines[0]} has no GST code, so its GST cell prints "—".`
    : `Lines ${numberList(
        lines
      )} have no GST code, so their GST cells print "—".`;
  const way = draft
    ? `Give ${one ? 'it' : 'each'} a GST code before the invoice is posted.`
    : `A posted invoice can't be edited: correct it with a credit note and a new invoice, for the owner to approve.`;
  return `${what} ${way}`;
}

const NO_COMPANY_ADDRESS =
  "The company's address isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_company_contact, then print again.";
const noPartyAddress = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_party_contact, then print again.`;
/** A posted invoice that keeps the addresses it was posted with (#50). */
const NO_COMPANY_ADDRESS_FIXED =
  "The company's address isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_company_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.";
const noPartyAddressFixed = (party: string) =>
  `The customer's address (${party}) isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_party_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.`;
/** A credit note's: it says credit note, and its way out is the accountant. */
const CN_NO_COMPANY_ADDRESS =
  "The company's address isn't recorded, and IRAS asks a credit note to show it. Add it with set_company_contact, then print again.";
const cnNoPartyAddress = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a credit note to show it. Add it with set_party_contact, then print again.`;
const CN_NO_COMPANY_ADDRESS_FIXED =
  "The company's address isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_company_contact for later documents; the owner should ask their accountant how to correct this one.";
const cnNoPartyAddressFixed = (party: string) =>
  `The customer's address (${party}) isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_party_contact for later documents; the owner should ask their accountant how to correct this one.`;

/** The address lacks' texts: an invoice's, and a credit note's. */
const ADDRESS_TEXTS = {
  invoice: {
    company: NO_COMPANY_ADDRESS,
    companyFixed: NO_COMPANY_ADDRESS_FIXED,
    party: noPartyAddress,
    partyFixed: noPartyAddressFixed,
  },
  creditNote: {
    company: CN_NO_COMPANY_ADDRESS,
    companyFixed: CN_NO_COMPANY_ADDRESS_FIXED,
    party: cnNoPartyAddress,
    partyFixed: cnNoPartyAddressFixed,
  },
};

const NO_REASON =
  "IRAS asks a credit note to state the reason for the credit. This one was saved before Pacioli asked for a reason, so it has none. Tell the owner to state it on the credit note before sending it.";
/**
 * SG4b allows a credit note returning all of an invoice saved before it:
 * the credit note reverses that invoice's GST.
 */
const CN_GST_BEFORE_DISCOUNT =
  "The invoice this credit note returns was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so this credit note reverses more GST than IRAS counts. The owner should ask their accountant how to correct it.";
const GST_BEFORE_DISCOUNT =
  "This invoice was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so it charges more GST than IRAS counts. The owner should ask their accountant how to correct it.";

/* ------------------------------------------------------------------ */
/* Simplified: the refusals                                            */
/* ------------------------------------------------------------------ */

export type SgSimplifiedRefusal =
  | 'SG_SIMPLIFIED_NOT_ALLOWED'
  | 'SG_SIMPLIFIED_OVER_LIMIT'
  | 'SG_SIMPLIFIED_NOT_STANDARD_RATED'
  | 'SG_SIMPLIFIED_UNCODED_LINES';

/** In the print module's refusal style (FONT_MISSING): a code in details. */
function refuseSimplified(
  printCode: SgSimplifiedRefusal,
  message: string,
  more: Record<string, unknown> = {}
): AgentToolError {
  return new AgentToolError('VALIDATION_ERROR', message, {
    field: 'simplified',
    issues: [{ field: 'simplified', message }],
    printCode,
    ...more,
  });
}

/**
 * Whether an invoice allows a simplified tax invoice, and why not:
 * print_document's refusal (its code, message and details) when it doesn't.
 */
export type SgSimplifiedCheck =
  | { allowed: true }
  | {
      allowed: false;
      printCode: SgSimplifiedRefusal;
      message: string;
      details: Record<string, unknown>;
    };

/**
 * #120 SG6b-2: the one check of a simplified tax invoice (IRAS 5.1.4), read
 * from the stored document: a GST-registered Singapore company's SGD sales
 * invoice, not a credit note, of S$1,000 or less including GST, every line
 * SR. print_document refuses with its answer (withSgTaxInvoice), and the
 * document view offers the page's second print by it. Checked in this
 * order: the company and the document (SG_SIMPLIFIED_NOT_ALLOWED), a credit
 * note, the currency, the total, a line not SR, a line with no code. Any
 * state: a draft prints watermarked (the page offers it only once posted).
 */
export async function sgSimplifiedCheck(
  fyo: Fyo,
  doc: Doc
): Promise<SgSimplifiedCheck> {
  const no = (
    printCode: SgSimplifiedRefusal,
    message: string,
    details: Record<string, unknown> = {}
  ): SgSimplifiedCheck => ({ allowed: false, printCode, message, details });
  const allowed = await eligibility(fyo, doc.schemaName);
  if ('why' in allowed)
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${allowed.why} Print it without simplified.`,
      { reason: 'not_sg_tax_invoice' }
    );
  const name = String(doc.name ?? '');
  if (typeof doc.returnAgainst === 'string' && doc.returnAgainst.trim())
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${name} is a credit note, and a simplified tax invoice is only for a sale. Print the full credit note.`,
      { reason: 'credit_note' }
    );
  // IRAS 5.1.9: a foreign-currency tax invoice shows its totals in SGD,
  // which a simplified one has no place for. The currency as the print
  // model reads it.
  const currency =
    typeof doc.currency === 'string' && doc.currency.trim()
      ? doc.currency
      : companyCurrency(fyo);
  if (currency !== 'SGD')
    return no(
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${name} is in ${currency}, and a simplified tax invoice can't show the SGD totals IRAS asks of a foreign-currency tax invoice. Print the full tax invoice.`,
      { reason: 'foreign_currency' }
    );
  // IRAS 5.1.4: "does not exceed $1,000", in SGD (the stored baseGrandTotal).
  const total = money(doc.baseGrandTotal, fyo);
  if (total.gt(fyo.pesa(SG_SIMPLIFIED_LIMIT))) {
    const shown = formatAmount(moneyToString(total), {
      locale: 'en-SG',
      decimals: 2,
    });
    return no(
      'SG_SIMPLIFIED_OVER_LIMIT',
      `A simplified tax invoice is only for a total of S$1,000 or less including GST; this one is S$${shown}. Print the full tax invoice.`,
      { totalIncludingGstSgd: moneyToString(total), limit: '1000.00' }
    );
  }
  const lines = ((doc.items ?? []) as Doc[]).map((item, i) => {
    const template = (item.tax as string | undefined) || '';
    const code = (SG_SUPPLY_CODES as readonly string[]).includes(template)
      ? (template as SgSupplyCode)
      : null;
    const kind: SgSupplyKind = code ? KIND_OF[code] : 'none';
    return { line: i + 1, code, kind };
  });
  // It says the whole price includes GST: every line standard-rated.
  // IRAS rules out ZR and exempt supplies; OS bears no GST either.
  const notStandard = lines.filter((l) => l.code && l.code !== 'SR');
  if (notStandard.length) {
    const words = notStandard.map(
      (l) => `line ${l.line} is ${l.code ?? ''} (${KIND_WORDS[l.kind]})`
    );
    return no(
      'SG_SIMPLIFIED_NOT_STANDARD_RATED',
      `A simplified tax invoice is only for standard-rated supplies, because it says the whole price includes GST: IRAS rules out zero-rated and exempt supplies, and an out-of-scope line bears no GST either. Here ${andList(
        words
      )}. Print the full tax invoice.`,
      { lines: notStandard.map((l) => ({ line: l.line, code: l.code })) }
    );
  }
  // A line with no Singapore code (none, or another template): its
  // treatment is unknown, so the paper can't say its price includes GST.
  const uncodedLines = lines.filter((l) => !l.code).map((l) => l.line);
  if (uncodedLines.length)
    return no(
      'SG_SIMPLIFIED_UNCODED_LINES',
      simplifiedUncodedText(
        uncodedLines,
        !doc.submitted && !doc.cancelled // the print model's 'draft'
      ),
      { lines: uncodedLines }
    );
  return { allowed: true };
}

/**
 * #120 SG4b, S4-5: whether a credit note returns its whole invoice: every
 * line, the whole quantity, and the same totals. Such a note nets its
 * invoice to zero, GST included (#122: a return follows its invoice), so
 * it reverses no more GST than the invoice charged.
 */
async function returnsWholeInvoice(fyo: Fyo, note: Invoice): Promise<boolean> {
  if (!note.returnAgainst) return false;
  let original: Invoice;
  try {
    original = (await fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      note.returnAgainst
    )) as Invoice;
  } catch {
    return false;
  }
  const theirs = (original.items ?? []) as Doc[];
  const left = [...((note.items ?? []) as Doc[])];
  if (!theirs.length || theirs.length !== left.length) return false;
  for (const line of theirs) {
    const i = left.findIndex(
      (l) =>
        l.item === line.item &&
        Math.abs(
          Math.abs(Number(l.quantity ?? 0)) -
            Math.abs(Number(line.quantity ?? 0))
        ) < 1e-9
    );
    if (i < 0) return false;
    left.splice(i, 1);
  }
  const same = (a: unknown, b: unknown) =>
    money(a, fyo).abs().eq(money(b, fyo).abs());
  const taxes = (d: Invoice) =>
    sum(
      fyo,
      ((d.taxes ?? []) as Doc[]).map((t) => money(t.amount, fyo))
    );
  return (
    same(note.netTotal, original.netTotal) &&
    same(taxes(note), taxes(original)) &&
    same(note.grandTotal, original.grandTotal)
  );
}

/* ------------------------------------------------------------------ */
/* The model                                                           */
/* ------------------------------------------------------------------ */

/**
 * Verifier S2-1 on SG7: a posted invoice read as it posted. Its discount
 * getters return 0 while discounting is switched off, and the owner may
 * have switched it off since; a discount is set only while it is on, so a
 * posted invoice is read with it on, through a view (nothing changes).
 */
function asPosted(invoice: Invoice): Invoice {
  return Object.create(invoice, {
    enableDiscounting: { get: () => true },
  }) as Invoice;
}

const zero = (fyo: Fyo) => fyo.pesa(0);
const sum = (fyo: Fyo, values: Money[]) =>
  values.reduce((a, b) => a.add(b), zero(fyo));
const money = (v: unknown, fyo: Fyo): Money =>
  v && typeof (v as Money).add === 'function'
    ? (v as Money)
    : fyo.pesa(String(v ?? 0));
/** `amount` with the sign of the document's own amounts (a return's are negative). */
const signedLike = (amount: Money, negative: boolean) =>
  negative ? amount.abs().neg() : amount.abs();

/** The template's stored rate (its details summed); null when unreadable. */
async function templateRate(
  invoice: Invoice,
  template: string
): Promise<number | null> {
  try {
    const tax = await invoice.getTax(template);
    return ((tax.details as Doc[] | undefined) ?? []).reduce(
      (a, d) => a + Number(d.rate ?? 0),
      0
    );
  } catch {
    return null;
  }
}

/**
 * Each line's GST as the invoice computed it (getTaxItems, in order), for
 * a split by rate. Lines without a template have none.
 */
async function lineGst(invoice: Invoice): Promise<Money[]> {
  const fyo = invoice.fyo;
  const items = await invoice.getTaxItems();
  const out: Money[] = [];
  let next = 0;
  for (const item of (invoice.items ?? []) as Doc[]) {
    let gst = zero(fyo);
    const template = (item.tax as string | undefined) || '';
    if (template) {
      const count = (
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? []
      ).length;
      for (let d = 0; d < count; d++) gst = gst.add(items[next++].taxAmount);
    }
    out.push(gst);
  }
  return out;
}

/** The SGD block, or null (see the header). */
async function sgdOf(
  fyo: Fyo,
  invoice: Invoice,
  model: PrintModel,
  afterTax: boolean
): Promise<SgTaxInvoice['sgd']> {
  if (companyCurrency(fyo) !== 'SGD' || model.currency === 'SGD') return null;
  const rate = Number(invoice.exchangeRate ?? 0);
  if (!(rate > 0)) return null;
  const converted = foreignBaseAmounts(invoice);
  let gst: Money;
  let including: Money;
  let source: 'posted' | 'converted';
  if (model.status === 'submitted') {
    // What was posted: the GST account's ledger amount, and baseGrandTotal.
    const accounts = [
      ...new Set(
        ((invoice.taxes ?? []) as Doc[]).map((t) => t.account as string)
      ),
    ];
    const rows = accounts.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['debit', 'credit'],
          filters: {
            referenceType: invoice.schemaName,
            referenceName: invoice.name as string,
            account: ['in', accounts],
            reverted: false,
          } as never,
        })) as { debit: unknown; credit: unknown }[])
      : [];
    gst = sum(
      fyo,
      rows.map((r) => money(r.credit, fyo).sub(money(r.debit, fyo)))
    );
    including = money(invoice.baseGrandTotal, fyo);
    source = 'posted';
  } else {
    gst = sum(fyo, converted.taxes);
    including = converted.total;
    source = 'converted';
  }
  // A discount after tax comes after the total including GST (as above):
  // its SGD amount as the posting converts it.
  if (afterTax) including = including.add(converted.discount);
  return {
    currency: model.currency,
    rate,
    source,
    excludingGst: moneyToString(including.sub(gst)),
    gst: moneyToString(gst),
    includingGst: moneyToString(including),
  };
}

/** Whether this print is a Singapore tax invoice, and why not when it isn't. */
async function eligibility(
  fyo: Fyo,
  schemaName: string
): Promise<{ number: string } | { why: string }> {
  if (!isSingaporeCompany(fyo)) {
    const country = String(fyo.singles.AccountingSettings?.country ?? '');
    return {
      why: `A simplified tax invoice is Singapore's, and this company isn't set up as a Singapore company${
        country ? ` (its country is ${country})` : ''
      }.`,
    };
  }
  const number = (await sgIdentifiers(fyo))?.gstRegistrationNumber;
  if (!number)
    return {
      why: 'A simplified tax invoice is for a GST-registered business, and this company has no GST registration number in Settings.',
    };
  if (schemaName !== ModelNameEnum.SalesInvoice)
    return {
      why: `A simplified tax invoice is a sales invoice, and this is a ${schemaName}.`,
    };
  return { number };
}

/**
 * The print model with its Singapore tax invoice block, when it is one
 * (otherwise the same model, with no new key). `options.simplified` asks
 * for a simplified tax invoice, refused when IRAS doesn't allow one.
 * `keepsAddresses`: the document prints the addresses it was posted with
 * (printModel's keepsIssuedAddresses, where printedAddress decides).
 */
export async function withSgTaxInvoice(
  fyo: Fyo,
  doc: Doc,
  model: PrintModel,
  options: SgPrintOptions = {},
  keepsAddresses = false
): Promise<PrintModel> {
  const simplified = options.simplified === true;
  // #120 SG6b-2: the refusals are the one check's (sgSimplifiedCheck).
  if (simplified) {
    const check = await sgSimplifiedCheck(fyo, doc);
    if (!check.allowed)
      throw refuseSimplified(check.printCode, check.message, check.details);
  }
  const allowed = await eligibility(fyo, model.schemaName);
  if ('why' in allowed) return model;

  const stored = doc as Invoice;
  const invoice = model.status === 'draft' ? stored : asPosted(stored);
  const items = (invoice.items ?? []) as Doc[];
  const afterTax = Boolean(invoice.discountAfterTax);
  const negative = Boolean(money(invoice.netTotal, fyo).isNegative());
  // #122: how the invoice's GST was worked out (Invoice.taxBaseWay): its
  // discounts and points came off each line's GST base ('spread'), or it
  // was saved before #122 and they didn't ('old').
  const taxBase = await invoice.loadTaxBase();
  const spread = taxBase.way === 'spread';

  // Each line: its code, its template's rate, its amount excluding GST.
  const lines: SgTaxInvoiceLine[] = [];
  /** Each line's amount excluding GST, as Money (by index). */
  const values: Money[] = [];
  /** Each line's GST base (#122: less its share of the discounts and points). */
  const bases: Money[] = [];
  for (const [i, item] of items.entries()) {
    const template = (item.tax as string | undefined) || '';
    const code = (SG_SUPPLY_CODES as readonly string[]).includes(template)
      ? (template as SgSupplyCode)
      : null;
    const amount = money(item.amount, fyo);
    const off = afterTax
      ? zero(fyo)
      : invoice.getDiscountAmount(item as never).abs();
    const value = amount.isNegative() ? amount.add(off) : amount.sub(off);
    lines.push({
      line: i + 1,
      code,
      otherTemplate: template && !code ? template : null,
      kind: code ? KIND_OF[code] : 'none',
      rate: template ? await templateRate(invoice, template) : null,
      amount: moneyToString(value),
      discount: off.isZero() ? null : moneyToString(signedLike(off, negative)),
    });
    values.push(value);
    bases.push(
      spread ? invoice.lineTaxBase(item as never, taxBase.lines[i]) : value
    );
  }

  // The kinds, only when they mix.
  const byKind = new Map<SgSupplyKind, Money>();
  lines.forEach((l, i) =>
    byKind.set(l.kind, (byKind.get(l.kind) ?? zero(fyo)).add(values[i]))
  );
  const kinds =
    byKind.size > 1
      ? SG_SUPPLY_KINDS.filter((k) => byKind.has(k)).map((kind) => ({
          kind,
          amount: moneyToString(byKind.get(kind)!),
        }))
      : [];

  // The discounts: an invoice-level one before GST, or every one after tax.
  // #122: a discount after tax carries its own GST, which the GST row
  // leaves out, so on an invoice posted since it is shown before GST at
  // what it posted, less that GST (getCarvedTotalDiscount).
  const linesTotal = sum(fyo, values);
  const before = !afterTax
    ? signedLike(invoice.getInvoiceDiscountAmount(), negative)
    : spread
    ? signedLike(invoice.getCarvedTotalDiscount(), negative)
    : zero(fyo);
  const after =
    afterTax && !spread
      ? signedLike(invoice.getTotalDiscount(), negative)
      : zero(fyo);

  // GST: the stored tax rows, by the rate of the lines' own templates.
  const taxes = sum(
    fyo,
    ((invoice.taxes ?? []) as Doc[]).map((t) => money(t.amount, fyo))
  );
  const rates = [
    ...new Set(
      lines.filter((l) => (l.rate ?? 0) > 0).map((l) => l.rate as number)
    ),
  ].sort((a, b) => b - a);
  const baseAt = (rate: number) =>
    sum(
      fyo,
      bases.filter((_, i) => (lines[i].rate ?? 0) === rate)
    );
  let gst: SgTaxInvoice['gst'];
  if (rates.length <= 1) {
    const rate = rates[0] ?? 0;
    gst = [
      { rate, base: moneyToString(baseAt(rate)), amount: moneyToString(taxes) },
    ];
  } else {
    const perLine = await lineGst(invoice);
    const parts = rates.map((rate) => ({
      rate,
      base: baseAt(rate),
      amount: invoice.roundToMinorUnit(
        sum(
          fyo,
          lines.filter((l) => l.rate === rate).map((l) => perLine[l.line - 1])
        )
      ),
    }));
    const residue = taxes.sub(
      sum(
        fyo,
        parts.map((p) => p.amount)
      )
    );
    const largest = parts.reduce((a, p) =>
      p.amount.abs().gt(a.amount.abs()) ? p : a
    );
    largest.amount = largest.amount.add(residue);
    gst = parts.map((p) => ({
      rate: p.rate,
      base: moneyToString(p.base),
      amount: moneyToString(p.amount),
    }));
  }

  const excluding = linesTotal.sub(before);
  const including = excluding.add(taxes);
  const grandTotal = money(invoice.grandTotal, fyo);
  // Loyalty points redeemed (a sale's; the core refuses them on a return
  // and on a foreign-currency invoice): the stored grandTotal is the total
  // less any discount after tax less the points' value
  // (Invoice.getLPAddedBaseGrandTotal), the value the posting debits to the
  // loyalty expense account. Their row is that difference, so the chain
  // ends exactly at grandTotal.
  const points = Number(invoice.loyaltyPoints ?? 0);
  const redeems =
    !model.returnAgainst && Boolean(invoice.redeemLoyaltyPoints) && points > 0;
  const pointsOff = redeems ? including.sub(after).sub(grandTotal) : zero(fyo);
  // With a discount after tax or points, grandTotal is what is payable
  // after them. (Otherwise including is grandTotal; were it not, the
  // stored grandTotal still prints, as payable.)
  const payable =
    (afterTax && !spread) || redeems || !including.eq(grandTotal)
      ? grandTotal
      : null;

  const creditNote = model.returnAgainst
    ? {
        invoice: model.returnAgainst,
        date: dateToISO(
          await fyo.getValue(
            ModelNameEnum.SalesInvoice,
            model.returnAgainst,
            'date'
          )
        ),
      }
    : null;

  // The lacks, in the contract's order.
  const lacks: SgTaxInvoiceLack[] = [];
  // A posted invoice keeping the addresses it was posted with (#50): adding
  // one now won't reach this print, so the way out is a credit note (for a
  // credit note, the accountant).
  const fixed = keepsAddresses;
  const words = model.returnAgainst
    ? ADDRESS_TEXTS.creditNote
    : ADDRESS_TEXTS.invoice;
  if (!model.company.address?.lines.length)
    lacks.push(
      lack(
        'SG_TAX_INVOICE_NO_COMPANY_ADDRESS',
        fixed ? words.companyFixed : words.company,
        { fixed }
      )
    );
  // IRAS doesn't ask a simplified tax invoice for the customer's address.
  if (!simplified && model.party && !model.party.address?.lines.length)
    lacks.push(
      lack(
        'SG_TAX_INVOICE_NO_PARTY_ADDRESS',
        fixed
          ? words.partyFixed(model.party.name)
          : words.party(model.party.name),
        { party: model.party.name, fixed }
      )
    );
  const uncoded = lines.filter((l) => !l.code).map((l) => l.line);
  if (uncoded.length) {
    const draft = model.status === 'draft';
    lacks.push(
      lack('SG_TAX_INVOICE_UNCODED_LINES', uncodedText(uncoded, draft), {
        lines: uncoded,
        draft,
      })
    );
  }
  // task rsn: only a note stored without a reason still lacks one.
  if (creditNote && !model.returnReason)
    lacks.push(lack('SG_CREDIT_NOTE_NO_REASON', NO_REASON));
  // Only an invoice saved before #122 charged GST before its discounts.
  // S4-5: a credit note returning all of such an invoice reverses exactly
  // the GST it charged (the two net to zero), so it lacks nothing here; a
  // partial return keeps the lack.
  if (
    !spread &&
    (!before.isZero() || !after.isZero()) &&
    !(creditNote && (await returnsWholeInvoice(fyo, stored)))
  )
    lacks.push(
      lack(
        'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT',
        creditNote ? CN_GST_BEFORE_DISCOUNT : GST_BEFORE_DISCOUNT
      )
    );

  const sgTaxInvoice: SgTaxInvoice = {
    gstRegistrationNumber: allowed.number,
    simplified,
    lines,
    kinds,
    discount: !before.isZero()
      ? { amount: moneyToString(before), applies: 'beforeGst' }
      : !after.isZero()
      ? { amount: moneyToString(after), applies: 'afterTax' }
      : null,
    loyalty: redeems ? { points, amount: moneyToString(pointsOff) } : null,
    gst,
    totals: {
      excludingGst: moneyToString(excluding),
      gst: moneyToString(taxes),
      includingGst: moneyToString(including),
      amountPayable: payable ? moneyToString(payable) : null,
    },
    sgd: await sgdOf(fyo, invoice, model, afterTax && !spread),
    creditNote,
    lacks,
  };
  return {
    ...model,
    // IRAS: the words "tax invoice"; a credit note keeps its own title.
    title: model.returnAgainst ? model.title : 'Tax Invoice',
    // SG6b-2 (Product/UX S3-1): the company's UEN is labelled "UEN" in every
    // language, as in en. vi's "Mã số thuế (UEN)" and pl's "Numer podatkowy
    // (UEN)", beside "GST Reg. No.", read as the GST number. Only the tax
    // invoice's: every other print keeps taxIdLabel's.
    taxIdLabel: 'UEN',
    sgTaxInvoice,
  };
}
