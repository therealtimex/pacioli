/**
 * Issue 120, InvoiceNow slice 1: `check_invoicenow_readiness`, whether a
 * GST-registered Singapore company's posted invoices and purchases for a
 * period have the data IRAS's InvoiceNow requires. Read-only: nothing is
 * written, no approval, no audit record. It builds no file and sends
 * nothing anywhere.
 *
 * The rule is the shared, pure check (agent-tools/sgInvoiceNow/readiness.ts:
 * the scope by code [S15 7.1 to 7.4] and the lacks). #120 InvoiceNow 3b-1:
 * each document is loaded for it by the loader the InvoiceNow file builder
 * shares (agent-tools/sgInvoiceNow/document.ts, in its readiness mode),
 * so the two read the same data:
 * - The documents: sales and purchase invoices, credit and debit notes,
 *   dated in the period (by document date, as the F5). Drafts and
 *   cancelled ones are counted aside and never checked.
 * - The company's GST registration number and UEN as stored now (SG5's
 *   settings). Its address as documents print it now (set_company_contact)
 *   for the company's own lacks; a document posted with an address
 *   snapshot that lacks part of it (#50: a posted invoice keeps the
 *   addresses it was posted with) lists that part itself, as fixed.
 * - The party's address as the tax invoice prints it (printModel's
 *   printedAddress: the posted snapshot, else the party's address now);
 *   its GST registration number (Party.taxId) live, so
 *   set_party_gst_registration_number clears that lack at once.
 * - Till sales: a sales invoice or return with a `tillSession` (the till
 *   sets it, with `isPOS`, on every sale and return it records). IRAS
 *   doesn't ask for the customer's details on point-of-sale sales [S15 9.7
 *   fn 11], so the party's lacks are skipped, provisionally (slice 4), and
 *   the answer says why. Sweep-3a2 (the lead, 12-13): every other sale is
 *   checked, a small one too. IRAS exempts a sale only where a simplified
 *   tax invoice is issued [9.7 fn 11], and data from a regular tax invoice
 *   goes per transaction [7.12]; print_document's default is the full Tax
 *   Invoice, and Pacioli doesn't record which paper was issued.
 * - In1c, in2a's stored data (docs/invoicenow-stored-data.md): the party's
 *   legal identity and the document UUID as stored on the document's row
 *   (the snapshot parsed by in2a's parseLegalIdentity, never today's
 *   party, and never a cached copy; the loader reads the period's stored
 *   rows once per side); the company's Peppol ID as stored
 *   now; each line's unit (none: "Unit", the line's default) and that
 *   unit's UN/ECE code as it is now, so set_company_peppol_id and
 *   set_unit_unece_code clear their lacks at once.
 * - #120 L20, what the file's preparation refuses, read here for the check
 *   (the loader reads them in its strict mode only) on each document not
 *   out of scope: the customer's GST registration number as stored (signed
 *   at posting, or confirmed by the owner with an older UEN), a sale's (parseSnapshotGstNumber on the stored snapshot, as
 *   the loader reads it), and each line's GST as posted (the F5's line
 *   scan, scanLines, as the loader runs it), for the file's own rate rule
 *   (invoiceNowRateMismatches). The company's Peppol ID's form is the
 *   check's, from the ID already read.
 * - #120 L23, InvoiceNow's date floor (readiness.ts INVOICENOW_FROM, 1 Nov
 *   2025): a period is read from it, each document by its own date. One
 *   ending before it is refused (INVOICENOW_PERIOD_BEFORE_START, nothing
 *   read); one starting before it is read from the floor, and the answer
 *   says so (`readFrom`, `readFromText`); one starting on or after it is
 *   read as before. So the GST F5 page's InvoiceNow section, which passes
 *   the return's own period, lists and counts what the owner's page to
 *   confirm an older UEN lists, and the words naming that page are only
 *   ever given for documents it lists.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { parseSnapshotGstNumber } from 'models/baseModels/Invoice/invoiceNow';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SgGstSide,
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
} from 'regional/sg';
import { AgentToolError, fieldError } from '../errors';
import { sgIdentifiers } from '../sgIdentifiers';
import {
  invoiceNowCompanyPeppolId,
  invoiceNowDocumentsOf,
  InvoiceNowFileLine,
  invoiceNowPostal,
  invoiceNowRateMismatches,
  invoiceNowUnitCodes,
} from '../sgInvoiceNow/document';
import {
  checkInvoiceNowDocument,
  invoiceNowCompanyLacks,
  invoiceNowCounted,
  InvoiceNowDocument,
  InvoiceNowLack,
  InvoiceNowOutReason,
  invoiceNowScope,
  INVOICENOW_IN_SCOPE,
  INVOICENOW_NOT_YET,
  INVOICENOW_OUT_OF_SCOPE,
  INVOICENOW_OUT_REASONS,
  INVOICENOW_SCOPE_SOURCE,
  invoiceNowPeriod,
  invoiceNowPeriodBeforeText,
  invoiceNowReadFromText,
} from '../sgInvoiceNow/readiness';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { companyContact } from './contacts';
import { asPosted, GST_F5_INVOICENOW, scanLines } from './sgGstF5';
import { sgTwoSidedPackCodes } from './taxTemplates';

const NAME = 'check_invoicenow_readiness';
const DEFAULT_LIMIT = 50;

export const INVOICENOW_READINESS_NOTE =
  'Pacioli only checks the data here: it builds no InvoiceNow file and sends nothing to IRAS or to an Access Point.';

/** Why the customer's details are skipped, for the agent [S15 9.7]. */
export const INVOICENOW_CUSTOMER_EXCEPTION_WHY =
  "IRAS doesn't ask for the customer's name, address or UEN on point-of-sale sales [S15 9.7, footnote 11], so the customer's details aren't checked on till sales, provisionally. They are checked on every other sale, however small: IRAS exempts a sale only where a simplified tax invoice is issued [S15 9.7, footnote 11] and wants a regular tax invoice's data per transaction [S15 7.12], and Pacioli doesn't record which paper was issued. IRAS lets point-of-sale sales be sent as totals instead; Pacioli doesn't make files of such totals, and doesn't check whether its till meets IRAS's three point-of-sale indicators [S15 7.10].";

