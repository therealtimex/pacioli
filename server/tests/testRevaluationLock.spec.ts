/**
 * Spike 04 r3 item 5, over HTTP: a revaluation draft's basis cannot be
 * changed or cleared once written (REVALUATION_BASIS_LOCKED), so a draft
 * made stale by a later receipt is still refused at submit_document
 * (REVALUATION_STALE), with its approval in place. No agent tool can set
 * the basis. Synthetic company and figures (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';

const APPROVER_TOKEN = 'reval-lock-approver-token-0123456789';
const AGENT_TOKEN = 'reval-lock-agent-token-0123456789abcd';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-reval-'));
const dbPath = path.join(tmpDir, 'vn.books.db');
let server: RunningServer | undefined;
let seq = 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function call(tool: string, input: Record<string, unknown>) {
  const res = await fetch(`${server!.url}/api/agent-tools/${tool}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: JSON.stringify({
      idempotencyKey: `reval-lock-${++seq}`,
      agentId: 'books-agent',
      reason: 'r3 revaluation lock test',
      ...input,
    }),
  });
  return { status: res.status, body: (await res.json()) as Any };
}

async function ok(tool: string, input: Record<string, unknown>) {
  const res = await call(tool, input);
  if (!res.body.success) {
    throw new Error(
      `${tool}: ${res.status} ${String(res.body.code)} ${String(
        res.body.error
      )}`
    );
  }
  return res.body.result as Any;
}

async function approve(schemaName: string, name: string) {
  const req = await ok('request_approval', { schemaName, name });
  const res = await fetch(
    `${server!.url}/api/approvals/${String(req.approval.id)}/decide`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${APPROVER_TOKEN}`,
      },
      body: JSON.stringify({
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'Checked; OK to post.',
      }),
    }
  );
  const body = (await res.json()) as Any;
  if (!body.success) {
    throw new Error(`decide: ${String(body.code)} ${String(body.error)}`);
  }
}

async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return ok('submit_document', { schemaName, name });
}

const journal = (date: string, ref: string, lines: Any[]) =>
  ok('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: ref,
    lines,
  });

let reval = '';

test('setup: a Vietnam company over HTTP, USD 100 at 25,000', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Công ty Mẫu FX', country: 'Vietnam' },
  });
  await createSubAccount(getFyo(), {
    parent: '1122',
    code: '1122-01',
    name: 'Ngân hàng A - USD',
    currency: 'USD',
  });
  const opening = await journal('2026-06-01', 'OPEN-USD', [
    { account: '1122-01', foreignDebit: '100', exchangeRate: '25000' },
    { account: '4111', credit: '2500000' },
  ]);
  await post('JournalEntry', opening.name);
  t.pass(`opening ${String(opening.name)} posted`);
});

test('no agent tool sets the basis', async (t) => {
  const res = await call('create_draft_journal_entry', {
    date: '2026-12-31',
    referenceNumber: 'FAKE-REVAL',
    revaluationBasis: '{"date":"2026-12-31","rates":{"USD":"1"}}',
    lines: [
      { account: '6422', debit: '1000' },
      { account: '4111', credit: '1000' },
    ],
  });
  const name = res.body.result?.name as string | undefined;
  const stored = name
    ? (
        (await getFyo().db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['revaluationBasis'],
          filters: { name },
        })) as { revaluationBasis?: string }[]
      )[0]?.revaluationBasis ?? null
    : null;
  t.ok(
    res.status === 400 || !stored,
    `create_draft_journal_entry with revaluationBasis: ${res.status} ${String(
      res.body.code ?? ''
    )}, stored basis ${String(stored)}`
  );
});

test('a stale revaluation keeps its basis and is refused over HTTP', async (t) => {
  const out = await ok('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [{ currency: 'USD', rate: '25400' }],
  });
  reval = out.journalEntry.name as string;
  await approve('JournalEntry', reval);

  // A receipt on the account after the draft was approved.
  const receipt = await journal('2026-12-31', 'BC-USD-10', [
    { account: '1122-01', foreignDebit: '10', exchangeRate: '25500' },
    { account: '5113', credit: '255000' },
  ]);
  await post('JournalEntry', receipt.name);

  // Clearing the basis in the server's own process is refused.
  const fyo = getFyo();
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, reval, {
    skipDocumentCache: true,
  });
  const basis = doc.revaluationBasis as string;
  try {
    await doc.setAndSync({ revaluationBasis: '' });
    t.fail('cleared');
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'REVALUATION_BASIS_LOCKED',
      'clearing the basis: REVALUATION_BASIS_LOCKED'
    );
  }

  const res = await call('submit_document', {
    schemaName: 'JournalEntry',
    name: reval,
  });
  t.deepEqual(
    [res.status, res.body.code, res.body.details?.coreCode],
    [422, 'BUSINESS_RULE_VIOLATION', 'REVALUATION_STALE'],
    'submit_document: 422 REVALUATION_STALE'
  );
  const [stored] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['submitted', 'revaluationBasis'],
    filters: { name: reval },
  })) as { submitted: number; revaluationBasis: string }[];
  t.deepEqual(
    [
      stored.submitted,
      stored.revaluationBasis === basis,
      await fyo.db.count(ModelNameEnum.AccountingLedgerEntry, {
        filters: { referenceName: reval },
      }),
    ],
    [0, true, 0],
    'still a draft with its basis, nothing posted'
  );

  // Re-drafting makes a new entry, which posts.
  const again = await ok('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [{ currency: 'USD', rate: '25400' }],
  });
  t.notEqual(again.journalEntry.name, reval, 'a new entry');
  const done = await post('JournalEntry', again.journalEntry.name);
  t.ok(done, 'and it posts');
});

test('cleanup', async (t) => {
  await server?.close();
  server = undefined;
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.notOk(fs.existsSync(tmpDir), 'temp dir removed');
});
