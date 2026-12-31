/**
 * #120 SG1: Singapore's setup facts.
 *
 * - The financial year: 1 January to 31 December by default (it was
 *   countryInfo's 04-01 … 03-31, India's), and a stated year is kept.
 *   ACRA: "You can choose any date as your company's FYE. Common FYE dates
 *   include: 31 March, 30 June, 30 September, and 31 December." (Choosing a
 *   company's financial year end, acra.gov.sg, updated 29 Jan 2026.)
 * - The date format: dd/MM/yyyy, whatever the chart (regional/sg.ts), and
 *   offered as such on the setup page.
 * - Other countries keep theirs.
 *
 * All names and figures are made up (shared rule 9).
 */
import { setupToday } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { offeredCountries } from 'server/companySetup';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';

const SG_CHART = 'Singapore - Chart of Accounts';

/** The company a Singapore setup with these options stores. */
async function singapore(input: Record<string, string> = {}) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: 'Sample Bank',
    ...input,
  });
  await setupInstance(':memory:', options, fyo);
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const stored = {
    fyo,
    options,
    year: [
      toCalendarDate(settings.fiscalYearStart as Date),
      toCalendarDate(settings.fiscalYearEnd as Date),
    ],
    dateFormat: fyo.singles.SystemSettings?.dateFormat,
    currency: fyo.singles.SystemSettings?.currency,
    chart: options.chartOfAccounts,
  };
  return stored;
}

test('the setup page offers Singapore with its own defaults', (t) => {
  const countries = offeredCountries();
  const sg = countries.find((c) => c.name === 'Singapore');
  t.ok(sg, 'Singapore is offered');
  t.deepEqual(
    [sg?.code, sg?.currency, sg?.fiscalYearStart, sg?.dateFormat],
    ['sg', 'SGD', '01-01', 'dd/MM/yyyy'],
    'SGD, a year starting 1 January, dd/MM/yyyy'
  );
  t.equal(sg?.defaultChart, SG_CHART, "Singapore's chart is the default");
  t.equal(sg?.charts.length, 2, 'its chart and the standard one');
  t.deepEqual(sg?.organizationTypes, [], 'no organization types');

  const india = countries.find((c) => c.name === 'India');
  t.deepEqual(
    [india?.fiscalYearStart, india?.dateFormat],
    ['04-01', 'MMM d, y'],
    "India's April year and the default format, as before"
  );
  t.end();
});

/** Singapore's year: on 31 December it can be the next one there already. */
const thisYear = () => Number(setupToday('Singapore').slice(0, 4));

test('a Singapore company created with no financial year', async (t) => {
  const company = await singapore();
  const year = thisYear();
  t.deepEqual(
    [
      toCalendarDate(company.options.fiscalYearStart as unknown as Date),
      toCalendarDate(company.options.fiscalYearEnd as unknown as Date),
    ],
    [`${year}-01-01`, `${year}-12-31`],
    'the wizard defaults to the calendar year'
  );
  t.deepEqual(
    company.year,
    [`${year}-01-01`, `${year}-12-31`],
    'the company has a 12-month year to 31 December'
  );
  t.equal(company.chart, SG_CHART, "on Singapore's chart");
  t.equal(company.currency, 'SGD', 'in SGD');
  t.equal(company.dateFormat, 'dd/MM/yyyy', 'date format dd/MM/yyyy');
  t.equal(
    company.fyo.format(new Date(year, 1, 3), 'Date'),
    `03/02/${year}`,
    '3 February shows as 03/02'
  );
  await company.fyo.close();
});

test('a stated financial year is kept', async (t) => {
  for (const [start, end, what] of [
    ['2026-04-01', '2027-03-31', 'a 31 March year end'],
    ['2026-07-01', '2027-06-30', 'a 30 June year end'],
    ['2025-10-01', '2026-09-30', 'a 30 September year end'],
  ]) {
    const company = await singapore({
      fiscalYearStart: start,
      fiscalYearEnd: end,
    });
    t.deepEqual(company.year, [start, end], what);
    t.equal(company.dateFormat, 'dd/MM/yyyy', `${what}: dd/MM/yyyy`);
    await company.fyo.close();
  }
});

test('a Singapore company on the standard chart has the same setup facts', async (t) => {
  const sg = offeredCountries().find((c) => c.name === 'Singapore');
  const standard = sg?.charts.find((c) => c !== SG_CHART) as string;
  const company = await singapore({ chartOfAccounts: standard });
  const year = thisYear();
  t.equal(company.chart, standard, 'on the standard chart');
  t.deepEqual(company.year, [`${year}-01-01`, `${year}-12-31`]);
  t.equal(company.dateFormat, 'dd/MM/yyyy', 'date format dd/MM/yyyy');
  await company.fyo.close();
});
