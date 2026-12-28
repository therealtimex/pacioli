/**
 * Chart of accounts tools (#7): add, rename, disable/enable, change type,
 * delete, and the read-only tree, on a synthetic Indian company.
 * Rules: an account with ledger entries cannot be deleted or change type;
 * an account anything refers to cannot be renamed; a disabled account takes
 * no new drafts; every change leaves an AuditRecord.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-chart-0123456789';
const AGENT_TOKEN = 'test-agent-token-chart-0123456789abcd';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'chart-agent', reason: 'chart of accounts test' };
let seq = 0;
const k = (label: string) => `chart-${label}-${++seq}`;

async function call(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  return invokeAgentTool(fyo, tool, input);
}
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await call(tool, input)).result;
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

async function audits(targetName: string) {
  return (await fyo.db.getAllRaw('AuditRecord', {
    fields: [
      'name',
      'source',
      'kind',
      'before',
      'after',
      'note',
      'referenceType',
      'referenceName',
    ],
    filters: { targetType: 'Account', targetName },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, string>[];
}

let expenseGroup = '';
let cashAccount = '';

test('setup: find an expense group and the cash account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const groups = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'parentAccount'],
    filters: { isGroup: true, rootType: 'Expense' },
  })) as { name: string; parentAccount: string | null }[];
  expenseGroup = groups.find((g) => g.parentAccount)!.name;
  const cash = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, accountType: 'Cash' },
  })) as { name: string }[];
  cashAccount = cash[0].name;
  t.ok(
    expenseGroup && cashAccount,
    `group ${expenseGroup}, cash ${cashAccount}`
  );
});

async function postJE(
  lines: { account: string; debit?: string; credit?: string }[],
  date = '2026-05-10'
) {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date,
    userRemark: 'chart test',
  });
  for (const l of lines) {
    await je.append('accounts', {
      account: l.account,
      debit: fyo.pesa(l.debit ?? '0'),
      credit: fyo.pesa(l.credit ?? '0'),
    });
  }
  await je.sync();
  await je.submit();
  return je.name as string;
}

/* ------------------------------------------------------------------ */

test('create_account: a leaf under a group, recorded in the audit log', async (t) => {
  const key = k('create');
  const input = {
    idempotencyKey: key,
    ...who,
    name: 'Chart Test Stationery',
    parentAccount: expenseGroup,
    isGroup: false,
    accountNumber: '9901',
  };
  const res = await call('create_account', input);
  t.equal(res.result.changed, true);
  t.deepEqual(
    {
      name: res.result.account.name,
      rootType: res.result.account.rootType,
      parentAccount: res.result.account.parentAccount,
      isGroup: res.result.account.isGroup,
      accountNumber: res.result.account.accountNumber,
      disabled: res.result.account.disabled,
    },
    {
      name: 'Chart Test Stationery',
      rootType: 'Expense',
      parentAccount: expenseGroup,
      isGroup: false,
      accountNumber: '9901',
      disabled: false,
    },
    'root type inherited from the parent'
  );
  const [record] = await audits('Chart Test Stationery');
  t.equal(record.kind, 'AccountAdded');
  t.equal(record.source, 'create_account');
  t.equal(record.referenceType, 'AgentToolCall');
  t.equal(record.referenceName, key, 'the audit record names the call');
  t.equal(record.before, 'null');
  t.equal(JSON.parse(record.after).name, 'Chart Test Stationery');
  t.equal(record.note, 'create_account by chart-agent: chart of accounts test');
  t.equal(res.result.auditRecord, record.name);

  const again = await call('create_account', input);
  t.equal(again.idempotency.replayed, true, 'same key and input: replayed');
  t.equal(
    (await audits('Chart Test Stationery')).length,
    1,
    'no second audit record'
  );

  const reused = await fails('create_account', {
    ...input,
    name: 'Other name',
  });
  t.equal(reused.code, 'IDEMPOTENCY_KEY_REUSED');
});

