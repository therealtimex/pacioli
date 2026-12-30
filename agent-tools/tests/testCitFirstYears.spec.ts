/**
 * Vietnam's income tax asks whether the company was first registered in the
 * last three years, as it can then be exempt (Resolution 198/2025/QH15 Art.
 * 10(4), Decree 20/2026/NĐ-CP Art. 7(3)): on the return always, on the
 * quarters and beside an amount to pay only when there is tax. No figure moves.
 * Every name and amount is made up.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import { dateFromISO } from '../money';
import { taxCalendar } from '../finance/taxCalendar';
import {
  FIRST_YEARS_CODE,
  firstYearsAsk,
  firstYearsIssue,
} from '../firstYears';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];

async function newCompany(o: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Quyết Toán (synthetic)',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    ...o,
  } as Any);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}
const acc = async (fyo: Fyo, code: string) =>
  (await getAccountByCode(fyo, code))?.name ?? code;
async function je(
  fyo: Fyo,
  date: string,
  lines: [string, number, number][],
  links: string[] = []
) {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
    links: links.map((n) => ({ linkedType: 'JournalEntry', linkedName: n })),
    accounts: await Promise.all(
      lines.map(async ([a, debit, credit]) => ({
        account: await acc(fyo, a),
        debit: fyo.pesa(debit),
        credit: fyo.pesa(credit),
      }))
    ),
  });
  await doc.sync();
  await doc.submit();
  return doc.name!;
}
async function bankOf(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  return rows[0].name;
}
const cal = (fyo: Fyo, asOf: string, extra: Record<string, unknown> = {}) =>
  taxCalendar(
    { fyo } as Any,
    {
      asOf,
      horizon: '13weeks',
      vatFrequency: 'monthly',
      ...extra,
    } as Any
  ) as Promise<Any>;
const byId = (r: Any) =>
  Object.fromEntries(
    [...r.obligations, ...r.credits, ...r.unknown].map((o: Any) => [o.id, o])
  );

/** The 2026 year above; Q4 dated `q4Date`, paid when `q4Paid`. */
async function year2026(
  company: Record<string, unknown> = {},
  q4Date = '2026-12-30',
  q4Paid: string | null = null,
  q3Paid: string | null = '2026-10-25'
) {
  const fyo = await newCompany({
    ...(company.organizationType
      ? {}
      : { chartOfAccounts: VN_CHART, currency: 'VND' }),
    ...company,
  });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-02-10', [
    [bank, 2_000_000_000, 0],
    ['5113', 0, 2_000_000_000],
  ]);
  const q: Record<string, string> = {};
  for (const [quarter, date, amount, paidOn] of [
    ['Q1', '2026-03-31', 10, '2026-04-20'],
    ['Q2', '2026-06-30', 10, '2026-07-25'],
    ['Q3', '2026-09-30', 15, q3Paid],
    ['Q4', q4Date, 20, q4Paid],
  ] as [string, string, number, string | null][]) {
    q[quarter] = await je(fyo, date, [
      ['821', amount * 1e6, 0],
      ['3334', 0, amount * 1e6],
    ]);
    if (paidOn)
      await je(fyo, paidOn, [
        ['3334', amount * 1e6, 0],
        [bank, 0, amount * 1e6],
      ]);
  }
  return { fyo, bank, q };
}

const issueOf = (r: Any) =>
  r.issues.filter((i: Any) => i.code === FIRST_YEARS_CODE);
const read = async (fyo: Fyo, tool: string, input: Any): Promise<Any> =>
  (await invokeAgentTool(fyo, tool, input)).result;
const asksOf = (r: Any) =>
  [...r.obligations, ...r.credits, ...r.unknown]
    .filter((o: Any) =>
      (o.ask ?? []).some((a: string) => a.startsWith('First registered in'))
    )
    .map((o: Any) => o.id);

test('first three years: the return, the quarters and the calendar ask', async (t) => {
  const { fyo } = await year2026();
  const ret = await read(fyo, 'get_cit_return', { year: 2026 });
  const [issue, ...more] = issueOf(ret);
  t.deepEqual([issue.registeredFrom, issue.year, more], [2023, 2026, []]);
  for (const said of [
    'first registered in 2023 or later?',
    'for 2026:',
    '198/2025/QH15 Art. 10(4)',
    'Art. 7(3), 7(5) and 16(2)',
    'merger, consolidation, division, split, change of owner',
    'dissolved less than 12 months',
    'never say that the company is exempt',
  ])
    t.ok(issue.message.includes(said), said);
  t.equal(
    ret.indicators.find((i: Any) => i.id === 'E1').value,
    '400000000.00',
    'the tax is as before'
  );

  const quarters = await read(fyo, 'get_cit_quarters', {
    year: 2026,
    annualEstimate: '400000000',
  });
  t.equal(issueOf(quarters).length, 1, 'by quarter');
  const short = quarters.issues.find(
    (i: Any) => i.code === 'CIT_PROVISIONAL_SHORT'
  );
  t.ok(
    short.message.includes('exempt for its first three years'),
    'the shortfall names it'
  );
  t.equal(short.shortfall, '285000000.00', '80% of 400m less the 35m paid');

  const calendar = await cal(fyo, '2027-02-10');
  t.deepEqual(asksOf(calendar), ['vn-cit-2026-Q4'], 'the first amount to pay');
  t.ok(byId(calendar)['vn-cit-2026-Q4'].ask.includes(firstYearsAsk(2026)));
  t.end();
});

