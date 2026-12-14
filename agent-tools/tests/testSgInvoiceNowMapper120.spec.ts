/**
 * #120 InvoiceNow 3b-1 and 3b-4: the shared loader
 * (agent-tools/sgInvoiceNow/document.ts) and the mapper
 * (agent-tools/sgInvoiceNow/mapper.ts), on a synthetic GST-registered
 * Singapore company with the real approval gate. Every sale posts through
 * the normal path: a draft, request_approval, the approver's signed
 * decision, submit_document; the till sale through its session's close and
 * batch approval.
 *
 * 1. 3b-1: readiness's input from the shared loader equals the builder
 *    check_invoicenow_readiness had before 3b-1 (copied below as it was at
 *    42beb7de) on every posted document of the company, and a pinned one.
 * 2. Strict mode: a document posted without an address snapshot gets the
 *    lacks of an address not recorded at posting, fixed, in their own
 *    words, in strict mode, and today's address in readiness mode; the
 *    legal identity is the stored snapshot in both.
 * 3. L5: a credit note without a reason gets "Credit note for SINV-…",
 *    derived; one with a reason keeps it, signed; the wording is
 *    readiness.ts's invoiceNowDerivedReason.
 * 4. Refusals, each with its code: foreign currency, purchase, till sale,
 *    loyalty, an invoice posted the old way with a discount, customer
 *    accounting without the customer's GST number signed (an SRCA-S sale
 *    posted as before gstn: the lead's L16, narrowed, refused by the loader
 *    and the mapper alone), a code posted at another rate than its own
 *    (the verifier's S4), OS-only, uncoded, a lack in strict mode; and a
 *    draft, a cancelled document, one not found and another schema in
 *    postedPartsOf's words. 4b (the L20 verifier's S4-D3c): the mapper's
 *    own customer-accounting refusal names the owner's page only by the
 *    check's PARTY_LEGAL_ID_NOT_CONFIRMED rule, never for a till sale or a
 *    blank party.
 * 5. Golden bytes (agent-tools/tests/fixtures/invoicenow/): a sale with
 *    SR, ZR and ES33 lines, a line discount and an invoice discount, to a
 *    customer with a GST number (IBT-048 since sg-sales-2); a credit note
 *    against it (IBT-048 too); an individual buyer; a sale on SR and SRLVG,
 *    two codes that charge GST, to a customer with no GST number (no
 *    IBT-048); an SRCA-S sale and a credit note returning part of it
 *    (#120 ibt048). Each byte-identical twice (the lead's test (d)).
 * 6. The F5 tie: for 2026-04, the files' TaxSubtotals summed per code
 *    (credit notes negative) equal get_gst_f5_return's byCode; a 3-line
 *    rounding case needs the residue.
 * 7. Elements, read back with a minimal reader: the endpoints, C5UID and
 *    NA, the BillingReference, CreditedQuantity, the unit codes, the XSD
 *    order; no DueDate on a CreditNote, even given one; the TaxTotal of
 *    two codes with GST; the customer-accounting statement, a pure
 *    function, at the rate it is given.
 * 8. The SBDH around a real file: DOCUMENT_UUID = cbc:UUID; a credit
 *    note's BillingReference doesn't confuse it; a UBL with two own UUIDs
 *    is refused (the verifier's D-S4-2).
 * 9. The mapper's own refusals: the F5 tie, the pinned inputs.
 * 10. The verifier's D-S4-4: the rate check's boundary, a pure test of
 *    `invoiceNowRateMismatches` (a millionth of the currency).
 * 11. #120 ibt048: IBT-048 is the number signed at posting, never the
 *    party's now, and absent when none was signed; a signed SRCA-S
 *    invoice, a mixed one and credit notes are mapped: SRCA-S at 0, the
 *    F5 part as the subtotal, IBT-022 with IRAS's statement at the rate on
 *    the original invoice's date (9% for 2024 on, 8% for 2023), a credit
 *    note's reason first; before 2019 no file.
 *
 * To rewrite the golden files after a deliberate change (and a bump of
 * MAPPER_VERSION), run with INVOICENOW_GOLDEN_OUT=<a folder>, read the
 * files written there, and copy them in.
 *
 * All names, numbers, addresses and identifiers are made up.
 */
import fs from 'fs';
import path from 'path';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  parseLegalIdentity,
  parseSnapshotGstNumber,
} from 'models/baseModels/Invoice/invoiceNow';
import type { LegalIdentity } from 'models/baseModels/Invoice/invoiceNow';
import {
  openTillSession,
  recordClosingCount,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { SgGstSide } from 'regional/sg';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { postUiBatch } from '../approverPost';
import { decideBatch, requestTillSessionBatch } from '../batches';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AgentToolError } from '../errors';
import { companyCurrency } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { keepsIssuedAddresses, printedAddress } from '../print/printModel';
import { sgIdentifiers } from '../sgIdentifiers';
import { pinnedInputsOf } from '../sgInvoiceNow/binding';
import {
  invoiceNowDocumentOf,
  invoiceNowDocumentsOf,
  invoiceNowRateMismatches,
  InvoiceNowFileInput,
  InvoiceNowFileLine,
  InvoiceNowRef,
  InvoiceNowStrictLoaded,
} from '../sgInvoiceNow/document';
import {
  invoiceNowCustomerAccountingRateDate,
  invoiceNowCustomerAccountingStatement,
  InvoiceNowMapError,
  invoiceNowSalesFile,
  MAPPER_VERSION,
} from '../sgInvoiceNow/mapper';
import {
  checkInvoiceNowDocument,
  InvoiceNowAddress,
  InvoiceNowCompany,
  InvoiceNowCustomerException,
  InvoiceNowDocument,
  invoiceNowDerivedReason,
} from '../sgInvoiceNow/readiness';
import { wrapInSbdh } from '../sgInvoiceNow/sbdh';
import { recordSale } from '../till/tillWrites';
import {
  AddressOut,
  companyContact,
  ContactOut,
  partyContact,
} from '../tools/contacts';
import { postedPartsOf } from '../tools/sgGstF5';
import { asBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-3b4-mapper-approver-0123456789';
const AGENT_TOKEN = 'synthetic-3b4-mapper-agent-0123456789';
const GOLDEN_DIR = path.join(__dirname, 'fixtures', 'invoicenow');

const COMPANY = 'Synthetic Mapper Pte. Ltd.';
const GST_NO = 'M91234567X';
const UEN = '202612345A';
const PEPPOL = '0195:SGUEN202612345A';
const BUYER = 'Synthetic Mapper Buyer Pte. Ltd.';
const BUYER_UEN = '202698765B';
const PERSON = 'Synthetic Walk-in Person';
const NO_ADDRESS = 'Synthetic Unaddressed Buyer Pte. Ltd.';
const OVERSEAS = 'Synthetic Overseas Buyer Inc.';
const SUPPLIER = 'Synthetic Mapper Supplier Pte. Ltd.';
const NO_UEN = 'Synthetic Unregistered Buyer';
const LOYAL = 'Synthetic Loyal Buyer Pte. Ltd.';
const RETAIL = 'Synthetic Unregistered Retail Pte. Ltd.';
const WALK_IN = 'Synthetic Till Walk-in';
const ITEM = 'Synthetic consulting service';
const HOURLY = 'Synthetic hourly support';
const TILL_ITEM = 'Synthetic counter service';
const TILL = 'Synthetic Front Till';
const CASHIER = 'Synthetic Cashier';

/** Fixed synthetic UUIDs for the golden files (the UUID is a system field). */
const UUID = {
  sale: '5a1e0001-0000-4000-8000-000000000001',
  note: '5a1e0001-0000-4000-8000-000000000002',
  person: '5a1e0001-0000-4000-8000-000000000004',
  srlvg: '5a1e0001-0000-4000-8000-000000000005',
  srcaS: '5a1e0001-0000-4000-8000-000000000006',
  srcaNote: '5a1e0001-0000-4000-8000-000000000007',
};

let seq = 0;
const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(
      fyo,
      tool,
      tool.startsWith('get_') || tool.startsWith('list_')
        ? args
        : {
            ...args,
            agentId: 'synthetic-agent',
            reason: 'Synthetic InvoiceNow mapper test',
            idempotencyKey: `3b4-mapper-${++seq}`,
          }
    )
  ).result as Row;

async function approve(schemaName: string, name: string) {
  const req = await run('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic document',
    },
    TOKEN
  );
}

async function submit(schemaName: string, name: string) {
  await approve(schemaName, name);
  await run('submit_document', { schemaName, name });
}

/** A line: rate, code (null: none), and the line's other fields. */
type Line = { rate: number; tax: string | null } & Row;

/** A sale (or purchase) built as a draft, approved and posted. */
async function post(
  party: string,
  date: string,
  lines: Line[],
  fields: Row = {},
  schemaName: string = ModelNameEnum.SalesInvoice
): Promise<string> {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    date: parseCalendarDate(date),
    items: lines.map(({ rate, tax, ...more }) => ({
      item: ITEM,
      quantity: 1,
      rate: fyo.pesa(rate),
      ...(tax ? { tax } : {}),
      ...more,
    })),
  } as DocValueMap) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  await submit(schemaName, doc.name!);
  return doc.name!;
}

/** A credit note against `original`, its every line returned. */
async function postNote(
  original: string,
  date: string,
  reason: string,
  edit?: (note: Invoice) => Promise<void>
): Promise<string> {
  const sale = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    original
  )) as Invoice;
  const note = withReturnReason(await sale.getReturnDoc(), reason) as Invoice;
  await note.set('date', parseCalendarDate(date));
  if (edit) await edit(note);
  await note.runFormulas();
  await note.sync();
  await submit(ModelNameEnum.SalesInvoice, note.name!);
  return note.name!;
}

/** The UUID set to a fixed synthetic one, as stored (a system field). */
async function fixUuid(name: string, uuid: string) {
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name,
    documentUuid: uuid,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, name);
}

/**
 * As posted before #122: the invoice's tax base isn't reduced by its
 * discounts (Invoice.taxBaseWay 'old') while `fn` runs, as
 * testSgGstF5120's postedBefore122.
 */
async function postedBefore122<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    proto.taxBaseWay = was;
  }
}

/**
 * As posted before WP1.1 (Pacioli's Spike 02), when a line amount wasn't
 * rounded to the currency's minor unit: Invoice.minorUnitDecimals reads
 * undefined while `fn` runs. A submitted invoice keeps its stored amounts.
 */
async function postedBeforeWp11<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype;
  const was = Object.getOwnPropertyDescriptor(proto, 'minorUnitDecimals')!;
  Object.defineProperty(proto, 'minorUnitDecimals', {
    configurable: true,
    get: () => undefined,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(proto, 'minorUnitDecimals', was);
  }
}

const strict = (
  name: string,
  schemaName: string = ModelNameEnum.SalesInvoice
) => invoiceNowDocumentOf(fyo, schemaName, name, { strict: true });

const pinnedFor = (file: InvoiceNowFileInput) =>
  pinnedInputsOf(
    fyo,
    file.lines.map((l) => l.unit)
  );

async function mapped(name: string) {
  const { file } = await strict(name);
  return invoiceNowSalesFile(file, await pinnedFor(file));
}

/* ------------------------------------------------------------------ */
/* A minimal reader for the writer's output (xml.ts)                   */
/* ------------------------------------------------------------------ */

interface XNode {
  name: string;
  attrs: Record<string, string>;
  text: string | null;
  children: XNode[];
}

const unescape = (s: string) =>
  s.replace(/&(#\d+|lt|gt|quot|apos|amp);/g, (_, e: string) =>
    e[0] === '#'
      ? String.fromCharCode(Number(e.slice(1)))
      : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Row)[e]
  );

