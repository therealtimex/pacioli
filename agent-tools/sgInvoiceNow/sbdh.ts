/**
 * #120 InvoiceNow 3b-5 (3b plan §6): the SBDH envelope for one file sent to
 * IRAS, as a pure writer. Pacioli sends nothing (decision A): the envelope
 * is for an owner whose Access Point wants a complete package, and for the
 * validation harness (3e), whose IRAS rules test absolute SBDH paths.
 *
 * - The stored artifact is the bare UBL. A wrap embeds its bytes exactly
 *   as given (after its XML declaration, which can't appear inside another
 *   document) and never changes them.
 * - Every wrap gets a fresh Transmission UUID (`randomUUID()`) and a fresh
 *   UTC creation time, unless a test injects them. Neither is stored or
 *   hashed: two wraps of one file are two envelopes around one document.
 *
 * The values come from the slice-3 plan's §5 table, which quotes IRAS's
 * example `B_invoice.xml` [R7] and TX2 §5.1 to §5.5 [R8]. Nothing from
 * IRAS's zip is copied here (the lead's interim rule).
 */
import { randomUUID } from 'crypto';
import {
  el,
  UblDocumentType,
  XML_DECLARATION,
  XML_NAMESPACES,
  xmlElementText,
  XmlElement,
} from './xml';

/** PINT SG's CustomizationID for a Type 2 file (slice-3 plan §1.1). */
export const PINT_SG_CUSTOMIZATION =
  'urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0';
/** The sales ProfileID (slice-3 plan §1.1; §5 table, PROCESSID). */
export const PINT_SG_SALES_PROFILE = 'urn:peppol:bis:billing';
/** The participant identifier scheme (§5 table, Sender [R8 §5.5]). */
export const SBDH_AUTHORITY = 'iso6523-actorid-upis';
/** §5 table, Receiver [R7; IRASC5-002]. */
export const SBDH_IRAS_RECEIVER = 'IRAS';

export interface SbdhOptions {
  /** The company's Peppol ID with its scheme, e.g. `0195:SGUEN…`. */
  senderPeppolId: string;
  /** The document's `cbc:UUID`. */
  documentUuid: string;
  documentType: UblDocumentType;
  /** Tests only: the Transmission UUID; otherwise fresh per wrap. */
  instanceIdentifier?: string;
  /** Tests only: the creation time; otherwise now, in UTC. */
  creationDateTime?: Date;
}

/** The DOCUMENTID scope's value for a UBL type (§5 table [R7]). */
export function sbdhDocumentId(documentType: UblDocumentType): string {
  return `${XML_NAMESPACES[documentType]}::${documentType}##${PINT_SG_CUSTOMIZATION}::2.1`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function scope(type: string, instance: string): XmlElement {
  return el('Scope', [el('Type', type), el('InstanceIdentifier', instance)]);
}

/** The header, as IRAS's single-file example orders it [R7]. */
function header(o: Required<SbdhOptions>): XmlElement {
  return el('StandardBusinessDocumentHeader', [
    // The SBDH standard's version; the §5 table doesn't list it, and the
    // header requires it (inferred from the SBDH standard).
    el('HeaderVersion', '1.0'),
    // §5 table: the submitter's Peppol ID; it "must match the Supplier
    // Endpoint ID (for sales documents)" [R8 §5.5; IRASC5-102 (warning)].
    el('Sender', [
      el('Identifier', o.senderPeppolId, [['Authority', SBDH_AUTHORITY]]),
    ]),
    // §5 table: `IRAS` [R7; IRASC5-002]. The Authority is the sender's,
    // as the table gives it for the sender only (inferred).
    el('Receiver', [
      el('Identifier', SBDH_IRAS_RECEIVER, [['Authority', SBDH_AUTHORITY]]),
    ]),
    el('DocumentIdentification', [
      // §5 table: the UBL Standard, TypeVersion and Type [R7].
      el('Standard', XML_NAMESPACES[o.documentType]),
      el('TypeVersion', '2.1'),
      // §5 table: the Transmission UUID, new for every envelope
      // [R8 §5.4; IRASC5-003].
      el('InstanceIdentifier', o.instanceIdentifier),
      el('Type', o.documentType),
      // §5 table: UTC, e.g. 2026-11-27T07:31:17.874Z [R7; IRASC5-004].
      el('CreationDateAndTime', o.creationDateTime.toISOString()),
    ]),
    el('BusinessScope', [
      // §5 table: DOCUMENTID [R7].
      scope('DOCUMENTID', sbdhDocumentId(o.documentType)),
      // §5 table: PROCESSID, the sales ProfileID [R7].
      scope('PROCESSID', PINT_SG_SALES_PROFILE),
      // §5 table: the Document UUID (= cbc:UUID) [R7; R8 §5.3], spelled as
      // TX2 §5.3 and IRAS's bulk examples write it (the table's note; the
      // single-file example writes Document_UUID). No COUNTRY_C1: absent
      // from every IRAS-bound example [R7].
      scope('DOCUMENT_UUID', o.documentUuid),
    ]),
  ]);
}

/**
 * The text of each direct child of the document's root named `child`, in
 * the writer's output (xml.ts: no comments, processing instructions or
 * CDATA, and text never holds a raw `<`). A nested one, such as a
 * BillingReference's `cbc:UUID`, is not the document's own.
 */
function rootChildText(xml: string, child: string): string[] {
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)(?:\s[^>]*?)?(\/?)>/g;
  const found: string[] = [];
  let depth = 0;
  let start = -1;
  for (let m = tag.exec(xml); m; m = tag.exec(xml)) {
    const [whole, closing, name, selfClosing] = m;
    if (closing) {
      depth -= 1;
      if (depth === 1 && start >= 0 && name === child) {
        found.push(xml.slice(start, m.index));
        start = -1;
      }
      continue;
    }
    if (selfClosing) continue;
    if (depth === 1 && name === child) start = m.index + whole.length;
    depth += 1;
  }
  return found;
}

