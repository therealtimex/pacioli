/**
 * Pacioli task 103p (#103 round 4, part): the agent tools and views over
 * round 2's US payroll readers.
 *
 * - get_payroll_liabilities / GET /api/view/payroll-liabilities;
 * - get_deposit_schedule / GET /api/view/deposit-schedule;
 * - get_form_941 / GET /api/view/form-941.
 *
 * All read-only previews: Pacioli never files or pays. US companies only;
 * a year outside the rates table is refused (core's words kept). The
 * liabilities view carries nothing per person (lead's condition, PLAN):
 * deposits and corrections by date, agency and amount only.
 *
 * Synthetic names and figures only (rule 9). "Jane Example" is made up.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { ensureUsPayrollAccounts } from 'models/payroll/us/accounts';
import { usDepositSchedule } from 'models/payroll/us/liabilities';
import { recordPayrollRun } from 'models/payroll/payrollRun';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest, VIEW_ROUTES } from '../viewHttp';
import { AGENT_TOOLS } from '../registry';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];
const OWNER = 'test-owner-token-payroll-taxes-0123456789abcdef';
const AGENT = 'test-agent-token-payroll-taxes-0123456789abcdef';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const PERSON = 'Jane Example';

async function company(input: Record<string, unknown> = {}): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Payroll Taxes Co',
    bankName: 'Test Bank',
    country: 'United States',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function leaf(fyo: Fyo, filters: Any): Promise<string> {
  const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return r.name;
}

async function je(
  fyo: Fyo,
  date: string,
  lines: [string, 'debit' | 'credit', string, string?][],
  extra: Record<string, unknown> = {}
): Promise<string> {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    ...extra,
    accounts: lines.map(([account, side, amount, party]) => ({
      account,
      [side]: fyo.pesa(amount),
      ...(party ? { party } : {}),
    })),
  });
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}

interface Books {
  fyo: Fyo;
  bank: string;
  a: Any;
  mapping: string;
}

async function books(opening: string): Promise<Books> {
  const fyo = await company();
  const { accounts: a } = await ensureUsPayrollAccounts(fyo, {
    states: ['CA'],
    localities: [],
  });
  const bank = await leaf(fyo, { accountType: 'Bank' });
  const equity = await leaf(fyo, { rootType: 'Equity' });
  await je(fyo, opening, [
    [bank, 'debit', '900000'],
    [equity, 'credit', '900000'],
  ]);
  const m = fyo.doc.getNewDoc('PayrollMapping', {
    name: 'us-taxes',
    payableAccount: a.payable,
    expenseAccount: 'Salary',
    columns: [
      { column: 'gross_pay', kind: 'gross' },
      { column: 'net_pay', kind: 'net' },
    ],
  });
  await m.sync();
  return { fyo, bank, a, mapping: m.name as string };
}

let label = 0;
/** A posted run with its PayrollRun; `memo` goes on the entry. */
async function payRun(
  b: Books,
  r: {
    payDate: string;
    wages: string;
    fit: string;
    ss: string;
    med: string;
    suta?: string;
    memo?: string;
    party?: string;
  }
): Promise<string> {
  const c = (v: string) => Math.round(Number(v) * 100);
  const suta = r.suta ?? '0';
  const net = (c(r.wages) - c(r.fit) - c(r.ss) - c(r.med)) / 100;
  const employer = (c(r.ss) + c(r.med) + c(suta)) / 100;
  const entry = await je(
    b.fyo,
    r.payDate,
    [
      ['Salary', 'debit', r.wages],
      [b.a.taxExpense[0], 'debit', employer.toFixed(2)],
      [b.a.payable, 'credit', net.toFixed(2), r.party],
      [b.a.fitWithheld, 'credit', r.fit],
      [b.a.ssEmployee, 'credit', r.ss],
      [b.a.ssEmployer, 'credit', r.ss],
      [b.a.medicareEmployee, 'credit', r.med],
      [b.a.medicareEmployer, 'credit', r.med],
      ...(c(suta)
        ? ([[b.a.suta.CA, 'credit', suta]] as [string, 'credit', string][])
        : []),
    ],
    r.memo ? { userRemark: r.memo, referenceNumber: r.memo } : {}
  );
  const columns = [
    ['gross_pay', 'gross', r.wages],
    ['fit_withheld', 'deduction', r.fit],
    ['ss_employee', 'deduction', r.ss],
    ['medicare_employee', 'deduction', r.med],
    ['net_pay', 'net', net.toFixed(2)],
    ['ss_employer', 'employer', r.ss],
    ['medicare_employer', 'employer', r.med],
    ['fit_wages', 'basis', r.wages],
    ['ss_wages', 'basis', r.wages],
    ['medicare_wages', 'basis', r.wages],
  ].map(([column, kind, total]) => ({ column, kind, account: null, total }));
  await recordPayrollRun(b.fyo, {
    mapping: b.mapping,
    period: r.payDate.slice(0, 7),
    runLabel: `r${++label}`,
    payDate: r.payDate,
    employees: 3,
    columns,
    journalEntry: entry,
    netPayment: null,
    sheetSha256: 'c'.repeat(64),
  });
  return entry;
}

