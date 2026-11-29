/**
 * Chart tools (#7) on a synthetic Vietnamese (TT133) company, where accounts
 * are found by code: a new account cannot take a code the chart already
 * has, and an import refuses a disabled account (tools-verify r1 notes 1, 2).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = {
  agentId: 'chart-vn-agent',
  reason: 'chart test on a TT133 company',
};
let seq = 0;
const k = (label: string) => `chart-vn-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

const NKC = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'nkc-synthetic.csv'),
  'utf8'
);

test('a name carrying a code the chart has is refused; the code keeps working', async (t) => {
  const existing = accountName('1113');
  t.ok(await fyo.db.exists('Account', existing), `1113 is "${existing}"`);
  const err = await fails('create_account', {
    idempotencyKey: k('dup1113'),
    ...who,
    name: '1113 - Tien mat thu nghiem',
    parentAccount: '111',
    isGroup: false,
  });
  t.equal(err.code, 'CONFLICT');
  t.equal(err.details?.field, 'name');
  t.equal(err.details?.accountCode, 'ACCOUNT_EXISTS');
  t.notOk(
    await fyo.db.exists('Account', '1113 - Tien mat thu nghiem'),
    'nothing created'
  );
  const tree = await run('get_chart_of_accounts', { account: '1113' });
  t.equal(
    tree.accounts[0].name,
    existing,
    'a lookup of 1113 still finds the one account'
  );

  const sub = await run('create_account', {
    idempotencyKey: k('new1118'),
    ...who,
    name: '1118 - Tien thu nghiem',
    parentAccount: '111',
    isGroup: false,
    accountNumber: '1118',
  });
  t.equal(sub.account.accountNumber, '1118', 'a free code is accepted');
});

test('import_journal refuses a voucher on a disabled account', async (t) => {
  const before = await run('import_journal', {
    idempotencyKey: k('dry1'),
    ...who,
    layout: 'nkc',
    content: NKC,
    dryRun: true,
  });
  const reasons = (out: Any) => out.refused.map((r: Any) => r.reason);
  t.notOk(reasons(before).includes('account-disabled'), 'nothing disabled yet');

  const off = await run('set_account_disabled', {
    idempotencyKey: k('dis64227'),
    ...who,
    account: '64227',
    disabled: true,
  });
  t.equal(off.account.disabled, true, `${off.account.name} disabled`);

  const after = await run('import_journal', {
    idempotencyKey: k('dry2'),
    ...who,
    layout: 'nkc',
    content: NKC,
    dryRun: true,
  });
  const disabled = after.refused.filter(
    (r: Any) => r.reason === 'account-disabled'
  );
  t.deepEqual(
    disabled.map((r: Any) => [r.amount, r.rows]),
    [
      ['1650000.00', [11, 12, 13, 14]],
      ['3558024.00', [25, 26, 27, 28]],
      ['0.40', [29, 30]],
    ],
    'the three vouchers on 64227 are refused as account-disabled, never posted elsewhere'
  );
  t.deepEqual(
    after.refused.filter((r: Any) => r.reason !== 'account-disabled'),
    before.refused,
    'the other refusals are as before'
  );
});

test('under a numbered parent, a new account needs a number extending it', async (t) => {
  // Lead tools-task r6 (verifier-2, ui r22): TT133 charts stay numbered.
  const base = {
    ...who,
    name: 'Chi phi thu nghiem danh so',
    parentAccount: '6422',
    isGroup: false,
  };
  const missing = await fails('create_account', {
    ...base,
    idempotencyKey: k('n1'),
  });
  t.deepEqual(
    [missing.code, missing.details?.field],
    ['VALIDATION_ERROR', 'accountNumber'],
    'no number: refused on accountNumber'
  );
  t.ok(/numbered 6422/.test(missing.message), 'names the parent number');
  const other = await fails('create_account', {
    ...base,
    idempotencyKey: k('n2'),
    accountNumber: '7001',
  });
  t.deepEqual(
    [other.code, other.details?.field],
    ['VALIDATION_ERROR', 'accountNumber'],
    'a number not starting with 6422: refused'
  );
  t.ok(/does not extend 6422/.test(other.message));
  const ok = await run('create_account', {
    ...base,
    idempotencyKey: k('n3'),
    accountNumber: '6422-91',
  });
  t.equal(ok.account.accountNumber, '6422-91', '6422-91 is accepted');
  t.end();
});

closeTestFyo(fyo, __filename);
