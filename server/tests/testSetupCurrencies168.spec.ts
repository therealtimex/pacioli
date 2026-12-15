/**
 * #168 (task cur1): setup offers each country's current currency.
 *
 * - The twelve countries countryInfo gave a withdrawn code (BGN, HRK, CYP,
 *   EEK, LVL, MTL, MRO, STD, SLL, TMM, VEF, ZWD) are offered the code ISO
 *   4217 List One gives them now, and a new company is made in it, with
 *   no Currency record for any withdrawn code.
 * - The 61 that gave none are offered List One's (Panama PAB, USD still
 *   choosable). A territory sharing a code has its main country's symbol
 *   and fractions, since setup's Currency record takes the first country
 *   of a code (American Samoa sorts before the United States).
 * - Setup refuses a withdrawn code, naming the one that replaced it, and a
 *   setup with no currency for a country without one (it was INR).
 * - A company set up with a withdrawn code keeps it: opening it changes
 *   nothing, and it rounds as before (BGN 2 dp; MRO and STD unrounded).
 *
 * All names and figures are made up (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  checkCompanySetupInput,
  CompanySetupFieldError,
  effectiveCompanyOptions,
  knownCurrencies,
  offeredCountries,
  withdrawnCurrencyRefusal,
} from 'server/companySetup';
import { Money } from 'pesa';
import {
  assertSetupCurrency,
  openCompanyFyo,
  SetupInputError,
} from 'server/core';
import test from 'tape';
import { getCurrencyMinorUnit } from 'utils/currency';
import { getCountryInfo } from 'utils/misc';
import iso4217 from '../../fixtures/iso4217MinorUnits.json';
import withdrawnFixture from '../../fixtures/withdrawnCurrencies.json';

const LIST_ONE = iso4217.minorUnits as Record<string, number>;
const WITHDRAWN = withdrawnFixture.withdrawnCurrencies as Record<
  string,
  {
    country: string;
    replacedBy: string;
    withdrawn: string;
    currency_symbol?: string;
    currency_fraction_units?: number;
  }
>;

/** The twelve countries, their withdrawn code and their current one. */
const REPLACED: [string, string, string][] = [
  ['Bulgaria', 'BGN', 'EUR'],
  ['Croatia', 'HRK', 'EUR'],
  ['Cyprus', 'CYP', 'EUR'],
  ['Estonia', 'EEK', 'EUR'],
  ['Latvia', 'LVL', 'EUR'],
  ['Malta', 'MTL', 'EUR'],
  ['Mauritania', 'MRO', 'MRU'],
  ['Sao Tome and Principe', 'STD', 'STN'],
  ['Sierra Leone', 'SLL', 'SLE'],
  ['Turkmenistan', 'TMM', 'TMT'],
  ['Venezuela, Bolivarian Republic of', 'VEF', 'VES'],
  ['Zimbabwe', 'ZWD', 'ZWG'],
];

/** Some of the 61 that had none, one per kind. */
const FILLED: [string, string][] = [
  ['Ecuador', 'USD'],
  ['American Samoa', 'USD'],
  ['Puerto Rico', 'USD'],
  ['Panama', 'PAB'],
  ['Azerbaijan', 'AZN'],
  ['Belarus', 'BYN'],
  ['Congo, The Democratic Republic of the', 'CDF'],
  ['Ethiopia', 'ETB'],
  ['Madagascar', 'MGA'],
  ['Mozambique', 'MZN'],
  ['Sudan', 'SDG'],
  ['South Sudan', 'SSP'],
  ['Tajikistan', 'TJS'],
  ['French Polynesia', 'XPF'],
  ['Curaçao', 'XCG'],
  ['Sint Maarten (Dutch part)', 'XCG'],
  ['Holy See (Vatican City State)', 'EUR'],
  ['Åland Islands', 'EUR'],
  ['Jersey', 'GBP'],
  ['Bouvet Island', 'NOK'],
  ['Liechtenstein', 'CHF'],
  ['Western Sahara', 'MAD'],
];

const NO_CURRENCY = [
  'Antarctica',
  'Palestinian Territory, Occupied',
  'South Georgia and the South Sandwich Islands',
];

