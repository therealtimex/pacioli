/** #128 piece 3: synthetic USD books, VND payroll/form, USD draft and tie. */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { calculateVnPayroll } from '../payroll/vnPayroll';
import { vndToBooks } from '../payroll/vndPosting';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo, accountName } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-usd-payroll-128-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const vnd = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
setupVnTestFyo(vnd, `${__filename}-vnd.spec.ts`, { fiscalYear: 2026 });
let seq = 0;
const read = async (
  tool: string,
  input: Record<string, unknown>,
  books = fyo
) => (await invokeAgentTool(books, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `usd-payroll-${++seq}`,
    agentId: 'sample-agent',
    reason: 'Synthetic payroll conversion',
    ...input,
  });
async function refused(
  tool: string,
  input: Record<string, unknown>,
  writing = false,
  key?: string
) {
  try {
    await (writing ? write(tool, input, key) : read(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected refusal`);
}
const A = {
  period: '2026-07',
  payrollDate: '2026-07-31',
  region: 'I',
  employees: [{ code: 'NV001', grossPay: '40000000', dependants: 0 }],
};
const B = {
  period: '2026-07',
  payrollDate: '2026-08-03',
  region: 'I',
  employees: [
    {
      code: 'NN002',
      grossPay: '30000000',
      insuranceSalary: '0',
      dependants: 0,
      resident: false,
    },
  ],
};
const names: string[] = [];
let firstArgs: Record<string, unknown>;
let firstResult: Any;
const count = async (schema: string) =>
  ((await fyo.db.getAllRaw(schema, { fields: ['name'] })) as Any[]).length;
async function post(entries: string[]) {
  const request = await write('request_batch_approval', {
    documents: entries.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    request.batch.id,
    {
      decision: 'approve',
      approverId: 'sample-owner',
      approverKind: 'human',
      reason: 'Reviewed sample USD entries',
    },
    TOKEN
  );
  const submitted = await write('submit_batch', { batchId: request.batch.id });
  if (submitted.posted !== entries.length)
    throw new Error(JSON.stringify(submitted));
}
async function rows(name: string, ledger = false): Promise<Any[]> {
  return (await fyo.db.getAllRaw(
    ledger ? 'AccountingLedgerEntry' : 'JournalEntryAccount',
    {
      fields: ['account', 'debit', 'credit'],
      filters: ledger
        ? {
            referenceType: 'JournalEntry',
            referenceName: name,
            reverted: false,
          }
        : { parent: name },
    }
  )) as Any[];
}
const runs = () => [
  { ...A, journalEntry: names[0] },
  { ...B, journalEntry: names[1] },
];

test('VND payroll conversion rounds exact half cents away from zero', (t) => {
  for (const [vndAmount, usdAmount] of [
    ['125', '0.01'],
    ['-125', '-0.01'],
    ['124', '0'],
    ['-124', '0'],
    ['375', '0.02'],
  ]) {
    t.equal(
      vndToBooks(parseUnits(vndAmount)!, '25000', 2),
      parseUnits(usdAmount),
      `${vndAmount} VND gives ${usdAmount} USD`
    );
  }
  t.end();
});

test('USD payroll calculation remains exactly the VND calculation', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const calculated = calculateVnPayroll(A as Any);
  if (!calculated.ok) throw new Error(JSON.stringify(calculated.issues));
  t.deepEqual(await read('calculate_vn_payroll', A), calculated.run);
  t.deepEqual(await read('calculate_vn_payroll', A, vnd), calculated.run);
  // Law 109/2025 brackets (issue 223): 500,000 + 10,300,000 × 10%.
  t.equal(calculated.run.totals.pit, '1530000');
});

test('a foreign-books payroll draft needs its rate and source, with no draft or rate saved on refusal', async (t) => {
  const before = [await count('JournalEntry'), await count('VndRate')];
  const args = { ...A, expenseAccount: '6421' };
  for (const extra of [
    {},
    { vndRate: '0', vndRateSource: 'Sample bank' },
    { vndRate: '25432.5' },
    { vndRate: '25432.5', vndRateSource: '   ' },
  ]) {
    const error = await refused(
      'create_draft_vn_payroll_entry',
      { ...args, ...extra },
      true
    );
    t.equal(error.code, 'VALIDATION_ERROR', error.message);
  }
  t.deepEqual([await count('JournalEntry'), await count('VndRate')], before);
});

test('USD payroll drafts use each document rate and a disclosed rounding line; approval remains required', async (t) => {
  firstArgs = {
    ...A,
    expenseAccount: '6421',
    vndRate: '25432.5',
    vndRateSource: 'Sample bank buying rate, July',
  };
  firstResult = await write(
    'create_draft_vn_payroll_entry',
    firstArgs,
    'usd-payroll-a'
  );
  const second = await write('create_draft_vn_payroll_entry', {
    ...B,
    expenseAccount: '6421',
    vndRate: '25000',
    vndRateSource: 'Sample bank buying rate, August',
  });
  names.push(firstResult.journalEntry.name, second.journalEntry.name);
  const pit = await accountName('3335');
  const rounding = String(fyo.singles.AccountingSettings?.roundOffAccount);
  const lines = await rows(names[0]);
  t.equal(
    lines.reduce(
      (n, r) => n + (parseUnits(r.debit) ?? 0n) - (parseUnits(r.credit) ?? 0n),
      0n
    ),
    0n,
    'draft balances in USD cents'
  );
  t.equal(
    Number(lines.find((r) => r.account === pit)?.credit),
    60.16,
    '1,530,000 VND / 25,432.5, rounded to USD cents'
  );
  t.equal(
    Number(lines.find((r) => r.account === rounding)?.debit),
    0.01,
    'one cent balance goes to the configured rounding account'
  );
  t.equal(firstResult.roundingAdjustment.amount, '0.01');
  t.equal(firstResult.roundingAdjustment.currency, 'USD');
  t.equal(firstResult.run.currency, 'VND');
  const rates = await read('get_vnd_rates', {
    documents: names.map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
    })),
  });
  t.deepEqual(
    rates.documents.map((d: Any) => d.rate),
    ['25432.5', '25000']
  );
  t.equal(rates.missing.length, 0);
  const denied = await refused(
    'submit_document',
    { schemaName: 'JournalEntry', name: names[0] },
    true
  );
  t.equal(denied.code, 'APPROVAL_REQUIRED');
  t.equal((await rows(names[0], true)).length, 0);
  await post(names);
  t.ok((await rows(names[0], true)).length > 0);
});

test('a payroll replay does not duplicate the draft or overwrite its rate history', async (t) => {
  const before = [await count('JournalEntry'), await count('VndRate')];
  const again = await write(
    'create_draft_vn_payroll_entry',
    firstArgs,
    'usd-payroll-a'
  );
  t.deepEqual(again, firstResult);
  t.deepEqual([await count('JournalEntry'), await count('VndRate')], before);
});

test('a failed companion rate save rolls back the draft and its lines, then retries once', async (t) => {
  const before = [
    await count('JournalEntry'),
    await count('JournalEntryAccount'),
    await count('VndRate'),
  ];
  const insert = fyo.db.insert;
  fyo.db.insert = async function (
    this: typeof fyo.db,
    ...args: Parameters<typeof insert>
  ) {
    if (String(args[0]) === 'VndRate')
      throw new Error('synthetic rate save failure');
    return insert.apply(this, args);
  } as typeof insert;
  try {
    const error = await refused(
      'create_draft_vn_payroll_entry',
      {
        ...A,
        expenseAccount: '6421',
        vndRate: '25000',
        vndRateSource: 'Sample atomic rate',
      },
      true,
      'usd-payroll-atomic'
    );
    t.match(error.message, /synthetic rate save failure/);
  } finally {
    fyo.db.insert = insert;
  }
  t.deepEqual(
    [
      await count('JournalEntry'),
      await count('JournalEntryAccount'),
      await count('VndRate'),
    ],
    before,
    'no orphan draft, lines or rate'
  );
  const args = {
    ...A,
    expenseAccount: '6421',
    vndRate: '25000',
    vndRateSource: 'Sample atomic rate',
  };
  const retry = await write(
    'create_draft_vn_payroll_entry',
    args,
    'usd-payroll-atomic'
  );
  t.ok(retry.journalEntry.name, 'retry succeeds after rollback');
  t.deepEqual(
    [await count('JournalEntry'), await count('VndRate')],
    [before[0] + 1, before[2] + 1]
  );
  t.deepEqual(
    await write('create_draft_vn_payroll_entry', args, 'usd-payroll-atomic'),
    retry,
    'completed retry replays exactly'
  );
});

test('quarter and annual PIT forms stay VND, while two July runs reconcile in USD at their own entry rates', async (t) => {
  const quarter = await read('get_pit_return', {
    period: '2026-Q3',
    runs: runs(),
  });
  const annual = await read('get_pit_finalisation', {
    year: 2026,
    runs: runs(),
    filedQuarters: [{ quarter: '2026-Q3', taxWithheld: '7530000' }],
  });
  const vndQuarter = await read(
    'get_pit_return',
    { period: '2026-Q3', runs: [A, B] },
    vnd
  );
  const vndAnnual = await read(
    'get_pit_finalisation',
    {
      year: 2026,
      runs: [A, B],
      filedQuarters: [{ quarter: '2026-Q3', taxWithheld: '7530000' }],
    },
    vnd
  );
  t.deepEqual(
    quarter.indicators,
    vndQuarter.indicators,
    'quarter figures unchanged in VND'
  );
  t.deepEqual(
    annual.indicators,
    vndAnnual.indicators,
    'annual figures unchanged in VND'
  );
  t.deepEqual(annual.annex, vndAnnual.annex, 'annual annex still in VND');
  t.equal(
    quarter.indicators.find((i: Any) => i.id === '42').value,
    '7530000.00'
  );
  for (const answer of [quarter, annual]) {
    t.equal(answer.currency, 'VND');
    t.equal(answer.ledger.currency, 'USD');
    t.equal(answer.ledger.withheld, '300.16');
    t.equal(answer.ledger.ties, true);
    // Issue 446: one was paid in July, the other on 3 August.
    t.deepEqual(
      answer.ledger.months
        .filter((m: Any) => m.fromRuns !== '0.00')
        .map((m: Any) => [m.month, m.fromRuns, m.ledger]),
      [
        ['2026-07', '60.16', '60.16'],
        ['2026-08', '240.00', '240.00'],
      ]
    );
    t.deepEqual(answer.ledger.latePostings, []);
    t.equal(answer.ledger.rateSources.length, 2);
  }
  t.notOk('currency' in vndQuarter.ledger, 'VND books keep their answer shape');
  t.notOk('rateSources' in vndQuarter.ledger);
});

test('PIT references must exist, be unique and belong to the payroll period; zero tax needs no reference', async (t) => {
  for (const inputRuns of [
    [A],
    [{ ...A, journalEntry: 'JV-NOT-THERE' }],
    [
      { ...A, journalEntry: names[0] },
      { ...B, journalEntry: names[0] },
    ],
    [{ ...A, period: '2026-09', payrollDate: '2026-09-30', journalEntry: names[0] }],
  ]) {
    const error = await refused('get_pit_return', {
      period: '2026-Q3',
      runs: inputRuns,
    });
    t.equal(error.code, 'VALIDATION_ERROR', error.message);
  }
  const answer = await read('get_pit_return', {
    period: '2026-Q4',
    runs: [
      {
        period: '2026-10',
        payrollDate: '2026-10-31',
        region: 'I',
        employees: [{ code: 'NV003', grossPay: '10000000', dependants: 0 }],
      },
    ],
  });
  t.equal(
    answer.ledger.ties,
    true,
    'October zero matches an empty October ledger'
  );
});

test('a PIT rate reference must record withholding, not just share the payroll month', async (t) => {
  const draft = await write('create_draft_journal_entry', {
    date: '2026-09-30',
    lines: [
      { account: '6421', debit: '100' },
      { account: '3341', credit: '100' },
    ],
  });
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: draft.name,
        rate: '25000',
        source: 'Sample unrelated voucher rate',
      },
    ],
  });
  const error = await refused('get_pit_return', {
    period: '2026-Q3',
    runs: [{ ...A, period: '2026-09', payrollDate: '2026-09-30', journalEntry: draft.name }],
  });
  t.equal(error.code, 'VALIDATION_ERROR');
  t.match(error.message, /has no tax withheld/);
});

test('one missing-rate refusal collects all supplied payroll entries, even drafts', async (t) => {
  const missing: string[] = [];
  for (let i = 0; i < 2; i++) {
    const draft = await write('create_draft_journal_entry', {
      date: '2026-09-30',
      referenceNumber: `SAMPLE-PAY-${i}`,
      lines: [
        { account: '3341', debit: '1' },
        { account: '3335', credit: '1' },
      ],
    });
    missing.push(draft.name);
  }
  const inputRuns = missing.map((journalEntry, i) => ({
    ...A,
    period: '2026-09',
    payrollDate: '2026-09-30',
    journalEntry,
    employees: [{ ...A.employees[0], code: `NV00${i + 4}` }],
  }));
  for (const [tool, args] of [
    ['get_pit_return', { period: '2026-Q3' }],
    ['get_pit_finalisation', { year: 2026 }],
  ] as const) {
    const error = await refused(tool, { ...args, runs: inputRuns });
    t.equal(error.code, 'VALIDATION_ERROR');
    t.equal(error.details?.reason, 'VND_RATE_MISSING');
    t.deepEqual(
      (error.details?.documents as Any[]).map((d) => d.referenceName),
      missing
    );
  }
  await write('set_vnd_rates', {
    rates: missing.map((referenceName) => ({
      referenceType: 'JournalEntry',
      referenceName,
      rate: '25000',
      source: 'Sample September bank rate',
    })),
  });
  const answer = await read('get_pit_return', {
    period: '2026-Q3',
    runs: inputRuns,
  });
  t.equal(
    answer.ledger.ties,
    false,
    'unposted payroll documents are a ledger difference, not a partial return'
  );
  t.equal(answer.currency, 'VND');
  t.deepEqual(answer.issues.find((i: Any) => i.code === 'PIT_PAYROLL_DRAFT')?.entries, missing, 'drafts are named with approval/posting as their way into the ledger');
});

test('a changed document rate is named and correctly breaks the USD tie without changing a posting', async (t) => {
  const before = await rows(names[0], true);
  await write('set_vnd_rates', {
    rates: [
      {
        referenceType: 'JournalEntry',
        referenceName: names[0],
        rate: '26000',
        source: 'Sample corrected bank rate',
      },
    ],
  });
  const answer = await read('get_pit_return', {
    period: '2026-Q3',
    runs: runs(),
  });
  t.equal(answer.ledger.ties, false);
  // 1,530,000 / 26,000 = 58.85, + 6,000,000 / 25,000 = 240.00.
  t.equal(answer.ledger.declared42, '298.85');
  t.equal(answer.ledger.withheld, '300.16');
  t.equal(
    answer.indicators.find((i: Any) => i.id === '42').value,
    '7530000.00'
  );
  const changed = answer.ledger.rateSources.find(
    (d: Any) => d.referenceName === names[0]
  );
  t.equal(changed.history.length, 2);
  t.equal(changed.source, 'Sample corrected bank rate');
  t.deepEqual(await rows(names[0], true), before);
});

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
closeTestFyo(vnd, `${__filename}-vnd.spec.ts`);
