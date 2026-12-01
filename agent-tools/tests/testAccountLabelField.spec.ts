/**
 * #48, lead r60 (verifier-2 core2-verify r47 note 2): an account name that is
 * another account's label is refused by create_account on `name` and by
 * rename_account on `newName`, as BUSINESS_RULE_VIOLATION in the core's
 * words; nothing is created or renamed. core-dev-2's testAccountLabel pins
 * the rule itself.
 *
 * The test company's plain-name chart. All names are made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { relabelAccount } from 'models/baseModels/Account/accountLabel';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `label-field-${tool}-${++seq}`,
      agentId: 'label-agent',
      reason: 'label field test',
      ...input,
    })
  ).result as Any;
const refusal = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('not refused');
};

test("create_account and rename_account: another account's label is refused on the field", async (t) => {
  const leaf = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount'],
      filters: { isGroup: false, rootType: 'Income' },
      orderBy: 'name',
      order: 'asc',
      limit: 1,
    })) as Any[]
  )[0];
  await relabelAccount(fyo, {
    account: leaf.name,
    label: 'Advisory Fees',
    by: 'label-agent',
    reason: 'clearer',
  });

  const created = await refusal(() =>
    write('create_account', {
      name: 'advisory fees',
      parentAccount: leaf.parentAccount,
      isGroup: false,
    })
  );
  t.deepEqual(
    [created.code, created.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'name'],
    'create_account: on name'
  );
  t.ok(
    created.message.includes(`is the label of account "${String(leaf.name)}"`),
    `in the core's words (${created.message})`
  );
  t.notOk(await fyo.db.exists('Account', 'advisory fees'), 'nothing created');

  await write('create_account', {
    name: 'Retainer Revenue',
    parentAccount: leaf.parentAccount,
    isGroup: false,
  });
  const renamed = await refusal(() =>
    write('rename_account', {
      account: 'Retainer Revenue',
      newName: 'ADVISORY fees',
    })
  );
  t.deepEqual(
    [renamed.code, renamed.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'newName'],
    'rename_account: on newName (its input for the name)'
  );
  t.ok(renamed.message.includes('is the label of account'), renamed.message);
  t.ok(
    await fyo.db.exists('Account', 'Retainer Revenue'),
    'the account keeps its name'
  );
  const ok = await write('rename_account', {
    account: 'Retainer Revenue',
    newName: 'Retainer Revenue 2',
  });
  t.ok(ok, 'another name: renamed');
});

closeTestFyo(fyo, __filename);