/** The writer's own XML (no comments, CDATA or mixed content) as a tree. */
function readXml(bytes: Buffer): XNode {
  const body = bytes
    .toString('utf8')
    .replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, '');
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>/g;
  const top: XNode = { name: '#', attrs: {}, text: null, children: [] };
  const stack: { node: XNode; at: number }[] = [{ node: top, at: 0 }];
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const [whole, closing, name, attrText, self] = m;
    if (closing) {
      const open = stack.pop()!;
      if (open.node.name !== name) throw new Error(`</${name}> unmatched`);
      if (!open.node.children.length)
        open.node.text = unescape(body.slice(open.at, m.index));
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of attrText.matchAll(/([\w:.-]+)="([^"]*)"/g))
      attrs[a[1]] = unescape(a[2]);
    const node: XNode = { name, attrs, text: null, children: [] };
    stack[stack.length - 1].node.children.push(node);
    if (self) node.text = '';
    else stack.push({ node, at: m.index + whole.length });
  }
  return top.children[0];
}

const kid = (n: XNode | undefined, name: string) =>
  n?.children.find((c) => c.name === name);
const kids = (n: XNode | undefined, name: string) =>
  n?.children.filter((c) => c.name === name) ?? [];
const at = (n: XNode | undefined, ...names: string[]) =>
  names.reduce<XNode | undefined>((x, name) => kid(x, name), n);
const textAt = (n: XNode | undefined, ...names: string[]) =>
  at(n, ...names)?.text ?? null;

/** UBL 2.1's order of the elements the mapper writes (its XSDs). */
const XSD_ORDER: Record<string, string[]> = {
  Invoice: [
    'cbc:CustomizationID',
    'cbc:ProfileID',
    'cbc:ID',
    'cbc:UUID',
    'cbc:IssueDate',
    'cbc:DueDate',
    'cbc:InvoiceTypeCode',
    'cbc:Note',
    'cbc:DocumentCurrencyCode',
    'cac:BillingReference',
    'cac:AccountingSupplierParty',
    'cac:AccountingCustomerParty',
    'cac:TaxTotal',
    'cac:LegalMonetaryTotal',
    'cac:InvoiceLine',
  ],
  CreditNote: [
    'cbc:CustomizationID',
    'cbc:ProfileID',
    'cbc:ID',
    'cbc:UUID',
    'cbc:IssueDate',
    'cbc:CreditNoteTypeCode',
    'cbc:Note',
    'cbc:DocumentCurrencyCode',
    'cac:BillingReference',
    'cac:AccountingSupplierParty',
    'cac:AccountingCustomerParty',
    'cac:TaxTotal',
    'cac:LegalMonetaryTotal',
    'cac:CreditNoteLine',
  ],
  'cac:Party': [
    'cbc:EndpointID',
    'cac:PostalAddress',
    'cac:PartyTaxScheme',
    'cac:PartyLegalEntity',
  ],
  'cac:PostalAddress': ['cbc:StreetName', 'cbc:PostalZone', 'cac:Country'],
  'cac:TaxSubtotal': ['cbc:TaxableAmount', 'cbc:TaxAmount', 'cac:TaxCategory'],
  'cac:TaxCategory': ['cbc:ID', 'cbc:Percent', 'cac:TaxScheme'],
  'cac:LegalMonetaryTotal': [
    'cbc:LineExtensionAmount',
    'cbc:TaxExclusiveAmount',
    'cbc:TaxInclusiveAmount',
    'cbc:PayableAmount',
  ],
  'cac:InvoiceLine': [
    'cbc:ID',
    'cbc:InvoicedQuantity',
    'cbc:LineExtensionAmount',
    'cac:Item',
    'cac:Price',
  ],
  'cac:CreditNoteLine': [
    'cbc:ID',
    'cbc:CreditedQuantity',
    'cbc:LineExtensionAmount',
    'cac:Item',
    'cac:Price',
  ],
  'cac:Item': ['cbc:Name', 'cac:ClassifiedTaxCategory'],
};

/** Each node whose children the XSD orders, out of order or unknown: []. */
function outOfOrder(n: XNode, where = n.name): string[] {
  const order = XSD_ORDER[n.name];
  const out: string[] = [];
  if (order) {
    let last = -1;
    for (const c of n.children) {
      const i = order.indexOf(c.name);
      if (i < 0 || i < last) out.push(`${where}/${c.name}`);
      last = Math.max(last, i);
    }
  }
  for (const c of n.children) out.push(...outOfOrder(c, `${where}/${c.name}`));
  return out;
}

/* ------------------------------------------------------------------ */
/* The builder check_invoicenow_readiness had before 3b-1 (42beb7de)   */
/* ------------------------------------------------------------------ */

const oldStr = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

const oldPostal = (a: AddressOut | null): InvoiceNowAddress | null =>
  a
    ? {
        addressLine1: oldStr(a.addressLine1),
        postalCode: oldStr(a.postalCode),
        country: oldStr(a.country),
      }
    : null;

interface OldRow {
  name: string;
  documentUuid: string | null;
  legalSnapshot: unknown;
}

function oldStoredIdentity(snapshot: unknown): LegalIdentity | null {
  if (snapshot === null || snapshot === undefined || snapshot === '')
    return null;
  return (
    parseLegalIdentity(snapshot) ?? {
      legalRegistrationNumber: null,
      isIndividual: false,
    }
  );
}

async function oldUnitCodes(fyo: Fyo): Promise<Map<string, string | null>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.UOM, {
    fields: ['name', 'uneceCode'],
  })) as { name: string; uneceCode?: unknown }[];
  return new Map(rows.map((r) => [r.name, oldStr(r.uneceCode)]));
}

async function oldCompanyPeppolId(fyo: Fyo): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    parent: 'AccountingSettings',
    fieldname: 'peppolId',
  });
  return oldStr(values[0]?.value);
}

/** sgInvoiceNowReadiness.ts's documentData at 42beb7de, verbatim. */
async function oldDocumentData(
  fyo: Fyo,
  side: SgGstSide,
  schemaName: string,
  row: OldRow,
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
  const partyName = oldStr(doc.party);
  let current: ContactOut | null = null;
  let partyGst: string | null = null;
  if (partyName && (await fyo.db.exists(ModelNameEnum.Party, partyName))) {
    current = await partyContact(fyo, partyName);
    partyGst = oldStr(
      await fyo.getValue(ModelNameEnum.Party, partyName, 'taxId')
    );
  }
  const isReturn = Boolean(oldStr(doc.returnAgainst));
  const customerException: InvoiceNowCustomerException | null =
    side === 'sales' && oldStr(doc.tillSession) ? 'till' : null;
  const companyData: InvoiceNowCompany = {
    ...ids,
    address: oldPostal(printedAddress(doc, 'company', company).address),
    addressFixed: fixed,
  };
  return {
    side,
    isReturn,
    draft: !doc.submitted,
    currency: oldStr(doc.currency) ?? companyCurrency(fyo),
    exchangeRate:
      doc.exchangeRate === undefined || doc.exchangeRate === null
        ? null
        : Number(doc.exchangeRate),
    documentUuid: row.documentUuid,
    company: companyData,
    party: {
      name: partyName,
      address: oldPostal(printedAddress(doc, 'party', current).address),
      addressFixed: fixed,
      gstRegistrationNumber: partyGst,
      legalIdentity: oldStoredIdentity(row.legalSnapshot),
    },
    lines: ((doc.items ?? []) as Doc[]).map((item, i) => {
      const unit = oldStr(item.unit) ?? 'Unit';
      return {
        line: i + 1,
        item: oldStr(item.item),
        description: oldStr(item.description),
        code: oldStr(item.tax),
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

/* ------------------------------------------------------------------ */
/* The company                                                         */
/* ------------------------------------------------------------------ */

const n: Record<string, string> = {};

test('setup: a GST-registered Singapore company with the approval gate, parties, items and units', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: COMPANY,
    bankName: 'Synthetic Mapper Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: GST_NO,
    taxId: UEN,
  } as DocValueMap);
  await run('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  await run('set_company_peppol_id', { peppolId: PEPPOL });
  for (const [name, role, more] of [
    [BUYER, 'Customer', { taxId: 'M81234567Y' }],
    [PERSON, 'Customer', {}],
    [NO_ADDRESS, 'Customer', {}],
    [OVERSEAS, 'Customer', { currency: 'USD' }],
    [SUPPLIER, 'Supplier', { taxId: 'M71234567Z' }],
    [NO_UEN, 'Customer', {}],
    [LOYAL, 'Customer', {}],
    [RETAIL, 'Customer', {}],
    [WALK_IN, 'Customer', {}],
  ] as [string, string, Row][])
    await run('create_party', { name, role, ...more });
  for (const [party, number, individual] of [
    [BUYER, BUYER_UEN, false],
    [PERSON, null, true],
    [NO_ADDRESS, '202611111W', false],
    [OVERSEAS, 'US-SYN-0001', false],
    [SUPPLIER, '202622222X', false],
    [LOYAL, '202633333Y', false],
    [RETAIL, '202644444Z', false],
  ] as [string, string | null, boolean][])
    await run('set_party_legal_identity', {
      party,
      legalRegistrationNumber: number,
      isIndividual: individual,
    });
  const contact = (party: string, address: Row) =>
    run('set_party_contact', { party, address });
  await contact(BUYER, {
    addressLine1: '12 Sample Road',
    city: 'Singapore',
    postalCode: '000012',
    country: 'Singapore',
  });
  // An individual's address without a postal code: NA in the file (A7).
  await contact(PERSON, {
    addressLine1: '7 Sample Street',
    city: 'Singapore',
    country: 'Singapore',
  });
  await contact(OVERSEAS, {
    addressLine1: '1 Sample Avenue',
    city: 'Sample City',
    postalCode: '00001',
    country: 'United States',
  });
  await contact(SUPPLIER, {
    addressLine1: '3 Sample Lane',
    city: 'Singapore',
    postalCode: '000003',
    country: 'Singapore',
  });
  await contact(NO_UEN, {
    addressLine1: '4 Sample Lane',
    city: 'Singapore',
    postalCode: '000004',
    country: 'Singapore',
  });
  // Not registered for GST, as SRLVG's customer is (regional/sg.ts).
  await contact(RETAIL, {
    addressLine1: '6 Sample Lane',
    city: 'Singapore',
    postalCode: '000006',
    country: 'Singapore',
  });
  await contact(LOYAL, {
    addressLine1: '5 Sample Lane',
    city: 'Singapore',
    postalCode: '000005',
    country: 'Singapore',
  });
  const item = (name: string, more: Row = {}) =>
    run('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax: null,
      ...more,
    });
  await item(ITEM);
  await item(HOURLY, { unit: 'Hour' });
  await item(TILL_ITEM, { tax: 'SR' });
  await run('set_unit_unece_code', { unit: 'Hour', uneceCode: 'HUR' });
  t.equal(
    ((await fyo.db.get('UOM', 'Unit')) as Row).uneceCode,
    'C62',
    'Unit is C62'
  );

  // Posted before the company or the customer had an address: neither
  // snapshot (#50), as a document posted before #50.
  n.unaddressed = await post(NO_ADDRESS, '2026-03-02', [
    { rate: 500, tax: 'SR' },
  ]);
  const row = (await fyo.db.get(
    ModelNameEnum.SalesInvoice,
    n.unaddressed
  )) as Row;
  t.deepEqual(
    [row.companyAddressSnapshot, row.partyAddressSnapshot],
    [null, null],
    'posted with no address snapshot'
  );
  await run('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      postalCode: '000009',
      country: 'Singapore',
    },
  });
  await contact(NO_ADDRESS, {
    addressLine1: '11 Sample Crescent',
    city: 'Singapore',
    postalCode: '000011',
    country: 'Singapore',
  });
  t.end();
});

