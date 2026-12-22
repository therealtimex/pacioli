/**
 * Task al1 (#255): an account for costs or income in advance that holds a
 * balance and has no schedule is named: in get_allocation_schedules (which
 * then doesn't say that the schedules tie) and in get_period_close_check,
 * where `ready` doesn't change. A new company sees nothing. Which accounts:
 * testAdvanceAccounts255.
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { getAllocationSchedulesTool } from '../tools/allocations';
import { allocationCompany } from './allocationCompany';
import { je, read } from './companyL241';
import { Any } from './fa3Company';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const M = 1000000;
let n = 0;
type Company = Awaited<ReturnType<typeof allocationCompany>>;
const inCompany = (
  title: string,
  run: (t: test.Test, c: Company, fyo: Fyo) => Promise<void>
) =>
  test(title, async (t) => {
    const fyo = getTestFyo({ postingGate: approvalsPostingGate });
    t.teardown(() => fyo.close());
    await run(t, await allocationCompany(fyo, `al1n${++n}`), fyo);
  });
const at = (c: Company, asOf: string) =>
  c.read('get_allocation_schedules', { asOf });
const close = (c: Company, toDate: string) =>
  c.read('get_period_close_check', {
    fromDate: `${toDate.slice(0, 7)}-01`,
    toDate,
  });
/** [account's code, kind, balance, reason] of each one named. */
const named = (v: Any) =>
  ((v.accountsWithoutSchedule ?? []) as Any[]).map((x) => [
    String(x.account).slice(0, 4).trim(),
    x.kind,
    Number(x.balance),
    x.reason,
  ]);
const paid = (c: Company, date: string, amount: number) =>
  c.je(date, [
    { account: '242', debit: String(amount * M) },
    { account: '1121-07', credit: String(amount * M) },
  ]);

inCompany('costs and income in advance with no schedule', async (t, c) => {
  const new_ = await at(c, '2026-02-28');
  t.deepEqual(
    [named(new_), new_.ties, new_.tiesNote],
    [[], true, undefined],
    'nothing in advance yet: nothing is named'
  );
  t.notOk(
    'balancesWithoutSchedule' in (await close(c, '2026-02-28')),
    'nor at month end'
  );
  await paid(c, '2026-03-05', 12);
  await c.je('2026-03-06', [
    { account: '1121-07', debit: '6000000' },
    { account: '3387', credit: '6000000' },
  ]);
  const v = await at(c, '2026-03-31');
  t.deepEqual(
    named(v),
    [
      ['242', 'Prepaid Expense', 12 * M, 'NO_SCHEDULE'],
      ['3387', 'Deferred Revenue', 6 * M, 'NO_SCHEDULE'],
    ],
    'both are named, each on its own side'
  );
  t.equal(v.ties, false, 'the check does not say that it ties');
  t.ok(/isn't an error/.test(v.tiesNote), `and says why: ${v.tiesNote}`);
  t.deepEqual([v.schedules, v.ledger], [[], []], 'there are no schedules');
  const [costs, income] = v.accountsWithoutSchedule as Any[];
  t.ok(
    costs.words.en.includes('has a balance of 12,000,000 and no schedule') &&
      costs.words.en.includes('ask your agent to set up a schedule') &&
      costs.words.vi.includes('số dư 12.000.000 nhưng chưa có lịch phân bổ') &&
      costs.words.pl.includes('saldo 12\u00a0000\u00a0000'),
    `costs: ${costs.words.en} / ${costs.words.vi} / ${costs.words.pl}`
  );
  t.ok(
    income.words.en.includes('for example on delivery') &&
      income.words.vi.includes('khi giao hàng'),
    `income has its own words: ${income.words.en}`
  );
  const m = await close(c, '2026-03-31');
  t.equal(m.balancesWithoutSchedule.count, 2, 'month end names both');
  t.deepEqual(
    m.balancesWithoutSchedule.accounts,
    v.accountsWithoutSchedule,
    'with the same words'
  );
  t.equal(m.ready, true, 'and is still ready: it is a reminder');
});

inCompany('an account a schedule uses is compared, not named', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  const v = await at(c, '2026-03-31');
  t.deepEqual([named(v), v.ties], [[], true], 'the bill is its schedule’s');
  await paid(c, '2026-03-20', 5);
  const w = await at(c, '2026-03-31');
  t.deepEqual(
    [named(w), w.ties, w.tiesNote],
    [[], false, undefined],
    'a second balance on it shows as a difference, as before'
  );
});

