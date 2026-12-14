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
 * - #120 L23: a document dated before 1 November 2025 is outside
 *   InvoiceNow (INVOICENOW_FROM, the one constant, with the words its
 *   callers share): the earliest day the requirement applies to anyone
 *   [S15 5.5(a)]. A period is read from it (`invoiceNowPeriod`).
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
 *   has none; slice 3 words one from the original invoice's number
 *   (`invoiceNowDerivedReason`, the lead's L5).
 * - An address taken from the document's snapshot (#50: a posted invoice
 *   keeps the addresses it was posted with) is `fixed`: adding the
 *   address now doesn't reach it, so the way out is a correction.
 * - The file's strict reading (3b-1, `addressAsPosted`): an address read
 *   from the posted snapshot only. None there means none was recorded when
 *   the document was posted (before #50, or posted without it), and
 *   today's never stands in: COMPANY_ADDRESS_NOT_RECORDED or
 *   PARTY_ADDRESS_NOT_RECORDED, in their own words, fixed for a posted
 *   document as any address it keeps. Readiness never sets it.
 *
 * After in2a (slices 2 and 3a store them), in1c checks four more, by IRAS's
 * data specification (TX2 Annex 1.4.3, 7 Dec 2026: every element below is
 * "M") and its validation rules (Schematron v0.4, IRASC5):
 * - The party's legal identity, from the posted document's snapshot
 *   (`partyLegalRegistrationSnapshot`), never today's party: the buyer's
 *   UEN on a sale (IBT-047, IRASC5-034, fatal), the seller's on a purchase
 *   (IBT-030). An overseas registration number counts. A snapshot marked
 *   individual lacks nothing: an individual customer files "NA" [S15 9.7],
 *   and its address isn't asked for either [S15 9.7]; a sole
 *   proprietor supplier with no sole-proprietorship UEN gives its GST
 *   registration number as the supplier ID [S15 11.19], which
 *   SUPPLIER_NO_GST_NUMBER checks on every purchase (Pacioli's individual
 *   mark doesn't tell whether it has a business UEN). A
 *   snapshot with neither is `PARTY_NO_LEGAL_ID`, fixed by posting (a
 *   correction); no snapshot at all (posted before in2a) is
 *   `PARTY_LEGAL_ID_NOT_CONFIRMED`, which the owner's one-time legacy
 *   confirmation clears. Not on a till sale, like the party's other lacks.
 * - The company's Peppol ID: the seller's electronic address on a sale
 *   (IBT-034) and the buyer's on a purchase (IBT-049, IRASC5-027, fatal),
 *   so every in-scope document needs it.
 * - The document UUID (BT-SG-003, IRASC5-008, fatal): Pacioli sets it on
 *   posting, so a posted document without one is a fault to report.
 * - Each line's unit code (IBT-130, IRASC5-061, fatal; presence only): the
 *   unit's UN/ECE code, read live. A line with no unit is in "Unit", the
 *   line's default, which defaults to C62.
 * `INVOICENOW_NOT_YET` names what Pacioli still can't hold.
 *
 * #120 L20 (readiness alignment): three things the file's preparation
 * refuses (prepare.ts and its loader, document.ts) are lacks here too, in
 * this module's words, so the owner sees them before preparing:
 * - COMPANY_PEPPOL_ID_FORM: a Peppol ID set but not in IMDA's form, by the
 *   one rule prepare and the mapper use (PEPPOL_ID_SHAPE, imported, never
 *   copied): its shape only, as theirs; it doesn't compare the number in it
 *   with the company's UEN (SGUXN and SGGST IDs are accepted too).
 * - CUSTOMER_GST_NUMBER_NOT_SIGNED: a posted customer-accounting sale or
 *   credit note (a line on SRCA-S) without the customer's GST registration
 *   number stored with it, which IRAS needs (IBT-048) [S15 11.21]. The
 *   caller passes the number as stored (`signedGstRegistrationNumber`:
 *   signed at posting, or confirmed by the owner with an older document's
 *   UEN, both in its snapshot); the owner confirms it where the document
 *   also lacks its UEN's confirmation, else nothing reaches it;
 *   the file's loader refuses it itself (INVOICENOW_CUSTOMER_ACCOUNTING),
 *   so its strict check passes none. A draft instead lacks the customer's
 *   number now (CUSTOMER_NO_GST_NUMBER): posting signs it, and refuses an
 *   SRCA-S invoice without it. The readiness tool checks posted documents
 *   only; the draft lack is for a caller that checks drafts.
 * - LINE_RATE_MISMATCH: a line posted at a GST rate other than its code's,
 *   by the file's own rule (document.ts invoiceNowRateMismatches), which
 *   the caller runs on the posted lines and passes (`rateMismatches`): one
 *   rule, never a second one here.
 *
 * #120, reversed originals: how far an original's posted credit or debit
 * notes reverse it, by money (`invoiceNowCredits`): its grand total in its
 * own currency less its notes' (linked by `returnAgainst`, submitted and
 * not cancelled, at any date), each to the cent, in whole cents. Only a
 * document that needs a correction (`invoiceNowNeedsCorrection`) counts as
 * reversed; it keeps its lacks, and the file's preparation still refuses
 * it while they stand. The answer names reversed documents whenever there
 * are any (`invoiceNowReversedText`), so a ready answer never hides them.
 */
import type { LegalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import { SRCA_S_CODE } from 'models/baseModels/Invoice/invoiceNow';
import type { SgGstSide } from 'regional/sg';
import { PEPPOL_ID_SHAPE } from '../tools/invoiceNowStored';

/** The scope's source, as the answer cites it. */
export const INVOICENOW_SCOPE_SOURCE =
  'IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026: 7.1 to 7.4 (scope), 9.2 and 9.7 (the mandatory data), 11.16 (foreign currency); its FAQ (26 Oct 2026) 4.5: data missing a mandatory element is rejected. IRAS’s data specification, TX2 Annex 1.4.3 (7 Dec 2026), and its validation rules (Schematron v0.4, IRASC5): the party’s UEN, the Peppol IDs, the document UUID and unit codes.';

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

/**
 * #120 InvoiceNow 3b-1, the lead's L5: the reason a credit note posted
 * without one (saved before task rsn asked for it) carries in its
 * InvoiceNow file, worded from the original invoice it credits, its signed
 * `returnAgainst`. IRAS needs a credit note's note (IBT-022, IRASC5-072,
 * fatal), so such a note isn't refused. The wording is Pacioli's own, and
 * English only: IRAS's data isn't localised. It is worded here, beside the
 * rule that a missing reason is no lack, and only here; the file records
 * it as derived, not signed (sgInvoiceNow/document.ts).
 */
export function invoiceNowDerivedReason(returnAgainst: string): string {
  return `Credit note for ${returnAgainst}`;
}

/** Whether a document counts at all: submitted and not cancelled. */
export function invoiceNowCounted(status: {
  submitted: boolean;
  cancelled: boolean;
}): 'counted' | 'draft' | 'cancelled' {
  if (status.cancelled) return 'cancelled';
  return status.submitted ? 'counted' : 'draft';
}

/** A credit or debit note against an original, as the caller loaded it. */
export interface InvoiceNowCreditNote {
  name: string;
  date: string;
  /** As stored: negative on a note; a number or a decimal string. */
  grandTotal: number | string;
  currency: string;
}

/** How far an original's credit or debit notes reverse it. */
export interface InvoiceNowCredits {
  /** By date, then name; each amount positive, to the cent. */
  notes: { name: string; date: string; grandTotal: string }[];
  /** The original's currency: every amount here is in it. */
  currency: string;
  /** The original's grand total. */
  total: string;
  /** The notes' grand totals added up. */
  credited: string;
  /** What is not yet credited, never below 0.00. */
  left: string;
  /** Nothing is left: the notes reverse the original in full. */
  full: boolean;
}

/**
 * An amount in whole cents, half away from zero, read from its decimal
 * form (a stored string as is, a number as it prints), so 0.005 is a cent
 * and no binary fraction moves it. Null when it isn't a number.
 */
function invoiceNowCents(v: number | string): number | null {
  const text = typeof v === 'number' ? String(v) : String(v ?? '').trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!m || (m[2] === '' && !m[3])) {
    const n = Number(text);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  const frac = (m[3] ?? '').padEnd(3, '0');
  const whole = Number(m[2] || '0') * 100 + Number(frac.slice(0, 2));
  const up = Number(frac[2]) >= 5 ? 1 : 0;
  return (m[1] === '-' ? -1 : 1) * (whole + up);
}

/** Whole cents as a 2-decimal string. */
const centsText = (c: number) =>
  `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(
    Math.abs(c) % 100
  ).padStart(2, '0')}`;

/**
 * #120, reversed originals: how far an original is reversed by its credit
 * or debit notes, by money. The caller passes the
 * notes linked to it (`returnAgainst`) that are submitted and not
 * cancelled, at any date; a draft or a cancelled note is never passed.
 * - In the original's own currency: a note in another currency isn't
 *   counted (a note copies its original's currency and rate).
 * - Each amount rounded to the cent first, the sums in whole cents.
 * - `credited` is the notes' grand totals added up, each taken positive;
 *   `left` is the original's grand total less it, never below 0.00; `full`
 *   when nothing is left.
 * - Grand totals, not GST: a customer-accounting sale (SRCA-S) carries no
 *   GST, so comparing GST would call any note full.
 * It never reads the original's isFullyReturned (set by a note and never
 * cleared when one is cancelled) or its outstanding amount (which payments
 * lower too). Null when no note counts.
 */
export function invoiceNowCredits(
  original: { grandTotal: number | string; currency: string },
  notes: readonly InvoiceNowCreditNote[]
): InvoiceNowCredits | null {
  const counted = notes
    .filter((x) => x.currency === original.currency)
    .map((x) => ({ ...x, cents: Math.abs(invoiceNowCents(x.grandTotal) ?? 0) }))
    .sort((a, b) =>
      a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1
    );
  if (!counted.length) return null;
  const total = invoiceNowCents(original.grandTotal) ?? 0;
  const credited = counted.reduce((sum, x) => sum + x.cents, 0);
  const left = total - credited;
  return {
    notes: counted.map((x) => ({
      name: x.name,
      date: x.date,
      grandTotal: centsText(x.cents),
    })),
    currency: original.currency,
    total: centsText(total),
    credited: centsText(credited),
    left: centsText(Math.max(left, 0)),
    full: left <= 0,
  };
}

/** The party's address lacks: the whole address, or one part of it. */
const PARTY_ADDRESS_LACKS: readonly string[] = [
  'PARTY_NO_ADDRESS',
  'PARTY_NO_ADDRESS_LINE',
  'PARTY_NO_POSTAL_CODE',
  'PARTY_NO_COUNTRY',
];

/**
 * #120, reversed originals: whether a listed document needs a correction,
 * that is, whether it would sit in "Need a correction" on the GST F5 page.
 * Only such a document counts as reversed when its notes reverse it in
 * full: a lack the owner or the agent can still clear would give it its
 * file, so it stays where it is.
 * - A lack to correct is one nothing outside the document clears. These
 *   are cleared outside it: the supplier's GST registration number, a
 *   draft's customer GST number, a line's unit code and a party address
 *   read as it is now (not fixed), which the agent adds; an older UEN, which
 *   the owner confirms; and a customer GST number not signed, but only
 *   beside that older UEN, whose confirmation adds the number too.
 * - A sale whose lacks to correct are all its customer's, as posted (an
 *   address part fixed, or no UEN), is checked against the customer
 *   instead ("Check the customer"), not corrected.
 * The same rule as the page's (ui/src/lib/gstF5.ts: invoiceNowGroup's
 * 'correction', with toCorrectOf, clearedOutside and customerCheck): keep
 * the two in step.
 */
export function invoiceNowNeedsCorrection(doc: {
  side: SgGstSide;
  lacks: readonly { code: string; fixed: boolean }[];
}): boolean {
  const ownerConfirms = doc.lacks.some(
    (l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED'
  );
  const clearedOutside = (l: { code: string; fixed: boolean }) =>
    l.code === 'SUPPLIER_NO_GST_NUMBER' ||
    l.code === 'CUSTOMER_NO_GST_NUMBER' ||
    l.code === 'LINE_NO_UNIT_CODE' ||
    (PARTY_ADDRESS_LACKS.includes(l.code) && !l.fixed) ||
    l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED' ||
    l.code === 'CUSTOMER_GST_NUMBER_NOT_SIGNED';
  const toCorrect = doc.lacks.filter(
    (l) =>
      !clearedOutside(l) ||
      (l.code === 'CUSTOMER_GST_NUMBER_NOT_SIGNED' && !ownerConfirms)
  );
  if (!toCorrect.length) return false;
  const customerCheck = (l: { code: string; fixed: boolean }) =>
    (PARTY_ADDRESS_LACKS.includes(l.code) && l.fixed) ||
    l.code === 'PARTY_NO_LEGAL_ID';
  return !(doc.side === 'sales' && toCorrect.every(customerCheck));
}

/**
 * #120, reversed originals: the readiness answer names the reversed
 * documents whenever there are any, so `ready` never hides them: the
 * originals that need a correction and that their posted credit or debit
 * notes reverse in full, and those of their notes that are listed, that is,
 * that lack data themselves. They keep their lacks and get no InvoiceNow
 * file while they stand.
 * - The words say only what was counted: the notes are named only when
 *   some are among them, since a note that lacks nothing isn't listed and
 *   gets its file.
 * - The head counts both, originals and notes, and its singular or plural
 *   follows that total.
 * - A note is only counted with its original, so `originals` is 0 only by
 *   a caller's mistake; the words then name the notes alone, never "0
 *   originals".
 */
export function invoiceNowReversedText(
  originals: number,
  notes: number,
  ready: boolean
): string {
  const reversed = originals + notes;
  const one = reversed === 1;
  const what = `${reversed} reversed document${one ? '' : 's'}`;
  const reverse =
    originals === 1
      ? 'original whose posted credit or debit notes reverse it in full'
      : 'originals whose posted credit or debit notes reverse them in full';
  const which = !originals
    ? 'credit or debit notes that reverse their originals in full and lack data too'
    : !notes
    ? `${originals === 1 ? 'an ' : ''}${reverse}`
    : `${originals} ${reverse}, and ${notes} of those notes, which ${
        notes === 1 ? 'lacks' : 'lack'
      } data too`;
  return ready
    ? `Ready, except ${what} that get${
        one ? 's' : ''
      } no InvoiceNow file: ${which}.`
    : `Not ready: other documents or the company still need something. Also, ${what} get${
        one ? 's' : ''
      } no InvoiceNow file: ${which}.`;
}

/**
 * #120 L23 (the lead's rule): InvoiceNow's date floor. A document dated
 * before 1 November 2025 is outside InvoiceNow: that is the earliest day
 * the requirement applies to any business, a newly incorporated company
 * that registers for GST voluntarily [S15 5.5(a)]; every other business
 * joins later. The one constant: check_invoicenow_readiness reads a period
 * from it (so the GST F5 page's InvoiceNow section, which passes the
 * return's own period, does too), and the file's preparation selects from
 * it and refuses a document named before it. The owner's page to confirm
 * an older UEN keeps the same floor (invoiceNowOlderIdentity.ts
 * OLDER_IDENTITY_FROM, lic's, a spec holding it to this one), as does the
 * F5 page's gate on the period's end (viewHttp GST_F5_INVOICENOW_FROM).
 */
export const INVOICENOW_FROM = '2025-11-01';

/** Whether a document dated `date` (YYYY-MM-DD) is within InvoiceNow. */
export const invoiceNowDated = (date: string) => date >= INVOICENOW_FROM;

/**
 * A period as InvoiceNow reads it, by each document's date: from the floor
 * when it starts before it (`clamped`), from its own first day otherwise;
 * null when it ends before the floor, so none of its documents is in.
 */
export function invoiceNowPeriod(
  from: string,
  to: string
): { readFrom: string; clamped: boolean } | null {
  if (!invoiceNowDated(to)) return null;
  return invoiceNowDated(from)
    ? { readFrom: from, clamped: false }
    : { readFrom: INVOICENOW_FROM, clamped: true };
}

/** Why the floor, for the agent. */
const INVOICENOW_FROM_WHY =
  'Documents dated before 1 November 2025 are outside InvoiceNow: it is the earliest date the requirement applies to any business, a newly incorporated company that registers for GST voluntarily (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5(a)); every other business joins later.';

/** A period ending before the floor: the refusal's words; `after` ends it. */
export const invoiceNowPeriodBeforeText = (
  from: string,
  to: string,
  after: string
) =>
  `The period ${from} to ${to} ends before 1 November 2025, so none of its documents is InvoiceNow data. ${INVOICENOW_FROM_WHY} ${after}`;

/** A period starting before the floor: what the answer says of it. */
export const invoiceNowReadFromText = (from: string) =>
  `${INVOICENOW_FROM_WHY} So Pacioli read this period from ${INVOICENOW_FROM}, not from ${from}: its documents dated before ${INVOICENOW_FROM} are left out.`;

/** A document named but dated before the floor: why no file is made. */
export const invoiceNowDatedBeforeText = (name: string, date: string) =>
  `${name} is dated ${date}, before InvoiceNow began on 1 November 2025, the earliest date the requirement applies to any business [S15 5.5(a)]. It isn’t InvoiceNow data, so no file is made from it.`;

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
  /** Its Peppol ID (AccountingSettings.peppolId), as stored now. */
  peppolId: string | null;
  /** As the document carries it; null when it has none. */
  address: InvoiceNowAddress | null;
  /** The address is the one a posted document keeps (#50 snapshot). */
  addressFixed: boolean;
  /**
   * 3b-1's strict reading (the file's): `address` is the posted snapshot
   * only, so null means none was recorded at posting. Absent in readiness.
   */
  addressAsPosted?: true;
}

export interface InvoiceNowParty {
  /** The party's name; null when the document names none. */
  name: string | null;
  address: InvoiceNowAddress | null;
  addressFixed: boolean;
  /** As InvoiceNowCompany's: the posted snapshot only (3b-1, strict). */
  addressAsPosted?: true;
  /** Its GST registration number (Party.taxId), as it stands now. */
  gstRegistrationNumber: string | null;
  /**
   * Its legal identity as the document carries it: a posted document's
   * snapshot (partyLegalRegistrationSnapshot, parsed), never the party as
   * it is now; null when a posted document has none (posted before in2a,
   * until the owner confirms it). The tool checks posted documents only
   * (drafts are counted aside, never checked) and passes the snapshot; a
   * draft here is for a later caller, with the party's identity as it is
   * now, and is never PARTY_LEGAL_ID_NOT_CONFIRMED.
   */
  legalIdentity: LegalIdentity | null;
  /**
   * L20, a posted sale only: the customer's GST registration number as
   * stored, signed at posting or confirmed by the owner (the legal
   * snapshot's, parseSnapshotGstNumber), null when none is stored. Absent when the caller didn't read it (the file's
   * strict check: its loader refuses an unsigned SRCA-S document itself).
   */
  signedGstRegistrationNumber?: string | null;
}

/**
 * L20: a line posted at a GST rate other than its code's, as the file's
 * rule finds it (document.ts invoiceNowRateMismatches, whose result has
 * this shape): its number, its code and the code's rate, in percent.
 */
export interface InvoiceNowRateOff {
  line: number;
  code: string;
  rate: number;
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
  /** Its unit (UOM); a line with none is in "Unit", the line's default. */
  unit: string | null;
  /** That unit's UN/ECE code (UOM.uneceCode), as it is now; null: none. */
  unitCode: string | null;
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
  /** The UUID Pacioli gives a document when it is posted; null: none. */
  documentUuid: string | null;
  company: InvoiceNowCompany;
  party: InvoiceNowParty;
  lines: InvoiceNowLine[];
  /** A sale whose customer details IRAS doesn't ask for; else null. */
  customerException: InvoiceNowCustomerException | null;
  /**
   * L20: the lines posted at a rate other than their code's, from the
   * file's own rule run on the posted lines' GST. Absent when the caller
   * didn't read the lines' GST (the file's strict check refuses them
   * itself: INVOICENOW_RATE_MISMATCH).
   */
  rateMismatches?: readonly InvoiceNowRateOff[];
}

/* ------------------------------------------------------------------ */
/* The lacks                                                           */
/* ------------------------------------------------------------------ */

export type InvoiceNowLackCode =
  | 'COMPANY_NO_GST_NUMBER'
  | 'COMPANY_NO_UEN'
  | 'COMPANY_NO_ADDRESS'
  | 'COMPANY_ADDRESS_NOT_RECORDED'
  | 'COMPANY_NO_ADDRESS_LINE'
  | 'COMPANY_NO_POSTAL_CODE'
  | 'COMPANY_NO_COUNTRY'
  | 'COMPANY_NO_PEPPOL_ID'
  | 'COMPANY_PEPPOL_ID_FORM'
  | 'PARTY_NO_NAME'
  | 'PARTY_NO_ADDRESS'
  | 'PARTY_ADDRESS_NOT_RECORDED'
  | 'PARTY_NO_ADDRESS_LINE'
  | 'PARTY_NO_POSTAL_CODE'
  | 'PARTY_NO_COUNTRY'
  | 'PARTY_NO_LEGAL_ID'
  | 'PARTY_LEGAL_ID_NOT_CONFIRMED'
  | 'SUPPLIER_NO_GST_NUMBER'
  | 'CUSTOMER_GST_NUMBER_NOT_SIGNED'
  | 'CUSTOMER_NO_GST_NUMBER'
  | 'DOCUMENT_NO_EXCHANGE_RATE'
  | 'DOCUMENT_NO_UUID'
  | 'LINE_NO_GST_CODE'
  | 'LINE_NOT_SG_GST_CODE'
  | 'LINE_NO_ITEM_NAME'
  | 'LINE_NEGATIVE_ON_INVOICE'
  | 'LINE_NO_UNIT_CODE'
  | 'LINE_RATE_MISMATCH';

export type InvoiceNowLackLevel = 'company' | 'party' | 'document' | 'line';

export interface InvoiceNowLack {
  code: InvoiceNowLackCode;
  level: InvoiceNowLackLevel;
  /** English, for the agent: what is missing, and the way out. */
  text: string;
  /** The lines' numbers for a line lack, in order; [] otherwise. */
  lines: number[];
  /**
   * Read from what posting fixed: an address from the document's snapshot
   * (#50), a legal identity posted without a number, a missing UUID, (L20)
   * a customer GST registration number not signed, a line's GST rate.
   * Adding the data now won't reach this document. False otherwise.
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
 * part. `who` words it; `fix` is the tool that adds it. `asPosted` (the
 * file's strict reading): none at all is none recorded at posting, in its
 * own words; `fixed` as for any address a posted document keeps.
 */
function addressLacks(
  level: 'company' | 'party',
  address: InvoiceNowAddress | null,
  who: string,
  fix: string,
  fixed: boolean,
  doc: Pick<InvoiceNowDocument, 'side' | 'isReturn'> | null,
  asPosted = false
): InvoiceNowLack[] {
  const prefix = level === 'company' ? 'COMPANY' : 'PARTY';
  if (!address && asPosted)
    return [
      lack(
        `${prefix}_ADDRESS_NOT_RECORDED` as InvoiceNowLackCode,
        level,
        `The address of ${who} wasn’t recorded with this document when it was posted, and the InvoiceNow file never uses today’s address.${
          fixed
            ? ` ${
                doc ? `${correction(doc)} ` : ''
              }The new document records the address as it is then: add it with ${fix} first if it’s missing.`
            : ` Add it with ${fix}.`
        }`,
        { fixed }
      ),
    ];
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
 * in Settings, SG5), its Peppol ID (set_company_peppol_id, in2a) and its
 * address (set_company_contact). `doc` words the correction of a fixed
 * address; null for the company as it stands.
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
  // The ID's format: IMDA, InvoiceNow Technical Playbook, "InvoiceNow
  // Peppol ID Registration": SGUEN for a business with a UEN.
  if (blank(company.peppolId))
    out.push(
      lack(
        'COMPANY_NO_PEPPOL_ID',
        'company',
        'The company has no Peppol ID, and IRAS needs it in every invoice’s data: the seller’s electronic address on a sale (IBT-034) and the buyer’s on a purchase (IBT-049, IRASC5-027). It’s the ID the company’s InvoiceNow Access Point registers for it: for a business with a UEN, IMDA’s format is 0195:SGUEN<UEN>, such as 0195:SGUEN202612345A. The agent sets it with set_company_peppol_id, as the Access Point gives it.'
      )
    );
  // L20: set, but not in IMDA's form: prepare's rule (PEPPOL_ID_SHAPE), its
  // shape only, so no file can carry it.
  else if (!PEPPOL_ID_SHAPE.test((company.peppolId ?? '').trim()))
    out.push(
      lack(
        'COMPANY_PEPPOL_ID_FORM',
        'company',
        `The company’s Peppol ID ${(
          company.peppolId ?? ''
        ).trim()} isn’t in IMDA’s form, and IRAS needs it in every invoice’s data: the seller’s electronic address on a sale (IBT-034) and the buyer’s on a purchase (IBT-049, IRASC5-027). IMDA’s form is the scheme 0195:, then SGUEN, SGUXN or SGGST and the number: for a business with a UEN, 0195:SGUEN<UEN>, such as 0195:SGUEN202612345A. The agent sets it again with set_company_peppol_id, as the Access Point gives it.`
      )
    );
  out.push(
    ...addressLacks(
      'company',
      company.address,
      'the company',
      'set_company_contact',
      company.addressFixed,
      doc,
      company.addressAsPosted === true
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
  const identity = party.legalIdentity;
  // An individual customer files "NA" for its UEN, name and address [9.7].
  const individualCustomer = sales && identity?.isIndividual === true;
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
    else if (!individualCustomer)
      out.push(
        ...addressLacks(
          'party',
          party.address,
          `the ${role} ${party.name}`,
          'set_party_contact',
          party.addressFixed,
          doc,
          party.addressAsPosted === true
        )
      );
    if (!blank(party.name)) out.push(...legalIdLacks(doc));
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
  // L20: a customer-accounting sale or credit note needs the customer's
  // GST registration number in its data (IBT-048) [S15 11.21]. The owner
  // confirms it with the UEN exactly where the owner's page lists the
  // document: where this check flags PARTY_LEGAL_ID_NOT_CONFIRMED.
  if (sales)
    out.push(
      ...customerGstLacks(
        doc,
        out.some((l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED')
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

  // Pacioli gives a document its UUID when posting it (in2a), and IRAS
  // needs one in every invoice's data (BT-SG-003, IRASC5-008).
  if (!doc.draft && blank(doc.documentUuid))
    out.push(
      lack(
        'DOCUMENT_NO_UUID',
        'document',
        'The document has no UUID, which Pacioli gives every invoice and note when it is posted, and IRAS needs one in every invoice’s data (BT-SG-003, IRASC5-008). This shouldn’t happen: report it as a fault in Pacioli, with the document’s number.',
        { fixed: true }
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
  // Each line's unit code (IBT-130, IRASC5-061): its unit's UN/ECE code,
  // master data read as it is now, so setting it reaches this document.
  const noUnit = doc.lines.filter((l) => blank(l.unitCode));
  if (noUnit.length) {
    const units = [...new Set(noUnit.map((l) => `"${l.unit ?? 'Unit'}"`))];
    out.push(
      lack(
        'LINE_NO_UNIT_CODE',
        'line',
        `${linesWords(noUnit.map((l) => l.line))} ${
          noUnit.length === 1 ? 'is' : 'are'
        } in ${units.length === 1 ? 'the unit' : 'the units'} ${andList(
          units
        )}, with no UN/ECE unit code, and IRAS needs each line’s unit code (IBT-130, IRASC5-061). The agent sets it with set_unit_unece_code (such as C62 for one, KGM for a kilogram); this document reads it as it is then.`,
        { lines: noUnit.map((l) => l.line) }
      )
    );
  }
  // L20: a line posted at a rate other than its code's, as the file's rule
  // found it (the caller passes it): the file would state the code's rate
  // beside amounts at another.
  const off = [...(doc.rateMismatches ?? [])].sort((a, b) => a.line - b.line);
  if (off.length) {
    const one = off.length === 1;
    const rates = [...new Set(off.map((m) => `${m.code} is ${m.rate}%`))];
    out.push(
      lack(
        'LINE_RATE_MISMATCH',
        'line',
        `${linesWords(off.map((m) => m.line))} ${
          one ? 'was' : 'were'
        } posted with GST at ${
          one ? 'a rate other than its code’s' : 'rates other than their codes’'
        } (${andList(
          rates
        )} GST), and IRAS’s data states each line’s GST rate beside its amounts (IBT-152), so they would disagree. ${
          one ? 'Its GST template doesn’t' : 'Their GST templates don’t'
        } have the code’s rate. ${wayOut(
          doc,
          `Give ${
            one ? 'it' : 'each'
          } a template at its code’s rate (the accountant says which) before posting.`
        )}${
          doc.draft || doc.isReturn
            ? ''
            : ` Ask the accountant which GST template the new ${
                doc.side === 'sales' ? 'invoice' : 'purchase invoice'
              } should use.`
        }`,
        { lines: off.map((m) => m.line), fixed: !doc.draft }
      )
    );
  }
  return out;
}

/**
 * L20: the customer's GST registration number on a customer-accounting
 * sale or credit note (a line on SRCA-S), which IRAS needs in its data
 * (IBT-048) [S15 11.21]:
 * - posted: the number as stored with the document, read by the caller
 *   (absent: not read): signed at posting, or confirmed by the owner with
 *   an older document's UEN, both in its snapshot (the file's own read).
 *   With none, a change to the customer won't reach it. `confirmable`: the
 *   document has no stored identity (PARTY_LEGAL_ID_NOT_CONFIRMED), so the
 *   owner's page lists it and confirms the number with the UEN; otherwise
 *   nothing reaches it and the file stays refused, a credit note and a new
 *   invoice (which signs the number) its way out (#120 L30);
 * - a draft: the customer's number as it is now, which posting signs (and
 *   without which it refuses an SRCA-S invoice; a credit note posts, and
 *   would then lack it for good).
 */
function customerGstLacks(
  doc: InvoiceNowDocument,
  confirmable: boolean
): InvoiceNowLack[] {
  if (!doc.lines.some((l) => l.code === SRCA_S_CODE)) return [];
  const what = doc.isReturn
    ? 'a customer-accounting credit note (a line on SRCA-S)'
    : 'a customer-accounting sale (a line on SRCA-S)';
  const party = doc.party;
  if (doc.draft) {
    if (!blank(party.gstRegistrationNumber)) return [];
    return [
      lack(
        'CUSTOMER_NO_GST_NUMBER',
        'party',
        `The customer${
          blank(party.name) ? '' : ` ${party.name}`
        } has no GST registration number (its Tax ID), and IRAS needs it in the data of ${what} (IBT-048) [S15 11.21]. Add it with set_party_gst_registration_number before posting: ${
          doc.isReturn
            ? 'the note keeps the number it is posted with, and a number added later won’t reach it.'
            : 'posting is refused without it.'
        }`
      ),
    ];
  }
  if (
    party.signedGstRegistrationNumber === undefined ||
    !blank(party.signedGstRegistrationNumber)
  )
    return [];
  return [
    lack(
      'CUSTOMER_GST_NUMBER_NOT_SIGNED',
      'party',
      confirmable
        ? `The document is ${what}, posted before Pacioli kept the customer’s UEN and GST registration number with each invoice, so the number isn’t kept with it. IRAS needs it in the document’s data (IBT-048) [S15 11.21], and a change to the customer now won’t reach this document. The owner confirms the number from the original invoice in the same confirmation as the customer’s UEN, on Pacioli’s page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
            party.name ?? ''
          )}, the owner’s sign-in only); an agent can’t. Until then Pacioli makes no InvoiceNow file for it.`
        : `The document is ${what}, and the customer’s GST registration number wasn’t kept with it when it was posted (it was posted before Pacioli kept it, or the customer had none then, or its UEN was confirmed later without it). IRAS needs it in the document’s data (IBT-048) [S15 11.21]. A change to the customer now won’t reach this document, so it stays refused: Pacioli makes no InvoiceNow file for it. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).`,
      { fixed: true }
    ),
  ];
}

/** The legal identity's words for each side, with IRAS's rule. */
const LEGAL_ID_RULE = {
  sales:
    'IRAS needs the buyer’s UEN in sales data (IBT-047, IRASC5-034): an overseas registration number for a foreign entity, "NA" for an individual [S15 9.7]',
  purchase:
    'IRAS needs the seller’s UEN in purchase data (IBT-030, mandatory in IRAS’s data specification): an overseas registration number for a foreign entity, the GST registration number for a sole proprietor with no UEN [S15 11.19]',
};

/**
 * Issue 120 (the L20 verifier's S4-D3c): whether the owner's one-time
 * confirmation of the party's UEN is the way out, PARTY_LEGAL_ID_NOT_CONFIRMED:
 * a posted document with no stored identity and a party named, not a till
 * sale (IRAS doesn't ask a till sale for its customer's details [9.7 fn
 * 11]). The check (legalIdLacks, reached only past those guards) and the
 * file's mapper (mapper.ts, its customer-accounting refusal) share it, so
 * the mapper names the owner's page only for a document the check flags.
 * An out-of-scope document is never checked, so never flagged; a mapper
 * input refused for customer accounting has an SRCA-S line, so is in scope.
 */
export const invoiceNowOwnerConfirmsLegalId = (doc: {
  side: SgGstSide;
  draft: boolean;
  customerException: InvoiceNowCustomerException | null;
  party: Pick<InvoiceNowParty, 'name' | 'legalIdentity'>;
}) =>
  !doc.draft &&
  doc.party.legalIdentity === null &&
  !blank(doc.party.name) &&
  !(doc.side === 'sales' && doc.customerException !== null);

/**
 * The party's legal identity (in1c), as the document carries it. A posted
 * document's snapshot is fixed by posting, so a later party edit doesn't
 * reach it; a posted document with no snapshot waits on the owner's
 * one-time confirmation, never on the party as it is now.
 */
function legalIdLacks(doc: InvoiceNowDocument): InvoiceNowLack[] {
  const sales = doc.side === 'sales';
  const role = sales ? 'customer' : 'supplier';
  const name = doc.party.name ?? '';
  const identity = doc.party.legalIdentity;
  const rule = LEGAL_ID_RULE[doc.side];
  if (invoiceNowOwnerConfirmsLegalId(doc))
    return [
      lack(
        'PARTY_LEGAL_ID_NOT_CONFIRMED',
        'party',
        `The document was posted before Pacioli kept the ${role}’s UEN with each invoice, so it doesn’t record ${name}’s, and ${rule}. The owner confirms the identity on the original invoice, once, on Pacioli’s page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
          name
        )}, the owner’s sign-in only, opened from the GST F5 return’s InvoiceNow data) or with the owner’s key (POST /api/approvals/settings with invoiceNowLegacyIdentity, up to 200 documents of one party at a time); an agent can’t, and a change to the party now won’t reach this document. It needs no correction.`
      ),
    ];
  // An individual: a customer files "NA" [S15 9.7]; a sole proprietor
  // supplier with no UEN gives its GST number [S15 11.19], checked apart.
  if (identity?.isIndividual || !blank(identity?.legalRegistrationNumber))
    return [];
  return [
    lack(
      'PARTY_NO_LEGAL_ID',
      'party',
      doc.draft
        ? `The ${role} ${name} has no UEN and isn’t marked as an individual, and ${rule}. Add it with set_party_legal_identity before posting.`
        : `The ${role} ${name} had no UEN when the document was posted and wasn’t marked as an individual, and ${rule}. Posting fixed it, so adding it now won’t reach this document: add it with set_party_legal_identity for later documents. ${correction(
            doc
          )}`,
      { fixed: !doc.draft }
    ),
  ];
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
 * it. The party's UEN, the company's Peppol ID, the document UUID and unit
 * codes are stored now and checked above; a supplier's Peppol ID is left.
 */
export const INVOICENOW_NOT_YET: readonly {
  code: string;
  text: string;
}[] = [
  {
    code: 'SUPPLIER_PEPPOL_ID',
    text: 'A supplier’s Peppol ID, which IRAS’s data for a purchase received through Peppol (its Type 1B) carries as the seller’s electronic address (IBT-034) [TX2 1.4.3 2.10; IRAS’s example D_invoice_purchase.xml]. Pacioli records that a purchase came through Peppol, but not the supplier’s Peppol ID, so it can’t check it. A purchase received outside the network carries the supplier’s UEN there instead, which Pacioli checks.',
  },
];
