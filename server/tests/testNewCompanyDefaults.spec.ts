/**
 * Spike 04 / WP1.1, core-verify r1 R1 and R2: a company created without a
 * fiscal year or date format gets the country's defaults, as the server's
 * `PACIOLI_COUNTRY=…` path and the setup wizard build them.
 *
 * - R1: Vietnam's fiscal year is the calendar year (upstream's getFiscalYear
 *   turned 01-01 … 12-31 into two years).
 * - R2: Vietnam's date format is dd/MM/yyyy.
 * - core-task r8: a stated fiscal year is kept as given (Vietnam stored a
 *   15-month year); one that is not one year, or not a date, is refused.
 */
import { DateTime } from 'luxon';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions, SetupInputError } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { getFiscalYear } from 'utils/misc';

const day = (iso: string) => DateTime.fromISO(iso);
/**
 * Today where the company is (#224), not where this machine is. A country with
 * several zones, as the United States, goes by UTC until the owner picks one.
 */
const todayIn = (zone: string) => DateTime.now().setZone(zone);
const fy = (start: string, end: string, today: string) =>
  [
    toCalendarDate(getFiscalYear(start, true, day(today))!),
    toCalendarDate(getFiscalYear(end, false, day(today))!),
  ].join(' … ');

test('getFiscalYear: the fiscal year that contains today', (t) => {
  for (const [today, expected] of [
    ['2026-01-01', '2026-01-01 … 2026-12-31'],
    ['2026-02-10', '2026-01-01 … 2026-12-31'],
    ['2026-11-25', '2026-01-01 … 2026-12-31'],
    ['2026-12-31', '2026-01-01 … 2026-12-31'],
  ]) {
    t.equal(fy('01-01', '12-31', today), expected, `calendar year on ${today}`);
  }

  // April–March (India): as upstream gave.
  t.equal(fy('04-01', '03-31', '2026-02-10'), '2025-04-01 … 2026-03-31');
  t.equal(fy('04-01', '03-31', '2026-04-01'), '2026-04-01 … 2027-03-31');
  t.equal(fy('04-01', '03-31', '2026-11-25'), '2026-04-01 … 2027-03-31');
  // July–June: upstream started it in the future from April to June.
  t.equal(fy('07-01', '06-30', '2026-05-10'), '2025-07-01 … 2026-06-30');
  t.equal(fy('07-01', '06-30', '2026-08-10'), '2026-07-01 … 2027-06-30');
  t.equal(getFiscalYear('', true), undefined, 'no date, no year');
  t.end();
});

test('a Vietnam company created with no fiscal year or date format', async (t) => {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, { country: 'Vietnam' });
  const { year } = todayIn('Asia/Ho_Chi_Minh');
  t.deepEqual(
    [
      toCalendarDate(options.fiscalYearStart as unknown as Date),
      toCalendarDate(options.fiscalYearEnd as unknown as Date),
    ],
    [`${year}-01-01`, `${year}-12-31`],
    'the wizard defaults to the calendar year'
  );
  t.equal(options.currency, 'VND');
  t.equal(options.chartOfAccounts, 'Vietnam - Hệ thống tài khoản TT133');

  await setupInstance(':memory:', options, fyo);
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  t.deepEqual(
    [
      toCalendarDate(settings.fiscalYearStart as Date),
      toCalendarDate(settings.fiscalYearEnd as Date),
    ],
    [`${year}-01-01`, `${year}-12-31`],
    'the company has a 12-month calendar fiscal year'
  );
  t.equal(
    fyo.singles.SystemSettings?.dateFormat,
    'dd/MM/yyyy',
    'date format dd/MM/yyyy'
  );
  t.equal(
    fyo.format(new Date(year, 1, 3), 'Date'),
    `03/02/${year}`,
    '3 February shows as 03/02'
  );
  await fyo.close();
});

test('r2 item 8: the end is start + 1 year − 1 day (South Africa)', async (t) => {
  for (const [country, zone] of [
    ['South Africa', 'Africa/Johannesburg'],
    ['India', 'Asia/Kolkata'],
    ['Australia', 'UTC'],
    ['Vietnam', 'Asia/Ho_Chi_Minh'],
    ['Iran', 'Asia/Tehran'],
  ]) {
    const fyo = getTestFyo();
    const options = await resolveSetupWizardOptions(fyo, { country });
    const start = DateTime.fromJSDate(
      options.fiscalYearStart as unknown as Date
    );
    const end = DateTime.fromJSDate(options.fiscalYearEnd as unknown as Date);
    t.equal(
      end.toISODate(),
      start.plus({ years: 1 }).minus({ days: 1 }).toISODate(),
      `${country}: ${String(start.toISODate())} … ${String(end.toISODate())}`
    );
    const today = String(todayIn(zone).toISODate());
    t.ok(
      String(start.toISODate()) <= today && today <= String(end.toISODate()),
      `${country}: contains today`
    );
  }
});