const input = s.object({
  from: s.date('The period’s first day (by document date, as the GST F5).'),
  to: s.date('The period’s last day, inclusive.'),
  limit: s.optional(
    s.int({
      min: 1,
      max: 500,
      description: `How many documents with lacks to list. Default ${DEFAULT_LIMIT}.`,
    })
  ),
});
type Args = InferShape<typeof input.shape>;

function refuse(reason: string, message: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field: 'from',
    reason,
  });
}

const SIDES: [SgGstSide, string][] = [
  ['sales', ModelNameEnum.SalesInvoice],
  ['purchase', ModelNameEnum.PurchaseInvoice],
];

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** The document's title, as its print names it. */
function typeOf(side: SgGstSide, isReturn: boolean): string {
  if (side === 'sales') return isReturn ? 'Credit Note' : 'Sales Invoice';
  return isReturn ? 'Debit Note' : 'Purchase Invoice';
}

interface Row {
  name: string;
  date: string;
  party: string | null;
  submitted: boolean;
  cancelled: boolean;
  /** L20: as the loader's stored row reads them. */
  exchangeRate: number | null;
  snapshot: unknown;
}

/** The side's documents dated in the period, by date then name. */
async function rowsOf(
  fyo: Fyo,
  schemaName: string,
  from: string,
  to: string
): Promise<Row[]> {
  return (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'submitted',
        'cancelled',
        'exchangeRate',
        'partyLegalRegistrationSnapshot',
      ],
    })) as {
      name: string;
      date: unknown;
      party?: string | null;
      submitted: unknown;
      cancelled: unknown;
      exchangeRate?: number | null;
      partyLegalRegistrationSnapshot?: unknown;
    }[]
  )
    .map((r) => ({
      name: r.name,
      date: calendarDateString(r.date) ?? '',
      party: str(r.party),
      submitted: Boolean(r.submitted),
      cancelled: Boolean(r.cancelled),
      exchangeRate: r.exchangeRate ?? null,
      snapshot: r.partyLegalRegistrationSnapshot ?? null,
    }))
    .filter((r) => r.date >= from && r.date <= to)
    .sort((a, b) =>
      a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
    );
}

/**
 * L20: the check's input with what the file's loader reads in its strict
 * mode only, read the same way: a sale's customer GST registration number
 * as stored, signed or confirmed by the owner (never Party.taxId), and the lines posted at a rate other than
 * their code's, by the file's own rule on the F5's line scan.
 */
