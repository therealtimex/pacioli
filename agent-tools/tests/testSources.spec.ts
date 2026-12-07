/**
 * Source files on drafts (#36) on a synthetic company served over HTTP:
 * attach_source, detach_source, list_sources; the files' checks (type by
 * content, HTML and SVG refused, size); storage by hash in the data folder;
 * the approver-only file route and its headers; the larger body limit for
 * attach_source alone. Every file is made here (a PDF drawn with pdf-lib, a
 * 1×1 PNG, small XML and CSV): no real documents.
 *
 * The files are rows of the document's `sourceFiles` table (core-dev-2's
 * SourceFileLink, master fb25e44c), signed in content shape 4: a source
 * changed after the approval request makes the approval stale.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { configAuditName } from '../auditLog';
import { invokeAgentTool } from '../invoke';
import {
  checkContent,
  childTableLinks,
  sourceFilesFor,
} from '../sources/store';

const APPROVER_TOKEN = 'test-approver-token-sources-0123456789';
const AGENT_TOKEN = 'test-agent-token-sources-0123456789abc';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-sources-'));
const dbPath = path.join(tmpDir, 'sources.books.db');
let server: RunningServer;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'sources-agent', reason: 'sources test' };
let seq = 0;
const k = (label: string) => `sources-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(getFyo(), tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(getFyo(), tool, input);
  } catch (err) {
    return err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fieldOf = (err: Any) =>
  err.details?.field ?? err.details?.issues?.[0]?.field;

async function http(
  route: string,
  init: { token?: string | null; method?: string; body?: string } = {}
) {
  const token = init.token === undefined ? APPROVER_TOKEN : init.token;
  const res = await fetch(`${server.url}${route}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.body ? { 'content-type': 'application/json' } : {}),
    },
    body: init.body,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf };
}

async function pdfBytes(text: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 200]).drawText(text);
  return Buffer.from(await pdf.save());
}
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const b64 = (b: Buffer) => b.toString('base64');

let draft = '';
let pdfA: Buffer;
let pdfB: Buffer;

test('setup: a synthetic company on the headless server, a draft', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Sources Test Company',
      country: 'India',
      currency: 'INR',
      chartOfAccounts: 'India - Chart of Accounts',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    },
  });
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: 'Source Supplier',
    role: 'Supplier',
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Source Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '100',
  });
  const d = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Source Supplier',
    date: '2026-06-01',
    items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
  });
  draft = d.name;
  // core-dev-2's table (master fb25e44c): the real recorder.
  t.ok(
    childTableLinks.available(getFyo(), 'PurchaseInvoice'),
    'the sourceFiles table'
  );
  pdfA = await pdfBytes('Synthetic supplier invoice A');
  pdfB = await pdfBytes('Synthetic supplier invoice B');
  t.ok(draft, `draft ${draft}`);
});

const attach = (input: Record<string, unknown>) => ({
  idempotencyKey: k('a'),
  ...who,
  schemaName: 'PurchaseInvoice',
  name: draft,
  fileName: 'supplier-invoice.pdf',
  mediaType: 'application/pdf',
  contentBase64: b64(pdfA),
  ...input,
});

test('attach_source: stored by hash, recorded, idempotent, replaced', async (t) => {
  const input = attach({});
  const a = await run('attach_source', input);
  t.deepEqual(
    a.file,
    {
      fileName: 'supplier-invoice.pdf',
      mediaType: 'application/pdf',
      bytes: pdfA.length,
      sha256: sha(pdfA),
    },
    'the file'
  );
  t.equal(a.changed, true);
  const stored = path.join(tmpDir, 'sources', sha(pdfA));
  t.ok(fs.existsSync(stored), 'in the data folder under its hash');
  t.equal(sha(fs.readFileSync(stored)), sha(pdfA), 'the same bytes');
  t.equal(
    (fs.statSync(stored).mode & 0o777).toString(8),
    '600',
    'readable by the app only'
  );
  t.deepEqual(
    await run('attach_source', input),
    a,
    'the same key: the same result'
  );

  const again = await run('attach_source', attach({}));
  t.deepEqual(
    [again.changed, again.auditRecord],
    [false, null],
    'the same file again: no change'
  );

  const png = await run(
    'attach_source',
    attach({
      fileName: 'a-receipt.png',
      mediaType: 'image/png',
      contentBase64: b64(PNG),
    })
  );
  t.deepEqual(
    png.sources.map((s: Any) => s.fileName),
    ['a-receipt.png', 'supplier-invoice.pdf'],
    'sorted by file name'
  );

  const replaced = await run(
    'attach_source',
    attach({ contentBase64: b64(pdfB) })
  );
  t.deepEqual(
    [replaced.changed, replaced.replaced.sha256, replaced.file.sha256],
    [true, sha(pdfA), sha(pdfB)],
    'the same name: replaced'
  );
  const listed = await sourceFilesFor(getFyo(), 'PurchaseInvoice', draft);
  t.deepEqual(
    listed.map((f) => [f.fileName, f.sha256]),
    [
      ['a-receipt.png', sha(PNG)],
      ['supplier-invoice.pdf', sha(pdfB)],
    ],
    'sourceFilesFor: what an approval will sign'
  );
  const audits = (await getFyo().db.getAllRaw('AuditRecord', {
    fields: ['kind', 'before', 'after'],
    filters: { targetType: 'PurchaseInvoice', targetName: draft },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
  t.deepEqual(
    audits.map((r) => r.kind),
    ['SourceAttached', 'SourceAttached', 'SourceAttached'],
    'three records'
  );
  t.equal(
    JSON.parse(audits[2].before).sha256,
    sha(pdfA),
    'the replacement: before'
  );
  t.equal(JSON.parse(audits[2].after).sha256, sha(pdfB), 'and after');
  t.end();
});

test('attach_source: refusals', async (t) => {
  const html = Buffer.from(
    '<!DOCTYPE html><html><body><script>alert(1)</script></body></html>'
  );
  const svg = Buffer.from(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
  );
  const cases: [string, Record<string, unknown>, string, string | undefined][] =
    [
      [
        'HTML by type',
        {
          fileName: 'x.dat',
          mediaType: 'text/html',
          contentBase64: b64(html),
        },
        'mediaType',
        'TYPE_REFUSED',
      ],
      [
        'SVG by type',
        {
          fileName: 'x.dat',
          mediaType: 'image/svg+xml',
          contentBase64: b64(svg),
        },
        'mediaType',
        'TYPE_REFUSED',
      ],
      [
        'HTML called XML',
        {
          fileName: 'x.xml',
          mediaType: 'text/xml',
          contentBase64: b64(html),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'SVG called XML',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(svg),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'HTML called CSV',
        {
          fileName: 'x.csv',
          mediaType: 'text/csv',
          contentBase64: b64(html),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'an .html name',
        { fileName: 'invoice.html' },
        'fileName',
        'TYPE_REFUSED',
      ],
      ['an .svg name', { fileName: 'logo.svg' }, 'fileName', 'TYPE_REFUSED'],
      [
        'a folder in the name',
        { fileName: '../escape.pdf' },
        'fileName',
        undefined,
      ],
      [
        'another type',
        { mediaType: 'application/zip' },
        'mediaType',
        'TYPE_REFUSED',
      ],
      [
        'text called PDF',
        { contentBase64: b64(Buffer.from('not a pdf')) },
        'contentBase64',
        'TYPE_MISMATCH',
      ],
      [
        'a PNG called JPEG',
        { mediaType: 'image/jpeg', contentBase64: b64(PNG) },
        'contentBase64',
        'TYPE_MISMATCH',
      ],
      [
        'bad base64',
        { contentBase64: 'not base64!' },
        'contentBase64',
        undefined,
      ],
      ['empty', { contentBase64: '' }, 'contentBase64', undefined],
      // verifier-2 r8 notes and challenge 2.
      [
        'a right-to-left override in the name',
        { fileName: 'invoice\u202Egpj.pdf' },
        'fileName',
        undefined,
      ],
      // verifier-2 r9: every text-direction control, not only U+202E.
      ...(
        [
          '\u200E',
          '\u200F',
          '\u061C',
          '\u202A',
          '\u202D',
          '\u2066',
          '\u2067',
          '\u2068',
          '\u2069',
        ] as const
      ).map(
        (ch): [string, Record<string, unknown>, string, string | undefined] => [
          `U+${ch
            .codePointAt(0)!
            .toString(16)
            .toUpperCase()
            .padStart(4, '0')} in the name`,
          { fileName: `invoice${ch}fdp.pdf` },
          'fileName',
          undefined,
        ]
      ),
      [
        'report.exe with CSV content',
        {
          fileName: 'report.exe',
          mediaType: 'text/csv',
          contentBase64: b64(Buffer.from('a,b\n1,2\n')),
        },
        'fileName',
        'EXTENSION_MISMATCH',
      ],
      [
        'a ZIP called .xlsm',
        {
          fileName: 'book.xlsm',
          mediaType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          contentBase64: b64(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])),
        },
        'fileName',
        'EXTENSION_MISMATCH',
      ],
      [
        'a PDF called .png',
        { fileName: 'scan.png' },
        'fileName',
        'EXTENSION_MISMATCH',
      ],
      [
        'CSV with <svg/onload>',
        {
          fileName: 'x.csv',
          mediaType: 'text/csv',
          contentBase64: b64(Buffer.from('a,<svg/onload=alert(1)>\n')),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'CSV with <img onerror>',
        {
          fileName: 'x.csv',
          mediaType: 'text/csv',
          contentBase64: b64(Buffer.from('a,<img src=x onerror=alert(1)>\n')),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'XML with <script> after 4 KB',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              `<?xml version="1.0"?><r>${'a'.repeat(
                5000
              )}<script>alert(1)</script></r>`
            )
          ),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'XML with an xml-stylesheet',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="x.xsl"?><r/>'
            )
          ),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      // verifier-2 r9 note 2: the namespaces with a prefix.
      [
        'XML with a prefixed SVG namespace',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<?xml version="1.0"?><r xmlns:s="http://www.w3.org/2000/svg"><s:svg><s:script>alert(1)</s:script></s:svg></r>'
            )
          ),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'XML with a prefixed XHTML namespace',
        {
          fileName: 'x.xml',
          mediaType: 'text/xml',
          contentBase64: b64(
            Buffer.from(
              "<r xmlns:h='http://www.w3.org/1999/xhtml'><h:script>alert(1)</h:script></r>"
            )
          ),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'XML with an internal DTD entity (lead r8)',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<!DOCTYPE r [<!ENTITY ns "http://www.w3.org/1999/xhtml">]><r xmlns:h="&ns;"><h:script>x</h:script></r>'
            )
          ),
        },
        'contentBase64',
        'XML_DTD_REFUSED',
      ],
      [
        'XML with an ATTLIST default (lead r8)',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<!DOCTYPE r [<!ATTLIST h:p xmlns:h CDATA #FIXED "http://www.w3.org/1999/xhtml">]><r><h:p/></r>'
            )
          ),
        },
        'contentBase64',
        'XML_DTD_REFUSED',
      ],
      [
        'XML with a character reference in the namespace (r10 note 1)',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<r xmlns:s="http&#58;//www.w3.org/2000/svg"><s:svg><s:script>x</s:script></s:svg></r>'
            )
          ),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'CSV with an oncommand handler (r10 note 2)',
        {
          fileName: 'x.csv',
          mediaType: 'text/csv',
          contentBase64: b64(Buffer.from('a,<button oncommand="x">\n')),
        },
        'contentBase64',
        'TYPE_REFUSED',
      ],
      [
        'an ATTLIST behind a > in a quoted SYSTEM literal (r11 note 1)',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from(
              '<!DOCTYPE s:svg SYSTEM "a>b" [<!ATTLIST s:svg xmlns:s CDATA #FIXED "http://www.w3.org/2000/svg">]><s:svg><s:script>x</s:script></s:svg>'
            )
          ),
        },
        'contentBase64',
        'XML_DTD_REFUSED',
      ],
      [
        'a bare ENTITY declaration (lead r9)',
        {
          fileName: 'x.xml',
          mediaType: 'application/xml',
          contentBase64: b64(
            Buffer.from('<?xml version="1.0"?><!ENTITY ns "x"><r/>')
          ),
        },
        'contentBase64',
        'XML_DTD_REFUSED',
      ],
    ];
  for (const [label, input, field, code] of cases) {
    const err = await fails('attach_source', attach(input));
    t.deepEqual(
      [err.code, fieldOf(err), err.details?.sourceCode],
      ['VALIDATION_ERROR', field, code],
      label
    );
  }
  // Not refused: a CSV cell that merely says "onsite = yes", an e-invoice
  // style XML with a signature namespace, and a PDF with markup deep inside
  // (it is served as application/pdf, never as a page).
  for (const [fileName, mediaType, bytes] of [
    [
      'notes.csv',
      'text/csv',
      Buffer.from('item,note\nSource Service,onsite = yes\n'),
    ],
    [
      'einvoice.xml',
      'application/xml',
      Buffer.from(
        '<?xml version="1.0"?><HDon><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"/></HDon>'
      ),
    ],
    // verifier-2 r10 note 3 and lead r8: a namespace URI in capitals is no
    // XHTML; a DOCTYPE without an internal subset; business attributes.
    [
      'caps.xml',
      'application/xml',
      Buffer.from(
        '<?xml version="1.0"?><!DOCTYPE Invoice SYSTEM "invoice.dtd"><Invoice xmlns:h="HTTP://WWW.W3.ORG/1999/xhtml" onContentType="a" onDevice="b"/>'
      ),
    ],
    // verifier-2 r9 note 1: attributes that start with "on" but name no
    // event a browser runs.
    [
      'stock.xml',
      'application/xml',
      Buffer.from(
        '<?xml version="1.0"?><stock><item one="1" onHand="5"/><shop ONLINE = "yes" onOrder="2"/></stock>'
      ),
    ],
    [
      'deep.pdf',
      'application/pdf',
      Buffer.concat([
        pdfA,
        Buffer.from(`${' '.repeat(5000)}<script>x</script>`),
      ]),
    ],
  ] as [string, string, Buffer][]) {
    const ok = await run(
      'attach_source',
      attach({ fileName, mediaType, contentBase64: b64(bytes) })
    );
    t.equal(ok.file.fileName, fileName, `accepted: ${fileName}`);
    await run('detach_source', {
      idempotencyKey: k('d'),
      ...who,
      schemaName: 'PurchaseInvoice',
      name: draft,
      fileName,
    });
  }
  // r11 note 2: a URN with &amp; in a namespace value is refused, and the
  // reason says why.
  const urn = await fails(
    'attach_source',
    attach({
      fileName: 'urn.xml',
      mediaType: 'application/xml',
      contentBase64: b64(Buffer.from('<r xmlns:q="urn:a&amp;b"><q:x/></r>')),
    })
  );
  t.equal(urn.details?.sourceCode, 'TYPE_REFUSED', 'a URN with &amp;: refused');
  t.ok(
    /namespace declared with a reference/.test(urn.message) &&
      /URN with &amp;/.test(urn.message),
    'saying why'
  );
  const big = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
  big.write('%PDF-1.4');
  const tooBig = await fails(
    'attach_source',
    attach({ contentBase64: b64(big) })
  );
  t.deepEqual(
    [fieldOf(tooBig), tooBig.details?.sourceCode],
    ['contentBase64', 'TOO_LARGE'],
    'over 10 MB'
  );
  // verifier-2 r10 note 4: the size is checked before the scan, so a file
  // over the limit is refused as too large, never scanned.
  const bigCsv = Buffer.alloc(10 * 1024 * 1024 + 1, 0x61);
  bigCsv.write('<script>x</script>,');
  const tooBigCsv = await fails(
    'attach_source',
    attach({
      fileName: 'big.csv',
      mediaType: 'text/csv',
      contentBase64: b64(bigCsv),
    })
  );
  t.equal(
    tooBigCsv.details?.sourceCode,
    'TOO_LARGE',
    'over 10 MB with markup: TOO_LARGE'
  );
  const missing = await fails('attach_source', attach({ name: 'PINV-9999' }));
  t.deepEqual([missing.code, fieldOf(missing)], ['NOT_FOUND', 'name']);
  const je = await fails('attach_source', attach({ schemaName: 'Item' }));
  t.equal(
    fieldOf(je),
    'schemaName',
    'only invoices, payments and journal entries'
  );
  t.equal(
    (await sourceFilesFor(getFyo(), 'PurchaseInvoice', draft)).length,
    2,
    'nothing added'
  );
  t.end();
});

test('a failure part-way leaves no record', async (t) => {
  const key = k('fail');
  await getFyo()
    .doc.getNewDoc('AuditRecord', {
      name: configAuditName(key, draft),
      run: 'test',
      source: 'test',
      kind: 'SettingChanged',
      targetType: 'Test',
      targetName: 'Test',
    })
    .sync();
  const err = await fails('attach_source', {
    ...attach({ fileName: 'never.pdf' }),
    idempotencyKey: key,
  });
  t.ok(err, 'failed');
  t.notOk(
    (await sourceFilesFor(getFyo(), 'PurchaseInvoice', draft)).some(
      (f) => f.fileName === 'never.pdf'
    ),
    'no record'
  );
  t.end();
});

test('the file route: approver only, safe headers, the hash checked', async (t) => {
  const [png, pdf] = await sourceFilesFor(getFyo(), 'PurchaseInvoice', draft);
  const route = `/api/view/source-file/${pdf.sha256}`;
  t.equal((await http(route, { token: null })).status, 401, 'no token: 401');
  t.equal(
    (await http(route, { token: 'not-the-token-0123456789abcdef' })).status,
    401,
    'a wrong token: 401'
  );
  t.equal(
    (await http(route, { token: AGENT_TOKEN })).status,
    403,
    'the agent token: 403'
  );
  const ok = await http(route);
  t.equal(ok.status, 200);
  t.equal(sha(ok.buf), pdf.sha256, 'the bytes');
  t.equal(ok.headers.get('content-type'), 'application/pdf');
  t.match(
    ok.headers.get('content-disposition') ?? '',
    /^inline; filename="supplier-invoice\.pdf"/
  );
  t.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  t.equal(
    ok.headers.get('cross-origin-resource-policy'),
    'same-origin',
    'CORP'
  );
  t.match(
    ok.headers.get('content-security-policy') ?? '',
    /^sandbox; default-src 'none'/
  );
  t.equal(ok.headers.get('cache-control'), 'no-store');
  t.equal(
    (await http(`/api/view/source-file/${png.sha256}`)).headers.get(
      'content-type'
    ),
    'image/png',
    'an image inline'
  );

  // XML and CSV download, never shown as a page.
  const csv = await run(
    'attach_source',
    attach({
      fileName: 'lines.csv',
      mediaType: 'text/csv',
      contentBase64: b64(Buffer.from('item,qty\nSource Service,1\n')),
    })
  );
  const c = await http(`/api/view/source-file/${csv.file.sha256}`);
  t.equal(
    c.headers.get('content-type'),
    'application/octet-stream',
    'CSV: octet-stream'
  );
  t.match(
    c.headers.get('content-disposition') ?? '',
    /^attachment;/,
    'CSV: a download'
  );

  t.equal(
    (await http(`/api/view/source-file/${'0'.repeat(64)}`)).status,
    404,
    'a hash no record names: 404'
  );
  t.equal(
    (await http('/api/view/source-file/..%2F..%2Fsources.books.db')).status,
    404,
    'not a hash: 404'
  );
  t.equal((await http(route, { method: 'POST' })).status, 405, 'POST: 405');

  // A file changed on disk is not served as the attached one.
  const stored = path.join(tmpDir, 'sources', png.sha256);
  const original = fs.readFileSync(stored);
  fs.writeFileSync(stored, Buffer.concat([original, Buffer.from('x')]));
  const changed = await http(`/api/view/source-file/${png.sha256}`);
  t.equal(changed.status, 409, 'changed on disk: 409');
  t.equal(
    JSON.parse(changed.buf.toString()).details.sourceCode,
    'FILE_CHANGED'
  );
  fs.writeFileSync(stored, original);
  t.end();
});

test('the views: the document view lists them, the sources route with history', async (t) => {
  const doc = await http(`/api/view/document/PurchaseInvoice/${draft}`);
  const sources = JSON.parse(doc.buf.toString()).document.sources;
  t.deepEqual(
    sources.map((s: Any) => s.fileName),
    ['a-receipt.png', 'lines.csv', 'supplier-invoice.pdf'],
    'document.sources'
  );
  const v = JSON.parse(
    (await http(`/api/view/sources/PurchaseInvoice/${draft}`)).buf.toString()
  );
  t.equal(v.sources.length, 3);
  t.ok(
    v.history.length >= 4 &&
      v.history.every((h: Any) =>
        ['SourceAttached', 'SourceRemoved'].includes(h.kind)
      ),
    'the history'
  );
  t.equal(
    (await http('/api/view/sources/Item/X')).status,
    400,
    'another type: 400'
  );
  t.equal(
    (await http('/api/view/sources/PurchaseInvoice/PINV-9999')).status,
    404
  );
  t.equal(
    (
      await http(`/api/view/sources/PurchaseInvoice/${draft}`, {
        token: AGENT_TOKEN,
      })
    ).status,
    403
  );
  t.end();
});

test('signed: a source replaced after the request makes the approval stale', async (t) => {
  // #36 Done-when; core-dev-2's content shape 4 signs sourceFiles.
  const d = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Source Supplier',
    date: '2026-06-03',
    items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
  });
  await run('attach_source', attach({ name: d.name, fileName: 'bill.pdf' }));
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  const before = await run('get_approval', { id: req.approval.id });
  t.equal(before.current, true, 'requested with bill.pdf: current');
  t.deepEqual(
    (before.snapshot?.sourceFiles ?? []).map((f: Any) => f.sha256),
    [sha(pdfA)],
    'the signed content names the file by hash'
  );
  const dec = await http(`/api/approvals/${req.approval.id}/decide`, {
    method: 'POST',
    body: JSON.stringify({
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    }),
  });
  t.equal(dec.status, 200, 'approved');

  // The supplier's file is swapped on the draft after approval.
  await run(
    'attach_source',
    attach({ name: d.name, fileName: 'bill.pdf', contentBase64: b64(pdfB) })
  );
  const after = await run('get_approval', { id: req.approval.id });
  t.deepEqual(
    [after.current, after.effectiveStatus],
    [false, 'stale'],
    'now stale'
  );
  const submit = await fails('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  t.ok(submit && submit.code, `submit refused (${submit.code})`);
  t.equal(
    (
      (await getFyo().db.getAllRaw('PurchaseInvoice', {
        fields: ['submitted'],
        filters: { name: d.name },
      })) as Any[]
    )[0].submitted
      ? 1
      : 0,
    0,
    'not posted'
  );
  t.end();
});

test('the approved version of a replaced file stays open while its request is live', async (t) => {
  // Lead tools-task r8 item 1: the approver opens what they approved and
  // what replaced it; once the request is rejected, superseded or lapsed,
  // the old version is no longer served.
  const fileA = await pdfBytes('Synthetic approved bill r8');
  const fileB = await pdfBytes('Synthetic replacement bill r8');
  const fileC = await pdfBytes('Synthetic third bill r8');
  const fileD = await pdfBytes('Synthetic fourth bill r8');
  const d = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Source Supplier',
    date: '2026-06-04',
    items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
  });
  const put = (bytes: Buffer) =>
    run(
      'attach_source',
      attach({ name: d.name, fileName: 'bill.pdf', contentBase64: b64(bytes) })
    );
  const file = (bytes: Buffer) => http(`/api/view/source-file/${sha(bytes)}`);
  await put(fileA);
  const batch = await run('request_batch_approval', {
    idempotencyKey: k('b'),
    ...who,
    documents: [{ schemaName: 'PurchaseInvoice', name: d.name }],
  });
  await put(fileB);

  const old = await file(fileA);
  t.equal(old.status, 200, 'the version the batch signed: 200');
  t.ok(old.buf.equals(fileA), 'its bytes');
  t.equal(old.headers.get('x-source-state'), 'approved');
  t.match(
    old.headers.get('content-disposition') ?? '',
    /^inline; filename="bill\.pdf"/,
    'under its signed name'
  );
  t.deepEqual(
    [
      old.headers.get('x-content-type-options'),
      old.headers.get('content-security-policy'),
      old.headers.get('cross-origin-resource-policy'),
      old.headers.get('cache-control'),
    ],
    ['nosniff', "sandbox; default-src 'none'", 'same-origin', 'no-store'],
    'the same headers'
  );
  const now = await file(fileB);
  t.deepEqual(
    [now.status, now.headers.get('x-source-state')],
    [200, 'attached'],
    'the current file: 200'
  );
  t.equal(
    (await http(`/api/view/source-file/${sha(fileA)}`, { token: AGENT_TOKEN }))
      .status,
    403,
    'the agent token: 403'
  );

  const rejected = await http(`/api/approvals/${batch.batch.id}/decide`, {
    method: 'POST',
    body: JSON.stringify({
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the bill changed',
    }),
  });
  t.equal(rejected.status, 200, 'the batch is rejected');
  t.equal((await file(fileA)).status, 404, 'then the old version: 404');
  t.equal((await file(fileB)).status, 200, 'the current one still 200');

  // A single request, superseded by a new one.
  const first = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  await put(fileC);
  t.equal(
    (await file(fileB)).status,
    200,
    'pending request, file replaced: 200'
  );
  const second = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  t.notEqual(second.approval.id, first.approval.id, 'a new request');
  t.equal(
    (await run('get_approval', { id: first.approval.id })).status,
    'superseded',
    'the first is superseded'
  );
  t.equal((await file(fileB)).status, 404, 'its version: 404');

  // Approved, then the file replaced: the approval is stale, and the
  // approver opens both. (A draft cannot be discarded while a request is
  // pending or approved, so a lapsed approval is not reachable here; the
  // route still requires the document to be a draft.)
  const ok = await http(`/api/approvals/${second.approval.id}/decide`, {
    method: 'POST',
    body: JSON.stringify({
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    }),
  });
  t.equal(ok.status, 200, 'the second request is approved');
  await put(fileD);
  t.equal(
    (await run('get_approval', { id: second.approval.id })).effectiveStatus,
    'stale',
    'stale'
  );
  const approvedC = await file(fileC);
  t.deepEqual(
    [approvedC.status, approvedC.headers.get('x-source-state')],
    [200, 'approved'],
    'what was approved: 200'
  );
  t.equal((await file(fileD)).status, 200, 'what replaced it: 200');
  t.end();
});

test('only approvals the core verifies serve, and a lapsed one serves nothing', async (t) => {
  // Lead tools-task r9, verifier-2 r11 notes 3 and 4.
  const decide = (id: string, decision: 'approve' | 'reject') =>
    http(`/api/approvals/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        approverId: 'human-1',
        approverKind: 'human',
        reason: decision === 'approve' ? 'checked' : 'not this one',
      }),
    });
  const file = (bytes: Buffer) => http(`/api/view/source-file/${sha(bytes)}`);
  const draftWith = async (bytes: Buffer, date: string) => {
    const d = await run('create_draft_purchase_invoice', {
      idempotencyKey: k('pi'),
      ...who,
      party: 'Source Supplier',
      date,
      items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
    });
    await run(
      'attach_source',
      attach({ name: d.name, fileName: 'bill.pdf', contentBase64: b64(bytes) })
    );
    return d.name as string;
  };
  const replace = (name: string, bytes: Buffer) =>
    run(
      'attach_source',
      attach({ name, fileName: 'bill.pdf', contentBase64: b64(bytes) })
    );
  const tamper = (schema: string, name: string, status: string) =>
    getFyo().db.update(schema, { name, status });

  // A rejected approval whose status is rewritten to "approved" by hand.
  const a1 = await pdfBytes('Synthetic tampered bill A r9');
  const a2 = await pdfBytes('Synthetic tampered bill B r9');
  const d1 = await draftWith(a1, '2026-06-05');
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d1,
  });
  t.equal((await decide(req.approval.id, 'reject')).status, 200, 'rejected');
  await replace(d1, a2);
  t.equal((await file(a1)).status, 404, 'rejected: the old version 404');
  await tamper('AgentApproval', req.approval.id, 'approved');
  t.equal(
    (await run('get_approval', { id: req.approval.id })).effectiveStatus,
    'invalid',
    'the core reads the tampered row as invalid'
  );
  t.equal((await file(a1)).status, 404, 'so it serves nothing: 404');

  // The same with a batch.
  const b1 = await pdfBytes('Synthetic tampered batch bill A r9');
  const b2 = await pdfBytes('Synthetic tampered batch bill B r9');
  const d2 = await draftWith(b1, '2026-06-06');
  const batch = await run('request_batch_approval', {
    idempotencyKey: k('b'),
    ...who,
    documents: [{ schemaName: 'PurchaseInvoice', name: d2 }],
  });
  t.equal(
    (await decide(batch.batch.id, 'reject')).status,
    200,
    'batch rejected'
  );
  await replace(d2, b2);
  t.equal((await file(b1)).status, 404, 'rejected batch: 404');
  await tamper('AgentApprovalBatch', batch.batch.id, 'approved');
  t.equal(
    (await run('get_batch_approval', { id: batch.batch.id })).effectiveStatus,
    'invalid',
    'the core reads the tampered batch as invalid'
  );
  t.equal((await file(b1)).status, 404, 'so it serves nothing: 404');

  // Lapsed: approved, the file replaced, the draft discarded (r52's rule).
  const c1 = await pdfBytes('Synthetic lapsed bill A r9');
  const c2 = await pdfBytes('Synthetic lapsed bill B r9');
  const d3 = await draftWith(c1, '2026-06-07');
  const req3 = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d3,
  });
  t.equal((await decide(req3.approval.id, 'approve')).status, 200, 'approved');
  await replace(d3, c2);
  t.equal(
    (await file(c1)).status,
    200,
    'approved, replaced: the old version 200'
  );
  await run('discard_draft', {
    idempotencyKey: k('x'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: d3,
  });
  t.equal((await file(c1)).status, 404, 'discarded: the old version 404');
  t.equal((await file(c2)).status, 404, 'and the last one too');
  t.end();
});

test('detach_source, and a posted document keeps its sources', async (t) => {
  const d = await run('detach_source', {
    idempotencyKey: k('d'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
    fileName: 'lines.csv',
  });
  t.deepEqual(
    [d.removed, d.sources.length],
    ['lines.csv', 2],
    'removed from the list'
  );
  const unknown = await fails('detach_source', {
    idempotencyKey: k('d'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
    fileName: 'lines.csv',
  });
  t.deepEqual([unknown.code, fieldOf(unknown)], ['NOT_FOUND', 'fileName']);

  // Post the draft (approved), then try to change its sources.
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
  });
  const dec = await http(`/api/approvals/${req.approval.id}/decide`, {
    method: 'POST',
    body: JSON.stringify({
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    }),
  });
  t.equal(dec.status, 200, 'approved');
  await run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
  });
  const posted = await fails('attach_source', attach({ fileName: 'late.pdf' }));
  t.deepEqual(
    [posted.code, posted.details?.sourceCode],
    ['CONFLICT', 'NOT_A_DRAFT'],
    'posted: refused'
  );
  const det = await fails('detach_source', {
    idempotencyKey: k('d'),
    ...who,
    schemaName: 'PurchaseInvoice',
    name: draft,
    fileName: 'a-receipt.png',
  });
  t.equal(det.code, 'CONFLICT', 'nor removed');
  t.equal(
    (await sourceFilesFor(getFyo(), 'PurchaseInvoice', draft)).length,
    2,
    'kept'
  );
  t.end();
});

test('attach_source takes a body over 1 MB over HTTP; other tools do not', async (t) => {
  const d = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Source Supplier',
    date: '2026-06-02',
    items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
  });
  const big = Buffer.alloc(2 * 1024 * 1024, 0x20);
  big.write('%PDF-1.4\n');
  const body = JSON.stringify({
    ...attach({ name: d.name, fileName: 'scan.pdf', contentBase64: b64(big) }),
  });
  t.ok(body.length > 1024 * 1024, `a ${body.length}-byte body`);
  const ok = await http('/api/agent-tools/attach_source', {
    token: AGENT_TOKEN,
    method: 'POST',
    body,
  });
  t.equal(ok.status, 200, 'attach_source: accepted');
  t.equal(JSON.parse(ok.buf.toString()).result.file.bytes, big.length);
  const other = await http('/api/agent-tools/list_sources', {
    token: AGENT_TOKEN,
    method: 'POST',
    body,
  });
  t.equal(other.status, 413, 'another tool: 413');
  t.end();
});

test('the markup scan takes linear time (verifier-2 r9)', async (t) => {
  // `<[a-z][^>]*` ran from every `<a` to the end of the file and back: 100 KB
  // of "<a " took 46 s and froze the server. Each case here is timed. The
  // first, 200 KB, takes about a millisecond when linear and tens of seconds
  // when quadratic; over 1 s, the 10 MB cases (hours when quadratic) are not
  // run.
  const timed = (
    label: string,
    type: string,
    text: string,
    refused: boolean,
    bound = 3000
  ) => {
    const start = performance.now();
    let code: unknown = null;
    try {
      checkContent(type, Buffer.from(text));
    } catch (err) {
      code = (err as Any).details?.sourceCode;
    }
    const ms = performance.now() - start;
    t.equal(
      code,
      refused ? 'TYPE_REFUSED' : null,
      `${label}: ${refused ? 'refused' : 'accepted'}`
    );
    t.ok(ms < bound, `${label}: ${ms.toFixed(0)} ms (under ${bound})`);
    return ms;
  };
  if (
    timed(
      '200 KB of "<a " as CSV',
      'text/csv',
      '<a '.repeat(70_000),
      false,
      1000
    ) >= 1000
  ) {
    t.fail('quadratic: the 10 MB cases are not run');
    t.end();
    return;
  }
  const M = 10 * 1024 * 1024 - 64;
  timed('10 MB of "<a " as CSV', 'text/csv', '<a '.repeat(M / 3), false);
  timed(
    '10 MB of "<a o" as XML',
    'application/xml',
    '<a o'.repeat(M / 4),
    false
  );
  timed(
    'one "<a " and 10 MB without ">"',
    'text/csv',
    '<a ' + 'x'.repeat(M),
    false
  );
  timed(
    'a tag of 10 MB of " onx"',
    'text/csv',
    '<a' + ' onx'.repeat(M / 4),
    false
  );
  timed(
    '<img onerror> after 10 MB of "<a "',
    'text/csv',
    '<a '.repeat(M / 3) + '<img src=x onerror=alert(1)>',
    true
  );

  // Over HTTP, 2 MB of "<a " as a CSV attaches in about a second.
  const d = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Source Supplier',
    date: '2026-06-02',
    items: [{ item: 'Source Service', quantity: 1, rate: '100', tax: null }],
  });
  const body = JSON.stringify(
    attach({
      name: d.name,
      fileName: 'slow.csv',
      mediaType: 'text/csv',
      contentBase64: b64(Buffer.from('<a '.repeat(700_000))),
    })
  );
  const send = () =>
    http('/api/agent-tools/attach_source', {
      token: AGENT_TOKEN,
      method: 'POST',
      body,
    });
  // The cases above held the event loop for seconds (more under load). The
  // keep-alive socket this request is pooled on can be closed by the server
  // as idle (5 s) just as it goes out, and the request meets the reset:
  // `fetch failed`, ECONNRESET (lead's suite on Node 22 at load ~86). A
  // reset before any answer is sent again once, with the same idempotency
  // key, on a new socket; the time bound is the answered attempt's.
  let start = performance.now();
  let res: Awaited<ReturnType<typeof http>>;
  try {
    res = await send();
  } catch (err) {
    const code = (err as Any)?.cause?.code;
    if (!['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'].includes(code)) throw err;
    t.comment(`the pooled socket was reset (${code}): sent again`);
    start = performance.now();
    res = await send();
  }
  const ms = performance.now() - start;
  t.equal(res.status, 200, '2 MB of "<a " over HTTP: accepted');
  t.ok(ms < 3000, `2 MB over HTTP: ${ms.toFixed(0)} ms`);
  t.end();
});

test('teardown', async (t) => {
  await server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});
