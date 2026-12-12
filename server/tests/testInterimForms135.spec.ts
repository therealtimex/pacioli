/**
 * core2 r135 (#110, the lead's core2-task r135): Circular 99's interim
 * statements, the full set (B01a-DN, B02a-DN, B03a-DN), on the form engine
 * (plan: team/core-dev-2/plan-110-interim.md).
 *
 * Companies (millions; synthetic, rule 9):
 * - A, tt99, calendar year. Books start 2025-01-01 (Opening Entry: cash
 *   100, capital 100). 2025: sales 10 (Q1), 20 (Q2), cost 4 (Q3), sales 30
 *   (Q4); closed on 2025-12-31 through 911 into 4212 (56), carried to 4211
 *   on 2026-01-01. 2026: sale 7 and cost 2 (Q1), sale 11 and expense 3
 *   (Q2), sale 13 (Q3), sale 17 (Q4).
 * - B, tt99: the books start on 2026-05-01 with an Opening Entry (cash
 *   150, capital 100, 4212 20 closed before Pacioli, and the year's
 *   revenue 80 and cost 50 to that day, unclosed), then a sale of 9 on
 *   05-20.
 * - C, tt99, fiscal year 2026-04-01..2027-03-31: its quarters count from
 *   April.
 * - D, Circular 133: not offered the interim statements.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';
import { parseCalendarDate } from 'utils/dates';
import {
  INTERIM_READINGS,
  VN_B01A_DN,
  VN_B02A_DN,
  VN_B03A_DN,
} from 'regional/forms/vnTT99Interim';
import { VN_B01_DN, VN_B02_DN, VN_B03_DN } from 'regional/forms/vnTT99';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty CP Mẫu Giữa Niên Độ',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
    organizationType: 'tt99',
    ...input,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const M = (n: number) => `${(n * 1000000).toFixed(2)}`;

async function journal(
  fyo: Fyo,
  date: string,
  lines: [string, number][],
  entryType = 'Journal Entry'
) {
  const accounts = [];
  for (const [code, v] of lines) {
    const row = await getAccountByCode(fyo, code);
    if (!row) throw new Error(`no account ${code}`);
    accounts.push({
      account: row.name,
      debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
    });
  }
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${entryType} ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
}
const sale = (fyo: Fyo, date: string, v: number) =>
  journal(fyo, date, [
    ['1111', v],
    ['5111', -v],
  ]);
const spend = (fyo: Fyo, date: string, code: string, v: number) =>
  journal(fyo, date, [
    [code, v],
    ['1111', -v],
  ]);

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const refused = async (
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
) => {
  try {
    await invokeAgentTool(fyo, tool, input);
    return null;
  } catch (e) {
    const x = e as Any;
    return [x.code, x.details?.reason ?? x.details?.field];
  }
};
const thrown = async (
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => {
  try {
    await invokeAgentTool(fyo, tool, input);
    return null;
  } catch (e) {
    return e;
  }
};
const amount = (out: Any, code: string, column: string) =>
  out.lines.find((l: Any) => l.code === code)?.amounts[column];
const labels = (out: Any) =>
  out.columns.map((c: Any) => [c.key, c.label.local, c.label.en]);
const spans = (out: Any) =>
  out.columns.map((c: Any) =>
    c.date ? [c.key, c.date] : [c.key, c.fromDate, c.toDate]
  );

const Q = {
  Q1: { fromDate: '2026-01-01', toDate: '2026-03-31' },
  Q2: { fromDate: '2026-04-01', toDate: '2026-06-30' },
  Q3: { fromDate: '2026-07-01', toDate: '2026-09-30' },
  Q4: { fromDate: '2026-10-01', toDate: '2026-12-31' },
  H1: { fromDate: '2026-01-01', toDate: '2026-06-30' },
};
const IDS = ['VN-B01a-DN', 'VN-B02a-DN', 'VN-B03a-DN'];

let A: Fyo;
let B: Fyo;
let C: Fyo;
let D: Fyo;
let E: Fyo;

test('setup: A, B, C (tt99) and D (Circular 133)', async (t) => {
  A = await company({});
  await journal(
    A,
    '2025-01-01',
    [
      ['1111', 100],
      ['41111', -100],
    ],
    'Opening Entry'
  );
  await sale(A, '2025-02-10', 10);
  await sale(A, '2025-05-10', 20);
  await spend(A, '2025-08-15', '632', 4);
  await sale(A, '2025-11-20', 30);
  // The 2025 close, through 911, and the carry to 4211 on day one.
  await journal(A, '2025-12-31', [
    ['5111', 60],
    ['911', -60],
  ]);
  await journal(A, '2025-12-31', [
    ['911', 4],
    ['632', -4],
  ]);
  await journal(A, '2025-12-31', [
    ['911', 56],
    ['4212', -56],
  ]);
  await journal(A, '2026-01-01', [
    ['4212', 56],
    ['4211', -56],
  ]);
  await sale(A, '2026-02-10', 7);
  await spend(A, '2026-03-05', '632', 2);
  await sale(A, '2026-05-10', 11);
  await spend(A, '2026-06-20', '6421', 3);
  await sale(A, '2026-08-15', 13);
  await sale(A, '2026-11-20', 17);

  B = await company({
    companyName: 'Công ty CP Mẫu Bắt Đầu Tháng Năm',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await journal(
    B,
    '2026-05-01',
    [
      ['1111', 150],
      ['41111', -100],
      ['4212', -20],
      // The year's income and expense to 05-01, brought in unclosed.
      ['5111', -80],
      ['632', 50],
    ],
    'Opening Entry'
  );
  await sale(B, '2026-05-20', 9);

  C = await company({
    companyName: 'Công ty CP Mẫu Năm Tài Chính Tháng Tư',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
  });
  // v121 (#121, the review's table): B's books, with the year's income
  // and expense to the books' start split by quarter. Synthetic split, an
  // explicit assumption: 60 of sales and 40 of cost in Q1, 20 and 10 in
  // April; the 20 on 4212 closed before Q2. Q1's totals are the Opening
  // Entry that starts the books on Q2's first day; April's a later
  // Opening Entry (a movement of Q2, lead r112).
  E = await company({
    companyName: 'Công ty CP Mẫu Số Liệu Theo Quý',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await journal(
    E,
    '2026-04-01',
    [
      ['1111', 140],
      ['41111', -100],
      ['4212', -20],
      ['5111', -60],
      ['632', 40],
    ],
    'Opening Entry'
  );
  await journal(
    E,
    '2026-05-01',
    [
      ['1111', 10],
      ['5111', -20],
      ['632', 10],
    ],
    'Opening Entry'
  );
  await sale(E, '2026-05-20', 9);

  D = await company({
    companyName: 'Công ty TNHH Mẫu Thông Tư 133',
    organizationType: undefined,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  t.pass('companies set up');
});

test('r135: list_statutory_forms offers the interim statements to a tt99 company for a quarter or the first half only', async (t) => {
  const pick = (out: Any) =>
    IDS.map((id) => {
      const f = out.forms.find((x: Any) => x.id === id);
      return [id, f.applies, f.interim, f.forPeriod ?? null];
    });
  const year = await read(A, 'list_statutory_forms', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [
      pick(await read(A, 'list_statutory_forms', Q.Q2)),
      pick(await read(A, 'list_statutory_forms', Q.Q4)),
      pick(await read(A, 'list_statutory_forms', Q.H1)),
      pick(year),
      pick(
        await read(A, 'list_statutory_forms', {
          fromDate: '2026-04-01',
          toDate: '2026-09-30',
        })
      ),
    ],
    [
      IDS.map((id) => [id, true, true, true]),
      IDS.map((id) => [id, true, true, true]),
      IDS.map((id) => [id, true, true, true]),
      IDS.map((id) => [id, false, true, false]),
      IDS.map((id) => [id, false, true, false]),
    ],
    'A: Q2, Q4 and the first half: offered; the year, and Q2–Q3: not (forPeriod false)'
  );
  t.deepEqual(
    year.forms
      .find((x: Any) => x.id === 'VN-B02a-DN')
      .periods.map((p: Any) => [p.key, p.name.local, p.fromDate, p.toDate]),
    [
      ['Q1', 'Quý I', '2026-01-01', '2026-03-31'],
      ['Q2', 'Quý II', '2026-04-01', '2026-06-30'],
      ['Q3', 'Quý III', '2026-07-01', '2026-09-30'],
      ['Q4', 'Quý IV', '2026-10-01', '2026-12-31'],
      ['H1', '6 tháng đầu năm', '2026-01-01', '2026-06-30'],
    ],
    'the fiscal year’s periods, said with each form'
  );
  const c = await read(C, 'list_statutory_forms', {
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(
    [
      c.forms.find((x: Any) => x.id === 'VN-B01a-DN').applies,
      c.forms
        .find((x: Any) => x.id === 'VN-B01a-DN')
        .periods.map((p: Any) => [p.key, p.fromDate, p.toDate]),
    ],
    [
      true,
      [
        ['Q1', '2026-04-01', '2026-06-30'],
        ['Q2', '2026-07-01', '2026-09-30'],
        ['Q3', '2026-10-01', '2026-12-31'],
        ['Q4', '2027-01-01', '2027-03-31'],
        ['H1', '2026-04-01', '2026-09-30'],
      ],
    ],
    'C, a fiscal year from April: its quarters count from April'
  );
  t.deepEqual(
    pick(await read(D, 'list_statutory_forms', Q.Q2)),
    IDS.map((id) => [id, false, true, true]),
    'D, Circular 133: not offered, even for a quarter'
  );
  t.deepEqual(
    (await read(A, 'list_statutory_forms', {})).forms
      .filter((x: Any) => IDS.includes(x.id))
      .map((x: Any) => [x.id, x.applies, 'periods' in x, 'forPeriod' in x]),
    IDS.map((id) => [id, true, false, false]),
    'no period asked: by type alone, as before'
  );
  t.end();
});

test('r135: the reads are refused for any other period, for asOf, and for another type', async (t) => {
  t.deepEqual(
    [
      await refused(A, 'get_statutory_form', {
        form: 'VN-B02a-DN',
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      }),
      await refused(A, 'get_statutory_form', {
        form: 'VN-B01a-DN',
        fromDate: '2026-02-01',
        toDate: '2026-04-30',
      }),
      await refused(A, 'get_statutory_form', {
        form: 'VN-B01a-DN',
        asOf: '2026-06-30',
      }),
      await refused(A, 'print_statutory_form', {
        form: 'VN-B03a-DN',
        fromDate: '2026-04-01',
        toDate: '2026-09-30',
      }),
      await refused(D, 'get_statutory_form', {
        form: 'VN-B02a-DN',
        ...Q.Q2,
      }),
    ],
    [
      ['BUSINESS_RULE_VIOLATION', 'NOT_AN_INTERIM_PERIOD'],
      ['BUSINESS_RULE_VIOLATION', 'NOT_AN_INTERIM_PERIOD'],
      ['VALIDATION_ERROR', 'asOf'],
      ['BUSINESS_RULE_VIOLATION', 'NOT_AN_INTERIM_PERIOD'],
      ['BUSINESS_RULE_VIOLATION', 'FORM_NOT_FOR_ORGANIZATION_TYPE'],
    ],
    'the year, Feb–Apr, an asOf, Q2–Q3 (PDF), and a Circular 133 company'
  );
  const out = await thrown(A, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.ok(
    out.message.includes('Q2 2026-04-01..2026-06-30') &&
      out.message.includes('First half 2026-01-01..2026-06-30') &&
      out.details.periods.length === 5,
    'the refusal names this fiscal year’s periods'
  );
  t.end();
});

test('r135: B02a-DN, the quarter, a year earlier, and the year to date (Q1, Q2, the first half, Q4)', async (t) => {
  const b02a = (p: Record<string, string>) =>
    read(A, 'get_statutory_form', { form: 'VN-B02a-DN', ...p });
  const q1 = await b02a(Q.Q1);
  const q2 = await b02a(Q.Q2);
  const q3 = await b02a(Q.Q3);
  const q4 = await b02a(Q.Q4);
  const h1 = await b02a(Q.H1);
  t.deepEqual(
    spans(q2),
    [
      ['current', '2026-04-01', '2026-06-30'],
      ['comparative', '2025-04-01', '2025-06-30'],
      ['ytd', '2026-01-01', '2026-06-30'],
      ['ytdComparative', '2025-01-01', '2025-06-30'],
    ],
    'Q2: the quarter, a year earlier, the year to date and a year earlier'
  );
  t.deepEqual(
    [labels(q2), labels(h1)],
    [
      [
        ['current', 'Quý II - Năm nay', 'Q2, this year'],
        ['comparative', 'Quý II - Năm trước', 'Q2, last year'],
        [
          'ytd',
          'Luỹ kế từ đầu năm đến cuối quý này - Năm nay',
          'Year to the end of this quarter, this year',
        ],
        [
          'ytdComparative',
          'Luỹ kế từ đầu năm đến cuối quý này - Năm trước',
          'Year to the end of this quarter, last year',
        ],
      ],
      [
        ['current', '6 tháng đầu năm - Năm nay', 'First half, this year'],
        ['comparative', '6 tháng đầu năm - Năm trước', 'First half, last year'],
        [
          'ytd',
          'Luỹ kế từ đầu năm đến cuối kỳ này - Năm nay',
          'Year to the end of this period, this year',
        ],
        [
          'ytdComparative',
          'Luỹ kế từ đầu năm đến cuối kỳ này - Năm trước',
          'Year to the end of this period, last year',
        ],
      ],
    ],
    'the labels name the period: Quý II; the first half'
  );
  const cols = ['current', 'comparative', 'ytd', 'ytdComparative'];
  t.deepEqual(
    [q1, q2, h1, q4].map((o) => cols.map((c) => amount(o, '01', c))),
    [
      [M(7), M(10), M(7), M(10)],
      [M(11), M(20), M(18), M(30)],
      [M(18), M(30), M(18), M(30)],
      [M(17), M(30), M(48), M(60)],
    ],
    '01 (revenue): Q1, Q2, the first half (both pairs the six months), Q4'
  );
  t.deepEqual(
    [q2, h1, q4].map((o) => cols.map((c) => amount(o, '60', c))),
    [
      [M(8), M(20), M(13), M(30)],
      [M(13), M(30), M(13), M(30)],
      [M(17), M(30), M(43), M(56)],
    ],
    '60 (profit after tax): Q2, the first half, Q4 (2025 closed through 911: not revenue twice)'
  );
  // The year to date is the sum of its quarters, line by line.
  const sums = q4.lines.map((l: Any) => [
    l.code,
    M(
      [q1, q2, q3, q4]
        .map((o) => Number(amount(o, l.code, 'current')))
        .reduce((a, b) => a + b, 0) / 1000000
    ),
  ]);
  t.deepEqual(
    q4.lines.map((l: Any) => [l.code, l.amounts.ytd]),
    sums,
    'Q4’s year to date = Q1 + Q2 + Q3 + Q4, every line'
  );
  // And B02-DN's, read over the same dates.
  const year = await read(A, 'get_statutory_form', {
    form: 'VN-B02-DN',
    fromDate: '2026-01-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(
    q2.lines.map((l: Any) => [l.code, l.amounts.ytd, l.amounts.ytdComparative]),
    year.lines.map((l: Any) => [
      l.code,
      l.amounts.current,
      l.amounts.comparative,
    ]),
    'Q2’s year to date = B02-DN over 2026-01-01..06-30 (and a year earlier)'
  );
  t.deepEqual(
    q2.lines.map((l: Any) => l.code),
    VN_B02_DN.lines.map((l) => l.code),
    'B02a-DN’s lines are B02-DN’s'
  );
  t.end();
});

test('r135: B01a-DN at the period’s end: B01-DN’s lines, but 420b the period’s profit and 420a the rest', async (t) => {
  const b01a = (p: Record<string, string>) =>
    read(A, 'get_statutory_form', { form: 'VN-B01a-DN', ...p });
  const q2 = await b01a(Q.Q2);
  const h1 = await b01a(Q.H1);
  const q1 = await b01a(Q.Q1);
  const annual = await read(A, 'get_statutory_form', {
    form: 'VN-B01-DN',
    asOf: '2026-06-30',
  });
  t.deepEqual(
    [spans(q2), labels(q2), labels(h1).map((l: Any) => l[1])],
    [
      [
        ['current', '2026-06-30'],
        ['opening', '2025-12-31'],
      ],
      [
        ['current', 'Số cuối quý', 'End of quarter'],
        ['opening', 'Số đầu năm', 'Beginning of year'],
      ],
      ['Số cuối kỳ', 'Số đầu năm'],
    ],
    'Q2: at 06-30 and the year’s start; the first half: Số cuối kỳ'
  );
  const others = (o: Any) =>
    o.lines
      .filter((l: Any) => !['420a', '420b'].includes(l.code))
      .map((l: Any) => [l.code, l.amounts.current, l.amounts.opening]);
  t.deepEqual(
    others(q2),
    others(annual),
    'every line but 420a/420b = B01-DN at 06-30, both columns'
  );
  const eq = (o: Any, c: string) => [
    amount(o, '420', c),
    amount(o, '420a', c),
    amount(o, '420b', c),
  ];
  t.deepEqual(
    [
      eq(q1, 'current'),
      eq(q2, 'current'),
      eq(h1, 'current'),
      eq(q2, 'opening'),
    ],
    [
      [M(61), M(56), M(5)],
      [M(69), M(61), M(8)],
      [M(69), M(56), M(13)],
      [M(56), M(0), M(56)],
    ],
    '420 = 420a + 420b: Q1 (56 brought forward, 5 the quarter’s), Q2 (61 to the quarter’s start, 8 in it), the first half (13 in it); Số đầu năm as on the annual form'
  );
  // Ties to the trial balance at the period's end: 420 is 421 and the
  // profit not closed, and the form's own checks tie.
  const tb = await read(A, 'get_trial_balance', {
    fromDate: '2026-06-30',
    toDate: '2026-06-30',
  });
  const net = (pred: (r: Any) => boolean) =>
    tb.accounts
      .filter(pred)
      .reduce(
        (a: number, r: Any) =>
          a + Number(r.closingCredit) - Number(r.closingDebit),
        0
      );
  t.deepEqual(
    [
      amount(q2, '420', 'current'),
      amount(q2, '110', 'current'),
      q2.checks.map((c: Any) => [c.id, c.ties]),
    ],
    [
      M(
        net(
          (r) =>
            /^(421|911)/.test(r.accountNumber ?? '') ||
            ['Income', 'Expense'].includes(r.rootType)
        ) / 1000000
      ),
      M(-net((r) => /^111/.test(r.accountNumber ?? '')) / 1000000),
      annual.checks.map((c: Any) => [c.id, true]),
    ],
    'Q2: 420 and 110 are the trial balance’s at 06-30; the checks tie'
  );
  t.deepEqual(
    [
      q2.interim.readings.map((r: Any) => [
        r.question,
        r.words.en.slice(0, 31),
      ]),
      INTERIM_READINGS.b01a100,
      q2.lines.find((l: Any) => l.code === '100').source.expression,
    ],
    [
      [['Q-110-8', 'A question for your accountant:']],
      '110 + 120 + 130 + 140 + 150 + 160',
      '110 + 120 + 130 + 140 + 150 + 160',
    ],
    '100 read as B01-DN’s (with 160), said as a question for the accountant, from one place'
  );
  t.end();
});

test('r136 item 2 (verifier-2 r135 S3-1, mutant N4): B01a-DN on a quarter closed through 911 (A’s 2025 Q4): 420b is the quarter’s profit, not what the close leaves', async (t) => {
  const q4 = await read(A, 'get_statutory_form', {
    form: 'VN-B01a-DN',
    fromDate: '2025-10-01',
    toDate: '2025-12-31',
  });
  t.deepEqual(
    [
      ['420', '420a', '420b'].map((c) => amount(q4, c, 'current')),
      q4.checks.map((c: Any) => c.ties),
    ],
    [[M(56), M(26), M(30)], [true]],
    '2025 Q4: 420 is 4212’s 56 after the close; 420b the sale of 30 in November, 420a the 26 before'
  );
  t.end();
});

test('r135: B03a-DN, the year to date only: B03-DN over the same dates', async (t) => {
  const q2 = await read(A, 'get_statutory_form', {
    form: 'VN-B03a-DN',
    ...Q.Q2,
  });
  const annual = await read(A, 'get_statutory_form', {
    form: 'VN-B03-DN',
    fromDate: '2026-01-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(
    [spans(q2), labels(q2).map((l: Any) => l[1])],
    [
      [
        ['ytd', '2026-01-01', '2026-06-30'],
        ['ytdComparative', '2025-01-01', '2025-06-30'],
      ],
      [
        'Luỹ kế từ đầu năm đến cuối quý này - Năm nay',
        'Luỹ kế từ đầu năm đến cuối quý này - Năm trước',
      ],
    ],
    'Q2: the year to date, this year and last'
  );
  t.deepEqual(
    q2.lines.map((l: Any) => [l.code, l.amounts.ytd, l.amounts.ytdComparative]),
    annual.lines.map((l: Any) => [
      l.code,
      l.amounts.current,
      l.amounts.comparative,
    ]),
    'every line = B03-DN over 2026-01-01..06-30 and a year earlier'
  );
  t.deepEqual(
    [
      amount(q2, '70', 'ytd'),
      q2.checks.map((c: Any) => [c.id, c.ties]),
      q2.interim.readings,
    ],
    [
      M(100 + 60 - 4 + 7 - 2 + 11 - 3),
      annual.checks.map((c: Any) => [c.id, true]),
      [],
    ],
    'its 70 is the cash at 06-30; the checks tie; no question on it'
  );
  t.end();
});

test('v121 (#121): books that start in May with the year to that day as one sum: Q2’s figures on those accounts are indeterminate, said why', async (t) => {
  const b01a = await read(B, 'get_statutory_form', {
    form: 'VN-B01a-DN',
    ...Q.Q2,
  });
  const b02a = await read(B, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.Q2,
  });
  const b03a = await read(B, 'get_statutory_form', {
    form: 'VN-B03a-DN',
    ...Q.H1,
  });
  // Was (r135): 420b 9 and 420a 50, while B02a's 60 said 39; neither is
  // Q2's (the opening's 80 and 50 are January to April).
  t.deepEqual(
    [
      ['420', '420a', '420b'].map((c) => amount(b01a, c, 'current')),
      ['420', '420a', '420b'].map((c) => amount(b01a, c, 'opening')),
      b01a.lines
        .filter((l: Any) => l.indeterminate)
        .map((l: Any) => [l.code, l.indeterminate]),
      ['01', '60', '70'].map((c) => amount(b03a, c, 'ytd')),
    ],
    [
      [M(59), null, null],
      [M(0), M(0), M(0)],
      [
        ['420a', ['current']],
        ['420b', ['current']],
      ],
      [M(9), M(150), M(159)],
    ],
    'B01a Q2: 420 (equity) 59; 420b and 420a indeterminate (null); B03a (first half) unchanged: 01 the sale, 60 the opening 150, 70 159'
  );
  // B02a: the lines on 5111 and 632, and the totals over them, are
  // indeterminate in the quarter; the others are B02-DN's over Q2; the
  // year to date holds the whole opening.
  const b02 = await read(B, 'get_statutory_form', {
    form: 'VN-B02-DN',
    ...Q.Q2,
  });
  const unknown = b02a.lines
    .filter((l: Any) => l.amounts.current === null)
    .map((l: Any) => l.code);
  t.deepEqual(
    [
      unknown,
      b02a.lines
        .filter((l: Any) => l.indeterminate)
        .map((l: Any) => [l.code, l.indeterminate]),
      b02a.lines
        .filter((l: Any) => !unknown.includes(l.code))
        .map((l: Any) => [l.code, l.amounts.current]),
      ['01', '60'].map((c) => amount(b02a, c, 'ytd')),
      ['01', '60'].map((c) => amount(b02a, c, 'comparative')),
    ],
    [
      ['01', '02', '10', '11', '20', '30', '50', '60'],
      ['01', '02', '10', '11', '20', '30', '50', '60'].map((c) => [
        c,
        ['current'],
      ]),
      b02.lines
        .filter((l: Any) => !unknown.includes(l.code))
        .map((l: Any) => [l.code, l.amounts.current]),
      [M(89), M(39)],
      [M(0), M(0)],
    ],
    'B02a Q2: 01, 02, 10, 11, 20, 30, 50, 60 indeterminate; the rest as B02-DN; ytd 01 89, 60 39'
  );
  const why = b02a.interim.indeterminate;
  t.deepEqual(
    [
      why.map((w: Any) => [
        w.column,
        w.fromDate,
        w.toDate,
        w.openingDate,
        w.openingEntries.length,
        w.accounts.map((a: Any) => [a.accountNumber, a.amount]),
      ]),
      b01a.interim.indeterminate.map((w: Any) => [w.column, w.openingDate]),
    ],
    [
      [
        [
          'current',
          '2026-04-01',
          '2026-06-30',
          '2026-05-01',
          1,
          [
            ['5111', M(-80)],
            ['632', M(50)],
          ],
        ],
      ],
      [['current', '2026-05-01']],
    ],
    'interim.indeterminate: the column, its dates, the opening (date, entry), the accounts it brings in on income and expense'
  );
  const words = why[0].words;
  t.ok(
    words.en.includes('2026-05-01') &&
      words.en.includes('Q2') &&
      words.en.includes('2026-04-01') &&
      words.local.includes('Quý II') &&
      words.local.includes('01/04/2026') &&
      // verdict v1 S2: the way out takes the sum out of the 05-01 opening
      // first, so following it never counts January–April twice.
      // Product/UX v121 S2-1: and names it.
      words.en.includes(
        `take the income and expenses out of the opening entry ${why[0].openingEntries[0]} of 2026-05-01: `
      ) &&
      words.local.includes(
        `tách doanh thu và chi phí khỏi bút toán số dư đầu kỳ ${why[0].openingEntries[0]} ngày 01/05/2026: `
      ) &&
      /^JV-|^[A-Z]/.test(why[0].openingEntries[0]) &&
      !/Q-110|#\d|null/.test(words.en + words.local),
    `in owner words, en and vi: ${words.en} | ${words.local}`
  );
  // The first half holds the whole opening: 420b = B02a's 60 (39), not 9.
  const h1b01a = await read(B, 'get_statutory_form', {
    form: 'VN-B01a-DN',
    ...Q.H1,
  });
  const h1b02a = await read(B, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.H1,
  });
  t.deepEqual(
    [
      ['420', '420a', '420b'].map((c) => amount(h1b01a, c, 'current')),
      amount(h1b02a, '60', 'current'),
      [h1b01a, h1b02a].map((o: Any) => o.interim.indeterminate ?? null),
    ],
    [[M(59), M(20), M(39)], M(39), [null, null]],
    'H1: 420b 39 = B02a’s 60 (the opening’s 30 unclosed is the half’s); 420a the 20 on 4212; nothing indeterminate'
  );
  t.end();
});

test('v121 (#121): CSV and PDF print the indeterminate figures as a dash, with the words', async (t) => {
  const csv = await read(B, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.Q2,
    format: 'csv',
  });
  const rows: string[] = csv.csv.split('\n');
  const row = (code: string) =>
    rows
      .find((r) => r.split(',')[1] === code)
      ?.split(',')
      .slice(3);
  t.deepEqual(
    [
      rows[2].startsWith('"— Sổ sách bắt đầu ngày 01/05/2026'),
      row('60'),
      row('51'),
    ],
    [true, ['—', '0.00', M(39), '0.00'], ['0.00', '0.00', '0.00', '0.00']],
    'CSV: the words under the dates; 60 a dash in Q2, 39 in the year to date; 51 a figure'
  );
  const pdf = await read(B, 'print_statutory_form', {
    form: 'VN-B01a-DN',
    ...Q.Q2,
  });
  const notes: string[] = pdf.model.notes ?? [];
  const r420b = pdf.model.rows.find((r: Any) => r.cells[1] === '420b');
  t.deepEqual(
    [
      notes.length,
      notes[0]?.startsWith('— Sổ sách bắt đầu ngày 01/05/2026'),
      r420b?.cells.slice(3),
    ],
    [1, true, ['—', '0']],
    'PDF: the words as a note; 420b a dash at the quarter’s end'
  );
  t.end();
});

test('v121 (#121): the review’s table: Q1’s totals as the opening on Q2’s first day, April’s after: Q2 is computed', async (t) => {
  const b01a = await read(E, 'get_statutory_form', {
    form: 'VN-B01a-DN',
    ...Q.Q2,
  });
  const b02a = await read(E, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.Q2,
  });
  t.deepEqual(
    [
      ['01', '60'].map((c) => amount(b02a, c, 'current')),
      ['01', '60'].map((c) => amount(b02a, c, 'ytd')),
      ['420b', '420a', '420'].map((c) => amount(b01a, c, 'current')),
      [b01a, b02a].map((o: Any) => o.interim.indeterminate ?? null),
      [b01a, b02a].map(
        (o: Any) => o.lines.filter((l: Any) => l.indeterminate).length
      ),
    ],
    [
      [M(20 + 9), M(29 - 10)],
      [M(89), M(39)],
      [M(19), M(20 + 60 - 40), M(59)],
      [null, null],
      [0, 0],
    ],
    'B02a Q2: 01 29, 60 19 (ytd 89, 39); B01a: 420b 19, 420a 40, 420 59'
  );
  t.end();
});

test('r135: the first half’s reading (both pairs), said as a question for the accountant, from one place', async (t) => {
  const h1 = await read(A, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.H1,
  });
  const q2 = await read(A, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.Q2,
  });
  t.deepEqual(
    [
      INTERIM_READINGS.halfYearColumns,
      h1.columns.length,
      h1.interim.readings.map((r: Any) => r.question),
      q2.interim.readings,
      [h1.interim.key, h1.interim.kind, h1.interim.name.local, q2.interim.key],
    ],
    ['both', 4, ['Q-110-5'], [], ['H1', 'half', '6 tháng đầu năm', 'Q2']],
    'both pairs; the question on the first half only'
  );
  const words = h1.interim.readings[0].words;
  t.ok(
    words.en.startsWith('A question for your accountant: ') &&
      words.local.startsWith('Câu hỏi cho kế toán của bạn: ') &&
      !/Q-110|#\d/.test(words.en + words.local),
    'in owner words: no internal id'
  );
  t.deepEqual(
    [words.en, words.local].map((w: string) => w.split('. ').pop()),
    [
      'If it takes only one pair, Pacioli will drop the second.',
      'Nếu báo cáo chỉ cần một cặp cột, Pacioli sẽ bỏ cặp thứ hai.',
    ],
    'r136 (Product/UX r135 S4-3): the reading says who drops the second pair, as the page does'
  );
  t.deepEqual(
    [VN_B01A_DN, VN_B02A_DN, VN_B03A_DN, VN_B03_DN].map((d) => [
      d.id,
      d.status,
      d.lines.length,
      /Q-110|#\d/.test(d.statusNote ?? '') ? 'id in note' : 'words',
    ]),
    [
      ['VN-B01a-DN', 'preview', VN_B01_DN.lines.length, 'words'],
      ['VN-B02a-DN', 'preview', VN_B02_DN.lines.length, 'words'],
      ['VN-B03a-DN', 'preview', VN_B03_DN.lines.length, 'words'],
      // core2 r136 (verifier-2 r135 S4-2): B03-DN's own note too.
      ['VN-B03-DN', 'preview', VN_B03_DN.lines.length, 'words'],
    ],
    'previews, B01-DN’s, B02-DN’s and B03-DN’s lines; no issue number in their notes, nor in B03-DN’s (r136)'
  );
  t.end();
});

test('r135: CSV and PDF as the other forms, in the period’s columns', async (t) => {
  const csv = await read(A, 'get_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.Q2,
    format: 'csv',
  });
  const rows = csv.csv.split('\n');
  t.deepEqual(
    [rows[0], rows[1], rows[2]],
    [
      '"Báo cáo kết quả hoạt động kinh doanh giữa niên độ (Dạng đầy đủ) (Mẫu số B02a-DN) (BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW)"',
      'Quý II - Năm nay: 2026-04-01..2026-06-30; Quý II - Năm trước: 2025-04-01..2025-06-30; Luỹ kế từ đầu năm đến cuối quý này - Năm nay: 2026-01-01..2026-06-30; Luỹ kế từ đầu năm đến cuối quý này - Năm trước: 2025-01-01..2025-06-30; VND',
      'CHỈ TIÊU,Mã số,Thuyết minh,Quý II - Năm nay,Quý II - Năm trước,Luỹ kế từ đầu năm đến cuối quý này - Năm nay,Luỹ kế từ đầu năm đến cuối quý này - Năm trước',
    ],
    'B02a-DN’s CSV: the form’s name, the periods, the headers in its words'
  );
  const pdf = await read(A, 'print_statutory_form', {
    form: 'VN-B01a-DN',
    ...Q.Q2,
  });
  t.deepEqual(
    [
      pdf.fileName.endsWith('.pdf'),
      pdf.model.columns.map((c: Any) => c.text).slice(3),
      pdf.model.landscape,
      pdf.pages > 0,
    ],
    [true, ['Số cuối quý', 'Số đầu năm'], false, true],
    'B01a-DN’s PDF: its two columns, portrait'
  );
  const pdf2 = await read(A, 'print_statutory_form', {
    form: 'VN-B02a-DN',
    ...Q.H1,
  });
  t.deepEqual(
    [pdf2.model.columns.length, pdf2.model.landscape],
    [7, true],
    'B02a-DN’s PDF (first half): four amount columns, landscape'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
