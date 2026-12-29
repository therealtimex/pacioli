/**
 * Payroll import (#39): set_payroll_mapping, get_payroll_mappings and
 * import_payroll_run on a synthetic TT133 company.
 *
 * #39's Done-when:
 * - the drafted entry balances and equals the run's totals by column;
 * - re-importing the same run creates nothing;
 * - a run whose rows don't add up is refused, naming the rows;
 * - no personal ID or bank detail appears in any document, view or log;
 * plus: a run from calculate_vn_payroll imported with the vn-tt133 preset
 * gives the same entry as create_draft_vn_payroll_entry (#40), and the
 * drafts post through approval and the net pay transfer clears the payable.
 *
 * Employees are codes; every figure and the "personal" strings refused
 * below are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { payrollMappingHistory } from '../tools/payrollImport';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-payrollimport-012345';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `payroll-import-${tool}-${++seq}`,
    agentId: 'payroll-agent',
    reason: 'payroll import test',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>,
  isRead = false
): Promise<AgentToolError> {
  try {
    await (isRead ? read(tool, input) : write(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const fieldsOf = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field
  );
const messageOf = (e: AgentToolError) =>
  [
    e.message,
    ...((e.details?.issues as Any[]) ?? []).map((i) => i.message as string),
  ].join(' | ');

async function post(names: string[]) {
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
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}

async function balances(): Promise<Map<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { reverted: false },
  })) as { account: string; debit: string; credit: string }[];
  const out = new Map<string, number>();
  for (const r of rows)
    out.set(
      r.account,
      (out.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
    );
  return out;
}

/** Debit − credit per account of a serialized journal entry. */
function perAccount(je: Any): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of je.accounts)
    out.set(
      r.account,
      (out.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)
    );
  return out;
}
const sorted = (m: Map<string, number>) =>
  [...m.entries()].filter(([, v]) => v !== 0).sort();

const journalCount = async () =>
  (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })).length;

const RUN_INPUT = {
  period: '2026-07',
  region: 'I',
  tradeUnionFee: true,
  employees: [
    { code: 'NV001', grossPay: '20000000', dependants: 0 },
    { code: 'NV002', grossPay: '60000000', dependants: 2 },
    {
      code: 'NV003',
      grossPay: '12000000',
      insuranceSalary: '5310100',
      taxExemptPay: '730000',
      dependants: 1,
    },
  ],
};

let management = '';
let run: Any;
let sheet = '';

test('setup: approver token, a management salary sub-account, a run', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  management = (
    await createSubAccount(fyo, {
      parent: '6422',
      code: '64221',
      name: 'Chi phí nhân viên quản lý (thử nghiệm)',
    })
  ).name;
  run = await read('calculate_vn_payroll', RUN_INPUT);
  // The run as a payroll sheet: code, the row's expense account (NV002 is
  // management), and the run's columns.
  sheet = [
    ['code', 'expenseAccount', ...run.columns].join(','),
    ...run.rows.map((r: Any) =>
      [
        r.code,
        r.code === 'NV002' ? '64221' : '',
        ...run.columns.map((c: string) => r.amounts[c]),
      ].join(',')
    ),
  ].join('\n');
  t.equal(
    run.totals.netPay,
    '81646139',
    'the #40 run (its own spec checks it)'
  );
});

