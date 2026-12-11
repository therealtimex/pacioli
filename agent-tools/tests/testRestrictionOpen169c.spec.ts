/**
 * core2 r169c (Product/UX words-r172b S3; the lead): list_donor_restrictions'
 * default "open" means not fully released: nothing received yet, or
 * something left. A restriction is set up before its gifts, so a new one
 * is listed under Open, and never under "released". "released" is
 * something received and nothing left (fully released, or fully refunded).
 *
 * Synthetic company only (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-restrictionopen169c-01';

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
  idempotencyKey: `r169c-${tool}-${++seq}`,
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
const R = {
  fresh: 'Spring tour (synthetic)',
  partial: 'Costume fund (synthetic)',
  full: 'Lighting rig (synthetic)',
  refunded: 'Workshop series (synthetic)',
};
const names = async (input: Record<string, unknown>) =>
  ((await read('list_donor_restrictions', input)).restrictions as Any[]).map(
    (r) => r.name as string
  );

test('setup: a theatre company (synthetic) on the us-nonprofit chart; four restrictions', async (t) => {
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
  for (const name of Object.values(R))
    await write('create_donor_restriction', {
      name,
      purpose: `For the ${name}`,
    });
  await post([
    await je('2026-03-01', [
      [bank, '1800.00', '0'],
      [acc('4110'), '0', '1000.00', R.partial],
      [acc('4110'), '0', '500.00', R.full],
      [acc('4110'), '0', '300.00', R.refunded],
    ]),
  ]);
  await post([
    await je('2026-05-01', [
      [acc('4800'), '400.00', '0', R.partial],
      [acc('4800'), '500.00', '0', R.full],
      [acc('4800'), '0', '900.00'],
    ]),
    await je('2026-05-02', [
      [acc('4110'), '300.00', '0', R.refunded],
      [bank, '0', '300.00'],
    ]),
  ]);
  t.pass('posted');
  t.end();
});

test('Open (the default): the new one (nothing received yet) and the one with something left', async (t) => {
  t.deepEqual(
    (await names({ asOf: '2026-12-31' })).sort(),
    [R.partial, R.fresh].sort()
  );
  t.deepEqual(
    (await names({ asOf: '2026-12-31', status: 'open' })).sort(),
    [R.partial, R.fresh].sort()
  );
  t.end();
});

test('released: received and nothing left (fully released, fully refunded); never the new one', async (t) => {
  t.deepEqual(
    (await names({ asOf: '2026-12-31', status: 'released' })).sort(),
    [R.full, R.refunded].sort()
  );
  t.equal((await names({ asOf: '2026-12-31', status: 'all' })).length, 4);
  t.end();
});

test('asOf before the gifts: all four received nothing yet, so all are Open and none released', async (t) => {
  t.deepEqual(
    (await names({ asOf: '2026-02-01' })).sort(),
    Object.values(R).sort()
  );
  t.deepEqual(await names({ asOf: '2026-02-01', status: 'released' }), []);
  t.end();
});

test('core2 r169b (Product/UX, the lead): a retired one is Open only while something is left; retired with nothing received, it is under All only', async (t) => {
  for (const name of [R.fresh, R.partial])
    await write('update_donor_restriction', { name, disabled: true });
  t.deepEqual(
    await names({ asOf: '2026-12-31' }),
    [R.partial],
    'retired with money left: still Open; retired and never received: not'
  );
  t.deepEqual(
    [
      (await names({ asOf: '2026-12-31', status: 'all' })).length,
      (await names({ asOf: '2026-12-31', status: 'released' })).includes(
        R.fresh
      ),
    ],
    [4, false],
    'under All, never under released'
  );
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
