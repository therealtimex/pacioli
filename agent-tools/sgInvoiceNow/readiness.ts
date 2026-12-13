/**
 * Issue 120, InvoiceNow slice 1: the field check a Singapore company's
 * invoice data must pass before it can go to IRAS, as a pure function.
 *
 * It reads nothing from the database: the caller hands it one document's
 * data already loaded (the company's identity, the party, the lines with
 * their codes, the currency and rate, whether it is a return), and gets the
 * document's scope and what it lacks. The agent tool
 * (agent-tools/tools/sgInvoiceNowReadiness.ts) loads posted documents for
 * it; slice 3's file builder is meant to call it on the data it maps. It
 * builds no file and sends nothing.
 *
 * The source: IRAS e-Tax Guide "Adopting GST InvoiceNow Requirement for
 * GST-Registered Businesses" (3rd ed., 7 Dec 2026), quoted in pacioli-sg
 * sources/note-invoicenow.md as S15; its FAQ as S13a.
 *
 * Scope [S15 7.1 to 7.4]:
 * - A document counts when it is submitted and not cancelled
 *   (`invoiceNowCounted`); the period goes by its date, as the F5's does.
 * - In scope, by the line's code on its own side: supplies SR, SRLVG,
 *   SRCA-S, ZR, ES33 and ESN33; purchases TX, TXCA and ZP.
 * - Out of scope, each with its reason [7.3]: OS (out-of-scope supplies);
 *   reverse charge on either side (SRRC, TXRC-TS); EP, OP, NR and BL on
 *   purchases; ME, as an import permit, provisionally until the
 *   accountant answers Q-IN-A3.
 * - The lists are this module's own, keyed by code, so a code another
 *   slice adds (SG9b's TXCA and TXRC-TS) is already placed: TXCA in,
 *   TXRC-TS out, with no change here.
 * - A document with one in-scope line is in scope whole [7.4].
 * - A line with no code, or a code that isn't one of its side's IRAS codes
 *   (another template, or the other side's code, as the F5 reads it),
 *   makes a document with no in-scope line "uncoded": its scope can't be
 *   known.
 *
 * Lacks: IRAS rejects data missing a mandatory element [S13a 4.5; S15 9.2].
 * - The company: its GST registration number and UEN (SG5's settings), and
 *   its address line, postal code and country.
 * - The party (the customer on a sale, the supplier on a purchase): its
 *   name, address line, postal code and country [9.2, 9.7]; on a purchase,
 *   the supplier's GST registration number (the seller's is mandatory).
 *   Not for a till sale: IRAS doesn't ask for the customer's details on a
 *   point-of-sale sale [9.7, footnote 11]. The caller says when it
 *   applies. Sweep-3a2: no longer for a sale that would print as a
 *   simplified tax invoice, which is exempt only where one is issued
 *   [9.7, footnote 11].
 * - Each line: a GST code of its side, an item name, and on an invoice (not
 *   a return) no negative price or quantity.
 * - A document in a currency other than SGD needs its exchange rate, for
 *   the SGD totals IRAS asks of it [11.16].
 * - Not a lack: a credit note without a reason. Task rsn stores it as
 *   `returnReason` (a Text field on the invoice), required when a new
 *   return is first saved and never backfilled, so a note saved before
 *   has none; slice 3 words one from the original invoice's number.
 * - An address taken from the document's snapshot (#50: a posted invoice
 *   keeps the addresses it was posted with) is `fixed`: adding the
 *   address now doesn't reach it, so the way out is a correction.
 *
 * Not checked here, because Pacioli can't hold them yet: the party's UEN
 * (slice 2), the company's Peppol ID, the document UUID and unit codes
 * (slice 3a). `INVOICENOW_NOT_YET` names them.
 */
import type { SgGstSide } from 'regional/sg';

/** The scope's source, as the answer cites it. */
export const INVOICENOW_SCOPE_SOURCE =
  'IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026: 7.1 to 7.4 (scope), 9.2 and 9.7 (the mandatory data), 11.16 (foreign currency); its FAQ (26 Oct 2026) 4.5: data missing a mandatory element is rejected.';

