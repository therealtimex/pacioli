/**
 * Pacioli (core r112; plan team/core-dev/plan-setup-one-transaction.md, the
 * lead's GO): a new company's records are written in one transaction.
 * setupInstance's steps from the settings to setupComplete run inside
 * withDbTransaction; creating the file, its tables, the patches and the
 * instance's own rows (initializeDatabase) stay before it.
 *
 * - A failure halfway leaves no records: no accounts, no currencies, no
 *   company settings (before: 137 accounts and 148 currencies stayed).
 * - The server's createCompany still moves the failed file aside; it now
 *   holds no company.
 * - Q1 (words only): at boot, a file a crashed setup left (its tables, no
 *   accounts) is named in words with what to do; it is never deleted or
 *   moved (opening it runs the migration, as for any file). A file with records whose setup didn't finish reads as before.
 * - The gate: five companies' rows are byte for byte as before (a digest
 *   recorded at e55daf07, before the change).
 *
 * Synthetic names only (rule 9).
 */
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import * as naming from 'fyo/model/naming';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import { AccountingSettings } from 'models/baseModels/AccountingSettings/AccountingSettings';
import setupInstance from 'setup/setupInstance';
import { initializeInstance } from 'setup/initialization';
import { getTestFyo } from 'tests/helpers';
import withdrawnFixture from '../../fixtures/withdrawnCurrencies.json';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-setup112-'));
let seq = 0;
const fresh = (tag: string) => path.join(dir, `${tag}-${++seq}.db`);

/** What a file holds, read on a connection of its own. */
async function holds(file: string) {
  const fyo = getTestFyo();
  await fyo.db.connectToDatabase(file);
  const count = async (schema: string) =>
    (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
  const out = {
    accounts: await count('Account'),
    currencies: await count('Currency'),
    numberSeries: await count('NumberSeries'),
    companyName:
      ((await fyo.getValue('AccountingSettings', 'companyName')) as
        | string
        | undefined) ?? null,
    setupComplete: !!(await fyo.getValue(
      'AccountingSettings',
      'setupComplete'
    )),
  };
  await fyo.close();
  return out;
}

const EMPTY = {
  accounts: 0,
  currencies: 0,
  numberSeries: 0,
  companyName: null,
  setupComplete: false,
};

async function vnOptions(name: string) {
  return resolveSetupWizardOptions(getTestFyo(), {
    companyName: name,
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
  } as NewCompanyOptions);
}

/** Runs `fn` with a late setup step (the number series) failing. */
async function numberSeriesFailing<T>(fn: () => Promise<T>): Promise<T> {
  const mod = naming as Any;
  const real = mod.createNumberSeries;
  mod.createNumberSeries = () =>
    Promise.reject(new Error('synthetic failure in the number series'));
  try {
    return await fn();
  } finally {
    mod.createNumberSeries = real;
  }
}

async function message(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return '(no error)';
  } catch (e) {
    return String((e as Error).message);
  }
}

test('a failure halfway (the type and the chart disagree, after the chart is written): the file holds no records', async (t) => {
  const file = fresh('type');
  const fyo = getTestFyo();
  const options = await vnOptions('Half (synthetic)');
  const m = await message(
    setupInstance(file, { ...options, organizationType: 'tt99' } as Any, fyo)
  );
  await fyo.close();
  t.ok(m.startsWith('chartOfAccounts:'), `refused as before (${m})`);
  t.deepEqual(
    await holds(file),
    EMPTY,
    'no accounts, currencies, settings or series (before: 137 accounts, 148 currencies, the company name)'
  );
  t.end();
});

test('a failure in a late step (the number series): everything before it is undone too', async (t) => {
  const file = fresh('late');
  const fyo = getTestFyo();
  const options = await vnOptions('Late (synthetic)');
  const m = await numberSeriesFailing(() =>
    message(setupInstance(file, options, fyo))
  );
  await fyo.close();
  t.equal(m, 'synthetic failure in the number series', 'the error is rethrown');
  t.deepEqual(await holds(file), EMPTY, 'no records');
  t.end();
});

test('a failure in the last step (setupComplete itself): no records either', async (t) => {
  const file = fresh('last');
  const fyo = getTestFyo();
  const options = await vnOptions('Last (synthetic)');
  const proto = AccountingSettings.prototype as Any;
  const real = proto.setAndSync;
  proto.setAndSync = function (this: Any, ...args: Any[]) {
    if (args[0] === 'setupComplete')
      return Promise.reject(new Error('synthetic failure at setupComplete'));
    return real.apply(this, args);
  };
  let m: string;
  try {
    m = await message(setupInstance(file, options, fyo));
  } finally {
    proto.setAndSync = real;
  }
  await fyo.close();
  t.equal(m, 'synthetic failure at setupComplete', 'rethrown');
  t.deepEqual(await holds(file), EMPTY, 'no records');
  t.end();
});

test("the server's createCompany: the failed file is moved aside, as before, and holds no company", async (t) => {
  const sub = fs.mkdtempSync(path.join(dir, 'server-'));
  const file = path.join(sub, 'company.db');
  const m = await numberSeriesFailing(() =>
    message(
      openCompanyFyo(file, {
        companyName: 'Server Half (synthetic)',
        bankName: 'Synthetic Bank',
        country: 'United States',
      } as NewCompanyOptions)
    )
  );
  t.equal(m, 'synthetic failure in the number series', 'rethrown');
  t.notOk(fs.existsSync(file), 'the path is free');
  const aside = fs
    .readdirSync(sub)
    .filter((f) => f.startsWith('company.db.failed-'));
  t.equal(aside.length, 1, 'one file moved aside');
  t.deepEqual(
    await holds(path.join(sub, aside[0])),
    EMPTY,
    'it holds no records'
  );
  t.end();
});

test('Q1: at boot, a file a crashed setup left (tables, no company) is named in words; it is not moved or deleted', async (t) => {
  // What a crash mid-setup leaves now: initializeDatabase's file (its
  // tables and the instance's own rows), the records rolled back.
  const file = fresh('crashed');
  const made = getTestFyo();
  await initializeInstance(file, true, 'us', made);
  await made.close();
  const m = await message(openCompanyFyo(file));
  t.equal(
    m,
    `${file} was left by a company setup that didn't finish: it holds no company (no accounts). ` +
      "Pacioli doesn't move or delete it. Move it aside or delete it yourself, then start again to create the company at this path, " +
      'or point PACIOLI_DB at a new path.',
    `in words (${m})`
  );
  // Opening runs the migration as for any file (it writes to it); the
  // file isn't moved or deleted.
  t.ok(fs.existsSync(file), 'the file is where it was');
  t.end();
});

