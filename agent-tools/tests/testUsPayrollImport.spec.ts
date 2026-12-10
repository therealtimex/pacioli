/**
 * Pacioli #103 F (agent r185; core-dev's contract r97, F): the us-payroll
 * preset of set_payroll_mapping, the basis kind, the PayrollRun the import
 * writes, the pay-date rule, and the US tax-number code refusal, end to end
 * on synthetic US companies (Standard chart and US nonprofit chart).
 *
 * Every code, amount and name is made up (shared rule 9). The tax-number
 * shapes refused below are the documented examples 123-45-6789 and
 * 12-3456789, not anyone's number.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Payroll Import Co',
    bankName: 'Test Bank',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

let seq = 0;
const call = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `us-payroll-${tool}-${++seq}`,
      agentId: 'payroll-agent',
      reason: 'us payroll test',
      ...input,
    })
  ).result as Any;
const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
async function refusal(
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await call(fyo, tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const accountNames = async (fyo: Fyo) =>
  new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
      })) as { name: string }[]
    ).map((r) => r.name)
  );
async function bankOf(fyo: Fyo): Promise<string> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return row.name;
}
const runs = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
    fields: ['name', 'journalEntry', 'netPayment', 'payDate', 'columns'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];

/** A sheet under `header`, each row's cells by column (0 when absent). */
function sheet(header: string[], rows: Record<string, string>[]): string {
  return [
    header.join(','),
    ...rows.map((r) => header.map((h) => r[h] ?? '0').join(',')),
  ].join('\n');
}
// One employee's month (synthetic): gross 5,000; withheld FIT 500, SS 310,
// Medicare 72.50, CA 200, NYC 50; net 3,867.50. Employer SS 310, Medicare
// 72.50, FUTA 30, CA SUTA 170. Every wage base 5,000.
const ROW: Record<string, string> = {
  gross_pay: '5000',
  fit_withheld: '500',
  ss_employee: '310',
  medicare_employee: '72.50',
  state_withheld_CA: '200',
  local_withheld_NYC: '50',
  ss_employer: '310',
  medicare_employer: '72.50',
  futa: '30',
  suta_CA: '170',
  net_pay: '3867.50',
  fit_wages: '5000',
  ss_wages: '5000',
  medicare_wages: '5000',
  futa_wages: '5000',
  suta_wages_CA: '5000',
  state_wages_CA: '5000',
  local_wages_NYC: '5000',
};

let us: Fyo;
let header: string[] = [];

test('setup: a US company on the Standard chart', async (t) => {
  us = await company({ country: 'United States' });
  t.equal(us.singles.SystemSettings?.countryCode, 'us');
});

test('us-payroll preset: columns, accounts made, audit lists them', async (t) => {
  const before = await accountNames(us);
  const out = await call(us, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    localities: ['NYC'],
    expenseAccount: 'Salary',
    bankAccount: await bankOf(us),
  });
  const m = out.mapping;
  t.equal(m.preset, 'us-payroll', 'the mapping keeps its preset');
  t.equal(m.payableAccount, 'Payroll Payable', 'the Standard chart payable');
  header = m.sheetHeader;
  for (const c of [
    'gross_pay',
    'fit_withheld',
    'state_withheld_CA',
    'local_withheld_NYC',
    'futa',
    'suta_CA',
    'net_pay',
    'ss_wages',
    'suta_wages_CA',
    'local_wages_NYC',
  ])
    t.ok(header.includes(c), `sheetHeader has ${c}`);
  const kind = (c: string) => m.columns.find((x: Any) => x.column === c) as Any;
  t.deepEqual(
    [kind('ss_wages').kind, kind('ss_wages').account],
    ['basis', null],
    'a wage base is a basis column with no account'
  );
  t.deepEqual(
    [kind('futa').kind, kind('futa').account, kind('futa').expenseAccount],
    ['employer', 'FUTA Payable', 'Payroll Tax Expense'],
    'employer taxes: their liability, on Payroll Tax Expense'
  );
  const after = await accountNames(us);
  const made = [...after].filter((a) => !before.has(a)).sort();
  t.deepEqual(
    [...out.accountsCreated].sort(),
    made,
    'accountsCreated lists exactly the accounts made'
  );
  t.ok(made.includes('Federal Income Tax Withheld'), 'e.g. FIT withheld');
  const [audit] = (await us.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'after'],
    filters: { name: out.auditRecord },
  })) as Any[];
  t.equal(audit.kind, 'PayrollMappingAdded');
  t.deepEqual(
    [...JSON.parse(audit.after).accountsCreated].sort(),
    made,
    'the audit record lists the accounts made (contract r97)'
  );

  const again = await call(us, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    localities: ['NYC'],
    expenseAccount: 'Salary',
    bankAccount: await bankOf(us),
  });
  t.deepEqual(
    [again.changed, (await accountNames(us)).size],
    [false, after.size],
    'the same preset again: no change, nothing made'
  );
});

