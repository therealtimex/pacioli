/**
 * Issue 277: once earlier losses are taken off, the year's tax can be less than
 * the quarters set aside. The tax calendar then says so beside what is still
 * unpaid of them, so that nobody pays tax that isn't owed. The books' amounts
 * stay. Every name and amount is made up.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import { dateFromISO } from '../money';
import { taxCalendar } from '../finance/taxCalendar';
import { setCitReturnChoices } from '../citReturnChoices';
import { EARLIER_QUESTIONS, earlierYears } from '../earlierReturns';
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

/** 2025's return showed `loss`; nothing was taken off before. */
const enter = (fyo: Fyo, loss: string) =>
  setCitReturnChoices(fyo, {
    year: '2026',
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    reason: 'synthetic',
    earlierReturns: {
      returns: earlierYears(2026).map((y) => ({
        year: String(y),
        filed: 'filed',
        c1: y === 2025 ? `-${loss}` : '0',
      })),
      answers: EARLIER_QUESTIONS.map((question) => ({
        question,
        answer: 'no',
      })),
    },
  } as Any);
const said = (r: Any) =>
  r.obligations.flatMap((o: Any) =>
    (o.ask ?? [])
      .filter((a: string) => a.startsWith('The income tax return for'))
      .map((a: string) => [o.id, a])
  );

test('277: less tax than the quarters set aside', async (t) => {
  const { fyo, bank } = await year2026();
  const result = async () =>
    ((await invokeAgentTool(fyo, 'get_cit_return', { year: 2026 })) as Any)
      .result.result;
  const before = await cal(fyo, '2027-02-10');
  t.deepEqual(said(before), [], 'nothing to say while the tax is more');
  t.deepEqual(await result(), { kind: 'payable', amount: '365000000.00' });

  await enter(fyo, '1900000000');
  t.deepEqual(await result(), { kind: 'overpaid', amount: '15000000.00' });
  const after = await cal(fyo, '2027-02-10');
  const [[id, words] = [], ...more] = said(after);
  t.deepEqual([id, more], ['vn-cit-2026-Q4', []], 'once, on what is unpaid');
  t.match(words ?? '', /gives 20000000\.00 of tax, 35000000\.00 less than/);
  t.match(
    words ?? '',
    /The last day to pay for the four quarters was 2027-02-01, and interest may/
  );
  const q4 = byId(after)['vn-cit-2026-Q4'];
  t.deepEqual(
    [q4.unpaid, q4.status],
    [
      byId(before)['vn-cit-2026-Q4'].unpaid,
      byId(before)['vn-cit-2026-Q4'].status,
    ],
    'the books are as they were'
  );
  t.equal(byId(after)['vn-cit-final-2026'].amount, '0.00', 'nothing more');

  await je(fyo, '2027-02-05', [
    ['3334', 20_000_000, 0],
    [bank, 0, 20_000_000],
  ]);
  t.deepEqual(said(await cal(fyo, '2027-02-10')), [], 'nor when all is paid');
  t.end();
});

test('277: an overdue quarter goes by the fourth quarter’s last day', async (t) => {
  const { fyo } = await year2026({}, '2026-12-30', null, null);
  await enter(fyo, '1900000000');
  const early =
    /Ask your accountant now how much, and pay what is owed by 2027-02-01 at the latest: by then the four quarters together have to reach 80% of the year's tax, or interest runs on what is missing\. What was set aside/;
  const late =
    /The last day to pay for the four quarters was 2027-02-01, and interest may be running on what is owed: ask your accountant now how much that is\. What was set aside/;
  for (const [day, own, other] of [
    ['2027-01-15', early, late],
    ['2027-02-01', early, late],
    ['2027-02-02', late, early],
  ] as const) {
    const r = await cal(fyo, day);
    const [[id, words] = [], ...more] = said(r);
    t.deepEqual([id, more], ['vn-cit-2026-Q3', []], `${day}: the first unpaid`);
    t.ok(byId(r)[id ?? '']?.date.used < day, 'the case: its own day is past');
    t.match(words ?? '', own, day);
    t.doesNotMatch(words ?? '', other, `${day}: only one of the two`);
  }
  t.end();
});

test('277: an overpayment of the year before is no part of it', async (t) => {
  const { fyo, bank } = await year2026();
  await je(fyo, '2025-12-20', [
    ['3334', 50_000_000, 0],
    [bank, 0, 50_000_000],
  ]);
  // 1.75 billion off leaves 50 million of tax; 55 were set aside.
  await enter(fyo, '1750000000');
  const [[, words] = []] = said(await cal(fyo, '2027-02-10'));
  t.match(words ?? '', /gives 50000000\.00 of tax, 5000000\.00 less than/);
  // 1.7 billion off: 60 million, more than was set aside, and [G1] covers it.
  await enter(fyo, '1700000000');
  const ret = (await invokeAgentTool(fyo, 'get_cit_return', {
    year: 2026,
  })) as Any;
  t.equal(ret.result.result.kind, 'overpaid', 'the case: [G1] is there');
  t.deepEqual(said(await cal(fyo, '2027-02-10')), [], 'nothing to say then');
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  for (const fyo of opened) await fyo.close();
  t.end();
});
