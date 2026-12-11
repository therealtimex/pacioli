/**
 * core2 r169 piece 3 (#90, r115 follow-up 3): on the US nonprofit pack, a
 * hand-made close of restricted income into net assets with donor
 * restrictions (Dr 4110 [R] / Cr 3200 [R]), entered as an ordinary journal
 * entry, is recognised as a close by its accounts, as one into 3100 is: the
 * Statement of Activities leaves it out, and what is left of the
 * restriction doesn't move. 32xx takes a close only with income or expense
 * rows, as capital does (#49): a 3200 → 3100 move at a month's end is no
 * close.
 *
 * Synthetic company only (rule 9).
 */
import { Fyo } from 'fyo';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-restrictedclose169-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
async function call(tool: string, input: Record<string, unknown> = {}) {
  return await invokeAgentTool(fyo, tool, input);
}
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await call(tool, input)).result as Any;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `r169-${tool}-${++seq}`,
  agentId: 'restrictions-agent',
  reason: 'the stage program',
  ...input,
});
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
/** A refused write: its code, reason, field and words. */
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await call(tool, writeInput(tool, input));
  } catch (e) {
    const err = e as Any;
    return {
      code: err.code,
      reason: err.details?.reason ?? err.details?.coreCode ?? null,
      field: err.details?.field ?? null,
      message: String(err.message),
      left: err.details?.left ?? null,
    };
  }
  return null;
}

async function approve(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  return req.batch.id as string;
}
async function post(names: string[]) {
  const out = await write('submit_batch', { batchId: await approve(names) });
  if (out.posted !== names.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  return out;
}

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
let bank = '';

/** A journal entry draft from [account, debit, credit, restriction?] lines. */
async function je(
  date: string,
  lines: [string, string, string, string?][],
  extra: Record<string, unknown> = {}
) {
  const out = await write('create_draft_journal_entry', {
    date,
    lines: lines.map(([account, debit, credit, donorRestriction]) => ({
      account,
      ...(debit !== '0' ? { debit } : {}),
      ...(credit !== '0' ? { credit } : {}),
      ...(donorRestriction ? { donorRestriction } : {}),
    })),
    ...extra,
  });
  return out.name as string;
}

/** The oracle: what's left of a restriction, from the live ledger rows. */
const STAGE = "Children's stage program (synthetic)";

test('setup: a theatre company (synthetic) on the us-nonprofit chart; a restricted gift of 1,000 and an unrestricted one of 500', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Players (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (r.accountType === 'Bank' && !Number(r.isGroup)) bank = r.name;
  }
  await write('create_donor_restriction', {
    name: STAGE,
    purpose: "For the children's stage program",
  });
  await post([
    await je('2026-03-01', [
      [bank, '1000.00', '0'],
      [acc('4110'), '0', '1000.00', STAGE],
    ]),
    await je('2026-04-01', [
      [bank, '500.00', '0'],
      [acc('4110'), '0', '500.00'],
    ]),
  ]);
  t.pass('posted');
  t.end();
});

const year = { fromDate: '2026-01-01', toDate: '2026-12-31' };
let close = '';

test('a hand-made close, an ordinary journal entry on 31 December: Dr 4110 [R] / Cr 3200 [R], Dr 4110 / Cr 3100: a close by its accounts; the Statement of Activities leaves it out; the restriction keeps 1,000', async (t) => {
  close = await je('2026-12-31', [
    [acc('4110'), '1000.00', '0', STAGE],
    [acc('3200'), '0', '1000.00', STAGE],
    [acc('4110'), '500.00', '0'],
    [acc('3100'), '0', '500.00'],
  ]);
  await post([close]);
  t.ok(
    (await closingEntryNamesForStatements(fyo)).has(close),
    'recognised as a close (by its accounts)'
  );
  const pl = await read('get_profit_and_loss', {
    ...year,
    groupBy: 'netAssetClass',
  });
  t.deepEqual(
    pl.netProfit.amounts,
    ['500.00', '1000.00'],
    'the Statement of Activities: 500 without, 1,000 with (the close left out)'
  );
  const list = await read('list_donor_restrictions', {
    asOf: '2026-12-31',
    status: 'all',
  });
  t.equal(
    list.restrictions.find((r: Any) => r.name === STAGE)?.left,
    '1000.00',
    'what is left of the restriction: 1,000 (a close nets 0)'
  );
  const ce = await read('get_changes_in_equity', year);
  const row = (k: string) => ce.rows.find((r: Any) => r.row === k).amounts;
  t.deepEqual(
    row('closing'),
    { retainedEarnings: '500.00', otherEquity: '1000.00' },
    'changes in net assets: 500 without, 1,000 with'
  );
  t.end();
});

test('a 3200 → 3100 move at a month’s end, no income or expense row: no close (a reclassification shows as one)', async (t) => {
  const move = await je('2027-01-31', [
    [acc('3200'), '100.00', '0', STAGE],
    [acc('3100'), '0', '100.00'],
  ]);
  await post([move]);
  const closes = await closingEntryNamesForStatements(fyo);
  t.deepEqual([closes.has(close), closes.has(move)], [true, false]);
  t.end();
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
closeTestFyo(fyo, __filename);
