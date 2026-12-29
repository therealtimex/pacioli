/**
 * Vietnam payroll (#40): calculate_vn_payroll and
 * create_draft_vn_payroll_entry on a synthetic TT133 company.
 *
 * Every expected amount below is a hand calculation, written out next to
 * it, under the rules in force on the period's last day (issue 438):
 * - 2026-07-31: base salary 2,530,000 (BHXH/BHYT cap 50,600,000), region I
 *   minimum 5,310,000 (BHTN cap 106,200,000), family deductions
 *   15,500,000 + 6,200,000 a dependant, and Law 109/2025's five brackets
 *   (Art. 9(2): to 10M 5%, 30M 10%, 60M 20%, 100M 30%, above 35%; issue
 *   223);
 * - 2024-06-30 / 2024-07-01: the base salary (1,800,000 → 2,340,000) and
 *   regional minimum change on 2024-07-01, so a salary above the cap pays
 *   more from that day only.
 * Then the run's draft balances, posts through approval, equals the run's
 * totals per account, and the net-pay transfer clears 3341.
 *
 * Employees are codes; all figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { calculateVnPayroll, VN_PAYROLL_RULES } from '../payroll/vnPayroll';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vnpayroll-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `vnpayroll-${tool}-${++seq}`,
    agentId: 'payroll-agent',
    reason: 'payroll test',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await (tool.startsWith('create_') ? write(tool, input) : read(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}
const fields = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field
  );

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

/** Live balance (debit − credit) per account name. */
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

// NV001: 20,000,000, no dependants.
//   employee 8% 1,600,000 + 1.5% 300,000 + 1% 200,000 = 2,100,000
//   assessable 20,000,000 − 2,100,000 − 15,500,000 = 2,400,000 → 5% 120,000
//   net 20,000,000 − 2,100,000 − 120,000 = 17,780,000
//   employer 17.5% 3,500,000, 3% 600,000, 1% 200,000, KPCĐ 2% 400,000
const NV001 = { code: 'NV001', grossPay: '20000000', dependants: 0 };
// NV002: 60,000,000 (above the BHXH/BHYT cap 50,600,000), 2 dependants.
//   employee 8% × 50.6M 4,048,000 + 1.5% 759,000 + 1% × 60M 600,000 = 5,407,000
//   deductions 15,500,000 + 2 × 6,200,000 = 27,900,000
//   assessable 60,000,000 − 5,407,000 − 27,900,000 = 26,693,000
//   tax 10,000,000 × 5% 500,000 + 16,693,000 × 10% 1,669,300 = 2,169,300
//   net 60,000,000 − 5,407,000 − 2,169,300 = 52,423,700
//   employer 8,855,000, 1,518,000, 600,000, KPCĐ 1,012,000
const NV002 = { code: 'NV002', grossPay: '60000000', dependants: 2 };
// NV003: 12,000,000 gross, insurance salary 5,310,100, 730,000 exempt, 1 dependant.
//   employee 424,808 + 1.5% 79,651.5 → 79,652 (half away from zero) + 53,101 = 557,561
//   assessable 11,270,000 − 557,561 − 21,700,000 < 0 → 0, no tax
//   net 12,000,000 − 557,561 = 11,442,439
//   employer 17.5% 929,267.5 → 929,268, 159,303, 53,101, KPCĐ 106,202
const NV003 = {
  code: 'NV003',
  grossPay: '12000000',
  insuranceSalary: '5310100',
  taxExemptPay: '730000',
  dependants: 1,
};

let management = '';
test('setup: approver token and a management salary sub-account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  management = (
    await createSubAccount(fyo, {
      parent: '6422',
      code: '64221',
      name: 'Chi phí nhân viên quản lý (thử nghiệm)',
    })
  ).name;
  t.pass('ready');
});

