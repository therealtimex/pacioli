/**
 * core2 r133 item 3 (verifier-2 r132b S4-1): tests/invariants/check-invariants.mjs
 * had no spec, so its get_trial_balance read (core2 r132b: as posted, to
 * compare with the ledger rows' own period sums) was read, never run. Here
 * it runs as the verifier runs it, a separate process against the headless
 * server, on a synthetic company whose books start with an Opening Entry on
 * the period's first day: the one case where get_trial_balance's default
 * (core2 r132: that entry is the opening) differs from the ledger as posted.
 * Invariants 1, 3 and 9 (the ones that read get_trial_balance); the month's
 * documents come from the scenario driver, as in testAgentToolsServer.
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
const APPROVER_TOKEN = 'invariants-test-approver-token-012345';
const AGENT_TOKEN = 'invariants-test-agent-token-0123456789a';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-invariants-'));
const dbPath = path.join(tmpDir, 'invariants.books.db');
const newCompany = {
  companyName: 'Invariants Opening Co',
  country: 'United States',
};
const root = path.resolve(__dirname, '..', '..');
const scenario = path.join(root, 'agent-tools', 'scenario.mjs');
const checker = path.join(root, 'tests', 'invariants', 'check-invariants.mjs');
const env = () => ({
  ...process.env,
  PACIOLI_APPROVER_TOKEN: APPROVER_TOKEN,
  PACIOLI_AGENT_TOOL_TOKEN: AGENT_TOKEN,
});

let server: RunningServer | undefined;
let opening = '';

async function http(
  method: string,
  route: string,
  body: unknown,
  token: string
): Promise<Record<string, any>> {
  const res = await fetch(`${server!.url}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await res.json()) as Record<string, any>;
}
const tool = (name: string, input: Record<string, unknown>) =>
  http('POST', `/api/agent-tools/${name}`, input, AGENT_TOKEN);
const who = (tag: string) => ({
  idempotencyKey: `invariants-${tag}`,
  agentId: 'invariants-test',
  reason: 'check-invariants spec (synthetic)',
});

test('setup: a company whose books start with an Opening Entry on 2026-10-01, then the October scenario', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({ port: 0, dbPath, newCompany });

  // A non-bank asset and an equity account, leaves, from the chart.
  const leaves = (await getFyo().db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'accountType'],
    filters: { isGroup: false },
  })) as { name: string; rootType: string; accountType: string | null }[];
  const asset = leaves.find(
    (a) =>
      a.rootType === 'Asset' &&
      !['Bank', 'Cash', 'Receivable', 'Stock'].includes(a.accountType ?? '')
  );
  const equity = leaves.find((a) => a.rootType === 'Equity');
  t.ok(asset && equity, `${asset?.name} and ${equity?.name}`);

  const draft = await tool('create_draft_journal_entry', {
    ...who('opening'),
    date: '2026-10-01',
    entryType: 'Opening Entry',
    userRemark: 'Opening balances (synthetic)',
    lines: [
      { account: asset!.name, debit: '1234.56' },
      { account: equity!.name, credit: '1234.56' },
    ],
  });
  t.ok(draft.success, `drafted: ${draft.code ?? ''}`);
  opening = draft.result.document ?? draft.result.name;
  const asked = await tool('request_approval', {
    ...who('opening-approval'),
    schemaName: 'JournalEntry',
    name: opening,
  });
  const id = asked.result.approval.id;
  const decided = await http(
    'POST',
    `/api/approvals/${id}/decide`,
    {
      decision: 'approve',
      approverId: 'controller@invariants',
      approverKind: 'human',
      reason: 'Opening balances checked (synthetic).',
    },
    APPROVER_TOKEN
  );
  t.ok(decided.success, `approved: ${decided.code ?? ''}`);
  const posted = await tool('submit_document', {
    ...who('opening-submit'),
    schemaName: 'JournalEntry',
    name: opening,
  });
  t.ok(posted.success, `posted: ${posted.code ?? ''}`);

  await run(
    process.execPath,
    [scenario, '--base-url', server.url, '--month', '2026-10', '--quiet'],
    { maxBuffer: 16 * 1024 * 1024, env: env() }
  );

  // The premise: get_trial_balance (default) reads the entry as October's
  // opening, so its period differs from the ledger as posted.
  const shown = await tool('get_trial_balance', {
    fromDate: '2026-10-01',
    toDate: '2026-10-31',
  });
  const posted2 = await tool('get_trial_balance', {
    fromDate: '2026-10-01',
    toDate: '2026-10-31',
    bookStartOpening: false,
  });
  t.deepEqual(
    [
      shown.result.totals.openingDebit,
      Math.round(
        (Number(posted2.result.totals.debit) -
          Number(shown.result.totals.debit)) *
          100
      ),
    ],
    ['1234.56', 123456],
    'the entry is the opening by default and the period’s as posted'
  );
});

test('check-invariants.mjs 1, 3 and 9 pass for October, on the books that start that day', async (t) => {
  let out = '';
  let code = 0;
  try {
    out = (
      await run(
        process.execPath,
        [
          checker,
          '--db',
          dbPath,
          '--base-url',
          server!.url,
          '--from',
          '2026-10-01',
          '--to',
          '2026-10-31',
          '--agent-token',
          AGENT_TOKEN,
          '--only',
          '1,3,9',
          '--json',
        ],
        { maxBuffer: 16 * 1024 * 1024, env: env() }
      )
    ).stdout;
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    code = err.code ?? 1;
    out = err.stdout ?? '';
    t.comment(String(err.stderr ?? '').slice(0, 2000));
  }
  const report = JSON.parse(out || '{}') as {
    passed?: number;
    failed?: number;
    results?: { id: string; name: string; ok: boolean; detail: string }[];
  };
  const failed = (report.results ?? []).filter((r) => !r.ok);
  t.deepEqual(
    failed.map((r) => `${r.id} ${r.name}: ${r.detail}`),
    [],
    'no invariant fails'
  );
  t.equal(code, 0, 'exit 0');
  const names = (report.results ?? []).map((r) => r.name);
  t.ok(
    names.some((n) => /get_trial_balance per-account period/.test(n)) &&
      names.some((n) => /get_trial_balance period debit\/credit/.test(n)),
    'the get_trial_balance checks ran'
  );
});

test('close', async (t) => {
  await server?.close();
  t.end();
});
