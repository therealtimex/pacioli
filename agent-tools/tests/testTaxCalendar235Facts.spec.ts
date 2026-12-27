/**
 * Issue 235 round 1: get_tax_calendar's missing facts and edge cases
 * (02-spec-tax-cash.md §5.1, §5.4, §8; acceptance check 10), each on its own
 * synthetic company, posted directly (rule 9: every name and amount made up).
 *
 * - Vietnam, VND: a June 2026 sale (before the 2026-07 rules: date none),
 *   a payroll whose insurance is overdue, and a credit carried forward.
 * - Vietnam, books in USD with no VND rates: CIT is unknown with
 *   VND_RATE_MISSING, and the answer is given.
 * - Vietnam with a fiscal year from 1 April: both CIT lines unknown with
 *   CIT_RETURN_CALENDAR_YEAR_ONLY.
 * - A country with no rules: its liability tax accounts, undated.
 * - No fiscal year: NO_FISCAL_YEAR.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { dateFromISO } from '../money';
import { VN_CHART } from 'tests/vietnam';
import { closeCore, resolveSetupWizardOptions } from 'server/core';
import { AgentToolError } from '../errors';
import { taxCalendar } from '../finance/taxCalendar';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];

async function newCompany(o: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Dữ Kiện',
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
async function je(fyo: Fyo, date: string, lines: [string, number, number][]) {
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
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

test('Vietnam: a period before the rules, overdue insurance', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const bank = await bankOf(fyo);
  // June 2026: 10m of output VAT by journal entry (a period before the
  // 2026-07 rules), never paid.
  await je(fyo, '2026-06-15', [
    [bank, 110_000_000, 0],
    ['5113', 0, 100_000_000],
    ['33311', 0, 10_000_000],
  ]);
  // A September payroll: 6m of insurance on 3383.
  await je(fyo, '2026-09-30', [
    ['6421', 106_000_000, 0],
    ['3341', 0, 100_000_000],
    ['3383', 0, 6_000_000],
  ]);
  const r = await cal(fyo, '2026-11-05');
  const o = byId(r);
  const june = o['vn-vat-2026-06'];
  t.deepEqual(
    [june?.amount, june?.method, june?.date.basis, june?.date.reason],
    ['10000000.00', 'ledgerMovement', 'none', 'rule in force from 2026-07-01'],
    'June: the ledger’s amount, no date'
  );
  const ins = o['vn-insurance-2026-09'];
  t.deepEqual(
    [ins?.status, ins?.overdueSince, ins?.date.used, ins?.unpaid],
    ['overdue', '2026-10-31', '2026-10-31', '6000000.00'],
    'September insurance was due 31 October: overdue on 5 November'
  );
  t.equal(r.totals.overdue, '6000000.00', 'the overdue total');
  t.equal(
    byId(await cal(fyo, '2026-10-31'))['vn-insurance-2026-09'].status,
    'unpaid',
    'on its due day it is not yet overdue'
  );
  t.ok(
    r.lateCharges.some(
      (l: Any) => l.kinds.includes('insurance') && /0\.03%/.test(l.rate)
    ),
    'the late charge as a rate with its source'
  );
  // December so far: 20m more input than output, a credit.
  await je(fyo, '2026-12-05', [
    ['1331', 20_000_000, 0],
    [bank, 0, 20_000_000],
  ]);
  const d = await cal(fyo, '2026-12-10');
  t.ok(
    d.credits.some(
      (c: Any) => c.id === 'vn-vat-2026-12' && c.status === 'credit'
    ),
    'a period in credit is listed as a credit, never cash'
  );
  const tie = d.ties.find((x: Any) => x.queue === 'vn-vat');
  t.deepEqual(
    [tie.balance, tie.unpaid, tie.difference],
    ['-10000000.00', '-10000000.00', '0.00'],
    'the VAT tie: June owed 10 less the credit 20'
  );
  t.end();
});

test('Vietnam, books in USD: VND_RATE_MISSING is an unknown item', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'USD' });
  const bank = await bankOf(fyo);
  await je(fyo, '2026-09-30', [
    ['821', 500, 0],
    ['3334', 0, 500],
  ]);
  await je(fyo, '2026-10-10', [
    ['3334', 300, 0],
    [bank, 0, 300],
  ]);
  const r = await cal(fyo, '2026-10-15');
  const cit = r.unknown.find((x: Any) => x.kind === 'CIT provisional');
  t.equal(cit?.code, 'VND_RATE_MISSING', 'CIT unknown, naming the code');
  t.ok(Array.isArray(r.obligations), 'the answer is given');
  t.end();
});

test('Vietnam, a fiscal year from 1 April: both CIT lines unknown', async (t) => {
  const fyo = await newCompany({
    chartOfAccounts: VN_CHART,
    currency: 'VND',
    fiscalYearStart: '2026-04-01',
  });
  const r = await cal(fyo, '2026-10-15');
  const codes = r.unknown
    .filter((x: Any) => x.kind.startsWith('CIT'))
    .map((x: Any) => [x.kind, x.code]);
  t.deepEqual(
    codes,
    [
      ['CIT provisional', 'CIT_RETURN_CALENDAR_YEAR_ONLY'],
      ['CIT final', 'CIT_RETURN_CALENDAR_YEAR_ONLY'],
    ],
    'both, with the reason'
  );
  t.end();
});

test('a country with no rules: its liability tax accounts, undated', async (t) => {
  const fyo = await newCompany({
    country: 'India',
    chartOfAccounts: 'India - Chart of Accounts',
    companyName: 'Example Traders (synthetic)',
  });
  const taxAcc = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', accountType: 'Tax', isGroup: false },
    })) as { name: string }[]
  )[0]?.name;
  t.ok(taxAcc, `a liability tax account: ${taxAcc}`);
  const bank = await bankOf(fyo);
  await je(fyo, '2026-05-10', [
    [bank, 1900, 0],
    [taxAcc, 0, 1900],
  ]);
  const r = await cal(fyo, '2026-06-01');
  const o = r.obligations.find((x: Any) => x.label === taxAcc);
  t.deepEqual(
    [o?.amount, o?.date.basis, /no tax calendar/.test(o?.date.reason)],
    ['1900.00', 'none', true],
    'its balance, with no date'
  );
  const others = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', accountType: 'Tax', isGroup: false },
    })) as { name: string }[]
  ).filter((a) => a.name !== taxAcc);
  t.ok(
    others.length,
    `${others.length} more tax accounts, with nothing on them`
  );
  t.deepEqual(
    [...r.obligations, ...r.credits, ...r.unknown].map((x: Any) => x.label),
    [taxAcc],
    'and none of those is named'
  );
  t.end();
});

test('no fiscal year: NO_FISCAL_YEAR', async (t) => {
  const fyo = await newCompany({ chartOfAccounts: VN_CHART, currency: 'VND' });
  const [row] = (await fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await fyo.db.delete('SingleValue', row.name);
  try {
    await cal(fyo, '2026-10-15');
    t.fail('answered');
  } catch (e) {
    t.deepEqual(
      [(e as AgentToolError).code, (e as Any).details?.sourceCode],
      ['BUSINESS_RULE_VIOLATION', 'NO_FISCAL_YEAR']
    );
  }
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  for (const fyo of opened) await fyo.close();
  t.end();
});