test('calculate_vn_payroll: hand calculations, July 2026, region I', async (t) => {
  const run = await read('calculate_vn_payroll', {
    period: '2026-07',
    region: 'I',
    tradeUnionFee: true,
    employees: [NV001, NV002, NV003],
  });
  t.equal(run.status, 'preview', 'the run says preview');
  t.ok(/rà soát/.test(run.statusNote), 'with the review note');
  t.equal(run.payrollDate, '2026-07-31', "rules of the period's last day");
  t.equal(run.rules.caps.bhxhBhyt, '50600000', 'BHXH/BHYT cap 20 × 2,530,000');
  t.equal(run.rules.caps.bhtn, '106200000', 'BHTN cap 20 × 5,310,000');
  t.equal(run.rules.familyDeductions.value.personal, 15500000);
  t.ok(run.rules.incomeTaxBrackets.source, 'each rule names its source');

  const by = (c: string) => run.rows.find((r: Any) => r.code === c);
  t.deepEqual(
    by('NV001').amounts,
    {
      grossPay: '20000000',
      employeeBhxh: '1600000',
      employeeBhyt: '300000',
      employeeBhtn: '200000',
      pit: '120000',
      netPay: '17780000',
      employerBhxh: '3500000',
      employerBhyt: '600000',
      employerBhtn: '200000',
      tradeUnionFee: '400000',
    },
    'NV001'
  );
  t.deepEqual(
    by('NV002').amounts,
    {
      grossPay: '60000000',
      employeeBhxh: '4048000',
      employeeBhyt: '759000',
      employeeBhtn: '600000',
      pit: '2169300',
      netPay: '52423700',
      employerBhxh: '8855000',
      employerBhyt: '1518000',
      employerBhtn: '600000',
      tradeUnionFee: '1012000',
    },
    'NV002, above the cap, 2 dependants'
  );
  t.deepEqual(
    by('NV002').bases,
    { bhxhBhyt: '50600000', bhtn: '60000000' },
    'NV002 bases: BHXH/BHYT capped, BHTN not'
  );
  t.equal(by('NV002').assessableIncome, '26693000');
  t.ok(
    by('NV002').warnings.some((w: string) => /capped at 50600000/.test(w)),
    'NV002 warns of the cap'
  );
  t.deepEqual(
    by('NV003').amounts,
    {
      grossPay: '12000000',
      employeeBhxh: '424808',
      employeeBhyt: '79652',
      employeeBhtn: '53101',
      pit: '0',
      netPay: '11442439',
      employerBhxh: '929268',
      employerBhyt: '159303',
      employerBhtn: '53101',
      tradeUnionFee: '106202',
    },
    'NV003: halves rounded away from zero, no tax'
  );
  t.equal(by('NV003').taxableIncome, '11270000', 'exempt pay left out');
  t.equal(by('NV003').assessableIncome, '0', 'not below zero');
  t.deepEqual(
    run.totals,
    {
      grossPay: '92000000',
      employeeBhxh: '6072808',
      employeeBhyt: '1138652',
      employeeBhtn: '853101',
      pit: '2289300',
      netPay: '81646139',
      employerBhxh: '13284268',
      employerBhyt: '2277303',
      employerBhtn: '853101',
      tradeUnionFee: '1518202',
    },
    'totals by column'
  );
  for (const r of run.rows) {
    const a = r.amounts;
    t.equal(
      Number(a.grossPay) -
        Number(a.employeeBhxh) -
        Number(a.employeeBhyt) -
        Number(a.employeeBhtn) -
        Number(a.pit),
      Number(a.netPay),
      `${r.code}: gross − deductions = net`
    );
  }
  t.equal(
    Object.keys(by('NV001')).sort().join(','),
    'amounts,assessableIncome,bases,code,dependants,employeeInsurance,expenseAccount,familyDeduction,resident,taxableIncome,warnings',
    'a row holds the code and amounts only, no personal data'
  );
});

