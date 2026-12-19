/**
 * Issue 243, piece 1 (team/task/vn11/243/PLAN.md, lead's OK): four verified
 * charts kept capital or reserves outside Equity, so a new company's
 * balance sheet counted them as debt (or, in Guatemala, as a negative
 * asset). New companies now get them under an Equity root:
 * - Singapore: Liabilities > Capital Account is gone; Share Capital (Equity)
 *   covers Shareholder Funds, and Reserves and Surplus is under Equity;
 * - India: Capital Account (Shareholders Funds, Reserves and Surplus) is its
 *   own Equity root;
 * - Switzerland: 28-Equity (Legal Entities) is its own Equity root (setup
 *   doesn't offer the Swiss chart today, getCOAList; the last test reads
 *   its file);
 * - Guatemala: Patrimonio is typed Equity, not Asset.
 * India's Schedule III counts Capital Account once whether it sits under
 * Equity (set up since) or under Liabilities (set up before: existing
 * companies keep their chart). Every verified chart keeps its capital,
 * reserves and retained earnings under Equity.
 * All company names and figures are made up (shared rule 9).
 */
import { readdirSync, readFileSync } from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { je, read } from './companyL241';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BANK = 'Sample Bank 243';

async function company(country: string, chartOfAccounts: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Equity Charts Co',
    bankName: BANK,
    country,
    chartOfAccounts,
    fiscalYearStart: country === 'India' ? '2026-04-01' : '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

const rootOf = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['rootType'],
      filters: { name },
    })) as { rootType: string }[]
  )[0]?.rootType ?? null;

const CASES: [
  country: string,
  chart: string,
  capital: string,
  reserve: string,
  gone: string[]
][] = [
  [
    'Singapore',
    'Singapore - Chart of Accounts',
    'Share Capital',
    'Reserves and Surplus',
    ['Shareholder Funds', 'Capital Account'],
  ],
  [
    'India',
    'India - Chart of Accounts',
    'Shareholders Funds',
    'Reserves and Surplus',
    [],
  ],
  ['Guatemala', 'Guatemala - Cuentas', 'Capital', 'Utilidades Retenidas', []],
];

for (const [country, chart, capital, reserve, gone] of CASES)
  test(`${country}, a new company: capital and reserves are equity on the balance sheet`, async (t) => {
    const fyo = await company(country, chart);
    try {
      t.deepEqual(
        [await rootOf(fyo, capital), await rootOf(fyo, reserve)],
        ['Equity', 'Equity'],
        `${capital} and ${reserve} under Equity`
      );
      for (const name of gone)
        t.equal(await rootOf(fyo, name), null, `no ${name}`);
      const date = country === 'India' ? '2026-05-04' : '2026-02-02';
      await je(fyo, date, [
        [BANK, '1200', 0],
        [capital, 0, '1000'],
        [reserve, 0, '200'],
      ]);
      const bs = await read(fyo, 'get_balance_sheet', { date });
      t.deepEqual(
        [bs.totalAsset, bs.totalLiability, bs.totalEquity, bs.balanced],
        ['1200.00', '0.00', '1200.00', true],
        'assets 1,200 = liabilities 0 + equity 1,200'
      );
      t.deepEqual(
        bs.equity.accounts
          .filter((r: Any) => [capital, reserve].includes(r.account))
          .map((r: Any) => r.account)
          .sort(),
        [capital, reserve].sort(),
        'both listed under equity'
      );
    } finally {
      await fyo.close();
    }
  });

/** India's Schedule III, I.1, for a company with 1,000 capital and 200 reserves. */
async function scheduleIII(fyo: Fyo) {
  await je(fyo, '2026-05-04', [
    [BANK, '1200', 0],
    ['Shareholders Funds', 0, '1000'],
    ['Reserves and Surplus', 0, '200'],
  ]);
  const bs = await read(fyo, 'get_statutory_form', {
    form: 'IN-SCH3-BS',
    asOf: '2027-03-31',
  });
  const cur = (code: string) =>
    Number(bs.lines.find((l: Any) => l.code === code).amounts.current);
  return [
    ['I.1.a', 'I.1.b', 'I.T', 'II.T'].map(cur),
    bs.checks.map((c: Any) => c.ties),
  ];
}

test('India Schedule III: Capital Account counts once, set up since (Equity) or before (Liabilities)', async (t) => {
  const since = await company('India', 'India - Chart of Accounts');
  const before = await company('India', 'India - Chart of Accounts');
  try {
    t.deepEqual(
      await scheduleIII(since),
      [[1000, 200, 1200, 1200], [true]],
      'set up since: share capital 1,000, reserves 200, equal to the assets'
    );
    // A company set up before keeps Capital Account under Liabilities.
    await before.db.update('Account', {
      name: 'Capital Account',
      parentAccount: 'Source of Funds (Liabilities)',
      rootType: 'Liability',
    });
    for (const name of ['Shareholders Funds', 'Reserves and Surplus'])
      await before.db.update('Account', { name, rootType: 'Liability' });
    t.equal(await rootOf(before, 'Reserves and Surplus'), 'Liability');
    t.deepEqual(
      await scheduleIII(before),
      [[1000, 200, 1200, 1200], [true]],
      'set up before: the same lines'
    );
  } finally {
    await since.close();
    await before.close();
  }
});

test('every verified chart keeps capital, reserves and retained earnings under Equity', (t) => {
  // Names that are equity in every chart that has them (the start of the
  // name: "180-Unpaid Share Capital" is an asset, and rightly).
  const EQUITY =
    /^(\d+-)?(share capital|shareholders? funds|reserves and surplus|retained earnings|capital account|patrimonio|capital$|equity( \(|$)|utilidades retenidas)/i;
  const dir = path.join(__dirname, '..', '..', 'fixtures', 'verified');
  const outside: string[] = [];
  let seen = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as Any;
    const walk = (node: Any, root: string | undefined, at: string) => {
      for (const [name, child] of Object.entries(node)) {
        if (!child || typeof child !== 'object') continue;
        const rootType = (child as Any).rootType ?? root;
        if (EQUITY.test(name.trim())) {
          seen++;
          if (rootType !== 'Equity')
            outside.push(`${file}: ${at}${name} (${rootType})`);
        }
        walk(child, rootType, `${at}${name} > `);
      }
    };
    walk(pack.tree ?? pack, undefined, '');
  }
  t.ok(seen >= 20, `${seen} such accounts read`);
  t.deepEqual(outside, [], 'none outside Equity');
  t.end();
});
