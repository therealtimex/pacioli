/**
 * #120 InvoiceNow 3b-1 (3b plan §5.3): the shared loader. One posted sales
 * or purchase invoice (credit and debit notes included) is read once, and
 * the same reads give both:
 * - (a) `check`: slice 1's input (readiness.ts InvoiceNowDocument), the
 *   shape check_invoicenow_readiness built for itself before 3b-1;
 * - (b) `file`, in strict mode only: the plain data the mapper (mapper.ts)
 *   turns into a UBL file, with the refusals it carries.
 * Read-only: it writes nothing, builds no file and sends nothing (the
 * Human's decision A: prepare only).
 *
 * Two modes:
 * - Readiness (`strict: false`), slice 1's documented behaviour, unchanged:
 *   a document posted without an address snapshot (before #50) reads the
 *   party's and the company's address as they are now, as its print does
 *   (printModel.ts printedAddress).
 * - Strict (`strict: true`), the mapper's: never a live value where a
 *   posted snapshot is missing. A document posted without an address
 *   snapshot gets the check's lack for an address not recorded at posting
 *   (COMPANY_ADDRESS_NOT_RECORDED, PARTY_ADDRESS_NOT_RECORDED: the check's
 *   `addressAsPosted`), fixed (3b plan §5.3, the one deliberate
 *   difference). The F5's per-document parts and line scan are
 *   read in strict mode only: readiness never maps, and they cost reads
 *   readiness doesn't need.
 *
 * In both modes:
 * - The legal identity (in2a) and the UUID are read from the document's
 *   stored row, never today's party and never a cached copy
 *   (docs/invoicenow-stored-data.md: "Readers must not fall back to today's
 *   party for those invoices").
 * - The company's GST registration number, UEN and Peppol ID, and each
 *   unit's UN/ECE code, are read as they are now: they have no posted
 *   snapshot (the lead's L8: read live, pinned per file version by 3b-6).
 * - The party's GST registration number (Party.taxId) is read live, as
 *   slice 1 reads it for the supplier's lack. The mapper never takes it
 *   (the lead's L15/L16).
 * - Strict mode, a sale: the customer's GST registration number as signed
 *   at posting (task gstn: the legal snapshot's `gstRegistrationNumber`,
 *   read by gstn's parseSnapshotGstNumber from the stored row), for the
 *   file's IBT-048; null when the snapshot has none (the customer had
 *   none, or the sale was posted before gstn). Never Party.taxId. A
 *   customer-accounting document without it, whose file must carry it
 *   [S15 §11.21], is refused (INVOICENOW_CUSTOMER_ACCOUNTING).
 * - A draft, a cancelled document, one not found, and any schema but the
 *   two invoices are refused as postedPartsOf (sgGstF5.ts) refuses them,
 *   in its words (VALIDATION_ERROR).
 *
 * The batched form, invoiceNowDocumentsOf, reads the stored rows of every
 * document named in one query per schema (500 names a query), and the
 * company's identity, address and unit codes once, so readiness reads
 * once per period and nothing per line.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  parseLegalIdentity,
  parseSnapshotGstNumber,
} from 'models/baseModels/Invoice/invoiceNow';
import type { LegalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
  SgGstCode,
  sgGstCodeRate,
  sgGstCodeSide,
  SgGstSide,
} from 'regional/sg';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
} from '../decimal';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { keepsIssuedAddresses, printedAddress } from '../print/printModel';
import { sgIdentifiers } from '../sgIdentifiers';
import {
  AddressOut,
  companyContact,
  ContactOut,
  partyContact,
} from '../tools/contacts';
import {
  asPosted,
  InvoiceParts,
  LineIssue,
  postedPartsOf,
  scanLines,
} from '../tools/sgGstF5';
import { sgTwoSidedPackCodes } from '../tools/taxTemplates';
import {
  checkInvoiceNowDocument,
  InvoiceNowAddress,
  InvoiceNowCustomerException,
  InvoiceNowDocument,
  invoiceNowDerivedReason,
  InvoiceNowLack,
  InvoiceNowOutReason,
  INVOICENOW_OUT_REASONS,
} from './readiness';

/* ------------------------------------------------------------------ */
/* Small readers, as slice 1 had them                                  */
/* ------------------------------------------------------------------ */

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** An address's postal fields, as slice 1 checks them. */
export const invoiceNowPostal = (
  a: AddressOut | null
): InvoiceNowAddress | null =>
  a
    ? {
        addressLine1: str(a.addressLine1),
        postalCode: str(a.postalCode),
        country: str(a.country),
      }
    : null;

