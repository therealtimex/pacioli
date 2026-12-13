/**
 * #120 InvoiceNow 3b-5: the XML writer (agent-tools/sgInvoiceNow/xml.ts)
 * and the SBDH writer (sbdh.ts), both pure.
 *
 * - Escaping of each of & < > " ' in text and in an attribute; a carriage
 *   return, tab and line feed as references where a reader would change
 *   them.
 * - A character XML 1.0 forbids throws, naming its path; so does a prefix
 *   outside the fixed set.
 * - The lead's test (d) at the writer level: one tree gives byte-identical
 *   output twice, pinned by hand, with no BOM and no time in it.
 * - Two wraps of one file: different Transmission UUIDs and times, the
 *   same inner bytes (a substring check on the exact UBL bytes), and a
 *   DOCUMENT_UUID equal to the given UUID.
 * - The envelope's structure, written by hand from the slice-3 plan's §5
 *   table (nothing from IRAS's zip is copied).
 *
 * All names, numbers and identifiers are made up.
 */
import test from 'tape';
import { wrapInSbdh } from '../sgInvoiceNow/sbdh';
import {
  el,
  ublRoot,
  XML_DECLARATION,
  xmlBytes,
  xmlElementText,
  XmlElement,
  XmlWriteError,
} from '../sgInvoiceNow/xml';

const UUID = '3f1c2b9a-7d4e-4c1a-9b2f-6e5d4c3b2a10';
const SENDER = '0195:SGUEN202612345A';
const TIME_PATTERN = /\d{2}:\d{2}(?::\d{2})?/;

/** A small synthetic invoice tree, built afresh each call. */
function sampleTree(uuid = UUID): XmlElement {
  return ublRoot('Invoice', [
    el(
      'cbc:CustomizationID',
      'urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0'
    ),
    el('cbc:ProfileID', 'urn:peppol:bis:billing'),
    el('cbc:ID', 'SINV-1001'),
    el('cbc:UUID', uuid),
    el('cbc:IssueDate', '2026-05-04'),
    el('cbc:Note', 'Sample & Sons <synthetic>'),
    el('cac:InvoiceLine', [
      el('cbc:ID', '1'),
      el('cbc:InvoicedQuantity', '2', [['unitCode', 'C62']]),
      el('cbc:LineExtensionAmount', '200.00', [['currencyID', 'SGD']]),
      el('cac:Item', [el('cbc:Name', 'Sample service')]),
    ]),
    el('cac:Empty'),
  ]);
}

const EXPECTED_SAMPLE =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n' +
  '  <cbc:CustomizationID>urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0</cbc:CustomizationID>\n' +
  '  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>\n' +
  '  <cbc:ID>SINV-1001</cbc:ID>\n' +
  `  <cbc:UUID>${UUID}</cbc:UUID>\n` +
  '  <cbc:IssueDate>2026-05-04</cbc:IssueDate>\n' +
  '  <cbc:Note>Sample &amp; Sons &lt;synthetic&gt;</cbc:Note>\n' +
  '  <cac:InvoiceLine>\n' +
  '    <cbc:ID>1</cbc:ID>\n' +
  '    <cbc:InvoicedQuantity unitCode="C62">2</cbc:InvoicedQuantity>\n' +
  '    <cbc:LineExtensionAmount currencyID="SGD">200.00</cbc:LineExtensionAmount>\n' +
  '    <cac:Item>\n' +
  '      <cbc:Name>Sample service</cbc:Name>\n' +
  '    </cac:Item>\n' +
  '  </cac:InvoiceLine>\n' +
  '  <cac:Empty/>\n' +
  '</Invoice>\n';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function throwsWrite(
  t: test.Test,
  fn: () => unknown,
  path: string,
  what: string
) {
  try {
    fn();
    t.fail(`${what}: no error`);
  } catch (err) {
    t.ok(err instanceof XmlWriteError, `${what}: an XmlWriteError`);
    t.equal((err as XmlWriteError).path, path, `${what}: names ${path}`);
  }
}

