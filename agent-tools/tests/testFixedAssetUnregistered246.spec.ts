/**
 * Task fa4 (#246 round 4): a fixed asset or accumulated depreciation
 * account with a balance and no registered asset on it. The register
 * (get_fixed_asset_register, GET /api/view/fixed-assets) and the S09-DNN
 * check give one answer for it. All names and figures are made up (shared
 * rule 9).
 *
 * - V: a Vietnamese company (TT133, VND). An empty register over 2111 and
 *   2141 with balances; then one asset registered and 2113 not (partly
 *   registered); investment property (217/2147) is in neither answer; an
 *   account brought to zero is in neither; an asset whose opening is later
 *   than the date read.
 * - O: books that start with an Opening Entry, read as at the day before.
 * - S: a US company on the Standard chart (no S09): the register alone.
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-fa4-unregistered-246';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function company(fyo: Fyo, prefix: string, vietnam: boolean) {
  let seq = 0;
  const who = { agentId: 'fa4-agent', reason: 'unregistered accounts test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-key-${++seq}`, ...who, ...input });
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: vietnam ? 'Vietnam' : 'United States',
      companyName: `Synthetic ${prefix}`,
      fiscalYearStart: '2026-01-01',
      ...(vietnam ? { currency: 'VND', chartOfAccounts: VN_CHART } : {}),
    }),
    fyo
  );
  const code = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  if (vietnam) {
    const bank = await createSubAccount(fyo, {
      parent: '1121',
      code: '1121-07',
      name: `NH thử ${prefix}`,
    });
    code.set('1121-07', bank.name);
  }
  const acc = (c: string) => code.get(c) ?? c;
  /** Posts a journal entry of [account, signed amount] lines. */
  const je = async (
    date: string,
    lines: [string, number][],
    extra: Any = {}
  ) => {
    const d = await write('create_draft_journal_entry', {
      date,
      lines: lines.map(([account, v]) => ({
        account,
        [v > 0 ? 'debit' : 'credit']: String(Math.abs(v)),
      })),
      ...extra,
    });
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name: d.name,
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await write('submit_document', {
      schemaName: 'JournalEntry',
      name: d.name,
    });
    return d.name as string;
  };
  const register = (asOf: string) => read('get_fixed_asset_register', { asOf });
  /** S09-DNN's register check, the year to `toDate`. */
  const s09 = async (toDate: string) =>
    (
      await read('get_accounting_book', {
        book: 'VN-S09-DNN',
        fromDate: `${toDate.slice(0, 4)}-01-01`,
        toDate,
      })
    ).checks.find((x: Any) => x.id === 'register-equals-ledger');
  return { read, write, je, acc, register, s09 };
}

const V = getTestFyo({ postingGate: approvalsPostingGate });
const O = getTestFyo({ postingGate: approvalsPostingGate });
const S = getTestFyo({ postingGate: approvalsPostingGate });
let v: Awaited<ReturnType<typeof company>>;

test('V: the empty register before anything is on its accounts ties, as S09 does', async (t) => {
  v = await company(V, 'fa4v', true);
  await v.je('2026-01-02', [
    ['1121-07', 500000000],
    ['4111', -500000000],
  ]);
  await v.je('2026-02-10', [
    ['217', 50000000],
    ['1121-07', -50000000],
  ]);
  await v.je('2026-02-28', [
    ['632', 1000000],
    ['2147', -1000000],
  ]);
  const reg = await v.register('2026-02-28');
  const check = await v.s09('2026-02-28');
  t.deepEqual(
    [reg.assets.length, reg.ledger.ties, check.ties, check.reconciliation],
    [0, true, true, []],
    'investment property (217/2147) is in neither answer'
  );
});