/**
 * A posted document's legal identity from its stored snapshot, by in2a's
 * parser: none stored is null (posted before in2a); one stored that the
 * parser can't read records no identity, which only a correction mends,
 * since the owner's confirmation takes documents with no snapshot only.
 */
function storedIdentity(snapshot: unknown): LegalIdentity | null {
  if (snapshot === null || snapshot === undefined || snapshot === '')
    return null;
  return (
    parseLegalIdentity(snapshot) ?? {
      legalRegistrationNumber: null,
      isIndividual: false,
    }
  );
}

/** The units' UN/ECE codes by name, as they are now (UOM.uneceCode). */
export async function invoiceNowUnitCodes(
  fyo: Fyo
): Promise<Map<string, string | null>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.UOM, {
    fields: ['name', 'uneceCode'],
  })) as { name: string; uneceCode?: unknown }[];
  return new Map(rows.map((r) => [r.name, str(r.uneceCode)]));
}

/** The company's Peppol ID as stored now (in2a's set_company_peppol_id). */
export async function invoiceNowCompanyPeppolId(
  fyo: Fyo
): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    parent: 'AccountingSettings',
    fieldname: 'peppolId',
  });
  return str(values[0]?.value);
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface InvoiceNowRef {
  schemaName: string;
  name: string;
}

/**
 * What every document of a load shares, read once: the company's identity
 * and its address as documents print it now (readiness's fallback), and
 * the units' codes. check_invoicenow_readiness passes its own reads.
 */
export interface InvoiceNowContext {
  identity: {
    gstRegistrationNumber: string | null;
    uen: string | null;
    peppolId: string | null;
  };
  company: ContactOut;
  units: Map<string, string | null>;
}

/** The shared reads, for a caller that has none of its own. */
export async function invoiceNowContextOf(
  fyo: Fyo
): Promise<InvoiceNowContext> {
  const ids = await sgIdentifiers(fyo);
  return {
    identity: {
      gstRegistrationNumber: ids?.gstRegistrationNumber ?? null,
      uen: ids?.uen ?? null,
      peppolId: await invoiceNowCompanyPeppolId(fyo),
    },
    company: await companyContact(fyo),
    units: await invoiceNowUnitCodes(fyo),
  };
}

export type InvoiceNowRefusalCode =
  | 'INVOICENOW_PURCHASE'
  | 'INVOICENOW_FOREIGN_CURRENCY'
  | 'INVOICENOW_TILL_SALE'
  | 'INVOICENOW_LOYALTY'
  | 'INVOICENOW_OLD_DISCOUNT'
  | 'INVOICENOW_CUSTOMER_ACCOUNTING'
  | 'INVOICENOW_RATE_MISMATCH'
  | 'INVOICENOW_OUT_OF_SCOPE'
  | 'INVOICENOW_UNCODED'
  | 'INVOICENOW_LACKS';

/** Why no file is made from a document: a code, English words, its lacks. */
export interface InvoiceNowRefusal {
  code: InvoiceNowRefusalCode;
  text: string;
  /** INVOICENOW_LACKS only: slice 1's lacks in strict mode. */
  lacks?: InvoiceNowLack[];
}