/** The codes whose documents go to IRAS, by side [S15 7.1 to 7.3]. */
export const INVOICENOW_IN_SCOPE: Record<SgGstSide, readonly string[]> = {
  sales: ['SR', 'SRLVG', 'SRCA-S', 'ZR', 'ES33', 'ESN33'],
  purchase: ['TX', 'TXCA', 'ZP'],
};

/** Why a code is out of InvoiceNow's scope [S15 7.3]. */
export type InvoiceNowOutReason =
  | 'OUT_OF_SCOPE_SUPPLY'
  | 'REVERSE_CHARGE'
  | 'EXEMPT_PURCHASE'
  | 'OUT_OF_SCOPE_PURCHASE'
  | 'NON_REGISTERED_SUPPLIER'
  | 'BLOCKED_INPUT_TAX'
  | 'IMPORT_PERMIT';

/** The codes out of scope, by side, each with its reason. */
export const INVOICENOW_OUT_OF_SCOPE: Record<
  SgGstSide,
  Readonly<Record<string, InvoiceNowOutReason>>
> = {
  sales: { OS: 'OUT_OF_SCOPE_SUPPLY', SRRC: 'REVERSE_CHARGE' },
  purchase: {
    'TXRC-TS': 'REVERSE_CHARGE',
    EP: 'EXEMPT_PURCHASE',
    OP: 'OUT_OF_SCOPE_PURCHASE',
    NR: 'NON_REGISTERED_SUPPLIER',
    BL: 'BLOCKED_INPUT_TAX',
    ME: 'IMPORT_PERMIT',
  },
};

/** The reasons in the answer's order, each in words with its source. */
export const INVOICENOW_OUT_REASONS: readonly {
  reason: InvoiceNowOutReason;
  text: string;
}[] = [
  {
    reason: 'OUT_OF_SCOPE_SUPPLY',
    text: 'OS: out-of-scope supplies are not reported in the GST return, so IRAS leaves them out [S15 7.3].',
  },
  {
    reason: 'REVERSE_CHARGE',
    text: 'SRRC and TXRC-TS: reverse-charge supplies and purchases are excluded [S15 7.3].',
  },
  {
    reason: 'EXEMPT_PURCHASE',
    text: 'EP: exempt purchases are left out [S15 7.3].',
  },
  {
    reason: 'OUT_OF_SCOPE_PURCHASE',
    text: 'OP: out-of-scope purchases are left out [S15 7.3].',
  },
  {
    reason: 'NON_REGISTERED_SUPPLIER',
    text: 'NR: purchases from suppliers not registered for GST are left out [S15 7.3].',
  },
  {
    reason: 'BLOCKED_INPUT_TAX',
    text: 'BL: purchases whose input tax is blocked, such as motor car expenses, are left out [S15 7.3].',
  },
  {
    reason: 'IMPORT_PERMIT',
    text: 'ME: imports under the Major Exporter Scheme or another approved scheme are counted as import permits, which IRAS excludes [S15 7.3]. This is provisional until the accountant confirms it; if not, they will be in scope.',
  },
];

/** Whether a document counts at all: submitted and not cancelled. */
export function invoiceNowCounted(status: {
  submitted: boolean;
  cancelled: boolean;
}): 'counted' | 'draft' | 'cancelled' {
  if (status.cancelled) return 'cancelled';
  return status.submitted ? 'counted' : 'draft';
}

export type InvoiceNowLineScope =
  | { kind: 'in' }
  | { kind: 'out'; reason: InvoiceNowOutReason }
  | { kind: 'uncoded' };

/** One line's scope, by its code (its tax template's name) on its side. */
export function invoiceNowLineScope(
  side: SgGstSide,
  code: string | null | undefined
): InvoiceNowLineScope {
  if (!code) return { kind: 'uncoded' };
  if (INVOICENOW_IN_SCOPE[side].includes(code)) return { kind: 'in' };
  const reason = INVOICENOW_OUT_OF_SCOPE[side][code];
  return reason ? { kind: 'out', reason } : { kind: 'uncoded' };
}