test('escaping: each special character in text and in an attribute', (t) => {
  for (const [ch, ref] of [
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ["'", '&apos;'],
  ]) {
    t.equal(
      xmlElementText(el('cbc:Note', `a${ch}b`)),
      `<cbc:Note>a${ref}b</cbc:Note>\n`,
      `${ch} in text`
    );
    t.equal(
      xmlElementText(el('cbc:ID', 'x', [['schemeID', `a${ch}b`]])),
      `<cbc:ID schemeID="a${ref}b">x</cbc:ID>\n`,
      `${ch} in an attribute`
    );
  }
  t.equal(
    xmlElementText(el('cbc:Note', 'one\r\ntwo\tthree')),
    '<cbc:Note>one&#13;\ntwo\tthree</cbc:Note>\n',
    'a carriage return in text is a reference; a line feed and tab stay'
  );
  t.equal(
    xmlElementText(el('cbc:ID', 'x', [['schemeID', 'a\tb\nc\rd']])),
    '<cbc:ID schemeID="a&#9;b&#10;c&#13;d">x</cbc:ID>\n',
    'a tab, line feed and carriage return in an attribute are references'
  );
  t.equal(
    xmlElementText(el('cbc:Name', 'Café 東京 😀 \u0085')),
    '<cbc:Name>Café 東京 😀 \u0085</cbc:Name>\n',
    'other characters, a surrogate pair and a C1 control pass as they are'
  );
  t.equal(
    xmlElementText(
      el('cbc:ID', 'x', [
        ['b', '2'],
        ['a', '1'],
      ])
    ),
    '<cbc:ID b="2" a="1">x</cbc:ID>\n',
    'attributes in the order given'
  );
  t.end();
});

test('a character XML 1.0 forbids throws with its path, in text and in an attribute', (t) => {
  const deep = (name: string, attr?: string) =>
    ublRoot('Invoice', [
      el('cac:InvoiceLine', [el('cbc:ID', '1')]),
      el('cac:InvoiceLine', [
        el('cbc:ID', '2'),
        el('cac:Item', [
          el(
            'cbc:Name',
            name,
            attr === undefined ? [] : [['languageID', attr]]
          ),
        ]),
      ]),
    ]);
  const path = '/Invoice/cac:InvoiceLine[2]/cac:Item/cbc:Name';
  for (const [bad, label] of [
    ['\u0000', 'U+0000'],
    ['\u0001', 'U+0001'],
    ['\u000B', 'U+000B'],
    ['\u001F', 'U+001F'],
    ['\uFFFE', 'U+FFFE'],
    ['\uFFFF', 'U+FFFF'],
    ['\uD800', 'a lone high surrogate'],
    ['\uDC00', 'a lone low surrogate'],
  ]) {
    throwsWrite(t, () => xmlBytes(deep(`a${bad}b`)), path, `${label} in text`);
    throwsWrite(
      t,
      () => xmlBytes(deep('ok', `a${bad}b`)),
      `${path}@languageID`,
      `${label} in an attribute`
    );
  }
  try {
    xmlBytes(deep('a\u0001b'));
  } catch (err) {
    t.match(
      (err as Error).message,
      /U\+0001 at index 1 is not allowed in XML 1\.0/,
      'the message names the character and where'
    );
  }
  throwsWrite(
    t,
    () => xmlBytes(ublRoot('Invoice', [el('ext:UBLExtensions', 'x')])),
    '/Invoice/ext:UBLExtensions',
    'a prefix outside cac, cbc and xmlns'
  );
  throwsWrite(
    t,
    () => xmlBytes(ublRoot('Invoice', [el('cbc:Bad Name', 'x')])),
    '/Invoice/cbc:Bad Name',
    'a name that is not an XML name'
  );
  t.end();
});

test('the lead’s test (d), writer level: the same tree gives byte-identical output, pinned, with no BOM and no time', async (t) => {
  const first = xmlBytes(sampleTree());
  await pause(15);
  const second = xmlBytes(sampleTree());
  t.ok(first.equals(second), 'byte-identical twice');
  t.equal(first.toString('utf8'), EXPECTED_SAMPLE, 'the exact bytes, by hand');
  t.deepEqual(
    [...first.subarray(0, 5)],
    [...Buffer.from('<?xml')],
    'no byte order mark: it starts with the declaration'
  );
  t.notOk(TIME_PATTERN.test(first.toString('utf8')), 'no time of day in it');
  t.notOk(
    first.toString('utf8').includes(new Date().toISOString().slice(0, 10)),
    'not today’s date either'
  );
  t.end();
});