/** One posted line, as the mapper takes it. */
export interface InvoiceNowFileLine {
  /** 1-based, the row's index. */
  line: number;
  item: string | null;
  description: string | null;
  /** As posted: a return's is negative. */
  quantity: number | null;
  /** Its unit; a line with none is in "Unit", the line's default. */
  unit: string;
  /** Its tax template's name, which is its IRAS code; null: none. */
  code: string | null;
  /** Its unit price as posted, in the document's currency; null: none. */
  rate: string | null;
  /**
   * The F5's own line scan (sgGstF5.ts scanLines): the base its GST was
   * computed on, excluding GST, less its share of every discount (#122),
   * in company currency, signed as posted and not rounded.
   */
  base: Units;
  /** The same scan's GST on the side's GST account, not rounded. */
  gst: Units;
}

/** (b) The mapper's input: plain data, read from the posted document. */
export interface InvoiceNowFileInput {
  schemaName: string;
  name: string;
  /** BT-SG-003, set on posting (in2a); null: none. */
  documentUuid: string | null;
  /** YYYY-MM-DD, as the F5 dates it. */
  date: string;
  dueDate: string | null;
  type: 'invoice' | 'credit-note';
  /** The document's currency (the company's when it names none). */
  currency: string;
  /** A credit note: the original's posted number and date. */
  original: { name: string; date: string | null } | null;
  /** A credit note's reason: as signed, else worded (L5); null otherwise. */
  returnReason: string | null;
  reasonSource: 'signed' | 'derived' | null;
  /** The company's address snapshot (#50), its postal fields; null: none. */
  companyAddress: InvoiceNowAddress | null;
  /** The party's address snapshot (#50), its postal fields; null: none. */
  partyAddress: InvoiceNowAddress | null;
  /** The legal-identity snapshot (in2a), as stored; null: none. */
  legalIdentity: LegalIdentity | null;
  /**
   * IBT-048, a sale only: the customer's GST registration number as signed
   * at posting (task gstn, parseSnapshotGstNumber on the stored snapshot);
   * null when the snapshot has none. Never Party.taxId (L15/L16).
   */
  partyGstRegistrationNumber: string | null;
  /** The posted party link (its name). */
  party: string | null;
  /**
   * The check's own (InvoiceNowDocument.customerException): a till sale,
   * whose customer details IRAS doesn't ask for; null otherwise. Issue 120
   * (the L20 verifier's S4-D3c): for the mapper's customer-accounting
   * refusal, which names the owner's page only where the check would
   * (readiness.ts invoiceNowOwnerConfirmsLegalId). Never in the bytes.
   */
  customerException: InvoiceNowCustomerException | null;
  lines: InvoiceNowFileLine[];
  /** The F5's own per-document parts (postedPartsOf), unchanged. */
  parts: InvoiceParts & { lineIssues: LineIssue[] };
  /** Why no file is made from it; [] when it can be mapped. */
  refusals: InvoiceNowRefusal[];
}

export interface InvoiceNowLoaded {
  ref: InvoiceNowRef;
  /** (a) slice 1's input. */
  check: InvoiceNowDocument;
}

export interface InvoiceNowStrictLoaded extends InvoiceNowLoaded {
  /** (b) the mapper's input. */
  file: InvoiceNowFileInput;
}

export interface InvoiceNowLoadOptions {
  /** The mapper's mode: no live value where a posted snapshot is missing. */
  strict: boolean;
  /** The shared reads, when the caller has them; else read here. */
  context?: InvoiceNowContext;
}

/* ------------------------------------------------------------------ */
/* Refusals                                                            */
/* ------------------------------------------------------------------ */

/** An out-of-scope document's words: slice 1's reasons [S15 7.3]; A5. */
const outOfScopeText = (name: string, reasons: InvoiceNowOutReason[]) =>
  `${name} has no line in InvoiceNow’s scope, so it isn’t InvoiceNow data and no file is made from it. ${INVOICENOW_OUT_REASONS.filter(
    (r) => reasons.includes(r.reason)
  )
    .map((r) => r.text)
    .join(
      ' '
    )} Whether IRAS wants a document with only out-of-scope (OS) lines is a question for an accountant that is still open: provisional.`;