export type InvoiceNowScope =
  | { kind: 'in' }
  | { kind: 'uncoded' }
  | { kind: 'out'; reasons: InvoiceNowOutReason[] };

/**
 * A document's scope from its lines' codes: in scope whole with one
 * in-scope line [S15 7.4]; else uncoded with a line whose scope can't be
 * known (or no line at all); else out of scope, with each reason its lines
 * carry, in the answer's order.
 */
export function invoiceNowScope(
  side: SgGstSide,
  codes: readonly (string | null | undefined)[]
): InvoiceNowScope {
  const scopes = codes.map((c) => invoiceNowLineScope(side, c));
  if (scopes.some((x) => x.kind === 'in')) return { kind: 'in' };
  if (!scopes.length || scopes.some((x) => x.kind === 'uncoded'))
    return { kind: 'uncoded' };
  const reasons = new Set(
    scopes.map((x) => (x as { reason: InvoiceNowOutReason }).reason)
  );
  return {
    kind: 'out',
    reasons: INVOICENOW_OUT_REASONS.map((r) => r.reason).filter((r) =>
      reasons.has(r)
    ),
  };
}

/* ------------------------------------------------------------------ */
/* The data in                                                         */
/* ------------------------------------------------------------------ */

/** The postal fields IRAS asks for (street, postal code, country). */
export interface InvoiceNowAddress {
  addressLine1: string | null;
  postalCode: string | null;
  country: string | null;
}

export interface InvoiceNowCompany {
  gstRegistrationNumber: string | null;
  uen: string | null;
  /** As the document carries it; null when it has none. */
  address: InvoiceNowAddress | null;
  /** The address is the one a posted document keeps (#50 snapshot). */
  addressFixed: boolean;
}

export interface InvoiceNowParty {
  /** The party's name; null when the document names none. */
  name: string | null;
  address: InvoiceNowAddress | null;
  addressFixed: boolean;
  /** Its GST registration number (Party.taxId), as it stands now. */
  gstRegistrationNumber: string | null;
}

export interface InvoiceNowLine {
  /** 1-based. */
  line: number;
  item: string | null;
  description: string | null;
  /** The line's tax template's name, which is its IRAS code; null: none. */
  code: string | null;
  /** The unit price, in the document's currency. */
  price: number | null;
  quantity: number | null;
}

/** Why the customer's details aren't needed on a sale [S15 9.7 fn 11]. */
export type InvoiceNowCustomerException = 'till';

export interface InvoiceNowDocument {
  side: SgGstSide;
  /** A credit note (sales) or debit note (purchases): `returnAgainst` set. */
  isReturn: boolean;
  /** A draft: the ways out say to fix it before posting. */
  draft: boolean;
  currency: string | null;
  exchangeRate: number | null;
  company: InvoiceNowCompany;
  party: InvoiceNowParty;
  lines: InvoiceNowLine[];
  /** A sale whose customer details IRAS doesn't ask for; else null. */
  customerException: InvoiceNowCustomerException | null;
}

/* ------------------------------------------------------------------ */
/* The lacks                                                           */
/* ------------------------------------------------------------------ */

export type InvoiceNowLackCode =
  | 'COMPANY_NO_GST_NUMBER'
  | 'COMPANY_NO_UEN'
  | 'COMPANY_NO_ADDRESS'
  | 'COMPANY_NO_ADDRESS_LINE'
  | 'COMPANY_NO_POSTAL_CODE'
  | 'COMPANY_NO_COUNTRY'
  | 'PARTY_NO_NAME'
  | 'PARTY_NO_ADDRESS'
  | 'PARTY_NO_ADDRESS_LINE'
  | 'PARTY_NO_POSTAL_CODE'
  | 'PARTY_NO_COUNTRY'
  | 'SUPPLIER_NO_GST_NUMBER'
  | 'DOCUMENT_NO_EXCHANGE_RATE'
  | 'LINE_NO_GST_CODE'
  | 'LINE_NOT_SG_GST_CODE'
  | 'LINE_NO_ITEM_NAME'
  | 'LINE_NEGATIVE_ON_INVOICE';