test('create_account: refusals name the field', async (t) => {
  const base = { ...who, isGroup: false };
  const dup = await fails('create_account', {
    ...base,
    idempotencyKey: k('dup'),
    name: 'Chart Test Stationery',
    parentAccount: expenseGroup,
  });
  t.equal(dup.code, 'CONFLICT');
  t.equal(dup.details?.field, 'name');
  t.equal(dup.details?.accountCode, 'ACCOUNT_EXISTS');

  const dupCode = await fails('create_account', {
    ...base,
    idempotencyKey: k('dupcode'),
    name: 'Chart Test Other',
    parentAccount: expenseGroup,
    accountNumber: '9901',
  });
  t.equal(dupCode.details?.field, 'accountNumber');
  t.equal(dupCode.details?.accountCode, 'ACCOUNT_EXISTS');

  const leafParent = await fails('create_account', {
    ...base,
    idempotencyKey: k('leafparent'),
    name: 'Chart Test Child Of Leaf',
    parentAccount: 'Chart Test Stationery',
  });
  t.equal(leafParent.code, 'VALIDATION_ERROR');
  t.equal(leafParent.details?.field, 'parentAccount');

  const byCode = await fails('create_account', {
    ...base,
    idempotencyKey: k('missing'),
    name: 'Chart Test Orphan',
    parentAccount: '99999',
  });
  t.equal(byCode.code, 'NOT_FOUND');
  t.equal(byCode.details?.field, 'parentAccount');

  const badType = await fails('create_account', {
    ...base,
    idempotencyKey: k('badtype'),
    name: 'Chart Test Bad Type',
    parentAccount: expenseGroup,
    accountType: 'Savings',
  });
  t.equal(badType.code, 'VALIDATION_ERROR');
  t.equal(badType.details?.field, 'accountType');
  t.notOk(
    await fyo.db.exists('Account', 'Chart Test Bad Type'),
    'nothing created'
  );
});