test('setup: 2026-04, the mapped period: a mixed sale, its credit note, an individual, SR beside SRLVG, a rounding case, a note without a reason', async (t) => {
  // (a) SR, ZR and ES33; a 10% line discount; an invoice discount of 40.
  n.sale = await post(
    BUYER,
    '2026-04-06',
    [
      {
        rate: 300,
        tax: 'SR',
        quantity: 2,
        itemDiscountPercent: 10,
        description: 'Synthetic advisory, April',
      },
      { rate: 80, tax: 'SR', quantity: 1.5, item: HOURLY },
      { rate: 200, tax: 'ZR' },
      { rate: 150, tax: 'ES33' },
    ],
    {
      dueDate: parseCalendarDate('2026-05-06'),
      setDiscountAmount: true,
      discountAmount: fyo.pesa(40),
      discountAfterTax: false,
    }
  );
  await fixUuid(n.sale, UUID.sale);
  // (b) the credit note against it, every line returned.
  n.note = await postNote(
    n.sale,
    '2026-04-20',
    'Synthetic advisory not delivered as agreed'
  );
  await fixUuid(n.note, UUID.note);
  // (c) an individual buyer.
  n.person = await post(PERSON, '2026-04-14', [
    { rate: 45.5, tax: 'SR', quantity: 3 },
  ]);
  await fixUuid(n.person, UUID.person);
  // (d) two codes that both charge GST (verifier S3-3): SR and SRLVG, to a
  // customer not registered for GST.
  n.srlvg = await post(RETAIL, '2026-04-15', [
    { rate: 200, tax: 'SR' },
    { rate: 25, tax: 'SRLVG', quantity: 2 },
  ]);
  await fixUuid(n.srlvg, UUID.srlvg);
  // The 3-line rounding case, posted as before WP1.1 rounded line amounts
  // to the cent (a file of that time keeps them): three SR lines of 1.5 at
  // 6.67 (10.005 each, 30.015 together: the F5 part is 30.02, the lines to
  // the cent 30.03), and an OS line.
  n.rounding = await postedBeforeWp11(() =>
    post(BUYER, '2026-04-27', [
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 6.67, tax: 'SR', quantity: 1.5 },
      { rate: 20, tax: 'OS' },
    ])
  );
  t.deepEqual(
    (
      (await fyo.db.getAllRaw('SalesInvoiceItem', {
        fields: ['amount', 'idx'],
        filters: { parent: n.rounding },
        orderBy: 'idx',
        order: 'asc',
      })) as Row[]
    ).map((r) => Number(r.amount)),
    [10.005, 10.005, 10.005, 20],
    'its line amounts kept below the cent'
  );
  // A credit note stored before task rsn asked for a reason, as
  // testSgTaxInvoice120 makes one; one of the three returned, so the
  // period's F5 isn't only documents cancelling out.
  n.unreasoned = await postNote(
    n.person,
    '2026-04-28',
    'Synthetic reason',
    async (note) => {
      await (note.items as Doc[])[0].set('quantity', -1);
    }
  );
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: n.unreasoned,
    returnReason: null,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, n.unreasoned);
  t.equal(
    ((await fyo.db.get(ModelNameEnum.SalesInvoice, n.unreasoned)) as Row)
      .returnReason,
    null,
    'stored without a reason'
  );
  t.end();
});