inCompany('two that start on one day are added up', async (t, c) => {
  await paid(c, '2026-03-05', 9);
  for (const [code, total] of [
    ['PB-O', '4000000'],
    ['PB-P', '5000000'],
  ])
    await c.write('create_allocation_schedule', {
      code,
      kind: 'Prepaid Expense',
      balanceAccount: '242',
      targetAccount: '6422',
      openingDate: '2026-04-30',
      total,
      months: 10,
    });
  const [x] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
  t.deepEqual([x.reason, x.schedules], ['STARTS_LATER', ['PB-O', 'PB-P']]);
});

inCompany('set up as the description says: no month is lost', async (t, c) => {
  const bill = await paid(c, '2026-04-05', 12);
  t.deepEqual(named(await at(c, '2026-04-30')).length, 1, 'it is named');
  await c.write('create_allocation_schedule', {
    code: 'PB-S',
    kind: 'Prepaid Expense',
    sourceType: 'JournalEntry',
    sourceName: bill,
    balanceAccount: '242',
    targetAccount: '6422',
    months: 12,
  });
  const april = await c.allocate('2026-04');
  t.deepEqual(
    (april.lines as Any[]).map((l) => [l.schedule, Number(l.amount)]),
    [['PB-S', M]],
    'its first month is drafted'
  );
  const says = getAllocationSchedulesTool.description;
  t.ok(
    says.includes('ask whether part of it has been spread already') &&
      says.includes('that put it there as the source'),
    'and the agent is told to give the source'
  );
});

inCompany('a schedule that starts from the balance later', async (t, c) => {
  await paid(c, '2026-03-05', 10);
  await c.write('create_allocation_schedule', {
    code: 'PB-O',
    kind: 'Prepaid Expense',
    balanceAccount: '242',
    targetAccount: '6422',
    openingDate: '2026-04-30',
    total: '10000000',
    months: 10,
  });
  const [x] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
  t.deepEqual(
    [x.reason, x.schedules, x.openingDate],
    ['STARTS_LATER', ['PB-O'], '2026-04-30'],
    'before its opening: it names the schedule'
  );
  t.ok(
    x.words.en.includes('there is nothing to do') &&
      x.words.vi.includes('30/04/2026'),
    x.words.en
  );
  t.notOk(
    'balancesWithoutSchedule' in (await close(c, '2026-03-31')),
    'month end does not remind of it: there is nothing to do'
  );
  t.deepEqual(named(await at(c, '2026-04-30')), [], 'from then on, nothing');
  await paid(c, '2026-03-10', 1);
  t.deepEqual(
    named(await at(c, '2026-03-31')),
    [['242', 'Prepaid Expense', 11 * M, 'LATER_OTHER_AMOUNT']],
    'another amount than it starts from'
  );
});

