/**
 * Pacioli (#48, lead r15/r16, option A): an account's label, apart from its
 * key. relabelAccount sets, changes or clears it, trimmed and NFC-normalised,
 * recorded as AuditRecord AccountRelabelled (before and after), with no
 * approval. A label equal (ignoring case) to another account's name or label
 * is refused, on every save path. The key is unchanged: no content hash,
 * ledger row or approval moves. The statements, the trial balance, the cash
 * flow basis and the statutory form trace show the label, the key kept.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { Doc } from 'fyo/model/doc';
import {
  accountLabels,
  relabelAccount,
} from 'models/baseModels/Account/accountLabel';
import test from 'tape';
import { getTestFyo, setupTestFyo } from 'tests/helpers';
import { approvalHash, decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-account-label-0123456';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `label-${tool}-${++seq}`,
    agentId: 'label-agent',
    reason: 'label test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return err as AgentToolError & { message: string };
  }
  throw new Error('not refused');
};
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
const audits = async (account: string) =>
  (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'before', 'after', 'note'],
    filters: { kind: 'AccountRelabelled', targetName: account },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];
const labelIn = async (account: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['label'],
      filters: { name: account },
    })) as Any[]
  )[0].label ?? null;

let revenue = '';
let sale: Doc;

test('masters, and a sale posted to 5113-05', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  revenue = accountName('5113-05');
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Nhãn',
      rate: fyo.pesa(250000),
      for: 'Both',
      incomeAccount: revenue,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Nhãn',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  sale = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Nhãn',
    date: day('2026-03-10'),
  });
  await sale.append('items', {
    item: 'Dịch vụ Nhãn',
    quantity: 1,
    rate: fyo.pesa(250000),
  });
  await sale.sync();
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: sale.name,
  });
  await approve(req.approval.id);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: sale.name,
  });
  t.pass(`posted ${String(sale.name)} to ${revenue}`);
});

test('relabelAccount: set, trimmed and NFC-normalised, recorded; the same again changes nothing; cleared', async (t) => {
  const decomposed = '  Doanh thu tư vấn  '.normalize('NFD');
  const out = await relabelAccount(fyo, {
    account: revenue,
    label: decomposed,
    by: 'label-agent',
    reason: 'clearer wording',
  });
  t.deepEqual(
    [out.changed, out.before, out.after],
    [true, null, 'Doanh thu tư vấn'],
    'set: trimmed, NFC'
  );
  t.equal(await labelIn(revenue), 'Doanh thu tư vấn', 'stored NFC');
  const again = await relabelAccount(fyo, {
    account: revenue,
    label: 'Doanh thu tư vấn',
    by: 'label-agent',
    reason: 'again',
  });
  t.deepEqual(
    [again.changed, again.auditRecord],
    [false, null],
    'the same label again: nothing written'
  );
  const records = await audits(revenue);
  t.equal(records.length, 1, 'one AccountRelabelled record');
  t.deepEqual(
    [
      JSON.parse(records[0].before),
      JSON.parse(records[0].after),
      JSON.parse(records[0].note).by,
    ],
    [{ label: null }, { label: 'Doanh thu tư vấn' }, 'label-agent'],
    'before, after, by'
  );
  const cleared = await relabelAccount(fyo, {
    account: revenue,
    label: '   ',
    by: 'label-agent',
    reason: 'back to the name',
  });
  t.deepEqual([cleared.changed, cleared.after], [true, null], 'cleared');
  t.equal(await labelIn(revenue), null, 'no label stored');
  t.equal((await audits(revenue)).length, 2, 'recorded too');
  await relabelAccount(fyo, {
    account: revenue,
    label: 'Doanh thu tư vấn',
    by: 'label-agent',
    reason: 'set again for the reads',
  });
});

test('two relabels of one account in one millisecond are both recorded (lead r18: unique runs)', async (t) => {
  const real = Date.prototype.toISOString;
  Date.prototype.toISOString = function () {
    return '2026-12-01T01:46:26.024Z';
  };
  const before = (await audits(revenue)).length;
  try {
    await relabelAccount(fyo, {
      account: revenue,
      label: 'Doanh thu A',
      by: 'label-agent',
      reason: 'first',
    });
    await relabelAccount(fyo, {
      account: revenue,
      label: 'Doanh thu tư vấn',
      by: 'label-agent',
      reason: 'second',
    });
  } finally {
    Date.prototype.toISOString = real;
  }
  t.equal(
    (await audits(revenue)).length,
    before + 2,
    'both relabels recorded, in one frozen millisecond'
  );
});

test("collisions (lead r16): another account's name or label, ignoring case, is refused on every path", async (t) => {
  const cash = accountName('1111');
  const byName = await refused(() =>
    relabelAccount(fyo, {
      account: cash,
      label: accountName('131').toUpperCase(),
      by: 'label-agent',
      reason: 'clash',
    })
  );
  t.ok(
    byName.message.includes(`is the name of account "${accountName('131')}"`),
    `another's name, other case: ${byName.message}`
  );
  const byLabel = await refused(() =>
    relabelAccount(fyo, {
      account: cash,
      label: 'DOANH THU TƯ VẤN',
      by: 'label-agent',
      reason: 'clash',
    })
  );
  t.ok(
    byLabel.message.includes(`already the label of account "${revenue}"`),
    `another's label, other case: ${byLabel.message}`
  );
  const direct = await fyo.doc.getDoc('Account', cash, {
    skipDocumentCache: true,
  });
  const model = await refused(() =>
    direct.setAndSync({ label: 'doanh thu tư vấn' })
  );
  t.ok(
    model.message.includes('already the label of account'),
    `the model refuses it too (any path): ${model.message}`
  );
  t.equal(await labelIn(cash), null, 'nothing stored');
  const own = await relabelAccount(fyo, {
    account: cash,
    label: cash.toLowerCase(),
    by: 'label-agent',
    reason: 'its own name, other case',
  });
  t.ok(own.changed, 'its own name in another case is allowed');
  await relabelAccount(fyo, {
    account: cash,
    label: '',
    by: 'label-agent',
    reason: 'clear',
  });
});

test('the key is unchanged: no ledger row, content hash or approval moves', async (t) => {
  const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account'],
    filters: { referenceName: sale.name! },
  })) as Any[];
  t.ok(
    ledger.some((r) => r.account === revenue),
    'the ledger rows still name the key'
  );
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Nhãn',
    date: day('2026-03-12'),
  });
  await draft.append('items', {
    item: 'Dịch vụ Nhãn',
    quantity: 2,
    rate: fyo.pesa(250000),
  });
  await draft.sync();
  const hashBefore = approvalHash(draft, 'submit');
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  await relabelAccount(fyo, {
    account: revenue,
    label: 'Doanh thu tư vấn (2026)',
    by: 'label-agent',
    reason: 'year in the label',
  });
  const reloaded = await fyo.doc.getDoc('SalesInvoice', draft.name!, {
    skipDocumentCache: true,
  });
  t.equal(
    approvalHash(reloaded, 'submit'),
    hashBefore,
    'the draft hashes as before'
  );
  const shown = await read('get_approval', { id: req.approval.id });
  t.deepEqual(
    [shown.current, shown.effectiveStatus, shown.postsDifferently],
    [true, 'pending', null],
    'its pending approval stays current and posts the same'
  );
  await relabelAccount(fyo, {
    account: revenue,
    label: 'Doanh thu tư vấn',
    by: 'label-agent',
    reason: 'back',
  });
  await reloaded.delete();
});

test('the statements, the trial balance, the cash flow basis and the form trace show the label, the key kept', async (t) => {
  const label = 'Doanh thu tư vấn';
  t.equal((await accountLabels(fyo)).get(revenue), label, 'accountLabels');
  const pl = await read('get_profit_and_loss', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  const plRow = pl.income.accounts.find((a: Any) => a.account === revenue);
  t.deepEqual(
    [plRow?.label, plRow?.account],
    [label, revenue],
    'P&L: label, key'
  );
  const unlabelled = pl.income.accounts.find((a: Any) => a.account !== revenue);
  t.equal(
    unlabelled?.label,
    unlabelled?.account,
    'an account without a label shows its name'
  );
  const plCsv = await read('get_profit_and_loss', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    format: 'csv',
  });
  t.ok(
    (plCsv.csv as string)
      .split('\n')
      .some((l: string) => l.startsWith(`income,${revenue},${label},`)),
    'P&L CSV: the key, then the label'
  );
  const gl = await read('get_general_ledger', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    account: revenue,
  });
  t.ok(
    gl.lines.length > 0 &&
      gl.lines.every((l: Any) => l.account === revenue && l.label === label),
    'GL lines: key and label'
  );
  const tb = await read('get_trial_balance', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  const tbRow = tb.accounts.find((a: Any) => a.account === revenue);
  t.equal(tbRow?.label, label, 'trial balance: the label');
  t.ok(tbRow?.accountNumber, 'and the account number kept');
  const bs = await read('get_balance_sheet', { date: '2026-03-31' });
  const receivable = bs.asset.accounts.find(
    (a: Any) => a.account === accountName('131')
  );
  t.equal(
    receivable?.label,
    accountName('131'),
    'balance sheet: name when unlabelled'
  );
  const cf = await read('get_cash_flow_statement', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.ok(
    (cf.basis?.accounts ?? []).every(
      (a: Any) => typeof a.label === 'string' && a.label.length > 0
    ),
    'cash flow basis: every account carries a label'
  );
  const forms = await read('list_statutory_forms', {});
  const b02 = (forms.forms ?? forms).find((f: Any) =>
    String(f.id).includes('B02')
  );
  if (b02) {
    const form = await read('get_statutory_form', {
      form: b02.id,
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    const parts =
      JSON.stringify(form.lines).match(
        /"account":"[^"]*","accountNumber":"[^"]*"(,"mappedAs":"[^"]*")?,"label":"[^"]*"/g
      ) ?? [];
    const ours = parts.find((p: string) => p.includes(revenue));
    t.ok(
      ours?.includes(`"label":"${label}"`) &&
        ours.includes('"accountNumber":"'),
      `B02 trace: the number stays the key, the label describes: ${
        ours ?? 'none'
      }`
    );
  } else {
    t.fail('no B02 form listed');
  }
});

test("verifier-2 r45: a new account can't be named as another account is labelled (VN, the model)", async (t) => {
  const groups = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType: 'Income' },
  })) as Any[];
  const err = await refused(() =>
    fyo.doc
      .getNewDoc('Account', {
        name: 'DOANH THU TƯ VẤN',
        rootType: 'Income',
        parentAccount: groups[0].name,
        isGroup: false,
      })
      .sync()
  );
  t.ok(
    err.message.includes(`is the label of account "${revenue}"`),
    `refused on the model: ${err.message}`
  );
});

test('cleanup', async () => {
  await fyo.close();
});

// verifier-2 r45: a plain-name chart (the test company, India), through the
// tools: create_account and rename_account can't take another's label.
const plain = getTestFyo();
setupTestFyo(plain, `${__filename}-plain`);
const plainWrite = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(plain, tool, {
      idempotencyKey: `label-plain-${tool}-${++seq}`,
      agentId: 'label-agent',
      reason: 'label test',
      ...input,
    })
  ).result as Any;
const plainRefused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return `${String((err as Any).code ?? '')} ${(err as Error).message}`;
  }
  return 'not refused';
};

test("verifier-2 r45 (plain names): create_account and rename_account refuse another account's label, ignoring case and full-width forms", async (t) => {
  const leaf = (
    (await plain.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount'],
      filters: { isGroup: false, rootType: 'Income' },
      limit: 1,
    })) as Any[]
  )[0];
  await relabelAccount(plain, {
    account: leaf.name,
    label: 'Consulting Fees',
    by: 'label-agent',
    reason: 'clearer',
  });
  const created = await plainRefused(() =>
    plainWrite('create_account', {
      name: 'consulting fees',
      parentAccount: leaf.parentAccount,
      isGroup: false,
    })
  );
  t.ok(
    created.includes(`is the label of account "${leaf.name}"`),
    `create_account "consulting fees": refused (${created})`
  );
  const wide = await plainRefused(() =>
    plainWrite('create_account', {
      name: 'ＣＯＮＳＵＬＴＩＮＧ ＦＥＥＳ',
      parentAccount: leaf.parentAccount,
      isGroup: false,
    })
  );
  t.ok(
    wide.includes('is the label of account'),
    `full-width letters fold the same (NFKC): refused (${wide})`
  );
  await plainWrite('create_account', {
    name: 'Retainer Income',
    parentAccount: leaf.parentAccount,
    isGroup: false,
  });
  const renamed = await plainRefused(() =>
    plainWrite('rename_account', {
      account: 'Retainer Income',
      newName: 'CONSULTING fees',
    })
  );
  t.ok(
    renamed.includes(`is the label of account "${leaf.name}"`),
    `rename_account to it: refused (${renamed})`
  );
  t.ok(
    await plain.db.exists('Account', 'Retainer Income'),
    'the account keeps its name'
  );
});

test('verifier-2 r47 note 1: an account may be renamed to its own label, in another case', async (t) => {
  // "Retainer Income" (made above, referred to by nothing) labelled, then
  // renamed to that label in another case.
  await relabelAccount(plain, {
    account: 'Retainer Income',
    label: 'Retainer Fees',
    by: 'label-agent',
    reason: 'clearer',
  });
  const renamed = await plainRefused(() =>
    plainWrite('rename_account', {
      account: 'Retainer Income',
      newName: 'RETAINER fees',
    })
  );
  t.equal(renamed, 'not refused', 'rename_account to its own label: allowed');
  const back = (
    (await plain.db.getAllRaw('Account', {
      fields: ['name', 'label'],
      filters: { name: 'RETAINER fees' },
    })) as Any[]
  )[0];
  t.deepEqual(
    [back?.name, back?.label],
    ['RETAINER fees', 'Retainer Fees'],
    'renamed; its label kept'
  );
});

test('cleanup plain', async () => {
  await plain.close();
});