async function withPostedReads(
  fyo: Fyo,
  side: SgGstSide,
  schemaName: string,
  row: Row,
  check: InvoiceNowDocument,
  packTwoSided: ReadonlySet<string>
): Promise<InvoiceNowDocument> {
  // The loader has just read it: the document cache answers.
  const doc = (await fyo.doc.getDoc(schemaName, row.name)) as Invoice;
  const scanned = await scanLines(
    asPosted(doc),
    side,
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT,
    row.exchangeRate || 1,
    packTwoSided
  );
  // The rule reads each line's number, code, base and GST; the rest is the
  // check's own reading of the line, the unit price unread (null).
  const lines: InvoiceNowFileLine[] = check.lines.map((l, i) => ({
    line: l.line,
    item: l.item,
    description: l.description,
    quantity: l.quantity,
    unit: l.unit ?? 'Unit',
    code: l.code,
    rate: null,
    base: scanned[i].base,
    gst: scanned[i].gst,
  }));
  return {
    ...check,
    party: {
      ...check.party,
      ...(side === 'sales'
        ? { signedGstRegistrationNumber: parseSnapshotGstNumber(row.snapshot) }
        : {}),
    },
    rateMismatches: invoiceNowRateMismatches(lines),
  };
}

interface Listed {
  schemaName: string;
  type: string;
  name: string;
  date: string;
  party: string | null;
  scope: 'in' | 'uncoded';
  lacks: InvoiceNowLack[];
}

/** The readiness answer for `args`. */
export async function invoiceNowReadinessOf(ctx: ToolContext, args: Args) {
  const { fyo } = ctx;
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    throw refuse(
      'INVOICENOW_NOT_SINGAPORE',
      `InvoiceNow is Singapore's, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't check it. Nothing was read.`
    );
  }
  const ids = await sgIdentifiers(fyo);
  // As SG4's invoice check reads it: a number is stored, once trimmed.
  if (!ids?.gstRegistrationNumber)
    throw refuse(
      'INVOICENOW_NO_GST_NUMBER',
      "InvoiceNow is for GST-registered businesses, and this company has no GST registration number in Settings, so Pacioli doesn't check its invoices for it. Nothing was read. If the company is registered, the owner adds its GST registration number in Settings; then ask again."
    );
  if (args.from > args.to)
    throw fieldError('to', `${args.to} is before from ${args.from}`);
  // L23: read from InvoiceNow's floor; a period ending before it, refused.
  const span = invoiceNowPeriod(args.from, args.to);
  if (!span)
    throw refuse(
      'INVOICENOW_PERIOD_BEFORE_START',
      invoiceNowPeriodBeforeText(args.from, args.to, 'Nothing was read.')
    );
  const limit = args.limit ?? DEFAULT_LIMIT;
  const identity = {
    gstRegistrationNumber: ids.gstRegistrationNumber,
    uen: ids.uen,
    peppolId: await invoiceNowCompanyPeppolId(fyo),
  };
  const company = await companyContact(fyo);
  const units = await invoiceNowUnitCodes(fyo);
  const packTwoSided = await sgTwoSidedPackCodes(fyo);

  // The company as it stands now: its lacks are said once, not per document.
  const companyLacks = invoiceNowCompanyLacks({
    ...identity,
    address: invoiceNowPostal(company.address),
    addressFixed: false,
  });

  const notCounted = { drafts: 0, cancelled: 0 };
  const byReason = new Map<InvoiceNowOutReason, number>();
  let outOfScope = 0;
  let inScope = 0;
  let ready = 0;
  let withLacks = 0;
  let waitingOnCompany = 0;
  let uncoded = 0;
  const exceptions = { till: 0 };
  const listed: Listed[] = [];

  for (const [side, schemaName] of SIDES) {
    const counted: Row[] = [];
    for (const row of await rowsOf(fyo, schemaName, span.readFrom, args.to)) {
      const status = invoiceNowCounted(row);
      if (status === 'draft') {
        notCounted.drafts++;
        continue;
      }
      if (status === 'cancelled') {
        notCounted.cancelled++;
        continue;
      }
      counted.push(row);
    }
    // 3b-1: the shared loader, in readiness mode, with this answer's reads.
    const loaded = await invoiceNowDocumentsOf(
      fyo,
      counted.map((row) => ({ schemaName, name: row.name })),
      { strict: false, context: { identity, company, units } }
    );
    for (const [i, row] of counted.entries()) {
      const read = loaded[i].check;
      // L20: an out-of-scope document lacks nothing, so its lines aren't
      // scanned.
      const data =
        invoiceNowScope(
          side,
          read.lines.map((l) => l.code)
        ).kind === 'out'
          ? read
          : await withPostedReads(
              fyo,
              side,
              schemaName,
              row,
              read,
              packTwoSided
            );
      const { scope, lacks } = checkInvoiceNowDocument(data);
      if (scope.kind === 'out') {
        outOfScope++;
        for (const r of scope.reasons)
          byReason.set(r, (byReason.get(r) ?? 0) + 1);
        continue;
      }
      if (data.customerException) exceptions[data.customerException]++;
      // The company's own lacks are in companyLacks; a document keeps only
      // what its own posted address snapshot lacks (fixed).
      const own = lacks.filter((l) => l.level !== 'company' || l.fixed);
      // Sweep-3a2 (the slice 1 verifier's S4-1): it waits on the company
      // only for a lack of the company as it stands that it needs, the
      // check's company lacks not fixed: the UEN and (in1c) the Peppol ID,
      // which every in-scope document needs, and the address only on a
      // document posted without keeping the company's.
      const waits = lacks.some((l) => l.level === 'company' && !l.fixed);
      if (scope.kind === 'uncoded') uncoded++;
      else {
        inScope++;
        if (own.length) withLacks++;
        else if (waits) waitingOnCompany++;
        else ready++;
      }
      if (own.length || scope.kind === 'uncoded')
        listed.push({
          schemaName,
          type: typeOf(side, data.isReturn),
          name: row.name,
          date: row.date,
          party: row.party,
          scope: scope.kind,
          lacks: own,
        });
    }
  }
  listed.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.schemaName !== b.schemaName
      ? a.schemaName < b.schemaName
        ? -1
        : 1
      : a.name < b.name
      ? -1
      : 1
  );

  return {
    period: { from: args.from, to: args.to },
    ...(span.clamped
      ? {
          readFrom: span.readFrom,
          readFromText: invoiceNowReadFromText(args.from),
        }
      : {}),
    ready: !companyLacks.length && !withLacks && !uncoded,
    counts: {
      documents: inScope + uncoded + outOfScope,
      inScope,
      ready,
      withLacks,
      waitingOnCompany,
      uncoded,
      outOfScope,
      outOfScopeByReason: INVOICENOW_OUT_REASONS.filter((r) =>
        byReason.has(r.reason)
      ).map((r) => ({
        reason: r.reason,
        codes: Object.entries({
          ...INVOICENOW_OUT_OF_SCOPE.sales,
          ...INVOICENOW_OUT_OF_SCOPE.purchase,
        })
          .filter(([, why]) => why === r.reason)
          .map(([code]) => code),
        documents: byReason.get(r.reason)!,
        text: r.text,
      })),
      notCounted,
    },
    companyLacks,
    documents: listed.slice(0, limit),
    documentsListed: Math.min(listed.length, limit),
    documentsToList: listed.length,
    customerDetailsNotChecked: {
      till: exceptions.till,
      why: INVOICENOW_CUSTOMER_EXCEPTION_WHY,
    },
    notYetInPacioli: INVOICENOW_NOT_YET,
    scope: {
      sales: INVOICENOW_IN_SCOPE.sales,
      purchases: INVOICENOW_IN_SCOPE.purchase,
      outOfScope: INVOICENOW_OUT_REASONS,
      source: INVOICENOW_SCOPE_SOURCE,
    },
    invoiceNow: GST_F5_INVOICENOW,
    note: INVOICENOW_READINESS_NOTE,
  };
}

