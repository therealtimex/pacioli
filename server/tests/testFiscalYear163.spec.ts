/**
 * core2 r163 (P1 of team/core-dev-2/plan-first-year-15m.md): the one
 * fiscal-year model, models/fiscalYear.ts.
 *
 * 1. No change for a 12-month company: over every day of 2024..2029, the
 *    readers switched to the model (statements' fiscalYearStartOf, the
 *    organization type's fiscalYearStartOn / nextFiscalYearStartOn,
 *    closing's isFiscalYearEnd / isFiscalYearStart / fiscalYearEndingOn)
 *    answer what the month-day rule they used before answers (a copy of
 *    it, below), for calendar, April, July and mid-October years (core2 r164: and
 *    March, core-dev's S4-2).
 * 2. A stated first year of another length, through the model directly
 *    (setup still refuses one, P4): 2025-10-15..2026-12-31 (a first year
 *    under 90 days joined with the next, Accounting Law 88/2015 Art.
 *    12(4)), then calendar years; and a short first year.
 *
 * Companies are synthetic (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';
import { parseCalendarDate } from 'utils/dates';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import {
  fiscalYearOf,
  isFiscalYearEndOn,
  statedFiscalYear,
  yearOfStated,
} from 'models/fiscalYear';
import {
  fiscalYearStartOn,
  nextFiscalYearStartOn,
} from 'models/organizationType';
import {
  fiscalYearEndingOn,
  isFiscalYearEnd,
  isFiscalYearStart,
} from 'models/closing/yearEnd';
import { fiscalYearStartOf } from 'agent-tools/tools/statements';
import { fiscalYearOf as formsFiscalYearOf } from 'agent-tools/forms/fiscalYear';

const opened: Fyo[] = [];

async function company(name: string, start: string, end: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType: 'tt99',
    fiscalYearStart: start,
    fiscalYearEnd: end,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

/** A posted journal entry (millions); its name. */
async function journal(fyo: Fyo, date: string, lines: [string, number][]) {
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
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name!;
}

const addDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** The month-day rule every reader used before r163 (a copy). */
const old = (md: string) => {
  const startOf = (date: string) => {
    const y = Number(date.slice(0, 4));
    const same = `${y}-${md}`;
    return same <= date ? same : `${y - 1}-${md}`;
  };
  const next = (start: string) =>
    `${Number(start.slice(0, 4)) + 1}${start.slice(4)}`;
  return {
    startOf,
    next,
    isEnd: (date: string) => addDays(date, 1).slice(5) === md,
    isStart: (date: string) => date.slice(5) === md,
    endingOnFrom: (toDate: string) => {
      const n = addDays(toDate, 1);
      return `${Number(n.slice(0, 4)) - 1}${n.slice(4)}`;
    },
  };
};

const days: string[] = [];
for (let d = '2024-01-01'; d <= '2029-12-31'; d = addDays(d, 1)) days.push(d);

const twelveMonth: [string, string, string][] = [
  ['Công ty CP Mẫu Năm Lịch', '2025-01-01', '2025-12-31'],
  ['Công ty CP Mẫu Năm Tháng Tư', '2025-04-01', '2026-03-31'],
  ['Công ty CP Mẫu Năm Tháng Bảy', '2025-07-01', '2026-06-30'],
  ['Công ty CP Mẫu Năm Giữa Tháng Mười', '2025-10-15', '2026-10-14'],
  // core2 r164 (core-dev's S4-2): February ends, leap and common.
  ['Công ty CP Mẫu Năm Tháng Ba', '2025-03-01', '2026-02-28'],
];