test('set_payroll_mapping: the vn-tt133 preset, audited, idempotent by content', async (t) => {
  const out = await write('set_payroll_mapping', {
    name: 'Default',
    preset: 'vn-tt133',
    expenseAccount: '6421',
    bankAccount: '1121-02',
  });
  t.equal(out.changed, true);
  t.ok(out.auditRecord, 'an audit record');
  const m = out.mapping;
  t.equal(m.payableAccount, accountName('3341'));
  t.equal(m.expenseAccount, accountName('6421'));
  t.equal(m.bankAccount, accountName('1121-02'));
  t.deepEqual(m.sheetHeader, ['code', ...run.columns], 'the run’s columns');
  t.deepEqual(
    m.columns.map((c: Any) => [c.column, c.kind, c.account]),
    [
      ['grossPay', 'gross', null],
      ['employeeBhxh', 'deduction', accountName('3383')],
      ['employeeBhyt', 'deduction', accountName('3384')],
      ['employeeBhtn', 'deduction', accountName('3385')],
      ['pit', 'deduction', accountName('3335')],
      ['netPay', 'net', null],
      ['employerBhxh', 'employer', accountName('3383')],
      ['employerBhyt', 'employer', accountName('3384')],
      ['employerBhtn', 'employer', accountName('3385')],
      ['tradeUnionFee', 'employer', accountName('3382')],
    ]
  );
  const again = await write('set_payroll_mapping', {
    name: 'Default',
    preset: 'vn-tt133',
    expenseAccount: '6421',
    bankAccount: '1121-02',
  });
  t.equal(again.changed, false, 'the same mapping again: unchanged');
  t.equal(again.auditRecord, null);
  const got = await read('get_payroll_mappings', { name: 'Default' });
  t.deepEqual(got.mappings[0], m, 'get_payroll_mappings reads it back');
  const history = await payrollMappingHistory(fyo, 'Default');
  t.deepEqual(
    history.map((h) => h.kind),
    ['PayrollMappingAdded'],
    'one audit record'
  );
});

let accrual = '';
let netPay = '';

test('import_payroll_run: the #40 run gives the #40 entry, per account', async (t) => {
  const vn = await write('create_draft_vn_payroll_entry', {
    ...RUN_INPUT,
    expenseAccount: '6421',
    employees: RUN_INPUT.employees.map((e) =>
      e.code === 'NV002' ? { ...e, expenseAccount: '64221' } : e
    ),
  });
  const out = await write(
    'import_payroll_run',
    {
      mapping: 'Default',
      period: '2026-07',
      content: sheet,
      referenceNumber: 'BL-2026-07',
    },
    'payroll-import-first'
  );
  t.equal(out.created, true);
  t.equal(out.duplicate, false);
  t.equal(out.employees, 3);
  const je = out.journalEntry;
  accrual = je.name;
  netPay = out.netPayment.name;
  t.equal(je.status, 'Draft', 'a draft');
  t.equal(je.date, '2026-07-31', "the period's last day");
  t.equal(je.referenceNumber, 'BL-2026-07');
  t.deepEqual(
    sorted(perAccount(je)),
    sorted(perAccount(vn.journalEntry)),
    'the same amount on every account as create_draft_vn_payroll_entry'
  );
  t.equal(
    perAccount(je).get(management),
    60000000 + 8855000 + 1518000 + 600000 + 1012000,
    'the row’s expenseAccount takes its gross and employer costs'
  );

  // Balanced, and equal to the run's totals by column.
  const debit = je.accounts.reduce(
    (a: number, r: Any) => a + Number(r.debit),
    0
  );
  const credit = je.accounts.reduce(
    (a: number, r: Any) => a + Number(r.credit),
    0
  );
  t.equal(debit, credit, 'balanced');
  for (const c of out.columns)
    t.equal(
      c.total,
      run.totals[c.column],
      `column ${c.column} = the run's total`
    );
  const b = perAccount(je);
  const bal = (code: string) => b.get(accountName(code)) ?? 0;
  const tot = (k: string) => Number(run.totals[k]);
  t.equal(bal('3341'), -tot('netPay'), '3341 is left with the net pay');
  t.equal(bal('3383'), -(tot('employeeBhxh') + tot('employerBhxh')), '3383');
  t.equal(bal('3384'), -(tot('employeeBhyt') + tot('employerBhyt')), '3384');
  t.equal(bal('3385'), -(tot('employeeBhtn') + tot('employerBhtn')), '3385');
  t.equal(bal('3382'), -tot('tradeUnionFee'), '3382');
  t.equal(bal('3335'), -tot('pit'), '3335');
  t.deepEqual(out.totals, {
    gross: run.totals.grossPay,
    deductions: String(
      tot('employeeBhxh') +
        tot('employeeBhyt') +
        tot('employeeBhtn') +
        tot('pit')
    ),
    employer: String(
      tot('employerBhxh') +
        tot('employerBhyt') +
        tot('employerBhtn') +
        tot('tradeUnionFee')
    ),
    net: run.totals.netPay,
  });

  // The net pay transfer.
  const np = out.netPayment;
  t.equal(np.status, 'Draft');
  t.deepEqual(
    sorted(perAccount(np)),
    sorted(
      new Map([
        [accountName('3341'), tot('netPay')],
        [accountName('1121-02'), -tot('netPay')],
      ])
    ),
    'Dr 3341 / Cr 1121-02 the net pay'
  );
  t.deepEqual(
    out.drafts.map((d: Any) => d.name),
    [accrual, netPay],
    'both drafts, for one batch'
  );
  for (const doc of [je, np])
    t.notOk(
      JSON.stringify(doc).includes('NV00'),
      'no employee code in an entry'
    );
});