export type InvoiceNowLackLevel = 'company' | 'party' | 'document' | 'line';

export interface InvoiceNowLack {
  code: InvoiceNowLackCode;
  level: InvoiceNowLackLevel;
  /** English, for the agent: what is missing, and the way out. */
  text: string;
  /** The lines' numbers for a line lack, in order; [] otherwise. */
  lines: number[];
  /**
   * An address lack read from the document's snapshot (#50): adding the
   * address now won't reach this document. False otherwise.
   */
  fixed: boolean;
}

const blank = (v: string | null | undefined) =>
  typeof v !== 'string' || v.trim() === '';

const andList = (words: string[]) =>
  words.length <= 1
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

const linesWords = (lines: number[]) =>
  `${lines.length === 1 ? 'Line' : 'Lines'} ${andList(lines.map(String))}`;

const lack = (
  code: InvoiceNowLackCode,
  level: InvoiceNowLackLevel,
  text: string,
  more: { lines?: number[]; fixed?: boolean } = {}
): InvoiceNowLack => ({
  code,
  level,
  text,
  lines: more.lines ?? [],
  fixed: more.fixed ?? false,
});

/** The way to correct a posted document, which can't be edited. */
function correction(doc: Pick<InvoiceNowDocument, 'side' | 'isReturn'>) {
  if (doc.isReturn)
    return 'A posted note can’t be edited: the owner should ask their accountant how to correct it.';
  return doc.side === 'sales'
    ? 'A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve.'
    : 'A posted purchase invoice can’t be edited: the agent can correct it with a debit note and a new purchase invoice, for the owner to approve.';
}

/** "fix it before posting", or the correction of a posted document. */
const wayOut = (
  doc: Pick<InvoiceNowDocument, 'side' | 'isReturn' | 'draft'>,
  draft: string
) => (doc.draft ? draft : correction(doc));

const ADDRESS_PARTS: [keyof InvoiceNowAddress, string, string][] = [
  ['addressLine1', 'NO_ADDRESS_LINE', 'street line'],
  ['postalCode', 'NO_POSTAL_CODE', 'postal code'],
  ['country', 'NO_COUNTRY', 'country'],
];

/**
 * An address's lacks: one when there is none at all, else one per missing
 * part. `who` words it; `fix` is the tool that adds it.
 */
function addressLacks(
  level: 'company' | 'party',
  address: InvoiceNowAddress | null,
  who: string,
  fix: string,
  fixed: boolean,
  doc: Pick<InvoiceNowDocument, 'side' | 'isReturn'> | null
): InvoiceNowLack[] {
  const prefix = level === 'company' ? 'COMPANY' : 'PARTY';
  const way = fixed
    ? ` This document keeps the address it was posted with, so adding it now won’t reach it: add it with ${fix} for later documents. ${
        doc ? correction(doc) : ''
      }`.trimEnd()
    : ` Add it with ${fix}.`;
  if (!address)
    return [
      lack(
        `${prefix}_NO_ADDRESS` as InvoiceNowLackCode,
        level,
        `${who[0].toUpperCase()}${who.slice(
          1
        )} has no address, and IRAS needs its street, postal code and country in the invoice data.${way}`,
        { fixed }
      ),
    ];
  return ADDRESS_PARTS.filter(([field]) => blank(address[field])).map(
    ([, suffix, words]) =>
      lack(
        `${prefix}_${suffix}` as InvoiceNowLackCode,
        level,
        `The address of ${who} has no ${words}, which IRAS needs in the invoice data.${way}`,
        { fixed }
      )
  );
}

/**
 * The company's lacks: its GST registration number and UEN (the owner's,
 * in Settings, SG5) and its address (set_company_contact). `doc` words the
 * correction of a fixed address; null for the company as it stands.
 */