test('setup: 2026-05, the refused: foreign currency, a purchase, loyalty, the old way, customer accounting, OS-only, uncoded, a lack, a code posted at another rate; a draft and a cancelled sale', async (t) => {
  n.usd = await post(OVERSEAS, '2026-05-04', [{ rate: 100, tax: 'SR' }], {
    exchangeRate: 1.35,
  });
  n.purchase = await post(
    SUPPLIER,
    '2026-05-05',
    [{ rate: 600, tax: 'TX' }],
    {},
    ModelNameEnum.PurchaseInvoice
  );
  const program = 'Synthetic Points';
  await run('create_loyalty_program', {
    name: program,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await run('set_customer_loyalty_program', { party: LOYAL, program });
  n.earned = await post(LOYAL, '2026-05-06', [{ rate: 1000, tax: 'SR' }]);
  n.loyalty = (
    await run('create_draft_sales_invoice', {
      party: LOYAL,
      date: '2026-05-07',
      items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
      redeemLoyaltyPoints: 50,
    })
  ).name as string;
  await submit(ModelNameEnum.SalesInvoice, n.loyalty);
  n.oldWay = await postedBefore122(() =>
    post(BUYER, '2026-05-08', [{ rate: 1000, tax: 'SR' }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      discountAfterTax: false,
    })
  );
  // Customer accounting, over S$10,000, alone and beside an SR line, its
  // customer's GST number signed (task gstn): mapped since #120 ibt048.
  n.srcaS = await post(BUYER, '2026-05-09', [
    { rate: 6000, tax: 'SRCA-S', quantity: 2 },
  ]);
  await fixUuid(n.srcaS, UUID.srcaS);
  n.srcaMixed = await post(BUYER, '2026-05-10', [
    { rate: 400, tax: 'SR' },
    { rate: 11000, tax: 'SRCA-S' },
  ]);
  // A credit note returning one of its two units, and a 2023 sale (8%)
  // with a 2026 credit note on it (the original's rate).
  n.srcaNote = await postNote(
    n.srcaS,
    '2026-05-22',
    'Synthetic unit of prescribed goods returned',
    async (note) => {
      await (note.items as Doc[])[0].set('quantity', -1);
    }
  );
  await fixUuid(n.srcaNote, UUID.srcaNote);
  n.srca2023 = await post(BUYER, '2023-06-20', [
    { rate: 1000, tax: 'SRCA-S', quantity: 12 },
  ]);
  n.srca2023Note = await postNote(
    n.srca2023,
    '2026-05-23',
    'Synthetic unit returned from the 2023 delivery',
    async (note) => {
      await (note.items as Doc[])[0].set('quantity', -1);
    }
  );
  // The same customer, as code before gstn posted a sale (sgBeforeGstn.ts
  // asBeforeGstn): no number signed, though the customer has one.
  n.srcaOlder = await asBeforeGstn(() =>
    post(BUYER, '2026-05-21', [{ rate: 6000, tax: 'SRCA-S', quantity: 2 }])
  );
  n.osOnly = await post(BUYER, '2026-05-11', [{ rate: 70, tax: 'OS' }]);
  n.uncoded = await post(BUYER, '2026-05-12', [{ rate: 30, tax: null }]);
  n.noUen = await post(NO_UEN, '2026-05-13', [{ rate: 100, tax: 'SR' }]);
  // The verifier's S4 on Percent: the pack's ESN33, still unused, given 9%
  // as the Tax form would (only the agent's tools keep the pack's rates;
  // the model freezes a template once a document uses it), then a sale on
  // it: GST at 9% on a code that is 0%.
  const esn33 = await fyo.doc.getDoc(ModelNameEnum.Tax, 'ESN33');
  await (esn33.details as Doc[])[0].set('rate', 9);
  await esn33.sync();
  n.rateOff = await post(BUYER, '2026-05-19', [
    { rate: 100, tax: 'SR' },
    { rate: 300, tax: 'ESN33' },
  ]);
  n.cancelled = await post(BUYER, '2026-05-14', [{ rate: 400, tax: 'SR' }]);
  const req = await run('request_approval', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: n.cancelled,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic cancellation',
    },
    TOKEN
  );
  await run('cancel_document', {
    schemaName: ModelNameEnum.SalesInvoice,
    name: n.cancelled,
  });
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: BUYER,
    date: parseCalendarDate('2026-05-15'),
    items: [{ item: ITEM, quantity: 1, rate: fyo.pesa(10), tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await draft.runFormulas();
  await draft.sync();
  n.draft = draft.name!;
  t.ok(
    ((await fyo.db.get(ModelNameEnum.SalesInvoice, n.cancelled)) as Row)
      .cancelled,
    'the cancelled sale is cancelled through the gate'
  );
  t.end();
});

test('setup: a till sale, posted through its session’s close and batch approval', async (t) => {
  const [cash] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await (
    await fyo.doc.getDoc('PaymentMethod', 'Cash')
  ).setAndSync('account', cash.name);
  await run('create_location', { name: 'Synthetic Shop Floor' });
  await run('set_till_settings', {
    till: TILL,
    customer: WALK_IN,
    location: 'Synthetic Shop Floor',
  });
  const session = (
    await openTillSession(fyo, {
      till: TILL,
      cashier: CASHIER,
      openingCount: [],
    })
  ).session;
  n.till = (
    (await recordSale(fyo, session, {
      idempotencyKey: '3b4-mapper-till-sale',
      draftedBy: CASHIER,
      customer: WALK_IN,
      lines: [{ item: TILL_ITEM, quantity: 1, rate: '100' }],
      payments: [{ method: 'Cash', amount: '109.00' }],
      // Entered from its paper receipt, so it falls in 2026-05 whatever
      // today is.
      soldAt: '2026-05-18',
    })) as Row
  ).sale.invoice as string;
  await recordClosingCount(fyo, {
    session,
    closingCount: [{ denomination: 1, count: 109 }],
    by: CASHIER,
  });
  const req = await requestTillSessionBatch(fyo, {
    session,
    draftedBy: CASHIER,
    key: '3b4-mapper-till-close',
  });
  await decideBatch(
    fyo,
    req.batch!.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Counted',
    },
    TOKEN
  );
  const posted = await postUiBatch(fyo, req.batch!.id, 'synthetic-owner');
  t.ok(posted.result.complete, 'the session’s batch posted');
  t.ok(
    ((await fyo.db.get(ModelNameEnum.SalesInvoice, n.till)) as Row).submitted,
    'the till sale is posted'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 1. 3b-1: readiness's input is unchanged                             */
/* ------------------------------------------------------------------ */

/** Every posted, not-cancelled sales and purchase invoice, by name. */
async function postedRefs(): Promise<InvoiceNowRef[]> {
  const refs: InvoiceNowRef[] = [];
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ])
    for (const r of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { submitted: true, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[])
      refs.push({ schemaName, name: r.name });
  return refs;
}

test('1. 3b-1: the shared loader’s readiness input equals the builder before 3b-1, on every posted document', async (t) => {
  const refs = await postedRefs();
  t.equal(refs.length, 23, 'every posted document, sales and purchases');
  const ids = await sgIdentifiers(fyo);
  const identity = {
    gstRegistrationNumber: ids?.gstRegistrationNumber ?? null,
    uen: ids?.uen ?? null,
    peppolId: await oldCompanyPeppolId(fyo),
  };
  const company = await companyContact(fyo);
  const units = await oldUnitCodes(fyo);
  const loaded = await invoiceNowDocumentsOf(fyo, refs, { strict: false });
  const withContext = await invoiceNowDocumentsOf(fyo, refs, {
    strict: false,
    context: { identity, company, units },
  });
  for (const [i, ref] of refs.entries()) {
    const raw = (await fyo.db.get(ref.schemaName, ref.name)) as Row;
    const old = await oldDocumentData(
      fyo,
      ref.schemaName === ModelNameEnum.SalesInvoice ? 'sales' : 'purchase',
      ref.schemaName,
      {
        name: ref.name,
        documentUuid: oldStr(raw.documentUuid),
        legalSnapshot: raw.partyLegalRegistrationSnapshot ?? null,
      },
      identity,
      company,
      units
    );
    t.deepEqual(loaded[i].check, old, `${ref.name}: as before 3b-1`);
    t.deepEqual(
      withContext[i].check,
      old,
      `${ref.name}: with readiness’s reads`
    );
    t.notOk(
      'file' in loaded[i],
      `${ref.name}: no mapper input in readiness mode`
    );
  }
  // Pinned: the individual's sale, as readiness reads it.
  t.deepEqual(
    (
      await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.person, {
        strict: false,
      })
    ).check,
    {
      side: 'sales',
      isReturn: false,
      draft: false,
      currency: 'SGD',
      exchangeRate: 1,
      documentUuid: UUID.person,
      company: {
        gstRegistrationNumber: GST_NO,
        uen: UEN,
        peppolId: PEPPOL,
        address: {
          addressLine1: '9 Sample Quay',
          postalCode: '000009',
          country: 'Singapore',
        },
        addressFixed: true,
      },
      party: {
        name: PERSON,
        address: {
          addressLine1: '7 Sample Street',
          postalCode: null,
          country: 'Singapore',
        },
        addressFixed: true,
        gstRegistrationNumber: null,
        legalIdentity: { legalRegistrationNumber: null, isIndividual: true },
      },
      lines: [
        {
          line: 1,
          item: ITEM,
          description: null,
          code: 'SR',
          price: 45.5,
          quantity: 3,
          unit: 'Unit',
          unitCode: 'C62',
        },
      ],
      customerException: null,
    },
    'the individual’s sale, pinned'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. Strict mode                                                      */
/* ------------------------------------------------------------------ */

test('2. strict mode: no address snapshot is a fixed lack, never today’s address; readiness reads today’s; the identity is the snapshot in both', async (t) => {
  const ready = (
    await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.unaddressed, {
      strict: false,
    })
  ).check;
  t.deepEqual(
    [ready.party.address, ready.party.addressFixed],
    [
      {
        addressLine1: '11 Sample Crescent',
        postalCode: '000011',
        country: 'Singapore',
      },
      false,
    ],
    'readiness: the customer’s address now, not fixed'
  );
  t.deepEqual(
    [ready.company.address?.addressLine1, ready.company.addressFixed],
    ['9 Sample Quay', false],
    'readiness: the company’s address now'
  );
  const { check, file } = await strict(n.unaddressed);
  t.deepEqual(
    [check.party.address, check.party.addressFixed],
    [null, true],
    'strict: no address, fixed'
  );
  t.deepEqual(
    [check.company.address, check.company.addressFixed],
    [null, true],
    'strict: no company address, fixed'
  );
  t.deepEqual(
    [file.partyAddress, file.companyAddress],
    [null, null],
    'the mapper input has none either'
  );
  const strictLacks = checkInvoiceNowDocument(check).lacks;
  t.deepEqual(
    strictLacks.map((l) => [l.code, l.fixed]),
    [
      ['COMPANY_ADDRESS_NOT_RECORDED', true],
      ['PARTY_ADDRESS_NOT_RECORDED', true],
    ],
    'the lacks of an address not recorded at posting, fixed (S3-1)'
  );
  t.deepEqual(
    strictLacks.map((l) => l.text),
    [
      'The address of the company wasn’t recorded with this document when it was posted, and the InvoiceNow file never uses today’s address. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve. The new document records the address as it is then: add it with set_company_contact first if it’s missing.',
      `The address of the customer ${NO_ADDRESS} wasn’t recorded with this document when it was posted, and the InvoiceNow file never uses today’s address. A posted invoice can’t be edited: the agent can correct it with a credit note and a new invoice, for the owner to approve. The new document records the address as it is then: add it with set_party_contact first if it’s missing.`,
    ],
    'in their own words, never “keeps the address it was posted with”'
  );
  t.deepEqual(
    [check.company.addressAsPosted, check.party.addressAsPosted],
    [true, true],
    'strict: read as posted'
  );
  t.notOk(
    'addressAsPosted' in ready.company || 'addressAsPosted' in ready.party,
    'readiness: never'
  );
  t.deepEqual(
    file.refusals.map((r) => r.code),
    ['INVOICENOW_LACKS'],
    'refused for its lacks'
  );
  t.deepEqual(
    file.refusals[0].lacks?.map((l) => l.code),
    ['COMPANY_ADDRESS_NOT_RECORDED', 'PARTY_ADDRESS_NOT_RECORDED'],
    'which it carries'
  );
  t.deepEqual(
    checkInvoiceNowDocument(ready).lacks,
    [],
    'readiness: nothing lacks'
  );

  // The identity: the posted snapshot, in both modes, whatever the party
  // says now.
  await run('set_party_legal_identity', {
    party: BUYER,
    legalRegistrationNumber: '202600000Z',
    isIndividual: false,
  });
  try {
    const posted = { legalRegistrationNumber: BUYER_UEN, isIndividual: false };
    const r = (
      await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.sale, { strict: false })
    ).check;
    const s = await strict(n.sale);
    t.deepEqual(r.party.legalIdentity, posted, 'readiness: the snapshot');
    t.deepEqual(s.check.party.legalIdentity, posted, 'strict: the snapshot');
    t.deepEqual(s.file.legalIdentity, posted, 'the mapper input: the snapshot');
    t.ok(
      (await mapped(n.sale)).xml.toString('utf8').includes(`C5UID${BUYER_UEN}`),
      'the file: the snapshot’s number'
    );
  } finally {
    await run('set_party_legal_identity', {
      party: BUYER,
      legalRegistrationNumber: BUYER_UEN,
      isIndividual: false,
    });
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. L5                                                               */
/* ------------------------------------------------------------------ */

test('3. L5: a credit note without a reason gets one worded from its original, derived; one with a reason keeps it, signed', async (t) => {
  const { check, file } = await strict(n.unreasoned);
  t.equal(file.type, 'credit-note', 'a credit note');
  t.equal(file.returnReason, `Credit note for ${n.person}`, 'worded');
  t.equal(file.reasonSource, 'derived', 'derived');
  t.equal(
    file.returnReason,
    invoiceNowDerivedReason(n.person),
    'in readiness.ts’s words'
  );
  t.deepEqual(file.refusals, [], 'not refused');
  t.deepEqual(
    checkInvoiceNowDocument(check).lacks,
    [],
    'and readiness lacks nothing for it, as before'
  );
  const out = await mapped(n.unreasoned);
  const note = textAt(readXml(out.xml), 'cbc:Note');
  t.equal(note, `Credit note for ${n.person}`, 'the file’s Note');
  t.deepEqual(
    out.notes.map((x) => [x.code, x.text]),
    [
      [
        'REASON_DERIVED',
        `The credit note was posted without a reason, so its Note is worded by Pacioli from the invoice it credits: "Credit note for ${n.person}". It is not signed by the approval.`,
      ],
    ],
    'noted as derived, in words that name no internal decision'
  );
  const again = await strict(n.unreasoned);
  t.equal(again.file.returnReason, file.returnReason, 'the same words twice');

  const signed = await strict(n.note);
  t.equal(
    signed.file.returnReason,
    'Synthetic advisory not delivered as agreed',
    'a reason kept'
  );
  t.equal(signed.file.reasonSource, 'signed', 'signed');
  const sale = await strict(n.sale);
  t.deepEqual(
    [sale.file.returnReason, sale.file.reasonSource],
    [null, null],
    'an invoice has none'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. Refusals                                                         */
/* ------------------------------------------------------------------ */

test('4. refusals, each with its code, carried by the mapper input and refused by the mapper', async (t) => {
  const cases: [string, string, string[]][] = [
    ['usd', 'SalesInvoice', ['INVOICENOW_FOREIGN_CURRENCY']],
    ['purchase', 'PurchaseInvoice', ['INVOICENOW_PURCHASE']],
    ['till', 'SalesInvoice', ['INVOICENOW_TILL_SALE']],
    ['loyalty', 'SalesInvoice', ['INVOICENOW_LOYALTY']],
    ['oldWay', 'SalesInvoice', ['INVOICENOW_OLD_DISCOUNT']],
    ['srcaOlder', 'SalesInvoice', ['INVOICENOW_CUSTOMER_ACCOUNTING']],
    ['rateOff', 'SalesInvoice', ['INVOICENOW_RATE_MISMATCH']],
    ['osOnly', 'SalesInvoice', ['INVOICENOW_OUT_OF_SCOPE']],
    ['uncoded', 'SalesInvoice', ['INVOICENOW_UNCODED', 'INVOICENOW_LACKS']],
    ['noUen', 'SalesInvoice', ['INVOICENOW_LACKS']],
  ];
  for (const [key, schemaName, codes] of cases) {
    const { file } = await strict(n[key], schemaName);
    t.deepEqual(
      file.refusals.map((r) => r.code),
      codes,
      `${key}: ${codes.join(', ')}`
    );
    t.ok(
      file.refusals.every((r) => r.text.startsWith(`${n[key]} `)),
      `${key}: in words naming the document`
    );
    try {
      invoiceNowSalesFile(file, await pinnedFor(file));
      t.fail(`${key}: mapped`);
    } catch (err) {
      t.ok(err instanceof InvoiceNowMapError, `${key}: the mapper refuses`);
      t.equal(
        (err as InvoiceNowMapError).code,
        codes[0],
        `${key}: as ${codes[0]}`
      );
    }
  }
  // L16, narrowed (#120 ibt048): customer accounting with no customer GST
  // number signed, refused by the mapper on its own too, in the narrowed
  // words; the readiness answer for it is unchanged. Its customer has a
  // number now: never read.
  {
    const { file } = await strict(n.srcaOlder);
    t.deepEqual(
      [
        parseSnapshotGstNumber(
          ((await fyo.db.get(ModelNameEnum.SalesInvoice, n.srcaOlder)) as Row)
            .partyLegalRegistrationSnapshot
        ),
        file.partyGstRegistrationNumber,
        ((await fyo.db.get('Party', BUYER)) as Row).taxId,
      ],
      [null, null, 'M81234567Y'],
      'srcaOlder: no number signed, none in its input, though its customer has one'
    );
    t.equal(
      file.refusals[0].text,
      `${n.srcaOlder} is a customer-accounting sale (a line on SRCA-S) posted before Pacioli signed the customer’s GST registration number with it, or for a customer with none then. Its InvoiceNow file must carry that number (IBT-048) [S15 §11.21], and a file never takes it from the customer as it is now, so no file is made from it. A change to the customer now won’t reach it, so it stays refused. Correct it with a credit note and a new invoice, which signs the customer’s number when it is posted; for a credit note, ask the accountant how to correct it. An ordinary sale posted without the number gets its file all the same, without the customer’s GST registration number (IBT-048).`,
      'srcaOlder: the narrowed words, citing S15 §11.21'
    );
    let refused: InvoiceNowMapError | null = null;
    try {
      invoiceNowSalesFile({ ...file, refusals: [] }, await pinnedFor(file));
    } catch (err) {
      refused = err as InvoiceNowMapError;
    }
    t.deepEqual(
      [refused?.code, refused?.message],
      ['INVOICENOW_CUSTOMER_ACCOUNTING', file.refusals[0].text],
      'srcaOlder: the mapper refuses it on its own, its input’s refusals cleared, in the same words'
    );
    for (const key of ['srcaS', 'srcaMixed', 'srcaNote', 'srca2023Note'])
      t.deepEqual(
        (await strict(n[key])).file.refusals,
        [],
        `${key}: the number signed, not refused`
      );
  }
  // The verifier's S4: a code posted at another rate than its own, refused
  // by the loader and by the mapper on its own, never a Percent beside
  // amounts that disagree with it.
  const rateOff = (await strict(n.rateOff)).file;
  t.equal(
    rateOff.refusals[0].text,
    `${n.rateOff} has line 2 on ESN33, which is 0% GST, posted with GST of 27.00 on 300.00 (9%). Its file would state the code’s rate beside amounts at another, so no file is made from it. The line’s GST template doesn’t have its code’s rate: ask the accountant how to correct the document.`,
    'rate mismatch: the line, its code’s rate and what it was posted at'
  );
  let rateCode: string | null = null;
  try {
    invoiceNowSalesFile({ ...rateOff, refusals: [] }, await pinnedFor(rateOff));
  } catch (err) {
    rateCode = err instanceof InvoiceNowMapError ? err.code : String(err);
  }
  t.equal(
    rateCode,
    'INVOICENOW_RATE_MISMATCH',
    'the mapper refuses it on its own, its input’s refusals cleared'
  );
  t.deepEqual(
    invoiceNowRateMismatches((await strict(n.sale)).file.lines),
    [],
    'the mixed sale: every line at its code’s rate'
  );
  const readyCa = await invoiceNowDocumentOf(fyo, 'SalesInvoice', n.srcaS, {
    strict: false,
  });
  const caCheck = checkInvoiceNowDocument(readyCa.check);
  t.deepEqual(
    [caCheck.scope.kind, caCheck.lacks, 'file' in readyCa],
    ['in', [], false],
    'readiness: the SRCA-S sale in scope and lacking nothing, as before'
  );
  const lacks = (await strict(n.noUen)).file.refusals[0].lacks ?? [];
  t.deepEqual(
    lacks.map((l) => [l.code, l.fixed]),
    [['PARTY_NO_LEGAL_ID', true]],
    'the lack in strict mode: no legal identity at posting, fixed'
  );
  const uncodedLacks = (await strict(n.uncoded)).file.refusals[1].lacks ?? [];
  t.deepEqual(
    uncodedLacks.map((l) => l.code),
    ['LINE_NO_GST_CODE'],
    'uncoded: its line’s lack'
  );
  t.match(
    (await strict(n.osOnly)).file.refusals[0].text,
    /OS: out-of-scope supplies .* is a question for an accountant that is still open: provisional\.$/,
    'OS-only: slice 1’s reason, provisional on an open question for an accountant'
  );
  t.match(
    (await strict(n.oldWay)).file.refusals[0].text,
    /a discount of 100\.00 outside it/,
    'the old way: the F5’s discount'
  );
  t.notEqual(
    (await postedPartsOf(fyo, 'SalesInvoice', n.oldWay)).discount,
    null,
    'as the F5 flags it'
  );
  t.deepEqual(
    (await strict(n.earned)).file.refusals,
    [],
    'the sale that only earned points is not refused'
  );

  // A draft, a cancelled sale, one not found and another schema: refused
  // as postedPartsOf refuses them, in its words.
  for (const [schemaName, name] of [
    ['SalesInvoice', n.draft],
    ['SalesInvoice', n.cancelled],
    ['SalesInvoice', 'SINV-NOT-THERE'],
    ['JournalEntry', n.draft],
  ]) {
    const words = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        return null;
      } catch (err) {
        return err instanceof AgentToolError
          ? [err.code, err.message, err.details?.field]
          : String(err);
      }
    };
    const want = await words(() => postedPartsOf(fyo, schemaName, name));
    t.ok(want, `${schemaName} ${name}: postedPartsOf refuses it`);
    for (const strictMode of [true, false])
      t.deepEqual(
        await words(() =>
          invoiceNowDocumentOf(fyo, schemaName, name, { strict: strictMode })
        ),
        want,
        `${schemaName} ${name}: refused in its words (strict ${strictMode})`
      );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 5. Golden bytes                                                     */
/* ------------------------------------------------------------------ */

function golden(t: test.Test, file: string, bytes: Buffer) {
  const out = process.env.INVOICENOW_GOLDEN_OUT;
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, file), bytes);
  }
  const at = path.join(GOLDEN_DIR, file);
  const want = fs.existsSync(at) ? fs.readFileSync(at) : null;
  if (want && want.equals(bytes)) return t.pass(`${file}: the exact bytes`);
  const a = (want?.toString('utf8') ?? '').split('\n');
  const b = bytes.toString('utf8').split('\n');
  const line = b.findIndex((x, i) => x !== a[i]);
  t.fail(
    `${file}: differs${
      want ? ` at line ${line + 1}: ${JSON.stringify(b[line])}` : ' (missing)'
    }`
  );
}

const GOLDEN: [string, string][] = [
  ['sale', 'sale-sr-zr-es33-discounts.xml'],
  ['note', 'credit-note.xml'],
  ['person', 'sale-individual.xml'],
  ['srlvg', 'sale-sr-srlvg.xml'],
  ['srcaS', 'sale-srca-s.xml'],
  ['srcaNote', 'credit-note-srca-s.xml'],
];

test('4b. the L20 verifier’s S4-D3c: the mapper’s customer-accounting refusal names the owner’s page only by the check’s PARTY_LEGAL_ID_NOT_CONFIRMED rule: a till sale or a blank party reaching it gets the honest ending', async (t) => {
  // Mutation caught: the mapper back to `legalIdentity === null` alone,
  // with `party ?? ''` (the till and blank-party guards dropped).
  const { file } = await strict(n.srcaOlder);
  t.deepEqual(
    [file.customerException, (await strict(n.till)).file.customerException],
    [null, 'till'],
    'the loader gives the check’s customerException: null on an ordinary sale, till on a till sale'
  );
  const pinned = await pinnedFor(file);
  const ending = (over: Partial<InvoiceNowFileInput>) => {
    try {
      invoiceNowSalesFile({ ...file, refusals: [], ...over }, pinned);
      return null;
    } catch (err) {
      const e = err as InvoiceNowMapError;
      if (e.code !== 'INVOICENOW_CUSTOMER_ACCOUNTING') return e.code;
      return /Confirm older invoices’ UEN \(\/invoicenow\/confirm\?party=/.test(
        e.message
      )
        ? 'confirm'
        : /A change to the customer now won’t reach it, so it stays refused\./.test(
            e.message
          )
        ? 'honest'
        : e.message;
    }
  };
  t.deepEqual(
    [
      ending({}),
      ending({ legalIdentity: null }),
      ending({ legalIdentity: null, customerException: 'till' }),
      ending({ legalIdentity: null, party: null }),
      ending({ legalIdentity: null, party: '  ' }),
    ],
    ['honest', 'confirm', 'honest', 'honest', 'honest'],
    'an identity stored: honest; none, a party named: the owner’s page; none on a till sale, or with no party or a blank one: honest, never the confirm page'
  );
  let confirmText = '';
  try {
    invoiceNowSalesFile({ ...file, refusals: [], legalIdentity: null }, pinned);
  } catch (err) {
    confirmText = (err as InvoiceNowMapError).message;
  }
  t.ok(
    confirmText.includes(
      `/invoicenow/confirm?party=${encodeURIComponent(BUYER)},`
    ),
    'the owner’s page for the posted party, as the loader words it'
  );
  t.end();
});

test('5. golden bytes: each file exactly as pinned, byte-identical twice (the lead’s test (d))', async (t) => {
  for (const [key, file] of GOLDEN) {
    const first = await mapped(n[key]);
    golden(t, file, first.xml);
    const loaded = await strict(n[key]);
    const pinned = await pinnedFor(loaded.file);
    const twice = invoiceNowSalesFile(loaded.file, pinned);
    const thrice = invoiceNowSalesFile(loaded.file, pinned);
    t.ok(
      first.xml.equals(twice.xml),
      `${key}: the same bytes from a fresh load`
    );
    t.ok(twice.xml.equals(thrice.xml), `${key}: the same bytes twice`);
    t.equal(first.sha256, twice.sha256, `${key}: the same SHA-256`);
    t.match(first.sha256, /^[0-9a-f]{64}$/, `${key}: a SHA-256`);
    t.equal(first.mapperVersion, MAPPER_VERSION, `${key}: its mapper version`);
    t.notOk(
      /\d{2}:\d{2}:\d{2}|T\d{2}:/.test(first.xml.toString('utf8')),
      `${key}: no time in the bytes`
    );
  }
  t.equal(
    MAPPER_VERSION,
    'sg-sales-3',
    'the mapper version (#120 ibt048, then ca-threshold’s noteOf)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 6. The F5 tie                                                       */
/* ------------------------------------------------------------------ */

test('6. the F5 tie: for 2026-04, the files’ TaxSubtotals per code (credit notes negative) equal the F5’s byCode; the rounding case needs the residue', async (t) => {
  const period = ['sale', 'note', 'person', 'srlvg', 'rounding', 'unreasoned'];
  const sums: Record<string, { base: Units; gst: Units; invoices: number }> =
    {};
  for (const key of period) {
    const out = await mapped(n[key]);
    const root = readXml(out.xml);
    const sign = root.name === 'CreditNote' ? -1n : 1n;
    for (const sub of kids(kid(root, 'cac:TaxTotal'), 'cac:TaxSubtotal')) {
      const code = textAt(sub, 'cac:TaxCategory', 'cbc:ID') as string;
      const s = (sums[code] ??= { base: ZERO, gst: ZERO, invoices: 0 });
      s.base += sign * (parseUnits(textAt(sub, 'cbc:TaxableAmount')) as Units);
      s.gst += sign * (parseUnits(textAt(sub, 'cbc:TaxAmount')) as Units);
      s.invoices += 1;
    }
  }
  const f5 = await run('get_gst_f5_return', { period: '2026-04' });
  const rows = (f5.byCode.sales as Row[]).filter((r) => r.invoices > 0);
  t.deepEqual(
    rows.map((r) => r.code).sort(),
    Object.keys(sums).sort(),
    'the same codes'
  );
  for (const r of rows)
    t.deepEqual(
      {
        base: formatUnits(sums[r.code].base, 2),
        gst: formatUnits(sums[r.code].gst, 2),
        invoices: sums[r.code].invoices,
      },
      { base: r.base, gst: r.gst, invoices: r.invoices },
      `${r.code}: the files equal the F5 (${r.base}, ${r.gst})`
    );

  const rounding = await mapped(n.rounding);
  const root = readXml(rounding.xml);
  const lines = kids(root, 'cac:InvoiceLine').map((l) => [
    textAt(l, 'cac:Item', 'cac:ClassifiedTaxCategory', 'cbc:ID'),
    textAt(l, 'cbc:LineExtensionAmount'),
  ]);
  t.deepEqual(
    lines,
    [
      ['SR', '10.00'],
      ['SR', '10.01'],
      ['SR', '10.01'],
      ['OS', '20.00'],
    ],
    'three lines of 10.005 round to 10.01 each, 30.03: the cent goes off the first, the largest of equals'
  );
  t.deepEqual(
    kids(kid(root, 'cac:TaxTotal'), 'cac:TaxSubtotal').map((s) => [
      textAt(s, 'cac:TaxCategory', 'cbc:ID'),
      textAt(s, 'cbc:TaxableAmount'),
    ]),
    [
      ['SR', '30.02'],
      ['OS', '20.00'],
    ],
    'the parts: SR 30.02 (30.015 rounded), OS 20.00'
  );
  t.deepEqual(
    rounding.notes.map((x) => [x.code, x.taxCode, x.line, x.amount]),
    [
      ['LINE_ROUNDING_RESIDUE', 'SR', 1, '-0.01'],
      ['OS_LINES_PROVISIONAL', undefined, undefined, undefined],
    ],
    'the residue noted, and the OS line as provisional (A5)'
  );
  t.match(
    rounding.notes[1]?.text ?? '',
    /own GST breakdown, provisionally: whether IRAS wants out-of-scope lines in the file is a question for an accountant that is still open\.$/,
    'the OS note: an open question for an accountant, with no question code'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 7. Elements                                                         */
/* ------------------------------------------------------------------ */

test('7. elements, read back: the endpoints, C5UID and NA, the BillingReference, CreditedQuantity, the unit codes, the XSD order', async (t) => {
  const sale = readXml((await mapped(n.sale)).xml);
  const note = readXml((await mapped(n.note)).xml);
  const person = readXml((await mapped(n.person)).xml);
  const srlvg = readXml((await mapped(n.srlvg)).xml);
  for (const [key, root] of [
    ['sale', sale],
    ['note', note],
    ['person', person],
    ['srlvg', srlvg],
    ['srcaS', readXml((await mapped(n.srcaS)).xml)],
    ['srcaNote', readXml((await mapped(n.srcaNote)).xml)],
  ] as [string, XNode][])
    t.deepEqual(
      outOfOrder(root),
      [],
      `${key}: every element in the XSD’s order`
    );

  t.equal(sale.name, 'Invoice', 'the sale is an Invoice');
  t.equal(
    sale.attrs.xmlns,
    'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
    'in UBL 2.1’s namespace'
  );
  t.deepEqual(
    [
      textAt(sale, 'cbc:CustomizationID'),
      textAt(sale, 'cbc:ProfileID'),
      textAt(sale, 'cbc:InvoiceTypeCode'),
      textAt(sale, 'cbc:DocumentCurrencyCode'),
      textAt(sale, 'cbc:IssueDate'),
      textAt(sale, 'cbc:DueDate'),
      textAt(sale, 'cbc:UUID'),
    ],
    [
      'urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0',
      'urn:peppol:bis:billing',
      '380',
      'SGD',
      '2026-04-06',
      '2026-05-06',
      UUID.sale,
    ],
    'the sale’s header'
  );
  const seller = at(sale, 'cac:AccountingSupplierParty', 'cac:Party');
  t.deepEqual(
    [kid(seller, 'cbc:EndpointID')?.attrs, textAt(seller, 'cbc:EndpointID')],
    [{ schemeID: '0195' }, 'SGUEN202612345A'],
    'the seller’s endpoint: 0195, the Peppol ID without its 0195: prefix'
  );
  t.deepEqual(
    [
      textAt(seller, 'cac:PartyTaxScheme', 'cbc:CompanyID'),
      textAt(seller, 'cac:PartyTaxScheme', 'cac:TaxScheme', 'cbc:ID'),
      textAt(seller, 'cac:PartyLegalEntity', 'cbc:RegistrationName'),
      textAt(seller, 'cac:PartyLegalEntity', 'cbc:CompanyID'),
      textAt(seller, 'cac:PostalAddress', 'cbc:StreetName'),
      textAt(seller, 'cac:PostalAddress', 'cbc:PostalZone'),
      textAt(
        seller,
        'cac:PostalAddress',
        'cac:Country',
        'cbc:IdentificationCode'
      ),
    ],
    [GST_NO, 'GST', COMPANY, UEN, '9 Sample Quay', '000009', 'SG'],
    'the seller: GST number, name, UEN, its posted address, SG'
  );
  const buyer = at(sale, 'cac:AccountingCustomerParty', 'cac:Party');
  t.deepEqual(
    [kid(buyer, 'cbc:EndpointID')?.attrs, textAt(buyer, 'cbc:EndpointID')],
    [{ schemeID: '0195' }, `C5UID${BUYER_UEN}`],
    'the buyer’s endpoint: C5UID and the snapshot’s number'
  );
  t.deepEqual(
    [
      textAt(buyer, 'cac:PartyLegalEntity', 'cbc:RegistrationName'),
      textAt(buyer, 'cac:PartyLegalEntity', 'cbc:CompanyID'),
      textAt(buyer, 'cac:PartyTaxScheme', 'cbc:CompanyID'),
      textAt(buyer, 'cac:PartyTaxScheme', 'cac:TaxScheme', 'cbc:ID'),
    ],
    [BUYER, BUYER_UEN, 'M81234567Y', 'GST'],
    'the buyer: the posted party and its number; its GST number as signed (IBT-048, #120 ibt048)'
  );
  t.deepEqual(
    kids(sale, 'cac:InvoiceLine').map((l) => [
      textAt(l, 'cbc:InvoicedQuantity'),
      kid(l, 'cbc:InvoicedQuantity')?.attrs.unitCode,
      textAt(l, 'cac:Item', 'cbc:Name'),
    ]),
    [
      ['2', 'C62', 'Synthetic advisory, April'],
      ['1.5', 'HUR', HOURLY],
      ['1', 'C62', ITEM],
      ['1', 'C62', ITEM],
    ],
    'the quantities, the pinned unit codes, the names (the description, else the item)'
  );
  t.ok(
    [...sale.children, ...kids(sale, 'cac:InvoiceLine')].length > 0 &&
      !/currencyID="(?!SGD)/.test((await mapped(n.sale)).xml.toString('utf8')),
    'every amount in SGD'
  );

  t.equal(note.name, 'CreditNote', 'the credit note is a CreditNote');
  t.deepEqual(
    [
      textAt(note, 'cbc:CreditNoteTypeCode'),
      textAt(
        note,
        'cac:BillingReference',
        'cac:InvoiceDocumentReference',
        'cbc:ID'
      ),
      textAt(
        note,
        'cac:BillingReference',
        'cac:InvoiceDocumentReference',
        'cbc:IssueDate'
      ),
      kid(note, 'cbc:DueDate'),
      textAt(note, 'cbc:Note'),
    ],
    [
      '381',
      n.sale,
      '2026-04-06',
      undefined,
      'Synthetic advisory not delivered as agreed',
    ],
    'the credit note: 381, the original’s number and date, its reason; no DueDate in a UBL 2.1 CreditNote'
  );
  const noteLines = kids(note, 'cac:CreditNoteLine');
  t.equal(noteLines.length, 4, 'four CreditNoteLines');
  t.deepEqual(
    noteLines.map((l) => [
      textAt(l, 'cbc:CreditedQuantity'),
      kid(l, 'cbc:CreditedQuantity')?.attrs.unitCode,
    ]),
    [
      ['2', 'C62'],
      ['1.5', 'HUR'],
      ['1', 'C62'],
      ['1', 'C62'],
    ],
    'CreditedQuantity, magnitudes, with the unit codes'
  );
  t.notOk(
    /<cbc:InvoicedQuantity|>-\d/.test(
      (await mapped(n.note)).xml.toString('utf8')
    ),
    'no InvoicedQuantity and no negative figure in the credit note'
  );
  t.deepEqual(
    [
      textAt(note, 'cac:LegalMonetaryTotal', 'cbc:PayableAmount'),
      textAt(sale, 'cac:LegalMonetaryTotal', 'cbc:PayableAmount'),
    ],
    [
      textAt(sale, 'cac:LegalMonetaryTotal', 'cbc:PayableAmount'),
      textAt(note, 'cac:LegalMonetaryTotal', 'cbc:PayableAmount'),
    ],
    'the full credit note’s total is the sale’s, as a magnitude'
  );

  const individual = at(person, 'cac:AccountingCustomerParty', 'cac:Party');
  t.deepEqual(
    [
      textAt(individual, 'cbc:EndpointID'),
      textAt(individual, 'cac:PartyLegalEntity', 'cbc:RegistrationName'),
      textAt(individual, 'cac:PartyLegalEntity', 'cbc:CompanyID'),
      textAt(individual, 'cac:PostalAddress', 'cbc:StreetName'),
      textAt(individual, 'cac:PostalAddress', 'cbc:PostalZone'),
      textAt(
        individual,
        'cac:PostalAddress',
        'cac:Country',
        'cbc:IdentificationCode'
      ),
    ],
    ['NA', 'NA', 'NA', '7 Sample Street', 'NA', 'SG'],
    'an individual: NA for the endpoint, the name and the UEN, and for the missing postal code (A7)'
  );

  // S3-4: UBL 2.1's CreditNote has no cbc:DueDate. Pacioli refuses a due
  // date on a return (Invoice.validateDueDate), so only a document saved
  // before that rule could carry one: the credit note's input, given one.
  const noteInput = (await strict(n.note)).file;
  t.equal(noteInput.dueDate, null, 'the credit note as posted: no due date');
  const dated = invoiceNowSalesFile(
    { ...noteInput, dueDate: '2026-05-20' },
    await pinnedFor(noteInput)
  );
  t.notOk(
    dated.xml.includes('DueDate'),
    'given one, the CreditNote still has no DueDate'
  );
  t.ok(
    dated.xml.equals((await mapped(n.note)).xml),
    'its bytes the same as without'
  );

  // S3-3: two codes that both charge GST. The TaxTotal is the sum of the
  // TaxSubtotals, each its F5 part, as the bytes say.
  t.deepEqual(
    kids(kid(srlvg, 'cac:TaxTotal'), 'cac:TaxSubtotal').map((s) => [
      textAt(s, 'cac:TaxCategory', 'cbc:ID'),
      textAt(s, 'cac:TaxCategory', 'cbc:Percent'),
      textAt(s, 'cbc:TaxableAmount'),
      textAt(s, 'cbc:TaxAmount'),
    ]),
    [
      ['SR', '9', '200.00', '18.00'],
      ['SRLVG', '9', '50.00', '4.50'],
    ],
    'SR and SRLVG: each its own TaxSubtotal at 9%'
  );
  t.equal(
    textAt(srlvg, 'cac:TaxTotal', 'cbc:TaxAmount'),
    '22.50',
    'the TaxTotal: 18.00 + 4.50, both subtotals'
  );
  t.deepEqual(
    [
      'cbc:LineExtensionAmount',
      'cbc:TaxExclusiveAmount',
      'cbc:TaxInclusiveAmount',
      'cbc:PayableAmount',
    ].map((x) => textAt(srlvg, 'cac:LegalMonetaryTotal', x)),
    ['250.00', '250.00', '272.50', '272.50'],
    'the totals: 250.00 before GST, 272.50 with both codes’ GST'
  );

  // The customer-accounting statement, a pure function, at the rate it is
  // given (test 11: the rate on the original invoice's date).
  const statement = invoiceNowCustomerAccountingStatement;
  const U = (x: string) => parseUnits(x) as Units;
  t.equal(
    statement('invoice', U('12000'), 9),
    'Sale made under customer accounting. Customer to account for GST of SGD 1080.00.',
    'on an invoice: the paper’s sentence, 9% of 12,000 [S15 §11.21]'
  );
  t.equal(
    statement('invoice', U('12000'), 8),
    'Sale made under customer accounting. Customer to account for GST of SGD 960.00.',
    'at 8%: 960.00'
  );
  t.equal(
    statement('credit-note', U('-1000'), 9),
    'Customer accounting: Customer to account for output tax adjustment of -SGD 90.00 to IRAS.',
    'on a credit note: IRAS’s statement, the GST on a credit of 1,000 [S23 §9.5.2]'
  );
  t.equal(
    statement('credit-note', U('1000'), 9),
    statement('credit-note', U('-1000'), 9),
    'the base’s sign doesn’t matter'
  );
  t.equal(
    statement('invoice', U('10000.50'), 9),
    'Sale made under customer accounting. Customer to account for GST of SGD 900.05.',
    'the GST to the cent, half away from zero (900.045)'
  );
  // #120 ca-threshold (the verifier's S4 on its M4): more than one
  // assertion pins the rounding. A credit note's half-cent goes away from
  // zero too, and just under a half-cent goes down; 7% on .50 is a
  // half-cent; 8% never gives one on a whole-cent base, so a base below
  // the cent does (a document posted before WP1.1).
  // Mutations caught: truncation; rounding up; rounding the signed value.
  t.equal(
    statement('credit-note', U('-10000.50'), 9),
    'Customer accounting: Customer to account for output tax adjustment of -SGD 900.05 to IRAS.',
    'a credit note’s -900.045: -SGD 900.05, away from zero, never -900.04'
  );
  t.equal(
    statement('credit-note', U('-10000.49'), 9),
    'Customer accounting: Customer to account for output tax adjustment of -SGD 900.04 to IRAS.',
    'just under a half-cent, -900.0441: -SGD 900.04'
  );
  t.equal(
    statement('invoice', U('10000.50'), 7),
    'Sale made under customer accounting. Customer to account for GST of SGD 700.04.',
    'at 7%: 700.035 gives 700.04'
  );
  t.equal(
    statement('invoice', U('10000.0625'), 8),
    'Sale made under customer accounting. Customer to account for GST of SGD 800.01.',
    'at 8%, on a base below the cent: 800.005 gives 800.01'
  );
  // #120 sweep 6 (A6(b)): the file always states the GST, even 0.00, as
  // IRAS asks of every customer-accounting file; print states none then
  // (pdfEngine.ts caStatement). Mutation caught: a statement dropped at 0.
  t.equal(
    statement('invoice', U('0.05'), 9),
    'Sale made under customer accounting. Customer to account for GST of SGD 0.00.',
    'a GST under the half-cent: 0.00, stated (print states none)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 8. The SBDH around a real file                                      */
/* ------------------------------------------------------------------ */

const scopeOf = (envelope: Buffer, type: string) => {
  const text = envelope.toString('utf8');
  const m = new RegExp(
    `<Scope>\\s*<Type>${type}</Type>\\s*<InstanceIdentifier>([^<]*)</InstanceIdentifier>`
  ).exec(text);
  return m?.[1] ?? null;
};

test('8. the SBDH: DOCUMENT_UUID is cbc:UUID; a BillingReference doesn’t confuse it; two own UUIDs are refused (D-S4-2)', async (t) => {
  const fixed = {
    instanceIdentifier: '5a1e0002-0000-4000-8000-000000000001',
    creationDateTime: new Date('2026-12-01T00:00:00.000Z'),
  };
  const sale = await mapped(n.sale);
  const wrapped = wrapInSbdh(sale.xml, {
    senderPeppolId: PEPPOL,
    documentUuid: UUID.sale,
    documentType: sale.documentType,
    ...fixed,
  });
  t.equal(
    scopeOf(wrapped, 'DOCUMENT_UUID'),
    UUID.sale,
    'DOCUMENT_UUID = cbc:UUID'
  );
  t.ok(
    wrapped.includes(sale.xml.subarray(39)),
    'the file’s bytes inside, unchanged'
  );

  const note = await mapped(n.note);
  const noteText = note.xml.toString('utf8');
  // A BillingReference that names the original's UUID too.
  const nested = Buffer.from(
    noteText.replace(
      `<cbc:ID>${n.sale}</cbc:ID>`,
      `<cbc:ID>${n.sale}</cbc:ID>\n      <cbc:UUID>${UUID.sale}</cbc:UUID>`
    ),
    'utf8'
  );
  t.ok(
    nested.includes(`<cbc:UUID>${UUID.sale}</cbc:UUID>`),
    'the original’s UUID nested'
  );
  for (const [label, bytes] of [
    ['the credit note', note.xml],
    ['with the original’s UUID in its BillingReference', nested],
  ] as [string, Buffer][]) {
    const env = wrapInSbdh(bytes, {
      senderPeppolId: PEPPOL,
      documentUuid: UUID.note,
      documentType: 'CreditNote',
      ...fixed,
    });
    t.equal(scopeOf(env, 'DOCUMENT_UUID'), UUID.note, `${label}: its own UUID`);
  }
  t.throws(
    () =>
      wrapInSbdh(nested, {
        senderPeppolId: PEPPOL,
        documentUuid: UUID.sale,
        documentType: 'CreditNote',
        ...fixed,
      }),
    /own cbc:UUID/,
    'the original’s UUID is not the credit note’s'
  );
  const twice = Buffer.from(
    noteText.replace(
      `  <cbc:UUID>${UUID.note}</cbc:UUID>\n`,
      `  <cbc:UUID>${UUID.note}</cbc:UUID>\n  <cbc:UUID>${UUID.note}</cbc:UUID>\n`
    ),
    'utf8'
  );
  t.notOk(twice.equals(note.xml), 'a UBL with two own UUIDs');
  t.throws(
    () =>
      wrapInSbdh(twice, {
        senderPeppolId: PEPPOL,
        documentUuid: UUID.note,
        documentType: 'CreditNote',
        ...fixed,
      }),
    /own cbc:UUID \(.*, .*\) is not documentUuid/,
    'is refused (the verifier’s D-S4-2)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 9. The mapper's own refusals                                        */
/* ------------------------------------------------------------------ */

test('9. the mapper refuses a file that wouldn’t tally with the F5, and missing pinned inputs; it never adjusts', async (t) => {
  const { file } = await strict(n.rounding);
  const pinned = await pinnedFor(file);
  const refusal = (fn: () => unknown) => {
    try {
      fn();
      return null;
    } catch (err) {
      return err instanceof InvoiceNowMapError
        ? [err.code, err.message]
        : String(err);
    }
  };
  const off: InvoiceNowStrictLoaded['file'] = {
    ...file,
    parts: { ...file.parts, parts: file.parts.parts.map((p) => ({ ...p })) },
  };
  off.parts.parts[0].base += parseUnits('0.01') as Units;
  const r = refusal(() => invoiceNowSalesFile(off, pinned));
  t.equal(
    r?.[0],
    'INVOICENOW_F5_MISMATCH',
    'a part a cent off its lines: refused'
  );
  t.match(
    String(r?.[1]),
    /SR: lines add up to 30\.02, F5 part 30\.03/,
    'naming it'
  );
  for (const [label, edit, code] of [
    [
      'no Peppol ID',
      (p: Row) => (p.seller.peppolId = null),
      'INVOICENOW_PINNED_MISSING',
    ],
    ['no UEN', (p: Row) => (p.seller.uen = null), 'INVOICENOW_PINNED_MISSING'],
    [
      'no unit code',
      (p: Row) => (p.unitCodes.Unit = null),
      'INVOICENOW_PINNED_MISSING',
    ],
    [
      'a Peppol ID in another scheme',
      (p: Row) => (p.seller.peppolId = '0088:5790000000001'),
      'INVOICENOW_UNMAPPABLE',
    ],
  ] as [string, (p: Row) => void, string][]) {
    const p = {
      seller: { ...pinned.seller },
      unitCodes: { ...pinned.unitCodes },
    };
    edit(p as Row);
    t.equal(
      refusal(() => invoiceNowSalesFile(file, p))?.[0],
      code,
      `${label}: ${code}`
    );
  }
  t.ok(
    invoiceNowSalesFile(file, pinned).xml.length > 0,
    'the input itself still maps'
  );
  t.end();
});

test('10. D-S4-4: the rate check’s boundary: on a base of 1.00 at 9%, GST 0.09 + 2e-6 is posted at another rate; 0.09 + 1e-11 is not', (t) => {
  const line = (gst: string): InvoiceNowFileLine => ({
    line: 1,
    item: 'Sample Consulting (synthetic)',
    description: null,
    quantity: 1,
    unit: 'Unit',
    code: 'SR',
    rate: '1.00',
    base: parseUnits('1.00') as Units,
    gst: parseUnits(gst) as Units,
  });
  t.deepEqual(
    invoiceNowRateMismatches([line('0.090002')]),
    [
      {
        line: 1,
        code: 'SR',
        rate: 9,
        base: parseUnits('1.00'),
        gst: parseUnits('0.090002'),
      },
    ],
    'GST 0.09 + 2e-6 on 1.00: flagged, 2e-6 being over the millionth'
  );
  t.deepEqual(
    invoiceNowRateMismatches([line('0.09000000001')]),
    [],
    'GST 0.09 + 1e-11 on 1.00: not flagged, far under the millionth (the scan isn’t rounded)'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 11. #120 ibt048: IBT-048 and customer-accounting files              */
/* ------------------------------------------------------------------ */

/** The buyer's PartyTaxScheme (IBT-048), or undefined. */
const buyerTaxScheme = (root: XNode) =>
  at(root, 'cac:AccountingCustomerParty', 'cac:Party', 'cac:PartyTaxScheme');

/** Each TaxSubtotal: code, Percent, TaxableAmount, TaxAmount. */
const subtotalsOf = (root: XNode) =>
  kids(kid(root, 'cac:TaxTotal'), 'cac:TaxSubtotal').map((s) => [
    textAt(s, 'cac:TaxCategory', 'cbc:ID'),
    textAt(s, 'cac:TaxCategory', 'cbc:Percent'),
    textAt(s, 'cbc:TaxableAmount'),
    textAt(s, 'cbc:TaxAmount'),
  ]);

/** Each line: its code, Percent and LineExtensionAmount. */
const linesOf = (root: XNode) =>
  [...kids(root, 'cac:InvoiceLine'), ...kids(root, 'cac:CreditNoteLine')].map(
    (l) => [
      textAt(l, 'cac:Item', 'cac:ClassifiedTaxCategory', 'cbc:ID'),
      textAt(l, 'cac:Item', 'cac:ClassifiedTaxCategory', 'cbc:Percent'),
      textAt(l, 'cbc:LineExtensionAmount'),
    ]
  );

test('11. ibt048: IBT-048 is the signed number, never the party’s now; a signed SRCA-S document is mapped, SRCA-S at 0 and IRAS’s statement at the original invoice’s date rate; before 2019 no file', async (t) => {
  // IBT-048 on sales that aren't customer accounting: written when signed,
  // left out when not [R9 Annex B: optional on sales].
  // Mutations caught: IBT-048 read live from the party; always written.
  const gstOf = async (key: string) => {
    const root = readXml((await mapped(n[key])).xml);
    const scheme = buyerTaxScheme(root);
    return scheme
      ? [
          textAt(scheme, 'cbc:CompanyID'),
          textAt(scheme, 'cac:TaxScheme', 'cbc:ID'),
        ]
      : null;
  };
  const signed = [
    ['sale', 'M81234567Y'],
    ['note', 'M81234567Y'],
    ['srcaS', 'M81234567Y'],
    ['srcaNote', 'M81234567Y'],
  ];
  const unsigned = ['person', 'srlvg', 'unreasoned'];
  const check = async (label: string) => {
    for (const [key, number] of signed) {
      t.equal(
        (await strict(n[key])).file.partyGstRegistrationNumber,
        number,
        `${label}, ${key}: the input’s number, as signed`
      );
      t.deepEqual(
        await gstOf(key),
        [number, 'GST'],
        `${label}, ${key}: IBT-048 is the signed number, scheme GST`
      );
    }
    for (const key of unsigned) {
      t.equal(
        (await strict(n[key])).file.partyGstRegistrationNumber,
        null,
        `${label}, ${key}: none signed, none in the input`
      );
      t.equal(
        await gstOf(key),
        null,
        `${label}, ${key}: no PartyTaxScheme for the buyer`
      );
    }
  };
  await check('as posted');
  // The parties' numbers now: another for the buyer, one for the retail
  // customer, who had none at posting. The files don't move.
  await fyo.db.update('Party', { name: BUYER, taxId: 'M80000000A' });
  await fyo.db.update('Party', { name: RETAIL, taxId: 'M70000000B' });
  try {
    await check('the parties’ numbers changed since');
  } finally {
    await fyo.db.update('Party', { name: BUYER, taxId: 'M81234567Y' });
    await fyo.db.update('Party', { name: RETAIL, taxId: null });
  }

  // A signed SRCA-S invoice: IBT-048, SRCA-S at 0 on the subtotal and the
  // line, the F5 part as the subtotal, the statement in the Note at 9% for
  // a 2024+ date [S15 §11.21].
  // Mutation caught: the SRCA-S refusal kept for signed documents.
  const srca = await mapped(n.srcaS);
  const root = readXml(srca.xml);
  t.equal(
    textAt(root, 'cbc:Note'),
    'Sale made under customer accounting. Customer to account for GST of SGD 1080.00.',
    'srcaS: IBT-022, IRAS’s statement, 9% of 12,000.00'
  );
  t.deepEqual(
    subtotalsOf(root),
    [['SRCA-S', '0', '12000.00', '0.00']],
    'srcaS: one TaxSubtotal, SRCA-S at 0 (IBT-118, IBT-119)'
  );
  t.deepEqual(
    linesOf(root),
    [['SRCA-S', '0', '12000.00']],
    'srcaS: its line SRCA-S at 0 (IBT-151, IBT-152)'
  );
  t.deepEqual(
    [
      textAt(root, 'cac:TaxTotal', 'cbc:TaxAmount'),
      textAt(root, 'cac:LegalMonetaryTotal', 'cbc:TaxExclusiveAmount'),
      textAt(root, 'cac:LegalMonetaryTotal', 'cbc:TaxInclusiveAmount'),
      textAt(root, 'cac:LegalMonetaryTotal', 'cbc:PayableAmount'),
    ],
    ['0.00', '12000.00', '12000.00', '12000.00'],
    'srcaS: no GST in the totals, as IRAS’s Example 35'
  );
  const srcaFile = (await strict(n.srcaS)).file;
  t.deepEqual(
    srcaFile.parts.parts
      .filter((p) => p.code)
      .map((p) => [p.code, formatUnits(p.base, 2), formatUnits(p.gst, 2)]),
    [['SRCA-S', '12000.00', '0.00']],
    'srcaS: the F5 part, Box 1’s value and no output tax for the supplier, is the subtotal'
  );
  t.deepEqual(
    invoiceNowRateMismatches(srcaFile.lines),
    [],
    'srcaS: no rate mismatch, SRCA-S at 0% (the verifier’s S4 check accepts it)'
  );

  // Beside an SR line: both parts, the statement on the SRCA-S part only.
  const mixed = readXml((await mapped(n.srcaMixed)).xml);
  t.deepEqual(
    [textAt(mixed, 'cbc:Note'), subtotalsOf(mixed)],
    [
      'Sale made under customer accounting. Customer to account for GST of SGD 990.00.',
      [
        ['SR', '9', '400.00', '36.00'],
        ['SRCA-S', '0', '11000.00', '0.00'],
      ],
    ],
    'srcaMixed: SR at 9 beside SRCA-S at 0; the statement 9% of 11,000.00 only'
  );

  // A 2023 sale: 8%.
  // Mutation caught: the statement's rate fixed at 9%.
  const y2023 = readXml((await mapped(n.srca2023)).xml);
  t.deepEqual(
    [textAt(y2023, 'cbc:IssueDate'), textAt(y2023, 'cbc:Note')],
    [
      '2023-06-20',
      'Sale made under customer accounting. Customer to account for GST of SGD 960.00.',
    ],
    'srca2023: the rate on its date, 8% of 12,000.00'
  );

  // Credit notes: the reason, then IRAS's statement for a credit given
  // [S23 §9.5.2], at the original's date rate, in the one Note PINT SG
  // allows (ibr-sr-51).
  // Mutations caught: the reason dropped; the statement on the note's own
  // date.
  const note = readXml((await mapped(n.srcaNote)).xml);
  t.equal(
    textAt(note, 'cbc:Note'),
    'Synthetic unit of prescribed goods returned. Customer accounting: Customer to account for output tax adjustment of -SGD 540.00 to IRAS.',
    'srcaNote: its reason, then the statement, 9% of 6,000.00 credited'
  );
  t.equal(kids(note, 'cbc:Note').length, 1, 'srcaNote: one Note');
  t.deepEqual(
    [subtotalsOf(note), linesOf(note)],
    [[['SRCA-S', '0', '6000.00', '0.00']], [['SRCA-S', '0', '6000.00']]],
    'srcaNote: SRCA-S at 0, magnitudes'
  );
  const note2023 = readXml((await mapped(n.srca2023Note)).xml);
  t.deepEqual(
    [
      textAt(note2023, 'cbc:IssueDate'),
      textAt(
        note2023,
        'cac:BillingReference',
        'cac:InvoiceDocumentReference',
        'cbc:IssueDate'
      ),
      textAt(note2023, 'cbc:Note'),
    ],
    [
      '2026-05-23',
      '2023-06-20',
      'Synthetic unit returned from the 2023 delivery. Customer accounting: Customer to account for output tax adjustment of -SGD 80.00 to IRAS.',
    ],
    'srca2023Note: dated 2026, the GST on its credit at its original’s 8%, not 9%'
  );
  const noteFile = (await strict(n.srcaNote)).file;
  const pinned = await pinnedFor(noteFile);
  t.equal(
    textAt(
      readXml(
        invoiceNowSalesFile(
          { ...noteFile, returnReason: 'Synthetic unit returned.' },
          pinned
        ).xml
      ),
      'cbc:Note'
    ),
    'Synthetic unit returned. Customer accounting: Customer to account for output tax adjustment of -SGD 540.00 to IRAS.',
    'a reason ending in a full stop gets no second one'
  );
  // #120 ca-threshold, the verifier's S4-3: a trailing ":", ";" or ","
  // gives way to the full stop; "…" or "..." gets none.
  // Mutation caught: noteOf keeping a trailing ":".
  const noteWith = (returnReason: string, file = noteFile, pins = pinned) =>
    textAt(
      readXml(invoiceNowSalesFile({ ...file, returnReason }, pins).xml),
      'cbc:Note'
    );
  const CA =
    'Customer accounting: Customer to account for output tax adjustment of -SGD 540.00 to IRAS.';
  t.deepEqual(
    [
      'Synthetic unit returned:',
      'Synthetic unit returned;',
      'Synthetic unit returned,',
      'Synthetic unit returned : ',
      'Synthetic unit returned, ;',
      'Synthetic unit returned…',
      'Synthetic unit returned...',
      'Synthetic unit returned?:',
      'Returned: see unit 2',
    ].map((r) => noteWith(r)),
    [
      `Synthetic unit returned. ${CA}`,
      `Synthetic unit returned. ${CA}`,
      `Synthetic unit returned. ${CA}`,
      `Synthetic unit returned. ${CA}`,
      `Synthetic unit returned. ${CA}`,
      `Synthetic unit returned… ${CA}`,
      `Synthetic unit returned... ${CA}`,
      `Synthetic unit returned? ${CA}`,
      `Returned: see unit 2. ${CA}`,
    ],
    'a trailing ":", ";" or "," (and the spaces around it) gives way to the full stop; "…" and "..." get none; a colon inside stays'
  );
  t.equal(
    noteWith(' : '),
    CA,
    'a reason of those marks alone: the statement alone, never ". Customer accounting"'
  );
  const srNote = (await strict(n.note)).file;
  t.equal(
    noteWith(
      'Synthetic advisory not delivered:',
      srNote,
      await pinnedFor(srNote)
    ),
    'Synthetic advisory not delivered:',
    'no statement (not customer accounting): the reason as signed, so only an SRCA-S credit note’s bytes can change'
  );
  // #120 sweep 6 (B5): a reason with no letter or digit is noted beside
  // the file, REASON_WITHOUT_WORDS, never refused; the bytes are the same.
  // Mutations caught: the note not pushed; pushed for a reason with words.
  const wordless = (returnReason: string, file = noteFile, pins = pinned) =>
    invoiceNowSalesFile({ ...file, returnReason }, pins)
      .notes.filter((x) => x.code === 'REASON_WITHOUT_WORDS')
      .map((x) => x.text);
  const askOwner =
    'Check with the owner whether to correct the credit note before the file goes to the Access Point.';
  t.deepEqual(
    [wordless(' : '), wordless(':;,')],
    [
      [
        `The credit note’s reason, " : ", has no words, so its Note carries the customer-accounting statement alone. ${askOwner}`,
      ],
      [
        `The credit note’s reason, ":;,", has no words, so its Note carries the customer-accounting statement alone. ${askOwner}`,
      ],
    ],
    'an SRCA-S credit note with a reason of marks alone: noted, the statement alone'
  );
  const srPins = await pinnedFor(srNote);
  t.equal(
    noteWith(':;,', srNote, srPins),
    ':;,',
    'an ordinary credit note: the marks as signed'
  );
  t.deepEqual(
    wordless(':;,', srNote, srPins),
    [
      `The credit note’s reason, ":;,", has no words, so its Note is those marks alone. ${askOwner}`,
    ],
    'and noted, those marks alone'
  );
  t.deepEqual(
    [
      wordless('Returned: see unit 2'),
      wordless('Synthetic unit returned…'),
      wordless('#2'),
      wordless('Synthetic advisory not delivered:', srNote, srPins),
    ],
    [[], [], [], []],
    'a reason with a letter or a digit: no such note'
  );
  t.equal(
    invoiceNowSalesFile(
      { ...noteFile, returnReason: ' : ' },
      pinned
    ).xml.equals(
      invoiceNowSalesFile({ ...noteFile, returnReason: ':' }, pinned).xml
    ),
    true,
    'the note changes no byte: " : " and ":" give the same file'
  );
  t.deepEqual(
    [
      invoiceNowCustomerAccountingRateDate(srcaFile),
      invoiceNowCustomerAccountingRateDate((await strict(n.srca2023Note)).file),
      invoiceNowCustomerAccountingRateDate({
        ...noteFile,
        original: { name: n.srcaS, date: null },
      }),
    ],
    ['2026-05-09', '2023-06-20', '2026-05-22'],
    'the rate date: an invoice’s own, a credit note’s original’s, its own when the original’s is unknown (as print)'
  );

  // Before customer accounting began (1 Jan 2019): no rate, so no file,
  // in words.
  const refusal = (input: InvoiceNowFileInput) => {
    try {
      invoiceNowSalesFile(input, pinned);
      return null;
    } catch (err) {
      return err instanceof InvoiceNowMapError
        ? [err.code, err.message]
        : String(err);
    }
  };
  t.deepEqual(
    refusal({ ...srcaFile, date: '2018-12-31' }),
    [
      'INVOICENOW_UNMAPPABLE',
      `${n.srcaS}: it is a customer-accounting sale (SRCA-S), and its statement takes the GST rate on its date, 2018-12-31, before customer accounting began on 1 January 2019, when Pacioli states no rate (its print states none either). Check how the sale was accounted for with the owner or their accountant, so no file is made.`,
    ],
    'an SRCA-S invoice dated 2018-12-31: refused in words'
  );
  t.match(
    String(
      refusal({
        ...noteFile,
        original: { name: n.srcaS, date: '2018-06-15' },
      })?.[1]
    ),
    /the original invoice’s date, 2018-06-15, before customer accounting began/,
    'a credit note on a sale dated before 2019: refused, naming the original’s date'
  );
  t.equal(
    refusal({ ...srcaFile, date: '2019-01-01' }),
    null,
    'dated 1 Jan 2019: mapped (7%)'
  );
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});