test('import_payroll_run: the same run again creates nothing', async (t) => {
  const before = await journalCount();
  // Rows reordered, amounts written with ".0", another idempotency key.
  const lines = sheet.split('\n');
  const reordered = [
    lines[0],
    lines[3],
    lines[1].replace(/,(\d+)(?=,|$)/g, ',$1.0'),
    lines[2],
  ].join('\n');
  const out = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-07',
    content: reordered,
  });
  t.equal(out.duplicate, true, 'duplicate');
  t.equal(out.created, false);
  t.equal(out.journalEntry.name, accrual, 'the same entry');
  t.equal(out.netPayment.name, netPay, 'the same transfer');
  t.equal(await journalCount(), before, 'nothing created');
  t.deepEqual(out.optionsIgnored, [], 'nothing asked differently');

  // verifier-2 r13 note 1: options that differ from the first import are
  // named, not silently dropped.
  const redated = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-07',
    content: sheet,
    date: '2026-08-05',
    netPayment: false,
    referenceNumber: 'BL-2026-07B',
  });
  t.equal(redated.duplicate, true);
  t.deepEqual(
    redated.optionsIgnored,
    ['date', 'referenceNumber', 'netPayment'],
    'the date, voucher and netPayment it ignored'
  );
  t.equal(redated.date, '2026-07-31', "the first import's date");

  // A different sheet for the same mapping, period and label conflicts.
  const changed = sheet
    .replace('20000000', '20000001')
    .replace('17780000', '17780001');
  const e = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-07',
    content: changed,
  });
  t.equal(e.code, 'CONFLICT');
  t.equal(e.details?.payrollCode, 'PAYROLL_RUN_CONFLICT');
  t.deepEqual(e.details?.existing, {
    schemaName: 'JournalEntry',
    name: accrual,
  });

  // verifier-2 r13: the same amounts with a row moved to another expense
  // account is another run (a corrected sheet), not a duplicate.
  const moved = sheet
    .split('\n')
    .map((l) =>
      l.startsWith('NV001,,') ? l.replace('NV001,,', 'NV001,64221,') : l
    )
    .join('\n');
  t.notEqual(moved, sheet, 'NV001 moved to 64221');
  const m = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-07',
    content: moved,
  });
  t.deepEqual(
    [m.code, m.details?.payrollCode],
    ['CONFLICT', 'PAYROLL_RUN_CONFLICT'],
    'a different run: a conflict, not a duplicate'
  );
  t.equal(await journalCount(), before, 'nothing created');
});

test('import_payroll_run: rows that do not add up are refused by line and code', async (t) => {
  const lines = sheet.split('\n');
  // NV001 net one đồng short; NV003 gross one đồng over.
  lines[1] = lines[1].replace('17780000', '17779999');
  lines[3] = lines[3].replace(',12000000,', ',12000001,');
  const e = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    content: lines.join('\n'),
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  t.deepEqual(fieldsOf(e), ['content']);
  const m = messageOf(e);
  t.ok(/line 2 \(NV001\)/.test(m), 'names NV001 on line 2');
  t.ok(/line 4 \(NV003\)/.test(m), 'names NV003 on line 4');
  t.notOk(/NV002/.test(m), 'not the row that adds up');
  t.ok(/net pay is 17779999/.test(m), 'with the figures');
});