test('calculate_vn_payroll: BHTN cap in region IV, and the top bracket', async (t) => {
  // 130,000,000, region IV (minimum 3,700,000: BHTN cap 74,000,000).
  //   employee 4,048,000 + 759,000 + 1% × 74M 740,000 = 5,547,000
  //   assessable 130,000,000 − 5,547,000 − 15,500,000 = 108,953,000
  //   tax (Law 109/2025 Art. 9(2)) 500,000 + 2,000,000 + 6,000,000
  //       + 12,000,000 + 8,953,000 × 35% 3,133,550 = 23,633,550
  const run = await read('calculate_vn_payroll', {
    period: '2026-07',
    region: 'IV',
    employees: [{ code: 'NV004', grossPay: '130000000', dependants: 0 }],
  });
  const a = run.rows[0].amounts;
  t.equal(run.rules.caps.bhtn, '74000000', 'region IV BHTN cap');
  t.equal(a.employeeBhtn, '740000', 'employee BHTN capped');
  t.equal(a.employerBhtn, '740000', 'employer BHTN capped');
  t.equal(a.pit, '23633550', 'tax through all five brackets');
  t.equal(a.netPay, '100819450', 'net 130,000,000 − 5,547,000 − 23,633,550');
  t.equal(a.tradeUnionFee, '0', 'no KPCĐ unless tradeUnionFee');
});

test('calculate_vn_payroll: the 2024-07-01 rule change applies from its date only', async (t) => {
  const on = async (payrollDate: string) =>
    (
      await read('calculate_vn_payroll', {
        period: payrollDate.slice(0, 7),
        payrollDate,
        region: 'I',
        employees: [NV002],
      })
    ).rows[0];
  // 2024-06-30: cap 20 × 1,800,000 = 36,000,000; deductions 11M + 2 × 4.4M.
  //   employee 2,880,000 + 540,000 + 600,000 = 4,020,000
  //   assessable 60,000,000 − 4,020,000 − 19,800,000 = 36,180,000
  //   tax 4,750,000 + 4,180,000 × 25% 1,045,000 = 5,795,000
  const before = await on('2024-06-30');
  t.equal(before.bases.bhxhBhyt, '36000000', 'before: cap 36,000,000');
  t.equal(before.employeeInsurance, '4020000');
  t.equal(before.familyDeduction, '19800000', 'before: 11M + 2 × 4.4M');
  t.equal(before.amounts.pit, '5795000');
  // 2024-07-01: cap 46,800,000.
  //   employee 3,744,000 + 702,000 + 600,000 = 5,046,000
  //   assessable 60,000,000 − 5,046,000 − 19,800,000 = 35,154,000
  //   tax 4,750,000 + 3,154,000 × 25% 788,500 = 5,538,500
  const after = await on('2024-07-01');
  t.equal(after.bases.bhxhBhyt, '46800000', 'from 2024-07-01: cap 46,800,000');
  t.equal(after.employeeInsurance, '5046000');
  t.equal(after.amounts.pit, '5538500');
  t.equal(after.amounts.netPay, '49415500', 'net 60M − 5,046,000 − 5,538,500');

  // A rule table changed mid-year is data: a new row, from its date.
  const rules = {
    ...VN_PAYROLL_RULES,
    familyDeductions: [
      ...VN_PAYROLL_RULES.familyDeductions,
      {
        from: '2026-10-01',
        value: { personal: 20_000_000, perDependant: 8_000_000 },
        source: 'synthetic test rule',
      },
    ],
  };
  const calc = (date: string) => {
    const out = calculateVnPayroll(
      { period: date.slice(0, 7), region: 'I', employees: [NV001] },
      rules
    );
    if (!out.ok) throw new Error(JSON.stringify(out.issues));
    return out.run.rows[0];
  };
  t.equal(calc('2026-09-30').amounts.pit, '120000', 'September: old row');
  t.equal(calc('2026-10-31').amounts.pit, '0', 'October: the new row');
});

