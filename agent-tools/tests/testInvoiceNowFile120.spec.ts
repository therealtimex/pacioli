/**
 * #120, task inf0: `InvoiceNowFile`, the stored-file record the sg lane's
 * 3b-6 writes (models/baseModels/InvoiceNowFile/InvoiceNowFile.ts).
 *
 * 1. A row round-trips its XML byte for byte, with its SHA-256 and size,
 *    including non-ASCII text and a byte order mark given as bytes.
 * 2. Versions: the next is the latest plus one, `supersedes` names the
 *    latest, the same bytes again are refused, a version that isn't next is
 *    refused, and (schemaName, document, version) is unique at the table
 *    too (a raw duplicate insert fails on the name).
 * 3. Read-only through `fyo.db`: a doc's sync and delete, update, rename,
 *    delete and deleteAll are refused (INVOICENOW_FILE_IMMUTABLE), and so is
 *    an insert that isn't the helper's (a new doc's sync, a bare insert).
 * 4. No tool or route can edit or delete a row: no tool's input names the
 *    schema; every write tool that takes a free schemaName is called on a
 *    row and the row stays as it was; no route takes a schema name, and none
 *    names InvoiceNow files.
 * 5. The helper's refusals: one document that isn't posted or has another
 *    UUID, a hash that isn't the bytes', bytes that aren't UTF-8, an
 *    aggregate without what it covers, a missing binding field.
 *
 * All names, numbers and identifiers are made up.
 */
import { createHash } from 'crypto';
import { rejects } from 'assert';
import {
  InvoiceNowFileInput,
  insertInvoiceNowFile,
  latestInvoiceNowFile,
} from 'models/baseModels/InvoiceNowFile/InvoiceNowFile';
import { ModelNameEnum } from 'models/types';
import { DatabaseManager } from 'backend/database/manager';
import { Router } from 'server/http';
import { registerRoutes } from 'server/routes';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';

const fyo = getTestFyo();
const UUID_A = '6f1c2a3b-4d5e-4f60-8a7b-0c1d2e3f4a5b';
const UUID_B = '7a2d3b4c-5e6f-4a71-9b8c-1d2e3f4a5b6c';
const UUID_C = '9c4f5d6e-7081-4b93-8dae-3f4a5b6c7d8e';
const UUID_D = 'ad506e7f-8192-4ca4-9ebf-4a5b6c7d8e9f';
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      ...args,
      agentId: 'synthetic-agent',
      reason: 'Synthetic InvoiceNow file test',
      idempotencyKey: `inf0-file-${++seq}`,
    })
  ).result as Row;

const code = (c: string) => (err: unknown) =>
  (err as { code?: string }).code === c;

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