test('V: accounts with a balance and no registered asset: the register does not tie, as S09 does not', async (t) => {
  await v.je('2026-03-01', [
    ['2111', 120000000],
    ['1121-07', -120000000],
  ]);
  await v.je('2026-03-31', [
    ['6422', 2000000],
    ['2141', -2000000],
  ]);
  const reg = await v.register('2026-03-31');
  const check = await v.s09('2026-03-31');
  t.deepEqual(
    [
      check.ties,
      check.reconciliation.map((r: Any) => [r.account, r.state, r.difference]),
    ],
    [
      false,
      [
        [v.acc('2111'), 'unreconciled', '120000000.00'],
        [v.acc('2141'), 'unreconciled', '2000000.00'],
      ],
    ],
    'S09 names both accounts (as before)'
  );
  t.equal(reg.assets.length, 0, 'the register is empty');
  t.equal(reg.ledger.ties, false, 'an empty register over them does not tie');
});

test('V: partly registered: the register does not tie while 2113 has no registered asset', async (t) => {
  await v.write('create_fixed_asset', {
    code: 'TS-V',
    name: 'Máy thử V',
    inServiceDate: '2026-03-01',
    cost: '120000000',
    usefulLifeMonths: 60,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
    openingDate: '2026-03-31',
    openingAccumulatedDepreciation: '2000000',
    remainingLifeMonths: 59,
  });
  const whole = await v.register('2026-03-31');
  t.deepEqual(
    [whole.ledger.ties, (await v.s09('2026-03-31')).ties],
    [true, true],
    'every account registered: both tie'
  );
  await v.je('2026-04-10', [
    ['2113', 30000000],
    ['1121-07', -30000000],
  ]);
  const reg = await v.register('2026-04-10');
  const check = await v.s09('2026-04-10');
  t.deepEqual(
    [check.ties, check.differences],
    [false, [`${v.acc('2113')}: register 0.00, ledger 30000000.00`]],
    'S09 names 2113 only (as before)'
  );
  t.equal(reg.ledger.ties, false, 'the register does not tie either');
});

test('V: read before the asset’s opening date, both give one answer', async (t) => {
  const reg = await v.register('2026-03-30');
  const check = await v.s09('2026-03-30');
  t.deepEqual(
    [reg.assets.length, check.ties, check.differences],
    [0, false, [`${v.acc('2111')}: register 0.00, ledger 120000000.00`]],
    'not in the register yet: S09 names 2111'
  );
  t.equal(reg.ledger.ties, check.ties, 'the register says the same');
});

test('O: books that start with an Opening Entry, as at the day before', async (t) => {
  const o = await company(O, 'fa4o', true);
  await o.je(
    '2026-01-01',
    [
      ['2111', 90000000],
      ['2141', -30000000],
      ['4111', -60000000],
    ],
    { entryType: 'Opening Entry' }
  );
  const reg = await o.register('2025-12-31');
  const check = await o.s09('2025-12-31');
  t.deepEqual(
    [check.ties, check.differences],
    [
      false,
      [
        `${o.acc('2111')}: register 0.00, ledger 90000000.00`,
        `${o.acc('2141')}: register 0.00, ledger 30000000.00`,
      ],
    ],
    'S09 reads the opening as at the day before (as before)'
  );
  t.equal(reg.ledger.ties, false, 'the register does not tie either');
});

test('S: the Standard chart: an unregistered asset, then one taken off again', async (t) => {
  const c = await company(S, 'fa4s', false);
  t.equal(
    (await c.register('2026-01-01')).ledger.ties,
    true,
    'nothing on any fixed asset account: ties'
  );
  await c.je('2026-02-01', [
    ['Office Equipments', 12000],
    ['Cash', -12000],
  ]);
  t.equal(
    (await c.register('2026-02-01')).ledger.ties,
    false,
    'Office Equipments has a balance and no registered asset'
  );
  await c.je('2026-02-15', [
    ['Cash', 12000],
    ['Office Equipments', -12000],
  ]);
  t.equal(
    (await c.register('2026-02-15')).ledger.ties,
    true,
    'back to zero: nothing to register, ties'
  );
});

test('close', async (t) => {
  for (const fyo of [V, O, S]) await fyo.close();
  t.end();
});