async function deposit(
  b: Books,
  date: string,
  p: { fit: string; ss: string; med: string },
  memo?: string
): Promise<string> {
  const total = Number(p.fit) + 2 * Number(p.ss) + 2 * Number(p.med);
  return je(
    b.fyo,
    date,
    [
      [b.a.fitWithheld, 'debit', p.fit],
      [b.a.ssEmployee, 'debit', p.ss],
      [b.a.ssEmployer, 'debit', p.ss],
      [b.a.medicareEmployee, 'debit', p.med],
      [b.a.medicareEmployer, 'debit', p.med],
      [b.bank, 'credit', total.toFixed(2)],
    ],
    memo ? { userRemark: memo, referenceNumber: memo } : {}
  );
}

const MONTH = {
  wages: '10000.00',
  fit: '1000.00',
  ss: '620.00',
  med: '145.00',
};
const MONTH_DEPOSIT = { fit: '1000.00', ss: '620.00', med: '145.00' };
// One day's 111,200 of taxes: Pub 15's $100,000 next-day rule.
const BIG = {
  wages: '400000.00',
  fit: '50000.00',
  ss: '24800.00',
  med: '5800.00',
};

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
async function refusal(
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await read(fyo, tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const view = (
  fyo: Fyo,
  route: string,
  query: Record<string, string> = {},
  token: string | null = OWNER
) =>
  handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

let ex: Books;

test('setup: a US company with a quarter of runs, a late deposit and a $100,000 day', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  ex = await books('2024-06-30');
  const party = ex.fyo.doc.getNewDoc(ModelNameEnum.Party, {
    name: PERSON,
    role: 'Supplier',
  });
  await party.sync();
  // Q1: #103's example, monthly. February's deposit is two days late.
  await payRun(ex, { payDate: '2026-01-30', ...MONTH, suta: '100.00' });
  await payRun(ex, {
    payDate: '2026-02-27',
    ...MONTH,
    memo: `Bonus for ${PERSON}`,
    party: PERSON,
  });
  await payRun(ex, { payDate: '2026-03-31', ...MONTH });
  await deposit(ex, '2026-02-17', MONTH_DEPOSIT);
  await deposit(ex, '2026-03-18', MONTH_DEPOSIT, `941 deposit, ${PERSON}`);
  await deposit(ex, '2026-04-15', MONTH_DEPOSIT);
  // A correction (no bank) naming the person: lowers the liability.
  await je(
    ex.fyo,
    '2026-03-20',
    [
      [ex.a.fitWithheld, 'debit', '10.00'],
      [ex.a.payable, 'credit', '10.00', PERSON],
    ],
    { userRemark: `Correction for ${PERSON}` }
  );
  // Q2: a $100,000 day (Friday May 15), then a semiweekly run.
  await payRun(ex, { payDate: '2026-05-15', ...BIG });
  await payRun(ex, { payDate: '2026-06-12', ...MONTH });
  t.equal(ex.fyo.singles.SystemSettings?.countryCode, 'us');
});

test('1. the three tools are registered as read tools', (t) => {
  for (const name of [
    'get_payroll_liabilities',
    'get_deposit_schedule',
    'get_form_941',
  ]) {
    const tool = (AGENT_TOOLS as Any)[name];
    t.equal(tool?.kind, 'read', `${name}: a read tool`);
    t.ok(
      /preview/i.test(tool?.description ?? '') &&
        /never files/i.test(tool?.description ?? ''),
      `${name}: says it's a preview and never files`
    );
  }
  t.end();
});

test('2. get_form_941: Q1 ties to the runs; the late deposit is flagged', async (t) => {
  const p = await read(ex.fyo, 'get_form_941', {
    year: 2026,
    quarter: 1,
    asOf: '2026-05-01',
  });
  t.equal(p.preview, true, 'a preview');
  t.ok(/not a filed return/.test(p.words), p.words);
  t.deepEqual(
    [p.lines['2'], p.lines['5a_2'], p.lines['5c_2'], p.lines['3']],
    ['30000.00', '3720.00', '870.00', '2990.00'],
    "lines 2, 5a, 5c from the runs' bases; line 3 the ledger's withholding (3,000 less the 10 correction)"
  );
  const tie = (k: string) => p.ties.find((x: Any) => x.tie === k);
  t.equal(tie('line_7').ok, true, 'line 7 within rounding');
  t.equal(tie('bases').ok, true, 'every run has its bases');
  t.deepEqual(
    p.dues.map((d: Any) => [d.due, d.status, d.daysLate]),
    [
      ['2026-02-17', 'paid', null],
      ['2026-03-16', 'late', 2],
      ['2026-04-15', 'paid', null],
    ],
    "February's deposit two days late"
  );
});

test('3. get_deposit_schedule: the $100,000 day, then semiweekly; a quarter keeps its dues', async (t) => {
  const s = await read(ex.fyo, 'get_deposit_schedule', {
    year: 2026,
    asOf: '2026-12-31',
  });
  t.deepEqual(
    [s.schedule.value, s.schedule.basis, s.nextDay, s.becameSemiweekly],
    ['monthly', 'lookback', ['2026-05-15'], '2026-05-16'],
    'monthly by the lookback, until 111,200 on May 15'
  );
  t.ok(
    s.dues.some(
      (d: Any) =>
        d.kind === 'next-day' &&
        d.from === '2026-05-15' &&
        d.due === '2026-05-18'
    ),
    'the $100,000 day is due the next business day (Monday the 18th)'
  );
  t.ok(
    s.dues.some(
      (d: Any) =>
        d.kind === 'semiweekly' &&
        d.from === '2026-06-12' &&
        d.due === '2026-06-17'
    ),
    "June 12's run (a Friday), semiweekly: the following Wednesday"
  );
  const q2 = await read(ex.fyo, 'get_deposit_schedule', {
    year: 2026,
    quarter: 2,
    asOf: '2026-12-31',
  });
  t.ok(
    q2.dues.length > 0 && q2.dues.every((d: Any) => d.quarter === '2026-Q2'),
    'quarter 2: only its dues'
  );
  t.equal(q2.quarter, 2, 'the quarter asked is said');
  // v2 (Product/UX S3-2): the $2,500 rule's prior quarter without taxes,
  // as a field the page can say in its own words (the year's, either way).
  t.deepEqual(
    [s.priorQuarterZero, q2.priorQuarterZero],
    [['2026-Q1'], ['2026-Q1']],
    '2026-Q1: the prior quarter (2025-Q4) had no taxes, given as a field'
  );
  // core r101 (task 103p S4): core gives it as a field of its own, so the
  // tool no longer reads it from the note's words.
  const core = (await usDepositSchedule(ex.fyo, {
    year: 2026,
    asOf: '2026-12-31',
  })) as Any;
  t.deepEqual(
    core.priorQuarterZero,
    ['2026-Q1'],
    "core's usDepositSchedule gives priorQuarterZero as a field"
  );
  t.deepEqual(
    Object.keys(s).slice(-3),
    ['notes', 'priorQuarterZero', 'quarter'],
    "the tool's keys in the same order as before"
  );
  // team/task/103p/FINDING-line16.md (lead let task 103p fix it): Form
  // 941's line 16 is the semiweekly box once the company became semiweekly
  // in the quarter (Instructions for Schedule B: "If you became a
  // semiweekly schedule depositor during the quarter, you must complete
  // Schedule B for the entire quarter").
  const q2941 = await read(ex.fyo, 'get_form_941', {
    year: 2026,
    quarter: 2,
    asOf: '2026-12-31',
  });
  t.deepEqual(
    [q2941.line16.box, q2941.dues.map((d: Any) => [d.kind, d.status])],
    [
      'semiweekly',
      [
        ['next-day', 'short'],
        ['semiweekly', 'unpaid'],
      ],
    ],
    "Q2's 941: the semiweekly box (Schedule B) after May 15's $100,000; the next-day due short, June's unpaid"
  );
  // core r101 (task 103p verifier S4): a quarter after the switch with no
  // taxes. Form 941 instructions (03/2026), line 16: "If line 12 is less
  // than $2,500 ... and you didn't incur a $100,000 next-day deposit
  // obligation during the current quarter, check the first box"; Schedule
  // B instructions (06/2025), Who Must File?: "Don't complete Schedule B if
  // you have a tax liability on Form 941, line 12, that is less than $2,500
  // during the quarter." Semiweekly or not: the first box.
  const q3941 = await read(ex.fyo, 'get_form_941', {
    year: 2026,
    quarter: 3,
    asOf: '2026-12-31',
  });
  t.deepEqual(
    [q3941.lines['12'], q3941.line16.box],
    ['0.00', 'under-2500'],
    "Q3's 941, no taxes after the switch: line 12 under $2,500, no next-day: the first box, no Schedule B"
  );
  const q1941 = await read(ex.fyo, 'get_form_941', {
    year: 2026,
    quarter: 1,
    asOf: '2026-12-31',
  });
  t.equal(q1941.line16.box, 'monthly', 'Q1, before the switch: still monthly');
  const stated = await read(ex.fyo, 'get_deposit_schedule', {
    year: 2026,
    stated: 'semiweekly',
    asOf: '2026-12-31',
  });
  t.ok(
    stated.notes.some((n: string) => n.includes('states semiweekly')),
    'a stated schedule the books disagree with is said'
  );
  // core r102: the note names what the books give and why, never null.
  t.deepEqual(
    stated.notes.filter((n: string) => n.startsWith('The company states')),
    ['The company states semiweekly; the books give monthly (lookback).'],
    'the note says what the books give, and from what'
  );
});

test("3b. core-dev's reading S3-1: a $100,000 day on a quarter's last day", async (t) => {
  // Pub 15 §11 and the 941 instructions (line 16's caution): a monthly
  // depositor who accumulates $100,000 on a day becomes semiweekly "on the
  // next day". Instructions for Schedule B (06/2025), Who Must File?: "If
  // you became a semiweekly schedule depositor during the quarter, you must
  // complete Schedule B for the entire quarter." March 31's $100,000 makes
  // the company semiweekly on April 1, in Q2: Q1 stays monthly (the
  // second box, no Schedule B) and its next-day deposit is due April 1.
  const b = await books('2024-06-30');
  await payRun(b, { payDate: '2026-03-31', ...BIG });
  const s = await read(b.fyo, 'get_deposit_schedule', {
    year: 2026,
    asOf: '2026-12-31',
  });
  const box = async (quarter: number) =>
    (
      await read(b.fyo, 'get_form_941', {
        year: 2026,
        quarter,
        asOf: '2026-12-31',
      })
    ).line16.box;
  t.deepEqual(
    [s.nextDay, s.becameSemiweekly, await box(1), await box(2)],
    // core r101: Q2 has no taxes (no run after March 31): the first box
    // (941 instructions 03/2026, line 16), though semiweekly from April 1.
    [['2026-03-31'], '2026-04-01', 'monthly', 'under-2500'],
    'March 31: due the next day; semiweekly from April 1, so Q1 monthly (box 2); Q2, no taxes, the first box'
  );
  t.deepEqual(
    s.dues.map((d: Any) => [d.quarter, d.kind, d.due]),
    [['2026-Q1', 'next-day', '2026-04-01']],
    'the one due: next day, April 1'
  );
});

test('4. get_payroll_liabilities: by agency, with deposits and corrections', async (t) => {
  const l = await read(ex.fyo, 'get_payroll_liabilities', {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  t.equal(l.preview, true);
  const irs = l.agencies.find((a: Any) => a.form === '941');
  t.deepEqual(
    [irs.accrued, irs.paid, irs.closing],
    ['7590.00', '5070.00', '2520.00'],
    'the IRS (941): 7,590 accrued; 5,060 deposited in Q1 plus the 10 correction; 2,520 owed'
  );
  t.ok(
    l.agencies.some(
      (a: Any) => a.agency === 'State: CA' && a.accrued === '100.00'
    ),
    'the state: CA unemployment'
  );
  t.equal(irs.deposits.length, 2, 'two deposits in the period');
});

test('5. refused: outside the US, a year the table lacks, a bad input', async (t) => {
  const vn = await company({ country: 'Vietnam', companyName: 'VN Co' });
  for (const [tool, input] of [
    ['get_form_941', { year: 2026, quarter: 1 }],
    ['get_deposit_schedule', { year: 2026 }],
    ['get_payroll_liabilities', { from: '2026-01-01', to: '2026-03-31' }],
    // core r104.
    ['get_form_940', { year: 2026 }],
    ['get_w2_totals', { year: 2026 }],
  ] as const) {
    const e = await refusal(vn, tool, input as Any);
    t.deepEqual(
      [e.code, e.details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'PAYROLL_NOT_US'],
      `${tool}: outside the US`
    );
    t.ok(/United States/.test(e.message), e.message);
  }
  for (const [tool, input, field] of [
    ['get_form_941', { year: 2024, quarter: 1 }, 'year'],
    ['get_deposit_schedule', { year: 2027 }, 'year'],
    // core r104: 2027 waits for Publication 15 (2027) and DOL's list.
    ['get_form_940', { year: 2027 }, 'year'],
    ['get_w2_totals', { year: 2027 }, 'year'],
  ] as const) {
    const e = await refusal(ex.fyo, tool, input as Any);
    t.deepEqual(
      [e.code, e.details?.reason, e.details?.field],
      ['VALIDATION_ERROR', 'PAYROLL_YEAR_UNKNOWN', field],
      `${tool}: ${JSON.stringify(input)} refused`
    );
    t.ok(/nothing was guessed/.test(e.message), e.message);
  }
  // v2 (core-dev's reading S3-2, lead): the liabilities read only the
  // ledger, so any year is read; the rates table bounds the 941 and the
  // schedule only.
  for (const [from, to] of [
    ['2024-01-01', '2026-03-31'],
    ['2027-01-01', '2027-03-31'],
  ]) {
    const l = await read(ex.fyo, 'get_payroll_liabilities', { from, to });
    t.equal(
      l.preview,
      true,
      `${from}..${to} (outside the rates table): read, not refused`
    );
  }
  for (const [tool, input, field] of [
    ['get_form_941', { year: 2026, quarter: 5 }, 'quarter'],
    ['get_deposit_schedule', { year: 2026, stated: 'weekly' }, 'stated'],
    ['get_payroll_liabilities', { from: '2026-03-31', to: '2026-01-01' }, 'to'],
  ] as const) {
    const e = await refusal(ex.fyo, tool, input as Any);
    t.deepEqual(
      [e.code, e.details?.field],
      ['VALIDATION_ERROR', field],
      `${tool}: ${field} refused by name`
    );
  }
});

test('5b. get_form_940 and get_w2_totals (core r104): previews from the same books, the 941s tied', async (t) => {
  const f = await read(ex.fyo, 'get_form_940', {
    year: 2026,
    asOf: '2026-05-01',
  });
  t.deepEqual(
    [f.preview, f.applies, f.year, f.runs.length > 0],
    [true, true, 2026, true],
    'get_form_940: a preview, with the runs'
  );
  t.ok(
    f.ties.some((x: Any) => x.tie === 'bases' && x.ok === false),
    'these runs have no futa_wages: the bases tie says so, by run'
  );
  const w = await read(ex.fyo, 'get_w2_totals', { year: 2026 });
  t.equal(w.preview, true, 'get_w2_totals: a preview');
  for (const k of ['box_1', 'box_2', 'box_3', 'box_5'])
    t.equal(
      w.ties.find((x: Any) => x.tie === k)?.ok,
      true,
      `${k} ties to the four 941s`
    );
  t.equal(w.employees, null, 'no W-2 per code: not chosen');
});

test('6. the views: owner reads each; the agent key is refused; no key 401', async (t) => {
  const asks: [string, Record<string, string>, string][] = [
    ['form-941', { year: '2026', quarter: '1', asOf: '2026-05-01' }, 'form941'],
    ['deposit-schedule', { year: '2026', quarter: '1' }, 'depositSchedule'],
    [
      'payroll-liabilities',
      { from: '2026-01-01', to: '2026-03-31' },
      'payrollLiabilities',
    ],
    // core r104.
    ['form-940', { year: '2026', asOf: '2026-05-01' }, 'form940'],
    ['w2-totals', { year: '2026' }, 'w2Totals'],
  ];
  for (const [route, query, key] of asks) {
    t.ok((VIEW_ROUTES as readonly string[]).includes(route), `${route} listed`);
    const owner = await view(ex.fyo, route, query);
    t.equal(owner.status, 200, `${route}: owner 200`);
    t.equal(
      owner.payload[key]?.preview,
      true,
      `${route}: { ${key} }, a preview`
    );
    const agent = await view(ex.fyo, route, query, AGENT);
    t.deepEqual(
      [agent.status, agent.payload.code],
      [403, 'FORBIDDEN'],
      `${route}: the agent key 403`
    );
    const none = await view(ex.fyo, route, query, null);
    t.equal(none.status, 401, `${route}: no key 401`);
  }
  const bad = await view(ex.fyo, 'form-941', { year: '2026', quarter: '7' });
  t.deepEqual(
    [bad.status, bad.payload.details?.field],
    [400, 'quarter'],
    'a wrong quarter: 400 on quarter'
  );
});

test("7. lead's condition: nothing per person in any of the five views", async (t) => {
  const asks: [string, Record<string, string>][] = [
    ['payroll-liabilities', { from: '2026-01-01', to: '2026-06-30' }],
    ['form-941', { year: '2026', quarter: '1', asOf: '2026-05-01' }],
    ['deposit-schedule', { year: '2026' }],
    // core r104: the W-3's totals only; each W-2 by code stays with the tool.
    ['form-940', { year: '2026' }],
    ['w2-totals', { year: '2026' }],
  ];
  for (const [route, query] of asks) {
    const r = await view(ex.fyo, route, query);
    const text = JSON.stringify(r.payload);
    t.equal(r.status, 200, `${route}: read`);
    t.notOk(
      text.includes('Jane') || text.includes('Example'),
      `${route}: no person's name from a memo, reference or party`
    );
    t.notOk(
      /"(employee|employees|party|userRemark|referenceNumber|memo|rows)"/.test(
        text
      ),
      `${route}: no per-employee or memo field`
    );
  }
  const l = (
    await view(ex.fyo, 'payroll-liabilities', {
      from: '2026-01-01',
      to: '2026-03-31',
    })
  ).payload.payrollLiabilities;
  const irs = l.agencies.find((a: Any) => a.form === '941');
  t.deepEqual(
    irs.deposits.map((d: Any) => Object.keys(d).sort()),
    [
      ['amount', 'date'],
      ['amount', 'date'],
    ],
    'deposits by date and amount only (under their agency): no voucher, no reference'
  );
});

test('8. the reads write nothing', async (t) => {
  const count = async () =>
    (
      (await ex.fyo.db.getAllRaw('AgentToolCall', {
        fields: ['name'],
      })) as unknown[]
    ).length;
  const before = await count();
  await read(ex.fyo, 'get_form_941', { year: 2026, quarter: 2 });
  await read(ex.fyo, 'get_deposit_schedule', { year: 2026 });
  await read(ex.fyo, 'get_payroll_liabilities', {
    from: '2026-01-01',
    to: '2026-12-31',
  });
  t.equal(
    await count(),
    before,
    'no tool-call rows: read tools are never logged'
  );
});

test('cleanup', async () => {
  for (const f of opened) await f.close();
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
});