test('a file with records whose setup did not finish (from before) reads as before', async (t) => {
  const file = fresh('records');
  const fyo = getTestFyo();
  await setupInstance(file, await vnOptions('Records (synthetic)'), fyo);
  await fyo.singles.AccountingSettings!.setAndSync('setupComplete', false);
  await fyo.close();
  t.equal(
    await message(openCompanyFyo(file)),
    `${file} exists but its company setup is not complete. ` +
      'Point PACIOLI_DB at a new path to create a company, or open this file in the desktop app.',
    'the words as before'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* The gate: five companies' rows as before                            */
/* ------------------------------------------------------------------ */

const CASES: [string, Record<string, unknown>][] = [
  ['us-standard', { country: 'United States' }],
  ['us-nonprofit', { country: 'United States', organizationType: 'nonprofit' }],
  ['vn-tt133', { country: 'Vietnam' }],
  ['vn-tt99', { country: 'Vietnam', organizationType: 'tt99' }],
  ['india', { country: 'India' }],
];

/**
 * Every table's rows, sorted, but created/modified, a child row's random
 * name and the instance's random ids (instanceId, deviceId).
 */
async function digest(
  fyo: Fyo,
  without: string[] = [],
  withoutColumns: string[] = [],
  actualCurrencies = false,
  actual243 = false
): Promise<string> {
  const tables = Object.values(fyo.schemaMap)
    .filter((s) => s && !s.isSingle && !s.isAbstract)
    // Issue 220 adds an empty provenance table. Keep historical row digests
    // comparable; its presence and emptiness are asserted in the gate below.
    .filter((s) => !without.includes(s!.name) && s!.name !== 'DonorSettlementPurpose')
    .map((s) => s!.name)
    .sort();
  const hash = createHash('sha256');
  for (const table of tables) {
    const rows = (await fyo.db
      .getAllRaw(table, { fields: ['*'] })
      .catch(() => null)) as Record<string, unknown>[] | null;
    if (!rows) continue;
    // cur1 (#168): the gates recorded before it read the Currency rows
    // setup wrote then; GATE_CUR1 reads today's.
    // Issue 243: every gate here was recorded before India's chart moved
    // Capital Account under Equity; they read the rows setup wrote then.
    // GATE_243 reads today's.
    const all =
      table === 'Currency' && !actualCurrencies
        ? currenciesBeforeCur1(rows)
        : table === 'Account' && !actual243
        ? accountsBefore243(rows)
        : rows;
    // in2a (#120) adds exactly one named patch record and UOM.uneceCode.
    // Project only those additions for the historical fingerprints below;
    // their actual presence/defaults are asserted separately for every case.
    const kept = all.filter((r) => {
      // Sweep 12-19: a new company records its chosen chart in a SingleValue.
      // Keep the historical gates over the rows they originally covered;
      // testCompanySetup separately asserts the new chart value.
      if (
        table === 'SingleValue' &&
        ['instanceId', 'deviceId', 'chartOfAccounts'].includes(String(r.fieldname))
      ) return false;
      // Issues 184, 279, 289, 298, 299, 390, 379 and 423 add one patch record each, and nothing else.
      return !(
        table === 'PatchRun' &&
        [
          'invoiceNowStored120',
          'stockDatesByDay184',
          'vatMovesNotPaid279',
          'vatReturnRules289',
          'vatReturnRules299',
          'vatReturnRules298',
          'vatReturnRules390',
          'vatReturnRules391',
          'otherGoodsAsked379',
          'worthAloneSaid380',
          'returnsWorked426',
          // Issue 418: its record only; a new file has no reversal to put right.
          'reversalDays',
          'vatReturnRules423',
          'vatReturnWaits',
          'vatUnpaidCarried',
          'vatBelow33311',
          'goodsBackSaid425',
        ].includes(String(r.name))
      );
    });
    const lines = kept
      .map((r) => {
        const o: Record<string, unknown> = {};
        for (const k of Object.keys(r).sort())
          if (
            k !== 'created' &&
            k !== 'modified' &&
            !(table === 'UOM' && k === 'uneceCode') &&
            !withoutColumns.includes(k) &&
            !(k === 'name' && 'parent' in r)
          )
            o[k] = r[k];
        return JSON.stringify(o);
      })
      .sort();
    hash.update(`${table}\n${lines.join('\n')}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * task cur1 (#168): setup's Currency records follow countryInfo, which now
 * gives 18 codes it didn't (the withdrawn codes' replacements and the
 * currencies of the countries that had none) and no longer the 12 withdrawn
 * ones. No other record changed. For the gates recorded before, the rows
 * are put back as setup wrote them then: the 18 left out, the 12 rebuilt
 * from fixtures/withdrawnCurrencies.json (countryInfo's former fields, as
 * setupInstance's createCurrencyRecords read them).
 */
const CUR1_ADDED = [
  'AZN', 'BYN', 'CDF', 'ETB', 'MGA', 'MRU', 'MZN', 'PAB', 'SDG',
  'SLE', 'SSP', 'STN', 'TJS', 'TMT', 'VES', 'XCG', 'XPF', 'ZWG',
];
const CUR1_WITHDRAWN = withdrawnFixture.withdrawnCurrencies as Record<
  string,
  {
    currency_fraction?: string;
    currency_fraction_units?: number;
    currency_symbol?: string;
  }
>;
function currenciesBeforeCur1(
  rows: Record<string, unknown>[]
): Record<string, unknown>[] {
  const kept = rows.filter((r) => !CUR1_ADDED.includes(String(r.name)));
  const template = kept[0] ?? {};
  const back = Object.entries(CUR1_WITHDRAWN).map(([name, old]) => ({
    ...template,
    name,
    fraction: old.currency_fraction ?? '',
    fractionUnits: old.currency_fraction_units ?? 100,
    // As stored: setup's 0.01 default, a Float column read as text.
    smallestValue: '0.01000000000',
    symbol: old.currency_symbol ?? '',
  }));
  return [...kept, ...back];
}

/**
 * Issue 243 (#243 piece 1): India's chart has Capital Account (Shareholders
 * Funds, Reserves and Surplus) as its own Equity root; before, it was under
 * "Source of Funds (Liabilities)", rootType Liability. No other record
 * changed. The gates, all recorded before, read the three rows as setup
 * wrote them then. The new placement is tested in
 * agent-tools/tests/testEquityCharts243.spec.ts.
 */
const INDIA_CAPITAL = ['Capital Account', 'Shareholders Funds', 'Reserves and Surplus'];
function accountsBefore243(
  rows: Record<string, unknown>[]
): Record<string, unknown>[] {
  if (!rows.some((r) => r.name === 'Shareholders Funds')) return rows;
  return rows.map((r) =>
    !INDIA_CAPITAL.includes(String(r.name))
      ? r
      : {
          ...r,
          rootType: 'Liability',
          ...(r.name === 'Capital Account'
            ? { parentAccount: 'Source of Funds (Liabilities)' }
            : {}),
        }
  );
}

/** Recorded at e55daf07 (before the change), in both zones. */
const GATE: Record<string, string> = {
  'us-standard': '200d2020448945a7',
  'us-nonprofit': 'be512098b1550403',
  'vn-tt133': 'c8f02250776eaadb',
  'vn-tt99': 'fcc3310b60bb5293',
  india: '1c01140a53ba8aac',
};
/**
 * core r115 (#100 P1) adds the PartnerShare table, empty at setup: each
 * digest moves only by that table's name. GATE above still holds with it
 * left out (`without`), and these are the digests with it.
 */
const GATE_R115: Record<string, string> = {
  'us-standard': '96a9f6b6e5ff3da0',
  'us-nonprofit': '0a085159086aefd3',
  'vn-tt133': '12bf7dd16158c7dd',
  'vn-tt99': '3fb91a84279e63ad',
  india: '76584cc13b95a400',
};

/**
 * tools 105-4 (#105) adds Account.form990pfInvestmentShare (the US
 * regional schema), 0 at setup: only the two US digests move, by that
 * column. GATE and GATE_R115 still hold with it left out, and these are
 * the digests with it.
 */
const NEW_COLUMNS_105_4 = ['form990pfInvestmentShare'];
const GATE_105_4: Record<string, string> = {
  ...GATE_R115,
  'us-standard': '8a3e45a131fd219b',
  'us-nonprofit': 'c8c0fbf3a99dfc5f',
};

/**
 * core r133 (#104 P1a) adds the Fund table and Account.fund: on these five
 * companies the table is empty and the column null on every account, so
 * every gate above holds with both left out (checked below), and these
 * are the digests with them.
 */
const P1A_TABLES = ['Fund'];
const P1A_COLUMNS = ['fund'];
/**
 * core r134 (#104 P3a) adds the PropertyUnit and PropertyUnitOwner tables,
 * empty at setup (and SalesInvoice.propertyUnit, which has no rows then):
 * every gate above holds with the two left out (checked below), and these
 * are the digests with them.
 */
const P3A_TABLES = ['PropertyUnit', 'PropertyUnitOwner'];
const GATE_R133: Record<string, string> = {
  'us-standard': 'd9f06a55d75de645',
  'us-nonprofit': 'fff16c5e093bbc7e',
  'vn-tt133': 'e0a6ad5d9204820f',
  'vn-tt99': '2420142b8785459b',
  india: '0288d923c37c5127',
};

const GATE_R134: Record<string, string> = {
  'us-standard': '8df298307007b562',
  'us-nonprofit': 'c1f064fc424f7f89',
  'vn-tt133': 'ffa3f1e1f61ece40',
  'vn-tt99': '64e370bb05ae21e8',
  india: 'dd58e4554bcfd9d4',
};

/**
 * tools 105-3a (#105) adds the InvestmentValuation table, empty at setup:
 * every gate above holds with it left out (checked below), and these are
 * the digests with it.
 */
const NEW_TABLES_105_3A = ['InvestmentValuation'];
const GATE_105_3A: Record<string, string> = {
  'us-standard': 'dc77f04852fd6e18',
  'us-nonprofit': '453956095ffab48e',
  'vn-tt133': 'c9bedd739afcb134',
  'vn-tt99': 'e249cb2efda820d3',
  india: 'c35ea47209d6c127',
};

/**
 * tools #104 P5b adds the Form1120HCount table, empty at setup: every gate
 * above holds with it left out (checked below), and these are the digests
 * with it.
 */
const NEW_TABLES_P5B = ['Form1120HCount'];
const GATE_P5B: Record<string, string> = {
  'us-standard': '3813756e121c42a3',
  'us-nonprofit': '06a99718d4714426',
  'vn-tt133': 'd19fb7fca13315df',
  'vn-tt99': 'bff181f7b955c93a',
  india: 'fa7a224b5b6a4b7e',
};

/**
 * core r139 (#113 C1) adds the CooperativeCharter, CooperativeFund and
 * CooperativeMember tables, empty at setup (and the CooperativeSettings
 * single, unset): every gate above holds with them left out (checked
 * below), and these are the digests with them.
 */
const C1_TABLES = [
  'CooperativeCharter',
  'CooperativeFund',
  'CooperativeMember',
];
const GATE_C1: Record<string, string> = {
  'us-standard': '3c91ef4049023982',
  'us-nonprofit': '6e56d7d38226a707',
  'vn-tt133': '65c6d386f35e5131',
  'vn-tt99': '5d280afc417e4ff8',
  india: '87c337daa70f5642',
};

/**
 * tools 105-5 (#105) adds the Form990PFFigure table, empty at setup: every
 * gate above holds with it left out (checked below), and these are the
 * digests with it.
 */
const NEW_TABLES_105_5 = ['Form990PFFigure'];
const GATE_105_5: Record<string, string> = {
  'us-standard': '3b22d322ad2973a4',
  'us-nonprofit': '38413371824e71c5',
  'vn-tt133': '64eb6279c71c08f4',
  'vn-tt99': '90751c1c6a409faa',
  india: '4e0fd3fbf5c3048c',
};

/**
 * core 105-2a (#105) adds the Grant and GrantEntry tables, empty at setup:
 * every gate above holds with them left out (checked below), and these are
 * the digests with them.
 */
const GRANT_TABLES = ['Grant', 'GrantEntry'];
const GATE_105_2A: Record<string, string> = {
  'us-standard': '770363fb2e47a6d6',
  'us-nonprofit': 'b457039a900d554f',
  'vn-tt133': '48368b3735a99d4f',
  'vn-tt99': '96fedd21963281a3',
  india: '70f606466b970beb',
};

/**
 * core2 r185 (#111 P5) adds the AnnualFiling table, empty at setup, and a
 * journal entry's two remittance columns: every gate above holds with them
 * left out (checked below), and these are the digests with them.
 */
const NEW_TABLES_R185 = ['AnnualFiling'];
const NEW_COLUMNS_R185 = ['profitRemittanceYear', 'remittanceNoticeDate'];
const GATE_R185: Record<string, string> = {
  'us-standard': '770363fb2e47a6d6',
  'us-nonprofit': 'b457039a900d554f',
  'vn-tt133': 'd8665cc19bb65cd3',
  'vn-tt99': '0681d412d30a055d',
  india: '70f606466b970beb',
};

/**
 * task h104 (#104 P3b) adds the AssessmentSchedule and AssessmentRun
 * tables, empty at setup: every gate above holds with them left out
 * (checked below), and these are the digests with them.
 */
const P3B_TABLES = ['AssessmentSchedule', 'AssessmentRun'];
const GATE_P3B: Record<string, string> = {
  'us-standard': '6d2b265406a7e11d',
  'us-nonprofit': '242a4d906fca1624',
  'vn-tt133': '3e573c9515624e3c',
  'vn-tt99': '24109905ee5a2c0c',
  india: 'b91fb7b7b235259f',
};

/**
 * task p123 (#123) adds the PartnershipAllocation table, empty at setup:
 * every gate above holds with it left out (checked below), and these are
 * the digests with it.
 */
const P123_TABLES = ['PartnershipAllocation'];
const GATE_P123: Record<string, string> = {
  'us-standard': '3ca602a3ad9d5054',
  'us-nonprofit': '036093c0f244c153',
  'vn-tt133': '0febf13bb812d300',
  'vn-tt99': 'f7748ab36af186c0',
  india: '59aab3d8d48f2919',
};

/**
 * task v128 (#128) adds the VndRate table (Vietnam only), empty at setup:
 * every gate above holds with it left out (checked below), and these are
 * the digests with it.
 */
const V128_TABLES = ['VndRate'];
const GATE_V128: Record<string, string> = {
  'us-standard': '3ca602a3ad9d5054',
  'us-nonprofit': '036093c0f244c153',
  'vn-tt133': 'f71278ef5b0c0acf',
  'vn-tt99': '10c0b8f6f70b2fbf',
  india: '59aab3d8d48f2919',
};

/**
 * task set2 (#130) adds the CitReturnChoice table (Vietnam only), empty at
 * setup: every gate above holds with it left out (checked below), and
 * these are the digests with it.
 */
const SET2_TABLES = ['CitReturnChoice'];
const GATE_SET2: Record<string, string> = {
  'us-standard': '3ca602a3ad9d5054',
  'us-nonprofit': '036093c0f244c153',
  'vn-tt133': 'a640b4ff05ce480f',
  'vn-tt99': '2952bc6b52d779ac',
  india: '59aab3d8d48f2919',
};

/**
 * task inf0 (#120) adds the InvoiceNowFile table (every country), empty at
 * setup: every gate above holds with it left out (checked below), and
 * these are the digests with it.
 */
const INF0_TABLES = ['InvoiceNowFile'];
const GATE_INF0: Record<string, string> = {
  'us-standard': '64593bebf924da9d',
  'us-nonprofit': 'ea1167c5718ac0a8',
  'vn-tt133': '43886b4f23b18003',
  'vn-tt99': '373d9f5a9c9f4cae',
  india: 'c34e15613a8796be',
};

/**
 * task hh2 (issue 134) adds the HouseholdTaxSetup tables (every country),
 * empty at setup: every gate above holds with them left out (checked
 * below), and these are the digests with them.
 */
const HH2_TABLES = [
  'HouseholdTaxSetup',
  'HouseholdTaxSetupLine',
  'HouseholdTaxSetupAllowance',
];
const GATE_HH2: Record<string, string> = {
  'us-standard': 'b57e7a46eb8a77b4',
  'us-nonprofit': 'fff6021a1d131bf3',
  'vn-tt133': '71ace96b1554ac12',
  'vn-tt99': '14c22a290e7ce091',
  india: 'cc5f6eebd19596fa',
};

/**
 * task set4 (#143) adds the TaxDepreciationFigure table (every country),
 * empty at setup: every gate above, hh2's too, holds with it left out
 * (checked below), and these are the digests with it.
 */
const SET4_TABLES = ['TaxDepreciationFigure'];
const GATE_SET4: Record<string, string> = {
  'us-standard': 'ee985795a6f397a4',
  'us-nonprofit': 'c4fc5ce187a17b67',
  'vn-tt133': '8980a18e0f0a35dc',
  'vn-tt99': '00ab561b053e7239',
  india: 'a37174da3b74e43b',
};

/**
 * task hh3 (#135) adds the HouseholdPaymentAccount table (every country),
 * empty at setup: every gate above, set4's too, holds with it left out
 * (checked below), and these are the digests with it.
 */
const HH3_TABLES = ['HouseholdPaymentAccount'];
const GATE_HH3: Record<string, string> = {
  'us-standard': '6d84cbf8baf5b431',
  'us-nonprofit': '8cfd6582b0b5007e',
  'vn-tt133': '3a3c109873e75f1d',
  'vn-tt99': 'bf264f5b23c5e55b',
  india: '48c12fa7cf542d7c',
};

/**
 * task hh5 (#139) adds the property master, lease register and landlord
 * year tables (every country), empty at setup: every gate above, hh3's
 * too, holds with them left out (checked below), and these are the
 * digests with them.
 */
const HH5_TABLES = [
  'RentalProperty',
  'RentalPropertyDays',
  'Lease',
  'LeaseCompensation',
  'LandlordYearSetup',
  'LandlordYearAllowance',
];
const GATE_HH5: Record<string, string> = {
  'us-standard': 'c6c071582ef21ecc',
  'us-nonprofit': 'b884f7454f8312c5',
  'vn-tt133': '8371bdd2906f7ca0',
  'vn-tt99': 'f999b856b870f4e6',
  india: '56b6543598bc502f',
};

/**
 * task fc1 (#128) adds the FctReturnChoice table (Vietnam only), empty at
 * setup: every gate above, hh5's too, holds with it left out (checked
 * below), and these are the digests with it.
 */
const FC1_TABLES = ['FctReturnChoice'];
const GATE_FC1: Record<string, string> = {
  'us-standard': 'c6c071582ef21ecc',
  'us-nonprofit': 'b884f7454f8312c5',
  'vn-tt133': 'e34cc8887c828f31',
  'vn-tt99': '21565640067f0b2e',
  india: '56b6543598bc502f',
};

/**
 * cur1 (#168): today's Currency rows (the gates above put them back), with
 * fc1's table.
 */
const GATE_CUR1: Record<string, string> = {
  'us-standard': 'fb16dbbcf92b5fe2',
  'us-nonprofit': 'a39d505a9cac0255',
  'vn-tt133': '3860b0abe78e9940',
  'vn-tt99': '93326ef187214e01',
  india: '66d556f34d5dffaa',
};

/**
 * task us2 (#172) adds the ScheduleCChoice table (the United States only),
 * empty at setup: every gate above, cur1's too, holds with it left out
 * (checked below), and these are the digests with it.
 */
const US2_TABLES = ['ScheduleCChoice'];
const GATE_US2: Record<string, string> = {
  'us-standard': '2707fc78fb1a2e0b',
  'us-nonprofit': '3a1d121500d9754e',
  'vn-tt133': '3860b0abe78e9940',
  'vn-tt99': '93326ef187214e01',
  india: '66d556f34d5dffaa',
};

/**
 * task us6 (#174) adds the Received1099 table (the United States only),
 * empty at setup: every gate above, us2's too, holds with it left out, and
 * these are the digests with it.
 */
const US6_TABLES = ['Received1099'];
const GATE_US6: Record<string, string> = {
  'us-standard': 'cd4c276568e7b632',
  'us-nonprofit': 'cdc6cf3338938a86',
  'vn-tt133': '3860b0abe78e9940',
  'vn-tt99': '93326ef187214e01',
  india: '66d556f34d5dffaa',
};

/**
 * task vn9 (#138) adds the HouseholdOwnerAnswer table (Vietnam only), empty at setup:
 * every gate above, us6's too, holds with it left out (checked below), and
 * these are the digests with it.
 */
const VN9_TABLES = ['HouseholdOwnerAnswer'];
const GATE_VN9: Record<string, string> = {
  'us-standard': 'cd4c276568e7b632',
  'us-nonprofit': 'cdc6cf3338938a86',
  'vn-tt133': '5e0d211b124b0c14',
  'vn-tt99': 'ec305bbc49e946a9',
  india: '66d556f34d5dffaa',
};

/**
 * task vn12 (#188) adds the HouseholdVatCut tables (every country), empty
 * at setup: every gate above, vn9's too, holds with them left out (checked
 * below), and these are the digests with them.
 */
const VN12_TABLES = ['HouseholdVatCut', 'HouseholdVatCutLine'];
const GATE_VN12: Record<string, string> = {
  'us-standard': '7888822daf39ee2e',
  'us-nonprofit': '8c00976dbc7e9fbd',
  'vn-tt133': '4f2e74b3ec84db1f',
  'vn-tt99': 'b6d4ab3702ea6120',
  india: 'b7d1af6215338fff',
};

/**
 * task lp1 (issue 231) adds the JournalEntryLink table (every country), a
 * journal entry's linked records, empty at setup: every gate above, vn12's
 * too, holds with it left out (checked below), and these are the digests
 * with it.
 */
const L231_TABLES = ['JournalEntryLink'];
const GATE_L231: Record<string, string> = {
  'us-standard': 'd0bcdc664adc8620',
  'us-nonprofit': 'a8b7b21d633db60a',
  'vn-tt133': '38f59278073f64bb',
  'vn-tt99': '31dc61de72542e3e',
  india: 'e9c7f036d9fa9dc7',
};

/**
 * task vn11 (#111 C1) adds the VndStatementRate table (Vietnam only), empty
 * at setup: every gate above, issue 231's too, holds with it left out
 * (checked below), and these are the digests with it.
 */
const VN11C_TABLES = ['VndStatementRate'];
const GATE_VN11C: Record<string, string> = {
  'us-standard': 'd0bcdc664adc8620',
  'us-nonprofit': 'a8b7b21d633db60a',
  'vn-tt133': 'c1ba7b90be50585d',
  'vn-tt99': '48be9d20ee3355fe',
  india: 'e9c7f036d9fa9dc7',
};

/**
 * task vn10 (issue 241 round 2) adds the CovenantSet table (every country),
 * the owner's covenant sets, empty at setup: every gate above, vn11 C1's
 * too, holds with it left out (checked below), and these are the digests
 * with it.
 */
const L241_TABLES = ['CovenantSet'];
const GATE_L241: Record<string, string> = {
  'us-standard': 'b640e4cc91b9c305',
  'us-nonprofit': '446d7a462a93acc6',
  'vn-tt133': 'c3c46e9f249f6a1e',
  'vn-tt99': 'f746177029f85322',
  india: 'b58ab4f198735c3e',
};

/**
 * Issue 243 (#243 piece 1, verifier v42 S4): today's India rows, Capital
 * Account its own Equity root (the gates above put them back). The other
 * four companies have no such rows: their digests are GATE_L241's.
 */
const GATE_243: Record<string, string> = {
  ...GATE_L241,
  india: '399d3ccf7eef22ad',
};

/**
 * task tz1 (issue 237 round 3) adds the ControlFindingAnswer and
 * ControlSignOff tables (every country), empty at setup: every gate above,
 * issue 241 round 2's and issue 243's too, holds with them left out (checked below), and
 * these are the digests with them.
 */
const R237_TABLES = ['ControlFindingAnswer', 'ControlSignOff'];
const GATE_R237: Record<string, string> = {
  'us-standard': 'ab0091fdf93e4c13',
  'us-nonprofit': 'fef4316059bee9af',
  'vn-tt133': 'd21034e0ee6b34ab',
  'vn-tt99': '61ce7ce11be536b1',
  india: 'f7f9278eff52d094',
};

/**
 * task vn12 (issue 235 round 4) adds the TaxFilingChoice table (Vietnam and
 * Singapore), how often VAT or GST is filed, empty at setup: every gate
 * above, issue 237 round 3's too, holds with it left out (checked below), and these
 * are the digests with it: the table is Vietnam's and Singapore's, so the
 * other three companies are GATE_R237's.
 */
const VN12R4_TABLES = ['TaxFilingChoice'];
const GATE_VN12R4: Record<string, string> = {
  ...GATE_R237,
  'vn-tt133': 'cac48814f786f9eb',
  'vn-tt99': '50b9014576e49e11',
};

/** Issue 216 adds an empty annual cooperative choice table to Vietnam. */
const VN216_TABLES = ['CooperativeRevenueChoice'];
const GATE_VN216: Record<string, string> = {
  ...GATE_VN12R4,
  'vn-tt133': '85a42c0162a72266',
  'vn-tt99': '3515cdbcd455f0f8',
};

/**
 * task fa2 (#246 round 2) adds the FixedAssetMatch table (every country),
 * empty at setup: every gate above, issue 216's too, holds with it left
 * out (checked below), and these are the digests with it.
 */
const FA2_TABLES = ['FixedAssetMatch'];
const GATE_FA2: Record<string, string> = {
  'us-standard': '4f589081cc978f09',
  'us-nonprofit': '3558dc0e448c61dd',
  'vn-tt133': '8c8fdd927a2f1938',
  'vn-tt99': '893ac5e3d1f2d805',
  india: '4dab6cde8b2cd98b',
};

/**
 * Issue 265 (task co1) adds the CooperativeYearStatement table (Vietnam
 * only), empty at setup: the gates above hold with it left out, and other
 * countries' digests don't change.
 */
const CO1_TABLES = ['CooperativeYearStatement'];
const GATE_CO1: Record<string, string> = {
  ...GATE_FA2,
  'vn-tt133': 'd8f90b90821cad9a',
  'vn-tt99': 'be4636d9f51a2114',
};

/**
 * Issue 265 (task co1 step 4) adds the CooperativeMark and
 * CooperativeAgreement tables (Vietnam only), empty at setup: the gates
 * above hold with them left out.
 */
const CO1B_TABLES = ['CooperativeAgreement', 'CooperativeMark'];
const GATE_CO1B: Record<string, string> = {
  ...GATE_CO1,
  'vn-tt133': '5c2e96c2555d6b79',
  'vn-tt99': 'ab3b17cc68c66e1e',
};

/**
 * Issue 287 (task wo1, part 2b) adds the VatMethod table (Vietnam only),
 * empty at setup: the gates above hold with it left out.
 */
const WO1_TABLES = ['VatMethod'];
const GATE_WO1: Record<string, string> = {
  ...GATE_CO1B,
  'vn-tt133': '8f1faf7072beeec6',
  'vn-tt99': '8f0cb7419d974634',
};

/**
 * Issue 293 part 2 (task dm1) adds the PurchasePaymentAnswer table (Vietnam
 * only), empty at setup: the gates above hold with it left out.
 */
const DM1_TABLES = ['PurchasePaymentAnswer'];
const GATE_DM1: Record<string, string> = {
  ...GATE_WO1,
  'vn-tt133': '3b52bd5d2b487282',
  'vn-tt99': '9530f72f96f849ea',
};

/**
 * Issue 359 (task rf1) adds the ApprovalRuleSet table, empty at setup: the
 * gates above hold with it left out.
 */
const RF1_TABLES = ['ApprovalRuleSet'];
const GATE_RF1: Record<string, string> = {
  'us-standard': 'fd3f854e072d5de4',
  'us-nonprofit': '13f0cff477f4e75d',
  'vn-tt133': 'b47b5eb2ef5414ff',
  'vn-tt99': '9e320f56b42a3d26',
  india: '619f20988e2d0c84',
};

/**
 * Issue 360 (task rf1) adds the three tables of the passkeys, empty at setup:
 * the gates above hold with them left out.
 */
const PK_TABLES = ['ApproverPasskey', 'ApproverChange', 'PasskeyChallenge'];
const GATE_PK: Record<string, string> = {
  'us-standard': '5d2ba108ee8b5f98',
  'us-nonprofit': '4bc7c979e5430650',
  'vn-tt133': 'ddd96aa498907c98',
  'vn-tt99': '529b329de2401831',
  india: '674af33cbd0697c0',
};

/**
 * Issue 309 (task rf1) adds the table of comparisons with old books, empty at
 * setup: the gates above hold with it left out.
 */
const OB_TABLES = ['OldBooksComparison'];
const GATE_OB: Record<string, string> = {
  'us-standard': 'a8a08d8c09d5aba9',
  'us-nonprofit': '2d5fc03fc1337cea',
  'vn-tt133': '091cdc13a1a81c6a',
  'vn-tt99': 'c870dc8cc7eb0987',
  india: '4dd04565497e1865',
};

/** Issue 310: the people the agent may ask, the limits and the questions. */
const ASK_TABLES = [
  'AskContact',
  'AskLimits',
  'AskQuestion',
  'AskMessage',
  'AskReply',
];
const GATE_ASK: Record<string, string> = {
  'us-standard': '5ea0d798e3914e85',
  'us-nonprofit': '82230964b4030689',
  'vn-tt133': '2eedc3afbdc69afc',
  'vn-tt99': '3090dd2f10ff1a56',
  india: 'bd4a987f97b2f6dd',
};

/**
 * Issue 308 (task rf1) adds the table of what the owner was told, empty at
 * setup: the gates above hold with it left out.
 */
const N308_TABLES = ['OwnerNotice'];
const GATE_N308: Record<string, string> = {
  'us-standard': '753c1f3a33e775b3',
  'us-nonprofit': 'e3cb5fae3ff3aa79',
  'vn-tt133': '33c906203402515a',
  'vn-tt99': 'c7cf23dee557be5e',
  india: '513133644e7d3d68',
};

/**
 * Issue 403 (task ot1) adds the VatReturnFiling table (Vietnam only), empty at
 * setup: the gates above hold with it left out.
 */
const OT1_TABLES = ['VatReturnFiling'];
const GATE_OT1: Record<string, string> = {
  ...GATE_N308,
  'vn-tt133': '8ff2ec60eb99256b',
  'vn-tt99': 'e89bfa9a9611036d',
};

/**
 * Task ot1 (issue 403): an import's papers, four new tables, empty after a
 * setup: the gates above hold with them left out.
 */
const OT1B_TABLES = [
  'CustomsDeclaration',
  'CustomsDeclarationLine',
  'CustomsBooking',
  'CustomsSlip',
];
const GATE_OT1B: Record<string, string> = {
  ...GATE_OT1,
  'vn-tt133': 'a4000c8c2e310f96',
  'vn-tt99': 'cd2b1f5de13fbed3',
};

/**
 * Issue 414 (task rf1): users and their signed-in browsers, two tables, empty
 * after a setup: the gates above hold with them left out.
 */
const U414_TABLES = ['SignInUser', 'SignInBrowser'];
const GATE_U414: Record<string, string> = {
  'us-standard': '16a9f14939cf06f6',
  'us-nonprofit': '2051b061da220b18',
  'vn-tt133': 'f7d6adee0cc0da91',
  'vn-tt99': 'e1c25a420c6b7f85',
  india: 'bfbda1b9fa3e252f',
};

test('the gate: five companies, byte for byte as before the change', async (t) => {
  const got: Record<string, string> = {};
  const before: Record<string, string> = {};
  const r115: Record<string, string> = {};
  const r105_4: Record<string, string> = {};
  const r133: Record<string, string> = {};
  const r134: Record<string, string> = {};
  const r105_3a: Record<string, string> = {};
  const rP5b: Record<string, string> = {};
  const rC1: Record<string, string> = {};
  const r105_5: Record<string, string> = {};
  const r105_2a: Record<string, string> = {};
  const rR185: Record<string, string> = {};
  const rP3b: Record<string, string> = {};
  const rP123: Record<string, string> = {};
  const rV128: Record<string, string> = {};
  const rSet2: Record<string, string> = {};
  const rInf0: Record<string, string> = {};
  const rHh2: Record<string, string> = {};
  const rSet4: Record<string, string> = {};
  const rHh3: Record<string, string> = {};
  const rHh5: Record<string, string> = {};
  const rCur1: Record<string, string> = {};
  const rUs2: Record<string, string> = {};
  const rUs6: Record<string, string> = {};
  const rVn9: Record<string, string> = {};
  const rVn12: Record<string, string> = {};
  const rL231: Record<string, string> = {};
  const rVn11c: Record<string, string> = {};
  const rL241: Record<string, string> = {};
  const r243: Record<string, string> = {};
  const rR237: Record<string, string> = {};
  const rVn12r4: Record<string, string> = {};
  const rVn216: Record<string, string> = {};
  const rFa2: Record<string, string> = {};
  const rCo1: Record<string, string> = {};
  const rCo1b: Record<string, string> = {};
  const rWo1: Record<string, string> = {};
  const rDm1: Record<string, string> = {};
  const rRf1: Record<string, string> = {};
  const rPk: Record<string, string> = {};
  const rOb: Record<string, string> = {};
  const rAsk: Record<string, string> = {};
  const rN308: Record<string, string> = {};
  const rOt1: Record<string, string> = {};
  const rOt1b: Record<string, string> = {};
  const rU414: Record<string, string> = {};
  const currencyCodes: string[] = [];
  const funded: string[] = [];
  for (const [id, extra] of CASES) {
    const fyo = getTestFyo();
    const options = await resolveSetupWizardOptions(fyo, {
      companyName: `Gate ${id} (synthetic)`,
      bankName: 'Synthetic Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      ...extra,
    } as NewCompanyOptions);
    await setupInstance(':memory:', options, fyo);
    t.ok(fyo.schemaMap.DonorSettlementPurpose, `${id}: settlement purpose table exists`);
    t.deepEqual(await fyo.db.getAllRaw('DonorSettlementPurpose', { fields: ['name'] }), [],
      `${id}: no classification is inferred during setup`);
    t.ok(
      fyo.getField('SalesInvoice', 'documentUuid'),
      `${id}: sales UUID schema exists`
    );
    t.ok(
      fyo.getField('PurchaseInvoice', 'documentUuid'),
      `${id}: purchase UUID schema exists`
    );
    t.deepEqual(
      await fyo.db.getAllRaw('UOM', {
        fields: ['name', 'uneceCode'], orderBy: 'name', order: 'asc',
      }),
      [
        { name: 'Day', uneceCode: null },
        { name: 'Gram', uneceCode: null },
        { name: 'Hour', uneceCode: null },
        { name: 'Kg', uneceCode: null },
        { name: 'Meter', uneceCode: null },
        { name: 'Unit', uneceCode: 'C62' },
      ],
      `${id}: exactly Unit defaults to C62; other unit codes remain empty`
    );
    const invoiceNowPatch = (await fyo.db.getAllRaw('PatchRun', {
      fields: ['name', 'failed'], filters: { name: 'invoiceNowStored120' },
    })) as { name: string; failed: unknown }[];
    t.equal(invoiceNowPatch.length, 1, `${id}: the new patch ran once`);
    t.notOk(invoiceNowPatch[0]?.failed, `${id}: the patch succeeded`);
    got[id] = await digest(fyo, [...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES]);
    rCur1[id] = await digest(fyo, [...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rUs2[id] = await digest(fyo, [...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rUs6[id] = await digest(fyo, [...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rVn9[id] = await digest(fyo, [...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rVn12[id] = await digest(fyo, [...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rL231[id] = await digest(fyo, [...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rVn11c[id] = await digest(fyo, [...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    rL241[id] = await digest(fyo, [...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true);
    r243[id] = await digest(fyo, [...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rR237[id] = await digest(fyo, [...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rVn12r4[id] = await digest(fyo, [...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rVn216[id] = await digest(fyo, [...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rFa2[id] = await digest(fyo, [...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rCo1[id] = await digest(fyo, [...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rCo1b[id] = await digest(fyo, [...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rWo1[id] = await digest(fyo, [...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rDm1[id] = await digest(fyo, [...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rRf1[id] = await digest(fyo, [...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rPk[id] = await digest(fyo, [...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rOb[id] = await digest(fyo, [...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rAsk[id] = await digest(fyo, [...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rN308[id] = await digest(fyo, [...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rOt1[id] = await digest(fyo, [...OT1B_TABLES, ...U414_TABLES], [], true, true);
    rOt1b[id] = await digest(fyo, U414_TABLES, [], true, true);
    rU414[id] = await digest(fyo, [], [], true, true);
    const codes = (
      (await fyo.db.getAllRaw('Currency', { fields: ['name'] })) as {
        name: string;
      }[]
    ).map((r) => r.name);
    const missing = CUR1_ADDED.filter((c) => !codes.includes(c));
    const old = Object.keys(CUR1_WITHDRAWN).filter((c) => codes.includes(c));
    if (missing.length || old.length || codes.length !== 154)
      currencyCodes.push(
        `${id}: ${codes.length} codes, missing ${missing}, withdrawn ${old}`
      );
    rP3b[id] = await digest(fyo, [
      ...P123_TABLES,
      ...V128_TABLES,
      ...SET2_TABLES,
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rP123[id] = await digest(fyo, [
      ...V128_TABLES,
      ...SET2_TABLES,
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rV128[id] = await digest(fyo, [
      ...SET2_TABLES,
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rSet2[id] = await digest(fyo, [
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rInf0[id] = await digest(fyo, [
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rHh2[id] = await digest(fyo, [
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rSet4[id] = await digest(fyo, [
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    rHh3[id] = await digest(fyo, [...HH5_TABLES, ...FC1_TABLES, ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES]);
    rHh5[id] = await digest(fyo, [...FC1_TABLES, ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES]);
    rR185[id] = await digest(fyo, [
      ...P3B_TABLES,
      ...P123_TABLES,
      ...V128_TABLES,
      ...SET2_TABLES,
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ]);
    r105_2a[id] = await digest(
      fyo,
      [
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    rC1[id] = await digest(
      fyo,
      [
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    r105_5[id] = await digest(
      fyo,
      [
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    r105_3a[id] = await digest(
      fyo,
      [
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    rP5b[id] = await digest(
      fyo,
      [
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    r134[id] = await digest(
      fyo,
      [
        ...NEW_TABLES_105_3A,
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    r133[id] = await digest(
      fyo,
      [
        ...P3A_TABLES,
        ...NEW_TABLES_105_3A,
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      NEW_COLUMNS_R185
    );
    r105_4[id] = await digest(
      fyo,
      [
        ...P1A_TABLES,
        ...P3A_TABLES,
        ...NEW_TABLES_105_3A,
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      [...P1A_COLUMNS, ...NEW_COLUMNS_R185]
    );
    before[id] = await digest(
      fyo,
      [
        'PartnerShare',
        ...P1A_TABLES,
        ...P3A_TABLES,
        ...NEW_TABLES_105_3A,
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      [...NEW_COLUMNS_105_4, ...P1A_COLUMNS, ...NEW_COLUMNS_R185]
    );
    r115[id] = await digest(
      fyo,
      [
        ...P1A_TABLES,
        ...P3A_TABLES,
        ...NEW_TABLES_105_3A,
        ...NEW_TABLES_P5B,
        ...C1_TABLES,
        ...NEW_TABLES_105_5,
        ...GRANT_TABLES,
        ...NEW_TABLES_R185,
        ...P3B_TABLES,
        ...P123_TABLES,
        ...V128_TABLES,
        ...SET2_TABLES,
        ...INF0_TABLES,
        ...HH2_TABLES,
        ...SET4_TABLES,
        ...HH3_TABLES,
        ...HH5_TABLES,
        ...FC1_TABLES,
        ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
      ],
      [...NEW_COLUMNS_105_4, ...P1A_COLUMNS, ...NEW_COLUMNS_R185]
    );
    for (const r of (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'fund'],
    })) as { name: string; fund: unknown }[])
      if (r.fund != null) funded.push(`${id}: ${r.name}`);
    for (const f of (await fyo.db.getAllRaw('Fund', {
      fields: ['name'],
    })) as { name: string }[])
      funded.push(`${id}: fund ${f.name}`);
    for (const table of [
      ...P3A_TABLES,
      ...NEW_TABLES_105_3A,
      ...NEW_TABLES_P5B,
      ...C1_TABLES,
      ...NEW_TABLES_105_5,
      ...GRANT_TABLES,
      ...P123_TABLES,
      ...SET2_TABLES,
      ...INF0_TABLES,
      ...HH2_TABLES,
      ...SET4_TABLES,
      ...HH3_TABLES,
      ...HH5_TABLES,
      ...FC1_TABLES,
      ...US2_TABLES, ...US6_TABLES, ...VN9_TABLES, ...VN12_TABLES, ...L231_TABLES, ...VN11C_TABLES, ...L241_TABLES, ...R237_TABLES, ...VN12R4_TABLES, ...VN216_TABLES, ...FA2_TABLES, ...CO1_TABLES, ...CO1B_TABLES, ...WO1_TABLES, ...DM1_TABLES, ...RF1_TABLES, ...PK_TABLES, ...OB_TABLES, ...ASK_TABLES, ...N308_TABLES, ...OT1_TABLES, ...OT1B_TABLES, ...U414_TABLES,
    ])
      if (
        // set2: CitReturnChoice is Vietnam's only; elsewhere there's no table.
        fyo.schemaMap[table] &&
        ((await fyo.db.getAllRaw(table, { fields: ['name'] })) as unknown[])
          .length
      )
        funded.push(`${id}: ${table} has rows`);
    await fyo.close();
  }
  t.deepEqual(
    before,
    GATE,
    `as recorded at e55daf07, the r115 table left out (${JSON.stringify(
      before
    )})`
  );
  t.deepEqual(
    r115,
    GATE_R115,
    `as recorded at r115, 105-4's column left out (${JSON.stringify(r115)})`
  );
  t.deepEqual(
    r105_4,
    GATE_105_4,
    `as recorded at 105-4, the r133 table and column left out (${JSON.stringify(
      r105_4
    )})`
  );
  t.deepEqual(
    funded,
    [],
    'no fund, no account fund, no unit, no investment value, no Form 1120-H choice, no cooperative row, no Form 990-PF figure and no grant or assessment schedule, no Form 1065 allocation method, no saved CIT return choice, no InvoiceNow file, no household tax setup, no property, lease or landlord year, no saved foreign contractor choice and no saved Schedule C answer on these five (r133, r134, 105-3a, P5b, r139, 105-5, 105-2a, r185, P3b, p123, set2, inf0, hh2, hh5, fc1, us2)'
  );
  t.deepEqual(
    r133,
    GATE_R133,
    `as recorded at r133, the r134 tables left out (${JSON.stringify(r133)})`
  );
  t.deepEqual(
    r134,
    GATE_R134,
    `as recorded at r134, 105-3a's table left out (${JSON.stringify(r134)})`
  );
  t.deepEqual(
    r105_3a,
    GATE_105_3A,
    `as recorded at 105-3a, P5b's table left out (${JSON.stringify(r105_3a)})`
  );
  t.deepEqual(
    rP5b,
    GATE_P5B,
    `as recorded at P5b, C1's tables left out (${JSON.stringify(rP5b)})`
  );
  t.deepEqual(
    rC1,
    GATE_C1,
    `as recorded at r139, 105-5's table left out (${JSON.stringify(rC1)})`
  );
  t.deepEqual(
    r105_5,
    GATE_105_5,
    `as recorded at 105-5, 105-2a's tables left out (${JSON.stringify(r105_5)})`
  );
  t.deepEqual(
    r105_2a,
    GATE_105_2A,
    `as recorded at 105-2a, r185's table and columns left out (${JSON.stringify(
      r105_2a
    )})`
  );
  t.deepEqual(
    rR185,
    GATE_R185,
    `as recorded at r185, P3b's tables left out (${JSON.stringify(rR185)})`
  );
  t.deepEqual(
    rP3b,
    GATE_P3B,
    `as recorded at P3b, p123's table left out (${JSON.stringify(rP3b)})`
  );
  t.deepEqual(
    rP123,
    GATE_P123,
    `as recorded at p123, v128's table left out (${JSON.stringify(rP123)})`
  );
  t.deepEqual(
    rV128,
    GATE_V128,
    `as recorded at v128, set2's table left out (${JSON.stringify(rV128)})`
  );
  t.deepEqual(
    rSet2,
    GATE_SET2,
    `as recorded at set2, inf0's table left out (${JSON.stringify(rSet2)})`
  );
  t.deepEqual(
    rInf0,
    GATE_INF0,
    `as recorded at inf0, hh2's and set4's tables left out (${JSON.stringify(rInf0)})`
  );
  t.deepEqual(
    rHh2,
    GATE_HH2,
    `as recorded at hh2, set4's, hh3's and hh5's tables left out (${JSON.stringify(rHh2)})`
  );
  t.deepEqual(
    rSet4,
    GATE_SET4,
    `as recorded at set4, hh3's and hh5's tables left out (${JSON.stringify(rSet4)})`
  );
  t.deepEqual(
    rHh3,
    GATE_HH3,
    `as recorded at hh3, hh5's tables left out (${JSON.stringify(rHh3)})`
  );
  t.deepEqual(
    rHh5,
    GATE_HH5,
    `as recorded at hh5, fc1's table left out (${JSON.stringify(rHh5)})`
  );
  t.deepEqual(
    got,
    GATE_FC1,
    `as recorded at fc1, cur1's currencies as before (${JSON.stringify(got)})`
  );
  t.deepEqual(
    currencyCodes,
    [],
    "cur1: 154 Currency records, the 18 new codes in, the 12 withdrawn ones out"
  );
  t.deepEqual(
    rCur1,
    GATE_CUR1,
    `as recorded at cur1, us2's table left out (${JSON.stringify(rCur1)})`
  );
  t.deepEqual(rUs2, GATE_US2, `as recorded at us2, us6's table left out (${JSON.stringify(rUs2)})`);
  t.deepEqual(rUs6, GATE_US6, `as recorded at us6, vn9's table left out (${JSON.stringify(rUs6)})`);
  t.deepEqual(rVn9, GATE_VN9, `as recorded at vn9, vn12's tables left out (${JSON.stringify(rVn9)})`);
  t.deepEqual(rVn12, GATE_VN12, `as recorded at vn12, issue 231's table left out (${JSON.stringify(rVn12)})`);
  t.deepEqual(rL231, GATE_L231, `as recorded at issue 231, vn11 C1's table left out (${JSON.stringify(rL231)})`);
  t.deepEqual(rVn11c, GATE_VN11C, `as recorded at vn11 C1, issue 241's table left out (${JSON.stringify(rVn11c)})`);
  t.deepEqual(rL241, GATE_L241, `as recorded at issue 241 round 2, issue 237 round 3's tables left out (${JSON.stringify(rL241)})`);
  t.deepEqual(r243, GATE_243, `as recorded at issue 243, issue 237 round 3's tables left out (${JSON.stringify(r243)})`);
  t.deepEqual(rR237, GATE_R237, `as recorded at issue 237 round 3, vn12 r4's table left out (${JSON.stringify(rR237)})`);
  t.deepEqual(rVn12r4, GATE_VN12R4, `as recorded before issue 216 (${JSON.stringify(rVn12r4)})`);
  t.deepEqual(rVn216, GATE_VN216, `issue 216 adds only the cooperative choice table, fa2's table left out (${JSON.stringify(rVn216)})`);
  t.deepEqual(rFa2, GATE_FA2, `#246 round 2 (task fa2) adds only the empty fixed asset match table, issue 265's table left out (${JSON.stringify(rFa2)})`);
  t.deepEqual(rCo1, GATE_CO1, `issue 265 adds only the empty year statement table, in Vietnam (${JSON.stringify(rCo1)})`);
  t.deepEqual(rCo1b, GATE_CO1B, `issue 265 step 4 adds only the empty mark and agreement tables, in Vietnam (${JSON.stringify(rCo1b)})`);
  t.deepEqual(rWo1, GATE_WO1, `issue 287 part 2b adds only the empty VAT method table, in Vietnam (${JSON.stringify(rWo1)})`);
  t.deepEqual(rDm1, GATE_DM1, `issue 293 part 2 adds only the empty answers table, in Vietnam (${JSON.stringify(rDm1)})`);
  t.deepEqual(rRf1, GATE_RF1, `issue 359 adds only the empty approval rules table (${JSON.stringify(rRf1)})`);
  t.deepEqual(rPk, GATE_PK, `issue 360 adds only the empty passkey tables (${JSON.stringify(rPk)})`);
  t.deepEqual(rOb, GATE_OB, `issue 309 adds only the empty table of comparisons (${JSON.stringify(rOb)})`);
  t.deepEqual(rAsk, GATE_ASK, `issue 310 adds only the empty tables of people, limits and questions (${JSON.stringify(rAsk)})`);
  t.deepEqual(rN308, GATE_N308, `issue 308 adds only the empty table of what the owner was told (${JSON.stringify(rN308)})`);
  t.deepEqual(rOt1, GATE_OT1, `issue 403 adds only the empty table of filed VAT returns (${JSON.stringify(rOt1)})`);
  t.deepEqual(rOt1b, GATE_OT1B, `issue 403 adds only the four empty tables of an import's papers (${JSON.stringify(rOt1b)})`);
  t.deepEqual(rU414, GATE_U414, `issue 414 adds only the two empty tables of the users (${JSON.stringify(rU414)})`);
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
