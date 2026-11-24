/**
 * TEMPORARY stand-alone host for the agent tools, used until core-dev's
 * headless server (spike/core) is merged. It opens (or creates) a company DB
 * with fyo in-process and mounts only the agent-tools handler.
 *
 *   PACIOLI_DB_PATH=./.pacioli/dev.books.db PACIOLI_PORT=8765 \
 *     node -r ts-node/register -r tsconfig-paths/register agent-tools/devServer.ts
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { DateTime } from 'luxon';
import setupInstance from 'src/setup/setupInstance';
import { initializeInstance } from 'src/utils/initialization';
import { getFiscalYear } from 'utils/misc';
import { createAgentToolsHandler } from './http';

async function openCompany(dbPath: string): Promise<Fyo> {
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: false,
    isElectron: false,
  });

  if (dbPath !== ':memory:' && fs.existsSync(dbPath)) {
    await initializeInstance(dbPath, false, '', fyo);
    return fyo;
  }

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  await setupInstance(
    dbPath,
    {
      logo: null,
      companyName: process.env.PACIOLI_COMPANY_NAME ?? 'Pacioli Dev Co',
      country: process.env.PACIOLI_COUNTRY ?? 'India',
      fullname: 'Pacioli Agent',
      email: 'agent@example.com',
      bankName: 'Dev Bank',
      currency: process.env.PACIOLI_CURRENCY ?? 'INR',
      fiscalYearStart: DateTime.fromJSDate(getFiscalYear('04-01', true)!).toISODate()!,
      fiscalYearEnd: DateTime.fromJSDate(getFiscalYear('04-01', false)!).toISODate()!,
      chartOfAccounts: process.env.PACIOLI_COA ?? 'India - Chart of Accounts',
    },
    fyo
  );
  return fyo;
}

async function main() {
  const dbPath = process.env.PACIOLI_DB_PATH ?? path.resolve('.pacioli/dev.books.db');
  const port = Number(process.env.PACIOLI_PORT ?? 8765);
  const fyo = await openCompany(dbPath);
  const handle = createAgentToolsHandler({ getFyo: () => fyo });

  const server = http.createServer((req, res) => {
    void (async () => {
      if (await handle(req, res)) return;
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', app: 'pacioli-agent-tools-dev', dbPath }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Not found', code: 'NOT_FOUND' }));
    })();
  });

  server.listen(port, '127.0.0.1', () => {
    // eslint-disable-next-line no-console
    console.log(`agent tools dev server on http://127.0.0.1:${port} (db: ${dbPath})`);
  });

  const shutdown = () => {
    server.close();
    void fyo.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