test('extraColumns add the company’s own columns to the preset', async (t) => {
  await us.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Retirement Plan Payable',
      parentAccount: 'Payroll Liabilities',
      rootType: 'Liability',
      isGroup: false,
    })
    .sync();
  const out = await call(us, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    localities: ['NYC'],
    expenseAccount: 'Salary',
    bankAccount: await bankOf(us),
    extraColumns: [
      {
        column: 'retirement_k',
        kind: 'deduction',
        account: 'Retirement Plan Payable',
      },
    ],
  });
  t.deepEqual(
    [out.changed, out.accountsCreated],
    [true, []],
    'changed; no account made this time'
  );
  t.ok(out.mapping.sheetHeader.includes('retirement_k'), 'its column is in');
  const bad = await refusal(us, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    expenseAccount: 'Salary',
    extraColumns: [{ column: 'k_401', kind: 'deduction' }],
  });
  t.equal(
    bad.details?.field,
    'extraColumns[0].account',
    `an extra column is checked like any: ${bad.message}`
  );
  // Back to the preset alone for the imports below.
  header = (
    await call(us, 'set_payroll_mapping', {
      name: 'Provider',
      preset: 'us-payroll',
      states: ['CA'],
      localities: ['NYC'],
      expenseAccount: 'Salary',
      bankAccount: await bankOf(us),
    })
  ).mapping.sheetHeader;
});

test('set_payroll_mapping refusals: basis accounts, misplaced options', async (t) => {
  const basisAccount = await refusal(us, 'set_payroll_mapping', {
    name: 'Own',
    expenseAccount: 'Salary',
    payableAccount: 'Payroll Payable',
    columns: [
      { column: 'gross', kind: 'gross' },
      { column: 'net', kind: 'net' },
      { column: 'wages', kind: 'basis', account: 'Payroll Payable' },
    ],
  });
  t.equal(
    basisAccount.details?.field,
    'columns[2].account',
    'a basis column takes no account'
  );
  for (const [input, field] of [
    [{ states: ['CA'] }, 'states'],
    [{ localities: ['NYC'] }, 'localities'],
    [{ payrollTaxExpenseAccount: 'Salary' }, 'payrollTaxExpenseAccount'],
  ] as const) {
    const e = await refusal(us, 'set_payroll_mapping', {
      name: 'Own',
      expenseAccount: 'Salary',
      preset: 'vn-tt133',
      ...input,
    });
    t.equal(e.details?.field, field, `${field} is for us-payroll only`);
  }
  const extra = await refusal(us, 'set_payroll_mapping', {
    name: 'Own',
    expenseAccount: 'Salary',
    payableAccount: 'Payroll Payable',
    columns: [
      { column: 'gross', kind: 'gross' },
      { column: 'net', kind: 'net' },
    ],
    extraColumns: [{ column: 'x', kind: 'basis' }],
  });
  t.equal(
    extra.details?.field,
    'extraColumns',
    'extraColumns goes with a preset'
  );
  const badState = await refusal(us, 'set_payroll_mapping', {
    name: 'Own',
    expenseAccount: 'Salary',
    preset: 'us-payroll',
    states: ['ca'],
  });
  t.equal(
    badState.details?.field,
    'states',
    `a bad state: ${badState.message}`
  );
});