test('first three years: asked behind what is owed from before too', async (t) => {
  const { fyo } = await year2026();
  await je(fyo, '2025-12-31', [
    ['821', 50_000_000, 0],
    ['3334', 0, 50_000_000],
  ]);
  const calendar = await cal(fyo, '2027-02-10');
  const older = calendar.obligations.filter(
    (o: Any) => o.kind === 'CIT' && Number(o.unpaid) > 0
  );
  t.equal(older.length, 1, 'the case: tax from before, still to pay');
  const asked = asksOf(calendar);
  t.equal(asked.length, 1, 'asked once');
  t.notEqual(asked[0], older[0]?.id, 'on this year’s tax');
  t.end();
});

test('first three years: a year without tax, and what is all paid', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-02-10', [
    ['6422', 5_000_000, 0],
    [bank, 0, 5_000_000],
  ]);
  const ret = await read(fyo, 'get_cit_return', { year: 2026 });
  t.equal(issueOf(ret).length, 1, 'the return of a loss asks too');
  const none = await read(fyo, 'get_cit_quarters', { year: 2026 });
  t.equal(issueOf(none).length, 0, 'the quarters: nothing to pay or set aside');
  t.deepEqual(asksOf(await cal(fyo, '2027-02-10')), [], 'nor the calendar');
  const next = await read(fyo, 'get_cit_quarters', {
    year: 2027,
    annualEstimate: '10000000',
  });
  t.equal(issueOf(next)[0]?.registeredFrom, 2024, 'the year is worked out');
  t.end();
});

test('first three years: a cooperative is not a company', async (t) => {
  const { fyo } = await year2026({ organizationType: 'cooperative' });
  const ret = await read(fyo, 'get_cit_return', { year: 2026 });
  t.equal(issueOf(ret).length, 0, 'the return');
  const quarters = await read(fyo, 'get_cit_quarters', { year: 2026 });
  t.equal(issueOf(quarters).length, 0, 'the quarters');
  t.deepEqual(asksOf(await cal(fyo, '2027-02-10')), [], 'the calendar');
  t.end();
});

test('first three years: what an exempt year means for a loss', async (t) => {
  for (const [organizationType, before, isSaid] of [
    [null, 2_000_000_000, true],
    // Not asked about its first years: only with the warning on last year.
    ['cooperative', 2_000_000_000, false],
    ['cooperative', 500_000_000, true],
  ] as const) {
    const fyo = await newCompany(
      organizationType
        ? { organizationType }
        : { chartOfAccounts: VN_CHART, currency: 'VND' }
    );
    const bank = await bankOf(fyo);
    await je(fyo, '2025-02-10', [
      [bank, before, 0],
      ['5113', 0, before],
    ]);
    await je(fyo, '2026-02-10', [
      ['6422', 5_000_000, 0],
      [bank, 0, 5_000_000],
    ]);
    const ret = await read(fyo, 'get_cit_return', { year: 2026 });
    const loss = ret.issues.find((i: Any) => i.code === 'CIT_LOSS_YEAR');
    t.equal(
      loss?.message.includes('If this year is exempt from the tax'),
      isSaid,
      `${organizationType ?? 'company'}, ${before} the year before`
    );
  }
  t.end();
});

test('first three years: the page says what the agent is told', (t) => {
  const plain = (s: string) => s.replace(/’/g, "'");
  const en = plain(
    readFileSync(join(__dirname, '../../ui/src/locales/en.ts'), 'utf8')
  );
  const wordsOf = (key: string) =>
    (en.match(new RegExp(`'citFirstYears.${key}': '(.*)',`))?.[1] ?? '')
      .replace('{from}', '2023')
      .replace('{year}', '2026');
  const { message } = firstYearsIssue(2026);
  t.ok(message.startsWith(wordsOf('question')) && wordsOf('question'), 'asks');
  for (const sentence of wordsOf('text').split(/(?<=\.) /))
    t.ok(
      message.includes(sentence.replace(/\.$/, '')) ||
        /Ask your accountant/.test(sentence),
      sentence
    );
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  for (const fyo of opened) await fyo.close();
  t.end();
});
