/**
 * Spike 04 r2, lead item 7 (agent-verify s04 r1 §4.1): a company's first
 * server session has its own country's schema, not India's, and a database
 * error's SQL text is not returned to the caller.
 *
 * Before: creating a company ran the updateSchemas patch, which reconnected
 * without a country code; DatabaseCore.getCountryCode found no countryCode
 * yet and gave 'in'. A Vietnam company's first session then had no
 * Party.taxId (500 "no such column: taxId").
 */
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { toAgentToolError } from 'agent-tools/errors';
import { DatabaseError } from 'fyo/utils/errors';
import { JournalPartyError } from 'models/baseModels/JournalEntry/journalParty';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import { Router } from 'server/http';
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { DATABASE_ERROR_MESSAGE, isRawDatabaseError } from 'utils/sqlError';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-first-'));
const dbPath = path.join(tmpDir, 'vn.books.db');
let running: RunningServer | undefined;

test('a Vietnam company created by the server', async (t) => {
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Công ty TNHH Mẫu Thử', country: 'Vietnam' },
  });
  const fyo = getFyo();
  t.equal(running.core.created, true, 'created in this session');
  t.equal(fyo.singles.SystemSettings?.countryCode, 'vn', 'countryCode vn');

  const party = fyo.schemaMap.Party!.fields.map((f) => f.fieldname);
  t.ok(party.includes('taxId'), 'Party has taxId in the first session');
  t.notOk(party.includes('gstin'), 'and not India’s gstin');
  const invoice = fyo.schemaMap.SalesInvoice!.fields.map((f) => f.fieldname);
  t.ok(
    ['invoiceSeries', 'invoiceNumber', 'invoiceDate'].every((f) =>
      invoice.includes(f)
    ),
    'SalesInvoice has the Vietnam invoice fields'
  );
});

test('the first session uses taxId and the invoice fields', async (t) => {
  const fyo = getFyo();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách hàng A',
      role: 'Customer',
      taxId: '0100000001',
    })
    .sync();
  const [party] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['taxId'],
    filters: { name: 'Khách hàng A' },
  })) as { taxId: string }[];
  t.equal(party?.taxId, '0100000001', 'taxId stored');

  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: '5113 - Doanh thu cung cấp dịch vụ',
    })
    .sync();
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'Khách hàng A',
    account: '131 - Phải thu của khách hàng',
    date: parseCalendarDate('2026-03-01'),
    invoiceSeries: '1C26TMT',
    invoiceNumber: '00000001',
    invoiceDate: parseCalendarDate('2026-03-01'),
    items: [{ item: 'Dịch vụ', rate: fyo.pesa(1000000), quantity: 1 }],
  });
  await inv.sync();
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['invoiceSeries', 'invoiceNumber'],
    filters: { name: inv.name! },
  })) as { invoiceSeries: string; invoiceNumber: string }[];
  t.deepEqual(
    [row?.invoiceSeries, row?.invoiceNumber],
    ['1C26TMT', '00000001'],
    'the invoice fields are stored (draft; no approval needed)'
  );
});

test('the same file reopened keeps its schema', async (t) => {
  await running?.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.equal(running.core.created, false, 'opened, not created');
  t.ok(
    getFyo()
      .schemaMap.Party!.fields.map((f) => f.fieldname)
      .includes('taxId'),
    'taxId still there'
  );
  const [party] = (await getFyo().db.getAllRaw(ModelNameEnum.Party, {
    fields: ['taxId'],
    filters: { name: 'Khách hàng A' },
  })) as { taxId: string }[];
  t.equal(party?.taxId, '0100000001', 'and its value');
  await running.close();
  running = undefined;
});

test('a database error: logged, not returned', async (t) => {
  const sqlite = Object.assign(
    new Error(
      'select `name`, `taxId` from `Party` where `name` = ? - no such column: taxId'
    ),
    { name: 'SqliteError', code: 'SQLITE_ERROR' }
  );
  t.ok(isRawDatabaseError(sqlite), 'a SqliteError is raw database text');
  t.ok(
    isRawDatabaseError(new Error('no such column: taxId')),
    'so is "no such column"'
  );
  t.notOk(
    isRawDatabaseError(new Error('Account 1121-01 does not exist')),
    'a business message is not'
  );
  t.ok(
    isRawDatabaseError(
      new DatabaseError(
        'SqliteError\nselect `taxId` from `Party` - no such column: taxId'
      )
    ),
    "fyo's DatabaseError wrapping driver text is"
  );

  // core-verify s04r2 R3: a core refusal that quotes user data whose name
  // reads like SQL keeps its code.
  const role = new JournalPartyError(
    'PARTY_ROLE_MISMATCH',
    'row 1 (331 - Phải trả cho người bán): Update Set Co is a Customer; a ' +
      'Payable account takes a Supplier or Both party.'
  );
  t.notOk(
    isRawDatabaseError(role),
    'a core error naming "Update Set Co" is not'
  );
  const kept = toAgentToolError(role);
  t.deepEqual(
    [kept.code, kept.details?.coreCode, kept.message.includes('Update Set Co')],
    ['BUSINESS_RULE_VIOLATION', 'PARTY_ROLE_MISMATCH', true],
    'and reaches the agent with its code'
  );

  const quiet = console.error;
  console.error = () => undefined;
  try {
    const agentError = toAgentToolError(sqlite);
    t.equal(agentError.code, 'EXECUTION_ERROR', 'agent tools: EXECUTION_ERROR');
    t.equal(agentError.message, DATABASE_ERROR_MESSAGE, 'with a fixed message');
    t.notOk(
      JSON.stringify(agentError.toJSON()).includes('taxId'),
      'no SQL in the agent error'
    );

    const router = new Router();
    router.get('/boom', () => {
      throw sqlite;
    });
    const server = http.createServer(
      (req, res) => void router.handle(req, res)
    );
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/boom`);
    const body = await res.text();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    t.equal(res.status, 500, 'HTTP 500');
    t.ok(body.includes(DATABASE_ERROR_MESSAGE), 'with the fixed message');
    t.notOk(/select|taxId/i.test(body), `no SQL in the body: ${body}`);
  } finally {
    console.error = quiet;
  }
});

test('cleanup', (t) => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.notOk(fs.existsSync(tmpDir), 'temp dir removed');
  t.end();
});