inCompany(
  'March closed late: months by hand, then an opening',
  async (t, c) => {
    await paid(c, '2026-01-05', 12);
    for (const date of ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
      await c.je(date, [
        { account: '6422', debit: '1000000' },
        { account: '242', credit: '1000000' },
      ]);
    const open = (code: string, openingDate: string, total: string) =>
      c.write('create_allocation_schedule', {
        code,
        kind: 'Prepaid Expense',
        balanceAccount: '242',
        targetAccount: '6422',
        openingDate,
        total,
        months: 5,
      });
    await open('PB-O', '2026-04-30', '5000000');
    const [x] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
    t.deepEqual(
      [Number(x.balance), x.reason, x.schedules, x.openingDate],
      [9 * M, 'LATER_OTHER_AMOUNT', ['PB-O'], '2026-04-30'],
      'the later schedule is named, though the amount differs'
    );
    t.ok(
      x.words.en.includes('starts later: PB-O (2026-04-30, 5,000,000)') &&
        x.words.vi.includes('PB-O (30/04/2026, 5.000.000)') &&
        x.words.pl.includes('PB-O (30.04.2026, 5\u00a0000\u00a0000)'),
      `${x.words.en} / ${x.words.vi} / ${x.words.pl}`
    );
    t.ok(
      x.words.en.includes("Don't set up another schedule") &&
        !x.words.en.includes('ask your agent to set up'),
      'and a second schedule is not asked for'
    );
    t.notOk(
      'balancesWithoutSchedule' in (await close(c, '2026-03-31')),
      'month end, which says "no schedule", leaves it out'
    );
    await open('PB-P', '2026-05-31', '3000000');
    const [y] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
    t.deepEqual(
      y.schedules,
      ['PB-O', 'PB-P'],
      'every later one, not the first'
    );
    t.ok(
      y.words.en.includes(
        'schedules that start later: PB-O (2026-04-30, 5,000,000), PB-P (2026-05-31, 3,000,000)'
      ),
      y.words.en
    );
  }
);

inCompany('the wrong side comes before a later schedule', async (t, c) => {
  await c.je('2026-03-31', [
    { account: '6422', debit: '500000' },
    { account: '242', credit: '500000' },
  ]);
  await paid(c, '2026-04-10', 12);
  await c.write('create_allocation_schedule', {
    code: 'PB-O',
    kind: 'Prepaid Expense',
    balanceAccount: '242',
    targetAccount: '6422',
    openingDate: '2026-04-30',
    total: '11500000',
    months: 10,
  });
  const [x] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
  t.deepEqual(
    [x.reason, x.schedules, x.openingDate],
    ['WRONG_SIDE', [], null],
    'its entries need checking, whatever starts later'
  );
  const m = await close(c, '2026-03-31');
  t.deepEqual(
    (m.balancesWithoutSchedule?.accounts as Any[])?.map((a) => a.reason),
    ['WRONG_SIDE'],
    'and month end names it'
  );
});

inCompany('the note when one is on the wrong side', async (t, c) => {
  await c.je('2026-03-06', [
    { account: '3387', debit: '500000' },
    { account: '1121-07', credit: '500000' },
  ]);
  const v = await at(c, '2026-03-31');
  t.ok(
    v.tiesNote.includes('WRONG_SIDE needs its entries checked') &&
      !v.tiesNote.includes("That isn't an error"),
    v.tiesNote
  );
});

inCompany(
  'a later schedule on an account not known by its code',
  async (t, c) => {
    await c.je('2026-03-05', [
      { account: '1386', debit: '6000000' },
      { account: '1121-07', credit: '6000000' },
    ]);
    t.deepEqual(named(await at(c, '2026-03-31')), [], '1386 alone: not known');
    await c.write('create_allocation_schedule', {
      code: 'PB-K',
      kind: 'Prepaid Expense',
      balanceAccount: '1386',
      targetAccount: '6422',
      openingDate: '2026-04-30',
      total: '6000000',
      months: 6,
    });
    t.deepEqual(
      named(await at(c, '2026-03-31')),
      [['1386', 'Prepaid Expense', 6 * M, 'STARTS_LATER']],
      'known from the schedule that starts from it'
    );
  }
);

inCompany('a later schedule whose source is cancelled', async (t, c) => {
  const source = await paid(c, '2026-01-05', 12);
  await c.write('create_allocation_schedule', {
    code: 'PB-1',
    kind: 'Prepaid Expense',
    sourceType: 'JournalEntry',
    sourceName: source,
    openingDate: '2026-02-28',
    total: '12000000',
    balanceAccount: '242',
    targetAccount: '6422',
    months: 12,
  });
  t.equal(
    ((await at(c, '2026-01-31')).accountsWithoutSchedule as Any[])[0].reason,
    'STARTS_LATER',
    'while its source stands, it explains the balance'
  );
  await c.cancel(source);
  await paid(c, '2026-01-10', 12);
  t.deepEqual(
    named(await at(c, '2026-01-31')),
    [['242', 'Prepaid Expense', 12 * M, 'NO_SCHEDULE']],
    'cancelled, it explains nothing: the new amount has no schedule'
  );
});

inCompany('a difference and an account with no schedule', async (t, c) => {
  await c.schedule('PB-1', '12000000', 12);
  await c.je('2026-03-06', [
    { account: '1121-07', debit: '6000000' },
    { account: '3387', credit: '6000000' },
  ]);
  const v = await at(c, '2026-03-31');
  t.deepEqual(
    [named(v).length, v.ties, typeof v.tiesNote],
    [1, false, 'string'],
    'the schedules agree, and the note says so'
  );
  await paid(c, '2026-03-20', 5);
  const w = await at(c, '2026-03-31');
  t.deepEqual(
    [named(w).length, w.ties, w.tiesNote],
    [1, false, undefined],
    'then they do not, and no note says that they do'
  );
});

inCompany('a balance on the wrong side; put right', async (t, c) => {
  await c.je('2026-03-31', [
    { account: '6422', debit: '500000' },
    { account: '242', credit: '500000' },
  ]);
  const [x] = (await at(c, '2026-03-31')).accountsWithoutSchedule as Any[];
  t.deepEqual(
    [x.reason, Number(x.balance)],
    ['WRONG_SIDE', -500000],
    'it is named as such'
  );
  t.ok(
    x.words.en.includes('credit balance of 500,000') &&
      x.words.vi.includes('bên Có 500.000'),
    `without a minus: ${x.words.en}`
  );
  await paid(c, '2026-03-31', 0.5);
  t.deepEqual(named(await at(c, '2026-03-31')), [], 'at 0 it is gone');
});

inCompany(
  '242 by its code: files from before, and another chart',
  async (t, c, fyo) => {
    await paid(c, '2026-03-05', 12);
    const settings = fyo.singles.AccountingSettings as Any;
    t.ok(
      String(settings.chartOfAccounts).endsWith('TT133'),
      `the chart is stored since 2026-12-19: ${settings.chartOfAccounts}`
    );
    for (const [chart, expected, what] of [
      ['', ['242'], 'none stored, as in a company set up before: found'],
      ['Vietnam - Hệ thống tài khoản TT99', ['242'], 'Circular 99: found'],
      ['Another chart', [], 'a chart where 242 may be something else: not'],
    ] as [string, string[], string][]) {
      await settings.setAndSync('chartOfAccounts', chart);
      t.deepEqual(
        named(await at(c, '2026-03-31')).map((x) => x[0]),
        expected,
        what
      );
    }
  }
);

async function company(country: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Advance Co',
    bankName: 'Sample Bank 255',
    country,
    fiscalYearStart: country === 'India' ? '2026-04-01' : '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

for (const country of [
  'United States',
  'Germany',
  'India',
  'France',
  'Singapore',
])
  test(`a new company, ${country}`, async (t) => {
    const fyo = await company(country);
    t.teardown(() => fyo.close());
    const v = await read(fyo, 'get_allocation_schedules', {
      asOf: '2026-06-30',
    });
    t.deepEqual(
      [v.accountsWithoutSchedule, v.ties],
      [undefined, true],
      'nothing is named'
    );
  });

test('an account a company adds itself, in the United States', async (t) => {
  const fyo = await company('United States');
  t.teardown(() => fyo.close());
  for (const [name, parentAccount, rootType] of [
    ['Prepaid insurance', 'Current Assets', 'Asset'],
    ['Prepaid tax', 'Current Assets', 'Asset'],
  ])
    await fyo.doc
      .getNewDoc('Account', { name, parentAccount, rootType, isGroup: false })
      .sync();
  await je(fyo, '2026-03-05', [
    ['Prepaid insurance', '1200', '0'],
    ['Sample Bank 255', '0', '1200'],
  ]);
  await je(fyo, '2026-03-06', [
    ['Prepaid tax', '300', '0'],
    ['Sample Bank 255', '0', '300'],
  ]);
  const v = await read(fyo, 'get_allocation_schedules', { asOf: '2026-03-31' });
  t.deepEqual(
    (v.accountsWithoutSchedule as Any[]).map((x) => [x.account, x.reason]),
    [['Prepaid insurance', 'NO_SCHEDULE']],
    'by its name; tax is not spread'
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
