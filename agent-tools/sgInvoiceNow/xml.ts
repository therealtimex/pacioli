/**
 * #120 InvoiceNow 3b-5 (3b plan §5.2): a tiny, deterministic XML writer
 * for InvoiceNow files. Pure: no database, no clock, no network.
 *
 * - UTF-8 with no byte order mark, after a fixed XML declaration.
 * - A fixed namespace prefix set: the UBL document's own namespace as the
 *   default (Invoice-2 or CreditNote-2), `cac` and `cbc`; the SBDH's
 *   namespace is the default of its own envelope (sbdh.ts). Any other
 *   prefix is refused, so a file never invents one.
 * - `& < > " '` are escaped in text and in attribute values. A character
 *   XML 1.0 forbids (most C0 controls, U+FFFE, U+FFFF, a lone surrogate)
 *   is refused with its path, never dropped. A carriage return in text,
 *   and a tab, line feed or carriage return in an attribute, are written
 *   as character references, so a reader's normalisation can't change them.
 * - One fixed layout: each element on its own line, two spaces per level,
 *   text inline, an element with no content self-closed, and a final line
 *   feed. Attributes are written in the order given. Mixed content (text
 *   beside elements) can't be expressed, so no layout whitespace can leak
 *   into a value.
 *
 * The repo had no XML writer (Vietnam's e-invoice code only parses), and
 * package.json has no XML dependency, so this adds none.
 */

/** The namespaces an InvoiceNow file may use (UBL 2.1; the SBDH). */
export const XML_NAMESPACES = {
  Invoice: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  CreditNote: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  sbdh: 'http://www.unece.org/cefact/namespaces/StandardBusinessDocumentHeader',
} as const;

/** The only prefixes an element or attribute name may carry. */
const PREFIXES = new Set(['cac', 'cbc', 'xmlns']);

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

export type XmlAttribute = readonly [name: string, value: string];

export interface XmlElement {
  /** A name such as `Invoice`, `cbc:ID` or `cac:Party`. */
  name: string;
  /** Written in this order. */
  attributes?: readonly XmlAttribute[];
  /** Text, or child elements; none: a self-closed element. */
  content?: string | readonly XmlElement[];
}

export type UblDocumentType = 'Invoice' | 'CreditNote';

/** A value XML 1.0 can't carry, or a name outside the fixed set. */
export class XmlWriteError extends Error {
  constructor(readonly path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = 'XmlWriteError';
  }
}

/** An element: `el('cbc:ID', 'INV-1')`, `el('cac:Party', [...])`. */
export function el(
  name: string,
  content?: string | readonly XmlElement[],
  attributes?: readonly XmlAttribute[]
): XmlElement {
  return {
    name,
    ...(attributes?.length ? { attributes } : {}),
    ...(content === undefined ? {} : { content }),
  };
}

/** A UBL document's root, with its fixed namespace declarations. */
export function ublRoot(
  documentType: UblDocumentType,
  content: readonly XmlElement[]
): XmlElement {
  return el(documentType, content, [
    ['xmlns', XML_NAMESPACES[documentType]],
    ['xmlns:cac', XML_NAMESPACES.cac],
    ['xmlns:cbc', XML_NAMESPACES.cbc],
  ]);
}

const NAME = /^[A-Za-z_][A-Za-z0-9._-]*(?::[A-Za-z_][A-Za-z0-9._-]*)?$/;

function checkName(name: string, path: string): void {
  if (!NAME.test(name))
    throw new XmlWriteError(path, `"${name}" is not an XML name`);
  const colon = name.indexOf(':');
  if (colon >= 0 && !PREFIXES.has(name.slice(0, colon)))
    throw new XmlWriteError(
      path,
      `the prefix "${name.slice(0, colon)}" is not one of cac, cbc and xmlns`
    );
}

/**
 * Throws on the first character XML 1.0's Char production excludes:
 * U+0000 to U+0008, U+000B, U+000C, U+000E to U+001F, a lone surrogate,
 * U+FFFE and U+FFFF.
 */
function checkChars(value: string, path: string): void {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    let bad = false;
    if (c < 0x20) bad = c !== 0x9 && c !== 0xa && c !== 0xd;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
      else bad = true;
    } else if (c >= 0xdc00 && c <= 0xdfff) bad = true;
    else if (c === 0xfffe || c === 0xffff) bad = true;
    if (bad)
      throw new XmlWriteError(
        path,
        `character U+${c
          .toString(16)
          .toUpperCase()
          .padStart(4, '0')} at index ${i} is not allowed in XML 1.0`
      );
  }
}

const COMMON: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Text: the five, and a carriage return as a reference. */
export function escapeText(value: string, path = '(text)'): string {
  checkChars(value, path);
  return value.replace(/[&<>"'\r]/g, (ch) =>
    ch === '\r' ? '&#13;' : COMMON[ch]
  );
}

/** An attribute value: the five, and a tab, line feed or carriage return. */
export function escapeAttribute(value: string, path = '(attribute)'): string {
  checkChars(value, path);
  return value.replace(/[&<>"'\t\n\r]/g, (ch) =>
    ch === '\t'
      ? '&#9;'
      : ch === '\n'
      ? '&#10;'
      : ch === '\r'
      ? '&#13;'
      : COMMON[ch]
  );
}

function write(
  node: XmlElement,
  depth: number,
  path: string,
  out: string[]
): void {
  checkName(node.name, path);
  if (
    typeof node.content !== 'string' &&
    node.content !== undefined &&
    !Array.isArray(node.content)
  )
    throw new XmlWriteError(path, 'content is text or a list of elements');
  let open = `<${node.name}`;
  for (const [name, value] of node.attributes ?? []) {
    const at = `${path}@${name}`;
    checkName(name, at);
    if (typeof value !== 'string')
      throw new XmlWriteError(at, 'an attribute value is text');
    open += ` ${name}="${escapeAttribute(value, at)}"`;
  }
  const indent = '  '.repeat(depth);
  const content = node.content;
  if (typeof content === 'string') {
    out.push(`${indent}${open}>${escapeText(content, path)}</${node.name}>\n`);
    return;
  }
  if (!content || content.length === 0) {
    out.push(`${indent}${open}/>\n`);
    return;
  }
  out.push(`${indent}${open}>\n`);
  const seen = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const child of content)
    counts.set(child.name, (counts.get(child.name) ?? 0) + 1);
  for (const child of content) {
    const n = (seen.get(child.name) ?? 0) + 1;
    seen.set(child.name, n);
    const step =
      (counts.get(child.name) ?? 0) > 1 ? `${child.name}[${n}]` : child.name;
    write(child, depth + 1, `${path}/${step}`, out);
  }
  out.push(`${indent}</${node.name}>\n`);
}

/**
 * An element as text, at `depth` (two spaces a level), without the XML
 * declaration: each line ends with a line feed.
 */
export function xmlElementText(root: XmlElement, depth = 0): string {
  const out: string[] = [];
  write(root, depth, `/${root.name}`, out);
  return out.join('');
}

/** A document's bytes: the declaration, then the tree; UTF-8, no BOM. */
export function xmlBytes(root: XmlElement): Buffer {
  return Buffer.from(XML_DECLARATION + xmlElementText(root), 'utf8');
}
