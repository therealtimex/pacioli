/**
 * #43, lead tools-task r17: budget lines are account usage of their own
 * (`usage.budgets`). A plan doesn't stop an account being disabled; it does
 * stop a type change (the amounts are in the account's own direction), a
 * delete and a rename. One pin per operation, on a synthetic US company.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `abu-${tool}-${++seq}`,
      agentId: 'chart-agent',
      reason: 'budget usage test',
      ...input,
    })
  ).result as Any;
async function refusal(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}

const acc: Record<string, string> = {};

test('setup: a US company, an account with only a budget line', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Budget Usage Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const [group] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  for (const name of ['Planned Travel', 'Unplanned Travel']) {
    await write('create_account', {
      name,
      parentAccount: group.name,
      isGroup: false,
    });
  }
  acc.planned = 'Planned Travel';
  acc.free = 'Unplanned Travel';
  // A budget line through the core (the schema alone, as any path).
  await fyo.doc
    .getNewDoc('Budget', {
      name: 'Plan 2026',
      fromDate: dateFromISO('2026-01-01'),
      toDate: dateFromISO('2026-12-31'),
      lines: [
        { account: acc.planned, period: '2026-03', amount: fyo.pesa(400) },
      ],
    })
    .sync();
  t.ok(
    await fyo.db.exists('Budget', 'Plan 2026'),
    'a budget names Planned Travel'
  );
});

const namesBudget = (e: AgentToolError) =>
  e.code === 'CONFLICT' &&
  e.details?.accountCode === 'ACCOUNT_IN_USE' &&
  JSON.stringify((e.details?.usage as Any)?.budgets) === '["Plan 2026"]' &&
  (e.details?.usage as Any)?.masters?.length === 0 &&
  e.message.includes('budgets "Plan 2026"');

test('change type: refused while a budget names the account', async (t) => {
  const e = await refusal('change_account_type', {
    account: acc.planned,
    accountType: 'Cost of Goods Sold',
  });
  t.ok(namesBudget(e), `refused, naming the budget (${e.message})`);
  const g = await refusal('change_account_type', {
    account: acc.planned,
    isGroup: true,
  });
  t.ok(namesBudget(g), 'to a group too');
  const ok = await write('change_account_type', {
    account: acc.free,
    accountType: 'Cost of Goods Sold',
  });
  t.equal(ok.changed, true, 'an account no budget names: changed');
});

test('delete: refused, naming the budget in words', async (t) => {
  const e = await refusal('delete_account', { account: acc.planned });
  t.ok(namesBudget(e), `refused (${e.message})`);
  t.ok(await fyo.db.exists('Account', acc.planned), 'still there');
});

test('rename: refused, as before', async (t) => {
  const e = await refusal('rename_account', {
    account: acc.planned,
    newName: 'Travel Plan',
  });
  t.ok(namesBudget(e), `refused (${e.message})`);
});

test('disable: allowed despite the budget line', async (t) => {
  const off = await write('set_account_disabled', {
    account: acc.planned,
    disabled: true,
  });
  t.equal(off.changed, true, 'disabled');
  const line = (await fyo.db.getAllRaw('BudgetLine', {
    fields: ['account', 'period'],
    filters: { parent: 'Plan 2026' },
  })) as Any[];
  t.deepEqual(
    line,
    [{ account: acc.planned, period: '2026-03' }],
    'the budget line stays'
  );
  const on = await write('set_account_disabled', {
    account: acc.planned,
    disabled: false,
  });
  t.equal(on.changed, true, 'and enabled again');
});

// Pacioli (#54): closed here, not in a deferred cleanup test (which tape
// runs after the whole suite, when the connection is gone), so the
// books-sound check runs on the live company.
test('closing', async () => {
  await fyo.close();
});