test('import_payroll_run: names, IDs and bank details never reach a document or the log', async (t) => {
  const before = await journalCount();
  const header = ['code', ...run.columns].join(',');
  const row = (code: string) =>
    [code, ...run.columns.map((c: string) => run.rows[0].amounts[c])].join(',');
  const cases: [string, string][] = [
    [
      'a name column',
      `${header},fullName\n${row('NV001')},Synthetic Person Alpha`,
    ],
    ['a bank column', `${header},bankAccountNo\n${row('NV001')},9704001234567`],
    ['an ID column', `${header},cccd\n${row('NV001')},079555000111`],
    ['a name as the code', `${header}\n${row('Synthetic Person Beta')}`],
    ['an ID as the code', `${header}\n${row('079555000222')}`],
    [
      'an account number in an amount column',
      `${header},bonus\n${row('NV001')},0071000555333`,
    ],
    [
      'text in an amount column',
      `${header},note\n${row('NV001')},Synthetic Person Gamma`,
    ],
    [
      'grouped amounts',
      `${header}\n${row('NV001').replace('20000000', '"20,000,000"')}`,
    ],
    // verifier-2 r13 V1: names the list does not know, numbers without a
    // leading zero. Refused against the mapping, after the log; the log
    // keeps the sheet as its hash, so they are not in it.
    ['sotaikhoan', `${header},sotaikhoan\n${row('NV001')},19036789012345`],
    ['nganhang', `${header},nganhang\n${row('NV001')},9704229912345678`],
    ['dienthoai', `${header},dienthoai\n${row('NV001')},912345678`],
    ['ref', `${header},ref\n${row('NV001')},1234567890123`],
  ];
  const secrets = [
    'Synthetic Person',
    '9704001234567',
    '079555000111',
    '079555000222',
    '0071000555333',
    '19036789012345',
    '9704229912345678',
    '912345678',
    '1234567890123',
    'NGUYEN VAN',
    '9704001234568',
    '0071000555334',
  ];
  for (const [label, content] of cases) {
    const e = await refusal('import_payroll_run', {
      mapping: 'Default',
      period: '2026-09',
      content,
    });
    t.deepEqual(
      [e.code, fieldsOf(e)],
      ['VALIDATION_ERROR', ['content']],
      label
    );
    t.notOk(
      secrets.some((x) => messageOf(e).includes(x)),
      `${label}: the refusal does not repeat it`
    );
  }
  // verifier-2 r13 V2: the voucher goes on the entries and in the log, so
  // a transfer memo or an account number is refused as the request is read.
  for (const [label, referenceNumber] of [
    ['a transfer memo as the voucher', 'CK 9704001234568 NGUYEN VAN AN'],
    ['an account number as the voucher', '0071000555334'],
  ]) {
    const e = await refusal('import_payroll_run', {
      mapping: 'Default',
      period: '2026-09',
      content: `${header}\n${row('NV001')}`,
      referenceNumber,
      dryRun: true,
    });
    t.deepEqual(
      [e.code, fieldsOf(e)],
      ['VALIDATION_ERROR', ['referenceNumber']],
      label
    );
  }
  const label = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: `${header}\n${row('NV001')}`,
    runLabel: 'r1234567890',
  });
  t.deepEqual(fieldsOf(label), ['runLabel'], 'an ID-like run label');
  t.equal(await journalCount(), before, 'nothing created');

  // Nothing of it was recorded anywhere: the tool-call log, the audit
  // trail, the entries and their lines, the import records.
  const dump = JSON.stringify(
    await Promise.all(
      [
        'AgentToolCall',
        'AuditRecord',
        'JournalEntry',
        'JournalEntryAccount',
        'AgentImportRecord',
        'PayrollMapping',
        'PayrollMappingColumn',
      ].map((schema) => fyo.db.getAllRaw(schema, { fields: ['*'] } as Any))
    )
  );
  t.ok(dump.includes('NV001'), 'the dump holds the log (the codes are in it)');
  // The log keeps each import's sheet as its hash, never its text.
  const logged = (
    (await fyo.db.getAllRaw('AgentToolCall', {
      fields: ['request'],
      filters: { tool: 'import_payroll_run' },
    })) as { request: string }[]
  ).map((r) => JSON.parse(r.request) as Any);
  t.ok(logged.length > 0, `${logged.length} import calls logged`);
  t.ok(
    logged.every(
      (r) =>
        typeof r.content === 'object' &&
        /^[0-9a-f]{64}$/.test(r.content.sha256) &&
        typeof r.content.characters === 'number'
    ),
    'each keeps its sheet as { sha256, characters, rows, columns }'
  );
  t.notOk(
    secrets.some((x) => dump.includes(x)),
    'no name, ID or bank detail in any table'
  );
});