test('a code already in the chart is refused, as a number or in a name', async (t) => {
  const inName = await fails('create_account', {
    idempotencyKey: k('codename'),
    ...who,
    name: '9901 - Another Stationery',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  t.equal(inName.code, 'CONFLICT');
  t.equal(inName.details?.field, 'name');
  t.equal(inName.details?.accountCode, 'ACCOUNT_EXISTS');
  t.notOk(
    await fyo.db.exists('Account', '9901 - Another Stationery'),
    'nothing created'
  );

  const mismatch = await fails('create_account', {
    idempotencyKey: k('codemismatch'),
    ...who,
    name: '9906 - Mismatch',
    parentAccount: expenseGroup,
    isGroup: false,
    accountNumber: '9905',
  });
  t.equal(mismatch.code, 'VALIDATION_ERROR');
  t.equal(mismatch.details?.field, 'accountNumber');

  const ok = await run('create_account', {
    idempotencyKey: k('codeok'),
    ...who,
    name: '9907 - Coded By Name',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  t.equal(
    ok.account.accountNumber,
    null,
    'a name with a code and no number is accepted when the code is free'
  );
  // Issue 419: its own number comes before a code in an older name.
  const numbered9907 = await run('create_account', {
    idempotencyKey: k('codenum'),
    ...who,
    name: 'Chart Test Number First',
    parentAccount: expenseGroup,
    isGroup: false,
    accountNumber: '9907',
  });
  t.deepEqual(
    numbered9907.sameCodeInName.accounts,
    ['9907 - Coded By Name'],
    'a number that is so far only the code in another name'
  );
  const gone = await run('delete_account', {
    idempotencyKey: k('codenumgone'),
    ...who,
    account: '9907',
  });
  t.equal(gone.deleted ?? gone.changed, true, 'the code finds that one');
  t.ok(await fyo.db.exists('Account', '9907 - Coded By Name'));

  await run('create_account', {
    idempotencyKey: k('plain'),
    ...who,
    name: 'Chart Test Plain',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  const renameClash = await fails('rename_account', {
    idempotencyKey: k('renamecode'),
    ...who,
    account: 'Chart Test Plain',
    newName: '9901 Plain',
  });
  t.equal(renameClash.details?.field, 'newName');
  t.equal(renameClash.details?.accountCode, 'ACCOUNT_EXISTS');
  const renamed = await run('rename_account', {
    idempotencyKey: k('renamecodeok'),
    ...who,
    account: '9907',
    newName: '9907 - Coded Renamed',
  });
  t.equal(
    renamed.account.name,
    '9907 - Coded Renamed',
    'its own code may stay in the name'
  );
  const numbered = await fails('rename_account', {
    idempotencyKey: k('renamenumbered'),
    ...who,
    account: 'Chart Test Stationery',
    newName: '9908 - Stationery',
  });
  t.equal(
    numbered.details?.field,
    'newName',
    'a numbered account keeps its code'
  );
});

test('codes that differ only in letter case collide', async (t) => {
  const lower = await run('create_account', {
    idempotencyKey: k('caselower'),
    ...who,
    name: '9911a - Chart Test Case',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  t.equal(lower.account.name, '9911a - Chart Test Case');

  const byName = await fails('create_account', {
    idempotencyKey: k('caseupper'),
    ...who,
    name: '9911A - Chart Test Case Upper',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  t.deepEqual(
    [byName.code, byName.details?.field, byName.details?.accountCode],
    ['CONFLICT', 'name', 'ACCOUNT_EXISTS'],
    'a code in the name, in another case'
  );
  t.ok(byName.message.includes('letter case'), byName.message);
  t.equal(
    (byName.details?.existing as Any)?.name,
    '9911a - Chart Test Case',
    'names the existing account'
  );

  const byNumber = await fails('create_account', {
    idempotencyKey: k('casenumber'),
    ...who,
    name: 'Chart Test Case Number',
    parentAccount: expenseGroup,
    isGroup: false,
    accountNumber: '9911A',
  });
  t.deepEqual(
    [byNumber.details?.field, byNumber.details?.accountCode],
    ['accountNumber', 'ACCOUNT_EXISTS'],
    'an account number, in another case'
  );

  await run('create_account', {
    idempotencyKey: k('casenumbered'),
    ...who,
    name: 'Chart Test Case Numbered',
    parentAccount: expenseGroup,
    isGroup: false,
    accountNumber: '9912b',
  });
  await run('create_account', {
    idempotencyKey: k('caseplain'),
    ...who,
    name: 'Chart Test Case Plain',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  const rename = await fails('rename_account', {
    idempotencyKey: k('caserename'),
    ...who,
    account: 'Chart Test Case Plain',
    newName: '9912B - Chart Test Case Plain',
  });
  t.deepEqual(
    [rename.details?.field, rename.details?.accountCode],
    ['newName', 'ACCOUNT_EXISTS'],
    "a rename onto another account's number, in another case"
  );
  t.notOk(
    await fyo.db.exists('Account', '9911A - Chart Test Case Upper'),
    'nothing created'
  );
});

test('get_chart_of_accounts: the tree with levels, entries and balances', async (t) => {
  const tree = await run('get_chart_of_accounts', {});
  const names = tree.accounts.map((a: Any) => a.name);
  const leaf = tree.accounts.find(
    (a: Any) => a.name === 'Chart Test Stationery'
  );
  const parent = tree.accounts.find((a: Any) => a.name === expenseGroup);
  t.ok(leaf && parent, 'both in the tree');
  t.equal(leaf.level, parent.level + 1, 'one level below its parent');
  t.ok(names.indexOf(expenseGroup) < names.indexOf(leaf.name), 'parent first');
  t.equal(leaf.ledgerEntries, 0);
  t.equal(leaf.balance, '0.00');
  for (const a of tree.accounts.filter((x: Any) => x.level === 0)) {
    t.equal(a.parentAccount, null, `root ${a.name} has no parent`);
  }

  const sub = await run('get_chart_of_accounts', { account: expenseGroup });
  t.equal(sub.accounts[0].name, expenseGroup, 'subtree starts at the account');
  t.equal(sub.accounts[0].level, 0);
  t.ok(sub.accounts.every((a: Any) => a.rootType === 'Expense'));

  const income = await run('get_chart_of_accounts', { rootType: 'Income' });
  t.ok(
    income.count > 0 &&
      income.accounts.every((a: Any) => a.rootType === 'Income')
  );
});

test('rename_account: an unused account and its sub-accounts', async (t) => {
  await run('create_account', {
    idempotencyKey: k('grp'),
    ...who,
    name: 'Chart Test Group',
    parentAccount: expenseGroup,
    isGroup: true,
  });
  await run('create_account', {
    idempotencyKey: k('grpchild'),
    ...who,
    name: 'Chart Test Group Child',
    parentAccount: 'Chart Test Group',
    isGroup: false,
  });
  const res = await run('rename_account', {
    idempotencyKey: k('rename'),
    ...who,
    account: 'Chart Test Group',
    newName: 'Chart Test Renamed Group',
  });
  t.equal(res.changed, true);
  t.equal(res.previousName, 'Chart Test Group');
  t.deepEqual(res.movedChildren, ['Chart Test Group Child']);
  t.notOk(await fyo.db.exists('Account', 'Chart Test Group'));
  t.equal(
    await fyo.getValue('Account', 'Chart Test Group Child', 'parentAccount'),
    'Chart Test Renamed Group',
    'the child follows'
  );
  const [record] = await audits('Chart Test Renamed Group');
  t.equal(record.kind, 'AccountChanged');
  t.deepEqual(JSON.parse(record.before), { name: 'Chart Test Group' });

  const same = await run('rename_account', {
    idempotencyKey: k('renamesame'),
    ...who,
    account: 'Chart Test Renamed Group',
    newName: 'Chart Test Renamed Group',
  });
  t.equal(same.changed, false, 'same name: nothing to do');

  const clash = await fails('rename_account', {
    idempotencyKey: k('renameclash'),
    ...who,
    account: 'Chart Test Renamed Group',
    newName: 'Chart Test Stationery',
  });
  t.equal(clash.code, 'CONFLICT');
  t.equal(clash.details?.field, 'newName');
});

test('rename_account: refused for an account with entries, a draft or an item', async (t) => {
  // Ledger entries (posted).
  await run('create_account', {
    idempotencyKey: k('posted'),
    ...who,
    name: 'Chart Test Posted',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  await postJE([
    { account: 'Chart Test Posted', debit: '100' },
    { account: cashAccount, credit: '100' },
  ]);
  const posted = await fails('rename_account', {
    idempotencyKey: k('rnposted'),
    ...who,
    account: 'Chart Test Posted',
    newName: 'X Posted',
  });
  t.equal(posted.code, 'CONFLICT');
  t.equal(posted.details?.accountCode, 'ACCOUNT_IN_USE');
  t.equal(posted.details?.field, 'account');
  t.equal(
    (posted.details?.usage as Any).ledgerEntries,
    2 - 1,
    'one row on the account'
  );
  t.ok(await fyo.db.exists('Account', 'Chart Test Posted'), 'not renamed');

  // A draft.
  await run('create_account', {
    idempotencyKey: k('drafted'),
    ...who,
    name: 'Chart Test Drafted',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  const draft = await run('create_draft_journal_entry', {
    idempotencyKey: k('draftje'),
    ...who,
    date: '2026-05-11',
    lines: [
      { account: 'Chart Test Drafted', debit: '10.00' },
      { account: cashAccount, credit: '10.00' },
    ],
  });
  const drafted = await fails('rename_account', {
    idempotencyKey: k('rndraft'),
    ...who,
    account: 'Chart Test Drafted',
    newName: 'X Drafted',
  });
  t.equal(drafted.details?.accountCode, 'ACCOUNT_IN_USE');
  t.deepEqual((drafted.details?.usage as Any).drafts, [
    { schemaName: 'JournalEntry', name: draft.name },
  ]);

  // An item that defaults to it.
  await run('create_account', {
    idempotencyKey: k('itemacc'),
    ...who,
    name: 'Chart Test Item Expense',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  const incomeLeaf = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Chart Test Item',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: incomeLeaf,
    expenseAccount: 'Chart Test Item Expense',
    tax: null,
  });
  const master = await fails('rename_account', {
    idempotencyKey: k('rnitem'),
    ...who,
    account: 'Chart Test Item Expense',
    newName: 'X Item',
  });
  t.equal(master.details?.accountCode, 'ACCOUNT_IN_USE');
  t.deepEqual((master.details?.usage as Any).masters, [
    { schemaName: 'Item', name: 'Chart Test Item', field: 'expenseAccount' },
  ]);
});

test('set_account_disabled: rules, and a disabled account takes no new drafts', async (t) => {
  // A balance refuses.
  const balance = await fails('set_account_disabled', {
    idempotencyKey: k('disbal'),
    ...who,
    account: 'Chart Test Posted',
    disabled: true,
  });
  t.equal(balance.code, 'CONFLICT');
  t.equal(balance.details?.accountCode, 'ACCOUNT_HAS_BALANCE');
  t.equal((balance.details?.usage as Any).balance, '100.00');

  // A draft refuses.
  const drafted = await fails('set_account_disabled', {
    idempotencyKey: k('disdraft'),
    ...who,
    account: 'Chart Test Drafted',
    disabled: true,
  });
  t.equal(drafted.details?.accountCode, 'ACCOUNT_IN_USE');

  // An item default refuses.
  const item = await fails('set_account_disabled', {
    idempotencyKey: k('disitem'),
    ...who,
    account: 'Chart Test Item Expense',
    disabled: true,
  });
  t.equal(item.details?.accountCode, 'ACCOUNT_IN_USE');

  // Zero balance with entries: allowed.
  await postJE([
    { account: cashAccount, debit: '100' },
    { account: 'Chart Test Posted', credit: '100' },
  ]);
  const res = await run('set_account_disabled', {
    idempotencyKey: k('dis'),
    ...who,
    account: 'Chart Test Posted',
    disabled: true,
  });
  t.equal(res.changed, true);
  t.equal(res.account.disabled, true);
  const records = await audits('Chart Test Posted');
  t.deepEqual(
    [JSON.parse(records[1].before), JSON.parse(records[1].after)],
    [{ disabled: false }, { disabled: true }]
  );

  const again = await run('set_account_disabled', {
    idempotencyKey: k('dis2'),
    ...who,
    account: 'Chart Test Posted',
    disabled: true,
  });
  t.equal(again.changed, false, 'already disabled');

  // New drafts refuse it, naming the field.
  const je = await fails('create_draft_journal_entry', {
    idempotencyKey: k('jedis'),
    ...who,
    date: '2026-05-12',
    lines: [
      { account: 'Chart Test Posted', debit: '5.00' },
      { account: cashAccount, credit: '5.00' },
    ],
  });
  t.equal(je.code, 'VALIDATION_ERROR');
  t.equal(je.details?.field, 'lines[0].account');
  t.match(je.message, /disabled/);
  const item2 = await fails('create_item', {
    idempotencyKey: k('itemdis'),
    ...who,
    name: 'Chart Test Item 2',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType: 'Income' },
        limit: 1,
      })) as { name: string }[]
    )[0].name,
    expenseAccount: 'Chart Test Posted',
    tax: null,
  });
  t.equal(item2.details?.field, 'expenseAccount');

  // Reads still see it.
  const ctx = await run('get_company_context', {});
  t.notOk(
    ctx.accounts.some((a: Any) => a.name === 'Chart Test Posted'),
    'left out of get_company_context'
  );
  const tree = await run('get_chart_of_accounts', {});
  const row = tree.accounts.find((a: Any) => a.name === 'Chart Test Posted');
  t.equal(row.disabled, true, 'flagged in the chart');
  t.equal(row.ledgerEntries, 2);
  t.equal(row.balance, '0.00');
  const enabledOnly = await run('get_chart_of_accounts', {
    includeDisabled: false,
  });
  t.notOk(
    enabledOnly.accounts.some((a: Any) => a.name === 'Chart Test Posted')
  );
  const tb = await run('get_trial_balance', {
    fromDate: '2026-04-01',
    toDate: '2027-03-31',
  });
  t.ok(
    JSON.stringify(tb).includes('Chart Test Posted'),
    'still in the trial balance'
  );

  // Enable again.
  const on = await run('set_account_disabled', {
    idempotencyKey: k('en'),
    ...who,
    account: 'Chart Test Posted',
    disabled: false,
  });
  t.equal(on.changed, true);
  t.equal(on.account.disabled, false);
});

test('set_account_disabled: groups and their sub-accounts', async (t) => {
  const grp = await fails('set_account_disabled', {
    idempotencyKey: k('disgrp'),
    ...who,
    account: 'Chart Test Renamed Group',
    disabled: true,
  });
  t.equal(grp.details?.accountCode, 'ACCOUNT_HAS_CHILDREN');
  await run('set_account_disabled', {
    idempotencyKey: k('dischild'),
    ...who,
    account: 'Chart Test Group Child',
    disabled: true,
  });
  await run('set_account_disabled', {
    idempotencyKey: k('disgrp2'),
    ...who,
    account: 'Chart Test Renamed Group',
    disabled: true,
  });
  const under = await fails('set_account_disabled', {
    idempotencyKey: k('enchild'),
    ...who,
    account: 'Chart Test Group Child',
    disabled: false,
  });
  t.equal(under.details?.accountCode, 'ACCOUNT_PARENT_DISABLED');
  const create = await fails('create_account', {
    idempotencyKey: k('crdis'),
    ...who,
    name: 'Chart Test Under Disabled',
    parentAccount: 'Chart Test Renamed Group',
    isGroup: false,
  });
  t.equal(create.details?.field, 'parentAccount');
  await run('set_account_disabled', {
    idempotencyKey: k('engrp'),
    ...who,
    account: 'Chart Test Renamed Group',
    disabled: false,
  });
  await run('set_account_disabled', {
    idempotencyKey: k('enchild2'),
    ...who,
    account: 'Chart Test Group Child',
    disabled: false,
  });
  t.pass('enabled again, group first');
});

test('change_account_type: refused with entries, allowed on an unused account', async (t) => {
  const posted = await fails('change_account_type', {
    idempotencyKey: k('typeposted'),
    ...who,
    account: 'Chart Test Posted',
    // #18: a type that fits its Expense root, so the refusal is the entries.
    accountType: 'Depreciation',
  });
  t.equal(posted.code, 'CONFLICT');
  t.equal(posted.details?.accountCode, 'ACCOUNT_HAS_ENTRIES');
  t.equal(
    await fyo.getValue('Account', 'Chart Test Posted', 'accountType'),
    (await fyo.getValue('Account', expenseGroup, 'accountType')) ?? null,
    'unchanged'
  );
  const toGroup = await fails('change_account_type', {
    idempotencyKey: k('typepostedgrp'),
    ...who,
    account: 'Chart Test Posted',
    isGroup: true,
  });
  t.equal(toGroup.details?.accountCode, 'ACCOUNT_HAS_ENTRIES');

  const drafted = await fails('change_account_type', {
    idempotencyKey: k('typedraft'),
    ...who,
    account: 'Chart Test Drafted',
    accountType: 'Cost of Goods Sold',
  });
  t.equal(drafted.details?.accountCode, 'ACCOUNT_IN_USE');

  const itemGroup = await fails('change_account_type', {
    idempotencyKey: k('typeitem'),
    ...who,
    account: 'Chart Test Item Expense',
    isGroup: true,
  });
  t.equal(itemGroup.details?.accountCode, 'ACCOUNT_IN_USE');
  t.equal(itemGroup.details?.field, 'isGroup');

  const leaf = await fails('change_account_type', {
    idempotencyKey: k('typeleaf'),
    ...who,
    account: 'Chart Test Renamed Group',
    isGroup: false,
  });
  t.equal(leaf.details?.accountCode, 'ACCOUNT_HAS_CHILDREN');

  const none = await fails('change_account_type', {
    idempotencyKey: k('typenone'),
    ...who,
    account: 'Chart Test Stationery',
  });
  t.equal(none.code, 'VALIDATION_ERROR');
  t.equal(none.details?.field, 'accountType');

  const res = await run('change_account_type', {
    idempotencyKey: k('type'),
    ...who,
    account: '9901',
    accountType: 'Chargeable',
  });
  t.equal(res.changed, true, 'found by its code');
  t.equal(res.account.accountType, 'Chargeable');
  const records = await audits('Chart Test Stationery');
  const last = records[records.length - 1];
  t.equal(last.kind, 'AccountChanged');
  t.equal(JSON.parse(last.after).accountType, 'Chargeable');

  const group = await run('change_account_type', {
    idempotencyKey: k('type2'),
    ...who,
    account: 'Chart Test Stationery',
    isGroup: true,
  });
  t.equal(group.account.isGroup, true, 'an unused leaf can become a group');
  const back = await run('change_account_type', {
    idempotencyKey: k('type3'),
    ...who,
    account: 'Chart Test Stationery',
    isGroup: false,
    accountType: null,
  });
  t.deepEqual([back.account.isGroup, back.account.accountType], [false, null]);
});

test("accountType null is refused under a typed parent (the core would fill the parent's)", async (t) => {
  const typed = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountType', 'parentAccount'],
      filters: { isGroup: true },
    })) as {
      name: string;
      accountType: string | null;
      parentAccount: string | null;
    }[]
  ).find((a) => a.accountType && a.parentAccount)!;
  t.ok(typed, `typed group ${typed.name} (${String(typed.accountType)})`);
  const nul = await fails('create_account', {
    idempotencyKey: k('nulltype'),
    ...who,
    name: 'Chart Test Typed Null',
    parentAccount: typed.name,
    isGroup: false,
    accountType: null,
  });
  t.equal(nul.code, 'VALIDATION_ERROR');
  t.equal(nul.details?.field, 'accountType');
  t.notOk(
    await fyo.db.exists('Account', 'Chart Test Typed Null'),
    'nothing created'
  );
  const inherit = await run('create_account', {
    idempotencyKey: k('typedinherit'),
    ...who,
    name: 'Chart Test Typed Child',
    parentAccount: typed.name,
    isGroup: false,
  });
  t.equal(
    inherit.account.accountType,
    typed.accountType,
    "omitted: the parent's type"
  );
  const clear = await fails('change_account_type', {
    idempotencyKey: k('typedclear'),
    ...who,
    account: 'Chart Test Typed Child',
    accountType: null,
  });
  t.equal(clear.details?.field, 'accountType');
  t.equal(
    await fyo.getValue('Account', 'Chart Test Typed Child', 'accountType'),
    typed.accountType,
    'unchanged'
  );
});

test('rename_account: the old name is not served from the cache', async (t) => {
  await run('create_account', {
    idempotencyKey: k('cache'),
    ...who,
    name: 'Chart Test Cached',
    parentAccount: expenseGroup,
    isGroup: false,
  });
  const cached = await fyo.doc.getDoc('Account', 'Chart Test Cached');
  t.equal(cached.name, 'Chart Test Cached', 'loaded into the cache');
  await run('rename_account', {
    idempotencyKey: k('cacherename'),
    ...who,
    account: 'Chart Test Cached',
    newName: 'Chart Test Cache Renamed',
  });
  t.notOk(await fyo.db.exists('Account', 'Chart Test Cached'));
  try {
    await fyo.doc.getDoc('Account', 'Chart Test Cached');
    t.fail('the old name was served');
  } catch (err) {
    t.pass(`old name: ${(err as Error).message}`);
  }
});

test('delete_account: only an account nothing uses', async (t) => {
  const posted = await fails('delete_account', {
    idempotencyKey: k('delposted'),
    ...who,
    account: 'Chart Test Posted',
  });
  t.equal(posted.code, 'CONFLICT');
  t.equal(posted.details?.accountCode, 'ACCOUNT_HAS_ENTRIES');
  t.ok(await fyo.db.exists('Account', 'Chart Test Posted'));

  const grp = await fails('delete_account', {
    idempotencyKey: k('delgrp'),
    ...who,
    account: 'Chart Test Renamed Group',
  });
  t.equal(grp.details?.accountCode, 'ACCOUNT_HAS_CHILDREN');
  const item = await fails('delete_account', {
    idempotencyKey: k('delitem'),
    ...who,
    account: 'Chart Test Item Expense',
  });
  t.equal(item.details?.accountCode, 'ACCOUNT_IN_USE');
  const rootName = (
    await run('get_chart_of_accounts', { rootType: 'Expense' })
  ).accounts.find((a: Any) => a.level === 0).name;
  const rootRes = await fails('delete_account', {
    idempotencyKey: k('delroot'),
    ...who,
    account: rootName,
  });
  t.equal(rootRes.details?.accountCode, 'ACCOUNT_IS_ROOT');

  const key = k('del');
  const res = await call('delete_account', {
    idempotencyKey: key,
    ...who,
    account: 'Chart Test Stationery',
  });
  t.equal(res.result.deleted, true);
  t.notOk(await fyo.db.exists('Account', 'Chart Test Stationery'));
  const records = await audits('Chart Test Stationery');
  const last = records[records.length - 1];
  t.equal(last.kind, 'AccountDeleted');
  t.equal(
    JSON.parse(last.before).accountNumber,
    '9901',
    'the record keeps the account as it was'
  );
  const again = await call('delete_account', {
    idempotencyKey: key,
    ...who,
    account: 'Chart Test Stationery',
  });
  t.equal(again.idempotency.replayed, true);
});

test('audit records are insert-only', async (t) => {
  const [record] = await audits('Chart Test Posted');
  const doc = await fyo.doc.getDoc('AuditRecord', record.name);
  try {
    await doc.setAndSync('note', 'edited');
    t.fail('an audit record was edited');
  } catch (err) {
    t.equal((err as { code?: string }).code, 'AUDIT_RECORD_IMMUTABLE');
  }
});

test("/api/view/accounts: the tree and one account's history, approver token only", async (t) => {
  const view = (query: Record<string, string>, token = APPROVER_TOKEN) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'accounts',
        query,
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    );
  const all = (await view({})) as Any;
  t.equal(all.status, 200);
  t.ok(all.payload.chart.accounts.length > 10);
  t.equal(all.payload.history, null);

  const one = (await view({ account: 'Chart Test Posted' })) as Any;
  t.equal(one.payload.chart.accounts[0].name, 'Chart Test Posted');
  t.deepEqual(
    one.payload.history.map((h: Any) => h.tool),
    ['create_account', 'set_account_disabled', 'set_account_disabled'],
    'its changes, oldest first'
  );
  t.equal(
    one.payload.history[1].note,
    'set_account_disabled by chart-agent: chart of accounts test'
  );

  const noDisabled = (await view({
    includeDisabled: 'false',
    rootType: 'Expense',
  })) as Any;
  t.equal(noDisabled.status, 200);
  const bad = (await view({ rootType: 'Nope' })) as Any;
  t.equal(bad.status, 400);
  t.equal(bad.payload.details.field, 'rootType');
  const agent = (await view({}, AGENT_TOKEN)) as Any;
  t.equal(agent.status, 403);
  const post = (await handleViewRequest(
    {
      method: 'POST',
      route: 'accounts',
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(post.status, 405);
});

test('the agent tools manifest lists the chart tools', async (t) => {
  const { listAgentToolsManifest } = await import('../registry');
  const names = listAgentToolsManifest().tools.map((x) => x.name);
  for (const n of [
    'get_chart_of_accounts',
    'create_account',
    'rename_account',
    'set_account_disabled',
    'change_account_type',
    'delete_account',
  ]) {
    t.ok(names.includes(n), n);
  }
});

closeTestFyo(fyo, __filename);