const offered = (name: string) =>
  offeredCountries().find((c) => c.name === name);

/**
 * The field and words setup refuses with, or null: the page's input check,
 * then (task cur2) the one check on the effective currency, as
 * createCompanyFromSetup → resolveSetupWizardOptions runs it.
 */
function refusal(body: Record<string, unknown>): [string, string] | null {
  try {
    const created = effectiveCompanyOptions(checkCompanySetupInput(body), {});
    assertSetupCurrency(created.country, created.currency);
    return null;
  } catch (e) {
    if (e instanceof CompanySetupFieldError) return [e.field, e.message];
    if (e instanceof SetupInputError && e.field) return [e.field, e.message];
    throw e;
  }
}

test('the twelve countries are offered their current code', (t) => {
  for (const [country, old, now] of REPLACED) {
    t.equal(offered(country)?.currency, now, `${country}: ${now}, not ${old}`);
    t.ok(now in LIST_ONE, `${now} is in List One`);
    t.notOk(old in LIST_ONE, `${old} is not`);
  }
  t.end();
});

test('the countries that had none are offered List One’s', (t) => {
  for (const [country, code] of FILLED)
    t.equal(offered(country)?.currency, code, `${country}: ${code}`);
  for (const country of NO_CURRENCY)
    t.equal(
      offered(country)?.currency,
      null,
      `${country}: none (ISO has none)`
    );
  t.equal(
    offeredCountries().filter((c) => !c.currency).length,
    NO_CURRENCY.length,
    'no other country is offered without one'
  );
  t.end();
});

test('every offered currency is current, and the withdrawn ones are not offered', (t) => {
  const codes = [...knownCurrencies()].sort();
  t.ok(codes.length >= 150, `${codes.length} currencies (never 0)`);
  t.deepEqual(
    codes.filter((c) => !(c in LIST_ONE)),
    [],
    'all in ISO 4217 List One (fixtures/iso4217MinorUnits.json)'
  );
  t.deepEqual(
    Object.keys(WITHDRAWN).filter((c) => knownCurrencies().has(c)),
    [],
    'none of the withdrawn codes'
  );
  t.ok(
    knownCurrencies().has('USD') && knownCurrencies().has('PAB'),
    'Panama: PAB offered, USD still choosable'
  );
  t.end();
});

test('countries sharing a code agree on its symbol and fractions', (t) => {
  type Info = Record<string, unknown>;
  // The fraction's name isn't compared: countryInfo gave France "Centime"
  // and Andorra "Cent" for EUR before task cur1, and it only labels.
  const fields = [
    'currency_symbol',
    'currency_fraction_units',
    'smallest_currency_fraction_value',
  ];
  const first = new Map<string, [string, Info]>();
  const differ: string[] = [];
  for (const [name, c] of Object.entries(
    getCountryInfo() as unknown as Record<string, Info>
  )) {
    const code = c.currency as string | undefined;
    if (!code) continue;
    const seen = first.get(code);
    if (!seen) {
      first.set(code, [name, c]);
      continue;
    }
    for (const f of fields)
      if (c[f] !== seen[1][f])
        differ.push(`${code} ${f}: ${seen[0]} ${seen[1][f]}, ${name} ${c[f]}`);
  }
  t.deepEqual(differ, [], 'no field differs');
  // The first-country rule, pinned on a territory that sorts first.
  t.equal(first.get('USD')?.[0], 'American Samoa', 'USD’s first country');
  const us = getCountryInfo()['United States'] as unknown as Info;
  const as = getCountryInfo()['American Samoa'] as unknown as Info;
  t.deepEqual(
    fields.map((f) => as[f]),
    fields.map((f) => us[f]),
    'American Samoa has the United States’ $, Cent, 100 and 0.05'
  );
  t.equal(as.currency_symbol, '$', 'the symbol is $');
  t.end();
});