test('import_payroll_run: the sheet must match the mapping', async (t) => {
  const header = ['code', ...run.columns];
  const row = [
    'NV001',
    ...run.columns.map((c: string) => run.rows[0].amounts[c]),
  ];
  const csv = (h: string[], r: string[]) => `${h.join(',')}\n${r.join(',')}`;
  const extra = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: csv([...header, 'overtime'], [...row, '100']),
  });
  t.ok(
    /not in mapping "Default": overtime/.test(messageOf(extra)),
    'an unmapped column'
  );
  const i = header.indexOf('tradeUnionFee');
  const missing = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: csv(
      header.filter((_, j) => j !== i),
      row.filter((_, j) => j !== i)
    ),
  });
  t.ok(
    /needs the columns tradeUnionFee/.test(messageOf(missing)),
    'a mapped column missing'
  );
  const fine = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: csv(
      header,
      row.map((v, j) => (header[j] === 'grossPay' ? '20000000.5' : v))
    ),
  });
  t.ok(
    /finer than the currency's 0 decimal/.test(messageOf(fine)),
    'a fraction of a đồng'
  );
  const negative = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: csv(
      header,
      row.map((v, j) => (header[j] === 'pit' ? '-120000' : v))
    ),
  });
  t.ok(/not negative/.test(messageOf(negative)), 'a negative amount');
  const twice = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: `${header.join(',')}\n${row.join(',')}\n${row.join(',')}`,
  });
  t.ok(/"NV001" is also on line 2/.test(messageOf(twice)), 'a code twice');
  const unknown = await refusal('import_payroll_run', {
    mapping: 'Nope',
    period: '2026-09',
    content: csv(header, row),
  });
  t.deepEqual([unknown.code, fieldsOf(unknown)], ['NOT_FOUND', ['mapping']]);
  const badRowAccount = await refusal('import_payroll_run', {
    mapping: 'Default',
    period: '2026-09',
    content: csv(
      ['code', 'expenseAccount', ...run.columns],
      ['NV001', '3341', ...row.slice(1)]
    ),
  });
  t.ok(
    /line 2 \(NV001\), expenseAccount: .*liability account/.test(
      messageOf(badRowAccount)
    ),
    'a row expense account that is no expense'
  );
});

test('import_payroll_run: dryRun, netPayment false, runLabel, a discarded draft', async (t) => {
  const before = await journalCount();
  const lines = sheet.split('\n');
  const one = [lines[0], lines[1]].join('\n');
  const dry = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    content: one,
    dryRun: true,
  });
  t.equal(dry.dryRun, true);
  t.equal(dry.created, false);
  t.ok(
    dry.lines.length > 0 && dry.netPaymentLines.length === 2,
    'the lines it would draft'
  );
  t.equal(await journalCount(), before, 'dryRun creates nothing');

  const noNet = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    content: one,
    netPayment: false,
  });
  t.equal(noNet.netPayment, null, 'netPayment false: the entry only');
  t.equal(noNet.drafts.length, 1);

  const bonus = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    runLabel: 'bonus',
    content: one.replace(/\n.*/, (r) => r),
    paymentDate: '2026-09-02',
    date: '2026-08-31',
    netPayment: true,
  });
  t.equal(
    bonus.duplicate,
    true,
    'the same sheet is the same run whatever the label'
  );

  const otherBonus = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    runLabel: 'bonus',
    content: [lines[0], lines[3]].join('\n'),
    paymentDate: '2026-09-02',
  });
  t.equal(
    otherBonus.created,
    true,
    'a second run in the period under its own label'
  );
  t.equal(otherBonus.netPayment.date, '2026-09-02', 'paid on its paymentDate');

  // Discarding the first August draft frees its label.
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: noNet.journalEntry.name,
  });
  const redo = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-08',
    content: one,
  });
  t.equal(redo.created, true, 'imported again once its draft was discarded');
  t.notEqual(redo.journalEntry.name, noNet.journalEntry.name);
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: redo.journalEntry.name,
  });
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: redo.netPayment.name,
  });
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: otherBonus.journalEntry.name,
  });
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: otherBonus.netPayment.name,
  });
});