test('import a us-payroll run: dated on the pay date, basis never posted, PayrollRun written with its checks', async (t) => {
  const content = sheet(header, [
    { code: 'E001', ...ROW },
    { code: 'E002', ...ROW },
  ]);
  const base = {
    mapping: 'Provider',
    period: '2026-03',
    content,
    paymentDate: '2026-03-27',
  };
  const dry = await call(us, 'import_payroll_run', { ...base, dryRun: true });
  t.equal(dry.payrollRun?.name, null, 'a dry run records no run');
  t.ok(
    (dry.payrollRun?.checks as Any[]).some(
      (c) => c.check === 'ss_employer' && c.ok === true
    ),
    'a dry run gives the checks'
  );
  t.equal((await runs(us)).length, 0, 'and writes no PayrollRun');

  const late = await refusal(us, 'import_payroll_run', {
    ...base,
    date: '2026-03-31',
  });
  t.equal(
    late.details?.field,
    'date',
    `another date is refused: ${late.message}`
  );

  const out = await call(us, 'import_payroll_run', base);
  t.equal(
    out.journalEntry.date,
    '2026-03-27',
    'the accrual is dated on the pay date, not 03-31'
  );
  t.equal(out.netPayment.date, '2026-03-27', 'and so is the net pay');
  const accounts = (out.journalEntry.accounts as Any[]).map((a) => a.account);
  t.notOk(
    accounts.some((a: string) => /wages/i.test(a)),
    'no line for a basis column'
  );
  const debit = (out.journalEntry.accounts as Any[]).reduce(
    (s: number, a: Any) => s + Number(a.debit ?? 0),
    0
  );
  t.equal(
    debit.toFixed(2),
    (2 * (5000 + 310 + 72.5 + 30 + 170) + 2 * 1132.5).toFixed(2),
    'debits: gross and employer taxes to expense, withholdings off the payable'
  );
  const ssWages = (out.columns as Any[]).find((c) => c.column === 'ss_wages');
  t.deepEqual(
    [ssWages.kind, ssWages.total],
    ['basis', '10000.00'],
    'basis totalled'
  );

  t.equal(out.payrollRun.name, 'PRUN-2026-03-main-1', 'the run is recorded');
  const checks = out.payrollRun.checks as Any[];
  for (const c of ['ss_employer', 'ss_employee', 'medicare_employer'])
    t.equal(checks.find((x) => x.check === c)?.ok, true, `check ${c} holds`);
  const futa = checks.find((x) => x.check === 'futa');
  t.ok(
    futa && /CA/.test(String(futa.note)),
    `the futa check reads CA's credit reduction (one state mapped): ${futa?.note}`
  );
  t.equal(
    checks.find((x) => x.check === 'per_employee')?.ok,
    null,
    'per_employee: not checked (ok null)'
  );
  const [run] = await runs(us);
  t.deepEqual(
    [run.journalEntry, run.netPayment, run.payDate.slice(0, 10)],
    [out.journalEntry.name, out.netPayment.name, '2026-03-27'],
    'the stored run points at its drafts and the pay date'
  );
  t.ok(
    (JSON.parse(run.columns) as Any[]).some(
      (c) =>
        c.column === 'suta_wages_CA' &&
        c.kind === 'basis' &&
        c.total === '10000.00'
    ),
    'its columns keep the basis totals'
  );

  const dup = await call(us, 'import_payroll_run', base);
  t.deepEqual(
    [dup.duplicate, dup.payrollRun?.name, (await runs(us)).length],
    [true, 'PRUN-2026-03-main-1', 1],
    'the same sheet again: the same run, none added'
  );

  // core r98 (2e01deb3): a draft's discard releases the run.
  await call(us, 'discard_draft', {
    schemaName: 'JournalEntry',
    name: out.netPayment.name,
  });
  t.equal(
    (await runs(us))[0].netPayment,
    null,
    'discarding the net pay clears netPayment'
  );
  await call(us, 'discard_draft', {
    schemaName: 'JournalEntry',
    name: out.journalEntry.name,
  });
  t.equal((await runs(us)).length, 0, 'discarding the accrual removes the run');
  const again = await call(us, 'import_payroll_run', base);
  t.deepEqual(
    [again.created, (await runs(us)).map((r) => r.journalEntry)],
    [true, [again.journalEntry.name]],
    'imported again after the discard: a fresh run on the new draft'
  );
});

test('a mapping given by columns keeps the period-end date', async (t) => {
  await call(us, 'set_payroll_mapping', {
    name: 'Plain',
    expenseAccount: 'Salary',
    payableAccount: 'Payroll Payable',
    bankAccount: await bankOf(us),
    columns: [
      { column: 'gross', kind: 'gross' },
      { column: 'net', kind: 'net' },
    ],
  });
  const out = await call(us, 'import_payroll_run', {
    mapping: 'Plain',
    period: '2026-04',
    content: sheet(
      ['code', 'gross', 'net'],
      [{ code: 'E001', gross: '100', net: '100' }]
    ),
    paymentDate: '2026-04-24',
  });
  t.deepEqual(
    [out.journalEntry.date, out.netPayment.date],
    ['2026-04-30', '2026-04-24'],
    'accrual at the period end, net pay on its day (as before F)'
  );
  t.ok(out.payrollRun?.name, 'its run is recorded too');
});