for (const [name, start, end] of twelveMonth) {
  test(`12-month year from ${start}: every reader keeps the month-day answer, 2024..2029`, async (t) => {
    const fyo = await company(name, start, end);
    const rule = old(start.slice(5));
    const differ: string[] = [];
    let yearEnds = 0;
    for (const day of days) {
      const want = rule.startOf(day);
      const got = {
        startOf: await fiscalYearStartOf(fyo, day),
        startOn: await fiscalYearStartOn(fyo, day),
        next: await nextFiscalYearStartOn(fyo, day),
        isEnd: await isFiscalYearEnd(fyo, day),
        isStart: await isFiscalYearStart(fyo, day),
        forms: (await formsFiscalYearOf(fyo, day)).start,
      };
      const expect = {
        startOf: want,
        startOn: want,
        next: rule.next(want),
        isEnd: rule.isEnd(day),
        isStart: rule.isStart(day),
        forms: want,
      };
      if (JSON.stringify(got) !== JSON.stringify(expect))
        differ.push(`${day} ${JSON.stringify(got)}`);
      if (expect.isEnd) {
        yearEnds++;
        const span = await fiscalYearEndingOn(fyo, day);
        if (span.fromDate !== rule.endingOnFrom(day))
          differ.push(`${day} ending-on from ${span.fromDate}`);
      }
    }
    t.deepEqual(differ.slice(0, 5), [], `${days.length} days agree`);
    t.equal(yearEnds, 6, 'six year ends in 2024..2029, each closes its year');
    const notEnd = addDays(start, 10);
    await fiscalYearEndingOn(fyo, notEnd).then(
      () => t.fail(`${notEnd} is no year end`),
      (e: { code?: string }) =>
        t.equal(e.code, 'CLOSING_DATE_NOT_YEAR_END', `${notEnd} refused`)
    );
    t.end();
  });
}

test('no stored start: calendar years', (t) => {
  t.deepEqual(yearOfStated(null, '2026-05-05'), {
    start: '2026-01-01',
    end: '2026-12-31',
    months: 12,
  });
  t.end();
});

test('a long first year 2025-10-15..2026-12-31 (model only), then calendar years', async (t) => {
  const fyo = await company(
    'Công ty CP Mẫu Năm Đầu Ghép',
    '2025-10-15',
    '2026-10-14'
  );
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('fiscalYearEnd', parseCalendarDate('2026-12-31'));
  const stated = await statedFiscalYear(fyo);
  t.deepEqual(
    [stated?.start, stated?.end],
    ['2025-10-15', '2026-12-31'],
    'stated as stored'
  );
  const of = async (day: string) => {
    const y = await fiscalYearOf(fyo, day);
    return `${y.start}..${y.end}`;
  };
  t.deepEqual(
    [
      await of('2025-10-15'),
      await of('2026-10-14'),
      await of('2026-10-15'),
      await of('2026-12-31'),
      await of('2027-01-01'),
      await of('2028-12-31'),
      await of('2025-10-14'),
      await of('2024-10-15'),
    ],
    [
      '2025-10-15..2026-12-31',
      '2025-10-15..2026-12-31',
      '2025-10-15..2026-12-31',
      '2025-10-15..2026-12-31',
      '2027-01-01..2027-12-31',
      '2028-01-01..2028-12-31',
      '2024-10-15..2025-10-14',
      '2024-10-15..2025-10-14',
    ],
    'the first year as stated (14½ months); 12-month years after it and before it'
  );
  t.deepEqual(
    [
      await fiscalYearStartOf(fyo, '2026-11-30'),
      await fiscalYearStartOn(fyo, '2027-06-30'),
      await nextFiscalYearStartOn(fyo, '2025-11-01'),
      await nextFiscalYearStartOn(fyo, '2027-03-01'),
    ],
    ['2025-10-15', '2027-01-01', '2027-01-01', '2028-01-01'],
    'start and next start follow the stated year, not its month-day'
  );
  t.deepEqual(
    [
      await isFiscalYearEnd(fyo, '2026-12-31'),
      await isFiscalYearEnd(fyo, '2026-10-14'),
      await isFiscalYearEnd(fyo, '2027-12-31'),
      await isFiscalYearEnd(fyo, '2025-10-14'),
      await isFiscalYearStart(fyo, '2027-01-01'),
      await isFiscalYearStart(fyo, '2026-10-15'),
      await isFiscalYearStart(fyo, '2025-10-15'),
    ],
    [true, false, true, true, true, false, true],
    'year ends and starts: 2026-12-31 and 2027-01-01, not 10-14 / 10-15'
  );
  t.deepEqual(
    await fiscalYearEndingOn(fyo, '2026-12-31'),
    { fromDate: '2025-10-15', toDate: '2026-12-31' },
    'closing the first year covers all of it'
  );
  t.deepEqual(
    await fiscalYearEndingOn(fyo, '2027-12-31'),
    { fromDate: '2027-01-01', toDate: '2027-12-31' },
    'the next year is a calendar year'
  );
  t.equal(
    await isFiscalYearEnd(fyo, '2025-12-31'),
    false,
    '2025-12-31 (the stub joined with the next year) is no year end'
  );
  await fiscalYearEndingOn(fyo, '2025-12-31').then(
    () => t.fail('2025-12-31 is inside the first year'),
    (e: { code?: string }) =>
      t.equal(e.code, 'CLOSING_DATE_NOT_YEAR_END', '2025-12-31 refused')
  );
  await fiscalYearEndingOn(fyo, '2026-10-14').then(
    () => t.fail('2026-10-14 is inside the first year'),
    (e: { code?: string }) =>
      t.equal(e.code, 'CLOSING_DATE_NOT_YEAR_END', '2026-10-14 refused')
  );
  t.end();
});