test('import_payroll_run: posts through approval; the transfer clears 3341', async (t) => {
  await post([accrual, netPay]);
  const b = await balances();
  const bal = (code: string) => b.get(accountName(code)) ?? 0;
  t.equal(bal('3341'), 0, '3341 cleared by the net pay transfer');
  t.equal(bal('1121-02'), -81646139, 'the bank paid the net pay');
  t.equal(bal('3335'), -2289300, '3335 holds the tax withheld');
  const again = await write('import_payroll_run', {
    mapping: 'Default',
    period: '2026-07',
    content: sheet,
  });
  t.equal(again.duplicate, true, 'a posted run is still found');
  t.deepEqual(again.drafts, [], 'and has no drafts left');
});

test('set_payroll_mapping: a mapping of its own columns, and refusals', async (t) => {
  const columns = [
    { column: 'basic', kind: 'gross' },
    { column: 'mealAllowance', kind: 'gross', account: '64221' },
    { column: 'insurance', kind: 'deduction', account: '3383' },
    { column: 'incomeTax', kind: 'deduction', account: '3335' },
    {
      column: 'pension',
      kind: 'employer',
      account: '3383',
      expenseAccount: '64221',
    },
    { column: 'takeHome', kind: 'net' },
  ];
  const out = await write('set_payroll_mapping', {
    name: 'Provider',
    payableAccount: '3341',
    expenseAccount: '6421',
    columns,
  });
  t.equal(out.mapping.bankAccount, null);
  const csv = [
    'code,basic,mealAllowance,insurance,incomeTax,pension,takeHome',
    'E-01,10000000,730000,1050000,0,1750000,9680000',
    'E-02,15000000,730000,1575000,125000,2625000,14030000',
  ].join('\n');
  const noBank = await refusal('import_payroll_run', {
    mapping: 'Provider',
    period: '2026-10',
    content: csv,
  });
  t.deepEqual(fieldsOf(noBank), ['bankAccount'], 'no bank account: say so');
  const imp = await write('import_payroll_run', {
    mapping: 'Provider',
    period: '2026-10',
    content: csv,
    bankAccount: '1121-02',
  });
  const b = perAccount(imp.journalEntry);
  t.equal(
    b.get(accountName('6421')),
    25000000,
    'basic to the mapping’s expense'
  );
  t.equal(
    b.get(management),
    1460000 + 4375000,
    'the allowance and the employer pension to their columns’ account'
  );
  t.equal(
    b.get(accountName('3383')),
    -(2625000 + 4375000),
    'insurance and pension'
  );
  t.equal(b.get(accountName('3335')), -125000);
  t.equal(
    b.get(accountName('3341')),
    -23710000,
    'the payable holds the take-home'
  );
  t.equal(imp.netPayment.accounts.length, 2);
  for (const d of imp.drafts)
    await write('discard_draft', { schemaName: 'JournalEntry', name: d.name });

  const changed = await write('set_payroll_mapping', {
    name: 'Provider',
    payableAccount: '3341',
    expenseAccount: '64221',
    bankAccount: '1121-02',
    columns,
  });
  t.equal(changed.changed, true);
  t.equal(changed.mapping.columns.length, 6, 'columns replaced, not appended');
  t.deepEqual(
    (await payrollMappingHistory(fyo, 'Provider')).map((h) => h.kind),
    ['PayrollMappingAdded', 'PayrollMappingChanged']
  );

  const base = { name: 'Bad', payableAccount: '3341', expenseAccount: '6421' };
  const bad: [string, Record<string, unknown>, string][] = [
    ['no net column', { ...base, columns: columns.slice(0, 5) }, 'columns'],
    [
      'two net columns',
      { ...base, columns: [...columns, { column: 'net2', kind: 'net' }] },
      'columns',
    ],
    [
      'a deduction without its account',
      { ...base, columns: [{ column: 'x', kind: 'deduction' }, ...columns] },
      'columns[0].account',
    ],
    [
      'the payable as a column account',
      {
        ...base,
        columns: [
          { column: 'x', kind: 'deduction', account: '3341' },
          ...columns,
        ],
      },
      'columns[0].account',
    ],
    [
      'a liability as the expense account',
      { ...base, expenseAccount: '3335', columns },
      'expenseAccount',
    ],
    [
      'an expense as the payable',
      { ...base, payableAccount: '6421', columns },
      'payableAccount',
    ],
    [
      'a bank that is no bank',
      { ...base, bankAccount: '6421', columns },
      'bankAccount',
    ],
    [
      'a group account',
      { ...base, expenseAccount: '642', columns },
      'expenseAccount',
    ],
    [
      'a column like personal data',
      {
        ...base,
        columns: [{ column: 'employeeName', kind: 'gross' }, ...columns],
      },
      'columns[0].column',
    ],
    [
      'the code column',
      { ...base, columns: [{ column: 'code', kind: 'gross' }, ...columns] },
      'columns[0].column',
    ],
    [
      'a column twice',
      { ...base, columns: [...columns, { column: 'Basic', kind: 'gross' }] },
      'columns[6].column',
    ],
    ['preset and columns', { ...base, preset: 'vn-tt133', columns }, 'columns'],
  ];
  for (const [label, input, field] of bad) {
    const e = await refusal('set_payroll_mapping', input);
    t.deepEqual(fieldsOf(e), [field], label);
  }
  t.notOk(await fyo.db.exists('PayrollMapping', 'Bad'), 'nothing saved');
  const none = await refusal('get_payroll_mappings', { name: 'Bad' }, true);
  t.equal(none.code, 'NOT_FOUND');
});