/**
 * #120 (the lead's L16, narrowed 12-13 once gstn signs the number): a
 * customer-accounting document (an SRCA-S line) whose customer GST
 * registration number wasn't signed at posting is refused. IRAS: the
 * supplier "must send to IRAS the tax invoice issued with: Customer GSTN
 * (IBT-048)" [S15 §11.21]. The number comes only from the stored snapshot
 * (InvoiceNowFileInput.partyGstRegistrationNumber), never from Party.taxId
 * or any other live read (the lead's L15/L16): signed at posting, or
 * confirmed by the owner with an older document's UEN (invoiceNowLegacy.ts
 * writes it into the same snapshot key). Such a document was posted before
 * gstn, or (a credit note, which gstn never refuses) for a customer with no
 * number. With no stored identity the owner can still confirm it, on the
 * page that lists the document for its UEN; with one, nothing reaches it
 * and it stays refused, a credit note and a new invoice (which signs the
 * number) its way out, as readiness says (#120 L30). One with the number
 * stored is mapped (mapper.ts).
 * The loader (strict mode) and the mapper both refuse it, in these words.
 */
export const INVOICENOW_CUSTOMER_ACCOUNTING_CODE = 'SRCA-S';

/** A document with an SRCA-S part and no signed customer GST number. */
export const invoiceNowCustomerAccountingUnsigned = (input: {
  parts: Pick<InvoiceParts, 'parts'>;
  partyGstRegistrationNumber: string | null;
}) =>
  !input.partyGstRegistrationNumber &&
  input.parts.parts.some((p) => p.code === INVOICENOW_CUSTOMER_ACCOUNTING_CODE);

/**
 * INVOICENOW_CUSTOMER_ACCOUNTING's words, for the loader and the mapper.
 * `confirmParty`: the document's party when the owner can still confirm
 * the number (the document has no stored identity, so the owner's page
 * lists it for its UEN: readiness's PARTY_LEGAL_ID_NOT_CONFIRMED); null
 * when nothing reaches it.
 */
export const invoiceNowCustomerAccountingText = (
  name: string,
  confirmParty: string | null
) =>
  `${name} is a customer-accounting sale (a line on SRCA-S) posted before Pacioli signed the customer’s GST registration number with it, or for a customer with none then. Its InvoiceNow file must carry that number (IBT-048) [S15 §11.21], and a file never takes it from the customer as it is now, so no file is made from it. ${
    confirmParty !== null
      ? `The owner confirms the number from the original invoice in the same confirmation as the customer’s UEN, on Pacioli’s page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
          confirmParty
        )}, the owner’s sign-in only); an agent can’t. Prepare it again once it is confirmed.`
      : 'A change to the customer now won’t reach it, so it stays refused. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).'
  }`;

/**
 * #120 3b fix round (the verifier's S4 on Percent): a line whose posted GST
 * isn't its code's rate (regional/sg.ts sgGstCodeRate) on its base, so the
 * file's Percent would disagree with its amounts. It can happen: the pack's
 * templates are kept as setup makes them by the agent's tools only
 * (taxTemplates.ts), so an unused one may take another rate in the Tax
 * form or an import, and a company without the pack's templates (made
 * before SG4, or on another chart) may make its own under the codes' names
 * at any rate; the F5 reads a one-row code from the name alone. A template
 * a document uses can't change after (Tax.validate, TAX_TEMPLATE_IN_USE),
 * so the scan reads the rate the document was posted at. Compared to a
 * millionth of the currency: the scan isn't rounded, so a different rate
 * on any base of a cent or more shows.
 */
export interface InvoiceNowRateMismatch {
  line: number;
  code: string;
  /** The code's rate, in percent. */
  rate: number;
  base: Units;
  gst: Units;
}

const RATE_TOLERANCE = WHOLE / 1_000_000n;