test('calculate_vn_payroll: refusals name the field', async (t) => {
  let e = await refusal('calculate_vn_payroll', {
    period: '2026-7x',
    region: 'I',
    employees: [NV001],
  });
  t.deepEqual(fields(e), ['period'], 'period must be YYYY-MM');
  e = await refusal('calculate_vn_payroll', {
    period: '2023-01',
    region: 'I',
    employees: [NV001],
  });
  t.deepEqual(fields(e), ['period'], 'no rules before 2023-07-01');
  t.ok(/base salary/.test(e.message), 'names the missing rule');
  e = await refusal('calculate_vn_payroll', {
    period: '2026-07',
    region: 'I',
    employees: [
      NV001,
      { ...NV002, grossPay: '1000.5' },
      { ...NV003, taxExemptPay: '13000000' },
      { ...NV001 },
    ],
  });
  t.deepEqual(
    fields(e),
    ['employees[1].grossPay', 'employees[2].taxExemptPay', 'employees[3].code'],
    'decimals, exempt above gross, a code twice'
  );
  e = await refusal('calculate_vn_payroll', {
    period: '2026-07',
    region: 'I',
    employees: [
      { ...NV001, code: 'Tran Thi Mau' },
      { ...NV001, code: '079000000001' },
      { ...NV001, code: 'NV-0012345678' },
      { ...NV001, code: 'NV_01-a' },
    ],
  });
  t.deepEqual(
    fields(e),
    ['employees[0].code', 'employees[1].code', 'employees[2].code'],
    'a name, an ID-shaped number and 9+ digits refused; NV_01-a taken'
  );
  t.ok(/anonymous code/.test(e.message), 'the refusal says why');
  // agent r186 (ui r143): 9+ digits count across "-" or "_" between them.
  e = await refusal('calculate_vn_payroll', {
    period: '2026-07',
    region: 'I',
    employees: [
      { ...NV001, code: '012-345-678-901' },
      { ...NV001, code: '012_345_678_901' },
      { ...NV001, code: 'NV-0123-4567-8' },
      { ...NV001, code: '012--345--678--901' },
      { ...NV001, code: '012-_345-_678' },
      { ...NV001, code: 'NV-2026-07' },
      { ...NV001, code: '1234-5678' },
    ],
  });
  t.deepEqual(
    fields(e),
    [
      'employees[0].code',
      'employees[1].code',
      'employees[2].code',
      'employees[3].code',
      'employees[4].code',
    ],
    'a citizen ID with "-" or "_" (one or several) and 9 digits split by "-" refused; NV-2026-07 and 8 digits taken'
  );
  t.ok(/even with "-" or "_"/.test(e.message), 'the words say so');
  const direct = calculateVnPayroll({
    period: '2026-07',
    region: 'I',
    employees: [{ ...NV001, code: 'Tran Thi Mau' }],
  });
  t.deepEqual(
    direct.ok ? [] : direct.issues.map((i) => i.field),
    ['employees[0].code'],
    'the calculation itself refuses it too'
  );
});

