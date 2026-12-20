/** Issue 234 R2: a copy uses the books' posting and report engines. Synthetic US data. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import test from 'tape';
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool, invokeWhatIfForTest } from 'agent-tools/invoke';
import { createCopy } from 'agent-tools/whatif/registry';
import { setWhatIfOpener } from 'agent-tools/whatif/session';
import { getProfitAndLossTool, getBalanceSheetTool } from 'agent-tools/tools/statements';
import { getTrialBalance } from 'agent-tools/tools/trialBalance';
import { readWhatIfTool } from 'agent-tools/tools/whatifSession';
import { openCompanyFyo } from 'server/core';
import { openWhatIfFyo } from 'server/whatif/open';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif234-parity-'));
const file = path.join(dir, 'pacioli.books.db');
const copyFile = path.join(dir, 'whatif', 'parity', 'whatif.db');
const ownerKey = 'whatif-parity-owner-token-abcdefghijklmnopqrstuvwxyz';
const oldOwnerKey = process.env.PACIOLI_APPROVER_TOKEN;
let books: Fyo;
let copy: Fyo;
let expense: string;
let cash: string;
let n = 0;

function data(amount: string) {
  return {
    date: '2026-03-10',
    userRemark: 'Synthetic expense plan',
    lines: [{ account: expense, debit: amount }, { account: cash, credit: amount }],
  };
}
async function write(name: string, input: Record<string, unknown>) {
  return (await invokeAgentTool(books, name, {
    idempotencyKey: `parity-books-${++n}`,
    agentId: 'parity-agent',
    reason: 'Parity check',
    ...input,
  })).result as Any;
}
function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).filter(([key]) =>
      !['company', 'companyName'].includes(key)
    ).map(([key, inner]) => [key, clean(inner)]));
  return value;
}

test('setup: the same books snapshot for an approved entry and a copy entry', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = ownerKey;
  books = await openCompanyFyo(file, {
    companyName: 'Parity Sample Co', country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as never);
  const accounts = (await books.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
  })) as { name: string; rootType: string; isGroup: number; accountType: string }[];
  expense = accounts.find((row) => row.rootType === 'Expense' && !Number(row.isGroup))!.name;
  cash = accounts.find((row) => !Number(row.isGroup) && row.accountType === 'Cash')!.name;
  await createCopy(books, 'main', {
    id: 'parity', name: 'Try the same expense', createdBy: 'parity-agent',
    reason: 'Parity check', callKey: 'parity-copy-1',
  });
  setWhatIfOpener(openWhatIfFyo);
  copy = await openWhatIfFyo(copyFile);
  t.equal(await copy.db.count('AccountingLedgerEntry'), await books.db.count('AccountingLedgerEntry'), 'same starting ledger');
  t.end();
});

test('three entries: copy post and approved books post yield the same ledger figures', async (t) => {
  for (const [i, amount] of ['120', '250', '75'].entries()) {
    const simulated = await invokeWhatIfForTest(books, 'post_whatif_entry', {
      ...data(amount), copyId: 'parity', idempotencyKey: `parity-copy-post-${i}`,
      agentId: 'parity-agent', reason: 'Parity check',
    });
    t.ok((simulated.result as Any).entry.name.startsWith('WHATIF-parity-'), 'copy entry named');
    const draft = await write('create_draft_journal_entry', data(amount));
    const requested = await write('request_approval', { schemaName: 'JournalEntry', name: draft.name });
    await decideApproval(books, requested.approval.id, {
      decision: 'approve', approverId: 'Parity Owner', approverKind: 'human',
      reason: 'Checked synthetic entry',
    }, ownerKey);
    await write('submit_document', { schemaName: 'JournalEntry', name: draft.name });
  }
  const rows = async (fyo: Fyo) => (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'date', 'debit', 'credit'],
    orderBy: 'account', order: 'asc',
  })) as Record<string, unknown>[];
  t.deepEqual(await rows(copy), await rows(books), 'the core ledger rows match');
  t.end();
});

test('profit and loss, balance sheet and trial balance agree with the approved books', async (t) => {
  const cases = [
    [getProfitAndLossTool, { fromDate: '2026-03-01', toDate: '2026-03-31' }],
    [getBalanceSheetTool, { date: '2026-03-31' }],
    [getTrialBalance, { fromDate: '2026-03-01', toDate: '2026-03-31' }],
  ] as const;
  for (const [tool, input] of cases) {
    const actual = await tool.run({ fyo: books, store: {} as never }, input);
    const simulated = (await readWhatIfTool.run(
      { fyo: copy, store: {} as never }, { copyId: 'parity', tool: tool.name, input }
    )) as { whatIf: { simulated: boolean }; result: unknown };
    t.ok(simulated.whatIf.simulated, `${tool.name}: marked as simulated`);
    t.deepEqual(clean(simulated.result), clean(actual), `${tool.name}: same figures`);
  }
  t.end();
});

test('teardown', async (t) => {
  await copy.close();
  await books.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (oldOwnerKey === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = oldOwnerKey;
  t.end();
});