test('a short first year 2025-09-15..2025-12-31 (model only)', (t) => {
  const stated = { start: '2025-09-15', end: '2025-12-31', months: 4 };
  const span = (day: string) => {
    const y = yearOfStated(stated, day);
    return `${y.start}..${y.end}`;
  };
  t.deepEqual(
    [span('2025-12-31'), span('2026-01-01'), span('2025-09-14')],
    [
      '2025-09-15..2025-12-31',
      '2026-01-01..2026-12-31',
      '2024-09-15..2025-09-14',
    ],
    'the first year as stated; calendar years after it'
  );
  t.end();
});

test('isFiscalYearEndOn agrees with closing', async (t) => {
  const fyo = opened[0];
  t.equal(await isFiscalYearEndOn(fyo, '2026-12-31'), true);
  t.equal(await isFiscalYearEndOn(fyo, '2026-12-30'), false);
  t.end();
});

test('closing entries by accounts: dated at a mid-October year end; the year from its own start', async (t) => {
  // A close by accounts (income to 4212, no entryType) is recognised on a
  // month's last day or the fiscal year's (models/statements/closingEntries).
  const oct = await company(
    'Công ty CP Mẫu Đóng Sổ Tháng Mười',
    '2025-10-15',
    '2026-10-14'
  );
  await journal(oct, '2025-11-10', [
    ['1111', 5],
    ['5111', -5],
  ]);
  const yearEnd = await journal(oct, '2026-10-14', [
    ['5111', 5],
    ['4212', -5],
  ]);
  const long = await company(
    'Công ty CP Mẫu Đóng Sổ Năm Đầu Ghép',
    '2025-10-15',
    '2026-10-14'
  );
  const settings = await long.doc.getDoc('AccountingSettings');
  await settings.setAndSync('fiscalYearEnd', parseCalendarDate('2026-12-31'));
  await journal(long, '2025-11-10', [
    ['1111', 5],
    ['5111', -5],
  ]);
  const notEnd = await journal(long, '2026-10-14', [
    ['5111', 2],
    ['4212', -2],
  ]);
  const longEnd = await journal(long, '2026-12-31', [
    ['5111', 3],
    ['4212', -3],
  ]);
  t.deepEqual(
    [...(await closingEntryNamesForStatements(oct))],
    [yearEnd],
    '12-month year from 10-15: 2026-10-14 ends it, the 2025-11-10 sale is in it'
  );
  const found = await closingEntryNamesForStatements(long);
  t.deepEqual(
    [found.has(notEnd), found.has(longEnd)],
    [false, true],
    'long first year: 2026-10-14 ends no period; on 2026-12-31 income is zero from 2025-10-15'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close().catch(() => undefined);
  await closeCore();
  t.end();
});