test('two wraps of one file: fresh Transmission UUIDs and times, the same inner bytes, DOCUMENT_UUID the given UUID', async (t) => {
  const ubl = xmlBytes(sampleTree());
  const copy = Buffer.from(ubl);
  const inner = ubl.subarray(XML_DECLARATION.length);
  const options = {
    senderPeppolId: SENDER,
    documentUuid: UUID,
    documentType: 'Invoice' as const,
  };
  const a = wrapInSbdh(ubl, options).toString('utf8');
  await pause(15);
  const b = wrapInSbdh(ubl, options).toString('utf8');
  const field = (xml: string, re: RegExp) => re.exec(xml)?.[1];
  const instance =
    /<DocumentIdentification>[\s\S]*?<InstanceIdentifier>([^<]+)<\/InstanceIdentifier>/;
  const time = /<CreationDateAndTime>([^<]+)<\/CreationDateAndTime>/;
  const docUuid =
    /<Type>DOCUMENT_UUID<\/Type>\s*<InstanceIdentifier>([^<]+)<\/InstanceIdentifier>/;
  t.notEqual(
    field(a, instance),
    field(b, instance),
    'different Transmission UUIDs'
  );
  t.match(field(a, instance) ?? '', /^[0-9a-f-]{36}$/, 'a UUID');
  t.notEqual(field(a, instance), UUID, 'not the document’s UUID');
  t.notEqual(field(a, time), field(b, time), 'different creation times');
  t.match(
    field(a, time) ?? '',
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/,
    'UTC'
  );
  for (const [x, label] of [
    [a, 'first'],
    [b, 'second'],
  ] as const) {
    t.ok(
      Buffer.from(x, 'utf8').includes(inner),
      `${label}: the exact UBL bytes after the declaration are inside`
    );
    t.equal(
      field(x, docUuid),
      UUID,
      `${label}: DOCUMENT_UUID is the given UUID`
    );
    t.notOk(x.includes('COUNTRY_C1'), `${label}: no COUNTRY_C1`);
  }
  t.ok(ubl.equals(copy), 'the stored UBL bytes are unchanged by the wraps');
  t.notOk(
    TIME_PATTERN.test(inner.toString('utf8')),
    'the time is only in the envelope'
  );
  t.end();
});

test('the envelope’s structure and values, from the slice-3 plan’s §5 table', (t) => {
  const note = xmlBytes(
    ublRoot('CreditNote', [el('cbc:ID', 'SINV-1002'), el('cbc:UUID', UUID)])
  );
  const wrapped = wrapInSbdh(note, {
    senderPeppolId: SENDER,
    documentUuid: UUID,
    documentType: 'CreditNote',
    instanceIdentifier: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    creationDateTime: new Date('2026-11-27T07:31:17.874Z'),
  }).toString('utf8');
  const expected =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<StandardBusinessDocument xmlns="http://www.unece.org/cefact/namespaces/StandardBusinessDocumentHeader">\n' +
    '  <StandardBusinessDocumentHeader>\n' +
    '    <HeaderVersion>1.0</HeaderVersion>\n' +
    '    <Sender>\n' +
    '      <Identifier Authority="iso6523-actorid-upis">0195:SGUEN202612345A</Identifier>\n' +
    '    </Sender>\n' +
    '    <Receiver>\n' +
    '      <Identifier Authority="iso6523-actorid-upis">IRAS</Identifier>\n' +
    '    </Receiver>\n' +
    '    <DocumentIdentification>\n' +
    '      <Standard>urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2</Standard>\n' +
    '      <TypeVersion>2.1</TypeVersion>\n' +
    '      <InstanceIdentifier>0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d</InstanceIdentifier>\n' +
    '      <Type>CreditNote</Type>\n' +
    '      <CreationDateAndTime>2026-11-27T07:31:17.874Z</CreationDateAndTime>\n' +
    '    </DocumentIdentification>\n' +
    '    <BusinessScope>\n' +
    '      <Scope>\n' +
    '        <Type>DOCUMENTID</Type>\n' +
    '        <InstanceIdentifier>urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2::CreditNote##urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0::2.1</InstanceIdentifier>\n' +
    '      </Scope>\n' +
    '      <Scope>\n' +
    '        <Type>PROCESSID</Type>\n' +
    '        <InstanceIdentifier>urn:peppol:bis:billing</InstanceIdentifier>\n' +
    '      </Scope>\n' +
    '      <Scope>\n' +
    '        <Type>DOCUMENT_UUID</Type>\n' +
    `        <InstanceIdentifier>${UUID}</InstanceIdentifier>\n` +
    '      </Scope>\n' +
    '    </BusinessScope>\n' +
    '  </StandardBusinessDocumentHeader>\n' +
    note.subarray(XML_DECLARATION.length).toString('utf8') +
    '</StandardBusinessDocument>\n';
  t.equal(wrapped, expected, 'the whole envelope, by hand');
  const invoice = wrapInSbdh(xmlBytes(sampleTree()), {
    senderPeppolId: SENDER,
    documentUuid: UUID,
    documentType: 'Invoice',
  }).toString('utf8');
  t.ok(
    invoice.includes(
      '<InstanceIdentifier>urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice##urn:peppol:pint:billing-1@sg-1:LocalTaxInvoice:sg:1.0::2.1</InstanceIdentifier>'
    ),
    'an invoice’s DOCUMENTID'
  );
  t.ok(
    invoice.includes(
      '<Standard>urn:oasis:names:specification:ubl:schema:xsd:Invoice-2</Standard>'
    ) && invoice.includes('<Type>Invoice</Type>'),
    'an invoice’s Standard and Type'
  );
  t.end();
});