const xmlOf = (note: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">\r\n  <cbc:Note>${note}</cbc:Note>\n\t<cbc:ID>SINV-INF0-1</cbc:ID>\n</Invoice>`;

const base = (
  over: Partial<InvoiceNowFileInput> = {}
): InvoiceNowFileInput => ({
  schemaName: 'SalesInvoice',
  document: posted,
  documentUuid: UUID_A,
  fileType: 'Invoice',
  xml: Buffer.from(xmlOf('Synthetic café – 合成 ✓'), 'utf8'),
  preparedBy: 'synthetic-agent',
  preparedByKind: 'agent',
  idempotencyKey: 'inf0-prepare-1',
  exportRun: 'synthetic-run-1',
  approvalRef: 'APR-SYNTHETIC-1',
  approvalKind: 'approval',
  approvalContentHash: 'a'.repeat(64),
  approvalSignatureCheck: 'valid',
  documentContentHash: 'a'.repeat(64),
  identitySource: 'signed',
  sellerIdentity: {
    name: 'Synthetic File Pte Ltd',
    uen: '202612345A',
    gstNumber: 'M91234567X',
    peppolId: '0195:SGUEN202612345A',
  },
  unitCodes: { Unit: 'C62' },
  validation: { notes: [] },
  mapperVersion: 'synthetic-mapper-1',
  ...over,
});

let posted = '';
let draft = '';
let other = '';
let cancelled = '';

async function salesDraft() {
  return (
    await run('create_draft_sales_invoice', {
      party: 'Synthetic File Buyer',
      receivableAccount: 'Debtors',
      date: '2026-03-10',
      items: [
        {
          item: 'Synthetic file service',
          quantity: 1,
          rate: '100.00',
          tax: null,
        },
      ],
    })
  ).name as string;
}

/** This file's database connection, for SQL below the models. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Knex = any;
async function knexOf(): Promise<Knex> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Row | undefined;
  proto.call = function (this: Row, ...args: unknown[]) {
    manager = this;
    return (call as (...a: unknown[]) => unknown).apply(this, args);
  } as typeof call;
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager!.db.knex as Knex;
}

async function rawRow(name: string): Promise<Row> {
  const knex = await knexOf();
  const rows = (await knex(ModelNameEnum.InvoiceNowFile)
    .where({ name })
    .select()) as Row[];
  return rows[0];
}

async function count() {
  const knex = await knexOf();
  const r = (await knex(ModelNameEnum.InvoiceNowFile).count('name as n')) as {
    n: number;
  }[];
  return Number(r[0].n);
}

test('setup: a Singapore company with two posted invoices and a draft', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic File Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await run('create_party', {
    name: 'Synthetic File Buyer',
    role: 'Both',
    taxId: 'M91234567X',
  });
  await run('create_item', {
    name: 'Synthetic file service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  posted = await salesDraft();
  other = await salesDraft();
  draft = await salesDraft();
  cancelled = await salesDraft();
  // Synthetic: marked posted directly (no ledger rows); the file record
  // only reads submitted, cancelled and the UUID.
  await fyo.db.update('SalesInvoice', {
    name: posted,
    submitted: true,
    outstandingAmount: 0,
    documentUuid: UUID_A,
  });
  await fyo.db.update('SalesInvoice', {
    name: other,
    submitted: true,
    outstandingAmount: 0,
    documentUuid: UUID_B,
  });
  // A draft and a cancelled document with UUIDs, so only their state refuses.
  await fyo.db.update('SalesInvoice', { name: draft, documentUuid: UUID_C });
  await fyo.db.update('SalesInvoice', {
    name: cancelled,
    submitted: true,
    cancelled: true,
    outstandingAmount: 0,
    documentUuid: UUID_D,
  });
  t.ok(fyo.schemaMap.InvoiceNowFile, 'the schema is registered');
  t.equal(fyo.schemaMap.InvoiceNowFile?.create, false, 'create: false');
  t.ok(
    fyo.schemaMap.InvoiceNowFile?.fields.every(
      (f) => f.readOnly || f.meta || f.fieldname === 'name'
    ),
    'every field is read-only'
  );
  t.end();
});

test('a row round-trips its XML byte for byte, with its SHA-256 and size', async (t) => {
  const bytes = Buffer.from(xmlOf('Synthetic café – 合成 ✓'), 'utf8');
  const ref = await insertInvoiceNowFile(fyo, base());
  t.deepEqual(
    ref,
    { name: `INF-${posted}-v1`, version: 1, sha256: sha(bytes) },
    'the name, version and hash are derived'
  );
  const row = await rawRow(ref.name);
  t.ok(
    Buffer.from(row.xml as string, 'utf8').equals(bytes),
    'the stored text encodes to the same bytes'
  );
  t.equal(row.sha256, sha(bytes), 'the stored SHA-256 is the bytes’');
  t.equal(
    sha(Buffer.from(row.xml as string, 'utf8')),
    row.sha256,
    'the stored text hashes to the stored SHA-256'
  );
  t.equal(Number(row.size), bytes.length, 'the size is the byte count');
  t.equal(row.kind, 'document');
  t.equal(row.supersedes, null, 'the first version supersedes nothing');
  t.equal(row.revisionReasons, null);
  t.equal(row.covers, null);
  t.deepEqual(
    JSON.parse(row.sellerIdentity as string).peppolId,
    '0195:SGUEN202612345A'
  );
  t.deepEqual(JSON.parse(row.unitCodes as string), { Unit: 'C62' });
  t.equal(row.approvalSignatureCheck, 'valid');
  t.equal(row.identitySource, 'signed');

  const doc = await fyo.doc.getDoc(ModelNameEnum.InvoiceNowFile, ref.name);
  t.ok(
    Buffer.from(doc.xml as string, 'utf8').equals(bytes),
    'a loaded doc keeps the bytes too'
  );

  // A byte order mark given as bytes is kept, not stripped.
  const bom = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(xmlOf('with a BOM'), 'utf8'),
  ]);
  const withBom = await insertInvoiceNowFile(fyo, {
    ...base({ document: other, documentUuid: UUID_B, xml: bom }),
  });
  t.ok(
    Buffer.from((await rawRow(withBom.name)).xml as string, 'utf8').equals(bom),
    'a byte order mark survives'
  );
  t.equal(withBom.sha256, sha(bom));
  t.end();
});

test('versions: next is latest plus one; same bytes and a taken version are refused; unique at the table', async (t) => {
  await rejects(
    insertInvoiceNowFile(fyo, base({ revisionReasons: ['again'] })),
    code('INVOICENOW_FILE_UNCHANGED'),
    'the same bytes as v1 are refused'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ xml: xmlOf('changed'), version: 3, revisionReasons: ['x'] })
    ),
    code('INVOICENOW_FILE_VERSION_TAKEN'),
    'a version that isn’t next is refused'
  );
  await rejects(
    insertInvoiceNowFile(fyo, base({ xml: xmlOf('changed') })),
    code('INVOICENOW_FILE_INVALID'),
    'version 2 needs its revision reasons'
  );
  const v2 = await insertInvoiceNowFile(
    fyo,
    base({
      xml: xmlOf('changed'),
      version: 2,
      revisionReasons: [{ moved: 'seller.peppolId' }],
    })
  );
  t.equal(v2.name, `INF-${posted}-v2`);
  const row = await rawRow(v2.name);
  t.equal(row.supersedes, `INF-${posted}-v1`, 'v2 supersedes v1');
  t.deepEqual(JSON.parse(row.revisionReasons as string), [
    { moved: 'seller.peppolId' },
  ]);
  t.deepEqual(
    await latestInvoiceNowFile(fyo, 'SalesInvoice', posted),
    { name: v2.name, version: 2, sha256: v2.sha256 },
    'the latest is v2'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ xml: xmlOf('changed again'), version: 2, revisionReasons: ['y'] })
    ),
    code('INVOICENOW_FILE_VERSION_TAKEN'),
    'a second v2 is refused'
  );
  const before = await count();
  await rejects(
    (
      await knexOf()
    )(ModelNameEnum.InvoiceNowFile).insert({
      ...(await rawRow(v2.name)),
      xml: 'other bytes',
    }),
    /UNIQUE|constraint/i,
    'a raw duplicate of (schemaName, document, version) fails at the table'
  );
  t.equal(await count(), before, 'nothing was added');
  t.end();
});

test('read-only through fyo.db: sync, delete, update, rename, deleteAll and a foreign insert are refused', async (t) => {
  const name = `INF-${posted}-v1`;
  const before = await rawRow(name);
  const doc = await fyo.doc.getDoc(ModelNameEnum.InvoiceNowFile, name);
  await rejects(
    (async () => {
      await doc.set('xml', '<edited/>');
      await doc.sync();
    })(),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'a doc’s sync is refused'
  );
  await rejects(
    doc.delete(),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'a doc’s delete is refused'
  );
  await rejects(
    fyo.db.update(ModelNameEnum.InvoiceNowFile, {
      name,
      sha256: '0'.repeat(64),
    }),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'update is refused'
  );
  await rejects(
    fyo.db.delete(ModelNameEnum.InvoiceNowFile, name),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'delete is refused'
  );
  await rejects(
    fyo.db.rename(ModelNameEnum.InvoiceNowFile, name, `${name}-renamed`),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'rename is refused'
  );
  await rejects(
    fyo.db.deleteAll(ModelNameEnum.InvoiceNowFile, {}),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'deleteAll is refused'
  );
  const fresh = fyo.doc.getNewDoc(ModelNameEnum.InvoiceNowFile, {
    ...before,
    name: 'INF-forged-v1',
    document: 'forged',
  });
  await rejects(
    fresh.sync(),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'a new doc’s sync is refused'
  );
  await rejects(
    fyo.db.insert(ModelNameEnum.InvoiceNowFile, {
      ...before,
      name: 'INF-forged-v1',
    }),
    code('INVOICENOW_FILE_IMMUTABLE'),
    'a bare insert is refused'
  );
  t.deepEqual(await rawRow(name), before, 'the row is as it was');
  t.notOk(await rawRow('INF-forged-v1'), 'no forged row');
  t.end();
});

test('no tool or route can edit or delete a row', async (t) => {
  const name = `INF-${posted}-v1`;
  const before = await rawRow(name);
  const rows = await count();

  const named = Object.values(AGENT_TOOLS).filter((tool) =>
    JSON.stringify(tool.input.schema()).includes('InvoiceNowFile')
  );
  t.deepEqual(
    named.map((tool) => tool.name),
    [],
    'no tool’s input names InvoiceNowFile'
  );

  // Every write tool that takes a schema name is called on the row with
  // InvoiceNowFile as the schema; each refuses, and the row stays.
  const typed = Object.values(AGENT_TOOLS).filter(
    (tool) =>
      tool.kind === 'write' &&
      JSON.stringify(tool.input.schema()).includes('"schemaName"')
  );
  t.ok(typed.length >= 10, `${typed.length} write tools take a schema name`);
  const accepted: string[] = [];
  for (const tool of typed) {
    for (const action of [undefined, 'cancel']) {
      try {
        await run(tool.name, {
          schemaName: ModelNameEnum.InvoiceNowFile,
          name,
          ...(action ? { action } : {}),
        });
        accepted.push(tool.name);
      } catch {
        // Refused, as it should be.
      }
    }
  }
  t.deepEqual(accepted, [], 'every one refuses an InvoiceNow file');
  t.deepEqual(await rawRow(name), before, 'the row is as it was');
  t.equal(await count(), rows, 'no row added or removed');

  const router = new Router();
  registerRoutes(router);
  const routes = router.routes;
  t.ok(routes.length > 20, `${routes.length} routes listed`);
  const bySchema = routes.filter(({ pattern }) =>
    /:(schema|schemaName|doctype|type)\b/i.test(pattern)
  );
  t.ok(
    bySchema.every(({ method }) => method === 'GET'),
    `only reads take a schema name (${bySchema
      .map((r) => `${r.method} ${r.pattern}`)
      .join(', ')})`
  );
  t.deepEqual(
    routes.filter(({ pattern }) => /invoice-?now-?file/i.test(pattern)),
    [],
    'no route names InvoiceNow files'
  );
  t.end();
});

test('the helper’s refusals: not posted, another UUID, wrong hash, not UTF-8, aggregate covers, binding fields', async (t) => {
  const rows = await count();
  await rejects(
    insertInvoiceNowFile(fyo, base({ document: draft, documentUuid: UUID_C })),
    code('INVOICENOW_FILE_DOCUMENT'),
    'a draft is refused'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ document: cancelled, documentUuid: UUID_D })
    ),
    code('INVOICENOW_FILE_DOCUMENT'),
    'a cancelled document is refused'
  );
  await rejects(
    insertInvoiceNowFile(fyo, base({ document: 'SINV-NOT-THERE' })),
    code('INVOICENOW_FILE_DOCUMENT'),
    'a missing document is refused'
  );
  await rejects(
    insertInvoiceNowFile(fyo, base({ documentUuid: UUID_B })),
    code('INVOICENOW_FILE_DOCUMENT'),
    'another UUID is refused'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ xml: xmlOf('hash'), sha256: 'f'.repeat(64) })
    ),
    code('INVOICENOW_FILE_HASH_MISMATCH'),
    'a hash that isn’t the bytes’ is refused'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ xml: Buffer.from([0x3c, 0xff, 0xfe, 0x3e]) })
    ),
    code('INVOICENOW_FILE_NOT_UTF8'),
    'bytes that aren’t UTF-8 are refused'
  );
  await rejects(
    insertInvoiceNowFile(fyo, base({ approvalSignatureCheck: null })),
    code('INVOICENOW_FILE_INVALID'),
    'one document needs its signature check'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ schemaName: 'JournalEntry' as 'SalesInvoice' })
    ),
    code('INVOICENOW_FILE_INVALID'),
    'another schema is refused'
  );
  await rejects(
    insertInvoiceNowFile(
      fyo,
      base({ kind: 'aggregate', document: 'POS-20260310', covers: [] })
    ),
    code('INVOICENOW_FILE_INVALID'),
    'an aggregate lists what it covers'
  );
  t.equal(await count(), rows, 'nothing was written');

  const agg = await insertInvoiceNowFile(
    fyo,
    base({
      kind: 'aggregate',
      document: 'POS-20260310',
      documentUuid: '8b3e4c5d-6f70-5a82-8c9d-2e3f4a5b6c7d',
      covers: [{ schemaName: 'SalesInvoice', name: posted }],
      approvalRef: null,
      approvalKind: null,
      approvalContentHash: null,
      approvalSignatureCheck: null,
      documentContentHash: null,
      identitySource: null,
    })
  );
  const row = await rawRow(agg.name);
  t.equal(row.kind, 'aggregate', 'an aggregate is stored');
  t.deepEqual(JSON.parse(row.covers as string), [
    { schemaName: 'SalesInvoice', name: posted },
  ]);
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