/**
 * `ublBytes` wrapped in the SBDH for IRAS. The UBL must be this writer's
 * (xml.ts): its declaration, then its root, of `documentType`, whose own
 * `cbc:UUID` (a direct child of the root) equals `documentUuid`; anything else is refused, so the
 * envelope can't name another document. The UBL bytes are embedded as
 * they are, and the input isn't changed.
 */
export function wrapInSbdh(ublBytes: Uint8Array, options: SbdhOptions): Buffer {
  const { senderPeppolId, documentUuid, documentType } = options;
  if (documentType !== 'Invoice' && documentType !== 'CreditNote')
    throw new Error('wrapInSbdh: documentType is Invoice or CreditNote.');
  if (typeof senderPeppolId !== 'string' || !/^\d{4}:\S+$/.test(senderPeppolId))
    throw new Error(
      'wrapInSbdh: senderPeppolId is a Peppol ID with its four-digit scheme, e.g. 0195:…'
    );
  if (typeof documentUuid !== 'string' || !UUID.test(documentUuid))
    throw new Error('wrapInSbdh: documentUuid is the document’s UUID.');
  const instanceIdentifier = options.instanceIdentifier ?? randomUUID();
  if (!UUID.test(instanceIdentifier))
    throw new Error('wrapInSbdh: instanceIdentifier is a UUID.');
  const creationDateTime = options.creationDateTime ?? new Date();
  if (Number.isNaN(+creationDateTime))
    throw new Error('wrapInSbdh: creationDateTime is a valid time.');

  const bytes = Buffer.from(
    ublBytes.buffer,
    ublBytes.byteOffset,
    ublBytes.byteLength
  );
  const declaration = Buffer.from(XML_DECLARATION, 'utf8');
  if (!bytes.subarray(0, declaration.length).equals(declaration))
    throw new Error(
      'wrapInSbdh: the UBL must start with the writer’s XML declaration (no byte order mark).'
    );
  const body = bytes.subarray(declaration.length);
  const text = body.toString('utf8');
  if (!text.startsWith(`<${documentType} `))
    throw new Error(`wrapInSbdh: the UBL is not a ${documentType}.`);
  const uuids = rootChildText(text, 'cbc:UUID');
  if (uuids.length !== 1 || uuids[0] !== documentUuid)
    throw new Error(
      `wrapInSbdh: the UBL's own cbc:UUID (${
        uuids.join(', ') || 'none'
      }) is not documentUuid.`
    );

  const open = `${XML_DECLARATION}<StandardBusinessDocument xmlns="${XML_NAMESPACES.sbdh}">\n`;
  const head = xmlElementText(
    header({
      senderPeppolId,
      documentUuid,
      documentType,
      instanceIdentifier,
      creationDateTime,
    }),
    1
  );
  return Buffer.concat([
    Buffer.from(open + head, 'utf8'),
    body,
    Buffer.from('</StandardBusinessDocument>\n', 'utf8'),
  ]);
}