test('a wrap refuses a UBL that is not the named document', (t) => {
  const ubl = xmlBytes(sampleTree());
  const ok = {
    senderPeppolId: SENDER,
    documentUuid: UUID,
    documentType: 'Invoice' as const,
  };
  for (const [label, bytes, options, words] of [
    [
      'another UUID',
      ubl,
      { ...ok, documentUuid: '11111111-2222-4333-8444-555555555555' },
      /cbc:UUID/,
    ],
    [
      'another type',
      ubl,
      { ...ok, documentType: 'CreditNote' as const },
      /not a CreditNote/,
    ],
    [
      'a byte order mark',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ubl]),
      ok,
      /declaration/,
    ],
    [
      'a sender without a scheme',
      ubl,
      { ...ok, senderPeppolId: 'SGUEN202612345A' },
      /scheme/,
    ],
    [
      'an injected Transmission UUID that is not one',
      ubl,
      { ...ok, instanceIdentifier: 'fixed' },
      /instanceIdentifier/,
    ],
  ] as const) {
    try {
      wrapInSbdh(bytes, options);
      t.fail(`${label}: wrapped`);
    } catch (err) {
      t.match((err as Error).message, words, `${label}: refused`);
    }
  }
  t.end();
});

test('the wrap reads the root’s own cbc:UUID, not a BillingReference’s before or after it', (t) => {
  const ORIGINAL = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
  const reference = el('cac:BillingReference', [
    el('cac:InvoiceDocumentReference', [
      el('cbc:ID', 'SINV-1001'),
      el('cbc:UUID', ORIGINAL),
    ]),
  ]);
  const own = el('cbc:UUID', UUID);
  for (const [label, children] of [
    ['before', [el('cbc:ID', 'SINV-1002'), reference, own]],
    ['after', [el('cbc:ID', 'SINV-1002'), own, reference]],
  ] as const) {
    const note = xmlBytes(ublRoot('CreditNote', children));
    const options = {
      senderPeppolId: SENDER,
      documentType: 'CreditNote' as const,
    };
    const wrapped = wrapInSbdh(note, {
      ...options,
      documentUuid: UUID,
    }).toString('utf8');
    t.ok(
      wrapped.includes(
        `<Type>DOCUMENT_UUID</Type>\n        <InstanceIdentifier>${UUID}</InstanceIdentifier>`
      ),
      `${label}: wrapped with the document’s own UUID`
    );
    try {
      wrapInSbdh(note, { ...options, documentUuid: ORIGINAL });
      t.fail(`${label}: wrapped under the original’s UUID`);
    } catch (err) {
      t.match(
        (err as Error).message,
        /own cbc:UUID \(3f1c2b9a-[^)]*\) is not documentUuid/,
        `${label}: the original’s UUID is refused`
      );
    }
  }
  const none = xmlBytes(
    ublRoot('CreditNote', [el('cbc:ID', 'SINV-1003'), reference])
  );
  try {
    wrapInSbdh(none, {
      senderPeppolId: SENDER,
      documentType: 'CreditNote',
      documentUuid: ORIGINAL,
    });
    t.fail('a UBL with only a nested UUID was wrapped');
  } catch (err) {
    t.match((err as Error).message, /own cbc:UUID \(none\)/, 'no own UUID');
  }
  t.end();
});