/** Each SG-coded line posted at another rate than its code's. */
export function invoiceNowRateMismatches(
  lines: readonly InvoiceNowFileLine[]
): InvoiceNowRateMismatch[] {
  const out: InvoiceNowRateMismatch[] = [];
  for (const l of lines) {
    if (!l.code || !sgGstCodeSide(l.code)) continue;
    const rate = sgGstCodeRate(l.code as SgGstCode);
    const expected = (l.base * BigInt(rate)) / 100n;
    if (abs(l.gst - expected) > RATE_TOLERANCE)
      out.push({ line: l.line, code: l.code, rate, base: l.base, gst: l.gst });
  }
  return out;
}

/** INVOICENOW_RATE_MISMATCH's words, for the loader and the mapper. */
export function invoiceNowRateMismatchText(
  name: string,
  off: readonly InvoiceNowRateMismatch[]
): string {
  const cents = (u: Units) => formatUnits(roundHalfAwayFromZero(abs(u), 2), 2);
  const each = off.map((m) => {
    const posted =
      m.base === 0n
        ? ''
        : ` (${formatUnits(
            roundHalfAwayFromZero((abs(m.gst) * 100n * WHOLE) / abs(m.base), 2),
            0
          )}%)`;
    return `line ${m.line} on ${m.code}, which is ${
      m.rate
    }% GST, posted with GST of ${cents(m.gst)} on ${cents(m.base)}${posted}`;
  });
  return `${name} has ${each.join(
    '; '
  )}. Its file would state the code’s rate beside amounts at another, so no file is made from it. The line’s GST template doesn’t have its code’s rate: ask the accountant how to correct the document.`;
}

/** The refusals the mapper input carries (strict mode). */
function refusalsOf(
  name: string,
  side: SgGstSide,
  check: InvoiceNowDocument,
  parts: InvoiceParts,
  redeemsPoints: boolean,
  lines: readonly InvoiceNowFileLine[],
  partyGstRegistrationNumber: string | null
): InvoiceNowRefusal[] {
  const out: InvoiceNowRefusal[] = [];
  if (side === 'purchase')
    out.push({
      code: 'INVOICENOW_PURCHASE',
      text: `${name} is a purchase. Pacioli prepares InvoiceNow files for sales invoices and credit notes only.`,
    });
  if (check.currency !== 'SGD')
    out.push({
      code: 'INVOICENOW_FOREIGN_CURRENCY',
      text: `${name} is in ${
        check.currency ?? 'no currency'
      }. Pacioli prepares InvoiceNow files for SGD documents only: a document in another currency needs a file that also gives its totals in SGD, as IRAS asks, and Pacioli doesn’t make that kind of file.`,
    });
  if (check.customerException === 'till')
    out.push({
      code: 'INVOICENOW_TILL_SALE',
      text: `${name} is a till sale. IRAS lets point-of-sale sales go as daily totals, so Pacioli doesn’t make a file for it on its own: it could later be counted twice beside a daily total. Pacioli doesn’t make daily-total files either.`,
    });
  if (redeemsPoints || parts.loyalty)
    out.push({
      code: 'INVOICENOW_LOYALTY',
      text: `${name} redeems loyalty points. Whether IRAS wants GST on the price after the points is a question for an accountant that is still open, so Pacioli doesn’t make a file for it.`,
    });
  if (parts.discount)
    out.push({
      code: 'INVOICENOW_OLD_DISCOUNT',
      text: `${name} was posted before Pacioli took discounts off the GST base (#122), with a discount of ${formatUnits(
        abs(parts.discount.amount),
        2
      )} outside it, as the GST F5 names it. Its file would need a document-level allowance with its own tax category, which Pacioli doesn’t write: ask the accountant how to correct it.`,
    });
  const { scope, lacks } = checkInvoiceNowDocument(check);
  if (
    invoiceNowCustomerAccountingUnsigned({ parts, partyGstRegistrationNumber })
  )
    out.push({
      code: 'INVOICENOW_CUSTOMER_ACCOUNTING',
      // Confirmable exactly where the owner's page lists the document.
      text: invoiceNowCustomerAccountingText(
        name,
        lacks.some((l) => l.code === 'PARTY_LEGAL_ID_NOT_CONFIRMED')
          ? check.party.name ?? ''
          : null
      ),
    });
  const off = invoiceNowRateMismatches(lines);
  if (off.length)
    out.push({
      code: 'INVOICENOW_RATE_MISMATCH',
      text: invoiceNowRateMismatchText(name, off),
    });
  if (scope.kind === 'out')
    out.push({
      code: 'INVOICENOW_OUT_OF_SCOPE',
      text: outOfScopeText(name, scope.reasons),
    });
  else if (scope.kind === 'uncoded')
    out.push({
      code: 'INVOICENOW_UNCODED',
      text: `${name} has no line with an IRAS code in InvoiceNow’s scope and a line with no IRAS code (or another template), so its scope can’t be known and no file is made from it. Its lacks say how to code it.`,
    });
  if (lacks.length)
    out.push({
      code: 'INVOICENOW_LACKS',
      text: `${name} lacks data IRAS needs in its file (${[
        ...new Set(lacks.map((l) => l.code)),
      ].join(', ')}). Each lack says what is missing and the way out.`,
      lacks,
    });
  return out;
}