test('a code shaped like a US SSN, ITIN or EIN is refused, and not repeated', async (t) => {
  for (const code of ['123-45-6789', '12-3456789', '123456789']) {
    const e = await refusal(us, 'import_payroll_run', {
      mapping: 'Plain',
      period: '2026-05',
      content: sheet(
        ['code', 'gross', 'net'],
        [{ code, gross: '1', net: '1' }]
      ),
      dryRun: true,
    });
    t.ok(
      /line 2, code/.test(e.message),
      `${code.replace(/\d/g, '9')}: refused by line and column`
    );
    t.notOk(
      JSON.stringify({ m: e.message, d: e.details }).includes(code),
      'the value is not repeated in the refusal'
    );
  }
  const ok = await call(us, 'import_payroll_run', {
    mapping: 'Plain',
    period: '2026-05',
    content: sheet(
      ['code', 'gross', 'net'],
      [{ code: 'E-123-45', gross: '1', net: '1' }]
    ),
    dryRun: true,
  });
  t.equal(ok.employees, 1, 'an ordinary code with dashes still passes');
});

test('a clash refuses the preset and makes nothing', async (t) => {
  const fyo = await company({ country: 'United States' });
  // An asset account under the planned FUTA name: another meaning.
  const [asset] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { rootType: 'Asset', isGroup: true },
  })) as { name: string }[];
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'FUTA Payable',
      parentAccount: asset.name,
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  const before = await accountNames(fyo);
  const e = await refusal(fyo, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    expenseAccount: 'Salary',
  });
  t.deepEqual(
    [e.code, e.details?.reason, (e.details?.clashes as Any[])?.[0]?.account],
    ['BUSINESS_RULE_VIOLATION', 'PAYROLL_ACCOUNT_CLASH', 'FUTA Payable'],
    `named: ${e.message}`
  );
  t.deepEqual(
    [
      (await accountNames(fyo)).size,
      await read(fyo, 'get_payroll_mappings', {}),
    ],
    [before.size, { mappings: [] }],
    'no account and no mapping made'
  );
});

test('the US nonprofit chart: no FUTA, and the employer tax account is the company’s choice', async (t) => {
  const np = await company({
    country: 'United States',
    chartOfAccounts: 'us-nonprofit',
  });
  const missing = await refusal(np, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    expenseAccount: '5100 - Program salaries',
  });
  t.equal(
    missing.details?.field,
    'payrollTaxExpenseAccount',
    `required here: ${missing.message}`
  );
  t.ok(
    /5110/.test(missing.message) && /6110/.test(missing.message),
    'naming the choices'
  );
  const expense = (
    (await np.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
    })) as { name: string }[]
  ).find((a) => a.name.startsWith('5'))!.name;
  const out = await call(np, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    states: ['CA'],
    expenseAccount: expense,
    payrollTaxExpenseAccount: '6110 - Administrative payroll taxes',
  });
  const h = out.mapping.sheetHeader as string[];
  t.deepEqual(
    [h.includes('futa'), h.includes('futa_wages'), h.includes('suta_CA')],
    [false, false, true],
    'no FUTA columns (a 501(c)(3) owes none); SUTA stays'
  );
  t.equal(
    out.mapping.columns.find((c: Any) => c.column === 'ss_employer')
      .expenseAccount,
    '6110 - Administrative payroll taxes',
    'employer taxes on the account chosen'
  );
});