export const checkInvoiceNowReadinessTool: ReadTool = {
  name: NAME,
  kind: 'read',
  description:
    'Singapore (issue 120): whether a GST-registered company’s posted invoices and purchases dated from..to (inclusive) have the data IRAS’s InvoiceNow requires, read-only. It checks the data only: it sends nothing to IRAS or an Access Point and builds no file. Scope, from IRAS’s e-Tax Guide on the GST InvoiceNow Requirement (3rd ed., 7 Dec 2026, 7.1 to 7.4): submitted, not-cancelled sales and purchase invoices and their credit and debit notes dated in the period (drafts and cancelled ones counted aside in counts.notCounted), and never one dated before 1 November 2025, the earliest date the requirement applies to any business (5.5(a)): a period starting before it is read from 2025-11-01; in scope by a line’s IRAS code, sales SR, SRLVG, SRCA-S, ZR, ES33, ESN33 and purchases TX, TXCA, ZP, a document with one in-scope line in scope whole (7.4); out of scope OS, reverse charge (SRRC, TXRC-TS), EP, OP, NR, BL and ME (import permits, provisionally until the accountant confirms it); a document with no in-scope line and a line with no code or another template is "uncoded" (its scope can’t be known). Lacks (IRAS rejects data missing a mandatory element), each {code, level, text (English, with the way out), lines, fixed}: company COMPANY_NO_UEN, COMPANY_NO_PEPPOL_ID (set_company_peppol_id, the ID the company’s Access Point registers: IMDA’s 0195:SGUEN<UEN> for a business with a UEN), COMPANY_PEPPOL_ID_FORM (one set but not in IMDA’s form, the scheme 0195: then SGUEN, SGUXN or SGGST and the number: the rule check_invoicenow_readiness shares with prepare_invoicenow_files, its shape only, not whether the number is the company’s UEN; set it again with set_company_peppol_id) and COMPANY_NO_ADDRESS / _ADDRESS_LINE / _POSTAL_CODE / _COUNTRY; party (the customer on a sale, the supplier on a purchase) PARTY_NO_NAME, PARTY_NO_ADDRESS / _ADDRESS_LINE / _POSTAL_CODE / _COUNTRY (the address the document was posted with, else the party’s now; fixed: posted with it, so a correction is the way out), SUPPLIER_NO_GST_NUMBER on purchases (set_party_gst_registration_number clears it at once); CUSTOMER_GST_NUMBER_NOT_SIGNED on a customer-accounting sale or credit note (a line on SRCA-S) without the customer’s GST registration number stored with it (signed at posting, or confirmed by the owner), which IRAS needs (IBT-048, 11.21): fixed, a change to the customer now won’t reach it; on a document also flagged PARTY_LEGAL_ID_NOT_CONFIRMED, the owner confirms the number with its UEN on the same page, /invoicenow/confirm?party=<party>, not an agent; otherwise it stays refused and prepare_invoicenow_files makes no file for it; its way out is a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused (for a credit note, ask the accountant how; an ordinary sale posted without the number gets its file without it); the party’s UEN from the document’s stored legal identity, never the party now (an individual lacks nothing: a customer files NA, 9.7, and its address isn’t asked for either; a sole proprietor supplier with no UEN gives its GST registration number, 11.19, which SUPPLIER_NO_GST_NUMBER checks): PARTY_NO_LEGAL_ID (posted with neither a number nor the individual mark; fixed: a correction), PARTY_LEGAL_ID_NOT_CONFIRMED (posted before Pacioli kept it: only the owner’s one-time confirmation of the original invoice’s identity clears it, on the owner’s page /invoicenow/confirm?party=<party> or with the owner’s key, not an agent, and it needs no correction); DOCUMENT_NO_EXCHANGE_RATE (a currency other than SGD); DOCUMENT_NO_UUID (a posted document without its UUID: a fault to report; fixed); LINE_NO_GST_CODE, LINE_NOT_SG_GST_CODE, LINE_NO_ITEM_NAME, LINE_NEGATIVE_ON_INVOICE, LINE_NO_UNIT_CODE (the line’s unit, Unit when none, has no UN/ECE code: set_unit_unece_code clears it at once), LINE_RATE_MISMATCH (lines posted with GST at a rate other than their code’s, by the file’s own rule: fixed, a correction, the accountant saying which template). The party’s lacks are skipped on till sales, as IRAS allows for point-of-sale sales (9.7), provisionally; every other sale is checked, however small (a simplified tax invoice is exempt only where one is issued, 9.7 footnote 11, and Pacioli doesn’t record whether one was). A credit note without a reason is not a lack. Answer: period {from, to} (as asked); readFrom and readFromText, only for a period starting before 1 November 2025 (readFrom 2025-11-01; readFromText says why, and that its earlier documents are left out: tell the owner); ready (no company lacks, none with lacks, none uncoded); counts {documents, inScope, ready, withLacks (its own lacks), waitingOnCompany (none of its own, but the company lacks something this document needs: the UEN or the Peppol ID, or the address on a document that didn’t keep the company’s when posted), uncoded, outOfScope, outOfScopeByReason [{reason, codes, documents, text}] (a document with two reasons counts under each), notCounted {drafts, cancelled}}; companyLacks (the company as it stands now: said once, not per document); documents (with lacks of their own, or uncoded; by date; at most limit, default 50) [{schemaName, type, name, date, party, scope (in or uncoded), lacks}], documentsListed, documentsToList; customerDetailsNotChecked {till, why}; notYetInPacioli [{code, text}] (what Pacioli can’t hold yet, so nothing the owner can fix: a supplier’s Peppol ID, for a purchase received through Peppol); scope; invoiceNow (when the company must comply: tell the owner Pacioli doesn’t send invoice data); note. Refused (BUSINESS_RULE_VIOLATION, details.reason): a company outside Singapore (INVOICENOW_NOT_SINGAPORE), one with no GST registration number in Settings (INVOICENOW_NO_GST_NUMBER), a period ending before 1 November 2025 (INVOICENOW_PERIOD_BEFORE_START: none of its documents is InvoiceNow data); to before from is VALIDATION_ERROR.',
  input,
  run: (ctx, args: Args) => invoiceNowReadinessOf(ctx, args),
};
