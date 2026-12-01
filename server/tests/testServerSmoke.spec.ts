/**
 * Headless core smoke test (`yarn server:smoke`, also part of `yarn test`).
 *
 * 1. Start the HTTP server on a temp `.books.db` that does not exist yet
 *    (company created with chart of accounts).
 * 2. GET /health over HTTP.
 * 3. Through fyo docs in the server process: create a customer, an item and a
 *    sales invoice. A direct submit is refused by the posting gate (nothing
 *    written); after an approval it submits and the ledger entries balance.
 * 4. Stop, make the file look like an older version with a pending patch,
 *    restart on the same file: the patch runs and the books are unchanged.
 * 5. Start on a port that is already bound: start fails with EADDRINUSE and
 *    no company file is created (the port is bound before the file is opened).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import http from 'http';
import { AddressInfo } from 'net';
import { decideApproval, requestApproval } from 'agent-tools/approvals';
import { PostingRefusedError } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import { SalesInvoice } from 'models/baseModels/SalesInvoice/SalesInvoice';
import os from 'os';
import path from 'path';
import { startServer, RunningServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { assertBooksSound } from 'tests/booksSound';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-smoke-'));
const dbPath = path.join(tmpDir, 'smoke.books.db');
const newCompany = { companyName: 'Smoke Test Co', country: 'United States' };

let running: RunningServer | undefined;
let invoiceName = '';
let grandTotal = '';

interface LedgerRow {
  account: string;
  debit: string;
  credit: string;
}

async function getLedger(name: string) {
  return (await getFyo().db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    // Pacioli (#54): live rows only; a reverted pair would otherwise count.
    filters: {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: name,
      reverted: false,
    },
  })) as unknown as LedgerRow[];
}

function sumLedger(rows: LedgerRow[]) {
  const fyo = getFyo();
  let debit = fyo.pesa(0);
  let credit = fyo.pesa(0);
  for (const row of rows) {
    debit = debit.add(row.debit);
    credit = credit.add(row.credit);
  }

  return { debit, credit };
}

test('smoke: start server on a new temp DB', async (t) => {
  t.notOk(fs.existsSync(dbPath), 'db file does not exist before start');
  running = await startServer({ port: 0, dbPath, newCompany });

  t.ok(fs.existsSync(dbPath), 'db file created');
  t.equal(running.core.created, true, 'core reports created');
  t.ok(
    /^http:\/\/127\.0\.0\.1:\d+$/.test(running.url),
    `bound to loopback: ${running.url}`
  );

  const accounts = await getFyo().db.count(ModelNameEnum.Account);
  t.ok(accounts > 50, `chart of accounts created (${accounts} accounts)`);
});

test('smoke: GET /health', async (t) => {
  const res = await fetch(`${running!.url}/health`);
  const body = (await res.json()) as Record<string, unknown>;
  t.equal(res.status, 200, 'status 200');
  t.equal(body.dbPath, dbPath, 'dbPath');
  t.equal(body.companyName, newCompany.companyName, 'companyName');
});

test('smoke: customer + item + sales invoice, submit, ledger balances', async (t) => {
  const fyo = getFyo();

  const party = fyo.doc.getNewDoc(ModelNameEnum.Party, {
    name: 'Smoke Customer',
    role: 'Customer',
  });
  await party.sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Party, 'Smoke Customer'), 'customer');

  const item = fyo.doc.getNewDoc(ModelNameEnum.Item, {
    name: 'Smoke Widget',
    rate: 125.5,
    for: 'Sales',
  });
  await item.sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Item, 'Smoke Widget'), 'item');

  // Fill the invoice the way the form does (doc.set), so the models'
  // formulas run: rate from the item, amounts, totals, debtor account.
  // getNewDoc(schema, data) alone does NOT run formulas.
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice) as SalesInvoice;
  await sinv.set('party', 'Smoke Customer');
  await sinv.append('items', {});
  const row = sinv.items![0];
  await row.set('item', 'Smoke Widget');
  await row.set('quantity', 3);
  await sinv.sync();
  invoiceName = sinv.name!;

  t.equal((await getLedger(invoiceName)).length, 0, 'draft posts nothing');

  // Spike 03 / WP1.4: a direct submit in the server process without an
  // approval is refused by the posting gate, and nothing is written.
  let refused: unknown = null;
  try {
    await sinv.submit();
  } catch (error) {
    refused = error;
  }
  t.equal(
    (refused as PostingRefusedError)?.name,
    'PostingRefusedError',
    'direct submit without approval refused'
  );
  t.equal(
    (refused as PostingRefusedError)?.code,
    'APPROVAL_REQUIRED',
    'refused with APPROVAL_REQUIRED'
  );
  t.equal(sinv.submitted, false, 'in-memory doc not submitted');
  t.equal(
    await fyo.getValue(ModelNameEnum.SalesInvoice, invoiceName, 'submitted'),
    false,
    'stored doc still a draft'
  );
  t.equal((await getLedger(invoiceName)).length, 0, 'refused submit posts nothing');

  // With a current, signed approval the same instance posts.
  const savedToken = process.env.PACIOLI_APPROVER_TOKEN;
  const token = 'smoke-approver-token-0123456789abcdef';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  try {
    const { record } = await requestApproval(fyo, {
      schemaName: 'SalesInvoice',
      name: invoiceName,
      agentId: 'smoke',
      reason: 'smoke test',
      key: 'smoke-1',
    });
    await decideApproval(
      fyo,
      record.id,
      {
        decision: 'approve',
        approverId: 'smoke-approver',
        approverKind: 'human',
        reason: 'smoke test',
      },
      token
    );
    await sinv.submit();
  } finally {
    if (savedToken === undefined) {
      delete process.env.PACIOLI_APPROVER_TOKEN;
    } else {
      process.env.PACIOLI_APPROVER_TOKEN = savedToken;
    }
  }
  t.equal(sinv.submitted, true, `${invoiceName} submitted`);

  grandTotal = sinv.grandTotal!.float.toFixed(2);
  t.equal(grandTotal, '376.50', 'grand total = 3 x 125.50');

  const rows = await getLedger(invoiceName);
  const { debit, credit } = sumLedger(rows);
  t.ok(rows.length >= 2, `${rows.length} ledger entries`);
  t.ok(debit.gt(0), 'ledger total is not zero');
  t.ok(debit.eq(credit), `debits ${debit.float} == credits ${credit.float}`);
  t.ok(debit.eq(sinv.grandTotal!), 'debits == invoice grand total');

  const debtor = rows.find((r) => r.account === sinv.account);
  t.ok(
    debtor && fyo.pesa(debtor.debit).eq(sinv.grandTotal!),
    `${sinv.account!} debited with grand total`
  );
  t.ok(
    sinv.outstandingAmount!.eq(sinv.grandTotal!),
    'outstanding == grand total'
  );
});

test('smoke: stop, simulate pending patch, reopen same file', async (t) => {
  await running!.close();
  running = undefined;

  // Pretend the file was written by an old version that never ran testPatch.
  const raw = new BetterSQLite3(dbPath);
  raw.prepare(`delete from PatchRun where name = 'testPatch'`).run();
  raw
    .prepare(
      `update SingleValue set value = '0.4.0'
       where parent = 'SystemSettings' and fieldname = 'version'`
    )
    .run();
  raw.close();

  running = await startServer({ port: 0, dbPath, newCompany: {} });
  t.equal(running.core.created, false, 'opened, not re-created');
  t.equal(running.core.companyName, newCompany.companyName, 'same company');

  const fyo = getFyo();
  const patchRun = await fyo.db.getAllRaw('PatchRun', {
    fields: ['name', 'version', 'failed'],
    filters: { name: 'testPatch' },
  });
  t.equal(patchRun.length, 1, 'pending patch ran on open');
  t.equal(patchRun[0]?.version, '0.4.0', 'patch ran against old version');
  t.equal(running.core.dbVersion, running.core.appVersion, 'version updated');

  const rows = await getLedger(invoiceName);
  const { debit, credit } = sumLedger(rows);
  t.ok(debit.eq(credit), 'ledger still balances after reopen');
  t.equal(debit.float.toFixed(2), grandTotal, 'ledger total unchanged');
  // Pacioli (#54): the server's company is sound after the reopen.
  await assertBooksSound(getFyo(), 'testServerSmoke.spec.ts');
});

test('smoke: port in use → no company file is created', async (t) => {
  // The core is a singleton; close it so startServer really tries a new file.
  await running?.close();
  running = undefined;

  const blocker = http.createServer();
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const { port } = blocker.address() as AddressInfo;
  const busyDbPath = path.join(tmpDir, 'port-in-use.books.db');

  let code: unknown;
  try {
    await startServer({ port, dbPath: busyDbPath, newCompany });
  } catch (error) {
    code = (error as NodeJS.ErrnoException).code;
  }

  await new Promise<void>((resolve) => blocker.close(() => resolve()));
  t.equal(code, 'EADDRINUSE', 'start fails with EADDRINUSE');
  t.notOk(fs.existsSync(busyDbPath), 'no company file created');
  t.equal(
    fs.readdirSync(tmpDir).filter((f) => f.startsWith('port-in-use')).length,
    0,
    'no partial or .failed file either'
  );
});

test('smoke: cleanup', async (t) => {
  await running?.close();
  running = undefined;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.notOk(fs.existsSync(tmpDir), 'temp dir removed');
});