test('a US company keeps its defaults', async (t) => {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
  });
  await setupInstance(':memory:', options, fyo);
  const { year } = todayIn('UTC');
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  t.deepEqual(
    [
      toCalendarDate(settings.fiscalYearStart as Date),
      toCalendarDate(settings.fiscalYearEnd as Date),
    ],
    [`${year}-01-01`, `${year}-12-31`],
    'calendar year, as before'
  );
  t.equal(
    fyo.singles.SystemSettings?.dateFormat,
    'MMM d, y',
    'date format unchanged (MMM d, y)'
  );
  await fyo.close();
});

/** The fiscal year a company created with these options stores. */
async function storedYear(options: Record<string, string>) {
  const fyo = getTestFyo();
  const resolved = await resolveSetupWizardOptions(fyo, options);
  await setupInstance(':memory:', resolved, fyo);
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const out = [
    toCalendarDate(settings.fiscalYearStart as Date),
    toCalendarDate(settings.fiscalYearEnd as Date),
  ];
  await fyo.close();
  return out;
}

async function refusal(options: Record<string, string>): Promise<string> {
  try {
    await resolveSetupWizardOptions(getTestFyo(), options);
  } catch (e) {
    if (e instanceof SetupInputError) return e.message;
    throw e;
  }
  return 'accepted';
}

test('core-task r8: a stated fiscal year is kept (Vietnam, India, the US)', async (t) => {
  // ui-verify r17 note 1: Vietnam stored 2026-01-01 … 2027-03-31.
  for (const country of ['Vietnam', 'India', 'United States']) {
    t.deepEqual(
      await storedYear({
        country,
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
      }),
      ['2026-04-01', '2027-03-31'],
      `${country}: April to March, as stated`
    );
    t.deepEqual(
      await storedYear({ country, fiscalYearStart: '2026-07-01' }),
      ['2026-07-01', '2027-06-30'],
      `${country}: a start alone gives the end`
    );
    t.deepEqual(
      await storedYear({ country, fiscalYearEnd: '2026-09-30' }),
      ['2025-10-01', '2026-09-30'],
      `${country}: an end alone gives the start`
    );
  }
  t.deepEqual(
    await storedYear({ country: 'Vietnam', fiscalYearStart: '2024-03-01' }),
    ['2024-03-01', '2025-02-28'],
    'a March start ends on the last day of February'
  );
});

test('core-task r8: a fiscal year that is not one year, or not a date, is refused', async (t) => {
  t.equal(
    await refusal({
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2027-03-31',
    }),
    'The fiscal year 2026-01-01 … 2027-03-31 is not one year: a fiscal year starting 2026-01-01 ends 2026-12-31.',
    'fifteen months'
  );
  t.ok(
    /not one year/.test(
      await refusal({
        country: 'India',
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2026-12-31',
      })
    ),
    'nine months'
  );
  t.equal(
    await refusal({ country: 'United States', fiscalYearStart: '2026-02-30' }),
    'the fiscal year start "2026-02-30" is not a calendar date',
    'no 30 February'
  );
  // verifier-2 r13 item 3: no one-year fiscal year ends on 28 February
  // before a 29th (the year from 2027-03-01 ends 2028-02-29).
  t.equal(
    await refusal({ country: 'United States', fiscalYearEnd: '2028-02-28' }),
    'No one-year fiscal year ends 2028-02-28: the year starting 2027-03-01 ends 2028-02-29. Give that end, or the start.',
    'an end alone on 28 February of a leap year'
  );
  t.deepEqual(
    await storedYear({ country: 'United States', fiscalYearEnd: '2028-02-29' }),
    ['2027-03-01', '2028-02-29'],
    'the 29th is that year’s end'
  );
  t.deepEqual(
    await storedYear({ country: 'United States', fiscalYearEnd: '2027-02-28' }),
    ['2026-03-01', '2027-02-28'],
    '28 February with no 29th: accepted'
  );
  t.equal(
    await refusal({ country: 'Vietnam', fiscalYearEnd: '31/12/2026' }),
    'Expected the fiscal year end as YYYY-MM-DD, got "31/12/2026"',
    'a date in another format'
  );
});

test('#84 core2 r102: the env start refuses a zone saying why', async (t) => {
  t.equal(
    await refusal({ country: 'Vietnam', timeZone: 'Etc/GMT+7' }),
    `timeZone: "Etc/GMT+7" is an offset, not a place (IANA's Etc/GMT signs are inverted: Etc/GMT+7 is UTC−7): use a place name (Asia/Ho_Chi_Minh)`,
    'Etc/GMT+7: an offset, and what to use'
  );
  t.equal(
    await refusal({ country: 'United States', timeZone: 'US/Pacific' }),
    'timeZone: "US/Pacific" is an alias: use the name it stands for (America/Los_Angeles)',
    'US/Pacific: the name to use'
  );
});