/* ------------------------------------------------------------------ */
/* The loader                                                          */
/* ------------------------------------------------------------------ */

interface StoredRow {
  name: string;
  date: unknown;
  dueDate?: unknown;
  submitted?: unknown;
  cancelled?: unknown;
  exchangeRate?: number | null;
  documentUuid?: unknown;
  partyLegalRegistrationSnapshot?: unknown;
}

const CHUNK = 500;

/** The stored rows of `names`, by name: one query per 500 names. */
async function storedRows(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<Map<string, StoredRow>> {
  const out = new Map<string, StoredRow>();
  const unique = [...new Set(names)];
  for (let i = 0; i < unique.length; i += CHUNK) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'dueDate',
        'submitted',
        'cancelled',
        'exchangeRate',
        'documentUuid',
        'partyLegalRegistrationSnapshot',
      ],
      filters: { name: ['in', unique.slice(i, i + CHUNK)] },
    })) as unknown as StoredRow[];
    for (const r of rows) out.set(r.name, r);
  }
  return out;
}

/** Sales or purchases, by schema; null for any other. */
const sideOf = (schemaName: string): SgGstSide | null =>
  schemaName === ModelNameEnum.SalesInvoice
    ? 'sales'
    : schemaName === ModelNameEnum.PurchaseInvoice
    ? 'purchase'
    : null;

/** As postedPartsOf refuses them, in its words (sgGstF5.ts). */
function refuseUnposted(
  schemaName: string,
  name: string,
  row: StoredRow | undefined
): void {
  if (!sideOf(schemaName))
    throw fieldError(
      'schemaName',
      `${schemaName} has no GST F5 parts: give SalesInvoice or PurchaseInvoice.`
    );
  if (!row || !row.submitted || row.cancelled)
    throw fieldError(
      'name',
      `${schemaName} ${name} ${
        !row ? 'does not exist' : row.cancelled ? 'is cancelled' : 'is a draft'
      }: the GST F5 counts only posted, not-cancelled invoices.`
    );
}

/** A Money as its exact decimal, or null. */
const moneyText = (m: Money | undefined | null): string | null => {
  if (!m) return null;
  const units = parseUnits(m.toString());
  return units === null ? null : formatUnits(units, 2);
};

