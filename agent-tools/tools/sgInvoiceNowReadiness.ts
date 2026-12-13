/**
 * Issue 120, InvoiceNow slice 1: `check_invoicenow_readiness`, whether a
 * GST-registered Singapore company's posted invoices and purchases for a
 * period have the data IRAS's InvoiceNow requires. Read-only: nothing is
 * written, no approval, no audit record. It builds no file and sends
 * nothing anywhere.
 *
 * The rule is the shared, pure check (agent-tools/sgInvoiceNow/readiness.ts:
 * the scope by code [S15 7.1 to 7.4] and the lacks). This tool loads each
 * document for it:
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
 *   party, and never a cached copy); the company's Peppol ID as stored
 *   now; each line's unit (none: "Unit", the line's default) and that
 *   unit's UN/ECE code as it is now, so set_company_peppol_id and
 *   set_unit_unece_code clear their lacks at once.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { parseLegalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import type { LegalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isSingaporeCompany, SgGstSide } from 'regional/sg';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { keepsIssuedAddresses, printedAddress } from '../print/printModel';
import { sgIdentifiers } from '../sgIdentifiers';
import {
  checkInvoiceNowDocument,
  InvoiceNowAddress,
  InvoiceNowCompany,
  invoiceNowCompanyLacks,
  invoiceNowCounted,
  InvoiceNowCustomerException,
  InvoiceNowDocument,
  InvoiceNowLack,
  InvoiceNowOutReason,
  INVOICENOW_IN_SCOPE,
  INVOICENOW_NOT_YET,
  INVOICENOW_OUT_OF_SCOPE,
  INVOICENOW_OUT_REASONS,
  INVOICENOW_SCOPE_SOURCE,
} from '../sgInvoiceNow/readiness';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import {
  AddressOut,
  companyContact,
  ContactOut,
  partyContact,
} from './contacts';
import { GST_F5_INVOICENOW } from './sgGstF5';

const NAME = 'check_invoicenow_readiness';
const DEFAULT_LIMIT = 50;

export const INVOICENOW_READINESS_NOTE =
  'Pacioli only checks the data here: it builds no InvoiceNow file and sends nothing to IRAS or to an Access Point.';

/** Why the customer's details are skipped, for the agent [S15 9.7]. */
export const INVOICENOW_CUSTOMER_EXCEPTION_WHY =
  "IRAS doesn't ask for the customer's name, address or UEN on point-of-sale sales [S15 9.7, footnote 11], so the customer's details aren't checked on till sales, provisionally. They are checked on every other sale, however small: IRAS exempts a sale only where a simplified tax invoice is issued [S15 9.7, footnote 11] and wants a regular tax invoice's data per transaction [S15 7.12], and Pacioli doesn't record which paper was issued. IRAS lets point-of-sale sales be sent as totals instead; Pacioli's handling of that, and whether its till meets IRAS's three point-of-sale indicators [S15 7.10], come in InvoiceNow slice 4.";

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

const postal = (a: AddressOut | null): InvoiceNowAddress | null =>
  a
    ? {
        addressLine1: str(a.addressLine1),
        postalCode: str(a.postalCode),
        country: str(a.country),
      }
    : null;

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
  documentUuid: string | null;
  /** The stored snapshot (in2a), unparsed; null: none. */
  legalSnapshot: unknown;
}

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
async function unitCodes(fyo: Fyo): Promise<Map<string, string | null>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.UOM, {
    fields: ['name', 'uneceCode'],
  })) as { name: string; uneceCode?: unknown }[];
  return new Map(rows.map((r) => [r.name, str(r.uneceCode)]));
}