export function invoiceNowCompanyLacks(
  company: InvoiceNowCompany,
  doc: Pick<InvoiceNowDocument, 'side' | 'isReturn'> | null = null
): InvoiceNowLack[] {
  const out: InvoiceNowLack[] = [];
  if (blank(company.gstRegistrationNumber))
    out.push(
      lack(
        'COMPANY_NO_GST_NUMBER',
        'company',
        'The company has no GST registration number in Settings, and IRAS needs it in every invoice’s data. The owner adds it in Settings.'
      )
    );
  if (blank(company.uen))
    out.push(
      lack(
        'COMPANY_NO_UEN',
        'company',
        'The company has no UEN in Settings, and IRAS needs it in every invoice’s data. The owner adds it in Settings, beside the GST registration number.'
      )
    );
  out.push(
    ...addressLacks(
      'company',
      company.address,
      'the company',
      'set_company_contact',
      company.addressFixed,
      doc
    )
  );
  return out;
}

/**
 * Everything one document lacks for IRAS, in order: the company, the
 * party, the document, then the lines. An out-of-scope document lacks
 * nothing: none of its data goes to IRAS.
 */
export function invoiceNowLacks(doc: InvoiceNowDocument): InvoiceNowLack[] {
  const scope = invoiceNowScope(
    doc.side,
    doc.lines.map((l) => l.code)
  );
  if (scope.kind === 'out') return [];
  const sales = doc.side === 'sales';
  const out = invoiceNowCompanyLacks(doc.company, doc);

  // The party: not for a till sale [9.7 fn 11].
  const role = sales ? 'customer' : 'supplier';
  const party = doc.party;
  if (!(sales && doc.customerException)) {
    if (blank(party.name))
      out.push(
        lack(
          'PARTY_NO_NAME',
          'party',
          `The document names no ${role}, and IRAS needs the ${role}’s name. ${wayOut(
            doc,
            `Give it its ${role} before posting.`
          )}`
        )
      );
    else
      out.push(
        ...addressLacks(
          'party',
          party.address,
          `the ${role} ${party.name}`,
          'set_party_contact',
          party.addressFixed,
          doc
        )
      );
  }
  // The seller's GST registration number is mandatory: on a purchase, the
  // supplier's. Read live, so adding it reaches posted documents too.
  if (!sales && !blank(party.name) && blank(party.gstRegistrationNumber))
    out.push(
      lack(
        'SUPPLIER_NO_GST_NUMBER',
        'party',
        `The supplier ${party.name} has no GST registration number (its Tax ID), and IRAS needs the seller’s in purchase data. Add it with set_party_gst_registration_number. If the supplier isn’t registered for GST, the purchase’s code should be NR, which is out of scope: ask the accountant.`
      )
    );

  // IRAS asks a foreign-currency invoice for its SGD totals [11.16].
  const rate = doc.exchangeRate;
  if (
    !blank(doc.currency) &&
    doc.currency !== 'SGD' &&
    !(typeof rate === 'number' && Number.isFinite(rate) && rate > 0)
  )
    out.push(
      lack(
        'DOCUMENT_NO_EXCHANGE_RATE',
        'document',
        `The document is in ${
          doc.currency
        } with no exchange rate, so its SGD totals, which IRAS needs for a foreign-currency invoice, can’t be worked out. ${wayOut(
          doc,
          `Give its exchangeRate (the SGD amount of one ${doc.currency}) before posting.`
        )}`
      )
    );

  // The lines.
  const sideWords = sales ? 'sales' : 'purchases';
  const noCode = doc.lines.filter((l) => blank(l.code)).map((l) => l.line);
  if (noCode.length)
    out.push(
      lack(
        'LINE_NO_GST_CODE',
        'line',
        `${linesWords(noCode)} ${
          noCode.length === 1 ? 'has' : 'have'
        } no GST code, and IRAS needs each line’s code (it also decides whether the document is in scope). ${wayOut(
          doc,
          `Give ${noCode.length === 1 ? 'it' : 'each'} its code before posting.`
        )}`,
        { lines: noCode }
      )
    );
  const other = doc.lines.filter(
    (l) =>
      !blank(l.code) && invoiceNowLineScope(doc.side, l.code).kind === 'uncoded'
  );
  const templates = [...new Set(other.map((l) => `"${l.code ?? ''}"`))];
  if (other.length)
    out.push(
      lack(
        'LINE_NOT_SG_GST_CODE',
        'line',
        `${linesWords(other.map((l) => l.line))} ${
          other.length === 1 ? 'is' : 'are'
        } on the tax ${
          templates.length === 1 ? 'template' : 'templates'
        } ${andList(templates)}, which ${
          templates.length === 1 ? 'isn’t' : 'aren’t'
        } among the IRAS codes for ${sideWords}, and IRAS needs each line’s code. ${wayOut(
          doc,
          `Give ${
            other.length === 1 ? 'it' : 'each'
          } its IRAS code (the accountant says which) before posting.`
        )}`,
        { lines: other.map((l) => l.line) }
      )
    );
  const noName = doc.lines
    .filter((l) => blank(l.item) && blank(l.description))
    .map((l) => l.line);
  if (noName.length)
    out.push(
      lack(
        'LINE_NO_ITEM_NAME',
        'line',
        `${linesWords(noName)} ${
          noName.length === 1 ? 'has' : 'have'
        } no item name or description, and IRAS needs each line’s item name. ${wayOut(
          doc,
          `Give ${noName.length === 1 ? 'it' : 'each'} its item before posting.`
        )}`,
        { lines: noName }
      )
    );
  // On an invoice, IRAS's price must not be negative, and a reduction goes
  // on a credit note; a return's quantities are negative in Pacioli.
  if (!doc.isReturn) {
    const negative = doc.lines
      .filter((l) => (l.price ?? 0) < 0 || (l.quantity ?? 0) < 0)
      .map((l) => l.line);
    if (negative.length)
      out.push(
        lack(
          'LINE_NEGATIVE_ON_INVOICE',
          'line',
          `${linesWords(negative)} ${
            negative.length === 1 ? 'has' : 'have'
          } a negative price or quantity. IRAS’s invoice data can’t carry one on an invoice: a reduction goes on a ${
            sales ? 'credit' : 'debit'
          } note. ${wayOut(
            doc,
            `Take ${
              negative.length === 1 ? 'it' : 'them'
            } off before posting and issue the note for the reduction.`
          )}`,
          { lines: negative }
        )
      );
  }
  return out;
}