async function loadOne(
  fyo: Fyo,
  ref: InvoiceNowRef,
  row: StoredRow,
  context: InvoiceNowContext,
  strict: boolean,
  packTwoSided: ReadonlySet<string> | null
): Promise<InvoiceNowLoaded | InvoiceNowStrictLoaded> {
  const { schemaName, name } = ref;
  const side = sideOf(schemaName) as SgGstSide;
  const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
  const fixed = keepsIssuedAddresses(doc);
  const partyName = str(doc.party);
  let current: ContactOut | null = null;
  let partyGst: string | null = null;
  if (partyName && (await fyo.db.exists(ModelNameEnum.Party, partyName))) {
    // Strict: never the party's address now (3b plan §5.3).
    if (!strict) current = await partyContact(fyo, partyName);
    partyGst = str(await fyo.getValue(ModelNameEnum.Party, partyName, 'taxId'));
  }
  const isReturn = Boolean(str(doc.returnAgainst));
  const customerException: InvoiceNowCustomerException | null =
    side === 'sales' && str(doc.tillSession) ? 'till' : null;
  // Strict: the snapshot only; a document posted without one has none,
  // fixed. Readiness: the snapshot, else the address now (printedAddress).
  const companyAddress = invoiceNowPostal(
    printedAddress(doc, 'company', strict ? null : context.company).address
  );
  const partyAddress = invoiceNowPostal(
    printedAddress(doc, 'party', strict ? null : current).address
  );
  const legalIdentity = storedIdentity(
    row.partyLegalRegistrationSnapshot ?? null
  );
  // task gstn: IBT-048 as signed, a sale only; never Party.taxId.
  const partyGstRegistrationNumber =
    side === 'sales'
      ? parseSnapshotGstNumber(row.partyLegalRegistrationSnapshot ?? null)
      : null;
  const documentUuid = str(row.documentUuid);
  const items = (doc.items ?? []) as Doc[];
  const unitOf = (item: Doc) => str(item.unit) ?? 'Unit';
  const check: InvoiceNowDocument = {
    side,
    isReturn,
    draft: !doc.submitted,
    currency: str(doc.currency) ?? companyCurrency(fyo),
    exchangeRate:
      doc.exchangeRate === undefined || doc.exchangeRate === null
        ? null
        : Number(doc.exchangeRate),
    documentUuid,
    company: {
      ...context.identity,
      address: companyAddress,
      addressFixed: strict || fixed,
      ...(strict ? { addressAsPosted: true as const } : {}),
    },
    party: {
      name: partyName,
      address: partyAddress,
      addressFixed: strict || fixed,
      ...(strict ? { addressAsPosted: true as const } : {}),
      gstRegistrationNumber: partyGst,
      legalIdentity,
    },
    lines: items.map((item, i) => {
      const unit = unitOf(item);
      return {
        line: i + 1,
        item: str(item.item),
        description: str(item.description),
        code: str(item.tax),
        price: (item.rate as Money | undefined)?.float ?? null,
        quantity:
          item.quantity === undefined || item.quantity === null
            ? null
            : Number(item.quantity),
        unit,
        unitCode: context.units.get(unit) ?? null,
      };
    }),
    customerException,
  };
  if (!strict) return { ref, check };

  // Strict: the F5's own parts and line scan, as it counts this document.
  const parts = await postedPartsOf(fyo, schemaName, name);
  const scanned = await scanLines(
    await asPosted(doc),
    side,
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT,
    row.exchangeRate || 1,
    packTwoSided ?? new Set<string>()
  );
  const returnAgainst = str(doc.returnAgainst);
  let original: InvoiceNowFileInput['original'] = null;
  if (returnAgainst) {
    const [o] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date'],
      filters: { name: returnAgainst },
    })) as { name: string; date: unknown }[];
    original = {
      name: returnAgainst,
      date: o ? calendarDateString(o.date) ?? null : null,
    };
  }
  // L5: a credit note without a reason gets one worded from its signed
  // returnAgainst, marked derived so 3b-6 records it.
  const signedReason =
    typeof doc.returnReason === 'string' && doc.returnReason.trim()
      ? doc.returnReason
      : null;
  const reason: Pick<InvoiceNowFileInput, 'returnReason' | 'reasonSource'> =
    !isReturn || !returnAgainst
      ? { returnReason: null, reasonSource: null }
      : signedReason
      ? { returnReason: signedReason, reasonSource: 'signed' }
      : {
          returnReason: invoiceNowDerivedReason(returnAgainst),
          reasonSource: 'derived',
        };
  const redeemsPoints =
    side === 'sales' &&
    Boolean(doc.redeemLoyaltyPoints) &&
    Number(doc.loyaltyPoints ?? 0) > 0;
  const lines: InvoiceNowFileLine[] = items.map((item, i) => ({
    line: i + 1,
    item: str(item.item),
    description: str(item.description),
    quantity: check.lines[i].quantity,
    unit: unitOf(item),
    code: str(item.tax),
    rate: moneyText(item.rate as Money | undefined),
    base: scanned[i].base,
    gst: scanned[i].gst,
  }));
  const file: InvoiceNowFileInput = {
    schemaName,
    name,
    documentUuid,
    date: calendarDateString(row.date) ?? '',
    dueDate: row.dueDate ? calendarDateString(row.dueDate) ?? null : null,
    type: isReturn ? 'credit-note' : 'invoice',
    currency: check.currency ?? companyCurrency(fyo),
    original,
    ...reason,
    companyAddress,
    partyAddress,
    legalIdentity,
    partyGstRegistrationNumber,
    party: partyName,
    customerException,
    lines,
    parts,
    refusals: refusalsOf(
      name,
      side,
      check,
      parts,
      redeemsPoints,
      lines,
      partyGstRegistrationNumber
    ),
  };
  return { ref, check, file };
}