/** The company's Peppol ID as stored now (in2a's set_company_peppol_id). */
async function companyPeppolId(fyo: Fyo): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    parent: 'AccountingSettings',
    fieldname: 'peppolId',
  });
  return str(values[0]?.value);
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
        'documentUuid',
        'partyLegalRegistrationSnapshot',
      ],
    })) as {
      name: string;
      date: unknown;
      party?: string | null;
      submitted: unknown;
      cancelled: unknown;
      documentUuid?: unknown;
      partyLegalRegistrationSnapshot?: unknown;
    }[]
  )
    .map((r) => ({
      name: r.name,
      date: calendarDateString(r.date) ?? '',
      party: str(r.party),
      submitted: Boolean(r.submitted),
      cancelled: Boolean(r.cancelled),
      documentUuid: str(r.documentUuid),
      legalSnapshot: r.partyLegalRegistrationSnapshot ?? null,
    }))
    .filter((r) => r.date >= from && r.date <= to)
    .sort((a, b) =>
      a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
    );
}

/** One posted document's data for the pure check. */
async function documentData(
  fyo: Fyo,
  side: SgGstSide,
  schemaName: string,
  row: Row,
  ids: {
    gstRegistrationNumber: string | null;
    uen: string | null;
    peppolId: string | null;
  },
  company: ContactOut,
  units: Map<string, string | null>
): Promise<InvoiceNowDocument> {
  const doc = (await fyo.doc.getDoc(schemaName, row.name)) as Invoice;
  const fixed = keepsIssuedAddresses(doc);
  const partyName = str(doc.party);
  let current: ContactOut | null = null;
  let partyGst: string | null = null;
  if (partyName && (await fyo.db.exists(ModelNameEnum.Party, partyName))) {
    current = await partyContact(fyo, partyName);
    partyGst = str(await fyo.getValue(ModelNameEnum.Party, partyName, 'taxId'));
  }
  const isReturn = Boolean(str(doc.returnAgainst));
  const customerException: InvoiceNowCustomerException | null =
    side === 'sales' && str(doc.tillSession) ? 'till' : null;
  const companyData: InvoiceNowCompany = {
    ...ids,
    address: postal(printedAddress(doc, 'company', company).address),
    addressFixed: fixed,
  };
  return {
    side,
    isReturn,
    draft: !doc.submitted,
    currency: str(doc.currency) ?? companyCurrency(fyo),
    exchangeRate:
      doc.exchangeRate === undefined || doc.exchangeRate === null
        ? null
        : Number(doc.exchangeRate),
    documentUuid: row.documentUuid,
    company: companyData,
    party: {
      name: partyName,
      address: postal(printedAddress(doc, 'party', current).address),
      addressFixed: fixed,
      gstRegistrationNumber: partyGst,
      legalIdentity: storedIdentity(row.legalSnapshot),
    },
    lines: ((doc.items ?? []) as Doc[]).map((item, i) => {
      const unit = str(item.unit) ?? 'Unit';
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
        unitCode: units.get(unit) ?? null,
      };
    }),
    customerException,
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
  const limit = args.limit ?? DEFAULT_LIMIT;
  const identity = {
    gstRegistrationNumber: ids.gstRegistrationNumber,
    uen: ids.uen,
    peppolId: await companyPeppolId(fyo),
  };
  const company = await companyContact(fyo);
  const units = await unitCodes(fyo);

  // The company as it stands now: its lacks are said once, not per document.
  const companyLacks = invoiceNowCompanyLacks({
    ...identity,
    address: postal(company.address),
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
    for (const row of await rowsOf(fyo, schemaName, args.from, args.to)) {
      const counted = invoiceNowCounted(row);
      if (counted === 'draft') {
        notCounted.drafts++;
        continue;
      }
      if (counted === 'cancelled') {
        notCounted.cancelled++;
        continue;
      }
      const data = await documentData(
        fyo,
        side,
        schemaName,
        row,
        identity,
        company,
        units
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
    'Singapore (issue 120, InvoiceNow slice 1): whether a GST-registered company’s posted invoices and purchases dated from..to (inclusive) have the data IRAS’s InvoiceNow requires, read-only. It checks the data only: it sends nothing to IRAS or an Access Point and builds no file. Scope, from IRAS’s e-Tax Guide on the GST InvoiceNow Requirement (3rd ed., 7 Dec 2026, 7.1 to 7.4): submitted, not-cancelled sales and purchase invoices and their credit and debit notes dated in the period (drafts and cancelled ones counted aside in counts.notCounted); in scope by a line’s IRAS code, sales SR, SRLVG, SRCA-S, ZR, ES33, ESN33 and purchases TX, TXCA, ZP, a document with one in-scope line in scope whole (7.4); out of scope OS, reverse charge (SRRC, TXRC-TS), EP, OP, NR, BL and ME (import permits, provisionally until the accountant confirms it); a document with no in-scope line and a line with no code or another template is "uncoded" (its scope can’t be known). Lacks (IRAS rejects data missing a mandatory element), each {code, level, text (English, with the way out), lines, fixed}: company COMPANY_NO_UEN, COMPANY_NO_PEPPOL_ID (set_company_peppol_id, the ID the company’s Access Point registers: IMDA’s 0195:SGUEN<UEN> for a business with a UEN) and COMPANY_NO_ADDRESS / _ADDRESS_LINE / _POSTAL_CODE / _COUNTRY; party (the customer on a sale, the supplier on a purchase) PARTY_NO_NAME, PARTY_NO_ADDRESS / _ADDRESS_LINE / _POSTAL_CODE / _COUNTRY (the address the document was posted with, else the party’s now; fixed: posted with it, so a correction is the way out), SUPPLIER_NO_GST_NUMBER on purchases (set_party_gst_registration_number clears it at once); the party’s UEN from the document’s stored legal identity, never the party now (an individual lacks nothing: a customer files NA, 9.7, and its address isn’t asked for either; a sole proprietor supplier with no UEN gives its GST registration number, 11.19, which SUPPLIER_NO_GST_NUMBER checks): PARTY_NO_LEGAL_ID (posted with neither a number nor the individual mark; fixed: a correction), PARTY_LEGAL_ID_NOT_CONFIRMED (posted before Pacioli kept it: only the owner’s one-time confirmation of the original invoice’s identity clears it, not an agent, and it needs no correction); DOCUMENT_NO_EXCHANGE_RATE (a currency other than SGD); DOCUMENT_NO_UUID (a posted document without its UUID: a fault to report; fixed); LINE_NO_GST_CODE, LINE_NOT_SG_GST_CODE, LINE_NO_ITEM_NAME, LINE_NEGATIVE_ON_INVOICE, LINE_NO_UNIT_CODE (the line’s unit, Unit when none, has no UN/ECE code: set_unit_unece_code clears it at once). The party’s lacks are skipped on till sales, as IRAS allows for point-of-sale sales (9.7), provisionally; every other sale is checked, however small (a simplified tax invoice is exempt only where one is issued, 9.7 footnote 11, and Pacioli doesn’t record whether one was). A credit note without a reason is not a lack. Answer: period {from, to}; ready (no company lacks, none with lacks, none uncoded); counts {documents, inScope, ready, withLacks (its own lacks), waitingOnCompany (none of its own, but the company lacks something this document needs: the UEN or the Peppol ID, or the address on a document that didn’t keep the company’s when posted), uncoded, outOfScope, outOfScopeByReason [{reason, codes, documents, text}] (a document with two reasons counts under each), notCounted {drafts, cancelled}}; companyLacks (the company as it stands now: said once, not per document); documents (with lacks of their own, or uncoded; by date; at most limit, default 50) [{schemaName, type, name, date, party, scope (in or uncoded), lacks}], documentsListed, documentsToList; customerDetailsNotChecked {till, why}; notYetInPacioli [{code, text, slice}] (what Pacioli can’t hold yet, so nothing the owner can fix: a supplier’s Peppol ID, for a purchase received through Peppol); scope; invoiceNow (when the company must comply: tell the owner Pacioli doesn’t send invoice data); note. Refused (BUSINESS_RULE_VIOLATION, details.reason): a company outside Singapore (INVOICENOW_NOT_SINGAPORE), one with no GST registration number in Settings (INVOICENOW_NO_GST_NUMBER); to before from is VALIDATION_ERROR.',
  input,
  run: (ctx, args: Args) => invoiceNowReadinessOf(ctx, args),
};
