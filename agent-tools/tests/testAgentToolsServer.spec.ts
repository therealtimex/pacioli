/**
 * End to end through the headless server: the WP3 scenario driver runs as a
 * separate process against `startServer` over HTTP, then again after a
 * server restart on the same DB file (idempotency is persisted, not in
 * memory).
 */
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { startServer, RunningServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { promisify } from 'util';

const run = promisify(execFile);
const APPROVER_TOKEN = 'server-test-approver-token-0123456789';
const AGENT_TOKEN = 'server-test-agent-token-0123456789ab';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-agent-'));
const dbPath = path.join(tmpDir, 'agent.books.db');
const newCompany = { companyName: 'Agent Scenario Co', country: 'United States' };
const scenario = path.resolve(__dirname, '..', 'scenario.mjs');

let server: RunningServer | undefined;

interface Summary {
  counts: Record<string, number>;
  http: { writes: number; replayed: number; created: number };
  approver: { decisions: number; replayed: number };
  probes: { name: string; ok: boolean; got: string }[];
  outstandingPurchases: { totalOutstanding: string };
  draftInvoices: string[];
  outstanding: { totalOutstanding: string };
  trialBalance: { balanced: boolean; totals: Record<string, string> };
}

async function runScenario(url: string): Promise<Summary> {
  const { stdout } = await run(
    process.execPath,
    [scenario, '--base-url', url, '--month', '2026-10', '--quiet'],
    {
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, PACIOLI_APPROVER_TOKEN: APPROVER_TOKEN, PACIOLI_AGENT_TOOL_TOKEN: AGENT_TOKEN },
    }
  );
  return JSON.parse(stdout) as Summary;
}

async function snapshot() {
  const fyo = getFyo();
  const tables = ['SalesInvoice', 'PurchaseInvoice', 'Payment', 'AccountingLedgerEntry', 'Party', 'Item', 'AgentToolCall', 'AgentApproval'];
  const counts: Record<string, number> = {};
  for (const t of tables) counts[t] = await fyo.db.count(t);
  return counts;
}

let first: Summary;
let rowsAfterFirst: Record<string, number>;

test('agent tools mounted on the headless server', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({ port: 0, dbPath, newCompany });
  // Issue 372: a new company's agents need their key from the start.
  const authorization = `Bearer ${AGENT_TOKEN}`;
  t.equal((await fetch(`${server.url}/api/agent-tools`)).status, 401, 'no key: refused');
  const res = await fetch(`${server.url}/api/agent-tools`, { headers: { authorization } });
  t.equal(res.status, 200);
  const manifest = (await res.json()) as { tools: { name: string }[] };
  t.ok(manifest.tools.length >= 6, 'manifest served by server/routes/agentTools');

  const bad = await fetch(`${server.url}/api/agent-tools/create_draft_sales_invoice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization },
    body: JSON.stringify({ party: 'x' }),
  });
  t.equal(bad.status, 400);
  t.equal(((await bad.json()) as { code: string }).code, 'VALIDATION_ERROR');
});

test('scenario v2: one month, both sides, approvals, over HTTP', async (t) => {
  first = await runScenario(server!.url);
  const c = first.counts;
  t.ok(c.invoicesSubmitted >= 30, `${c.invoicesSubmitted} sales invoices posted`);
  t.ok(c.customerPayments >= 15, `${c.customerPayments} customer payments`);
  t.ok(c.purchaseInvoicesSubmitted >= 15, `${c.purchaseInvoicesSubmitted} purchase invoices posted`);
  t.ok(c.supplierPayments >= 8, `${c.supplierPayments} supplier payments`);
  t.ok(c.customerPartialPayments > 0 && c.supplierPartialPayments > 0, 'partial payments on both sides');
  t.ok(c.rejected >= 1, `${c.rejected} rejected drafts never posted`);
  t.ok(c.staleThenReapproved >= 1, `${c.staleThenReapproved} stale approvals re-approved`);
  t.ok(c.salesCreditNotes >= 3 && c.purchaseCreditNotes >= 1, `${c.salesCreditNotes} sales and ${c.purchaseCreditNotes} purchase credit notes posted`);
  t.ok(c.partialCreditNotes >= 1, `${c.partialCreditNotes} partial credit notes`);
  t.ok(first.probes.length >= 7 && first.probes.every((p) => p.ok), 'every refusal probe refused');
  t.ok(first.probes.some((p) => p.name === 'decide with the agent token' && p.got === 'FORBIDDEN'), 'agent token cannot decide');
  t.equal(first.http.replayed, 0);
  t.equal(first.trialBalance.balanced, true, 'trial balance balanced');

  const fyo = getFyo();
  const draftEntries = await fyo.db.count('AccountingLedgerEntry', {
    filters: { referenceName: ['in', first.draftInvoices] },
  });
  t.equal(draftEntries, 0, 'drafts posted nothing');
  rowsAfterFirst = await snapshot();
});

test('scenario re-run after a server restart replays everything', async (t) => {
  await server!.close();
  server = await startServer({ port: 0, dbPath, newCompany });
  t.equal(server.core.created, false, 'reopened the same company file');

  const second = await runScenario(server.url);
  t.equal(second.http.created, 0, 'no write created anything');
  t.equal(second.http.replayed, second.http.writes, 'every write replayed');
  t.equal(second.approver.replayed, second.approver.decisions, 'every decision replayed');
  t.ok(second.probes.every((p) => p.ok), 'probes still refused');
  t.deepEqual(await snapshot(), rowsAfterFirst, 'row counts identical');
  t.deepEqual(second.trialBalance, first.trialBalance, 'trial balance identical');
  t.equal(second.outstanding.totalOutstanding, first.outstanding.totalOutstanding);
  t.equal(second.outstandingPurchases.totalOutstanding, first.outstandingPurchases.totalOutstanding);
});

test('cleanup: agent tools server', async () => {
  await server?.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