test('setup refuses a withdrawn code, naming the one that replaced it', (t) => {
  t.deepEqual(
    refusal({
      companyName: 'Sample OOD',
      country: 'Bulgaria',
      currency: 'BGN',
    }),
    [
      'currency',
      'currency: "BGN" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    'BGN: the euro, since January 2026'
  );
  t.deepEqual(
    refusal({
      companyName: 'Sample SARL',
      country: 'Mauritania',
      currency: 'MRO',
    }),
    [
      'currency',
      'currency: "MRO" is no longer in use: it was withdrawn in December 2017 and replaced by MRU. Choose MRU.',
    ],
    'MRO: replaced by MRU'
  );
  t.equal(
    withdrawnCurrencyRefusal('VEF'),
    '"VEF" is no longer in use: it was withdrawn in August 2018 and replaced by VES. Choose VES.',
    'VEF: replaced by VES'
  );
  t.equal(
    withdrawnCurrencyRefusal('ZWD'),
    '"ZWD" is no longer in use: it was withdrawn in August 2008, and Zimbabwe now uses ZWG. Choose ZWG.',
    'ZWD: ZWG came years later, after other codes (verifier v1 S3)'
  );
  t.equal(
    withdrawnCurrencyRefusal('HRK'),
    '"HRK" is no longer in use: Croatia has used the euro (EUR) since January 2023. Choose EUR.',
    'HRK: the euro, since January 2023'
  );
  for (const [country, old, now] of REPLACED) {
    const r = refusal({ companyName: 'Sample Co', country, currency: old });
    t.equal(r?.[0], 'currency', `${old}: refused on currency`);
    t.ok(r?.[1].includes(`Choose ${now}.`), `${old}: says to choose ${now}`);
  }
  t.deepEqual(
    refusal({
      companyName: 'Sample Co',
      country: 'Bulgaria',
      currency: 'bgn',
    }),
    [
      'currency',
      'currency: "bgn" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.',
    ],
    'in lower case too, with the same words (verifier v1 S4)'
  );
  t.equal(withdrawnCurrencyRefusal('EUR'), null, 'a current code: no words');
  t.equal(withdrawnCurrencyRefusal('XYZ'), null, 'an unknown code: no words');
  t.end();
});

test('setup asks for a currency where the country has none (no INR)', (t) => {
  t.deepEqual(
    refusal({ companyName: 'Sample Station', country: 'Antarctica' }),
    [
      'currency',
      'currency: is required: Antarctica has no currency of its own. Give a three-letter code.',
    ],
    'Antarctica with none: refused'
  );
  for (const country of NO_CURRENCY)
    t.equal(
      refusal({ companyName: 'Sample Co', country })?.[0],
      'currency',
      `${country}: refused on currency`
    );
  t.equal(
    refusal({
      companyName: 'Sample Station',
      country: 'Antarctica',
      currency: 'USD',
    }),
    null,
    'Antarctica with USD: accepted'
  );
  t.equal(
    refusal({ companyName: 'Sample S.A.', country: 'Panama', currency: 'USD' }),
    null,
    'Panama with USD: accepted'
  );
  const bg = checkCompanySetupInput({
    companyName: 'Sample OOD',
    country: 'Bulgaria',
  });
  t.equal(
    effectiveCompanyOptions(bg, {}).currency,
    'EUR',
    'Bulgaria with none given: EUR'
  );
  t.end();
});

/** A new company, made as the setup page makes it, in memory. */
async function newCompany(country: string, currency?: string): Promise<Fyo> {
  const options = checkCompanySetupInput({
    companyName: `Sample ${country.slice(0, 20)} Co`,
    country,
    ...(currency ? { currency } : {}),
  });
  return openCompanyFyo(':memory:', effectiveCompanyOptions(options, {}));
}

async function currencyRecords(fyo: Fyo): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Currency, {
    fields: ['name', 'symbol'],
  })) as { name: string; symbol: string }[];
  return Object.fromEntries(rows.map((r) => [r.name, r.symbol]));
}