/**
 * Each document of `refs`, in order, loaded once (see the module's
 * comment). Throws, as postedPartsOf does, on a draft, a cancelled
 * document, one not found or another schema.
 */
export async function invoiceNowDocumentsOf(
  fyo: Fyo,
  refs: readonly InvoiceNowRef[],
  opts: InvoiceNowLoadOptions & { strict: true }
): Promise<InvoiceNowStrictLoaded[]>;
export async function invoiceNowDocumentsOf(
  fyo: Fyo,
  refs: readonly InvoiceNowRef[],
  opts: InvoiceNowLoadOptions
): Promise<InvoiceNowLoaded[]>;
export async function invoiceNowDocumentsOf(
  fyo: Fyo,
  refs: readonly InvoiceNowRef[],
  opts: InvoiceNowLoadOptions
): Promise<InvoiceNowLoaded[]> {
  for (const r of refs)
    if (!sideOf(r.schemaName)) refuseUnposted(r.schemaName, r.name, undefined);
  const rows = new Map<string, Map<string, StoredRow>>();
  for (const schemaName of [...new Set(refs.map((r) => r.schemaName))].sort())
    rows.set(
      schemaName,
      await storedRows(
        fyo,
        schemaName,
        refs.filter((r) => r.schemaName === schemaName).map((r) => r.name)
      )
    );
  const rowOf = (r: InvoiceNowRef) => rows.get(r.schemaName)?.get(r.name);
  for (const r of refs) refuseUnposted(r.schemaName, r.name, rowOf(r));
  if (!refs.length) return [];
  const context = opts.context ?? (await invoiceNowContextOf(fyo));
  const packTwoSided = opts.strict ? await sgTwoSidedPackCodes(fyo) : null;
  const out: InvoiceNowLoaded[] = [];
  for (const ref of refs)
    out.push(
      await loadOne(
        fyo,
        ref,
        rowOf(ref) as StoredRow,
        context,
        opts.strict,
        packTwoSided
      )
    );
  return out;
}

/** One document, as invoiceNowDocumentsOf loads it. */
export async function invoiceNowDocumentOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  opts: InvoiceNowLoadOptions & { strict: true }
): Promise<InvoiceNowStrictLoaded>;
export async function invoiceNowDocumentOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  opts: InvoiceNowLoadOptions
): Promise<InvoiceNowLoaded>;
export async function invoiceNowDocumentOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  opts: InvoiceNowLoadOptions
): Promise<InvoiceNowLoaded> {
  const [loaded] = await invoiceNowDocumentsOf(
    fyo,
    [{ schemaName, name }],
    opts
  );
  return loaded;
}