/** A document's scope and its lacks. */
export function checkInvoiceNowDocument(doc: InvoiceNowDocument): {
  scope: InvoiceNowScope;
  lacks: InvoiceNowLack[];
} {
  return {
    scope: invoiceNowScope(
      doc.side,
      doc.lines.map((l) => l.code)
    ),
    lacks: invoiceNowLacks(doc),
  };
}

/**
 * What InvoiceNow needs that Pacioli can't hold yet, so no owner can fix
 * it: each with the slice that adds it.
 */
export const INVOICENOW_NOT_YET: readonly {
  code: string;
  text: string;
  slice: string;
}[] = [
  {
    code: 'PARTY_UEN',
    text: 'The customer’s or supplier’s UEN (for a foreign entity its overseas registration number, or "NA" for an individual, whose name and address may then be "NA" too) [S15 9.7]. Pacioli has no field for it yet, so a private person’s missing address is listed like anyone’s. InvoiceNow slice 2 adds it.',
    slice: '2',
  },
  {
    code: 'COMPANY_PEPPOL_ID',
    text: 'The company’s Peppol ID, its address on the InvoiceNow network. Pacioli has no setting for it yet. InvoiceNow slice 3a adds it.',
    slice: '3a',
  },
  {
    code: 'DOCUMENT_UUID',
    text: 'The document UUID IRAS asks of every invoice and credit note, kept the same across revisions [S15 11.10]. Pacioli doesn’t assign one yet. InvoiceNow slice 3a adds it.',
    slice: '3a',
  },
  {
    code: 'UNIT_CODES',
    text: 'A standard code for each unit of measure (such as "H87" for a piece); Pacioli’s units are free names. InvoiceNow slice 3a adds them.',
    slice: '3a',
  },
];
