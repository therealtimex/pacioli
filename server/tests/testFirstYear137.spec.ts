/**
 * core2 r137 (#110, verifier-2 r136 S3; the lead's core2-task r137): a
 * first fiscal year longer than 12 months, read by the statutory forms.
 *
 * Pacioli's setup states a 12-month year only (server/core.ts
 * statedFiscalYear), so company L is set up with 2026-10-01..2027-09-30
 * and its stated end is then written as 2027-12-31: a 15-month first year,
 * as the accounting law allows when a first year under 90 days joins the
 * next. The forms read the year from forms/fiscalYear.ts.
 *
 * Companies (millions; synthetic, rule 9):
 * - L, tt99, first year 2026-10-01..2027-12-31, then calendar years. Books
 *   start 2026-10-01 (Opening Entry: cash 100, capital 100). Sales: 5
 *   (2026-11-10), 7 (2027-02-10), 11 (2027-05-10), 13 (2027-08-10), 17
 *   (2027-11-10), 19 (2028-02-10).
 * - M, tt99, a 12-month year from April: the resolver agrees with the
 *   month-day rule every other reader uses.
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
import { parseCalendarDate, toCalendarDate } from 'utils/dates';
import { fiscalYearOf } from 'agent-tools/forms/fiscalYear';
import { fiscalYearStartOf } from 'agent-tools/tools/statements';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];

async function company(input: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty CP Mẫu Năm Đầu Dài',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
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

const read = async (fyo: Fyo, form: string, dates: Record<string, string>) =>
  (await invokeAgentTool(fyo, 'get_statutory_form', { form, ...dates }))
    .result as Any;
const spans = (out: Any) =>
  out.columns.map((c: Any) =>
    c.date ? [c.key, c.date] : [c.key, c.fromDate, c.toDate]
  );
const amounts = (out: Any, code: string) =>
  out.lines.find((l: Any) => l.code === code)?.amounts;

let L: Fyo;
let Mo: Fyo;

test('setup: L (a 15-month first year, stated after setup) and M (April years)', async (t) => {
  L = await company({
    fiscalYearStart: '2026-10-01',
    fiscalYearEnd: '2027-09-30',
  });
  const settings = await L.doc.getDoc('AccountingSettings');
  await settings.setAndSync('fiscalYearEnd', parseCalendarDate('2027-12-31'));
  await journal(
    L,
    '2026-10-01',
    [
      ['1111', 100],
      ['41111', -100],
    ],
    'Opening Entry'
  );
  for (const [date, v] of [
    ['2026-11-10', 5],
    ['2027-02-10', 7],
    ['2027-05-10', 11],
    ['2027-08-10', 13],
    ['2027-11-10', 17],
    ['2028-02-10', 19],
  ] as [string, number][])
    await sale(L, date, v);
  Mo = await company({
    companyName: 'Công ty CP Mẫu Năm Tháng Tư',
    fiscalYearStart: '2026-04-01',
    fiscalYearEnd: '2027-03-31',
  });
  t.equal(
    toCalendarDate(
      (await L.getValue('AccountingSettings', 'fiscalYearEnd')) as Date
    ),
    '2027-12-31',
    'L states 2026-10-01..2027-12-31'
  );
  t.end();
});

test('r137: the fiscal year a day is in follows the stated year, whatever its length; 12-month years before and after it', async (t) => {
  const of = async (fyo: Fyo, date: string) => {
    const y = await fiscalYearOf(fyo, date);
    return [date, y.start, y.end, y.months];
  };
  t.deepEqual(
    [
      await of(L, '2026-10-01'),
      await of(L, '2027-11-15'),
      await of(L, '2027-12-31'),
      await of(L, '2028-01-01'),
      await of(L, '2029-06-30'),
      await of(L, '2026-09-30'),
    ],
    [
      ['2026-10-01', '2026-10-01', '2027-12-31', 15],
      ['2027-11-15', '2026-10-01', '2027-12-31', 15],
      ['2027-12-31', '2026-10-01', '2027-12-31', 15],
      ['2028-01-01', '2028-01-01', '2028-12-31', 12],
      ['2029-06-30', '2029-01-01', '2029-12-31', 12],
      ['2026-09-30', '2025-10-01', '2026-09-30', 12],
    ],
    'L: the first year 15 months; calendar years after it; 12 months before it'
  );
  const days = [
    '2024-02-29',
    '2025-03-31',
    '2025-04-01',
    '2026-04-01',
    '2026-12-31',
    '2027-03-31',
    '2027-04-01',
    '2030-01-15',
  ];
  const resolved = [];
  const monthDay = [];
  for (const day of days) {
    resolved.push((await fiscalYearOf(Mo, day)).start);
    monthDay.push(await fiscalYearStartOf(Mo, day));
  }
  t.deepEqual(
    resolved,
    monthDay,
    'M (12 months from April): the same start as the month-day rule, before, in and after its year'
  );
  t.end();
});

test('r137: list_statutory_forms offers L’s first year five quarters and its first half', async (t) => {
  const out = (
    await invokeAgentTool(L, 'list_statutory_forms', { asOf: '2027-11-15' })
  ).result as Any;
  const b02a = out.forms.find((f: Any) => f.id === 'VN-B02a-DN');
  t.deepEqual(
    b02a.periods.map((p: Any) => [p.key, p.fromDate, p.toDate]),
    [
      ['Q1', '2026-10-01', '2026-12-31'],
      ['Q2', '2027-01-01', '2027-03-31'],
      ['Q3', '2027-04-01', '2027-06-30'],
      ['Q4', '2027-07-01', '2027-09-30'],
      ['Q5', '2027-10-01', '2027-12-31'],
      ['H1', '2026-10-01', '2027-03-31'],
    ],
    'Q1–Q5 to the year’s end, then the first half'
  );
  t.end();
});

test('r137: B02a-DN in the long year: the fifth quarter reads; last year’s columns stop before the year starts; the question said', async (t) => {
  const q5 = await read(L, 'VN-B02a-DN', {
    fromDate: '2027-10-01',
    toDate: '2027-12-31',
  });
  const q1 = await read(L, 'VN-B02a-DN', {
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [
      spans(q5),
      amounts(q5, '01'),
      q5.interim.key,
      q5.columns.map((c: Any) => c.label.local),
    ],
    [
      [
        ['current', '2027-10-01', '2027-12-31'],
        ['ytd', '2026-10-01', '2027-12-31'],
        ['ytdComparative', '2025-10-01', '2026-09-30'],
      ],
      { current: M(17), ytd: M(5 + 7 + 11 + 13 + 17), ytdComparative: M(0) },
      'Q5',
      [
        'Quý V - Năm nay',
        'Luỹ kế từ đầu năm đến cuối quý này - Năm nay',
        'Luỹ kế từ đầu năm đến cuối quý này - Năm trước',
      ],
    ],
    'Q5: its quarter and the 15 months to date; a year earlier, 2026-10-01..12-31 is this year: that column is left out, the year to date’s cut at 2026-09-30'
  );
  t.deepEqual(
    spans(q1),
    [
      ['current', '2026-10-01', '2026-12-31'],
      ['comparative', '2025-10-01', '2025-12-31'],
      ['ytd', '2026-10-01', '2026-12-31'],
      ['ytdComparative', '2025-10-01', '2025-12-31'],
    ],
    'Q1: a year earlier is before the year: all four columns'
  );
  const words = q5.interim.readings.find(
    (r: Any) => r.question === 'Q-110-11'
  )?.words;
  t.ok(
    words?.en.startsWith('A question for your accountant: ') &&
      words?.local.startsWith('Câu hỏi cho kế toán của bạn: ') &&
      !/Q-110|#\d/.test(words.en + words.local),
    'the long year’s reading, as a question for the accountant, no internal id'
  );
  t.end();
});

test('r137: the year after the long one: its quarter a year earlier is in the long year; the question still said', async (t) => {
  const q1 = await read(L, 'VN-B02a-DN', {
    fromDate: '2028-01-01',
    toDate: '2028-03-31',
  });
  t.deepEqual(
    [
      spans(q1),
      amounts(q1, '01'),
      q1.interim.readings.map((r: Any) => r.question),
    ],
    [
      [
        ['current', '2028-01-01', '2028-03-31'],
        ['comparative', '2027-01-01', '2027-03-31'],
        ['ytd', '2028-01-01', '2028-03-31'],
        ['ytdComparative', '2027-01-01', '2027-03-31'],
      ],
      { current: M(19), comparative: M(7), ytd: M(19), ytdComparative: M(7) },
      ['Q-110-11'],
    ],
    '2028 Q1: the same dates a year earlier (in the long year), with its question'
  );
  t.end();
});

test('r137: B02-DN over a whole fiscal year compares with the fiscal year before, whatever its length', async (t) => {
  const first = await read(L, 'VN-B02-DN', {
    fromDate: '2026-10-01',
    toDate: '2027-12-31',
  });
  const second = await read(L, 'VN-B02-DN', {
    fromDate: '2028-01-01',
    toDate: '2028-12-31',
  });
  t.deepEqual(
    [spans(first), amounts(first, '01'), spans(second), amounts(second, '01')],
    [
      [
        ['current', '2026-10-01', '2027-12-31'],
        ['comparative', '2025-10-01', '2026-09-30'],
      ],
      { current: M(53), comparative: M(0) },
      [
        ['current', '2028-01-01', '2028-12-31'],
        ['comparative', '2026-10-01', '2027-12-31'],
      ],
      { current: M(19), comparative: M(53) },
    ],
    'the long year reads (not refused as over a year), against the 12 months before; 2028 against the long year'
  );
  t.end();
});

test('r137: B01a-DN at the long year’s end: “Số đầu năm” is the day before it started; B09a-DN says its dates', async (t) => {
  const b01a = await read(L, 'VN-B01a-DN', {
    fromDate: '2027-10-01',
    toDate: '2027-12-31',
  });
  const b09a = await read(L, 'VN-B09a-DN', {
    fromDate: '2027-10-01',
    toDate: '2027-12-31',
  });
  const ii1 = b09a.lines.find((l: Any) => l.code === 'II.1').fill;
  t.deepEqual(
    [spans(b01a), amounts(b01a, '110'), ii1],
    [
      [
        ['current', '2027-12-31'],
        ['opening', '2026-09-30'],
      ],
      { current: M(153), opening: M(100) },
      {
        local: 'Bắt đầu từ ngày 01/10/2026 kết thúc vào ngày 31/12/2027.',
        en: 'From 2026-10-01 to 2027-12-31.',
      },
    ],
    'B01a: the cash at 12-31 against the day before the year (the opening entry of its first day counted there, as on B01-DN); B09a II.1: 15 months'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