test('a new company is made in the current code, with no withdrawn records', async (t) => {
  const symbols: Record<string, string> = {
    EUR: '€',
    MRU: 'UM',
    STN: 'Db',
    SLE: 'Le',
    TMT: 'm',
    VES: 'Bs.S',
    ZWG: 'ZiG',
  };
  for (const [country, old, now] of [
    ...REPLACED,
    ['American Samoa', '', 'USD'],
    ['Panama', '', 'PAB'],
  ] as [string, string, string][]) {
    const fyo = await newCompany(country);
    try {
      t.equal(
        fyo.singles.SystemSettings?.currency,
        now,
        `${country}: the company's currency is ${now}`
      );
      const records = await currencyRecords(fyo);
      if (symbols[now])
        t.equal(records[now], symbols[now], `${now}: symbol ${symbols[now]}`);
      if (old)
        t.deepEqual(
          Object.keys(WITHDRAWN).filter((c) => c in records),
          [],
          `${country}: no Currency record for any withdrawn code`
        );
      if (now === 'USD')
        t.equal(
          records.USD,
          '$',
          'USD’s record keeps $ (first country American Samoa)'
        );
      if (now === 'PAB') t.equal(records.PAB, 'B/.', 'PAB: B/.');
    } finally {
      await fyo.close();
    }
  }
});

test('a company set up with a withdrawn code keeps it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cur1-'));
  const dbPath = path.join(dir, 'bg.books.db');
  try {
    // Made as an older Pacioli made it: in BGN, with BGN's record.
    let fyo = await openCompanyFyo(dbPath, {
      companyName: 'Sample Lev OOD',
      country: 'Bulgaria',
      currency: 'EUR',
    });
    try {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Currency, {
          name: 'BGN',
          fraction: 'Stotinka',
          fractionUnits: 100,
          smallestValue: 0.01,
          symbol: 'лв',
        })
        .sync();
      await fyo.db.update(ModelNameEnum.SystemSettings, { currency: 'BGN' });
    } finally {
      // A failure here must not leave the file open (the run would hang).
      await fyo.close();
    }

    for (const open of ['opened', 'opened again']) {
      fyo = await openCompanyFyo(dbPath);
      try {
        t.equal(
          fyo.singles.SystemSettings?.currency,
          'BGN',
          `${open}: the company's currency is still BGN`
        );
        t.equal(
          await fyo.getValue(ModelNameEnum.SystemSettings, 'currency'),
          'BGN',
          `${open}: stored BGN`
        );
        const records = await currencyRecords(fyo);
        t.equal(records.BGN, 'лв', `${open}: BGN's record keeps лв`);
        t.equal(records.EUR, '€', `${open}: EUR's is there too`);
        if (open === 'opened') {
          // An invoice in it rounds to BGN's 2 decimals, half away from 0.
          await fyo.doc
            .getNewDoc(ModelNameEnum.Item, {
              name: 'Sample Widget',
              rate: fyo.pesa(1),
              unit: 'Unit',
              for: 'Both',
            })
            .sync();
          await fyo.doc
            .getNewDoc(ModelNameEnum.Party, {
              name: 'Sample Customer',
              role: 'Customer',
            })
            .sync();
          const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
            party: 'Sample Customer',
            account: 'Debtors',
            date: '2026-11-20',
            items: [
              { item: 'Sample Widget', rate: fyo.pesa('10.005'), quantity: 1 },
            ],
          });
          await inv.runFormulas();
          await inv.sync();
          t.equal(inv.currency, 'BGN', 'the invoice is in BGN');
          t.equal(
            (inv.grandTotal as Money).round(4),
            '10.0100',
            '10.005 BGN is 10.01'
          );
        }
      } finally {
        await fyo.close();
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the withdrawn codes round as they did', (t) => {
  for (const [code, old] of Object.entries(WITHDRAWN)) {
    const unit = getCurrencyMinorUnit(code);
    if (code === 'MRO' || code === 'STD') {
      t.equal(unit, undefined, `${code}: unrounded, as before`);
      continue;
    }
    t.equal(old.currency_fraction_units, 100, `${code}: 100 in the fixture`);
    t.deepEqual(
      [unit?.decimals, unit?.source],
      [2, 'countryInfo'],
      `${code}: 2 decimals from its former countryInfo units`
    );
  }
  t.equal(WITHDRAWN.MRO.currency_fraction_units, 5, 'MRO: 5 khoums');
  t.equal(WITHDRAWN.STD.currency_fraction_units, undefined, 'STD: none given');
  for (const [, , now] of REPLACED)
    t.equal(getCurrencyMinorUnit(now)?.source, 'iso4217', `${now}: List One`);
  t.end();
});