test("#103 §1d (core r104): employee totals by the company's choice: audited, W-2 columns only, the W-2s by code", async (t) => {
  const fyo = await company({ country: 'United States' });
  const bank = await bankOf(fyo);
  const base = {
    preset: 'us-payroll',
    states: ['CA'],
    localities: ['NYC'],
    expenseAccount: 'Salary',
    bankAccount: bank,
  };
  const off = await call(fyo, 'set_payroll_mapping', { name: 'P', ...base });
  t.equal(off.mapping.keepEmployeeTotals, false, 'off by default');
  const h = off.mapping.sheetHeader as string[];
  const content = sheet(h, [
    { code: 'E001', ...ROW },
    { code: 'E002', ...ROW },
  ]);
  const plain = await call(fyo, 'import_payroll_run', {
    mapping: 'P',
    period: '2026-01',
    content,
    paymentDate: '2026-01-30',
  });
  const stored = async () =>
    (await fyo.db.getAllRaw(ModelNameEnum.PayrollRun, {
      fields: ['name', 'employeeTotals'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
  t.equal(
    (await stored())[0].employeeTotals ?? null,
    null,
    'without the choice: no code is kept'
  );

  const on = await call(fyo, 'set_payroll_mapping', {
    name: 'P',
    ...base,
    keepEmployeeTotals: true,
  });
  t.deepEqual(
    [on.changed, on.mapping.keepEmployeeTotals],
    [true, true],
    'chosen: a change'
  );
  const [audit] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'before', 'after'],
    filters: { name: on.auditRecord },
  })) as Any[];
  t.deepEqual(
    [
      audit.kind,
      JSON.parse(audit.before).keepEmployeeTotals,
      JSON.parse(audit.after).keepEmployeeTotals,
    ],
    ['PayrollMappingChanged', undefined, true],
    'the audit record says it was chosen'
  );

  const kept = await call(fyo, 'import_payroll_run', {
    mapping: 'P',
    period: '2026-02',
    content,
    paymentDate: '2026-02-27',
  });
  const run = (await stored()).find((r) => r.name === kept.payrollRun.name);
  const totals = JSON.parse(run.employeeTotals);
  t.deepEqual(Object.keys(totals), ['E001', 'E002'], 'by anonymous code');
  t.deepEqual(
    Object.keys(totals.E001).sort(),
    [
      'addl_medicare',
      'addl_medicare_wages',
      'fit_wages',
      'fit_withheld',
      'futa_wages',
      'local_wages_NYC',
      'local_withheld_NYC',
      'medicare_employee',
      'medicare_wages',
      'ss_employee',
      'ss_tips',
      'ss_wages',
      'state_wages_CA',
      'state_withheld_CA',
      'suta_wages_CA',
    ],
    'the W-2 columns only: no gross or net pay, no employer tax'
  );
  t.deepEqual(
    [totals.E001.fit_wages, totals.E001.fit_withheld],
    ['5000.00', '500.00'],
    "E001's month"
  );

  for (const je of [plain, kept]) {
    const d = await fyo.doc.getDoc('JournalEntry', je.journalEntry.name);
    await d.submit();
  }
  const w = await read(fyo, 'get_w2_totals', { year: 2026 });
  t.deepEqual(
    w.employees.map((e: Any) => [e.code, e.boxes['1'], e.boxes['2']]),
    [
      ['E001', '5000.00', '500.00'],
      ['E002', '5000.00', '500.00'],
    ],
    "the W-2s: February only (January's run kept none)"
  );
  t.ok(
    w.notes.some((n: string) => /Only 1 of the year's 2 runs/.test(n)),
    'and the run without codes is named'
  );
  // The view (verifier r67 S3-1): the W-3 only, even when codes are kept.
  const owner = 'test-owner-token-payroll-import-0123456789abcdef';
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = owner;
  try {
    const v = (await handleViewRequest(
      {
        method: 'GET',
        route: 'w2-totals' as Any,
        query: { year: '2026' },
        headers: { authorization: `Bearer ${owner}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    t.equal(v.status, 200, 'the w2-totals view reads');
    t.deepEqual(
      [
        'employees' in v.payload.w2Totals,
        v.payload.w2Totals.ties.filter((x: Any) => x.tie.startsWith('w2_box_'))
          .length,
        v.payload.w2Totals.w3.c,
      ],
      [false, 0, 2],
      "the view: no W-2 by code and none of their ties; box c's count only"
    );
    t.notOk(
      /E00[12]/.test(JSON.stringify(v.payload)),
      'no code anywhere in the view'
    );
  } finally {
    if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = was;
  }

  const vn = await refusal(fyo, 'set_payroll_mapping', {
    name: 'Q',
    expenseAccount: 'Salary',
    payableAccount: 'Payroll Payable',
    columns: [
      { column: 'gross', kind: 'gross' },
      { column: 'net', kind: 'net' },
    ],
    keepEmployeeTotals: true,
  });
  t.equal(
    vn.details?.field,
    'keepEmployeeTotals',
    `us-payroll only: ${vn.message}`
  );
});

test('a company outside the US: the us-payroll preset is refused', async (t) => {
  const vn = await company({ country: 'Vietnam' });
  const e = await refusal(vn, 'set_payroll_mapping', {
    name: 'Provider',
    preset: 'us-payroll',
    expenseAccount: '6422',
  });
  t.equal(e.details?.field, 'preset', `refused: ${e.message}`);
});

test('cleanup', async () => {
  for (const fyo of opened) await fyo.close();
});