// core r101 (agent r185 S4): a three-decimal currency (KWD) records its
// run: PayrollRun keeps up to three decimals outside the US (cents in it).
test('import_payroll_run: a KWD company (three decimals) records its run', async (t) => {
  const kw = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(kw, {
      companyName: 'Synthetic Trading W.L.L.',
      country: 'Kuwait',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as never),
    kw
  );
  let n = 0;
  const run = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(kw, tool, {
        idempotencyKey: `kwd-${tool}-${++n}`,
        agentId: 'payroll-agent',
        reason: 'kwd payroll',
        ...input,
      })
    ).result as Record<string, unknown>;
  await run('set_payroll_mapping', {
    name: 'KWD',
    payableAccount: 'Payroll Payable',
    expenseAccount: 'Salary',
    bankAccount: 'Cash',
    columns: [
      { column: 'basic', kind: 'gross' },
      { column: 'takeHome', kind: 'net' },
    ],
  });
  const csv = ['code,basic,takeHome', 'K-01,750.125,750.125'].join('\n');
  const dry = await run('import_payroll_run', {
    mapping: 'KWD',
    period: '2026-03',
    content: csv,
    dryRun: true,
  });
  t.notEqual(dry.payrollRun, null, 'the dry run says a run will be recorded');
  const imp = await run('import_payroll_run', {
    mapping: 'KWD',
    period: '2026-03',
    content: csv,
  });
  const rec = imp.payrollRun as { name: string } | null;
  t.ok(rec?.name, `recorded: ${String(rec?.name)}`);
  const [row] = (await kw.db.getAllRaw('PayrollRun', {
    fields: ['columns'],
    filters: { name: rec?.name ?? '' },
  })) as { columns: string }[];
  t.deepEqual(
    (JSON.parse(row?.columns ?? '[]') as { total: string }[]).map(
      (c) => c.total
    ),
    ['750.125', '750.125'],
    'its totals, to the fils'
  );
  await kw.close();
});

closeTestFyo(fyo, __filename);