test('create_draft_vn_payroll_entry: draft, approve, post, pay', async (t) => {
  const input = {
    period: '2026-07',
    region: 'I',
    tradeUnionFee: true,
    expenseAccount: '6421',
    referenceNumber: 'BL-2026-07',
    employees: [NV001, { ...NV002, expenseAccount: '64221' }, NV003],
  };
  const out = await write(
    'create_draft_vn_payroll_entry',
    input,
    'vnpayroll-bl-07'
  );
  t.equal(out.run.status, 'preview', 'the result says preview');
  t.equal(out.run.totals.netPay, '81646139', 'the same run as calculated');
  const je = out.journalEntry;
  t.equal(je.status, 'Draft', 'a draft, nothing posted');
  t.equal(je.date, '2026-07-31');
  t.equal(je.referenceNumber, 'BL-2026-07');
  t.ok(/Lương tháng 07\/2026/.test(je.userRemark), 'remark names the month');
  t.ok(/xem trước/.test(je.userRemark), 'and that the sheet is a preview');
  t.notOk(
    JSON.stringify(je).includes('NV00'),
    'the entry is per account: no employee code in it'
  );
  const debit = je.accounts.reduce(
    (a: number, r: Any) => a + Number(r.debit),
    0
  );
  const credit = je.accounts.reduce(
    (a: number, r: Any) => a + Number(r.credit),
    0
  );
  t.equal(debit, credit, 'balanced');
  t.equal(
    debit,
    92000000 + 17932874 + 8064561 + 2289300,
    'debits: gross, employer contributions, and the withholdings from 3341'
  );

  const again = await write(
    'create_draft_vn_payroll_entry',
    input,
    'vnpayroll-bl-07'
  );
  t.equal(again.journalEntry.name, je.name, 'the same key replays the draft');
  const count = (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] }))
    .length;
  t.equal(count, 1, 'and creates nothing');

  await post([je.name]);
  const b = await balances();
  const bal = (code: string) => b.get(accountName(code)) ?? 0;
  const sub = (name: string) => b.get(name) ?? 0;
  t.equal(bal('3341'), -81646139, '3341 holds the net pay');
  t.equal(bal('3383'), -(6072808 + 13284268), '3383 employee + employer BHXH');
  t.equal(bal('3384'), -(1138652 + 2277303), '3384 BHYT');
  t.equal(bal('3385'), -(853101 + 853101), '3385 BHTN');
  t.equal(bal('3382'), -1518202, '3382 KPCĐ');
  t.equal(bal('3335'), -2289300, '3335 income tax withheld');
  t.equal(
    bal('6421'),
    32000000 + 4700000 + 1247874,
    '6421: NV001 + NV003 gross and employer costs'
  );
  t.equal(
    sub(management),
    60000000 + 8855000 + 1518000 + 600000 + 1012000,
    '64221: NV002 gross and employer costs'
  );

  const pay = await write('create_draft_journal_entry', {
    date: '2026-08-05',
    referenceNumber: 'UNC-2026-08-01',
    lines: [
      { account: '3341', debit: out.run.totals.netPay },
      { account: '1121-02', credit: out.run.totals.netPay },
    ],
  });
  await post([pay.name]);
  t.equal(
    (await balances()).get(accountName('3341')) ?? 0,
    0,
    'the transfer clears 3341'
  );
});

test('create_draft_vn_payroll_entry: refusals', async (t) => {
  const base = {
    period: '2026-08',
    region: 'I',
    expenseAccount: '6421',
    employees: [NV001],
  };
  let e = await refusal('create_draft_vn_payroll_entry', {
    ...base,
    expenseAccount: '6422',
  });
  t.deepEqual(fields(e), ['expenseAccount'], 'a group expense account');
  e = await refusal('create_draft_vn_payroll_entry', {
    ...base,
    accounts: { bhxh: '9999' },
    employees: [{ ...NV001, expenseAccount: 'Không có tài khoản này' }],
  });
  t.deepEqual(
    fields(e),
    ['accounts.bhxh', 'employees[0].expenseAccount'],
    'unknown accounts name their field'
  );
  const count = (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] }))
    .length;
  t.equal(count, 2, 'nothing drafted by a refusal');
});

test('calculate_vn_payroll: a company outside Vietnam is refused', async (t) => {
  const country = await fyo.getValue('AccountingSettings', 'country');
  await fyo.singles.AccountingSettings?.setAndSync('country', 'India');
  const e = await refusal('calculate_vn_payroll', {
    period: '2026-07',
    region: 'I',
    employees: [NV001],
  });
  t.equal(e.code, 'BUSINESS_RULE_VIOLATION');
  t.ok(/Vietnam/.test(e.message), 'says why');
  await fyo.singles.AccountingSettings?.setAndSync('country', country);
});

closeTestFyo(fyo, __filename);
